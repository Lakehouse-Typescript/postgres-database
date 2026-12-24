// timestamp.c
//   Functions for the built-in SQL types "timestamp" and "interval".
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/timestamp.c
import { hashint8, hashint8extended } from '../../access/hash/hashfunc.ts';
import { GetCurrentStatementStartTimestamp, GetCurrentTransactionStartTimestamp } from '../../access/transam/xact.ts';
import { AggCheckCallContext } from '../../executor/nodeAgg.ts';
import { pq_begintypsend, pq_endtypsend, pq_getmsgend, pq_getmsgint, pq_getmsgint64 } from '../../libpq/pqformat.ts';
import { exprTypmod, relabel_to_typmod } from '../../nodes/nodeFuncs.ts';
import { estimate_expression_value } from '../../optimizer/util/clauses.ts';
import { downcase_truncate_identifier } from '../../parser/scansup.ts';
import { ArrayGetIntegerTypmods } from './arrayutils.ts';
import { float_time_overflows } from './date.ts';
import { DateTimeParseError, DecodeDateTime, DecodeISO8601Interval, DecodeInterval, DecodeSpecial, DecodeTimezone, DecodeTimezoneName, DecodeTimezoneNameToTz, DecodeUnits, DetermineTimeZoneAbbrevOffset, DetermineTimeZoneAbbrevOffsetTS, DetermineTimeZoneOffset, EncodeDateTime, EncodeInterval, ParseDateTime, TemporalSimplify, ValidateDate, date2j, day_tab, j2date, j2day } from './datetime.ts';
import { format_type_be } from './format_type.ts';
import { int64_div_fast_to_numeric, int64_to_numeric, numeric_add_safe, numeric_div_safe, numeric_in, numeric_round, numeric_sub_safe } from './numeric.ts';
import { cstring_to_text, text_to_cstring_buffer } from './varlena.ts';
import { errcode, errdetail, errhint, errmsg } from '../error/elog.ts';
import { DirectFunctionCall1Coll, DirectFunctionCall2Coll, DirectFunctionCall3Coll, pg_detoast_datum, pg_detoast_datum_packed } from '../fmgr/fmgr.ts';
import { end_MultiFuncCall, init_MultiFuncCall, per_MultiFuncCall } from '../fmgr/funcapi.ts';
import { DateStyle, IntervalStyle } from '../init/globals.ts';
import { pstrdup } from '../mmgr/mcxt.ts';
import { ssup_datum_signed_cmp } from '../sort/tuplesort.ts';
import { psprintf } from '../../../common/psprintf.ts';
import { PG_INT64_MAX } from '../../../include/c.ts';
import { pg_add_s64_overflow, pg_mul_s64_overflow } from '../../../include/common/int.inline.ts';
import { int128_add_int64_mul_int64, int128_compare, int128_to_int64, int64_to_int128 } from '../../../include/common/int128.inline.ts';
import { DATETIME_MIN_JULIAN, DAYS_PER_MONTH, DAYS_PER_WEEK, DAYS_PER_YEAR, HOURS_PER_DAY, Interval, MAX_INTERVAL_PRECISION, MAX_TIMESTAMP_PRECISION, MINS_PER_HOUR, MONTHS_PER_YEAR, POSTGRES_EPOCH_JDATE, SECS_PER_DAY, SECS_PER_HOUR, SECS_PER_MINUTE, TIMESTAMP_END_JULIAN, UNIX_EPOCH_JDATE, USECS_PER_DAY, USECS_PER_HOUR, USECS_PER_MINUTE, USECS_PER_SEC, pg_itm, pg_itm_in } from '../../../include/datatype/timestamp.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { initReadOnlyStringInfo } from '../../../include/lib/stringinfo.inline.ts';
import { pq_sendint32, pq_sendint64 } from '../../../include/libpq/pqformat.inline.ts';
import { USE_ISO_DATES } from '../../../include/miscadmin.ts';
import { ExprEndResult, ExprMultipleResult } from '../../../include/nodes/execnodes.ts';
import { ErrorSaveContext } from '../../../include/nodes/miscnodes.ts';
import { is_funcclause } from '../../../include/nodes/nodeFuncs.inline.ts';
import { T_Const, T_ErrorSaveContext, T_SupportRequestRows, T_SupportRequestSimplify } from '../../../include/nodes/nodes.ts';
import { list_nth_cell } from '../../../include/nodes/pg_list.inline.ts';
import { pg_tm } from '../../../include/pgtime.ts';
import { INT_MAX, INT_MIN, _ISdigit, timeval } from '../../../include/system.ts';
import { ArrayType } from '../../../include/utils/array.ts';
import { DTERR_BAD_FORMAT, DTERR_FIELD_OVERFLOW, DTERR_INTERVAL_OVERFLOW, DTERR_TZDISP_OVERFLOW, DTK_CENTURY, DTK_DATE, DTK_DATE_M, DTK_DAY, DTK_DECADE, DTK_DELTA, DTK_DOW, DTK_DOY, DTK_EARLY, DTK_EPOCH, DTK_HOUR, DTK_ISODOW, DTK_ISOYEAR, DTK_JULIAN, DTK_LATE, DTK_MICROSEC, DTK_MILLENNIUM, DTK_MILLISEC, DTK_MINUTE, DTK_MONTH, DTK_QUARTER, DTK_SECOND, DTK_TZ, DTK_TZ_HOUR, DTK_TZ_MINUTE, DTK_WEEK, DTK_YEAR, DateTimeErrorExtra, MAXDATEFIELDS, RESERV, TZNAME_DYNTZ, TZNAME_FIXED_OFFSET, UNITS, UNKNOWN_FIELD } from '../../../include/utils/datetime.ts';
import { float8_mul, get_float8_infinity } from '../../../include/utils/float.inline.ts';
import { DatumGetNumeric, NumericGetDatum } from '../../../include/utils/numeric.inline.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { INTERVAL_FULL_PRECISION, INTERVAL_FULL_RANGE } from '../../../include/utils/timestamp.ts';
import { DatumGetIntervalP, DatumGetTimestamp, DatumGetTimestampTz, IntervalPGetDatum, TimestampGetDatum, TimestampTzGetDatum } from '../../../include/utils/timestamp.inline.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, elemAt, isinf, memcpy, memset, newArray, newBytes, numbers, setPlain } from '../../../runtime/c.ts';
import { ordinary, setDate, setTime, splitDay, writeSpan } from '../../../runtime/clock.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetBool, DatumGetCString, DatumGetFloat8, DatumGetInt32, DatumGetPointer, Float8GetDatum, Int32GetDatum, Int64GetDatum, ObjectIdGetDatum, VARDATA_ANY, VARSIZE_ANY_EXHDR } from '../../../runtime/datum.ts';
import { elog, ereport, errsave } from '../../../runtime/error.ts';
import { __ctype_b_loc, fabs, floor, rint, strcpy, strlcpy } from '../../../runtime/libc.ts';
import { palloc } from '../../../runtime/memory.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import { gettimeofday } from '../../../runtime/sys.ts';
import { pg_get_timezone_offset, pg_gmtime, pg_localtime } from '../../../timezone/localtime.ts';
import { session_timezone } from '../../../timezone/pgtz.ts';
import { pg_strftime } from '../../../timezone/strftime.ts';
import type { NumericData } from './numeric.ts';
import type { INT128 } from '../../../include/common/int128.ts';
import type { TimeOffset, Timestamp, TimestampTz, fsec_t } from '../../../include/datatype/timestamp.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { FuncCallContext } from '../../../include/funcapi.ts';
import type { ReturnSetInfo } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { List } from '../../../include/nodes/pg_list.ts';
import type { Const, FuncExpr } from '../../../include/nodes/primnodes.ts';
import type { SupportRequestRows, SupportRequestSimplify } from '../../../include/nodes/supportnodes.ts';
import type { pg_time_t } from '../../../include/pgtime.ts';
import type { pg_tz } from '../../../include/pgtz.ts';
import type { RelationData } from '../../../include/utils/rel.ts';
import type { SkipSupportData } from '../../../include/utils/skipsupport.ts';
import type { SortSupportData } from '../../../include/utils/sortsupport.ts';

export class generate_series_timestamp_fctx extends Struct {
  current: Timestamp = 0n;
  finish: Timestamp = 0n;
  step: Interval = Interval.alloc();
  step_sign: number = 0;
  $copy(s: any): void { this.current = s.current; this.finish = s.finish; this.step.$set(s.step); this.step_sign = s.step_sign; }
  $clear(): void { this.current = 0n; this.finish = 0n; memset(this.step, 0, Interval.$size); this.step_sign = 0; }
  static at(p: generate_series_timestamp_fctx, i: number): generate_series_timestamp_fctx { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["current", 0, "i64", 0], ["finish", 8, "i64", 0], ["step", 16, "mem", 0, () => Interval], ["step_sign", 32, "i32", 0]];
}

export class generate_series_timestamptz_fctx extends Struct {
  current: TimestampTz = 0n;
  finish: TimestampTz = 0n;
  step: Interval = Interval.alloc();
  step_sign: number = 0;
  attimezone: pg_tz = null;
  $copy(s: any): void { this.current = s.current; this.finish = s.finish; this.step.$set(s.step); this.step_sign = s.step_sign; this.attimezone = s.attimezone; }
  $clear(): void { this.current = 0n; this.finish = 0n; memset(this.step, 0, Interval.$size); this.step_sign = 0; this.attimezone = null; }
  static at(p: generate_series_timestamptz_fctx, i: number): generate_series_timestamptz_fctx { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["current", 0, "i64", 0], ["finish", 8, "i64", 0], ["step", 16, "mem", 0, () => Interval], ["step_sign", 32, "i32", 0], ["attimezone", 40, "ptr", 0]];
}

/**
 * The transition datatype for interval aggregates is declared as internal.
 * It's a pointer to an IntervalAggState allocated in the aggregate context.
 */
export class IntervalAggState extends Struct {
  /** count of finite intervals processed */
  N: bigint = 0n;
  /** sum of finite intervals processed */
  sumX: Interval = Interval.alloc();
  /** count of +infinity intervals */
  pInfcount: bigint = 0n;
  /** count of -infinity intervals */
  nInfcount: bigint = 0n;
  $copy(s: any): void { this.N = s.N; this.sumX.$set(s.sumX); this.pInfcount = s.pInfcount; this.nInfcount = s.nInfcount; }
  $clear(): void { this.N = 0n; memset(this.sumX, 0, Interval.$size); this.pInfcount = 0n; this.nInfcount = 0n; }
  static at(p: IntervalAggState, i: number): IntervalAggState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["N", 0, "i64", 0], ["sumX", 8, "mem", 0, () => Interval], ["pInfcount", 24, "i64", 0], ["nInfcount", 32, "i64", 0]];
}

/** For error reports. */
const $c = 'timestamp.c';

// Set at postmaster start
export let PgStartTime: TimestampTz = 0n;
export function set_PgStartTime(v: TimestampTz): TimestampTz { return (PgStartTime = v); }

// Set at configuration reload
export let PgReloadTime: TimestampTz = 0n;
export function set_PgReloadTime(v: TimestampTz): TimestampTz { return (PgReloadTime = v); }

// The transition datatype for interval aggregates is declared as internal.
// It's a pointer to an IntervalAggState allocated in the aggregate context.

// count of finite intervals processed

// sum of finite intervals processed

// These counts are *not* included in N!  Use IA_TOTAL_COUNT() as needed

// count of +infinity intervals

// count of -infinity intervals

/** common code for timestamptypmodin and timestamptztypmodin */
export function anytimestamp_typmodin(istz: boolean, ta: ArrayType): number {
  let tl: Arr<number> = null;
  const n = [0];
  tl = ArrayGetIntegerTypmods(ta, n);
  // we're not too tense about good error message here because grammar
  // shouldn't allow wrong number of modifiers for TIMESTAMP
  if (n[0] !== 1) {
    throw ereport(21, $c, 107, 'anytimestamp_typmodin')(errcode(50856066), errmsg("invalid type modifier"));
  }
  return anytimestamp_typmod_check(istz, tl[0]);
}

/** exported so parse_expr.c can use it */
export function anytimestamp_typmod_check(istz: boolean, typmod: number): number {
  if (typmod < 0) {
    throw ereport(21, $c, 119, 'anytimestamp_typmod_check')(errcode(50856066), errmsg("TIMESTAMP(%d)%s precision must not be negative", typmod, istz ? $(" WITH TIME ZONE") : $("")));
  }
  if (typmod > MAX_TIMESTAMP_PRECISION) {
    ereport(19, $c, 125, 'anytimestamp_typmod_check')?.(errcode(50856066), errmsg("TIMESTAMP(%d)%s precision reduced to maximum allowed, %d", typmod, istz ? $(" WITH TIME ZONE") : $(""), 6));
    typmod = MAX_TIMESTAMP_PRECISION;
  }
  return typmod;
}

/** common code for timestamptypmodout and timestamptztypmodout */
export function anytimestamp_typmodout(istz: boolean, typmod: number): Ptr {
  const tz: Ptr = istz ? $(" with time zone") : $(" without time zone");
  if (typmod >= 0) {
    return psprintf("(%d)%s", typmod, tz);
  } else {
    return pstrdup(tz);
  }
}

// USER I/O ROUTINES                             *

/**
 * timestamp_in()
 * Convert a string to internal form.
 */
export function timestamp_in(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: Ptr = DatumGetCString(fcinfo.args[0].value);
  const typmod: number = DatumGetInt32(fcinfo.args[2].value);
  const escontext: Node = fcinfo.context;
  const result = [0n];
  const fsec = [0];
  const tt = new pg_tm();
  const tm: pg_tm = tt;
  const tz = [0];
  const dtype = [0];
  const nf = [0];
  let dterr: number = 0;
  const workbuf = newBytes(153);
  const ftype = numbers(Int32Array, 25);
  const field: Arr<Ptr> = newArray(25, null);
  dterr = ParseDateTime(str, workbuf, 153, field, ftype, MAXDATEFIELDS, nf);
  const extra = new DateTimeErrorExtra();
  if (dterr === 0) {
    dterr = DecodeDateTime(field, ftype, nf[0], dtype, tm, fsec, tz, extra);
  }
  if (dterr !== 0) {
    DateTimeParseError(dterr, extra, str, $("timestamp"), escontext);
    fcinfo.isnull = true;
    return 0;
  }
  switch (dtype[0]) {
    case DTK_DATE:
      if (tm2timestamp(tm, fsec[0], null, result) !== 0) {
        errsave(escontext, $c, 194, 'timestamp_in')?.(errcode(134217858), errmsg("timestamp out of range: \"%s\"", str));
        return 0;
      }
      break;
    case DTK_EPOCH:
      result[0] = SetEpochTimestamp();
      break;
    case DTK_LATE:
      result[0] = 9223372036854775807n;
      break;
    case DTK_EARLY:
      result[0] = -9223372036854775808n;
      break;
    default:
      throw elog(21, $c, 212, 'timestamp_in')("unexpected dtype %d while parsing timestamp \"%s\"", dtype[0], str);
      result[0] = 9223372036854775807n;
  }
  AdjustTimestampForTypmod(result, typmod, escontext);
  return TimestampGetDatum(result[0]);
}

/**
 * timestamp_out()
 * Convert a timestamp to external form.
 */
export function timestamp_out(fcinfo: FunctionCallInfoBaseData): Datum {
  const timestamp: Timestamp = DatumGetTimestamp(fcinfo.args[0].value);
  let result: Ptr = null;
  const tt = new pg_tm();
  const tm: pg_tm = tt;
  const fsec = [0];
  const buf = newBytes(129);
  if (timestamp === -9223372036854775808n || timestamp === 9223372036854775807n) {
    EncodeSpecialTimestamp(timestamp, buf);
  } else if (timestamp2tm(timestamp, null, tm, fsec, null, null) === 0) {
    EncodeDateTime(tm, fsec[0], false, 0, null, DateStyle, buf);
  } else {
    throw ereport(21, $c, 241, 'timestamp_out')(errcode(134217858), errmsg("timestamp out of range"));
  }
  result = pstrdup(buf);
  return CStringGetDatum(result);
}

/** timestamp_recv      - converts external binary format to timestamp */
export function timestamp_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  const typmod: number = DatumGetInt32(fcinfo.args[2].value);
  const timestamp = [0n];
  const tt = new pg_tm();
  const tm: pg_tm = tt;
  const fsec = [0];
  timestamp[0] = pq_getmsgint64(buf);
  // range check: see if timestamp_out would like it
  if (timestamp[0] === -9223372036854775808n || timestamp[0] === 9223372036854775807n) {
  // ok
  } else if (timestamp2tm(timestamp[0], null, tm, fsec, null, null) !== 0 || !(-211813488000000000n <= timestamp[0] && timestamp[0] < 9223371331200000000n)) {
    throw ereport(21, $c, 273, 'timestamp_recv')(errcode(134217858), errmsg("timestamp out of range"));
  }
  AdjustTimestampForTypmod(timestamp, typmod, null);
  return TimestampGetDatum(timestamp[0]);
}

/** timestamp_send      - converts timestamp to binary format */
export function timestamp_send(fcinfo: FunctionCallInfoBaseData): Datum {
  const timestamp: Timestamp = DatumGetTimestamp(fcinfo.args[0].value);
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendint64(buf, BigInt.asUintN(64, timestamp));
  return pq_endtypsend(buf) ?? 0;
}

export function timestamptypmodin(fcinfo: FunctionCallInfoBaseData): Datum {
  const ta: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  return Int32GetDatum(anytimestamp_typmodin(false, ta));
}

export function timestamptypmodout(fcinfo: FunctionCallInfoBaseData): Datum {
  const typmod: number = DatumGetInt32(fcinfo.args[0].value);
  return CStringGetDatum(anytimestamp_typmodout(false, typmod));
}

/**
 * timestamp_support()
 *
 * Planner support function for the timestamp_scale() and timestamptz_scale()
 * length coercion functions (we need not distinguish them here).
 */
export function timestamp_support(fcinfo: FunctionCallInfoBaseData): Datum {
  const rawreq: Node = DatumGetPointer(fcinfo.args[0].value);
  let ret: Node = null;
  if (rawreq.type === T_SupportRequestSimplify) {
    const req: SupportRequestSimplify = rawreq as any as SupportRequestSimplify;
    ret = TemporalSimplify(MAX_TIMESTAMP_PRECISION, req.fcall as any as Node);
  }
  return ret ?? 0;
}

/**
 * timestamp_scale()
 * Adjust time type for specified scale factor.
 * Used by PostgreSQL type system to stuff columns.
 */
export function timestamp_scale(fcinfo: FunctionCallInfoBaseData): Datum {
  const timestamp: Timestamp = DatumGetTimestamp(fcinfo.args[0].value);
  const typmod: number = DatumGetInt32(fcinfo.args[1].value);
  const result = [0n];
  result[0] = timestamp;
  if (!AdjustTimestampForTypmod(result, typmod, fcinfo.context)) {
    fcinfo.isnull = true;
    return 0;
  }
  return TimestampGetDatum(result[0]);
}

/**
 * AdjustTimestampForTypmod --- round off a timestamp to suit given typmod
 * Works for either timestamp or timestamptz.
 *
 * Returns true on success, false on failure (if escontext points to an
 * ErrorSaveContext; otherwise errors are thrown).
 */
let AdjustTimestampForTypmod$TimestampScales: Arr<bigint> = new BigInt64Array([1000000n, 100000n, 10000n, 1000n, 100n, 10n, 1n]);
let AdjustTimestampForTypmod$TimestampOffsets: Arr<bigint> = new BigInt64Array([500000n, 50000n, 5000n, 500n, 50n, 5n, 0n]);

export function AdjustTimestampForTypmod(time: Arr<Timestamp>, typmod: number, escontext: Node): boolean {
  if (!(time[0] === -9223372036854775808n || time[0] === 9223372036854775807n) && typmod !== -1 && typmod !== MAX_TIMESTAMP_PRECISION) {
    if (typmod < 0 || typmod > MAX_TIMESTAMP_PRECISION) {
      errsave(escontext, $c, 389, 'AdjustTimestampForTypmod')?.(errcode(50856066), errmsg("timestamp(%d) precision must be between %d and %d", typmod, 0, 6));
      return false;
    }
    if (time[0] >= 0n) {
      time[0] = BigInt.asIntN(64, BigInt.asIntN(64, time[0] + AdjustTimestampForTypmod$TimestampOffsets[typmod]) / AdjustTimestampForTypmod$TimestampScales[typmod] * AdjustTimestampForTypmod$TimestampScales[typmod]);
    } else {
      time[0] = BigInt.asIntN(64, -BigInt.asIntN(64, BigInt.asIntN(64, BigInt.asIntN(64, -time[0]) + AdjustTimestampForTypmod$TimestampOffsets[typmod]) / AdjustTimestampForTypmod$TimestampScales[typmod] * AdjustTimestampForTypmod$TimestampScales[typmod]));
    }
  }
  return true;
}

/**
 * timestamptz_in()
 * Convert a string to internal form.
 */
export function timestamptz_in(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: Ptr = DatumGetCString(fcinfo.args[0].value);
  const typmod: number = DatumGetInt32(fcinfo.args[2].value);
  const escontext: Node = fcinfo.context;
  const result = [0n];
  const fsec = [0];
  const tt = new pg_tm();
  const tm: pg_tm = tt;
  const tz = [0];
  const dtype = [0];
  const nf = [0];
  let dterr: number = 0;
  const workbuf = newBytes(153);
  const ftype = numbers(Int32Array, 25);
  const field: Arr<Ptr> = newArray(25, null);
  dterr = ParseDateTime(str, workbuf, 153, field, ftype, MAXDATEFIELDS, nf);
  const extra = new DateTimeErrorExtra();
  if (dterr === 0) {
    dterr = DecodeDateTime(field, ftype, nf[0], dtype, tm, fsec, tz, extra);
  }
  if (dterr !== 0) {
    DateTimeParseError(dterr, extra, str, $("timestamp with time zone"), escontext);
    fcinfo.isnull = true;
    return 0;
  }
  switch (dtype[0]) {
    case DTK_DATE:
      if (tm2timestamp(tm, fsec[0], tz, result) !== 0) {
        errsave(escontext, $c, 451, 'timestamptz_in')?.(errcode(134217858), errmsg("timestamp out of range: \"%s\"", str));
        return 0;
      }
      break;
    case DTK_EPOCH:
      result[0] = SetEpochTimestamp();
      break;
    case DTK_LATE:
      result[0] = 9223372036854775807n;
      break;
    case DTK_EARLY:
      result[0] = -9223372036854775808n;
      break;
    default:
      throw elog(21, $c, 469, 'timestamptz_in')("unexpected dtype %d while parsing timestamptz \"%s\"", dtype[0], str);
      result[0] = 9223372036854775807n;
  }
  AdjustTimestampForTypmod(result, typmod, escontext);
  return TimestampTzGetDatum(result[0]);
}

/**
 * Try to parse a timezone specification, and return its timezone offset value
 * if it's acceptable.  Otherwise, an error is thrown.
 *
 * Note: some code paths update tm->tm_isdst, and some don't; current callers
 * don't care, so we don't bother being consistent.
 */
export function parse_sane_timezone(tm: pg_tm, zone: Ptr): number {
  let dterr: number = 0;
  const tz = [0];
  const tzname = newBytes(256);
  text_to_cstring_buffer(zone, tzname, 256);
  // Look up the requested timezone.  First we try to interpret it as a
  // numeric timezone specification; if DecodeTimezone decides it doesn't
  // like the format, we try timezone abbreviations and names.
  //
  // Note pg_tzset happily parses numeric input that DecodeTimezone would
  // reject.  To avoid having it accept input that would otherwise be seen
  // as invalid, it's enough to disallow having a digit in the first
  // position of our input string.
  if (__ctype_b_loc()[0][tzname.$m.i8[tzname.$o] & 0xff] & _ISdigit) {
    throw ereport(21, $c, 506, 'parse_sane_timezone')(errcode(50856066), errmsg("invalid input syntax for type %s: \"%s\"", "numeric time zone", tzname), errhint("Numeric time zones must have \"-\" or \"+\" as first character."));
  }
  dterr = DecodeTimezone(tzname, tz);
  if (dterr !== 0) {
    let type: number = 0;
    const val = [0];
    const tzp = [null] as Arr<pg_tz>;
    if (dterr === DTERR_TZDISP_OVERFLOW) {
      throw ereport(21, $c, 520, 'parse_sane_timezone')(errcode(50856066), errmsg("numeric time zone \"%s\" out of range", tzname));
    } else if (dterr !== DTERR_BAD_FORMAT) {
      throw ereport(21, $c, 524, 'parse_sane_timezone')(errcode(50856066), errmsg("time zone \"%s\" not recognized", tzname));
    }
    type = DecodeTimezoneName(tzname, val, tzp);
    if (type === TZNAME_FIXED_OFFSET) {
      // fixed-offset abbreviation
      tz[0] = -val[0];
    } else if (type === TZNAME_DYNTZ) {
      // dynamic-offset abbreviation, resolve using specified time
      tz[0] = DetermineTimeZoneAbbrevOffset(tm, tzname, tzp[0]);
    } else {
      // full zone name
      tz[0] = DetermineTimeZoneOffset(tm, tzp[0]);
    }
  }
  return tz[0];
}

/**
 * Look up the requested timezone, returning a pg_tz struct.
 *
 * This is the same as DecodeTimezoneNameToTz, but starting with a text Datum.
 */
export function lookup_timezone(zone: Ptr): pg_tz {
  const tzname = newBytes(256);
  text_to_cstring_buffer(zone, tzname, 256);
  return DecodeTimezoneNameToTz(tzname);
}

/**
 * make_timestamp_internal
 *   workhorse for make_timestamp and make_timestamptz
 */
export function make_timestamp_internal(year: number, month: number, day: number, hour: number, min: number, sec: number): Timestamp {
  let $b: bigint;
  let date: TimeOffset = 0n;
  let time: TimeOffset = 0n;
  let dterr: number = 0;
  let bc: boolean = false;
  let result: Timestamp = 0n;
  const tm = new pg_tm();
  tm.tm_year = year;
  tm.tm_mon = month;
  tm.tm_mday = day;
  // Handle negative years as BC
  if (tm.tm_year < 0) {
    bc = true;
    tm.tm_year = -tm.tm_year | 0;
  }
  dterr = ValidateDate(DTK_DATE_M, false, false, bc, tm);
  if (dterr !== 0) {
    throw ereport(21, $c, 594, 'make_timestamp_internal')(errcode(134217858), errmsg("date field value out of range: %d-%02d-%02d", year, month, day));
  }
  if (!((tm.tm_year > -4713 || tm.tm_year === -4713 && tm.tm_mon >= 11) && (tm.tm_year < 5874898 || tm.tm_year === 5874898 && tm.tm_mon < 6))) {
    throw ereport(21, $c, 600, 'make_timestamp_internal')(errcode(134217858), errmsg("date out of range: %d-%02d-%02d", year, month, day));
  }
  date = BigInt(date2j(tm.tm_year, tm.tm_mon, tm.tm_mday) - POSTGRES_EPOCH_JDATE);
  // Check for time overflow
  if (float_time_overflows(hour, min, sec)) {
    throw ereport(21, $c, 609, 'make_timestamp_internal')(errcode(134217858), errmsg("time field value out of range: %d:%02d:%02g", hour, min, sec));
  }
  // This should match tm2time
  time = BigInt.asIntN(64, BigInt((hour * MINS_PER_HOUR + min) * SECS_PER_MINUTE * USECS_PER_SEC) + BigInt(Math.trunc(rint(sec * USECS_PER_SEC))));
  if (($b = date * 86400000000n) !== (result = BigInt.asIntN(64, $b)) || ($b = result + time) !== (result = BigInt.asIntN(64, $b))) {
    throw ereport(21, $c, 620, 'make_timestamp_internal')(errcode(134217858), errmsg("timestamp out of range: %d-%02d-%02d %d:%02d:%02g", year, month, day, hour, min, sec));
  }
  // final range check catches just-out-of-range timestamps
  if (!(-211813488000000000n <= result && result < 9223371331200000000n)) {
    throw ereport(21, $c, 628, 'make_timestamp_internal')(errcode(134217858), errmsg("timestamp out of range: %d-%02d-%02d %d:%02d:%02g", year, month, day, hour, min, sec));
  }
  return result;
}

/** make_timestamp() - timestamp constructor */
export function make_timestamp(fcinfo: FunctionCallInfoBaseData): Datum {
  const year: number = DatumGetInt32(fcinfo.args[0].value);
  const month: number = DatumGetInt32(fcinfo.args[1].value);
  const mday: number = DatumGetInt32(fcinfo.args[2].value);
  const hour: number = DatumGetInt32(fcinfo.args[3].value);
  const min: number = DatumGetInt32(fcinfo.args[4].value);
  const sec: number = DatumGetFloat8(fcinfo.args[5].value);
  let result: Timestamp = 0n;
  result = make_timestamp_internal(year, month, mday, hour, min, sec);
  return TimestampGetDatum(result);
}

/** make_timestamptz() - timestamp with time zone constructor */
export function make_timestamptz(fcinfo: FunctionCallInfoBaseData): Datum {
  const year: number = DatumGetInt32(fcinfo.args[0].value);
  const month: number = DatumGetInt32(fcinfo.args[1].value);
  const mday: number = DatumGetInt32(fcinfo.args[2].value);
  const hour: number = DatumGetInt32(fcinfo.args[3].value);
  const min: number = DatumGetInt32(fcinfo.args[4].value);
  const sec: number = DatumGetFloat8(fcinfo.args[5].value);
  let result: Timestamp = 0n;
  result = make_timestamp_internal(year, month, mday, hour, min, sec);
  return TimestampTzGetDatum(timestamp2timestamptz(result));
}

/**
 * Construct a timestamp with time zone.
 *   As above, but the time zone is specified as seventh argument.
 */
export function make_timestamptz_at_timezone(fcinfo: FunctionCallInfoBaseData): Datum {
  const year: number = DatumGetInt32(fcinfo.args[0].value);
  const month: number = DatumGetInt32(fcinfo.args[1].value);
  const mday: number = DatumGetInt32(fcinfo.args[2].value);
  const hour: number = DatumGetInt32(fcinfo.args[3].value);
  const min: number = DatumGetInt32(fcinfo.args[4].value);
  const sec: number = DatumGetFloat8(fcinfo.args[5].value);
  const zone: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[6].value));
  let result: TimestampTz = 0n;
  let timestamp: Timestamp = 0n;
  let tz: number = 0;
  const fsec = [0];
  timestamp = make_timestamp_internal(year, month, mday, hour, min, sec);
  const tt = new pg_tm();
  if (timestamp2tm(timestamp, null, tt, fsec, null, null) !== 0) {
    throw ereport(21, $c, 701, 'make_timestamptz_at_timezone')(errcode(134217858), errmsg("timestamp out of range"));
  }
  tz = parse_sane_timezone(tt, zone);
  result = dt2local(timestamp, -tz);
  if (!(-211813488000000000n <= result && result < 9223371331200000000n)) {
    throw ereport(21, $c, 710, 'make_timestamptz_at_timezone')(errcode(134217858), errmsg("timestamp out of range"));
  }
  return TimestampTzGetDatum(result);
}

/**
 * to_timestamp(double precision)
 * Convert UNIX epoch to timestamptz.
 */
export function float8_timestamptz(fcinfo: FunctionCallInfoBaseData): Datum {
  let seconds: number = DatumGetFloat8(fcinfo.args[0].value);
  let result: TimestampTz = 0n;
  // Deal with NaN and infinite inputs ...
  if (Number.isNaN(seconds)) {
    throw ereport(21, $c, 729, 'float8_timestamptz')(errcode(134217858), errmsg("timestamp cannot be NaN"));
  }
  if (isinf(seconds)) {
    if (seconds < 0) {
      result = -9223372036854775808n;
    } else {
      result = 9223372036854775807n;
    }
  } else {
    // Out of range?
    if (seconds < SECS_PER_DAY * (DATETIME_MIN_JULIAN - UNIX_EPOCH_JDATE) || seconds >= SECS_PER_DAY * (TIMESTAMP_END_JULIAN - UNIX_EPOCH_JDATE)) {
      throw ereport(21, $c, 747, 'float8_timestamptz')(errcode(134217858), errmsg("timestamp out of range: \"%g\"", seconds));
    }
    // Convert UNIX epoch to Postgres epoch
    seconds -= (POSTGRES_EPOCH_JDATE - UNIX_EPOCH_JDATE) * SECS_PER_DAY;
    seconds = rint(seconds * USECS_PER_SEC);
    result = BigInt(Math.trunc(seconds));
    // Recheck in case roundoff produces something just out of range
    if (!(-211813488000000000n <= result && result < 9223371331200000000n)) {
      throw ereport(21, $c, 759, 'float8_timestamptz')(errcode(134217858), errmsg("timestamp out of range: \"%g\"", DatumGetFloat8(fcinfo.args[0].value)));
    }
  }
  return TimestampGetDatum(result);
}

/**
 * timestamptz_out()
 * Convert a timestamp to external form.
 */
export function timestamptz_out(fcinfo: FunctionCallInfoBaseData): Datum {
  const dt: TimestampTz = DatumGetTimestampTz(fcinfo.args[0].value);
  let result: Ptr = null;
  const tz = [0];
  const tt = new pg_tm();
  const tm: pg_tm = tt;
  const fsec = [0];
  const tzn = [null] as Arr<Ptr>;
  const buf = newBytes(129);
  if (dt === -9223372036854775808n || dt === 9223372036854775807n) {
    EncodeSpecialTimestamp(dt, buf);
  } else if (timestamp2tm(dt, tz, tm, fsec, tzn, null) === 0) {
    EncodeDateTime(tm, fsec[0], true, tz[0], tzn[0], DateStyle, buf);
  } else {
    throw ereport(21, $c, 789, 'timestamptz_out')(errcode(134217858), errmsg("timestamp out of range"));
  }
  result = pstrdup(buf);
  return CStringGetDatum(result);
}

/** timestamptz_recv      - converts external binary format to timestamptz */
export function timestamptz_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  const typmod: number = DatumGetInt32(fcinfo.args[2].value);
  const timestamp = [0n];
  const tz = [0];
  const tt = new pg_tm();
  const tm: pg_tm = tt;
  const fsec = [0];
  timestamp[0] = pq_getmsgint64(buf);
  // range check: see if timestamptz_out would like it
  if (timestamp[0] === -9223372036854775808n || timestamp[0] === 9223372036854775807n) {
  // ok
  } else if (timestamp2tm(timestamp[0], tz, tm, fsec, null, null) !== 0 || !(-211813488000000000n <= timestamp[0] && timestamp[0] < 9223371331200000000n)) {
    throw ereport(21, $c, 822, 'timestamptz_recv')(errcode(134217858), errmsg("timestamp out of range"));
  }
  AdjustTimestampForTypmod(timestamp, typmod, null);
  return TimestampTzGetDatum(timestamp[0]);
}

/** timestamptz_send      - converts timestamptz to binary format */
export function timestamptz_send(fcinfo: FunctionCallInfoBaseData): Datum {
  const timestamp: TimestampTz = DatumGetTimestampTz(fcinfo.args[0].value);
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendint64(buf, BigInt.asUintN(64, timestamp));
  return pq_endtypsend(buf) ?? 0;
}

export function timestamptztypmodin(fcinfo: FunctionCallInfoBaseData): Datum {
  const ta: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  return Int32GetDatum(anytimestamp_typmodin(true, ta));
}

export function timestamptztypmodout(fcinfo: FunctionCallInfoBaseData): Datum {
  const typmod: number = DatumGetInt32(fcinfo.args[0].value);
  return CStringGetDatum(anytimestamp_typmodout(true, typmod));
}

/**
 * timestamptz_scale()
 * Adjust time type for specified scale factor.
 * Used by PostgreSQL type system to stuff columns.
 */
export function timestamptz_scale(fcinfo: FunctionCallInfoBaseData): Datum {
  const timestamp: TimestampTz = DatumGetTimestampTz(fcinfo.args[0].value);
  const typmod: number = DatumGetInt32(fcinfo.args[1].value);
  const result = [0n];
  result[0] = timestamp;
  if (!AdjustTimestampForTypmod(result, typmod, fcinfo.context)) {
    fcinfo.isnull = true;
    return 0;
  }
  return TimestampTzGetDatum(result[0]);
}

/**
 * interval_in()
 * Convert a string to internal form.
 *
 * External format(s):
 * Uses the generic date/time parsing and decoding routines.
 */
export function interval_in(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: Ptr = DatumGetCString(fcinfo.args[0].value);
  const typmod: number = DatumGetInt32(fcinfo.args[2].value);
  const escontext: Node = fcinfo.context;
  let result: Interval = null;
  const tt = new pg_itm_in();
  const itm_in: pg_itm_in = tt;
  const dtype = [0];
  const nf = [0];
  let range: number = 0;
  let dterr: number = 0;
  itm_in.tm_year = 0;
  itm_in.tm_mon = 0;
  itm_in.tm_mday = 0;
  itm_in.tm_usec = 0n;
  if (typmod >= 0) {
    range = typmod >> 16 & 0x7fff;
  } else {
    range = INTERVAL_FULL_RANGE;
  }
  const workbuf = newBytes(256);
  const ftype = numbers(Int32Array, 25);
  const field: Arr<Ptr> = newArray(25, null);
  dterr = ParseDateTime(str, workbuf, 256, field, ftype, MAXDATEFIELDS, nf);
  if (dterr === 0) {
    dterr = DecodeInterval(field, ftype, nf[0], range, dtype, itm_in);
  }
  // if those functions think it's a bad format, try ISO8601 style
  if (dterr === DTERR_BAD_FORMAT) {
    dterr = DecodeISO8601Interval(str, dtype, itm_in);
  }
  if (dterr !== 0) {
    if (dterr === DTERR_FIELD_OVERFLOW) {
      dterr = DTERR_INTERVAL_OVERFLOW;
    }
    const extra = new DateTimeErrorExtra();
    DateTimeParseError(dterr, extra, str, $("interval"), escontext);
    fcinfo.isnull = true;
    return 0;
  }
  result = Interval.palloc();
  switch (dtype[0]) {
    case DTK_DELTA:
      if (itmin2interval(itm_in, result) !== 0) {
        errsave(escontext, $c, 946, 'interval_in')?.(errcode(134217858), errmsg("interval out of range"));
        return 0;
      }
      break;
    case DTK_LATE:
      result.time = 9223372036854775807n;
      result.day = 2147483647;
      result.month = 2147483647;
      break;
    case DTK_EARLY:
      result.time = -9223372036854775808n;
      result.day = -2147483648;
      result.month = -2147483648;
      break;
    default:
      throw elog(21, $c, 960, 'interval_in')("unexpected dtype %d while parsing interval \"%s\"", dtype[0], str);
  }
  AdjustIntervalForTypmod(result, typmod, escontext);
  return IntervalPGetDatum(result);
}

/**
 * interval_out()
 * Convert a time span to external form.
 */
export function interval_out(fcinfo: FunctionCallInfoBaseData): Datum {
  const span: Interval = DatumGetIntervalP(fcinfo.args[0].value);
  let result: Ptr = null;
  const tt = new pg_itm();
  const itm: pg_itm = tt;
  const buf = newBytes(129);
  if (span.month === -2147483648 && span.day === -2147483648 && span.time === -9223372036854775808n || span.month === 2147483647 && span.day === 2147483647 && span.time === 9223372036854775807n) {
    EncodeSpecialInterval(span, buf);
  } else {
    interval2itm(setPlain(Interval.alloc(), span, 16), itm);
    EncodeInterval(itm, IntervalStyle, buf);
  }
  result = pstrdup(buf);
  return CStringGetDatum(result);
}

/** interval_recv      - converts external binary format to interval */
export function interval_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  const typmod: number = DatumGetInt32(fcinfo.args[2].value);
  let interval: Interval = null;
  interval = Interval.palloc();
  interval.time = pq_getmsgint64(buf);
  interval.day = pq_getmsgint(buf, 4) | 0;
  interval.month = pq_getmsgint(buf, 4) | 0;
  AdjustIntervalForTypmod(interval, typmod, null);
  return IntervalPGetDatum(interval);
}

/** interval_send      - converts interval to binary format */
export function interval_send(fcinfo: FunctionCallInfoBaseData): Datum {
  const interval: Interval = DatumGetIntervalP(fcinfo.args[0].value);
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendint64(buf, BigInt.asUintN(64, interval.time));
  pq_sendint32(buf, interval.day >>> 0);
  pq_sendint32(buf, interval.month >>> 0);
  return pq_endtypsend(buf) ?? 0;
}

/**
 * The interval typmod stores a "range" in its high 16 bits and a "precision"
 * in its low 16 bits.  Both contribute to defining the resolution of the
 * type.  Range addresses resolution granules larger than one second, and
 * precision specifies resolution below one second.  This representation can
 * express all SQL standard resolutions, but we implement them all in terms of
 * truncating rightward from some position.  Range is a bitmap of permitted
 * fields, but only the temporally-smallest such field is significant to our
 * calculations.  Precision is a count of sub-second decimal places to retain.
 * Setting all bits (INTERVAL_FULL_PRECISION) gives the same truncation
 * semantics as choosing MAX_INTERVAL_PRECISION.
 */
export function intervaltypmodin(fcinfo: FunctionCallInfoBaseData): Datum {
  const ta: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  let tl: Arr<number> = null;
  const n = [0];
  let typmod: number = 0;
  tl = ArrayGetIntegerTypmods(ta, n);
  // tl[0] - interval range (fields bitmask)  tl[1] - precision (optional)
  //
  // Note we must validate tl[0] even though it's normally guaranteed
  // correct by the grammar --- consider SELECT 'foo'::"interval"(1000).
  if (n[0] > 0) {
    switch (tl[0]) {
      case 4:
      case 2:
      case 8:
      case 1024:
      case 2048:
      case 4096:
      case 6:
      case 1032:
      case 3080:
      case 7176:
      case 3072:
      case 7168:
      case 6144:
      case INTERVAL_FULL_RANGE:
        // all OK
        break;
      default:
        throw ereport(21, $c, 1084, 'intervaltypmodin')(errcode(50856066), errmsg("invalid INTERVAL type modifier"));
    }
  }
  if (n[0] === 1) {
    if (tl[0] !== INTERVAL_FULL_RANGE) {
      typmod = (tl[0] & 0x7fff) << 16 | 65535;
    } else {
      typmod = -1;
    }
  } else if (n[0] === 2) {
    if (tl[1] < 0) {
      throw ereport(21, $c, 1100, 'intervaltypmodin')(errcode(50856066), errmsg("INTERVAL(%d) precision must not be negative", tl[1]));
    }
    if (tl[1] > MAX_INTERVAL_PRECISION) {
      ereport(19, $c, 1106, 'intervaltypmodin')?.(errcode(50856066), errmsg("INTERVAL(%d) precision reduced to maximum allowed, %d", tl[1], 6));
      typmod = (tl[0] & 0x7fff) << 16 | 6;
    } else {
      typmod = (tl[0] & 0x7fff) << 16 | tl[1] & 0xffff;
    }
  } else {
    throw ereport(21, $c, 1117, 'intervaltypmodin')(errcode(50856066), errmsg("invalid INTERVAL type modifier"));
    typmod = 0; // keep compiler quiet
  }
  return Int32GetDatum(typmod);
}

export function intervaltypmodout(fcinfo: FunctionCallInfoBaseData): Datum {
  const typmod: number = DatumGetInt32(fcinfo.args[0].value);
  const res: Ptr = palloc(64);
  let fields: number = 0;
  let precision: number = 0;
  let fieldstr: Ptr = null;
  if (typmod < 0) {
    res.$m.i8[res.$o] = 0 /* \x0 */;
    return CStringGetDatum(res);
  }
  fields = typmod >> 16 & 0x7fff;
  precision = typmod & 0xffff;
  switch (fields) {
    case 4:
      fieldstr = $(" year");
      break;
    case 2:
      fieldstr = $(" month");
      break;
    case 8:
      fieldstr = $(" day");
      break;
    case 1024:
      fieldstr = $(" hour");
      break;
    case 2048:
      fieldstr = $(" minute");
      break;
    case 4096:
      fieldstr = $(" second");
      break;
    case 6:
      fieldstr = $(" year to month");
      break;
    case 1032:
      fieldstr = $(" day to hour");
      break;
    case 3080:
      fieldstr = $(" day to minute");
      break;
    case 7176:
      fieldstr = $(" day to second");
      break;
    case 3072:
      fieldstr = $(" hour to minute");
      break;
    case 7168:
      fieldstr = $(" hour to second");
      break;
    case 6144:
      fieldstr = $(" minute to second");
      break;
    case INTERVAL_FULL_RANGE:
      fieldstr = $("");
      break;
    default:
      throw elog(21, $c, 1189, 'intervaltypmodout')("invalid INTERVAL typmod: 0x%x", typmod);
      fieldstr = $("");
      break;
  }
  if (precision !== INTERVAL_FULL_PRECISION) {
    pg_snprintf(res, 64, "%s(%d)", fieldstr, precision);
  } else {
    pg_snprintf(res, 64, "%s", fieldstr);
  }
  return CStringGetDatum(res);
}

/**
 * Given an interval typmod value, return a code for the least-significant
 * field that the typmod allows to be nonzero, for instance given
 * INTERVAL DAY TO HOUR we want to identify "hour".
 *
 * The results should be ordered by field significance, which means
 * we can't use the dt.h macros YEAR etc, because for some odd reason
 * they aren't ordered that way.  Instead, arbitrarily represent
 * SECOND = 0, MINUTE = 1, HOUR = 2, DAY = 3, MONTH = 4, YEAR = 5.
 */
export function intervaltypmodleastfield(typmod: number): number {
  if (typmod < 0) {
    return 0; // SECOND
  }
  switch (typmod >> 16 & 0x7fff) {
    case 4:
      return 5; // YEAR
    case 2:
      return 4; // MONTH
    case 8:
      return 3; // DAY
    case 1024:
      return 2; // HOUR
    case 2048:
      return 1; // MINUTE
    case 4096:
      return 0; // SECOND
    case 6:
      return 4; // MONTH
    case 1032:
      return 2; // HOUR
    case 3080:
      return 1; // MINUTE
    case 7176:
      return 0; // SECOND
    case 3072:
      return 1; // MINUTE
    case 7168:
      return 0; // SECOND
    case 6144:
      return 0; // SECOND
    case INTERVAL_FULL_RANGE:
      return 0; // SECOND
    default:
      throw elog(21, $c, 1249, 'intervaltypmodleastfield')("invalid INTERVAL typmod: 0x%x", typmod);
      break;
  }
  return 0; // can't get here, but keep compiler quiet
}

/**
 * interval_support()
 *
 * Planner support function for interval_scale().
 *
 * Flatten superfluous calls to interval_scale().  The interval typmod is
 * complex to permit accepting and regurgitating all SQL standard variations.
 * For truncation purposes, it boils down to a single, simple granularity.
 */
export function interval_support(fcinfo: FunctionCallInfoBaseData): Datum {
  const rawreq: Node = DatumGetPointer(fcinfo.args[0].value);
  let ret: Node = null;
  if (rawreq.type === T_SupportRequestSimplify) {
    const req: SupportRequestSimplify = rawreq as any as SupportRequestSimplify;
    const expr: FuncExpr = req.fcall;
    let typmod: Node = null;
    typmod = list_nth_cell(expr.args, 1).ptr_value;
    if (typmod.type === T_Const && !(typmod as any as Const).constisnull) {
      const source: Node = list_nth_cell(expr.args, 0).ptr_value;
      const new_typmod: number = DatumGetInt32((typmod as any as Const).constvalue);
      let noop: boolean = false;
      if (new_typmod < 0) {
        noop = true;
      } else {
        const old_typmod: number = exprTypmod(source);
        let old_least_field: number = 0;
        let new_least_field: number = 0;
        let old_precis: number = 0;
        let new_precis: number = 0;
        old_least_field = intervaltypmodleastfield(old_typmod);
        new_least_field = intervaltypmodleastfield(new_typmod);
        if (old_typmod < 0) {
          old_precis = INTERVAL_FULL_PRECISION;
        } else {
          old_precis = old_typmod & 0xffff;
        }
        new_precis = new_typmod & 0xffff;
        // Cast is a no-op if least field stays the same or decreases
        // while precision stays the same or increases.  But
        // precision, which is to say, sub-second precision, only
        // affects ranges that include SECOND.
        noop = new_least_field <= old_least_field && (old_least_field > 0 || new_precis >= MAX_INTERVAL_PRECISION || new_precis >= old_precis);
        // SECOND
      }
      if (noop) {
        ret = relabel_to_typmod(source, new_typmod);
      }
    }
  }
  return ret ?? 0;
}

/**
 * interval_scale()
 * Adjust interval type for specified fields.
 * Used by PostgreSQL type system to stuff columns.
 */
export function interval_scale(fcinfo: FunctionCallInfoBaseData): Datum {
  const interval: Interval = DatumGetIntervalP(fcinfo.args[0].value);
  const typmod: number = DatumGetInt32(fcinfo.args[1].value);
  let result: Interval = null;
  result = Interval.palloc();
  setPlain(result, interval, 16);
  if (!AdjustIntervalForTypmod(result, typmod, fcinfo.context)) {
    fcinfo.isnull = true;
    return 0;
  }
  return IntervalPGetDatum(result);
}

/**
 * Adjust interval for specified precision, in both YEAR to SECOND
 * range and sub-second precision.
 *
 * Returns true on success, false on failure (if escontext points to an
 * ErrorSaveContext; otherwise errors are thrown).
 */
let AdjustIntervalForTypmod$IntervalScales: Arr<bigint> = new BigInt64Array([1000000n, 100000n, 10000n, 1000n, 100n, 10n, 1n]);
let AdjustIntervalForTypmod$IntervalOffsets: Arr<bigint> = new BigInt64Array([500000n, 50000n, 5000n, 500n, 50n, 5n, 0n]);

export function AdjustIntervalForTypmod(interval: Interval, typmod: number, escontext: Node): boolean {
  let $b: bigint;
  // Typmod has no effect on infinite intervals
  if (interval.month === -2147483648 && interval.day === -2147483648 && interval.time === -9223372036854775808n || interval.month === 2147483647 && interval.day === 2147483647 && interval.time === 9223372036854775807n) {
    return true;
  }
  // Unspecified range and precision? Then not necessary to adjust. Setting
  // typmod to -1 is the convention for all data types.
  if (typmod >= 0) {
    const range: number = typmod >> 16 & 0x7fff;
    const precision: number = typmod & 0xffff;
    // Our interpretation of intervals with a limited set of fields is
    // that fields to the right of the last one specified are zeroed out,
    // but those to the left of it remain valid.  Thus for example there
    // is no operational difference between INTERVAL YEAR TO MONTH and
    // INTERVAL MONTH.  In some cases we could meaningfully enforce that
    // higher-order fields are zero; for example INTERVAL DAY could reject
    // nonzero "month" field.  However that seems a bit pointless when we
    // can't do it consistently.  (We cannot enforce a range limit on the
    // highest expected field, since we do not have any equivalent of
    // SQL's <interval leading field precision>.)  If we ever decide to
    // revisit this, interval_support will likely require adjusting.
    //
    // Note: before PG 8.4 we interpreted a limited set of fields as
    // actually causing a "modulo" operation on a given value, potentially
    // losing high-order as well as low-order information.  But there is
    // no support for such behavior in the standard, and it seems fairly
    // undesirable on data consistency grounds anyway.  Now we only
    // perform truncation or rounding of low-order fields.
    if (range === INTERVAL_FULL_RANGE) {
      // Do nothing...
    } else if (range === 4) {
      interval.month = Math.trunc(interval.month / MONTHS_PER_YEAR) * MONTHS_PER_YEAR;
      interval.day = 0;
      interval.time = 0n;
    } else if (range === 2) {
      interval.day = 0;
      interval.time = 0n;
    // YEAR TO MONTH
    } else if (range === 6) {
      interval.day = 0;
      interval.time = 0n;
    } else if (range === 8) {
      interval.time = 0n;
    } else if (range === 1024) {
      interval.time = BigInt.asIntN(64, interval.time / 3600000000n * 3600000000n);
    } else if (range === 2048) {
      interval.time = BigInt.asIntN(64, interval.time / 60000000n * 60000000n);
    } else if (range === 4096) {
      // fractional-second rounding will be dealt with below
    // DAY TO HOUR
    } else if (range === 1032) {
      interval.time = BigInt.asIntN(64, interval.time / 3600000000n * 3600000000n);
    // DAY TO MINUTE
    } else if (range === 3080) {
      interval.time = BigInt.asIntN(64, interval.time / 60000000n * 60000000n);
    // DAY TO SECOND
    } else if (range === 7176) {
      // fractional-second rounding will be dealt with below
    // HOUR TO MINUTE
    } else if (range === 3072) {
      interval.time = BigInt.asIntN(64, interval.time / 60000000n * 60000000n);
    // HOUR TO SECOND
    } else if (range === 7168) {
      // fractional-second rounding will be dealt with below
    // MINUTE TO SECOND
    } else if (range === 6144) {
      // fractional-second rounding will be dealt with below
    } else {
      throw elog(21, $c, 1492, 'AdjustIntervalForTypmod')("unrecognized interval typmod: %d", typmod);
    }
    // Need to adjust sub-second precision?
    if (precision !== INTERVAL_FULL_PRECISION) {
      if (precision < 0 || precision > MAX_INTERVAL_PRECISION) {
        errsave(escontext, $c, 1498, 'AdjustIntervalForTypmod')?.(errcode(50856066), errmsg("interval(%d) precision must be between %d and %d", precision, 0, 6));
        return false;
      }
      if (interval.time >= 0n) {
        if (($b = interval.time + AdjustIntervalForTypmod$IntervalOffsets[precision]) !== (interval.time = BigInt.asIntN(64, $b))) {
          errsave(escontext, $c, 1508, 'AdjustIntervalForTypmod')?.(errcode(134217858), errmsg("interval out of range"));
          return false;
        }
        interval.time = BigInt.asIntN(64, interval.time - interval.time % AdjustIntervalForTypmod$IntervalScales[precision]);
      } else {
        if (($b = interval.time - AdjustIntervalForTypmod$IntervalOffsets[precision]) !== (interval.time = BigInt.asIntN(64, $b))) {
          errsave(escontext, $c, 1518, 'AdjustIntervalForTypmod')?.(errcode(134217858), errmsg("interval out of range"));
          return false;
        }
        interval.time = BigInt.asIntN(64, interval.time - interval.time % AdjustIntervalForTypmod$IntervalScales[precision]);
      }
    }
  }
  return true;
}

/** make_interval - numeric Interval constructor */
export function make_interval(fcinfo: FunctionCallInfoBaseData): Datum {
  let $n: number;
  let $b: bigint;
  let years: number = 0;
  let months: number = 0;
  let weeks: number = 0;
  let days: number = 0;
  let hours: number = 0;
  let mins: number = 0;
  let secs: number = 0;
  let result: Interval = null;
  out_of_range: {
    years = DatumGetInt32(fcinfo.args[0].value);
    months = DatumGetInt32(fcinfo.args[1].value);
    weeks = DatumGetInt32(fcinfo.args[2].value);
    days = DatumGetInt32(fcinfo.args[3].value);
    hours = DatumGetInt32(fcinfo.args[4].value);
    mins = DatumGetInt32(fcinfo.args[5].value);
    secs = DatumGetFloat8(fcinfo.args[6].value);
    // Reject out-of-range inputs.  We reject any input values that cause
    // integer overflow of the corresponding interval fields.
    if (isinf(secs) !== 0 || Number.isNaN(secs)) {
      break out_of_range;
    }
    result = Interval.palloc();
    // years and months -> months
    if (($n = years * MONTHS_PER_YEAR) !== (result.month = $n | 0) || ($n = result.month + months) !== (result.month = $n | 0)) {
      break out_of_range;
    }
    // weeks and days -> days
    if (($n = weeks * DAYS_PER_WEEK) !== (result.day = $n | 0) || ($n = result.day + days) !== (result.day = $n | 0)) {
      break out_of_range;
    }
    // hours and mins -> usecs (cannot overflow 64-bit)
    result.time = BigInt(hours * USECS_PER_HOUR + mins * USECS_PER_MINUTE);
    // secs -> usecs
    secs = rint(float8_mul(secs, USECS_PER_SEC));
    if (!(secs >= -9223372036854775808 && secs < -(-9223372036854775808)) || ($b = result.time + BigInt(Math.trunc(secs))) !== (result.time = BigInt.asIntN(64, $b))) {
      break out_of_range;
    }
    // make sure that the result is finite
    if (result.month === -2147483648 && result.day === -2147483648 && result.time === -9223372036854775808n || result.month === 2147483647 && result.day === 2147483647 && result.time === 9223372036854775807n) {
      break out_of_range;
    }
    return IntervalPGetDatum(result);
  }
  throw ereport(21, $c, 1579, 'make_interval')(errcode(134217858), errmsg("interval out of range"));
  fcinfo.isnull = true; // keep compiler quiet
  return 0;
}

/**
 * EncodeSpecialTimestamp()
 * Convert reserved timestamp data type to string.
 */
export function EncodeSpecialTimestamp(dt: Timestamp, str: Ptr): void {
  if (dt === -9223372036854775808n) {
    strcpy(str, $("-infinity"));
  } else if (dt === 9223372036854775807n) {
    strcpy(str, $("infinity"));
  } else {
    // shouldn't happen
    throw elog(21, $c, 1598, 'EncodeSpecialTimestamp')("invalid argument for EncodeSpecialTimestamp");
  }
}

export function EncodeSpecialInterval(interval: Interval, str: Ptr): void {
  if (interval.month === -2147483648 && interval.day === -2147483648 && interval.time === -9223372036854775808n) {
    strcpy(str, $("-infinity"));
  } else if (interval.month === 2147483647 && interval.day === 2147483647 && interval.time === 9223372036854775807n) {
    strcpy(str, $("infinity"));
  } else {
    // shouldn't happen
    throw elog(21, $c, 1609, 'EncodeSpecialInterval')("invalid argument for EncodeSpecialInterval");
  }
}

export function now(fcinfo: FunctionCallInfoBaseData): Datum {
  return TimestampTzGetDatum(GetCurrentTransactionStartTimestamp());
}

export function statement_timestamp(fcinfo: FunctionCallInfoBaseData): Datum {
  return TimestampTzGetDatum(GetCurrentStatementStartTimestamp());
}

export function clock_timestamp(fcinfo: FunctionCallInfoBaseData): Datum {
  return TimestampTzGetDatum(GetCurrentTimestamp());
}

export function pg_postmaster_start_time(fcinfo: FunctionCallInfoBaseData): Datum {
  return TimestampTzGetDatum(PgStartTime);
}

export function pg_conf_load_time(fcinfo: FunctionCallInfoBaseData): Datum {
  return TimestampTzGetDatum(PgReloadTime);
}

/**
 * GetCurrentTimestamp -- get the current operating system time
 *
 * Result is in the form of a TimestampTz value, and is expressed to the
 * full precision of the gettimeofday() syscall
 */
export function GetCurrentTimestamp(): TimestampTz {
  let result: TimestampTz = 0n;
  const tp = new timeval();
  gettimeofday(tp, null);
  result = BigInt.asIntN(64, BigInt(tp.tv_sec) - 946684800n);
  result = BigInt.asIntN(64, BigInt.asIntN(64, result * 1000000n) + BigInt(tp.tv_usec));
  return result;
}

/** GetSQLCurrentTimestamp -- implements CURRENT_TIMESTAMP, CURRENT_TIMESTAMP(n) */
export function GetSQLCurrentTimestamp(typmod: number): TimestampTz {
  const ts = [0n];
  ts[0] = GetCurrentTransactionStartTimestamp();
  if (typmod >= 0) {
    AdjustTimestampForTypmod(ts, typmod, null);
  }
  return ts[0];
}

/** GetSQLLocalTimestamp -- implements LOCALTIMESTAMP, LOCALTIMESTAMP(n) */
export function GetSQLLocalTimestamp(typmod: number): Timestamp {
  const ts = [0n];
  ts[0] = timestamptz2timestamp(GetCurrentTransactionStartTimestamp());
  if (typmod >= 0) {
    AdjustTimestampForTypmod(ts, typmod, null);
  }
  return ts[0];
}

/** timeofday(*) -- returns the current time as a text. */
export function timeofday(fcinfo: FunctionCallInfoBaseData): Datum {
  const tt = [0];
  let tm: pg_tm = null;
  const tp = new timeval();
  gettimeofday(tp, null);
  tt[0] = tp.tv_sec;
  tm = pg_localtime(tt, session_timezone);
  const part1 = newBytes(128);
  pg_strftime(part1, 128, $("%a %b %d %H:%M:%S"), tm);
  const part2 = newBytes(128);
  pg_strftime(part2, 128, $("%Y %Z"), tm);
  const buf = newBytes(266);
  pg_snprintf(buf, 266, "%s.%06d %s", part1, tp.tv_usec | 0, part2);
  return cstring_to_text(buf) ?? 0;
}

/**
 * TimestampDifference -- convert the difference between two timestamps
 *   into integer seconds and microseconds
 *
 * This is typically used to calculate a wait timeout for select(2),
 * which explains the otherwise-odd choice of output format.
 *
 * Both inputs must be ordinary finite timestamps (in current usage,
 * they'll be results from GetCurrentTimestamp()).
 *
 * We expect start_time <= stop_time.  If not, we return zeros,
 * since then we're already past the previously determined stop_time.
 */
export function TimestampDifference(start_time: TimestampTz, stop_time: TimestampTz, secs: Arr<number>, microsecs: Arr<number>): void {
  const diff: TimestampTz = BigInt.asIntN(64, stop_time - start_time);
  if (diff <= 0n) {
    secs[0] = 0;
    microsecs[0] = 0;
  } else {
    secs[0] = Number(diff / 1000000n);
    microsecs[0] = Number(BigInt.asIntN(32, diff % 1000000n));
  }
}

/**
 * TimestampDifferenceMilliseconds -- convert the difference between two
 *     timestamps into integer milliseconds
 *
 * This is typically used to calculate a wait timeout for WaitLatch()
 * or a related function.  The choice of "long" as the result type
 * is to harmonize with that; furthermore, we clamp the result to at most
 * INT_MAX milliseconds, because that's all that WaitLatch() allows.
 *
 * We expect start_time <= stop_time.  If not, we return zero,
 * since then we're already past the previously determined stop_time.
 *
 * Subtracting finite and infinite timestamps works correctly, returning
 * zero or INT_MAX as appropriate.
 *
 * Note we round up any fractional millisecond, since waiting for just
 * less than the intended timeout is undesirable.
 */
export function TimestampDifferenceMilliseconds(start_time: TimestampTz, stop_time: TimestampTz): number {
  let $b: bigint;
  let diff: TimestampTz = 0n;
  // Deal with zero or negative elapsed time quickly.
  if (start_time >= stop_time) {
    return 0;
  }
  // To not fail with timestamp infinities, we must detect overflow.
  if (($b = stop_time - start_time) !== (diff = BigInt.asIntN(64, $b))) {
    return INT_MAX;
  }
  if (diff >= 2147483646001n) {
    return INT_MAX;
  } else {
    return Number(BigInt.asIntN(64, diff + 999n) / 1000n);
  }
}

/**
 * TimestampDifferenceExceeds -- report whether the difference between two
 *   timestamps is >= a threshold (expressed in milliseconds)
 *
 * Both inputs must be ordinary finite timestamps (in current usage,
 * they'll be results from GetCurrentTimestamp()).
 */
export function TimestampDifferenceExceeds(start_time: TimestampTz, stop_time: TimestampTz, msec: number): boolean {
  const diff: TimestampTz = BigInt.asIntN(64, stop_time - start_time);
  return diff >= BigInt(msec * 1000);
}

/**
 * Check if the difference between two timestamps is >= a given
 * threshold (expressed in seconds).
 */
export function TimestampDifferenceExceedsSeconds(start_time: TimestampTz, stop_time: TimestampTz, threshold_sec: number): boolean {
  const secs = [0];
  const usecs = [0];
  // Calculate the difference in seconds
  TimestampDifference(start_time, stop_time, secs, usecs);
  return secs[0] >= threshold_sec;
}

/**
 * Convert a time_t to TimestampTz.
 *
 * We do not use time_t internally in Postgres, but this is provided for use
 * by functions that need to interpret, say, a stat(2) result.
 *
 * To avoid having the function's ABI vary depending on the width of time_t,
 * we declare the argument as pg_time_t, which is cast-compatible with
 * time_t but always 64 bits wide (unless the platform has no 64-bit type).
 * This detail should be invisible to callers, at least at source code level.
 */
export function time_t_to_timestamptz(tm: pg_time_t): TimestampTz {
  let result: TimestampTz = 0n;
  result = BigInt.asIntN(64, BigInt(tm) - 946684800n);
  result = BigInt.asIntN(64, result * 1000000n);
  return result;
}

/**
 * Convert a TimestampTz to time_t.
 *
 * This too is just marginally useful, but some places need it.
 *
 * To avoid having the function's ABI vary depending on the width of time_t,
 * we declare the result as pg_time_t, which is cast-compatible with
 * time_t but always 64 bits wide (unless the platform has no 64-bit type).
 * This detail should be invisible to callers, at least at source code level.
 */
export function timestamptz_to_time_t(t: TimestampTz): pg_time_t {
  let result: pg_time_t = 0;
  result = Number(BigInt.asIntN(64, t / 1000000n + 946684800n));
  return result;
}

/**
 * Produce a C-string representation of a TimestampTz.
 *
 * This is mostly for use in emitting messages.  The primary difference
 * from timestamptz_out is that we force the output format to ISO.  Note
 * also that the result is in a static buffer, not pstrdup'd.
 *
 * See also pg_strftime.
 */
let timestamptz_to_str$buf: Ptr = newBytes(129);

export function timestamptz_to_str(t: TimestampTz): Ptr {
  const tz = [0];
  const tt = new pg_tm();
  const tm: pg_tm = tt;
  const fsec = [0];
  const tzn = [null] as Arr<Ptr>;
  if (t === -9223372036854775808n || t === 9223372036854775807n) {
    EncodeSpecialTimestamp(t, timestamptz_to_str$buf);
  } else if (timestamp2tm(t, tz, tm, fsec, tzn, null) === 0) {
    EncodeDateTime(tm, fsec[0], true, tz[0], tzn[0], USE_ISO_DATES, timestamptz_to_str$buf);
  } else {
    strlcpy(timestamptz_to_str$buf, $("(timestamp out of range)"), 129);
  }
  return timestamptz_to_str$buf;
}

export function dt2time(jd: Timestamp, hour: Arr<number>, min: Arr<number>, sec: Arr<number>, fsec: Arr<fsec_t>): void {
  const t = Number(jd);
  if (t >= 0 && t <= 86400000000) {
    const s = Math.floor(t / 1000000), m = Math.floor(s / 60), h = Math.floor(m / 60);
    hour[0] = h;
    min[0] = m - h * 60;
    sec[0] = s - m * 60;
    fsec[0] = t - s * 1000000;
    return;
  }
  let time: TimeOffset = 0n;
  time = jd;
  hour[0] = Number(BigInt.asIntN(32, time / 3600000000n));
  time = BigInt.asIntN(64, time - BigInt(hour[0] * USECS_PER_HOUR));
  min[0] = Number(BigInt.asIntN(32, time / 60000000n));
  time = BigInt.asIntN(64, time - BigInt(min[0] * USECS_PER_MINUTE));
  sec[0] = Number(BigInt.asIntN(32, time / 1000000n));
  fsec[0] = Number(BigInt.asIntN(32, BigInt.asIntN(64, time - BigInt(sec[0] * USECS_PER_SEC))));
}

/**
 * timestamp2tm() - Convert timestamp data type to POSIX time structure.
 *
 * Note that year is _not_ 1900-based, but is an explicit full value.
 * Also, month is one-based, _not_ zero-based.
 * Returns:
 *  0 on success
 * -1 on out of range
 *
 * If attimezone is NULL, the global timezone setting will be used.
 */
export function timestamp2tm(dt: Timestamp, tzp: Arr<number>, tm: pg_tm, fsec: Arr<fsec_t>, tzn: Arr<Ptr>, attimezone: pg_tz): number {
  const t = Number(dt);
  if (Number.isSafeInteger(t)) {
    const [day, rest] = splitDay(t);
    if (tzp === null) {
      setDate(tm, day + POSTGRES_EPOCH_JDATE);
      fsec[0] = setTime(tm, rest);
      tm.tm_isdst = -1;
      tm.tm_gmtoff = 0;
      tm.tm_zone = null;
    } else {
      const part = rest % 1000000, tx = pg_localtime([(t - part) / 1000000 + 946684800], attimezone ?? session_timezone);
      fsec[0] = part;
      tm.tm_year = tx.tm_year + 1900;
      tm.tm_mon = tx.tm_mon + 1;
      tm.tm_mday = tx.tm_mday;
      tm.tm_hour = tx.tm_hour;
      tm.tm_min = tx.tm_min;
      tm.tm_sec = tx.tm_sec;
      tm.tm_isdst = tx.tm_isdst;
      tm.tm_gmtoff = tx.tm_gmtoff;
      tm.tm_zone = tx.tm_zone;
      tzp[0] = -tm.tm_gmtoff | 0;
    }
    if (tzn !== null) {
      tzn[0] = tm.tm_zone;
    }
    return 0;
  }
  let date: Timestamp = 0n;
  let time: Timestamp = 0n;
  const utime = [0];
  // Use session timezone if caller asks for default
  if (attimezone === null) {
    attimezone = session_timezone;
  }
  time = dt;
  date = time / 86400000000n;
  if (date !== 0n) {
    time = BigInt.asIntN(64, time - BigInt.asIntN(64, date * 86400000000n));
  }
  if (time < 0n) {
    time = BigInt.asIntN(64, time + 86400000000n);
    date = BigInt.asIntN(64, date - 1n);
  }
  // add offset to go from J2000 back to standard Julian date
  date = BigInt.asIntN(64, date + 2451545n);
  // Julian day routine does not work for negative Julian days
  if (date < 0n || date > 2147483647n) {
    return -1;
  }
  j2date(Number(BigInt.asIntN(32, date)), tm.tm_year$, tm.tm_mon$, tm.tm_mday$);
  dt2time(time, tm.tm_hour$, tm.tm_min$, tm.tm_sec$, fsec);
  // Done if no TZ conversion wanted
  if (tzp === null) {
    tm.tm_isdst = -1;
    tm.tm_gmtoff = 0;
    tm.tm_zone = null;
    if (tzn !== null) {
      tzn[0] = null;
    }
    return 0;
  }
  // If the time falls within the range of pg_time_t, use pg_localtime() to
  // rotate to the local time zone.
  //
  // First, convert to an integral timestamp, avoiding possibly
  // platform-specific roundoff-in-wrong-direction errors, and adjust to
  // Unix epoch.  Then see if we can convert to pg_time_t without loss. This
  // coding avoids hardwiring any assumptions about the width of pg_time_t,
  // so it should behave sanely on machines without int64.
  dt = BigInt.asIntN(64, BigInt.asIntN(64, dt - BigInt(fsec[0])) / 1000000n + 946684800n);
  utime[0] = Number(dt);
  if (BigInt(utime[0]) === dt) {
    const tx: pg_tm = pg_localtime(utime, attimezone);
    tm.tm_year = tx.tm_year + 1900;
    tm.tm_mon = tx.tm_mon + 1;
    tm.tm_mday = tx.tm_mday;
    tm.tm_hour = tx.tm_hour;
    tm.tm_min = tx.tm_min;
    tm.tm_sec = tx.tm_sec;
    tm.tm_isdst = tx.tm_isdst;
    tm.tm_gmtoff = tx.tm_gmtoff;
    tm.tm_zone = tx.tm_zone;
    tzp[0] = -tm.tm_gmtoff | 0;
    if (tzn !== null) {
      tzn[0] = tm.tm_zone;
    }
  } else {
    // When out of range of pg_time_t, treat as GMT
    tzp[0] = 0;
    // Mark this as *no* time zone available
    tm.tm_isdst = -1;
    tm.tm_gmtoff = 0;
    tm.tm_zone = null;
    if (tzn !== null) {
      tzn[0] = null;
    }
  }
  return 0;
}

/**
 * tm2timestamp()
 * Convert a tm structure to a timestamp data type.
 * Note that year is _not_ 1900-based, but is an explicit full value.
 * Also, month is one-based, _not_ zero-based.
 *
 * Returns -1 on failure (value out of range).
 */
export function tm2timestamp(tm: pg_tm, fsec: fsec_t, tzp: Arr<number>, result: Arr<Timestamp>): number {
  const t = ordinary(tm, date2j(tm.tm_year, tm.tm_mon, tm.tm_mday) - POSTGRES_EPOCH_JDATE, fsec);
  if (Number.isSafeInteger(t)) {
    result[0] = BigInt(tzp === null ? t : t + tzp[0] * 1000000);
    return 0;
  }
  let date: TimeOffset = 0n;
  let time: TimeOffset = 0n;
  // Prevent overflow in Julian-day routines
  if (!((tm.tm_year > -4713 || tm.tm_year === -4713 && tm.tm_mon >= 11) && (tm.tm_year < 5874898 || tm.tm_year === 5874898 && tm.tm_mon < 6))) {
    result[0] = 0n; // keep compiler quiet
    return -1;
  }
  date = BigInt(date2j(tm.tm_year, tm.tm_mon, tm.tm_mday) - POSTGRES_EPOCH_JDATE);
  time = time2t(tm.tm_hour, tm.tm_min, tm.tm_sec, fsec);
  if (pg_mul_s64_overflow(date, 86400000000n, result) || pg_add_s64_overflow(result[0], time, result)) {
    result[0] = 0n; // keep compiler quiet
    return -1;
  }
  if (tzp !== null) {
    result[0] = dt2local(result[0], -tzp[0]);
  }
  // final range check catches just-out-of-range timestamps
  if (!(-211813488000000000n <= result[0] && result[0] < 9223371331200000000n)) {
    result[0] = 0n; // keep compiler quiet
    return -1;
  }
  return 0;
}

/**
 * interval2itm()
 * Convert an Interval to a pg_itm structure.
 * Note: overflow is not possible, because the pg_itm fields are
 * wide enough for all possible conversion results.
 */
export function interval2itm(span: Interval, itm: pg_itm): void {
  let time: TimeOffset = 0n;
  let tfrac: TimeOffset = 0n;
  itm.tm_year = Math.trunc(span.month / MONTHS_PER_YEAR);
  itm.tm_mon = span.month % MONTHS_PER_YEAR;
  itm.tm_mday = span.day;
  time = span.time;
  tfrac = time / 3600000000n;
  time = BigInt.asIntN(64, time - BigInt.asIntN(64, tfrac * 3600000000n));
  itm.tm_hour = tfrac;
  tfrac = time / 60000000n;
  time = BigInt.asIntN(64, time - BigInt.asIntN(64, tfrac * 60000000n));
  itm.tm_min = Number(BigInt.asIntN(32, tfrac));
  tfrac = time / 1000000n;
  time = BigInt.asIntN(64, time - BigInt.asIntN(64, tfrac * 1000000n));
  itm.tm_sec = Number(BigInt.asIntN(32, tfrac));
  itm.tm_usec = Number(BigInt.asIntN(32, time));
}

/**
 * itm2interval()
 * Convert a pg_itm structure to an Interval.
 * Returns 0 if OK, -1 on overflow.
 *
 * This is for use in computations expected to produce finite results.  Any
 * inputs that lead to infinite results are treated as overflows.
 */
export function itm2interval(itm: pg_itm, span: Interval): number {
  let $b: bigint;
  const total_months: bigint = BigInt.asIntN(64, BigInt.asIntN(64, BigInt(itm.tm_year) * 12n) + BigInt(itm.tm_mon));
  if (total_months > 2147483647n || total_months < -2147483648n) {
    return -1;
  }
  span.month = Number(BigInt.asIntN(32, total_months));
  span.day = itm.tm_mday;
  if (($b = itm.tm_hour * 3600000000n) !== (span.time = BigInt.asIntN(64, $b))) {
    return -1;
  }
  // tm_min, tm_sec are 32 bits, so intermediate products can't overflow
  if (($b = span.time + BigInt(itm.tm_min * USECS_PER_MINUTE)) !== (span.time = BigInt.asIntN(64, $b))) {
    return -1;
  }
  if (($b = span.time + BigInt(itm.tm_sec * USECS_PER_SEC)) !== (span.time = BigInt.asIntN(64, $b))) {
    return -1;
  }
  if (($b = span.time + BigInt(itm.tm_usec)) !== (span.time = BigInt.asIntN(64, $b))) {
    return -1;
  }
  if (span.month === -2147483648 && span.day === -2147483648 && span.time === -9223372036854775808n || span.month === 2147483647 && span.day === 2147483647 && span.time === 9223372036854775807n) {
    return -1;
  }
  return 0;
}

/**
 * itmin2interval()
 * Convert a pg_itm_in structure to an Interval.
 * Returns 0 if OK, -1 on overflow.
 *
 * Note: if the result is infinite, it is not treated as an overflow.  This
 * avoids any dump/reload hazards from pre-17 databases that do not support
 * infinite intervals, but do allow finite intervals with all fields set to
 * INT_MIN/INT_MAX (outside the documented range).  Such intervals will be
 * silently converted to +/-infinity.  This may not be ideal, but seems
 * preferable to failure, and ought to be pretty unlikely in practice.
 */
export function itmin2interval(itm_in: pg_itm_in, span: Interval): number {
  const total_months: bigint = BigInt.asIntN(64, BigInt.asIntN(64, BigInt(itm_in.tm_year) * 12n) + BigInt(itm_in.tm_mon));
  if (total_months > 2147483647n || total_months < -2147483648n) {
    return -1;
  }
  span.month = Number(BigInt.asIntN(32, total_months));
  span.day = itm_in.tm_mday;
  span.time = itm_in.tm_usec;
  return 0;
}

export function time2t(hour: number, min: number, sec: number, fsec: fsec_t): TimeOffset {
  return BigInt(((hour * MINS_PER_HOUR + min) * SECS_PER_MINUTE + sec) * USECS_PER_SEC + fsec);
}

export function dt2local(dt: Timestamp, timezone: number): Timestamp {
  dt = BigInt.asIntN(64, dt - BigInt(timezone * USECS_PER_SEC));
  return dt;
}

/** PUBLIC ROUTINES                             * */
export function timestamp_finite(fcinfo: FunctionCallInfoBaseData): Datum {
  const timestamp: Timestamp = DatumGetTimestamp(fcinfo.args[0].value);
  return BoolGetDatum(!(timestamp === -9223372036854775808n || timestamp === 9223372036854775807n));
}

export function interval_finite(fcinfo: FunctionCallInfoBaseData): Datum {
  const interval: Interval = DatumGetIntervalP(fcinfo.args[0].value);
  return BoolGetDatum(!(interval.month === -2147483648 && interval.day === -2147483648 && interval.time === -9223372036854775808n || interval.month === 2147483647 && interval.day === 2147483647 && interval.time === 9223372036854775807n));
}

/** Relational operators for timestamp. */
export function GetEpochTime(tm: pg_tm): void {
  let t0: pg_tm = null;
  const epoch = [0];
  t0 = pg_gmtime(epoch);
  if (t0 === null) {
    throw elog(21, $c, 2188, 'GetEpochTime')("could not convert epoch to timestamp: %m");
  }
  tm.tm_year = t0.tm_year;
  tm.tm_mon = t0.tm_mon;
  tm.tm_mday = t0.tm_mday;
  tm.tm_hour = t0.tm_hour;
  tm.tm_min = t0.tm_min;
  tm.tm_sec = t0.tm_sec;
  tm.tm_year += 1900;
  tm.tm_mon++;
}

export function SetEpochTimestamp(): Timestamp {
  const dt = [0n];
  const tt = new pg_tm();
  const tm: pg_tm = tt;
  GetEpochTime(tm);
  // we don't bother to test for failure ...
  tm2timestamp(tm, 0, null, dt);
  return dt[0];
}

/**
 * We are currently sharing some code between timestamp and timestamptz.
 * The comparison functions are among them. - thomas 2001-09-25
 *
 *   timestamp_relop - is timestamp1 relop timestamp2
 */
export function timestamp_cmp_internal(dt1: Timestamp, dt2: Timestamp): number {
  return dt1 < dt2 ? -1 : dt1 > dt2 ? 1 : 0;
}

export function timestamp_eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const dt1: Timestamp = DatumGetTimestamp(fcinfo.args[0].value);
  const dt2: Timestamp = DatumGetTimestamp(fcinfo.args[1].value);
  return BoolGetDatum(timestamp_cmp_internal(dt1, dt2) === 0);
}

export function timestamp_ne(fcinfo: FunctionCallInfoBaseData): Datum {
  const dt1: Timestamp = DatumGetTimestamp(fcinfo.args[0].value);
  const dt2: Timestamp = DatumGetTimestamp(fcinfo.args[1].value);
  return BoolGetDatum(timestamp_cmp_internal(dt1, dt2) !== 0);
}

export function timestamp_lt(fcinfo: FunctionCallInfoBaseData): Datum {
  const dt1: Timestamp = DatumGetTimestamp(fcinfo.args[0].value);
  const dt2: Timestamp = DatumGetTimestamp(fcinfo.args[1].value);
  return BoolGetDatum(timestamp_cmp_internal(dt1, dt2) < 0);
}

export function timestamp_gt(fcinfo: FunctionCallInfoBaseData): Datum {
  const dt1: Timestamp = DatumGetTimestamp(fcinfo.args[0].value);
  const dt2: Timestamp = DatumGetTimestamp(fcinfo.args[1].value);
  return BoolGetDatum(timestamp_cmp_internal(dt1, dt2) > 0);
}

export function timestamp_le(fcinfo: FunctionCallInfoBaseData): Datum {
  const dt1: Timestamp = DatumGetTimestamp(fcinfo.args[0].value);
  const dt2: Timestamp = DatumGetTimestamp(fcinfo.args[1].value);
  return BoolGetDatum(timestamp_cmp_internal(dt1, dt2) <= 0);
}

export function timestamp_ge(fcinfo: FunctionCallInfoBaseData): Datum {
  const dt1: Timestamp = DatumGetTimestamp(fcinfo.args[0].value);
  const dt2: Timestamp = DatumGetTimestamp(fcinfo.args[1].value);
  return BoolGetDatum(timestamp_cmp_internal(dt1, dt2) >= 0);
}

export function timestamp_cmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const dt1: Timestamp = DatumGetTimestamp(fcinfo.args[0].value);
  const dt2: Timestamp = DatumGetTimestamp(fcinfo.args[1].value);
  return Int32GetDatum(timestamp_cmp_internal(dt1, dt2));
}

export function timestamp_sortsupport(fcinfo: FunctionCallInfoBaseData): Datum {
  const ssup: SortSupportData = DatumGetPointer(fcinfo.args[0].value);
  ssup.comparator = ssup_datum_signed_cmp;
  return 0;
}

/** note: this is used for timestamptz also */
export function timestamp_decrement(rel: RelationData, existing: Datum, underflow: Arr<boolean>): Datum {
  const texisting: Timestamp = DatumGetTimestamp(existing);
  if (texisting === -9223372036854775808n) {
    // return value is undefined
    underflow[0] = true;
    return 0;
  }
  underflow[0] = false;
  return TimestampGetDatum(BigInt.asIntN(64, texisting - 1n));
}

/** note: this is used for timestamptz also */
export function timestamp_increment(rel: RelationData, existing: Datum, overflow: Arr<boolean>): Datum {
  const texisting: Timestamp = DatumGetTimestamp(existing);
  if (texisting === PG_INT64_MAX) {
    // return value is undefined
    overflow[0] = true;
    return 0;
  }
  overflow[0] = false;
  return TimestampGetDatum(BigInt.asIntN(64, texisting + 1n));
}

export function timestamp_skipsupport(fcinfo: FunctionCallInfoBaseData): Datum {
  const sksup: SkipSupportData = DatumGetPointer(fcinfo.args[0].value);
  sksup.decrement = timestamp_decrement;
  sksup.increment = timestamp_increment;
  sksup.low_elem = TimestampGetDatum(-9223372036854775808n);
  sksup.high_elem = TimestampGetDatum(PG_INT64_MAX);
  return 0;
}

export function timestamp_hash(fcinfo: FunctionCallInfoBaseData): Datum {
  return hashint8(fcinfo);
}

export function timestamp_hash_extended(fcinfo: FunctionCallInfoBaseData): Datum {
  return hashint8extended(fcinfo);
}

export function timestamptz_hash(fcinfo: FunctionCallInfoBaseData): Datum {
  return hashint8(fcinfo);
}

export function timestamptz_hash_extended(fcinfo: FunctionCallInfoBaseData): Datum {
  return hashint8extended(fcinfo);
}

/** Cross-type comparison functions for timestamp vs timestamptz */
export function timestamp_cmp_timestamptz_internal(timestampVal: Timestamp, dt2: TimestampTz): number {
  let dt1: TimestampTz = 0n;
  const escontext = new ErrorSaveContext();
  escontext.type = T_ErrorSaveContext;
  dt1 = timestamp2timestamptz_safe(timestampVal, escontext as any as Node);
  if (escontext.error_occurred) {
    if (dt1 === 9223372036854775807n) {
      // dt1 is larger than any finite timestamp, but less than infinity
      return dt2 === 9223372036854775807n ? -1 : 1;
    }
    if (dt1 === -9223372036854775808n) {
      // dt1 is less than any finite timestamp, but more than -infinity
      return dt2 === -9223372036854775808n ? 1 : -1;
    }
  }
  return timestamp_cmp_internal(dt1, dt2);
}

export function timestamp_eq_timestamptz(fcinfo: FunctionCallInfoBaseData): Datum {
  const timestampVal: Timestamp = DatumGetTimestamp(fcinfo.args[0].value);
  const dt2: TimestampTz = DatumGetTimestampTz(fcinfo.args[1].value);
  return BoolGetDatum(timestamp_cmp_timestamptz_internal(timestampVal, dt2) === 0);
}

export function timestamp_ne_timestamptz(fcinfo: FunctionCallInfoBaseData): Datum {
  const timestampVal: Timestamp = DatumGetTimestamp(fcinfo.args[0].value);
  const dt2: TimestampTz = DatumGetTimestampTz(fcinfo.args[1].value);
  return BoolGetDatum(timestamp_cmp_timestamptz_internal(timestampVal, dt2) !== 0);
}

export function timestamp_lt_timestamptz(fcinfo: FunctionCallInfoBaseData): Datum {
  const timestampVal: Timestamp = DatumGetTimestamp(fcinfo.args[0].value);
  const dt2: TimestampTz = DatumGetTimestampTz(fcinfo.args[1].value);
  return BoolGetDatum(timestamp_cmp_timestamptz_internal(timestampVal, dt2) < 0);
}

export function timestamp_gt_timestamptz(fcinfo: FunctionCallInfoBaseData): Datum {
  const timestampVal: Timestamp = DatumGetTimestamp(fcinfo.args[0].value);
  const dt2: TimestampTz = DatumGetTimestampTz(fcinfo.args[1].value);
  return BoolGetDatum(timestamp_cmp_timestamptz_internal(timestampVal, dt2) > 0);
}

export function timestamp_le_timestamptz(fcinfo: FunctionCallInfoBaseData): Datum {
  const timestampVal: Timestamp = DatumGetTimestamp(fcinfo.args[0].value);
  const dt2: TimestampTz = DatumGetTimestampTz(fcinfo.args[1].value);
  return BoolGetDatum(timestamp_cmp_timestamptz_internal(timestampVal, dt2) <= 0);
}

export function timestamp_ge_timestamptz(fcinfo: FunctionCallInfoBaseData): Datum {
  const timestampVal: Timestamp = DatumGetTimestamp(fcinfo.args[0].value);
  const dt2: TimestampTz = DatumGetTimestampTz(fcinfo.args[1].value);
  return BoolGetDatum(timestamp_cmp_timestamptz_internal(timestampVal, dt2) >= 0);
}

export function timestamp_cmp_timestamptz(fcinfo: FunctionCallInfoBaseData): Datum {
  const timestampVal: Timestamp = DatumGetTimestamp(fcinfo.args[0].value);
  const dt2: TimestampTz = DatumGetTimestampTz(fcinfo.args[1].value);
  return Int32GetDatum(timestamp_cmp_timestamptz_internal(timestampVal, dt2));
}

export function timestamptz_eq_timestamp(fcinfo: FunctionCallInfoBaseData): Datum {
  const dt1: TimestampTz = DatumGetTimestampTz(fcinfo.args[0].value);
  const timestampVal: Timestamp = DatumGetTimestamp(fcinfo.args[1].value);
  return BoolGetDatum(timestamp_cmp_timestamptz_internal(timestampVal, dt1) === 0);
}

export function timestamptz_ne_timestamp(fcinfo: FunctionCallInfoBaseData): Datum {
  const dt1: TimestampTz = DatumGetTimestampTz(fcinfo.args[0].value);
  const timestampVal: Timestamp = DatumGetTimestamp(fcinfo.args[1].value);
  return BoolGetDatum(timestamp_cmp_timestamptz_internal(timestampVal, dt1) !== 0);
}

export function timestamptz_lt_timestamp(fcinfo: FunctionCallInfoBaseData): Datum {
  const dt1: TimestampTz = DatumGetTimestampTz(fcinfo.args[0].value);
  const timestampVal: Timestamp = DatumGetTimestamp(fcinfo.args[1].value);
  return BoolGetDatum(timestamp_cmp_timestamptz_internal(timestampVal, dt1) > 0);
}

export function timestamptz_gt_timestamp(fcinfo: FunctionCallInfoBaseData): Datum {
  const dt1: TimestampTz = DatumGetTimestampTz(fcinfo.args[0].value);
  const timestampVal: Timestamp = DatumGetTimestamp(fcinfo.args[1].value);
  return BoolGetDatum(timestamp_cmp_timestamptz_internal(timestampVal, dt1) < 0);
}

export function timestamptz_le_timestamp(fcinfo: FunctionCallInfoBaseData): Datum {
  const dt1: TimestampTz = DatumGetTimestampTz(fcinfo.args[0].value);
  const timestampVal: Timestamp = DatumGetTimestamp(fcinfo.args[1].value);
  return BoolGetDatum(timestamp_cmp_timestamptz_internal(timestampVal, dt1) >= 0);
}

export function timestamptz_ge_timestamp(fcinfo: FunctionCallInfoBaseData): Datum {
  const dt1: TimestampTz = DatumGetTimestampTz(fcinfo.args[0].value);
  const timestampVal: Timestamp = DatumGetTimestamp(fcinfo.args[1].value);
  return BoolGetDatum(timestamp_cmp_timestamptz_internal(timestampVal, dt1) <= 0);
}

export function timestamptz_cmp_timestamp(fcinfo: FunctionCallInfoBaseData): Datum {
  const dt1: TimestampTz = DatumGetTimestampTz(fcinfo.args[0].value);
  const timestampVal: Timestamp = DatumGetTimestamp(fcinfo.args[1].value);
  return Int32GetDatum(-timestamp_cmp_timestamptz_internal(timestampVal, dt1));
}

/**
 *   interval_relop  - is interval1 relop interval2
 *
 * Interval comparison is based on converting interval values to a linear
 * representation expressed in the units of the time field (microseconds,
 * in the case of integer timestamps) with days assumed to be always 24 hours
 * and months assumed to be always 30 days.  To avoid overflow, we need a
 * wider-than-int64 datatype for the linear representation, so use INT128.
 */
export function interval_cmp_value(interval: Interval): INT128 {
  const span = [0n];
  let days: bigint = 0n;
  // Combine the month and day fields into an integral number of days.
  // Because the inputs are int32, int64 arithmetic suffices here.
  days = BigInt(interval.month * 30);
  days = BigInt.asIntN(64, days + BigInt(interval.day));
  // Widen time field to 128 bits
  span[0] = int64_to_int128(interval.time);
  // Scale up days to microseconds, forming a 128-bit product
  int128_add_int64_mul_int64(span, days, 86400000000n);
  return span[0];
}

export function interval_cmp_internal(interval1: Interval, interval2: Interval): number {
  const span1: INT128 = interval_cmp_value(interval1);
  const span2: INT128 = interval_cmp_value(interval2);
  return int128_compare(span1, span2);
}

export function interval_sign(interval: Interval): number {
  const span: INT128 = interval_cmp_value(interval);
  const zero: INT128 = int64_to_int128(0n);
  return int128_compare(span, zero);
}

export function interval_eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const interval1: Interval = DatumGetIntervalP(fcinfo.args[0].value);
  const interval2: Interval = DatumGetIntervalP(fcinfo.args[1].value);
  return BoolGetDatum(interval_cmp_internal(interval1, interval2) === 0);
}

export function interval_ne(fcinfo: FunctionCallInfoBaseData): Datum {
  const interval1: Interval = DatumGetIntervalP(fcinfo.args[0].value);
  const interval2: Interval = DatumGetIntervalP(fcinfo.args[1].value);
  return BoolGetDatum(interval_cmp_internal(interval1, interval2) !== 0);
}

export function interval_lt(fcinfo: FunctionCallInfoBaseData): Datum {
  const interval1: Interval = DatumGetIntervalP(fcinfo.args[0].value);
  const interval2: Interval = DatumGetIntervalP(fcinfo.args[1].value);
  return BoolGetDatum(interval_cmp_internal(interval1, interval2) < 0);
}

export function interval_gt(fcinfo: FunctionCallInfoBaseData): Datum {
  const interval1: Interval = DatumGetIntervalP(fcinfo.args[0].value);
  const interval2: Interval = DatumGetIntervalP(fcinfo.args[1].value);
  return BoolGetDatum(interval_cmp_internal(interval1, interval2) > 0);
}

export function interval_le(fcinfo: FunctionCallInfoBaseData): Datum {
  const interval1: Interval = DatumGetIntervalP(fcinfo.args[0].value);
  const interval2: Interval = DatumGetIntervalP(fcinfo.args[1].value);
  return BoolGetDatum(interval_cmp_internal(interval1, interval2) <= 0);
}

export function interval_ge(fcinfo: FunctionCallInfoBaseData): Datum {
  const interval1: Interval = DatumGetIntervalP(fcinfo.args[0].value);
  const interval2: Interval = DatumGetIntervalP(fcinfo.args[1].value);
  return BoolGetDatum(interval_cmp_internal(interval1, interval2) >= 0);
}

export function interval_cmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const interval1: Interval = DatumGetIntervalP(fcinfo.args[0].value);
  const interval2: Interval = DatumGetIntervalP(fcinfo.args[1].value);
  return Int32GetDatum(interval_cmp_internal(interval1, interval2));
}

/**
 * Hashing for intervals
 *
 * We must produce equal hashvals for values that interval_cmp_internal()
 * considers equal.  So, compute the net span the same way it does,
 * and then hash that.
 */
export function interval_hash(fcinfo: FunctionCallInfoBaseData): Datum {
  const interval: Interval = DatumGetIntervalP(fcinfo.args[0].value);
  const span: INT128 = interval_cmp_value(interval);
  let span64: bigint = 0n;
  // Use only the least significant 64 bits for hashing.  The upper 64 bits
  // seldom add any useful information, and besides we must do it like this
  // for compatibility with hashes calculated before use of INT128 was
  // introduced.
  span64 = int128_to_int64(span);
  return DirectFunctionCall1Coll(hashint8, 0, Int64GetDatum(span64));
}

export function interval_hash_extended(fcinfo: FunctionCallInfoBaseData): Datum {
  const interval: Interval = DatumGetIntervalP(fcinfo.args[0].value);
  const span: INT128 = interval_cmp_value(interval);
  let span64: bigint = 0n;
  // Same approach as interval_hash
  span64 = int128_to_int64(span);
  return DirectFunctionCall2Coll(hashint8extended, 0, Int64GetDatum(span64), fcinfo.args[1].value);
}

/**
 * overlaps_timestamp() --- implements the SQL OVERLAPS operator.
 *
 * Algorithm is per SQL spec.  This is much harder than you'd think
 * because the spec requires us to deliver a non-null answer in some cases
 * where some of the inputs are null.
 */
export function overlaps_timestamp(fcinfo: FunctionCallInfoBaseData): Datum {
  // The arguments are Timestamps, but we leave them as generic Datums to
  // avoid unnecessary conversions between value and reference forms --- not
  // to mention possible dereferences of null pointers.
  let ts1: Datum = fcinfo.args[0].value;
  let te1: Datum = fcinfo.args[1].value;
  let ts2: Datum = fcinfo.args[2].value;
  let te2: Datum = fcinfo.args[3].value;
  const ts1IsNull: boolean = fcinfo.args[0].isnull;
  let te1IsNull: boolean = fcinfo.args[1].isnull;
  const ts2IsNull: boolean = fcinfo.args[2].isnull;
  let te2IsNull: boolean = fcinfo.args[3].isnull;
  // If both endpoints of interval 1 are null, the result is null (unknown).
  // If just one endpoint is null, take ts1 as the non-null one. Otherwise,
  // take ts1 as the lesser endpoint.
  if (ts1IsNull) {
    if (te1IsNull) {
      fcinfo.isnull = true;
      return 0;
    }
    // swap null for non-null
    ts1 = te1;
    te1IsNull = true;
  } else if (!te1IsNull) {
    if (DatumGetBool(DirectFunctionCall2Coll(timestamp_gt, 0, ts1, te1))) {
      const tt: Datum = ts1;
      ts1 = te1;
      te1 = tt;
    }
  }
  // Likewise for interval 2.
  if (ts2IsNull) {
    if (te2IsNull) {
      fcinfo.isnull = true;
      return 0;
    }
    // swap null for non-null
    ts2 = te2;
    te2IsNull = true;
  } else if (!te2IsNull) {
    if (DatumGetBool(DirectFunctionCall2Coll(timestamp_gt, 0, ts2, te2))) {
      const tt: Datum = ts2;
      ts2 = te2;
      te2 = tt;
    }
  }
  // At this point neither ts1 nor ts2 is null, so we can consider three
  // cases: ts1 > ts2, ts1 < ts2, ts1 = ts2
  if (DatumGetBool(DirectFunctionCall2Coll(timestamp_gt, 0, ts1, ts2))) {
    // This case is ts1 < te2 OR te1 < te2, which may look redundant but
    // in the presence of nulls it's not quite completely so.
    if (te2IsNull) {
      fcinfo.isnull = true;
      return 0;
    }
    if (DatumGetBool(DirectFunctionCall2Coll(timestamp_lt, 0, ts1, te2))) {
      return BoolGetDatum(true);
    }
    if (te1IsNull) {
      fcinfo.isnull = true;
      return 0;
    }
    // If te1 is not null then we had ts1 <= te1 above, and we just found
    // ts1 >= te2, hence te1 >= te2.
    return BoolGetDatum(false);
  } else if (DatumGetBool(DirectFunctionCall2Coll(timestamp_lt, 0, ts1, ts2))) {
    // This case is ts2 < te1 OR te2 < te1
    if (te1IsNull) {
      fcinfo.isnull = true;
      return 0;
    }
    if (DatumGetBool(DirectFunctionCall2Coll(timestamp_lt, 0, ts2, te1))) {
      return BoolGetDatum(true);
    }
    if (te2IsNull) {
      fcinfo.isnull = true;
      return 0;
    }
    // If te2 is not null then we had ts2 <= te2 above, and we just found
    // ts2 >= te1, hence te2 >= te1.
    return BoolGetDatum(false);
  } else {
    // For ts1 = ts2 the spec says te1 <> te2 OR te1 = te2, which is a
    // rather silly way of saying "true if both are non-null, else null".
    if (te1IsNull || te2IsNull) {
      fcinfo.isnull = true;
      return 0;
    }
    return BoolGetDatum(true);
  }
}

/** "Arithmetic" operators on date/times. */
export function timestamp_smaller(fcinfo: FunctionCallInfoBaseData): Datum {
  const dt1: Timestamp = DatumGetTimestamp(fcinfo.args[0].value);
  const dt2: Timestamp = DatumGetTimestamp(fcinfo.args[1].value);
  let result: Timestamp = 0n;
  // use timestamp_cmp_internal to be sure this agrees with comparisons
  if (timestamp_cmp_internal(dt1, dt2) < 0) {
    result = dt1;
  } else {
    result = dt2;
  }
  return TimestampGetDatum(result);
}

export function timestamp_larger(fcinfo: FunctionCallInfoBaseData): Datum {
  const dt1: Timestamp = DatumGetTimestamp(fcinfo.args[0].value);
  const dt2: Timestamp = DatumGetTimestamp(fcinfo.args[1].value);
  let result: Timestamp = 0n;
  if (timestamp_cmp_internal(dt1, dt2) > 0) {
    result = dt1;
  } else {
    result = dt2;
  }
  return TimestampGetDatum(result);
}

export function timestamp_mi(fcinfo: FunctionCallInfoBaseData): Datum {
  const t1 = Number(DatumGetTimestamp(fcinfo.args[0].value)), t2 = Number(DatumGetTimestamp(fcinfo.args[1].value));
  if (Number.isSafeInteger(t1) && Number.isSafeInteger(t2) && Number.isSafeInteger(t1 - t2)) {
    const span: Interval = Interval.palloc();
    writeSpan(span.$m, span.$o, t1 - t2);
    return IntervalPGetDatum(span);
  }
  let $b: bigint;
  const dt1: Timestamp = DatumGetTimestamp(fcinfo.args[0].value);
  const dt2: Timestamp = DatumGetTimestamp(fcinfo.args[1].value);
  let result: Interval = null;
  result = Interval.palloc();
  // Handle infinities.
  //
  // We treat anything that amounts to "infinity - infinity" as an error,
  // since the interval type has nothing equivalent to NaN.
  if (dt1 === -9223372036854775808n || dt1 === 9223372036854775807n || (dt2 === -9223372036854775808n || dt2 === 9223372036854775807n)) {
    if (dt1 === -9223372036854775808n) {
      if (dt2 === -9223372036854775808n) {
        throw ereport(21, $c, 2859, 'timestamp_mi')(errcode(134217858), errmsg("interval out of range"));
      } else {
        result.time = -9223372036854775808n;
        result.day = -2147483648;
        result.month = -2147483648;
      }
    } else if (dt1 === 9223372036854775807n) {
      if (dt2 === 9223372036854775807n) {
        throw ereport(21, $c, 2868, 'timestamp_mi')(errcode(134217858), errmsg("interval out of range"));
      } else {
        result.time = 9223372036854775807n;
        result.day = 2147483647;
        result.month = 2147483647;
      }
    } else if (dt2 === -9223372036854775808n) {
      result.time = 9223372036854775807n;
      result.day = 2147483647;
      result.month = 2147483647;
    } else {
      // TIMESTAMP_IS_NOEND(dt2)
      result.time = -9223372036854775808n;
      result.day = -2147483648;
      result.month = -2147483648;
    }
    return IntervalPGetDatum(result);
  }
  if (($b = dt1 - dt2) !== (result.time = BigInt.asIntN(64, $b))) {
    throw ereport(21, $c, 2883, 'timestamp_mi')(errcode(134217858), errmsg("interval out of range"));
  }
  result.month = 0;
  result.day = 0;
  // This is wrong, but removing it breaks a lot of regression tests.
  // For example:
  //
  // test=> SET timezone = 'EST5EDT';
  // test=> SELECT
  // test-> ('2005-10-30 13:22:00-05'::timestamptz -
  // test(>  '2005-10-29 13:22:00-04'::timestamptz);
  // ?column?
  //  1 day 01:00:00
  //  (1 row)
  //
  // so adding that to the first timestamp gets:
  //
  //  test=> SELECT
  //  test-> ('2005-10-29 13:22:00-04'::timestamptz +
  //  test(> ('2005-10-30 13:22:00-05'::timestamptz -
  //  test(>  '2005-10-29 13:22:00-04'::timestamptz)) at time zone 'EST';
  //   timezone
  // 2005-10-30 14:22:00
  // (1 row)
  result = DatumGetIntervalP(DirectFunctionCall1Coll(interval_justify_hours, 0, IntervalPGetDatum(result)));
  return IntervalPGetDatum(result);
}

/**
 * interval_justify_interval()
 *
 * Adjust interval so 'month', 'day', and 'time' portions are within
 * customary bounds.  Specifically:
 *
 *   0 <= abs(time) < 24 hours
 *   0 <= abs(day)  < 30 days
 *
 * Also, the sign bit on all three fields is made equal, so either
 * all three fields are negative or all are positive.
 */
export function interval_justify_interval(fcinfo: FunctionCallInfoBaseData): Datum {
  let $n: number;
  const span: Interval = DatumGetIntervalP(fcinfo.args[0].value);
  let result: Interval = null;
  let wholeday: TimeOffset = 0n;
  let wholemonth: number = 0;
  result = Interval.palloc();
  result.month = span.month;
  result.day = span.day;
  result.time = span.time;
  // do nothing for infinite intervals
  if (result.month === -2147483648 && result.day === -2147483648 && result.time === -9223372036854775808n || result.month === 2147483647 && result.day === 2147483647 && result.time === 9223372036854775807n) {
    return IntervalPGetDatum(result);
  }
  // pre-justify days if it might prevent overflow
  if (result.day > 0 && result.time > 0n || result.day < 0 && result.time < 0n) {
    wholemonth = Math.trunc(result.day / DAYS_PER_MONTH);
    result.day -= wholemonth * DAYS_PER_MONTH;
    if (($n = result.month + wholemonth) !== (result.month = $n | 0)) {
      throw ereport(21, $c, 2957, 'interval_justify_interval')(errcode(134217858), errmsg("interval out of range"));
    }
  }
  // Since TimeOffset is int64, abs(wholeday) can't exceed about 1.07e8.  If
  // we pre-justified then abs(result->day) is less than DAYS_PER_MONTH, so
  // this addition can't overflow.  If we didn't pre-justify, then day and
  // time are of different signs, so it still can't overflow.
  wholeday = result.time / 86400000000n;
  if (wholeday !== 0n) {
    result.time = BigInt.asIntN(64, result.time - BigInt.asIntN(64, wholeday * 86400000000n));
  }
  result.day = Number(BigInt.asIntN(32, BigInt.asIntN(64, BigInt(result.day) + wholeday)));
  wholemonth = Math.trunc(result.day / DAYS_PER_MONTH);
  result.day -= wholemonth * DAYS_PER_MONTH;
  if (($n = result.month + wholemonth) !== (result.month = $n | 0)) {
    throw ereport(21, $c, 2974, 'interval_justify_interval')(errcode(134217858), errmsg("interval out of range"));
  }
  if (result.month > 0 && (result.day < 0 || result.day === 0 && result.time < 0n)) {
    result.day += DAYS_PER_MONTH;
    result.month--;
  } else if (result.month < 0 && (result.day > 0 || result.day === 0 && result.time > 0n)) {
    result.day -= DAYS_PER_MONTH;
    result.month++;
  }
  if (result.day > 0 && result.time < 0n) {
    result.time = BigInt.asIntN(64, result.time + 86400000000n);
    result.day--;
  } else if (result.day < 0 && result.time > 0n) {
    result.time = BigInt.asIntN(64, result.time - 86400000000n);
    result.day++;
  }
  return IntervalPGetDatum(result);
}

/**
 * interval_justify_hours()
 *
 * Adjust interval so 'time' contains less than a whole day, adding
 * the excess to 'day'.  This is useful for
 * situations (such as non-TZ) where '1 day' = '24 hours' is valid,
 * e.g. interval subtraction and division.
 */
export function interval_justify_hours(fcinfo: FunctionCallInfoBaseData): Datum {
  let $n: number;
  const span: Interval = DatumGetIntervalP(fcinfo.args[0].value);
  let result: Interval = null;
  let wholeday: TimeOffset = 0n;
  result = Interval.palloc();
  result.month = span.month;
  result.day = span.day;
  result.time = span.time;
  // do nothing for infinite intervals
  if (result.month === -2147483648 && result.day === -2147483648 && result.time === -9223372036854775808n || result.month === 2147483647 && result.day === 2147483647 && result.time === 9223372036854775807n) {
    return IntervalPGetDatum(result);
  }
  wholeday = result.time / 86400000000n;
  if (wholeday !== 0n) {
    result.time = BigInt.asIntN(64, result.time - BigInt.asIntN(64, wholeday * 86400000000n));
  }
  if (($n = result.day + Number(BigInt.asIntN(32, wholeday))) !== (result.day = $n | 0)) {
    throw ereport(21, $c, 3031, 'interval_justify_hours')(errcode(134217858), errmsg("interval out of range"));
  }
  if (result.day > 0 && result.time < 0n) {
    result.time = BigInt.asIntN(64, result.time + 86400000000n);
    result.day--;
  } else if (result.day < 0 && result.time > 0n) {
    result.time = BigInt.asIntN(64, result.time - 86400000000n);
    result.day++;
  }
  return IntervalPGetDatum(result);
}

/**
 * interval_justify_days()
 *
 * Adjust interval so 'day' contains less than 30 days, adding
 * the excess to 'month'.
 */
export function interval_justify_days(fcinfo: FunctionCallInfoBaseData): Datum {
  let $n: number;
  const span: Interval = DatumGetIntervalP(fcinfo.args[0].value);
  let result: Interval = null;
  let wholemonth: number = 0;
  result = Interval.palloc();
  result.month = span.month;
  result.day = span.day;
  result.time = span.time;
  // do nothing for infinite intervals
  if (result.month === -2147483648 && result.day === -2147483648 && result.time === -9223372036854775808n || result.month === 2147483647 && result.day === 2147483647 && result.time === 9223372036854775807n) {
    return IntervalPGetDatum(result);
  }
  wholemonth = Math.trunc(result.day / DAYS_PER_MONTH);
  result.day -= wholemonth * DAYS_PER_MONTH;
  if (($n = result.month + wholemonth) !== (result.month = $n | 0)) {
    throw ereport(21, $c, 3074, 'interval_justify_days')(errcode(134217858), errmsg("interval out of range"));
  }
  if (result.month > 0 && result.day < 0) {
    result.day += DAYS_PER_MONTH;
    result.month--;
  } else if (result.month < 0 && result.day > 0) {
    result.day -= DAYS_PER_MONTH;
    result.month++;
  }
  return IntervalPGetDatum(result);
}

/**
 * timestamp_pl_interval()
 * Add an interval to a timestamp data type.
 * Note that interval has provisions for qualitative year/month and day
 * units, so try to do the right thing with them.
 * To add a month, increment the month, and use the same day of month.
 * Then, if the next month has fewer days, set the day of month
 * to the last day of month.
 * To add a day, increment the mday, and use the same time of day.
 * Lastly, add in the "quantitative time".
 */
export function timestamp_pl_interval(fcinfo: FunctionCallInfoBaseData): Datum {
  let $n: number;
  let $b: bigint;
  const timestamp = [DatumGetTimestamp(fcinfo.args[0].value)];
  const span: Interval = DatumGetIntervalP(fcinfo.args[1].value);
  let result: Timestamp = 0n;
  // Handle infinities.
  //
  // We treat anything that amounts to "infinity - infinity" as an error,
  // since the timestamp type has nothing equivalent to NaN.
  if (span.month === -2147483648 && span.day === -2147483648 && span.time === -9223372036854775808n) {
    if (timestamp[0] === 9223372036854775807n) {
      throw ereport(21, $c, 3119, 'timestamp_pl_interval')(errcode(134217858), errmsg("timestamp out of range"));
    } else {
      result = -9223372036854775808n;
    }
  } else if (span.month === 2147483647 && span.day === 2147483647 && span.time === 9223372036854775807n) {
    if (timestamp[0] === -9223372036854775808n) {
      throw ereport(21, $c, 3128, 'timestamp_pl_interval')(errcode(134217858), errmsg("timestamp out of range"));
    } else {
      result = 9223372036854775807n;
    }
  } else if (timestamp[0] === -9223372036854775808n || timestamp[0] === 9223372036854775807n) {
    result = timestamp[0];
  } else {
    if (span.month !== 0) {
      const tt = new pg_tm();
      const tm: pg_tm = tt;
      const fsec = [0];
      if (timestamp2tm(timestamp[0], null, tm, fsec, null, null) !== 0) {
        throw ereport(21, $c, 3145, 'timestamp_pl_interval')(errcode(134217858), errmsg("timestamp out of range"));
      }
      if (($n = tm.tm_mon + span.month) !== (tm.tm_mon = $n | 0)) {
        throw ereport(21, $c, 3150, 'timestamp_pl_interval')(errcode(134217858), errmsg("timestamp out of range"));
      }
      if (tm.tm_mon > MONTHS_PER_YEAR) {
        tm.tm_year += Math.trunc((tm.tm_mon - 1) / MONTHS_PER_YEAR);
        tm.tm_mon = (tm.tm_mon - 1) % MONTHS_PER_YEAR + 1;
      } else if (tm.tm_mon < 1) {
        tm.tm_year += Math.trunc(tm.tm_mon / MONTHS_PER_YEAR) - 1;
        tm.tm_mon = tm.tm_mon % MONTHS_PER_YEAR + MONTHS_PER_YEAR;
      }
      // adjust for end of month boundary problems...
      if (tm.tm_mday > day_tab[+(tm.tm_year % 4 === 0 && (tm.tm_year % 100 !== 0 || tm.tm_year % 400 === 0))][tm.tm_mon - 1]) {
        tm.tm_mday = day_tab[+(tm.tm_year % 4 === 0 && (tm.tm_year % 100 !== 0 || tm.tm_year % 400 === 0))][tm.tm_mon - 1];
      }
      if (tm2timestamp(tm, fsec[0], null, timestamp) !== 0) {
        throw ereport(21, $c, 3169, 'timestamp_pl_interval')(errcode(134217858), errmsg("timestamp out of range"));
      }
    }
    if (span.day !== 0) {
      const tt = new pg_tm();
      const tm: pg_tm = tt;
      const fsec = [0];
      let julian: number = 0;
      if (timestamp2tm(timestamp[0], null, tm, fsec, null, null) !== 0) {
        throw ereport(21, $c, 3182, 'timestamp_pl_interval')(errcode(134217858), errmsg("timestamp out of range"));
      }
      // Add days by converting to and from Julian.  We need an overflow
      // check here since j2date expects a non-negative integer input.
      julian = date2j(tm.tm_year, tm.tm_mon, tm.tm_mday);
      if (($n = julian + span.day) !== (julian = $n | 0) || julian < 0) {
        throw ereport(21, $c, 3193, 'timestamp_pl_interval')(errcode(134217858), errmsg("timestamp out of range"));
      }
      j2date(julian, tm.tm_year$, tm.tm_mon$, tm.tm_mday$);
      if (tm2timestamp(tm, fsec[0], null, timestamp) !== 0) {
        throw ereport(21, $c, 3199, 'timestamp_pl_interval')(errcode(134217858), errmsg("timestamp out of range"));
      }
    }
    if (($b = timestamp[0] + span.time) !== (timestamp[0] = BigInt.asIntN(64, $b))) {
      throw ereport(21, $c, 3205, 'timestamp_pl_interval')(errcode(134217858), errmsg("timestamp out of range"));
    }
    if (!(-211813488000000000n <= timestamp[0] && timestamp[0] < 9223371331200000000n)) {
      throw ereport(21, $c, 3210, 'timestamp_pl_interval')(errcode(134217858), errmsg("timestamp out of range"));
    }
    result = timestamp[0];
  }
  return TimestampGetDatum(result);
}

export function timestamp_mi_interval(fcinfo: FunctionCallInfoBaseData): Datum {
  const timestamp: Timestamp = DatumGetTimestamp(fcinfo.args[0].value);
  const span: Interval = DatumGetIntervalP(fcinfo.args[1].value);
  const tspan = Interval.alloc();
  interval_um_internal(span, tspan);
  return DirectFunctionCall2Coll(timestamp_pl_interval, 0, TimestampGetDatum(timestamp), tspan ?? 0);
}

/**
 * timestamptz_pl_interval_internal()
 * Add an interval to a timestamptz, in the given (or session) timezone.
 *
 * Note that interval has provisions for qualitative year/month and day
 * units, so try to do the right thing with them.
 * To add a month, increment the month, and use the same day of month.
 * Then, if the next month has fewer days, set the day of month
 * to the last day of month.
 * To add a day, increment the mday, and use the same time of day.
 * Lastly, add in the "quantitative time".
 */
export function timestamptz_pl_interval_internal(timestamp_in: TimestampTz, span: Interval, attimezone: pg_tz): TimestampTz {
  let $n: number;
  let $b: bigint;
  const timestamp = [timestamp_in];
  let result: TimestampTz = 0n;
  const tz = [0];
  // Handle infinities.
  //
  // We treat anything that amounts to "infinity - infinity" as an error,
  // since the timestamptz type has nothing equivalent to NaN.
  if (span.month === -2147483648 && span.day === -2147483648 && span.time === -9223372036854775808n) {
    if (timestamp[0] === 9223372036854775807n) {
      throw ereport(21, $c, 3264, 'timestamptz_pl_interval_internal')(errcode(134217858), errmsg("timestamp out of range"));
    } else {
      result = -9223372036854775808n;
    }
  } else if (span.month === 2147483647 && span.day === 2147483647 && span.time === 9223372036854775807n) {
    if (timestamp[0] === -9223372036854775808n) {
      throw ereport(21, $c, 3273, 'timestamptz_pl_interval_internal')(errcode(134217858), errmsg("timestamp out of range"));
    } else {
      result = 9223372036854775807n;
    }
  } else if (timestamp[0] === -9223372036854775808n || timestamp[0] === 9223372036854775807n) {
    result = timestamp[0];
  } else {
    // Use session timezone if caller asks for default
    if (attimezone === null) {
      attimezone = session_timezone;
    }
    if (span.month !== 0) {
      const tt = new pg_tm();
      const tm: pg_tm = tt;
      const fsec = [0];
      if (timestamp2tm(timestamp[0], tz, tm, fsec, null, attimezone) !== 0) {
        throw ereport(21, $c, 3294, 'timestamptz_pl_interval_internal')(errcode(134217858), errmsg("timestamp out of range"));
      }
      if (($n = tm.tm_mon + span.month) !== (tm.tm_mon = $n | 0)) {
        throw ereport(21, $c, 3299, 'timestamptz_pl_interval_internal')(errcode(134217858), errmsg("timestamp out of range"));
      }
      if (tm.tm_mon > MONTHS_PER_YEAR) {
        tm.tm_year += Math.trunc((tm.tm_mon - 1) / MONTHS_PER_YEAR);
        tm.tm_mon = (tm.tm_mon - 1) % MONTHS_PER_YEAR + 1;
      } else if (tm.tm_mon < 1) {
        tm.tm_year += Math.trunc(tm.tm_mon / MONTHS_PER_YEAR) - 1;
        tm.tm_mon = tm.tm_mon % MONTHS_PER_YEAR + MONTHS_PER_YEAR;
      }
      // adjust for end of month boundary problems...
      if (tm.tm_mday > day_tab[+(tm.tm_year % 4 === 0 && (tm.tm_year % 100 !== 0 || tm.tm_year % 400 === 0))][tm.tm_mon - 1]) {
        tm.tm_mday = day_tab[+(tm.tm_year % 4 === 0 && (tm.tm_year % 100 !== 0 || tm.tm_year % 400 === 0))][tm.tm_mon - 1];
      }
      tz[0] = DetermineTimeZoneOffset(tm, attimezone);
      if (tm2timestamp(tm, fsec[0], tz, timestamp) !== 0) {
        throw ereport(21, $c, 3320, 'timestamptz_pl_interval_internal')(errcode(134217858), errmsg("timestamp out of range"));
      }
    }
    if (span.day !== 0) {
      const tt = new pg_tm();
      const tm: pg_tm = tt;
      const fsec = [0];
      let julian: number = 0;
      if (timestamp2tm(timestamp[0], tz, tm, fsec, null, attimezone) !== 0) {
        throw ereport(21, $c, 3333, 'timestamptz_pl_interval_internal')(errcode(134217858), errmsg("timestamp out of range"));
      }
      // Add days by converting to and from Julian.  We need an overflow
      // check here since j2date expects a non-negative integer input.
      // In practice though, it will give correct answers for small
      // negative Julian dates; we should allow -1 to avoid
      // timezone-dependent failures, as discussed in timestamp.h.
      julian = date2j(tm.tm_year, tm.tm_mon, tm.tm_mday);
      if (($n = julian + span.day) !== (julian = $n | 0) || julian < -1) {
        throw ereport(21, $c, 3347, 'timestamptz_pl_interval_internal')(errcode(134217858), errmsg("timestamp out of range"));
      }
      j2date(julian, tm.tm_year$, tm.tm_mon$, tm.tm_mday$);
      tz[0] = DetermineTimeZoneOffset(tm, attimezone);
      if (tm2timestamp(tm, fsec[0], tz, timestamp) !== 0) {
        throw ereport(21, $c, 3355, 'timestamptz_pl_interval_internal')(errcode(134217858), errmsg("timestamp out of range"));
      }
    }
    if (($b = timestamp[0] + span.time) !== (timestamp[0] = BigInt.asIntN(64, $b))) {
      throw ereport(21, $c, 3361, 'timestamptz_pl_interval_internal')(errcode(134217858), errmsg("timestamp out of range"));
    }
    if (!(-211813488000000000n <= timestamp[0] && timestamp[0] < 9223371331200000000n)) {
      throw ereport(21, $c, 3366, 'timestamptz_pl_interval_internal')(errcode(134217858), errmsg("timestamp out of range"));
    }
    result = timestamp[0];
  }
  return result;
}

/**
 * timestamptz_mi_interval_internal()
 * As above, but subtract the interval.
 */
export function timestamptz_mi_interval_internal(timestamp: TimestampTz, span: Interval, attimezone: pg_tz): TimestampTz {
  const tspan = Interval.alloc();
  interval_um_internal(span, tspan);
  return timestamptz_pl_interval_internal(timestamp, tspan, attimezone);
}

/**
 * timestamptz_pl_interval()
 * Add an interval to a timestamptz, in the session timezone.
 */
export function timestamptz_pl_interval(fcinfo: FunctionCallInfoBaseData): Datum {
  const timestamp: TimestampTz = DatumGetTimestampTz(fcinfo.args[0].value);
  const span: Interval = DatumGetIntervalP(fcinfo.args[1].value);
  return TimestampGetDatum(timestamptz_pl_interval_internal(timestamp, span, null));
}

export function timestamptz_mi_interval(fcinfo: FunctionCallInfoBaseData): Datum {
  const timestamp: TimestampTz = DatumGetTimestampTz(fcinfo.args[0].value);
  const span: Interval = DatumGetIntervalP(fcinfo.args[1].value);
  return TimestampGetDatum(timestamptz_mi_interval_internal(timestamp, span, null));
}

/**
 * timestamptz_pl_interval_at_zone()
 * Add an interval to a timestamptz, in the specified timezone.
 */
export function timestamptz_pl_interval_at_zone(fcinfo: FunctionCallInfoBaseData): Datum {
  const timestamp: TimestampTz = DatumGetTimestampTz(fcinfo.args[0].value);
  const span: Interval = DatumGetIntervalP(fcinfo.args[1].value);
  const zone: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  const attimezone: pg_tz = lookup_timezone(zone);
  return TimestampGetDatum(timestamptz_pl_interval_internal(timestamp, span, attimezone));
}

export function timestamptz_mi_interval_at_zone(fcinfo: FunctionCallInfoBaseData): Datum {
  const timestamp: TimestampTz = DatumGetTimestampTz(fcinfo.args[0].value);
  const span: Interval = DatumGetIntervalP(fcinfo.args[1].value);
  const zone: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  const attimezone: pg_tz = lookup_timezone(zone);
  return TimestampGetDatum(timestamptz_mi_interval_internal(timestamp, span, attimezone));
}

/**
 * interval_um_internal()
 * Negate an interval.
 */
export function interval_um_internal(interval: Interval, result: Interval): void {
  let $n: number;
  let $b: bigint;
  if (interval.month === -2147483648 && interval.day === -2147483648 && interval.time === -9223372036854775808n) {
    result.time = 9223372036854775807n;
    result.day = 2147483647;
    result.month = 2147483647;
  } else if (interval.month === 2147483647 && interval.day === 2147483647 && interval.time === 9223372036854775807n) {
    result.time = -9223372036854775808n;
    result.day = -2147483648;
    result.month = -2147483648;
  } else {
    // Negate each field, guarding against overflow
    if (($b = 0n - interval.time) !== (result.time = BigInt.asIntN(64, $b)) || ($n = 0 - interval.day) !== (result.day = $n | 0) || ($n = 0 - interval.month) !== (result.month = $n | 0) || (result.month === -2147483648 && result.day === -2147483648 && result.time === -9223372036854775808n || result.month === 2147483647 && result.day === 2147483647 && result.time === 9223372036854775807n)) {
      throw ereport(21, $c, 3458, 'interval_um_internal')(errcode(134217858), errmsg("interval out of range"));
    }
  }
}

export function interval_um(fcinfo: FunctionCallInfoBaseData): Datum {
  const interval: Interval = DatumGetIntervalP(fcinfo.args[0].value);
  let result: Interval = null;
  result = Interval.palloc();
  interval_um_internal(interval, result);
  return IntervalPGetDatum(result);
}

export function interval_smaller(fcinfo: FunctionCallInfoBaseData): Datum {
  const interval1: Interval = DatumGetIntervalP(fcinfo.args[0].value);
  const interval2: Interval = DatumGetIntervalP(fcinfo.args[1].value);
  let result: Interval = null;
  // use interval_cmp_internal to be sure this agrees with comparisons
  if (interval_cmp_internal(interval1, interval2) < 0) {
    result = interval1;
  } else {
    result = interval2;
  }
  return IntervalPGetDatum(result);
}

export function interval_larger(fcinfo: FunctionCallInfoBaseData): Datum {
  const interval1: Interval = DatumGetIntervalP(fcinfo.args[0].value);
  const interval2: Interval = DatumGetIntervalP(fcinfo.args[1].value);
  let result: Interval = null;
  if (interval_cmp_internal(interval1, interval2) > 0) {
    result = interval1;
  } else {
    result = interval2;
  }
  return IntervalPGetDatum(result);
}

export function finite_interval_pl(span1: Interval, span2: Interval, result: Interval): void {
  let $n: number;
  let $b: bigint;
  if (($n = span1.month + span2.month) !== (result.month = $n | 0) || ($n = span1.day + span2.day) !== (result.day = $n | 0) || ($b = span1.time + span2.time) !== (result.time = BigInt.asIntN(64, $b)) || (result.month === -2147483648 && result.day === -2147483648 && result.time === -9223372036854775808n || result.month === 2147483647 && result.day === 2147483647 && result.time === 9223372036854775807n)) {
    throw ereport(21, $c, 3516, 'finite_interval_pl')(errcode(134217858), errmsg("interval out of range"));
  }
}

export function interval_pl(fcinfo: FunctionCallInfoBaseData): Datum {
  const span1: Interval = DatumGetIntervalP(fcinfo.args[0].value);
  const span2: Interval = DatumGetIntervalP(fcinfo.args[1].value);
  let result: Interval = null;
  result = Interval.palloc();
  // Handle infinities.
  //
  // We treat anything that amounts to "infinity - infinity" as an error,
  // since the interval type has nothing equivalent to NaN.
  if (span1.month === -2147483648 && span1.day === -2147483648 && span1.time === -9223372036854775808n) {
    if (span2.month === 2147483647 && span2.day === 2147483647 && span2.time === 9223372036854775807n) {
      throw ereport(21, $c, 3539, 'interval_pl')(errcode(134217858), errmsg("interval out of range"));
    } else {
      result.time = -9223372036854775808n;
      result.day = -2147483648;
      result.month = -2147483648;
    }
  } else if (span1.month === 2147483647 && span1.day === 2147483647 && span1.time === 9223372036854775807n) {
    if (span2.month === -2147483648 && span2.day === -2147483648 && span2.time === -9223372036854775808n) {
      throw ereport(21, $c, 3548, 'interval_pl')(errcode(134217858), errmsg("interval out of range"));
    } else {
      result.time = 9223372036854775807n;
      result.day = 2147483647;
      result.month = 2147483647;
    }
  } else if (span2.month === -2147483648 && span2.day === -2147483648 && span2.time === -9223372036854775808n || span2.month === 2147483647 && span2.day === 2147483647 && span2.time === 9223372036854775807n) {
    memcpy(result, span2, Interval.$size);
  } else {
    finite_interval_pl(span1, span2, result);
  }
  return IntervalPGetDatum(result);
}

export function finite_interval_mi(span1: Interval, span2: Interval, result: Interval): void {
  let $n: number;
  let $b: bigint;
  if (($n = span1.month - span2.month) !== (result.month = $n | 0) || ($n = span1.day - span2.day) !== (result.day = $n | 0) || ($b = span1.time - span2.time) !== (result.time = BigInt.asIntN(64, $b)) || (result.month === -2147483648 && result.day === -2147483648 && result.time === -9223372036854775808n || result.month === 2147483647 && result.day === 2147483647 && result.time === 9223372036854775807n)) {
    throw ereport(21, $c, 3572, 'finite_interval_mi')(errcode(134217858), errmsg("interval out of range"));
  }
}

export function interval_mi(fcinfo: FunctionCallInfoBaseData): Datum {
  const span1: Interval = DatumGetIntervalP(fcinfo.args[0].value);
  const span2: Interval = DatumGetIntervalP(fcinfo.args[1].value);
  let result: Interval = null;
  result = Interval.palloc();
  // Handle infinities.
  //
  // We treat anything that amounts to "infinity - infinity" as an error,
  // since the interval type has nothing equivalent to NaN.
  if (span1.month === -2147483648 && span1.day === -2147483648 && span1.time === -9223372036854775808n) {
    if (span2.month === -2147483648 && span2.day === -2147483648 && span2.time === -9223372036854775808n) {
      throw ereport(21, $c, 3595, 'interval_mi')(errcode(134217858), errmsg("interval out of range"));
    } else {
      result.time = -9223372036854775808n;
      result.day = -2147483648;
      result.month = -2147483648;
    }
  } else if (span1.month === 2147483647 && span1.day === 2147483647 && span1.time === 9223372036854775807n) {
    if (span2.month === 2147483647 && span2.day === 2147483647 && span2.time === 9223372036854775807n) {
      throw ereport(21, $c, 3604, 'interval_mi')(errcode(134217858), errmsg("interval out of range"));
    } else {
      result.time = 9223372036854775807n;
      result.day = 2147483647;
      result.month = 2147483647;
    }
  } else if (span2.month === -2147483648 && span2.day === -2147483648 && span2.time === -9223372036854775808n) {
    result.time = 9223372036854775807n;
    result.day = 2147483647;
    result.month = 2147483647;
  } else if (span2.month === 2147483647 && span2.day === 2147483647 && span2.time === 9223372036854775807n) {
    result.time = -9223372036854775808n;
    result.day = -2147483648;
    result.month = -2147483648;
  } else {
    finite_interval_mi(span1, span2, result);
  }
  return IntervalPGetDatum(result);
}

/**
 * There is no interval_abs():  it is unclear what value to return:
 *   http://archives.postgresql.org/pgsql-general/2009-10/msg01031.php
 *   http://archives.postgresql.org/pgsql-general/2009-11/msg00041.php
 */
export function interval_mul(fcinfo: FunctionCallInfoBaseData): Datum {
  let $n: number;
  let span: Interval = null;
  let factor: number = 0;
  let month_remainder_days: number = 0;
  let sec_remainder: number = 0;
  let result_double: number = 0;
  let orig_month: number = 0;
  let orig_day: number = 0;
  let result: Interval = null;
  out_of_range: {
    span = DatumGetIntervalP(fcinfo.args[0].value);
    factor = DatumGetFloat8(fcinfo.args[1].value);
    orig_month = span.month;
    orig_day = span.day;
    result = Interval.palloc();
    // Handle NaN and infinities.
    //
    // We treat "0 * infinity" and "infinity * 0" as errors, since the
    // interval type has nothing equivalent to NaN.
    if (Number.isNaN(factor)) {
      break out_of_range;
    }
    if (span.month === -2147483648 && span.day === -2147483648 && span.time === -9223372036854775808n || span.month === 2147483647 && span.day === 2147483647 && span.time === 9223372036854775807n) {
      if (factor === 0) {
        break out_of_range;
      }
      if (factor < 0) {
        interval_um_internal(span, result);
      } else {
        memcpy(result, span, Interval.$size);
      }
      return IntervalPGetDatum(result);
    }
    if (isinf(factor)) {
      const isign: number = interval_sign(span);
      if (isign === 0) {
        break out_of_range;
      }
      if (factor * isign < 0) {
        result.time = -9223372036854775808n;
        result.day = -2147483648;
        result.month = -2147483648;
      } else {
        result.time = 9223372036854775807n;
        result.day = 2147483647;
        result.month = 2147483647;
      }
      return IntervalPGetDatum(result);
    }
    result_double = span.month * factor;
    if (Number.isNaN(result_double) || !(result_double >= -2147483648 && result_double < -(-2147483648))) {
      break out_of_range;
    }
    result.month = Math.trunc(result_double);
    result_double = span.day * factor;
    if (Number.isNaN(result_double) || !(result_double >= -2147483648 && result_double < -(-2147483648))) {
      break out_of_range;
    }
    result.day = Math.trunc(result_double);
    // The above correctly handles the whole-number part of the month and day
    // products, but we have to do something with any fractional part
    // resulting when the factor is non-integral.  We cascade the fractions
    // down to lower units using the conversion factors DAYS_PER_MONTH and
    // SECS_PER_DAY.  Note we do NOT cascade up, since we are not forced to do
    // so by the representation.  The user can choose to cascade up later,
    // using justify_hours and/or justify_days.
    // Fractional months full days into days.
    //
    // Floating point calculation are inherently imprecise, so these
    // calculations are crafted to produce the most reliable result possible.
    // TSROUND() is needed to more accurately produce whole numbers where
    // appropriate.
    month_remainder_days = (orig_month * factor - result.month) * DAYS_PER_MONTH;
    month_remainder_days = rint(month_remainder_days * 1000000) / 1000000;
    sec_remainder = (orig_day * factor - result.day + month_remainder_days - Math.trunc(month_remainder_days)) * SECS_PER_DAY;
    sec_remainder = rint(sec_remainder * 1000000) / 1000000;
    // Might have 24:00:00 hours due to rounding, or >24 hours because of time
    // cascade from months and days.  It might still be >24 if the combination
    // of cascade and the seconds factor operation itself.
    if (fabs(sec_remainder) >= SECS_PER_DAY) {
      if (($n = result.day + Math.trunc(sec_remainder / SECS_PER_DAY)) !== (result.day = $n | 0)) {
        break out_of_range;
      }
      sec_remainder -= Math.trunc(sec_remainder / SECS_PER_DAY) * SECS_PER_DAY;
    }
    // cascade units down
    if (($n = result.day + Math.trunc(month_remainder_days)) !== (result.day = $n | 0)) {
      break out_of_range;
    }
    result_double = rint(Number(span.time) * factor + sec_remainder * USECS_PER_SEC);
    if (Number.isNaN(result_double) || !(result_double >= -9223372036854775808 && result_double < -(-9223372036854775808))) {
      break out_of_range;
    }
    result.time = BigInt(Math.trunc(result_double));
    if (result.month === -2147483648 && result.day === -2147483648 && result.time === -9223372036854775808n || result.month === 2147483647 && result.day === 2147483647 && result.time === 9223372036854775807n) {
      break out_of_range;
    }
    return IntervalPGetDatum(result);
  }
  throw ereport(21, $c, 3739, 'interval_mul')(errcode(134217858), errmsg("interval out of range"));
  fcinfo.isnull = true; // keep compiler quiet
  return 0;
}

export function mul_d_interval(fcinfo: FunctionCallInfoBaseData): Datum {
  // Args are float8 and Interval *, but leave them as generic Datum
  const factor: Datum = fcinfo.args[0].value;
  const span: Datum = fcinfo.args[1].value;
  return DirectFunctionCall2Coll(interval_mul, 0, span, factor);
}

export function interval_div(fcinfo: FunctionCallInfoBaseData): Datum {
  let $n: number;
  let span: Interval = null;
  let factor: number = 0;
  let month_remainder_days: number = 0;
  let sec_remainder: number = 0;
  let result_double: number = 0;
  let orig_month: number = 0;
  let orig_day: number = 0;
  let result: Interval = null;
  out_of_range: {
    span = DatumGetIntervalP(fcinfo.args[0].value);
    factor = DatumGetFloat8(fcinfo.args[1].value);
    orig_month = span.month;
    orig_day = span.day;
    result = Interval.palloc();
    if (factor === 0) {
      throw ereport(21, $c, 3771, 'interval_div')(errcode(33816706), errmsg("division by zero"));
    }
    // Handle NaN and infinities.
    //
    // We treat "infinity / infinity" as an error, since the interval type has
    // nothing equivalent to NaN.  Otherwise, dividing by infinity is handled
    // by the regular division code, causing all fields to be set to zero.
    if (Number.isNaN(factor)) {
      break out_of_range;
    }
    if (span.month === -2147483648 && span.day === -2147483648 && span.time === -9223372036854775808n || span.month === 2147483647 && span.day === 2147483647 && span.time === 9223372036854775807n) {
      if (isinf(factor)) {
        break out_of_range;
      }
      if (factor < 0) {
        interval_um_internal(span, result);
      } else {
        memcpy(result, span, Interval.$size);
      }
      return IntervalPGetDatum(result);
    }
    result_double = span.month / factor;
    if (Number.isNaN(result_double) || !(result_double >= -2147483648 && result_double < -(-2147483648))) {
      break out_of_range;
    }
    result.month = Math.trunc(result_double);
    result_double = span.day / factor;
    if (Number.isNaN(result_double) || !(result_double >= -2147483648 && result_double < -(-2147483648))) {
      break out_of_range;
    }
    result.day = Math.trunc(result_double);
    // Fractional months full days into days.  See comment in interval_mul().
    month_remainder_days = (orig_month / factor - result.month) * DAYS_PER_MONTH;
    month_remainder_days = rint(month_remainder_days * 1000000) / 1000000;
    sec_remainder = (orig_day / factor - result.day + month_remainder_days - Math.trunc(month_remainder_days)) * SECS_PER_DAY;
    sec_remainder = rint(sec_remainder * 1000000) / 1000000;
    if (fabs(sec_remainder) >= SECS_PER_DAY) {
      if (($n = result.day + Math.trunc(sec_remainder / SECS_PER_DAY)) !== (result.day = $n | 0)) {
        break out_of_range;
      }
      sec_remainder -= Math.trunc(sec_remainder / SECS_PER_DAY) * SECS_PER_DAY;
    }
    // cascade units down
    if (($n = result.day + Math.trunc(month_remainder_days)) !== (result.day = $n | 0)) {
      break out_of_range;
    }
    result_double = rint(Number(span.time) / factor + sec_remainder * USECS_PER_SEC);
    if (Number.isNaN(result_double) || !(result_double >= -9223372036854775808 && result_double < -(-9223372036854775808))) {
      break out_of_range;
    }
    result.time = BigInt(Math.trunc(result_double));
    if (result.month === -2147483648 && result.day === -2147483648 && result.time === -9223372036854775808n || result.month === 2147483647 && result.day === 2147483647 && result.time === 9223372036854775807n) {
      break out_of_range;
    }
    return IntervalPGetDatum(result);
  }
  throw ereport(21, $c, 3840, 'interval_div')(errcode(134217858), errmsg("interval out of range"));
  fcinfo.isnull = true; // keep compiler quiet
  return 0;
}

/**
 * in_range support functions for timestamps and intervals.
 *
 * Per SQL spec, we support these with interval as the offset type.
 * The spec's restriction that the offset not be negative is a bit hard to
 * decipher for intervals, but we choose to interpret it the same as our
 * interval comparison operators would.
 */
export function in_range_timestamptz_interval(fcinfo: FunctionCallInfoBaseData): Datum {
  const val: TimestampTz = DatumGetTimestampTz(fcinfo.args[0].value);
  const base: TimestampTz = DatumGetTimestampTz(fcinfo.args[1].value);
  const offset: Interval = DatumGetIntervalP(fcinfo.args[2].value);
  const sub: boolean = DatumGetBool(fcinfo.args[3].value);
  const less: boolean = DatumGetBool(fcinfo.args[4].value);
  let sum: TimestampTz = 0n;
  if (interval_sign(offset) < 0) {
    throw ereport(21, $c, 3868, 'in_range_timestamptz_interval')(errcode(50593922), errmsg("invalid preceding or following size in window function"));
  }
  // Deal with cases where both base and offset are infinite, and computing
  // base +/- offset would cause an error.  As for float and numeric types,
  // we assume that all values infinitely precede +infinity and infinitely
  // follow -infinity.  See in_range_float8_float8() for reasoning.
  if (offset.month === 2147483647 && offset.day === 2147483647 && offset.time === 9223372036854775807n && (sub ? base === 9223372036854775807n : base === -9223372036854775808n)) {
    return BoolGetDatum(true);
  }
  // We don't currently bother to avoid overflow hazards here
  if (sub) {
    sum = timestamptz_mi_interval_internal(base, offset, null);
  } else {
    sum = timestamptz_pl_interval_internal(base, offset, null);
  }
  if (less) {
    return BoolGetDatum(val <= sum);
  } else {
    return BoolGetDatum(val >= sum);
  }
}

export function in_range_timestamp_interval(fcinfo: FunctionCallInfoBaseData): Datum {
  const val: Timestamp = DatumGetTimestamp(fcinfo.args[0].value);
  const base: Timestamp = DatumGetTimestamp(fcinfo.args[1].value);
  const offset: Interval = DatumGetIntervalP(fcinfo.args[2].value);
  const sub: boolean = DatumGetBool(fcinfo.args[3].value);
  const less: boolean = DatumGetBool(fcinfo.args[4].value);
  let sum: Timestamp = 0n;
  if (interval_sign(offset) < 0) {
    throw ereport(21, $c, 3905, 'in_range_timestamp_interval')(errcode(50593922), errmsg("invalid preceding or following size in window function"));
  }
  // Deal with cases where both base and offset are infinite, and computing
  // base +/- offset would cause an error.  As for float and numeric types,
  // we assume that all values infinitely precede +infinity and infinitely
  // follow -infinity.  See in_range_float8_float8() for reasoning.
  if (offset.month === 2147483647 && offset.day === 2147483647 && offset.time === 9223372036854775807n && (sub ? base === 9223372036854775807n : base === -9223372036854775808n)) {
    return BoolGetDatum(true);
  }
  // We don't currently bother to avoid overflow hazards here
  if (sub) {
    sum = DatumGetTimestamp(DirectFunctionCall2Coll(timestamp_mi_interval, 0, TimestampGetDatum(base), IntervalPGetDatum(offset)));
  } else {
    sum = DatumGetTimestamp(DirectFunctionCall2Coll(timestamp_pl_interval, 0, TimestampGetDatum(base), IntervalPGetDatum(offset)));
  }
  if (less) {
    return BoolGetDatum(val <= sum);
  } else {
    return BoolGetDatum(val >= sum);
  }
}

export function in_range_interval_interval(fcinfo: FunctionCallInfoBaseData): Datum {
  const val: Interval = DatumGetIntervalP(fcinfo.args[0].value);
  const base: Interval = DatumGetIntervalP(fcinfo.args[1].value);
  const offset: Interval = DatumGetIntervalP(fcinfo.args[2].value);
  const sub: boolean = DatumGetBool(fcinfo.args[3].value);
  const less: boolean = DatumGetBool(fcinfo.args[4].value);
  let sum: Interval = null;
  if (interval_sign(offset) < 0) {
    throw ereport(21, $c, 3946, 'in_range_interval_interval')(errcode(50593922), errmsg("invalid preceding or following size in window function"));
  }
  // Deal with cases where both base and offset are infinite, and computing
  // base +/- offset would cause an error.  As for float and numeric types,
  // we assume that all values infinitely precede +infinity and infinitely
  // follow -infinity.  See in_range_float8_float8() for reasoning.
  if (offset.month === 2147483647 && offset.day === 2147483647 && offset.time === 9223372036854775807n && (sub ? base.month === 2147483647 && base.day === 2147483647 && base.time === 9223372036854775807n : base.month === -2147483648 && base.day === -2147483648 && base.time === -9223372036854775808n)) {
    return BoolGetDatum(true);
  }
  // We don't currently bother to avoid overflow hazards here
  if (sub) {
    sum = DatumGetIntervalP(DirectFunctionCall2Coll(interval_mi, 0, IntervalPGetDatum(base), IntervalPGetDatum(offset)));
  } else {
    sum = DatumGetIntervalP(DirectFunctionCall2Coll(interval_pl, 0, IntervalPGetDatum(base), IntervalPGetDatum(offset)));
  }
  if (less) {
    return BoolGetDatum(interval_cmp_internal(val, sum) <= 0);
  } else {
    return BoolGetDatum(interval_cmp_internal(val, sum) >= 0);
  }
}

/**
 * Prepare state data for an interval aggregate function, that needs to compute
 * sum and count, in the aggregate's memory context.
 *
 * The function is used when the state data needs to be allocated in aggregate's
 * context. When the state data needs to be allocated in the current memory
 * context, we use palloc0 directly e.g. interval_avg_deserialize().
 */
export function makeIntervalAggState(fcinfo: FunctionCallInfoBaseData): IntervalAggState {
  let state_: IntervalAggState = null;
  const agg_context = [null] as Arr<MemoryContextData>;
  let old_context: MemoryContextData = null;
  if (AggCheckCallContext(fcinfo, agg_context) === 0) {
    throw elog(21, $c, 3993, 'makeIntervalAggState')("aggregate function called in non-aggregate context");
  }
  old_context = MemoryContextSwitchTo(agg_context[0]);
  state_ = new IntervalAggState();
  MemoryContextSwitchTo(old_context);
  return state_;
}

/** Accumulate a new input value for interval aggregate functions. */
export function do_interval_accum(state_: IntervalAggState, newval: Interval): void {
  // Infinite inputs are counted separately, and do not affect "N"
  if (newval.month === -2147483648 && newval.day === -2147483648 && newval.time === -9223372036854775808n) {
    state_.nInfcount++;
    return;
  }
  if (newval.month === 2147483647 && newval.day === 2147483647 && newval.time === 9223372036854775807n) {
    state_.pInfcount++;
    return;
  }
  finite_interval_pl(state_.sumX, newval, state_.sumX);
  state_.N++;
}

/** Remove the given interval value from the aggregated state. */
export function do_interval_discard(state_: IntervalAggState, newval: Interval): void {
  // Infinite inputs are counted separately, and do not affect "N"
  if (newval.month === -2147483648 && newval.day === -2147483648 && newval.time === -9223372036854775808n) {
    state_.nInfcount--;
    return;
  }
  if (newval.month === 2147483647 && newval.day === 2147483647 && newval.time === 9223372036854775807n) {
    state_.pInfcount--;
    return;
  }
  // Handle the to-be-discarded finite value.
  state_.N--;
  if (state_.N > 0n) {
    finite_interval_mi(state_.sumX, newval, state_.sumX);
  } else {
    // All values discarded, reset the state
    memset(state_.sumX, 0, Interval.$size);
  }
}

/** Transition function for sum() and avg() interval aggregates. */
export function interval_avg_accum(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: IntervalAggState = null;
  state_ = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  // Create the state data on the first call
  if (state_ === null) {
    state_ = makeIntervalAggState(fcinfo);
  }
  if (!fcinfo.args[1].isnull) {
    do_interval_accum(state_, DatumGetIntervalP(fcinfo.args[1].value));
  }
  return state_ ?? 0;
}

/**
 * Combine function for sum() and avg() interval aggregates.
 *
 * Combine the given internal aggregate states and place the combination in
 * the first argument.
 */
export function interval_avg_combine(fcinfo: FunctionCallInfoBaseData): Datum {
  let state1: IntervalAggState = null;
  let state2: IntervalAggState = null;
  state1 = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  state2 = fcinfo.args[1].isnull ? null : DatumGetPointer(fcinfo.args[1].value);
  if (state2 === null) {
    // NULL state2 is easy, just return state1, which we know is already
    // in the agg_context
    if (state1 === null) {
      fcinfo.isnull = true;
      return 0;
    }
    return state1 ?? 0;
  }
  if (state1 === null) {
    // manually copy all fields from state2 to state1
    state1 = makeIntervalAggState(fcinfo);
    state1.N = state2.N;
    state1.pInfcount = state2.pInfcount;
    state1.nInfcount = state2.nInfcount;
    state1.sumX.day = state2.sumX.day;
    state1.sumX.month = state2.sumX.month;
    state1.sumX.time = state2.sumX.time;
    return state1 ?? 0;
  }
  state1.N = BigInt.asIntN(64, state1.N + state2.N);
  state1.pInfcount = BigInt.asIntN(64, state1.pInfcount + state2.pInfcount);
  state1.nInfcount = BigInt.asIntN(64, state1.nInfcount + state2.nInfcount);
  // Accumulate finite interval values, if any.
  if (state2.N > 0n) {
    finite_interval_pl(state1.sumX, state2.sumX, state1.sumX);
  }
  return state1 ?? 0;
}

/**
 * interval_avg_serialize
 *   Serialize IntervalAggState for interval aggregates.
 */
export function interval_avg_serialize(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: IntervalAggState = null;
  let result: Ptr = null;
  // Ensure we disallow calling when not in aggregate context
  if (AggCheckCallContext(fcinfo, null) === 0) {
    throw elog(21, $c, 4144, 'interval_avg_serialize')("aggregate function called in non-aggregate context");
  }
  state_ = DatumGetPointer(fcinfo.args[0].value);
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  // N
  pq_sendint64(buf, BigInt.asUintN(64, state_.N));
  // sumX
  pq_sendint64(buf, BigInt.asUintN(64, state_.sumX.time));
  pq_sendint32(buf, state_.sumX.day >>> 0);
  pq_sendint32(buf, state_.sumX.month >>> 0);
  // pInfcount
  pq_sendint64(buf, BigInt.asUintN(64, state_.pInfcount));
  // nInfcount
  pq_sendint64(buf, BigInt.asUintN(64, state_.nInfcount));
  result = pq_endtypsend(buf);
  return result ?? 0;
}

/**
 * interval_avg_deserialize
 *   Deserialize bytea into IntervalAggState for interval aggregates.
 */
export function interval_avg_deserialize(fcinfo: FunctionCallInfoBaseData): Datum {
  let sstate: Ptr = null;
  let result: IntervalAggState = null;
  if (AggCheckCallContext(fcinfo, null) === 0) {
    throw elog(21, $c, 4181, 'interval_avg_deserialize')("aggregate function called in non-aggregate context");
  }
  sstate = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const buf = new StringInfoData();
  // Initialize a StringInfo so that we can "receive" it using the standard
  // recv-function infrastructure.
  initReadOnlyStringInfo(buf, VARDATA_ANY(sstate), VARSIZE_ANY_EXHDR(sstate) | 0);
  result = new IntervalAggState();
  // N
  result.N = pq_getmsgint64(buf);
  // sumX
  result.sumX.time = pq_getmsgint64(buf);
  result.sumX.day = pq_getmsgint(buf, 4) | 0;
  result.sumX.month = pq_getmsgint(buf, 4) | 0;
  // pInfcount
  result.pInfcount = pq_getmsgint64(buf);
  // nInfcount
  result.nInfcount = pq_getmsgint64(buf);
  pq_getmsgend(buf);
  return result ?? 0;
}

/** Inverse transition function for sum() and avg() interval aggregates. */
export function interval_avg_accum_inv(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: IntervalAggState = null;
  state_ = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  // Should not get here with no state
  if (state_ === null) {
    throw elog(21, $c, 4225, 'interval_avg_accum_inv')("interval_avg_accum_inv called with NULL state");
  }
  if (!fcinfo.args[1].isnull) {
    do_interval_discard(state_, DatumGetIntervalP(fcinfo.args[1].value));
  }
  return state_ ?? 0;
}

/** avg(interval) aggregate final function */
export function interval_avg(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: IntervalAggState = null;
  state_ = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  // If there were no non-null inputs, return NULL
  if (state_ === null || BigInt.asIntN(64, BigInt.asIntN(64, state_.N + state_.pInfcount) + state_.nInfcount) === 0n) {
    fcinfo.isnull = true;
    return 0;
  }
  // Aggregating infinities that all have the same sign produces infinity
  // with that sign.  Aggregating infinities with different signs results in
  // an error.
  if (state_.pInfcount > 0n || state_.nInfcount > 0n) {
    let result: Interval = null;
    if (state_.pInfcount > 0n && state_.nInfcount > 0n) {
      throw ereport(21, $c, 4255, 'interval_avg')(errcode(134217858), errmsg("interval out of range"));
    }
    result = Interval.palloc();
    if (state_.pInfcount > 0n) {
      result.time = 9223372036854775807n;
      result.day = 2147483647;
      result.month = 2147483647;
    } else {
      result.time = -9223372036854775808n;
      result.day = -2147483648;
      result.month = -2147483648;
    }
    return IntervalPGetDatum(result);
  }
  return DirectFunctionCall2Coll(interval_div, 0, IntervalPGetDatum(state_.sumX), Float8GetDatum(Number(state_.N)));
}

/** sum(interval) aggregate final function */
export function interval_sum(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: IntervalAggState = null;
  let result: Interval = null;
  state_ = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  // If there were no non-null inputs, return NULL
  if (state_ === null || BigInt.asIntN(64, BigInt.asIntN(64, state_.N + state_.pInfcount) + state_.nInfcount) === 0n) {
    fcinfo.isnull = true;
    return 0;
  }
  // Aggregating infinities that all have the same sign produces infinity
  // with that sign.  Aggregating infinities with different signs results in
  // an error.
  if (state_.pInfcount > 0n && state_.nInfcount > 0n) {
    throw ereport(21, $c, 4292, 'interval_sum')(errcode(134217858), errmsg("interval out of range"));
  }
  result = Interval.palloc();
  if (state_.pInfcount > 0n) {
    result.time = 9223372036854775807n;
    result.day = 2147483647;
    result.month = 2147483647;
  } else if (state_.nInfcount > 0n) {
    result.time = -9223372036854775808n;
    result.day = -2147483648;
    result.month = -2147483648;
  } else {
    memcpy(result, state_.sumX, Interval.$size);
  }
  return IntervalPGetDatum(result);
}

/**
 * timestamp_age()
 * Calculate time difference while retaining year/month fields.
 * Note that this does not result in an accurate absolute time span
 * since year and month are out of context once the arithmetic
 * is done.
 */
export function timestamp_age(fcinfo: FunctionCallInfoBaseData): Datum {
  const dt1: Timestamp = DatumGetTimestamp(fcinfo.args[0].value);
  const dt2: Timestamp = DatumGetTimestamp(fcinfo.args[1].value);
  let result: Interval = null;
  const fsec1 = [0];
  const fsec2 = [0];
  const tt = new pg_itm();
  const tm: pg_itm = tt;
  const tt1 = new pg_tm();
  const tm1: pg_tm = tt1;
  const tt2 = new pg_tm();
  const tm2: pg_tm = tt2;
  result = Interval.palloc();
  // Handle infinities.
  //
  // We treat anything that amounts to "infinity - infinity" as an error,
  // since the interval type has nothing equivalent to NaN.
  if (dt1 === -9223372036854775808n) {
    if (dt2 === -9223372036854775808n) {
      throw ereport(21, $c, 4341, 'timestamp_age')(errcode(134217858), errmsg("interval out of range"));
    } else {
      result.time = -9223372036854775808n;
      result.day = -2147483648;
      result.month = -2147483648;
    }
  } else if (dt1 === 9223372036854775807n) {
    if (dt2 === 9223372036854775807n) {
      throw ereport(21, $c, 4350, 'timestamp_age')(errcode(134217858), errmsg("interval out of range"));
    } else {
      result.time = 9223372036854775807n;
      result.day = 2147483647;
      result.month = 2147483647;
    }
  } else if (dt2 === -9223372036854775808n) {
    result.time = 9223372036854775807n;
    result.day = 2147483647;
    result.month = 2147483647;
  } else if (dt2 === 9223372036854775807n) {
    result.time = -9223372036854775808n;
    result.day = -2147483648;
    result.month = -2147483648;
  } else if (timestamp2tm(dt1, null, tm1, fsec1, null, null) === 0 && timestamp2tm(dt2, null, tm2, fsec2, null, null) === 0) {
    // form the symbolic difference
    tm.tm_usec = fsec1[0] - fsec2[0];
    tm.tm_sec = tm1.tm_sec - tm2.tm_sec;
    tm.tm_min = tm1.tm_min - tm2.tm_min;
    tm.tm_hour = BigInt(tm1.tm_hour - tm2.tm_hour);
    tm.tm_mday = tm1.tm_mday - tm2.tm_mday;
    tm.tm_mon = tm1.tm_mon - tm2.tm_mon;
    tm.tm_year = tm1.tm_year - tm2.tm_year;
    // flip sign if necessary...
    if (dt1 < dt2) {
      tm.tm_usec = -tm.tm_usec;
      tm.tm_sec = -tm.tm_sec;
      tm.tm_min = -tm.tm_min;
      tm.tm_hour = BigInt.asIntN(64, -tm.tm_hour);
      tm.tm_mday = -tm.tm_mday;
      tm.tm_mon = -tm.tm_mon;
      tm.tm_year = -tm.tm_year | 0;
    }
    // propagate any negative fields into the next higher field
    while (tm.tm_usec < 0) {
      tm.tm_usec = tm.tm_usec + USECS_PER_SEC | 0;
      tm.tm_sec--;
    }
    while (tm.tm_sec < 0) {
      tm.tm_sec += SECS_PER_MINUTE;
      tm.tm_min--;
    }
    while (tm.tm_min < 0) {
      tm.tm_min += MINS_PER_HOUR;
      tm.tm_hour--;
    }
    while (tm.tm_hour < 0n) {
      tm.tm_hour = BigInt.asIntN(64, tm.tm_hour + 24n);
      tm.tm_mday--;
    }
    while (tm.tm_mday < 0) {
      if (dt1 < dt2) {
        tm.tm_mday += day_tab[+(tm1.tm_year % 4 === 0 && (tm1.tm_year % 100 !== 0 || tm1.tm_year % 400 === 0))][tm1.tm_mon - 1];
        tm.tm_mon--;
      } else {
        tm.tm_mday += day_tab[+(tm2.tm_year % 4 === 0 && (tm2.tm_year % 100 !== 0 || tm2.tm_year % 400 === 0))][tm2.tm_mon - 1];
        tm.tm_mon--;
      }
    }
    while (tm.tm_mon < 0) {
      tm.tm_mon += MONTHS_PER_YEAR;
      tm.tm_year--;
    }
    // recover sign if necessary...
    if (dt1 < dt2) {
      tm.tm_usec = -tm.tm_usec;
      tm.tm_sec = -tm.tm_sec;
      tm.tm_min = -tm.tm_min;
      tm.tm_hour = BigInt.asIntN(64, -tm.tm_hour);
      tm.tm_mday = -tm.tm_mday;
      tm.tm_mon = -tm.tm_mon;
      tm.tm_year = -tm.tm_year | 0;
    }
    if (itm2interval(tm, result) !== 0) {
      throw ereport(21, $c, 4442, 'timestamp_age')(errcode(134217858), errmsg("interval out of range"));
    }
  } else {
    throw ereport(21, $c, 4447, 'timestamp_age')(errcode(134217858), errmsg("timestamp out of range"));
  }
  return IntervalPGetDatum(result);
}

/**
 * timestamptz_age()
 * Calculate time difference while retaining year/month fields.
 * Note that this does not result in an accurate absolute time span
 * since year and month are out of context once the arithmetic
 * is done.
 */
export function timestamptz_age(fcinfo: FunctionCallInfoBaseData): Datum {
  const dt1: TimestampTz = DatumGetTimestampTz(fcinfo.args[0].value);
  const dt2: TimestampTz = DatumGetTimestampTz(fcinfo.args[1].value);
  let result: Interval = null;
  const fsec1 = [0];
  const fsec2 = [0];
  const tt = new pg_itm();
  const tm: pg_itm = tt;
  const tt1 = new pg_tm();
  const tm1: pg_tm = tt1;
  const tt2 = new pg_tm();
  const tm2: pg_tm = tt2;
  const tz1 = [0];
  const tz2 = [0];
  result = Interval.palloc();
  // Handle infinities.
  //
  // We treat anything that amounts to "infinity - infinity" as an error,
  // since the interval type has nothing equivalent to NaN.
  if (dt1 === -9223372036854775808n) {
    if (dt2 === -9223372036854775808n) {
      throw ereport(21, $c, 4490, 'timestamptz_age')(errcode(134217858), errmsg("interval out of range"));
    } else {
      result.time = -9223372036854775808n;
      result.day = -2147483648;
      result.month = -2147483648;
    }
  } else if (dt1 === 9223372036854775807n) {
    if (dt2 === 9223372036854775807n) {
      throw ereport(21, $c, 4499, 'timestamptz_age')(errcode(134217858), errmsg("interval out of range"));
    } else {
      result.time = 9223372036854775807n;
      result.day = 2147483647;
      result.month = 2147483647;
    }
  } else if (dt2 === -9223372036854775808n) {
    result.time = 9223372036854775807n;
    result.day = 2147483647;
    result.month = 2147483647;
  } else if (dt2 === 9223372036854775807n) {
    result.time = -9223372036854775808n;
    result.day = -2147483648;
    result.month = -2147483648;
  } else if (timestamp2tm(dt1, tz1, tm1, fsec1, null, null) === 0 && timestamp2tm(dt2, tz2, tm2, fsec2, null, null) === 0) {
    // form the symbolic difference
    tm.tm_usec = fsec1[0] - fsec2[0];
    tm.tm_sec = tm1.tm_sec - tm2.tm_sec;
    tm.tm_min = tm1.tm_min - tm2.tm_min;
    tm.tm_hour = BigInt(tm1.tm_hour - tm2.tm_hour);
    tm.tm_mday = tm1.tm_mday - tm2.tm_mday;
    tm.tm_mon = tm1.tm_mon - tm2.tm_mon;
    tm.tm_year = tm1.tm_year - tm2.tm_year;
    // flip sign if necessary...
    if (dt1 < dt2) {
      tm.tm_usec = -tm.tm_usec;
      tm.tm_sec = -tm.tm_sec;
      tm.tm_min = -tm.tm_min;
      tm.tm_hour = BigInt.asIntN(64, -tm.tm_hour);
      tm.tm_mday = -tm.tm_mday;
      tm.tm_mon = -tm.tm_mon;
      tm.tm_year = -tm.tm_year | 0;
    }
    // propagate any negative fields into the next higher field
    while (tm.tm_usec < 0) {
      tm.tm_usec = tm.tm_usec + USECS_PER_SEC | 0;
      tm.tm_sec--;
    }
    while (tm.tm_sec < 0) {
      tm.tm_sec += SECS_PER_MINUTE;
      tm.tm_min--;
    }
    while (tm.tm_min < 0) {
      tm.tm_min += MINS_PER_HOUR;
      tm.tm_hour--;
    }
    while (tm.tm_hour < 0n) {
      tm.tm_hour = BigInt.asIntN(64, tm.tm_hour + 24n);
      tm.tm_mday--;
    }
    while (tm.tm_mday < 0) {
      if (dt1 < dt2) {
        tm.tm_mday += day_tab[+(tm1.tm_year % 4 === 0 && (tm1.tm_year % 100 !== 0 || tm1.tm_year % 400 === 0))][tm1.tm_mon - 1];
        tm.tm_mon--;
      } else {
        tm.tm_mday += day_tab[+(tm2.tm_year % 4 === 0 && (tm2.tm_year % 100 !== 0 || tm2.tm_year % 400 === 0))][tm2.tm_mon - 1];
        tm.tm_mon--;
      }
    }
    while (tm.tm_mon < 0) {
      tm.tm_mon += MONTHS_PER_YEAR;
      tm.tm_year--;
    }
    // Note: we deliberately ignore any difference between tz1 and tz2.
    // recover sign if necessary...
    if (dt1 < dt2) {
      tm.tm_usec = -tm.tm_usec;
      tm.tm_sec = -tm.tm_sec;
      tm.tm_min = -tm.tm_min;
      tm.tm_hour = BigInt.asIntN(64, -tm.tm_hour);
      tm.tm_mday = -tm.tm_mday;
      tm.tm_mon = -tm.tm_mon;
      tm.tm_year = -tm.tm_year | 0;
    }
    if (itm2interval(tm, result) !== 0) {
      throw ereport(21, $c, 4595, 'timestamptz_age')(errcode(134217858), errmsg("interval out of range"));
    }
  } else {
    throw ereport(21, $c, 4600, 'timestamptz_age')(errcode(134217858), errmsg("timestamp out of range"));
  }
  return IntervalPGetDatum(result);
}

// Conversion operators.

/**
 * timestamp_bin()
 * Bin timestamp into specified interval.
 */
export function timestamp_bin(fcinfo: FunctionCallInfoBaseData): Datum {
  let $b: bigint;
  const stride: Interval = DatumGetIntervalP(fcinfo.args[0].value);
  const timestamp: Timestamp = DatumGetTimestamp(fcinfo.args[1].value);
  const origin: Timestamp = DatumGetTimestamp(fcinfo.args[2].value);
  let result: Timestamp = 0n;
  let stride_usecs: Timestamp = 0n;
  let tm_diff: Timestamp = 0n;
  let tm_modulo: Timestamp = 0n;
  let tm_delta: Timestamp = 0n;
  if (timestamp === -9223372036854775808n || timestamp === 9223372036854775807n) {
    return TimestampGetDatum(timestamp);
  }
  if (origin === -9223372036854775808n || origin === 9223372036854775807n) {
    throw ereport(21, $c, 4633, 'timestamp_bin')(errcode(134217858), errmsg("origin out of range"));
  }
  if (stride.month === -2147483648 && stride.day === -2147483648 && stride.time === -9223372036854775808n || stride.month === 2147483647 && stride.day === 2147483647 && stride.time === 9223372036854775807n) {
    throw ereport(21, $c, 4638, 'timestamp_bin')(errcode(134217858), errmsg("timestamps cannot be binned into infinite intervals"));
  }
  if (stride.month !== 0) {
    throw ereport(21, $c, 4643, 'timestamp_bin')(errcode(1088), errmsg("timestamps cannot be binned into intervals containing months or years"));
  }
  if (($b = BigInt(stride.day) * 86400000000n) !== (stride_usecs = BigInt.asIntN(64, $b)) || ($b = stride_usecs + stride.time) !== (stride_usecs = BigInt.asIntN(64, $b))) {
    throw ereport(21, $c, 4649, 'timestamp_bin')(errcode(134217858), errmsg("interval out of range"));
  }
  if (stride_usecs <= 0n) {
    throw ereport(21, $c, 4654, 'timestamp_bin')(errcode(134217858), errmsg("stride must be greater than zero"));
  }
  if (($b = timestamp - origin) !== (tm_diff = BigInt.asIntN(64, $b))) {
    throw ereport(21, $c, 4659, 'timestamp_bin')(errcode(134217858), errmsg("interval out of range"));
  }
  // These calculations cannot overflow
  tm_modulo = tm_diff % stride_usecs;
  tm_delta = BigInt.asIntN(64, tm_diff - tm_modulo);
  result = BigInt.asIntN(64, origin + tm_delta);
  // We want to round towards -infinity, not 0, when tm_diff is negative and
  // not a multiple of stride_usecs.  This adjustment *can* cause overflow,
  // since the result might now be out of the range origin .. timestamp.
  if (tm_modulo < 0n) {
    if (($b = result - stride_usecs) !== (result = BigInt.asIntN(64, $b)) || !(-211813488000000000n <= result && result < 9223371331200000000n)) {
      throw ereport(21, $c, 4677, 'timestamp_bin')(errcode(134217858), errmsg("timestamp out of range"));
    }
  }
  return TimestampGetDatum(result);
}

/**
 * timestamp_trunc()
 * Truncate timestamp to specified units.
 */
export function timestamp_trunc(fcinfo: FunctionCallInfoBaseData): Datum {
  const units: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const timestamp: Timestamp = DatumGetTimestamp(fcinfo.args[1].value);
  const result = [0n];
  let type: number = 0;
  const val = [0];
  let lowunits: Ptr = null;
  const fsec = [0];
  const tt = new pg_tm();
  const tm: pg_tm = tt;
  lowunits = downcase_truncate_identifier(VARDATA_ANY(units), VARSIZE_ANY_EXHDR(units) | 0, false);
  type = DecodeUnits(0, lowunits, val);
  if (type === UNITS) {
    if (timestamp === -9223372036854775808n || timestamp === 9223372036854775807n) {
      // Errors thrown here for invalid units should exactly match those
      // below, else there will be unexpected discrepancies between
      // finite- and infinite-input cases.
      switch (val[0]) {
        case DTK_WEEK:
        case DTK_MILLENNIUM:
        case DTK_CENTURY:
        case DTK_DECADE:
        case DTK_YEAR:
        case DTK_QUARTER:
        case DTK_MONTH:
        case DTK_DAY:
        case DTK_HOUR:
        case DTK_MINUTE:
        case DTK_SECOND:
        case DTK_MILLISEC:
        case DTK_MICROSEC:
          return TimestampGetDatum(timestamp);
          break;
        default:
          throw ereport(21, $c, 4735, 'timestamp_trunc')(errcode(1088), errmsg("unit \"%s\" not supported for type %s", lowunits, format_type_be(1114)));
          result[0] = 0n;
      }
    }
    if (timestamp2tm(timestamp, null, tm, fsec, null, null) !== 0) {
      throw ereport(21, $c, 4744, 'timestamp_trunc')(errcode(134217858), errmsg("timestamp out of range"));
    }
    switch (val[0]) {
      case DTK_WEEK:
        {
          let woy: number = 0;
          woy = date2isoweek(tm.tm_year, tm.tm_mon, tm.tm_mday);
          // If it is week 52/53 and the month is January, then the
          // week must belong to the previous year. Also, some
          // December dates belong to the next year.
          if (woy >= 52 && tm.tm_mon === 1) {
            --tm.tm_year;
          }
          if (woy <= 1 && tm.tm_mon === MONTHS_PER_YEAR) {
            ++tm.tm_year;
          }
          isoweek2date(woy, tm.tm_year$, tm.tm_mon$, tm.tm_mday$);
          tm.tm_hour = 0;
          tm.tm_min = 0;
          tm.tm_sec = 0;
          fsec[0] = 0;
          break;
        }
      case DTK_MILLENNIUM:
        // see comments in timestamptz_trunc
        if (tm.tm_year > 0) {
          tm.tm_year = Math.trunc((tm.tm_year + 999) / 1000) * 1000 - 999;
        } else {
          tm.tm_year = -Math.trunc((999 - (tm.tm_year - 1)) / 1000) * 1000 + 1;
        }
      case DTK_CENTURY:
        // see comments in timestamptz_trunc
        if (tm.tm_year > 0) {
          tm.tm_year = Math.trunc((tm.tm_year + 99) / 100) * 100 - 99;
        } else {
          tm.tm_year = -Math.trunc((99 - (tm.tm_year - 1)) / 100) * 100 + 1;
        }
      case DTK_DECADE:
        // see comments in timestamptz_trunc
        if (val[0] !== DTK_MILLENNIUM && val[0] !== DTK_CENTURY) {
          if (tm.tm_year > 0) {
            tm.tm_year = Math.trunc(tm.tm_year / 10) * 10;
          } else {
            tm.tm_year = -Math.trunc((8 - (tm.tm_year - 1)) / 10) * 10;
          }
        }
      case DTK_YEAR:
        tm.tm_mon = 1;
      case DTK_QUARTER:
        tm.tm_mon = 3 * Math.trunc((tm.tm_mon - 1) / 3) + 1;
      case DTK_MONTH:
        tm.tm_mday = 1;
      case DTK_DAY:
        tm.tm_hour = 0;
      case DTK_HOUR:
        tm.tm_min = 0;
      case DTK_MINUTE:
        tm.tm_sec = 0;
      case DTK_SECOND:
        fsec[0] = 0;
        break;
      case DTK_MILLISEC:
        fsec[0] = Math.trunc(fsec[0] / 1000) * 1000;
        break;
      case DTK_MICROSEC:
        break;
      default:
        throw ereport(21, $c, 4826, 'timestamp_trunc')(errcode(1088), errmsg("unit \"%s\" not supported for type %s", lowunits, format_type_be(1114)));
        result[0] = 0n;
    }
    if (tm2timestamp(tm, fsec[0], null, result) !== 0) {
      throw ereport(21, $c, 4834, 'timestamp_trunc')(errcode(134217858), errmsg("timestamp out of range"));
    }
  } else {
    throw ereport(21, $c, 4840, 'timestamp_trunc')(errcode(50856066), errmsg("unit \"%s\" not recognized for type %s", lowunits, format_type_be(1114)));
    result[0] = 0n;
  }
  return TimestampGetDatum(result[0]);
}

/**
 * timestamptz_bin()
 * Bin timestamptz into specified interval using specified origin.
 */
export function timestamptz_bin(fcinfo: FunctionCallInfoBaseData): Datum {
  let $b: bigint;
  const stride: Interval = DatumGetIntervalP(fcinfo.args[0].value);
  const timestamp: TimestampTz = DatumGetTimestampTz(fcinfo.args[1].value);
  const origin: TimestampTz = DatumGetTimestampTz(fcinfo.args[2].value);
  let result: TimestampTz = 0n;
  let stride_usecs: TimestampTz = 0n;
  let tm_diff: TimestampTz = 0n;
  let tm_modulo: TimestampTz = 0n;
  let tm_delta: TimestampTz = 0n;
  if (timestamp === -9223372036854775808n || timestamp === 9223372036854775807n) {
    return TimestampTzGetDatum(timestamp);
  }
  if (origin === -9223372036854775808n || origin === 9223372036854775807n) {
    throw ereport(21, $c, 4870, 'timestamptz_bin')(errcode(134217858), errmsg("origin out of range"));
  }
  if (stride.month === -2147483648 && stride.day === -2147483648 && stride.time === -9223372036854775808n || stride.month === 2147483647 && stride.day === 2147483647 && stride.time === 9223372036854775807n) {
    throw ereport(21, $c, 4875, 'timestamptz_bin')(errcode(134217858), errmsg("timestamps cannot be binned into infinite intervals"));
  }
  if (stride.month !== 0) {
    throw ereport(21, $c, 4880, 'timestamptz_bin')(errcode(1088), errmsg("timestamps cannot be binned into intervals containing months or years"));
  }
  if (($b = BigInt(stride.day) * 86400000000n) !== (stride_usecs = BigInt.asIntN(64, $b)) || ($b = stride_usecs + stride.time) !== (stride_usecs = BigInt.asIntN(64, $b))) {
    throw ereport(21, $c, 4886, 'timestamptz_bin')(errcode(134217858), errmsg("interval out of range"));
  }
  if (stride_usecs <= 0n) {
    throw ereport(21, $c, 4891, 'timestamptz_bin')(errcode(134217858), errmsg("stride must be greater than zero"));
  }
  if (($b = timestamp - origin) !== (tm_diff = BigInt.asIntN(64, $b))) {
    throw ereport(21, $c, 4896, 'timestamptz_bin')(errcode(134217858), errmsg("interval out of range"));
  }
  // These calculations cannot overflow
  tm_modulo = tm_diff % stride_usecs;
  tm_delta = BigInt.asIntN(64, tm_diff - tm_modulo);
  result = BigInt.asIntN(64, origin + tm_delta);
  // We want to round towards -infinity, not 0, when tm_diff is negative and
  // not a multiple of stride_usecs.  This adjustment *can* cause overflow,
  // since the result might now be out of the range origin .. timestamp.
  if (tm_modulo < 0n) {
    if (($b = result - stride_usecs) !== (result = BigInt.asIntN(64, $b)) || !(-211813488000000000n <= result && result < 9223371331200000000n)) {
      throw ereport(21, $c, 4914, 'timestamptz_bin')(errcode(134217858), errmsg("timestamp out of range"));
    }
  }
  return TimestampTzGetDatum(result);
}

/**
 * Common code for timestamptz_trunc() and timestamptz_trunc_zone().
 *
 * tzp identifies the zone to truncate with respect to.  We assume
 * infinite timestamps have already been rejected.
 */
export function timestamptz_trunc_internal(units: Ptr, timestamp: TimestampTz, tzp: pg_tz): TimestampTz {
  const result = [0n];
  const tz = [0];
  let type: number = 0;
  const val = [0];
  let redotz: boolean = false;
  let lowunits: Ptr = null;
  const fsec = [0];
  const tt = new pg_tm();
  const tm: pg_tm = tt;
  lowunits = downcase_truncate_identifier(VARDATA_ANY(units), VARSIZE_ANY_EXHDR(units) | 0, false);
  type = DecodeUnits(0, lowunits, val);
  if (type === UNITS) {
    if (timestamp === -9223372036854775808n || timestamp === 9223372036854775807n) {
      // Errors thrown here for invalid units should exactly match those
      // below, else there will be unexpected discrepancies between
      // finite- and infinite-input cases.
      switch (val[0]) {
        case DTK_WEEK:
        case DTK_MILLENNIUM:
        case DTK_CENTURY:
        case DTK_DECADE:
        case DTK_YEAR:
        case DTK_QUARTER:
        case DTK_MONTH:
        case DTK_DAY:
        case DTK_HOUR:
        case DTK_MINUTE:
        case DTK_SECOND:
        case DTK_MILLISEC:
        case DTK_MICROSEC:
          return timestamp;
          break;
        default:
          throw ereport(21, $c, 4975, 'timestamptz_trunc_internal')(errcode(1088), errmsg("unit \"%s\" not supported for type %s", lowunits, format_type_be(1184)));
          result[0] = 0n;
      }
    }
    if (timestamp2tm(timestamp, tz, tm, fsec, null, tzp) !== 0) {
      throw ereport(21, $c, 4984, 'timestamptz_trunc_internal')(errcode(134217858), errmsg("timestamp out of range"));
    }
    switch (val[0]) {
      case DTK_WEEK:
        {
          let woy: number = 0;
          woy = date2isoweek(tm.tm_year, tm.tm_mon, tm.tm_mday);
          // If it is week 52/53 and the month is January, then the
          // week must belong to the previous year. Also, some
          // December dates belong to the next year.
          if (woy >= 52 && tm.tm_mon === 1) {
            --tm.tm_year;
          }
          if (woy <= 1 && tm.tm_mon === MONTHS_PER_YEAR) {
            ++tm.tm_year;
          }
          isoweek2date(woy, tm.tm_year$, tm.tm_mon$, tm.tm_mday$);
          tm.tm_hour = 0;
          tm.tm_min = 0;
          tm.tm_sec = 0;
          fsec[0] = 0;
          redotz = true;
          break;
        }
      // one may consider DTK_THOUSAND and DTK_HUNDRED...
      case DTK_MILLENNIUM:
        // truncating to the millennium? what is this supposed to
        // mean? let us put the first year of the millennium... i.e.
        // -1000, 1, 1001, 2001...
        if (tm.tm_year > 0) {
          tm.tm_year = Math.trunc((tm.tm_year + 999) / 1000) * 1000 - 999;
        } else {
          tm.tm_year = -Math.trunc((999 - (tm.tm_year - 1)) / 1000) * 1000 + 1;
        }
      case DTK_CENTURY:
        // truncating to the century? as above: -100, 1, 101...
        if (tm.tm_year > 0) {
          tm.tm_year = Math.trunc((tm.tm_year + 99) / 100) * 100 - 99;
        } else {
          tm.tm_year = -Math.trunc((99 - (tm.tm_year - 1)) / 100) * 100 + 1;
        }
      case DTK_DECADE:
        // truncating to the decade? first year of the decade. must
        // not be applied if year was truncated before!
        if (val[0] !== DTK_MILLENNIUM && val[0] !== DTK_CENTURY) {
          if (tm.tm_year > 0) {
            tm.tm_year = Math.trunc(tm.tm_year / 10) * 10;
          } else {
            tm.tm_year = -Math.trunc((8 - (tm.tm_year - 1)) / 10) * 10;
          }
        }
      case DTK_YEAR:
        tm.tm_mon = 1;
      case DTK_QUARTER:
        tm.tm_mon = 3 * Math.trunc((tm.tm_mon - 1) / 3) + 1;
      case DTK_MONTH:
        tm.tm_mday = 1;
      case DTK_DAY:
        tm.tm_hour = 0;
        redotz = true; // for all cases >= DAY
      case DTK_HOUR:
        tm.tm_min = 0;
      case DTK_MINUTE:
        tm.tm_sec = 0;
      case DTK_SECOND:
        fsec[0] = 0;
        break;
      case DTK_MILLISEC:
        fsec[0] = Math.trunc(fsec[0] / 1000) * 1000;
        break;
      case DTK_MICROSEC:
        break;
      default:
        throw ereport(21, $c, 5076, 'timestamptz_trunc_internal')(errcode(1088), errmsg("unit \"%s\" not supported for type %s", lowunits, format_type_be(1184)));
        result[0] = 0n;
    }
    if (redotz) {
      tz[0] = DetermineTimeZoneOffset(tm, tzp);
    }
    if (tm2timestamp(tm, fsec[0], tz, result) !== 0) {
      throw ereport(21, $c, 5087, 'timestamptz_trunc_internal')(errcode(134217858), errmsg("timestamp out of range"));
    }
  } else {
    throw ereport(21, $c, 5093, 'timestamptz_trunc_internal')(errcode(50856066), errmsg("unit \"%s\" not recognized for type %s", lowunits, format_type_be(1184)));
    result[0] = 0n;
  }
  return result[0];
}

/**
 * timestamptz_trunc()
 * Truncate timestamptz to specified units in session timezone.
 */
export function timestamptz_trunc(fcinfo: FunctionCallInfoBaseData): Datum {
  const units: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const timestamp: TimestampTz = DatumGetTimestampTz(fcinfo.args[1].value);
  let result: TimestampTz = 0n;
  result = timestamptz_trunc_internal(units, timestamp, session_timezone);
  return TimestampTzGetDatum(result);
}

/**
 * timestamptz_trunc_zone()
 * Truncate timestamptz to specified units in specified timezone.
 */
export function timestamptz_trunc_zone(fcinfo: FunctionCallInfoBaseData): Datum {
  const units: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const timestamp: TimestampTz = DatumGetTimestampTz(fcinfo.args[1].value);
  const zone: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let result: TimestampTz = 0n;
  let tzp: pg_tz = null;
  // Look up the requested timezone.
  tzp = lookup_timezone(zone);
  result = timestamptz_trunc_internal(units, timestamp, tzp);
  return TimestampTzGetDatum(result);
}

/**
 * interval_trunc()
 * Extract specified field from interval.
 */
export function interval_trunc(fcinfo: FunctionCallInfoBaseData): Datum {
  const units: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const interval: Interval = DatumGetIntervalP(fcinfo.args[1].value);
  let result: Interval = null;
  let type: number = 0;
  const val = [0];
  let lowunits: Ptr = null;
  const tt = new pg_itm();
  const tm: pg_itm = tt;
  result = Interval.palloc();
  lowunits = downcase_truncate_identifier(VARDATA_ANY(units), VARSIZE_ANY_EXHDR(units) | 0, false);
  type = DecodeUnits(0, lowunits, val);
  if (type === UNITS) {
    if (interval.month === -2147483648 && interval.day === -2147483648 && interval.time === -9223372036854775808n || interval.month === 2147483647 && interval.day === 2147483647 && interval.time === 9223372036854775807n) {
      // Errors thrown here for invalid units should exactly match those
      // below, else there will be unexpected discrepancies between
      // finite- and infinite-input cases.
      switch (val[0]) {
        case DTK_MILLENNIUM:
        case DTK_CENTURY:
        case DTK_DECADE:
        case DTK_YEAR:
        case DTK_QUARTER:
        case DTK_MONTH:
        case DTK_DAY:
        case DTK_HOUR:
        case DTK_MINUTE:
        case DTK_SECOND:
        case DTK_MILLISEC:
        case DTK_MICROSEC:
          memcpy(result, interval, Interval.$size);
          return IntervalPGetDatum(result);
          break;
        default:
          throw ereport(21, $c, 5194, 'interval_trunc')(errcode(1088), errmsg("unit \"%s\" not supported for type %s", lowunits, format_type_be(1186)), val[0] === 22 ? errdetail("Months usually have fractional weeks.") : 0);
          result = null;
      }
    }
    interval2itm(setPlain(Interval.alloc(), interval, 16), tm);
    switch (val[0]) {
      case DTK_MILLENNIUM:
        // caution: C division may have negative remainder
        tm.tm_year = Math.trunc(tm.tm_year / 1000) * 1000;
      case DTK_CENTURY:
        // caution: C division may have negative remainder
        tm.tm_year = Math.trunc(tm.tm_year / 100) * 100;
      case DTK_DECADE:
        // caution: C division may have negative remainder
        tm.tm_year = Math.trunc(tm.tm_year / 10) * 10;
      case DTK_YEAR:
        tm.tm_mon = 0;
      case DTK_QUARTER:
        tm.tm_mon = 3 * Math.trunc(tm.tm_mon / 3);
      case DTK_MONTH:
        tm.tm_mday = 0;
      case DTK_DAY:
        tm.tm_hour = 0n;
      case DTK_HOUR:
        tm.tm_min = 0;
      case DTK_MINUTE:
        tm.tm_sec = 0;
      case DTK_SECOND:
        tm.tm_usec = 0;
        break;
      case DTK_MILLISEC:
        tm.tm_usec = Math.trunc(tm.tm_usec / 1000) * 1000;
        break;
      case DTK_MICROSEC:
        break;
      default:
        throw ereport(21, $c, 5246, 'interval_trunc')(errcode(1088), errmsg("unit \"%s\" not supported for type %s", lowunits, format_type_be(1186)), val[0] === 22 ? errdetail("Months usually have fractional weeks.") : 0);
    }
    if (itm2interval(tm, result) !== 0) {
      throw ereport(21, $c, 5254, 'interval_trunc')(errcode(134217858), errmsg("interval out of range"));
    }
  } else {
    throw ereport(21, $c, 5260, 'interval_trunc')(errcode(50856066), errmsg("unit \"%s\" not recognized for type %s", lowunits, format_type_be(1186)));
  }
  return IntervalPGetDatum(result);
}

/**
 * isoweek2j()
 *
 * Return the Julian day which corresponds to the first day (Monday) of the given ISO 8601 year and week.
 * Julian days are used to convert between ISO week dates and Gregorian dates.
 *
 * XXX: This function has integer overflow hazards, but restructuring it to
 * work with the soft-error handling that its callers do is likely more
 * trouble than it's worth.
 */
export function isoweek2j(year: number, week: number): number {
  let day0: number = 0;
  let day4: number = 0;
  // fourth day of current year
  day4 = date2j(year, 1, 4);
  // day0 == offset to first day of week (Monday)
  day0 = j2day(day4 - 1);
  return (week - 1) * 7 + (day4 - day0);
}

/**
 * isoweek2date()
 * Convert ISO week of year number to date.
 * The year field must be specified with the ISO year!
 * karel 2000/08/07
 */
export function isoweek2date(woy: number, year: Arr<number>, mon: Arr<number>, mday: Arr<number>): void {
  j2date(isoweek2j(year[0], woy), year, mon, mday);
}

/**
 * isoweekdate2date()
 *
 * Convert an ISO 8601 week date (ISO year, ISO week) into a Gregorian date.
 * Gregorian day of week sent so weekday strings can be supplied.
 * Populates year, mon, and mday with the correct Gregorian values.
 * year must be passed in as the ISO year.
 */
export function isoweekdate2date(isoweek: number, wday: number, year: Arr<number>, mon: Arr<number>, mday: Arr<number>): void {
  let jday: number = 0;
  jday = isoweek2j(year[0], isoweek);
  // convert Gregorian week start (Sunday=1) to ISO week start (Monday=1)
  if (wday > 1) {
    jday += wday - 2;
  } else {
    jday += 6;
  }
  j2date(jday, year, mon, mday);
}

/**
 * date2isoweek()
 *
 * Returns ISO week number of year.
 */
export function date2isoweek(year: number, mon: number, mday: number): number {
  let day0: number = 0;
  let day4: number = 0;
  let dayn: number = 0;
  let week: number = 0;
  // current day
  dayn = date2j(year, mon, mday);
  // fourth day of current year
  day4 = date2j(year, 1, 4);
  // day0 == offset to first day of week (Monday)
  day0 = j2day(day4 - 1);
  // We need the first week containing a Thursday, otherwise this day falls
  // into the previous year for purposes of counting weeks
  if (dayn < day4 - day0) {
    day4 = date2j(year - 1, 1, 4);
    // day0 == offset to first day of week (Monday)
    day0 = j2day(day4 - 1);
  }
  week = Math.trunc((dayn - (day4 - day0)) / 7) + 1;
  // Sometimes the last few days in a year will fall into the first week of
  // the next year, so check for this.
  if (week >= 52) {
    day4 = date2j(year + 1, 1, 4);
    // day0 == offset to first day of week (Monday)
    day0 = j2day(day4 - 1);
    if (dayn >= day4 - day0) {
      week = Math.trunc((dayn - (day4 - day0)) / 7) + 1;
    }
  }
  return week;
}

/**
 * date2isoyear()
 *
 * Returns ISO 8601 year number.
 * Note: zero or negative results follow the year-zero-exists convention.
 */
export function date2isoyear(year: number, mon: number, mday: number): number {
  let day0: number = 0;
  let day4: number = 0;
  let dayn: number = 0;
  let week: number = 0;
  // current day
  dayn = date2j(year, mon, mday);
  // fourth day of current year
  day4 = date2j(year, 1, 4);
  // day0 == offset to first day of week (Monday)
  day0 = j2day(day4 - 1);
  // We need the first week containing a Thursday, otherwise this day falls
  // into the previous year for purposes of counting weeks
  if (dayn < day4 - day0) {
    day4 = date2j(year - 1, 1, 4);
    // day0 == offset to first day of week (Monday)
    day0 = j2day(day4 - 1);
    year--;
  }
  week = Math.trunc((dayn - (day4 - day0)) / 7) + 1;
  // Sometimes the last few days in a year will fall into the first week of
  // the next year, so check for this.
  if (week >= 52) {
    day4 = date2j(year + 1, 1, 4);
    // day0 == offset to first day of week (Monday)
    day0 = j2day(day4 - 1);
    if (dayn >= day4 - day0) {
      year++;
    }
  }
  return year;
}

/**
 * date2isoyearday()
 *
 * Returns the ISO 8601 day-of-year, given a Gregorian year, month and day.
 * Possible return values are 1 through 371 (364 in non-leap years).
 */
export function date2isoyearday(year: number, mon: number, mday: number): number {
  return date2j(year, mon, mday) - isoweek2j(date2isoyear(year, mon, mday), 1) + 1;
}

/**
 * NonFiniteTimestampTzPart
 *
 * Used by timestamp_part and timestamptz_part when extracting from infinite
 * timestamp[tz].  Returns +/-Infinity if that is the appropriate result,
 * otherwise returns zero (which should be taken as meaning to return NULL).
 *
 * Errors thrown here for invalid units should exactly match those that
 * would be thrown in the calling functions, else there will be unexpected
 * discrepancies between finite- and infinite-input cases.
 */
export function NonFiniteTimestampTzPart(type: number, unit: number, lowunits: Ptr, isNegative: boolean, isTz: boolean): number {
  if (type !== UNITS && type !== RESERV) {
    throw ereport(21, $c, 5469, 'NonFiniteTimestampTzPart')(errcode(50856066), errmsg("unit \"%s\" not recognized for type %s", lowunits, format_type_be((isTz ? 1184 : 1114) >>> 0)));
  }
  switch (unit) {
    // Oscillating units
    case DTK_MICROSEC:
    case DTK_MILLISEC:
    case DTK_SECOND:
    case DTK_MINUTE:
    case DTK_HOUR:
    case DTK_DAY:
    case DTK_MONTH:
    case DTK_QUARTER:
    case DTK_WEEK:
    case DTK_DOW:
    case DTK_ISODOW:
    case DTK_DOY:
    case DTK_TZ:
    case DTK_TZ_MINUTE:
    case DTK_TZ_HOUR:
      return 0;
    // Monotonically-increasing units
    case DTK_YEAR:
    case DTK_DECADE:
    case DTK_CENTURY:
    case DTK_MILLENNIUM:
    case DTK_JULIAN:
    case DTK_ISOYEAR:
    case DTK_EPOCH:
      if (isNegative) {
        return -get_float8_infinity();
      } else {
        return get_float8_infinity();
      }
    default:
      throw ereport(21, $c, 5509, 'NonFiniteTimestampTzPart')(errcode(1088), errmsg("unit \"%s\" not supported for type %s", lowunits, format_type_be((isTz ? 1184 : 1114) >>> 0)));
      return 0; // keep compiler quiet
  }
}

/**
 * timestamp_part() and extract_timestamp()
 * Extract specified field from timestamp.
 */
export function timestamp_part_common(fcinfo: FunctionCallInfoBaseData, retnumeric: boolean): Datum {
  const units: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const timestamp: Timestamp = DatumGetTimestamp(fcinfo.args[1].value);
  let intresult: bigint = 0n;
  let epoch: Timestamp = 0n;
  let type: number = 0;
  const val = [0];
  let lowunits: Ptr = null;
  const fsec = [0];
  const tt = new pg_tm();
  const tm: pg_tm = tt;
  lowunits = downcase_truncate_identifier(VARDATA_ANY(units), VARSIZE_ANY_EXHDR(units) | 0, false);
  type = DecodeUnits(0, lowunits, val);
  if (type === UNKNOWN_FIELD) {
    type = DecodeSpecial(0, lowunits, val);
  }
  if (timestamp === -9223372036854775808n || timestamp === 9223372036854775807n) {
    const r: number = NonFiniteTimestampTzPart(type, val[0], lowunits, timestamp === -9223372036854775808n, false);
    if (r !== 0) {
      if (retnumeric) {
        if (r < 0) {
          return DirectFunctionCall3Coll(numeric_in, 0, CStringGetDatum($("-Infinity")), ObjectIdGetDatum(0), Int32GetDatum(-1));
        } else if (r > 0) {
          return DirectFunctionCall3Coll(numeric_in, 0, CStringGetDatum($("Infinity")), ObjectIdGetDatum(0), Int32GetDatum(-1));
        }
      } else {
        return Float8GetDatum(r);
      }
    } else {
      fcinfo.isnull = true;
      return 0;
    }
  }
  if (type === UNITS) {
    if (timestamp2tm(timestamp, null, tm, fsec, null, null) !== 0) {
      throw ereport(21, $c, 5575, 'timestamp_part_common')(errcode(134217858), errmsg("timestamp out of range"));
    }
    switch (val[0]) {
      case DTK_MICROSEC:
        intresult = BigInt(tm.tm_sec * 1000000 + fsec[0]);
        break;
      case DTK_MILLISEC:
        if (retnumeric) {
          // ---
          // tm->tm_sec * 1000 + fsec / 1000
          // = (tm->tm_sec * 1'000'000 + fsec) / 1000
          return NumericGetDatum(int64_div_fast_to_numeric(BigInt(tm.tm_sec * 1000000 + fsec[0]), 3));
        } else {
          return Float8GetDatum(tm.tm_sec * 1000 + fsec[0] / 1000);
        }
        break;
      case DTK_SECOND:
        if (retnumeric) {
          // ---
          // tm->tm_sec + fsec / 1'000'000
          // = (tm->tm_sec * 1'000'000 + fsec) / 1'000'000
          return NumericGetDatum(int64_div_fast_to_numeric(BigInt(tm.tm_sec * 1000000 + fsec[0]), 6));
        } else {
          return Float8GetDatum(tm.tm_sec + fsec[0] / 1000000);
        }
        break;
      case DTK_MINUTE:
        intresult = BigInt(tm.tm_min);
        break;
      case DTK_HOUR:
        intresult = BigInt(tm.tm_hour);
        break;
      case DTK_DAY:
        intresult = BigInt(tm.tm_mday);
        break;
      case DTK_MONTH:
        intresult = BigInt(tm.tm_mon);
        break;
      case DTK_QUARTER:
        intresult = BigInt(Math.trunc((tm.tm_mon - 1) / 3) + 1);
        break;
      case DTK_WEEK:
        intresult = BigInt(date2isoweek(tm.tm_year, tm.tm_mon, tm.tm_mday));
        break;
      case DTK_YEAR:
        if (tm.tm_year > 0) {
          intresult = BigInt(tm.tm_year);
        } else {
          // there is no year 0, just 1 BC and 1 AD
          intresult = BigInt(tm.tm_year - 1);
        }
        break;
      case DTK_DECADE:
        // what is a decade wrt dates? let us assume that decade 199
        // is 1990 thru 1999... decade 0 starts on year 1 BC, and -1
        // is 11 BC thru 2 BC...
        if (tm.tm_year >= 0) {
          intresult = BigInt(Math.trunc(tm.tm_year / 10));
        } else {
          intresult = BigInt(-Math.trunc((8 - (tm.tm_year - 1)) / 10));
        }
        break;
      case DTK_CENTURY:
        // centuries AD, c>0: year in [ (c-1)* 100 + 1 : c*100 ]
        // centuries BC, c<0: year in [ c*100 : (c+1) * 100 - 1]
        // there is no number 0 century.
        if (tm.tm_year > 0) {
          intresult = BigInt(Math.trunc((tm.tm_year + 99) / 100));
        } else {
          // caution: C division may have negative remainder
          intresult = BigInt(-Math.trunc((99 - (tm.tm_year - 1)) / 100));
        }
        break;
      case DTK_MILLENNIUM:
        // see comments above.
        if (tm.tm_year > 0) {
          intresult = BigInt(Math.trunc((tm.tm_year + 999) / 1000));
        } else {
          intresult = BigInt(-Math.trunc((999 - (tm.tm_year - 1)) / 1000));
        }
        break;
      case DTK_JULIAN:
        if (retnumeric) {
          return NumericGetDatum(numeric_add_safe(int64_to_numeric(BigInt(date2j(tm.tm_year, tm.tm_mon, tm.tm_mday))), numeric_div_safe(int64_to_numeric(BigInt(((tm.tm_hour * 60 + tm.tm_min) * 60 + tm.tm_sec) * 1000000 + fsec[0])), int64_to_numeric(86400000000n), null), null));
        } else {
          return Float8GetDatum(date2j(tm.tm_year, tm.tm_mon, tm.tm_mday) + ((tm.tm_hour * 60 + tm.tm_min) * 60 + tm.tm_sec + fsec[0] / 1000000) / 86400);
        }
        break;
      case DTK_ISOYEAR:
        intresult = BigInt(date2isoyear(tm.tm_year, tm.tm_mon, tm.tm_mday));
        // Adjust BC years
        if (intresult <= 0n) {
          intresult = BigInt.asIntN(64, intresult - 1n);
        }
        break;
      case DTK_DOW:
      case DTK_ISODOW:
        intresult = BigInt(j2day(date2j(tm.tm_year, tm.tm_mon, tm.tm_mday)));
        if (val[0] === DTK_ISODOW && intresult === 0n) {
          intresult = 7n;
        }
        break;
      case DTK_DOY:
        intresult = BigInt(date2j(tm.tm_year, tm.tm_mon, tm.tm_mday) - date2j(tm.tm_year, 1, 1) + 1);
        break;
      case DTK_TZ:
      case DTK_TZ_MINUTE:
      case DTK_TZ_HOUR:
      default:
        throw ereport(21, $c, 5711, 'timestamp_part_common')(errcode(1088), errmsg("unit \"%s\" not supported for type %s", lowunits, format_type_be(1114)));
        intresult = 0n;
    }
  } else if (type === RESERV) {
    switch (val[0]) {
      case DTK_EPOCH:
        epoch = SetEpochTimestamp();
        // (timestamp - epoch) / 1000000
        if (retnumeric) {
          let result: NumericData = null;
          if (timestamp < BigInt.asIntN(64, PG_INT64_MAX + epoch)) {
            result = int64_div_fast_to_numeric(BigInt.asIntN(64, timestamp - epoch), 6);
          } else {
            result = numeric_div_safe(numeric_sub_safe(int64_to_numeric(timestamp), int64_to_numeric(epoch), null), int64_to_numeric(1000000n), null);
            result = DatumGetNumeric(DirectFunctionCall2Coll(numeric_round, 0, NumericGetDatum(result), Int32GetDatum(6)));
          }
          return NumericGetDatum(result);
        } else {
          let result: number = 0;
          // try to avoid precision loss in subtraction
          if (timestamp < BigInt.asIntN(64, PG_INT64_MAX + epoch)) {
            result = Number(BigInt.asIntN(64, timestamp - epoch)) / 1000000;
          } else {
            result = (Number(timestamp) - Number(epoch)) / 1000000;
          }
          return Float8GetDatum(result);
        }
        break;
      default:
        throw ereport(21, $c, 5758, 'timestamp_part_common')(errcode(1088), errmsg("unit \"%s\" not supported for type %s", lowunits, format_type_be(1114)));
        intresult = 0n;
    }
  } else {
    throw ereport(21, $c, 5767, 'timestamp_part_common')(errcode(50856066), errmsg("unit \"%s\" not recognized for type %s", lowunits, format_type_be(1114)));
    intresult = 0n;
  }
  if (retnumeric) {
    return NumericGetDatum(int64_to_numeric(intresult));
  } else {
    return Float8GetDatum(Number(intresult));
  }
}

export function timestamp_part(fcinfo: FunctionCallInfoBaseData): Datum {
  return timestamp_part_common(fcinfo, false);
}

export function extract_timestamp(fcinfo: FunctionCallInfoBaseData): Datum {
  return timestamp_part_common(fcinfo, true);
}

/**
 * timestamptz_part() and extract_timestamptz()
 * Extract specified field from timestamp with time zone.
 */
export function timestamptz_part_common(fcinfo: FunctionCallInfoBaseData, retnumeric: boolean): Datum {
  const units: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const timestamp: TimestampTz = DatumGetTimestampTz(fcinfo.args[1].value);
  let intresult: bigint = 0n;
  let epoch: Timestamp = 0n;
  const tz = [0];
  let type: number = 0;
  const val = [0];
  let lowunits: Ptr = null;
  const fsec = [0];
  const tt = new pg_tm();
  const tm: pg_tm = tt;
  lowunits = downcase_truncate_identifier(VARDATA_ANY(units), VARSIZE_ANY_EXHDR(units) | 0, false);
  type = DecodeUnits(0, lowunits, val);
  if (type === UNKNOWN_FIELD) {
    type = DecodeSpecial(0, lowunits, val);
  }
  if (timestamp === -9223372036854775808n || timestamp === 9223372036854775807n) {
    const r: number = NonFiniteTimestampTzPart(type, val[0], lowunits, timestamp === -9223372036854775808n, true);
    if (r !== 0) {
      if (retnumeric) {
        if (r < 0) {
          return DirectFunctionCall3Coll(numeric_in, 0, CStringGetDatum($("-Infinity")), ObjectIdGetDatum(0), Int32GetDatum(-1));
        } else if (r > 0) {
          return DirectFunctionCall3Coll(numeric_in, 0, CStringGetDatum($("Infinity")), ObjectIdGetDatum(0), Int32GetDatum(-1));
        }
      } else {
        return Float8GetDatum(r);
      }
    } else {
      fcinfo.isnull = true;
      return 0;
    }
  }
  if (type === UNITS) {
    if (timestamp2tm(timestamp, tz, tm, fsec, null, null) !== 0) {
      throw ereport(21, $c, 5850, 'timestamptz_part_common')(errcode(134217858), errmsg("timestamp out of range"));
    }
    switch (val[0]) {
      case DTK_TZ:
        intresult = BigInt(-tz[0]);
        break;
      case DTK_TZ_MINUTE:
        intresult = BigInt(Math.trunc(-tz[0] / SECS_PER_MINUTE) % MINS_PER_HOUR);
        break;
      case DTK_TZ_HOUR:
        intresult = BigInt(Math.trunc(-tz[0] / SECS_PER_HOUR));
        break;
      case DTK_MICROSEC:
        intresult = BigInt(tm.tm_sec * 1000000 + fsec[0]);
        break;
      case DTK_MILLISEC:
        if (retnumeric) {
          // ---
          // tm->tm_sec * 1000 + fsec / 1000
          // = (tm->tm_sec * 1'000'000 + fsec) / 1000
          return NumericGetDatum(int64_div_fast_to_numeric(BigInt(tm.tm_sec * 1000000 + fsec[0]), 3));
        } else {
          return Float8GetDatum(tm.tm_sec * 1000 + fsec[0] / 1000);
        }
        break;
      case DTK_SECOND:
        if (retnumeric) {
          // ---
          // tm->tm_sec + fsec / 1'000'000
          // = (tm->tm_sec * 1'000'000 + fsec) / 1'000'000
          return NumericGetDatum(int64_div_fast_to_numeric(BigInt(tm.tm_sec * 1000000 + fsec[0]), 6));
        } else {
          return Float8GetDatum(tm.tm_sec + fsec[0] / 1000000);
        }
        break;
      case DTK_MINUTE:
        intresult = BigInt(tm.tm_min);
        break;
      case DTK_HOUR:
        intresult = BigInt(tm.tm_hour);
        break;
      case DTK_DAY:
        intresult = BigInt(tm.tm_mday);
        break;
      case DTK_MONTH:
        intresult = BigInt(tm.tm_mon);
        break;
      case DTK_QUARTER:
        intresult = BigInt(Math.trunc((tm.tm_mon - 1) / 3) + 1);
        break;
      case DTK_WEEK:
        intresult = BigInt(date2isoweek(tm.tm_year, tm.tm_mon, tm.tm_mday));
        break;
      case DTK_YEAR:
        if (tm.tm_year > 0) {
          intresult = BigInt(tm.tm_year);
        } else {
          // there is no year 0, just 1 BC and 1 AD
          intresult = BigInt(tm.tm_year - 1);
        }
        break;
      case DTK_DECADE:
        // see comments in timestamp_part
        if (tm.tm_year > 0) {
          intresult = BigInt(Math.trunc(tm.tm_year / 10));
        } else {
          intresult = BigInt(-Math.trunc((8 - (tm.tm_year - 1)) / 10));
        }
        break;
      case DTK_CENTURY:
        // see comments in timestamp_part
        if (tm.tm_year > 0) {
          intresult = BigInt(Math.trunc((tm.tm_year + 99) / 100));
        } else {
          intresult = BigInt(-Math.trunc((99 - (tm.tm_year - 1)) / 100));
        }
        break;
      case DTK_MILLENNIUM:
        // see comments in timestamp_part
        if (tm.tm_year > 0) {
          intresult = BigInt(Math.trunc((tm.tm_year + 999) / 1000));
        } else {
          intresult = BigInt(-Math.trunc((999 - (tm.tm_year - 1)) / 1000));
        }
        break;
      case DTK_JULIAN:
        if (retnumeric) {
          return NumericGetDatum(numeric_add_safe(int64_to_numeric(BigInt(date2j(tm.tm_year, tm.tm_mon, tm.tm_mday))), numeric_div_safe(int64_to_numeric(BigInt(((tm.tm_hour * 60 + tm.tm_min) * 60 + tm.tm_sec) * 1000000 + fsec[0])), int64_to_numeric(86400000000n), null), null));
        } else {
          return Float8GetDatum(date2j(tm.tm_year, tm.tm_mon, tm.tm_mday) + ((tm.tm_hour * 60 + tm.tm_min) * 60 + tm.tm_sec + fsec[0] / 1000000) / 86400);
        }
        break;
      case DTK_ISOYEAR:
        intresult = BigInt(date2isoyear(tm.tm_year, tm.tm_mon, tm.tm_mday));
        // Adjust BC years
        if (intresult <= 0n) {
          intresult = BigInt.asIntN(64, intresult - 1n);
        }
        break;
      case DTK_DOW:
      case DTK_ISODOW:
        intresult = BigInt(j2day(date2j(tm.tm_year, tm.tm_mon, tm.tm_mday)));
        if (val[0] === DTK_ISODOW && intresult === 0n) {
          intresult = 7n;
        }
        break;
      case DTK_DOY:
        intresult = BigInt(date2j(tm.tm_year, tm.tm_mon, tm.tm_mday) - date2j(tm.tm_year, 1, 1) + 1);
        break;
      default:
        throw ereport(21, $c, 5983, 'timestamptz_part_common')(errcode(1088), errmsg("unit \"%s\" not supported for type %s", lowunits, format_type_be(1184)));
        intresult = 0n;
    }
  } else if (type === RESERV) {
    switch (val[0]) {
      case DTK_EPOCH:
        epoch = SetEpochTimestamp();
        // (timestamp - epoch) / 1000000
        if (retnumeric) {
          let result: NumericData = null;
          if (timestamp < BigInt.asIntN(64, PG_INT64_MAX + epoch)) {
            result = int64_div_fast_to_numeric(BigInt.asIntN(64, timestamp - epoch), 6);
          } else {
            result = numeric_div_safe(numeric_sub_safe(int64_to_numeric(timestamp), int64_to_numeric(epoch), null), int64_to_numeric(1000000n), null);
            result = DatumGetNumeric(DirectFunctionCall2Coll(numeric_round, 0, NumericGetDatum(result), Int32GetDatum(6)));
          }
          return NumericGetDatum(result);
        } else {
          let result: number = 0;
          // try to avoid precision loss in subtraction
          if (timestamp < BigInt.asIntN(64, PG_INT64_MAX + epoch)) {
            result = Number(BigInt.asIntN(64, timestamp - epoch)) / 1000000;
          } else {
            result = (Number(timestamp) - Number(epoch)) / 1000000;
          }
          return Float8GetDatum(result);
        }
        break;
      default:
        throw ereport(21, $c, 6030, 'timestamptz_part_common')(errcode(1088), errmsg("unit \"%s\" not supported for type %s", lowunits, format_type_be(1184)));
        intresult = 0n;
    }
  } else {
    throw ereport(21, $c, 6039, 'timestamptz_part_common')(errcode(50856066), errmsg("unit \"%s\" not recognized for type %s", lowunits, format_type_be(1184)));
    intresult = 0n;
  }
  if (retnumeric) {
    return NumericGetDatum(int64_to_numeric(intresult));
  } else {
    return Float8GetDatum(Number(intresult));
  }
}

export function timestamptz_part(fcinfo: FunctionCallInfoBaseData): Datum {
  return timestamptz_part_common(fcinfo, false);
}

export function extract_timestamptz(fcinfo: FunctionCallInfoBaseData): Datum {
  return timestamptz_part_common(fcinfo, true);
}

/**
 * NonFiniteIntervalPart
 *
 * Used by interval_part when extracting from infinite interval.  Returns
 * +/-Infinity if that is the appropriate result, otherwise returns zero
 * (which should be taken as meaning to return NULL).
 *
 * Errors thrown here for invalid units should exactly match those that
 * would be thrown in the calling functions, else there will be unexpected
 * discrepancies between finite- and infinite-input cases.
 */
export function NonFiniteIntervalPart(type: number, unit: number, lowunits: Ptr, isNegative: boolean): number {
  if (type !== UNITS && type !== RESERV) {
    throw ereport(21, $c, 6080, 'NonFiniteIntervalPart')(errcode(50856066), errmsg("unit \"%s\" not recognized for type %s", lowunits, format_type_be(1186)));
  }
  switch (unit) {
    // Oscillating units
    case DTK_MICROSEC:
    case DTK_MILLISEC:
    case DTK_SECOND:
    case DTK_MINUTE:
    case DTK_WEEK:
    case DTK_MONTH:
    case DTK_QUARTER:
      return 0;
    // Monotonically-increasing units
    case DTK_HOUR:
    case DTK_DAY:
    case DTK_YEAR:
    case DTK_DECADE:
    case DTK_CENTURY:
    case DTK_MILLENNIUM:
    case DTK_EPOCH:
      if (isNegative) {
        return -get_float8_infinity();
      } else {
        return get_float8_infinity();
      }
    default:
      throw ereport(21, $c, 6111, 'NonFiniteIntervalPart')(errcode(1088), errmsg("unit \"%s\" not supported for type %s", lowunits, format_type_be(1186)));
      return 0; // keep compiler quiet
  }
}

/**
 * interval_part() and extract_interval()
 * Extract specified field from interval.
 */
export function interval_part_common(fcinfo: FunctionCallInfoBaseData, retnumeric: boolean): Datum {
  let $b: bigint;
  const units: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const interval: Interval = DatumGetIntervalP(fcinfo.args[1].value);
  let intresult: bigint = 0n;
  let type: number = 0;
  const val = [0];
  let lowunits: Ptr = null;
  const tt = new pg_itm();
  const tm: pg_itm = tt;
  lowunits = downcase_truncate_identifier(VARDATA_ANY(units), VARSIZE_ANY_EXHDR(units) | 0, false);
  type = DecodeUnits(0, lowunits, val);
  if (type === UNKNOWN_FIELD) {
    type = DecodeSpecial(0, lowunits, val);
  }
  if (interval.month === -2147483648 && interval.day === -2147483648 && interval.time === -9223372036854775808n || interval.month === 2147483647 && interval.day === 2147483647 && interval.time === 9223372036854775807n) {
    const r: number = NonFiniteIntervalPart(type, val[0], lowunits, interval.month === -2147483648 && interval.day === -2147483648 && interval.time === -9223372036854775808n);
    if (r !== 0) {
      if (retnumeric) {
        if (r < 0) {
          return DirectFunctionCall3Coll(numeric_in, 0, CStringGetDatum($("-Infinity")), ObjectIdGetDatum(0), Int32GetDatum(-1));
        } else if (r > 0) {
          return DirectFunctionCall3Coll(numeric_in, 0, CStringGetDatum($("Infinity")), ObjectIdGetDatum(0), Int32GetDatum(-1));
        }
      } else {
        return Float8GetDatum(r);
      }
    } else {
      fcinfo.isnull = true;
      return 0;
    }
  }
  if (type === UNITS) {
    interval2itm(setPlain(Interval.alloc(), interval, 16), tm);
    switch (val[0]) {
      case DTK_MICROSEC:
        intresult = BigInt(tm.tm_sec * 1000000 + tm.tm_usec);
        break;
      case DTK_MILLISEC:
        if (retnumeric) {
          // ---
          // tm->tm_sec * 1000 + fsec / 1000
          // = (tm->tm_sec * 1'000'000 + fsec) / 1000
          return NumericGetDatum(int64_div_fast_to_numeric(BigInt(tm.tm_sec * 1000000 + tm.tm_usec), 3));
        } else {
          return Float8GetDatum(tm.tm_sec * 1000 + tm.tm_usec / 1000);
        }
        break;
      case DTK_SECOND:
        if (retnumeric) {
          // ---
          // tm->tm_sec + fsec / 1'000'000
          // = (tm->tm_sec * 1'000'000 + fsec) / 1'000'000
          return NumericGetDatum(int64_div_fast_to_numeric(BigInt(tm.tm_sec * 1000000 + tm.tm_usec), 6));
        } else {
          return Float8GetDatum(tm.tm_sec + tm.tm_usec / 1000000);
        }
        break;
      case DTK_MINUTE:
        intresult = BigInt(tm.tm_min);
        break;
      case DTK_HOUR:
        intresult = tm.tm_hour;
        break;
      case DTK_DAY:
        intresult = BigInt(tm.tm_mday);
        break;
      case DTK_WEEK:
        intresult = BigInt(Math.trunc(tm.tm_mday / 7));
        break;
      case DTK_MONTH:
        intresult = BigInt(tm.tm_mon);
        break;
      case DTK_QUARTER:
        // We want to maintain the rule that a field extracted from a
        // negative interval is the negative of the field's value for
        // the sign-reversed interval.  The broken-down tm_year and
        // tm_mon aren't very helpful for that, so work from
        // interval->month.
        if (interval.month >= 0) {
          intresult = BigInt(Math.trunc(tm.tm_mon / 3) + 1);
        } else {
          intresult = BigInt(-(Math.trunc(-interval.month % MONTHS_PER_YEAR / 3) + 1));
        }
        break;
      case DTK_YEAR:
        intresult = BigInt(tm.tm_year);
        break;
      case DTK_DECADE:
        // caution: C division may have negative remainder
        intresult = BigInt(Math.trunc(tm.tm_year / 10));
        break;
      case DTK_CENTURY:
        // caution: C division may have negative remainder
        intresult = BigInt(Math.trunc(tm.tm_year / 100));
        break;
      case DTK_MILLENNIUM:
        // caution: C division may have negative remainder
        intresult = BigInt(Math.trunc(tm.tm_year / 1000));
        break;
      default:
        throw ereport(21, $c, 6256, 'interval_part_common')(errcode(1088), errmsg("unit \"%s\" not supported for type %s", lowunits, format_type_be(1186)));
        intresult = 0n;
    }
  } else if (type === RESERV && val[0] === DTK_EPOCH) {
    if (retnumeric) {
      let result: NumericData = null;
      let secs_from_day_month: bigint = 0n;
      let val: bigint = 0n;
      // To do this calculation in integer arithmetic even though
      // DAYS_PER_YEAR is fractional, multiply everything by 4 and then
      // divide by 4 again at the end.  This relies on DAYS_PER_YEAR
      // being a multiple of 0.25 and on SECS_PER_DAY being a multiple
      // of 4.
      secs_from_day_month = BigInt.asIntN(64, BigInt.asIntN(64, BigInt.asIntN(64, BigInt.asIntN(64, BigInt(Math.trunc(4 * DAYS_PER_YEAR)) * BigInt(Math.trunc(interval.month / MONTHS_PER_YEAR))) + BigInt.asIntN(64, 120n * BigInt(interval.month % MONTHS_PER_YEAR))) + BigInt.asIntN(64, 4n * BigInt(interval.day))) * 21600n);
      // ---
      // result = secs_from_day_month + interval->time / 1'000'000
      // = (secs_from_day_month * 1'000'000 + interval->time) / 1'000'000
      // Try the computation inside int64; if it overflows, do it in
      // numeric (slower).  This overflow happens around 10^9 days, so
      // not common in practice.
      if (!(($b = secs_from_day_month * 1000000n) !== (val = BigInt.asIntN(64, $b))) && !(($b = val + interval.time) !== (val = BigInt.asIntN(64, $b)))) {
        result = int64_div_fast_to_numeric(val, 6);
      } else {
        result = numeric_add_safe(int64_div_fast_to_numeric(interval.time, 6), int64_to_numeric(secs_from_day_month), null);
      }
      return NumericGetDatum(result);
    } else {
      let result: number = 0;
      result = Number(interval.time) / 1000000;
      result += DAYS_PER_YEAR * SECS_PER_DAY * Math.trunc(interval.month / MONTHS_PER_YEAR);
      result += DAYS_PER_MONTH * SECS_PER_DAY * (interval.month % MONTHS_PER_YEAR);
      result += SECS_PER_DAY * interval.day;
      return Float8GetDatum(result);
    }
  } else {
    throw ereport(21, $c, 6317, 'interval_part_common')(errcode(50856066), errmsg("unit \"%s\" not recognized for type %s", lowunits, format_type_be(1186)));
    intresult = 0n;
  }
  if (retnumeric) {
    return NumericGetDatum(int64_to_numeric(intresult));
  } else {
    return Float8GetDatum(Number(intresult));
  }
}

export function interval_part(fcinfo: FunctionCallInfoBaseData): Datum {
  return interval_part_common(fcinfo, false);
}

export function extract_interval(fcinfo: FunctionCallInfoBaseData): Datum {
  return interval_part_common(fcinfo, true);
}

/**
 * timestamp_zone()
 * Encode timestamp type with specified time zone.
 * This function is just timestamp2timestamptz() except instead of
 * shifting to the global timezone, we shift to the specified timezone.
 * This is different from the other AT TIME ZONE cases because instead
 * of shifting _to_ a new time zone, it sets the time to _be_ the
 * specified timezone.
 */
export function timestamp_zone(fcinfo: FunctionCallInfoBaseData): Datum {
  const zone: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const timestamp: Timestamp = DatumGetTimestamp(fcinfo.args[1].value);
  const result = [0n];
  const tz = [0];
  let type: number = 0;
  const val = [0];
  const tzp = [null] as Arr<pg_tz>;
  const fsec = [0];
  if (timestamp === -9223372036854775808n || timestamp === 9223372036854775807n) {
    return TimestampTzGetDatum(timestamp);
  }
  const tzname = newBytes(256);
  // Look up the requested timezone.
  text_to_cstring_buffer(zone, tzname, 256);
  type = DecodeTimezoneName(tzname, val, tzp);
  if (type === TZNAME_FIXED_OFFSET) {
    // fixed-offset abbreviation
    tz[0] = val[0];
    result[0] = dt2local(timestamp, tz[0]);
  } else {
    const tm = new pg_tm();
    if (type === TZNAME_DYNTZ) {
      // dynamic-offset abbreviation, resolve using specified time
      if (timestamp2tm(timestamp, null, tm, fsec, null, tzp[0]) !== 0) {
        throw ereport(21, $c, 6386, 'timestamp_zone')(errcode(134217858), errmsg("timestamp out of range"));
      }
      tz[0] = -DetermineTimeZoneAbbrevOffset(tm, tzname, tzp[0]);
      result[0] = dt2local(timestamp, tz[0]);
    } else {
      // full zone name, rotate to that zone
      if (timestamp2tm(timestamp, null, tm, fsec, null, tzp[0]) !== 0) {
        throw ereport(21, $c, 6396, 'timestamp_zone')(errcode(134217858), errmsg("timestamp out of range"));
      }
      tz[0] = DetermineTimeZoneOffset(tm, tzp[0]);
      if (tm2timestamp(tm, fsec[0], tz, result) !== 0) {
        throw ereport(21, $c, 6401, 'timestamp_zone')(errcode(134217858), errmsg("timestamp out of range"));
      }
    }
  }
  if (!(-211813488000000000n <= result[0] && result[0] < 9223371331200000000n)) {
    throw ereport(21, $c, 6407, 'timestamp_zone')(errcode(134217858), errmsg("timestamp out of range"));
  }
  return TimestampTzGetDatum(result[0]);
}

/**
 * timestamp_izone()
 * Encode timestamp type with specified time interval as time zone.
 */
export function timestamp_izone(fcinfo: FunctionCallInfoBaseData): Datum {
  const zone: Interval = DatumGetIntervalP(fcinfo.args[0].value);
  const timestamp: Timestamp = DatumGetTimestamp(fcinfo.args[1].value);
  let result: TimestampTz = 0n;
  let tz: number = 0;
  if (timestamp === -9223372036854775808n || timestamp === 9223372036854775807n) {
    return TimestampTzGetDatum(timestamp);
  }
  if (zone.month === -2147483648 && zone.day === -2147483648 && zone.time === -9223372036854775808n || zone.month === 2147483647 && zone.day === 2147483647 && zone.time === 9223372036854775807n) {
    throw ereport(21, $c, 6430, 'timestamp_izone')(errcode(50856066), errmsg("interval time zone \"%s\" must be finite", DatumGetCString(DirectFunctionCall1Coll(interval_out, 0, zone ?? 0))));
  }
  if (zone.month !== 0 || zone.day !== 0) {
    throw ereport(21, $c, 6437, 'timestamp_izone')(errcode(50856066), errmsg("interval time zone \"%s\" must not include months or days", DatumGetCString(DirectFunctionCall1Coll(interval_out, 0, zone ?? 0))));
  }
  tz = Number(BigInt.asIntN(32, zone.time / 1000000n));
  result = dt2local(timestamp, tz);
  if (!(-211813488000000000n <= result && result < 9223371331200000000n)) {
    throw ereport(21, $c, 6448, 'timestamp_izone')(errcode(134217858), errmsg("timestamp out of range"));
  }
  return TimestampTzGetDatum(result);
}

/**
 * TimestampTimestampTzRequiresRewrite()
 *
 * Returns false if the TimeZone GUC setting causes timestamp_timestamptz and
 * timestamptz_timestamp to be no-ops, where the return value has the same
 * bits as the argument.  Since project convention is to assume a GUC changes
 * no more often than STABLE functions change, the answer is valid that long.
 */
export function TimestampTimestampTzRequiresRewrite(): boolean {
  const offset = [0];
  if (pg_get_timezone_offset(session_timezone, offset) && offset[0] === 0) {
    return false;
  }
  return true;
}

/**
 * timestamp_timestamptz()
 * Convert local timestamp to timestamp at GMT
 */
export function timestamp_timestamptz(fcinfo: FunctionCallInfoBaseData): Datum {
  const timestamp: Timestamp = DatumGetTimestamp(fcinfo.args[0].value);
  let result: TimestampTz = 0n;
  result = timestamp2timestamptz_safe(timestamp, fcinfo.context);
  if (fcinfo.context !== null && fcinfo.context.type === T_ErrorSaveContext && (fcinfo.context as any as ErrorSaveContext).error_occurred) {
    fcinfo.isnull = true;
    return 0;
  }
  return TimestampTzGetDatum(result);
}

/**
 * Convert timestamp to timestamp with time zone.
 *
 * If the timestamp is finite but out of the valid range for timestamptz,
 * error handling proceeds based on escontext.
 *
 * If escontext is NULL, we throw an out-of-range error (hard error).
 * If escontext is not NULL, we return NOBEGIN or NOEND for lower bound or
 * upper bound overflow, respectively, and record a soft error.
 */
export function timestamp2timestamptz_safe(timestamp: Timestamp, escontext: Node): TimestampTz {
  let result: TimestampTz = 0n;
  const tt = new pg_tm();
  const tm: pg_tm = tt;
  const fsec = [0];
  let tz: number = 0;
  if (timestamp === -9223372036854775808n || timestamp === 9223372036854775807n) {
    return timestamp;
  }
  // timestamp2tm should not fail on valid timestamps, but cope
  if (timestamp2tm(timestamp, null, tm, fsec, null, null) === 0) {
    tz = DetermineTimeZoneOffset(tm, session_timezone);
    result = dt2local(timestamp, -tz);
    if (-211813488000000000n <= result && result < 9223371331200000000n) {
      return result;
    }
  }
  if (timestamp < 0n) {
    result = -9223372036854775808n;
  } else {
    result = 9223372036854775807n;
  }
  errsave(escontext, $c, 6528, 'timestamp2timestamptz_safe')?.(errcode(134217858), errmsg("timestamp out of range"));
  return result;
}

/** Promote timestamp to timestamptz, throwing error for overflow. */
export function timestamp2timestamptz(timestamp: Timestamp): TimestampTz {
  return timestamp2timestamptz_safe(timestamp, null);
}

/**
 * timestamptz_timestamp()
 * Convert timestamp at GMT to local timestamp
 */
export function timestamptz_timestamp(fcinfo: FunctionCallInfoBaseData): Datum {
  const timestamp: TimestampTz = DatumGetTimestampTz(fcinfo.args[0].value);
  let result: Timestamp = 0n;
  result = timestamptz2timestamp_safe(timestamp, fcinfo.context);
  if (fcinfo.context !== null && fcinfo.context.type === T_ErrorSaveContext && (fcinfo.context as any as ErrorSaveContext).error_occurred) {
    fcinfo.isnull = true;
    return 0;
  }
  return TimestampGetDatum(result);
}

/** Convert timestamptz to timestamp, throwing error for overflow. */
export function timestamptz2timestamp(timestamp: TimestampTz): Timestamp {
  return timestamptz2timestamp_safe(timestamp, null);
}

/**
 * Convert timestamp with time zone to timestamp.
 *
 * If the timestamptz is finite but out of the valid range for timestamp,
 * error handling proceeds based on escontext.
 *
 * If escontext is NULL, we throw an out-of-range error (hard error).
 * If escontext is not NULL, we return NOBEGIN or NOEND for lower bound or
 * upper bound overflow, respectively, and record a soft error.
 */
export function timestamptz2timestamp_safe(timestamp: TimestampTz, escontext: Node): Timestamp {
  const result = [0n];
  const tt = new pg_tm();
  const tm: pg_tm = tt;
  const fsec = [0];
  const tz = [0];
  if (timestamp === -9223372036854775808n || timestamp === 9223372036854775807n) {
    result[0] = timestamp;
  } else {
    if (timestamp2tm(timestamp, tz, tm, fsec, null, null) !== 0) {
      if (timestamp < 0n) {
        result[0] = -9223372036854775808n;
      } else {
        result[0] = 9223372036854775807n;
      }
      errsave(escontext, $c, 6598, 'timestamptz2timestamp_safe')?.(errcode(134217858), errmsg("timestamp out of range"));
      return result[0];
    }
    if (tm2timestamp(tm, fsec[0], null, result) !== 0) {
      if (timestamp < 0n) {
        result[0] = -9223372036854775808n;
      } else {
        result[0] = 9223372036854775807n;
      }
      errsave(escontext, $c, 6609, 'timestamptz2timestamp_safe')?.(errcode(134217858), errmsg("timestamp out of range"));
      return result[0];
    }
  }
  return result[0];
}

/**
 * timestamptz_zone()
 * Evaluate timestamp with time zone type at the specified time zone.
 * Returns a timestamp without time zone.
 */
export function timestamptz_zone(fcinfo: FunctionCallInfoBaseData): Datum {
  const zone: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const timestamp: TimestampTz = DatumGetTimestampTz(fcinfo.args[1].value);
  const result = [0n];
  const tz = [0];
  let type: number = 0;
  const val = [0];
  const tzp = [null] as Arr<pg_tz>;
  if (timestamp === -9223372036854775808n || timestamp === 9223372036854775807n) {
    return TimestampGetDatum(timestamp);
  }
  const tzname = newBytes(256);
  // Look up the requested timezone.
  text_to_cstring_buffer(zone, tzname, 256);
  type = DecodeTimezoneName(tzname, val, tzp);
  if (type === TZNAME_FIXED_OFFSET) {
    // fixed-offset abbreviation
    tz[0] = -val[0];
    result[0] = dt2local(timestamp, tz[0]);
  } else if (type === TZNAME_DYNTZ) {
    // dynamic-offset abbreviation, resolve using specified time
    const isdst = [0];
    tz[0] = DetermineTimeZoneAbbrevOffsetTS(timestamp, tzname, tzp[0], isdst);
    result[0] = dt2local(timestamp, tz[0]);
  } else {
    // full zone name, rotate from that zone
    const fsec = [0];
    const tm = new pg_tm();
    if (timestamp2tm(timestamp, tz, tm, fsec, null, tzp[0]) !== 0) {
      throw ereport(21, $c, 6665, 'timestamptz_zone')(errcode(134217858), errmsg("timestamp out of range"));
    }
    if (tm2timestamp(tm, fsec[0], null, result) !== 0) {
      throw ereport(21, $c, 6669, 'timestamptz_zone')(errcode(134217858), errmsg("timestamp out of range"));
    }
  }
  if (!(-211813488000000000n <= result[0] && result[0] < 9223371331200000000n)) {
    throw ereport(21, $c, 6675, 'timestamptz_zone')(errcode(134217858), errmsg("timestamp out of range"));
  }
  return TimestampGetDatum(result[0]);
}

/**
 * timestamptz_izone()
 * Encode timestamp with time zone type with specified time interval as time zone.
 * Returns a timestamp without time zone.
 */
export function timestamptz_izone(fcinfo: FunctionCallInfoBaseData): Datum {
  const zone: Interval = DatumGetIntervalP(fcinfo.args[0].value);
  const timestamp: TimestampTz = DatumGetTimestampTz(fcinfo.args[1].value);
  let result: Timestamp = 0n;
  let tz: number = 0;
  if (timestamp === -9223372036854775808n || timestamp === 9223372036854775807n) {
    return TimestampGetDatum(timestamp);
  }
  if (zone.month === -2147483648 && zone.day === -2147483648 && zone.time === -9223372036854775808n || zone.month === 2147483647 && zone.day === 2147483647 && zone.time === 9223372036854775807n) {
    throw ereport(21, $c, 6699, 'timestamptz_izone')(errcode(50856066), errmsg("interval time zone \"%s\" must be finite", DatumGetCString(DirectFunctionCall1Coll(interval_out, 0, zone ?? 0))));
  }
  if (zone.month !== 0 || zone.day !== 0) {
    throw ereport(21, $c, 6706, 'timestamptz_izone')(errcode(50856066), errmsg("interval time zone \"%s\" must not include months or days", DatumGetCString(DirectFunctionCall1Coll(interval_out, 0, zone ?? 0))));
  }
  tz = Number(BigInt.asIntN(32, BigInt.asIntN(64, -(zone.time / 1000000n))));
  result = dt2local(timestamp, tz);
  if (!(-211813488000000000n <= result && result < 9223371331200000000n)) {
    throw ereport(21, $c, 6717, 'timestamptz_izone')(errcode(134217858), errmsg("timestamp out of range"));
  }
  return TimestampGetDatum(result);
}

/**
 * generate_series_timestamp()
 * Generate the set of timestamps from start to finish by step
 */
export function generate_series_timestamp(fcinfo: FunctionCallInfoBaseData): Datum {
  let funcctx: FuncCallContext = null;
  let fctx: generate_series_timestamp_fctx = null;
  let result: Timestamp = 0n;
  // stuff done only on the first call of the function
  if (fcinfo.flinfo.fn_extra === null) {
    const start: Timestamp = DatumGetTimestamp(fcinfo.args[0].value);
    const finish: Timestamp = DatumGetTimestamp(fcinfo.args[1].value);
    const step: Interval = DatumGetIntervalP(fcinfo.args[2].value);
    let oldcontext: MemoryContextData = null;
    // create a function context for cross-call persistence
    funcctx = init_MultiFuncCall(fcinfo);
    // switch to memory context appropriate for multiple function calls
    oldcontext = MemoryContextSwitchTo(funcctx.multi_call_memory_ctx);
    // allocate memory for user context
    fctx = new generate_series_timestamp_fctx();
    // Use fctx to keep state from call to call. Seed current with the
    // original start value
    fctx.current = start;
    fctx.finish = finish;
    setPlain(fctx.step, step, 16);
    // Determine sign of the interval
    fctx.step_sign = interval_sign(fctx.step);
    if (fctx.step_sign === 0) {
      throw ereport(21, $c, 6766, 'generate_series_timestamp')(errcode(50856066), errmsg("step size cannot equal zero"));
    }
    if (fctx.step.month === -2147483648 && fctx.step.day === -2147483648 && fctx.step.time === -9223372036854775808n || fctx.step.month === 2147483647 && fctx.step.day === 2147483647 && fctx.step.time === 9223372036854775807n) {
      throw ereport(21, $c, 6771, 'generate_series_timestamp')(errcode(50856066), errmsg("step size cannot be infinite"));
    }
    funcctx.user_fctx = fctx;
    MemoryContextSwitchTo(oldcontext);
  }
  // stuff done on every call of the function
  funcctx = per_MultiFuncCall(fcinfo);
  // get the saved state and use current as the result for this iteration
  fctx = funcctx.user_fctx;
  result = fctx.current;
  if (fctx.step_sign > 0 ? timestamp_cmp_internal(result, fctx.finish) <= 0 : timestamp_cmp_internal(result, fctx.finish) >= 0) {
    // increment current in preparation for next iteration
    fctx.current = DatumGetTimestamp(DirectFunctionCall2Coll(timestamp_pl_interval, 0, TimestampGetDatum(fctx.current), fctx.step ?? 0));
    // do when there is more left to send
    {
      let rsi: ReturnSetInfo = null;
      funcctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return TimestampGetDatum(result);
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

/**
 * generate_series_timestamptz()
 * Generate the set of timestamps from start to finish by step,
 * doing arithmetic in the specified or session timezone.
 */
export function generate_series_timestamptz_internal(fcinfo: FunctionCallInfoBaseData): Datum {
  let funcctx: FuncCallContext = null;
  let fctx: generate_series_timestamptz_fctx = null;
  let result: TimestampTz = 0n;
  // stuff done only on the first call of the function
  if (fcinfo.flinfo.fn_extra === null) {
    const start: TimestampTz = DatumGetTimestampTz(fcinfo.args[0].value);
    const finish: TimestampTz = DatumGetTimestampTz(fcinfo.args[1].value);
    const step: Interval = DatumGetIntervalP(fcinfo.args[2].value);
    const zone: Ptr = fcinfo.nargs === 4 ? pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[3].value)) : null;
    let oldcontext: MemoryContextData = null;
    // create a function context for cross-call persistence
    funcctx = init_MultiFuncCall(fcinfo);
    // switch to memory context appropriate for multiple function calls
    oldcontext = MemoryContextSwitchTo(funcctx.multi_call_memory_ctx);
    // allocate memory for user context
    fctx = new generate_series_timestamptz_fctx();
    // Use fctx to keep state from call to call. Seed current with the
    // original start value
    fctx.current = start;
    fctx.finish = finish;
    setPlain(fctx.step, step, 16);
    fctx.attimezone = zone ? lookup_timezone(zone) : session_timezone;
    // Determine sign of the interval
    fctx.step_sign = interval_sign(fctx.step);
    if (fctx.step_sign === 0) {
      throw ereport(21, $c, 6852, 'generate_series_timestamptz_internal')(errcode(50856066), errmsg("step size cannot equal zero"));
    }
    if (fctx.step.month === -2147483648 && fctx.step.day === -2147483648 && fctx.step.time === -9223372036854775808n || fctx.step.month === 2147483647 && fctx.step.day === 2147483647 && fctx.step.time === 9223372036854775807n) {
      throw ereport(21, $c, 6857, 'generate_series_timestamptz_internal')(errcode(50856066), errmsg("step size cannot be infinite"));
    }
    funcctx.user_fctx = fctx;
    MemoryContextSwitchTo(oldcontext);
  }
  // stuff done on every call of the function
  funcctx = per_MultiFuncCall(fcinfo);
  // get the saved state and use current as the result for this iteration
  fctx = funcctx.user_fctx;
  result = fctx.current;
  if (fctx.step_sign > 0 ? timestamp_cmp_internal(result, fctx.finish) <= 0 : timestamp_cmp_internal(result, fctx.finish) >= 0) {
    // increment current in preparation for next iteration
    fctx.current = timestamptz_pl_interval_internal(fctx.current, fctx.step, fctx.attimezone);
    // do when there is more left to send
    {
      let rsi: ReturnSetInfo = null;
      funcctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return TimestampTzGetDatum(result);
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

export function generate_series_timestamptz(fcinfo: FunctionCallInfoBaseData): Datum {
  return generate_series_timestamptz_internal(fcinfo);
}

export function generate_series_timestamptz_at_zone(fcinfo: FunctionCallInfoBaseData): Datum {
  return generate_series_timestamptz_internal(fcinfo);
}

/** Planner support function for generate_series(timestamp, timestamp, interval) */
export function generate_series_timestamp_support(fcinfo: FunctionCallInfoBaseData): Datum {
  let $b: bigint;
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
      arg3 = estimate_expression_value(req.root, list_nth_cell(args, 2).ptr_value);
      // If any argument is constant NULL, we can safely assume that
      // zero rows are returned.  Otherwise, if they're all non-NULL
      // constants, we can calculate the number of rows that will be
      // returned.
      if (arg1.type === T_Const && (arg1 as any as Const).constisnull || arg2.type === T_Const && (arg2 as any as Const).constisnull || arg3.type === T_Const && (arg3 as any as Const).constisnull) {
        req.rows = 0;
        ret = req as any as Node;
      } else if (arg1.type === T_Const && arg2.type === T_Const && arg3.type === T_Const) {
        let start: Timestamp = 0n;
        let finish: Timestamp = 0n;
        let step: Interval = null;
        let diff: Datum = 0;
        let dstep: number = 0;
        let dummy: bigint = 0n;
        start = DatumGetTimestamp((arg1 as any as Const).constvalue);
        finish = DatumGetTimestamp((arg2 as any as Const).constvalue);
        step = DatumGetIntervalP((arg3 as any as Const).constvalue);
        // Perform some prechecks which could cause timestamp_mi to
        // raise an ERROR.  It's much better to just return some
        // default estimate than error out in a support function.
        if (!(start === -9223372036854775808n || start === 9223372036854775807n) && !(finish === -9223372036854775808n || finish === 9223372036854775807n) && !(($b = finish - start) !== (dummy = BigInt.asIntN(64, $b)))) {
          diff = DirectFunctionCall2Coll(timestamp_mi, 0, TimestampGetDatum(finish), TimestampGetDatum(start));
          dstep = (step.month * 30 + step.day) * 86400000000 + Number(step.time);
          // This equation works for either sign of step
          if (dstep !== 0) {
            const idiff: Interval = DatumGetIntervalP(diff);
            const ddiff: number = (idiff.month * 30 + idiff.day) * 86400000000 + Number(idiff.time);
            req.rows = floor(ddiff / dstep + 1);
            ret = req as any as Node;
          }
        }
      }
    }
  }
  return ret ?? 0;
}

/**
 * timestamp_at_local()
 * timestamptz_at_local()
 *
 * The regression tests do not like two functions with the same proargs and
 * prosrc but different proname, but the grammar for AT LOCAL needs an
 * overloaded name to handle both types of timestamp, so we make simple
 * wrappers for it.
 */
export function timestamp_at_local(fcinfo: FunctionCallInfoBaseData): Datum {
  return timestamp_timestamptz(fcinfo);
}

export function timestamptz_at_local(fcinfo: FunctionCallInfoBaseData): Datum {
  return timestamptz_timestamp(fcinfo);
}

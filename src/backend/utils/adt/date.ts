// date.c
//   implements DATE and TIME data types specified in SQL standard
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994-5, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/date.c
import { hashint8, hashint8extended } from '../../access/hash/hashfunc.ts';
import { GetCurrentTransactionStartTimestamp } from '../../access/transam/xact.ts';
import { pq_begintypsend, pq_endtypsend, pq_getmsgint, pq_getmsgint64 } from '../../libpq/pqformat.ts';
import { downcase_truncate_identifier } from '../../parser/scansup.ts';
import { ArrayGetIntegerTypmods } from './arrayutils.ts';
import { DateTimeParseError, DecodeDateTime, DecodeSpecial, DecodeTimeOnly, DecodeTimezoneName, DecodeUnits, DetermineTimeZoneAbbrevOffsetTS, DetermineTimeZoneOffset, EncodeDateOnly, EncodeTimeOnly, GetCurrentDateTime, GetCurrentTimeUsec, ParseDateTime, TemporalSimplify, ValidateDate, date2j, j2date, j2day } from './datetime.ts';
import { format_type_be } from './format_type.ts';
import { int64_div_fast_to_numeric, int64_to_numeric, numeric_in } from './numeric.ts';
import { GetEpochTime, date2isoweek, date2isoyear, in_range_timestamp_interval, interval_out, timestamp2tm, timestamp_cmp_internal, timestamp_mi_interval, timestamp_pl_interval } from './timestamp.ts';
import { cstring_to_text, text_to_cstring_buffer } from './varlena.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { DirectFunctionCall1Coll, DirectFunctionCall2Coll, DirectFunctionCall3Coll, DirectFunctionCall5Coll, pg_detoast_datum, pg_detoast_datum_packed } from '../fmgr/fmgr.ts';
import { DateStyle } from '../init/globals.ts';
import { pstrdup } from '../mmgr/mcxt.ts';
import { ssup_datum_int32_cmp } from '../sort/tuplesort.ts';
import { psprintf } from '../../../common/psprintf.ts';
import { hash_uint32, hash_uint32_extended } from '../../../include/common/hashfn.inline.ts';
import { pg_neg_s32_overflow } from '../../../include/common/int.inline.ts';
import { HOURS_PER_DAY, Interval, MINS_PER_HOUR, MIN_TIMESTAMP, POSTGRES_EPOCH_JDATE, SECS_PER_DAY, SECS_PER_HOUR, SECS_PER_MINUTE, TIMESTAMP_END_JULIAN, TZDISP_LIMIT, UNIX_EPOCH_JDATE, USECS_PER_DAY, USECS_PER_HOUR, USECS_PER_MINUTE, USECS_PER_SEC } from '../../../include/datatype/timestamp.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { pq_sendint32, pq_sendint64 } from '../../../include/libpq/pqformat.inline.ts';
import { ErrorSaveContext } from '../../../include/nodes/miscnodes.ts';
import { T_ErrorSaveContext, T_SupportRequestSimplify } from '../../../include/nodes/nodes.ts';
import { pg_tm } from '../../../include/pgtime.ts';
import { DBL_MAX } from '../../../include/system.ts';
import { ArrayType } from '../../../include/utils/array.ts';
import { DATEVAL_NOBEGIN, DATEVAL_NOEND, MAX_TIME_PRECISION, TimeTzADT } from '../../../include/utils/date.ts';
import { DateADTGetDatum, DatumGetDateADT, DatumGetTimeADT, DatumGetTimeTzADTP, TimeADTGetDatum, TimeTzADTPGetDatum } from '../../../include/utils/date.inline.ts';
import { DTERR_BAD_FORMAT, DTK_CENTURY, DTK_DATE, DTK_DATE_M, DTK_DAY, DTK_DECADE, DTK_DOW, DTK_DOY, DTK_EARLY, DTK_EPOCH, DTK_HOUR, DTK_ISODOW, DTK_ISOYEAR, DTK_JULIAN, DTK_LATE, DTK_MICROSEC, DTK_MILLENNIUM, DTK_MILLISEC, DTK_MINUTE, DTK_MONTH, DTK_QUARTER, DTK_SECOND, DTK_TZ, DTK_TZ_HOUR, DTK_TZ_MINUTE, DTK_WEEK, DTK_YEAR, DateTimeErrorExtra, MAXDATEFIELDS, RESERV, TZNAME_DYNTZ, TZNAME_FIXED_OFFSET, UNITS, UNKNOWN_FIELD } from '../../../include/utils/datetime.ts';
import { DatumGetNumeric, NumericGetDatum } from '../../../include/utils/numeric.inline.ts';
import { DatumGetIntervalP, DatumGetTimestamp, DatumGetTimestampTz, IntervalPGetDatum, TimestampGetDatum } from '../../../include/utils/timestamp.inline.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, elemAt, newArray, newBytes, numbers, refAt } from '../../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetBool, DatumGetCString, DatumGetFloat8, DatumGetInt32, DatumGetInt64, DatumGetPointer, DatumGetUInt32, DatumGetUInt64, Float8GetDatum, Int32GetDatum, Int64GetDatum, ObjectIdGetDatum, UInt32GetDatum, UInt64GetDatum, VARDATA_ANY, VARSIZE_ANY_EXHDR } from '../../../runtime/datum.ts';
import { elog, ereport, errsave } from '../../../runtime/error.ts';
import { rint, strcpy } from '../../../runtime/libc.ts';
import { pg_get_timezone_name } from '../../../timezone/localtime.ts';
import { session_timezone } from '../../../timezone/pgtz.ts';
import type { TimeOffset, Timestamp, TimestampTz, fsec_t } from '../../../include/datatype/timestamp.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { SupportRequestSimplify } from '../../../include/nodes/supportnodes.ts';
import type { pg_tz } from '../../../include/pgtz.ts';
import type { DateADT, TimeADT } from '../../../include/utils/date.ts';
import type { RelationData } from '../../../include/utils/rel.ts';
import type { SkipSupportData } from '../../../include/utils/skipsupport.ts';
import type { SortSupportData } from '../../../include/utils/sortsupport.ts';

/** For error reports. */
const $c = 'date.c';

/** common code for timetypmodin and timetztypmodin */
export function anytime_typmodin(istz: boolean, ta: ArrayType): number {
  let tl: Arr<number> = null;
  const n = [0];
  tl = ArrayGetIntegerTypmods(ta, n);
  // we're not too tense about good error message here because grammar
  // shouldn't allow wrong number of modifiers for TIME
  if (n[0] !== 1) {
    throw ereport(21, $c, 56, 'anytime_typmodin')(errcode(50856066), errmsg("invalid type modifier"));
  }
  return anytime_typmod_check(istz, tl[0]);
}

/** exported so parse_expr.c can use it */
export function anytime_typmod_check(istz: boolean, typmod: number): number {
  if (typmod < 0) {
    throw ereport(21, $c, 68, 'anytime_typmod_check')(errcode(50856066), errmsg("TIME(%d)%s precision must not be negative", typmod, istz ? $(" WITH TIME ZONE") : $("")));
  }
  if (typmod > MAX_TIME_PRECISION) {
    ereport(19, $c, 74, 'anytime_typmod_check')?.(errcode(50856066), errmsg("TIME(%d)%s precision reduced to maximum allowed, %d", typmod, istz ? $(" WITH TIME ZONE") : $(""), 6));
    typmod = MAX_TIME_PRECISION;
  }
  return typmod;
}

/** common code for timetypmodout and timetztypmodout */
export function anytime_typmodout(istz: boolean, typmod: number): Ptr {
  const tz: Ptr = istz ? $(" with time zone") : $(" without time zone");
  if (typmod >= 0) {
    return psprintf("(%d)%s", typmod, tz);
  } else {
    return pstrdup(tz);
  }
}

// Date ADT

/**
 * date_in()
 * Given date text string, convert to internal date format.
 */
export function date_in(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: Ptr = DatumGetCString(fcinfo.args[0].value);
  const escontext: Node = fcinfo.context;
  let date: DateADT = 0;
  const fsec = [0];
  const tt = new pg_tm();
  const tm: pg_tm = tt;
  const tzp = [0];
  const dtype = [0];
  const nf = [0];
  let dterr: number = 0;
  const workbuf = newBytes(129);
  const ftype = numbers(Int32Array, 25);
  const field: Arr<Ptr> = newArray(25, null);
  dterr = ParseDateTime(str, workbuf, 129, field, ftype, MAXDATEFIELDS, nf);
  const extra = new DateTimeErrorExtra();
  if (dterr === 0) {
    dterr = DecodeDateTime(field, ftype, nf[0], dtype, tm, fsec, tzp, extra);
  }
  if (dterr !== 0) {
    DateTimeParseError(dterr, extra, str, $("date"), escontext);
    fcinfo.isnull = true;
    return 0;
  }
  switch (dtype[0]) {
    case DTK_DATE:
      break;
    case DTK_EPOCH:
      GetEpochTime(tm);
      break;
    case DTK_LATE:
      date = 2147483647;
      return DateADTGetDatum(date);
    case DTK_EARLY:
      date = -2147483648;
      return DateADTGetDatum(date);
    default:
      DateTimeParseError(DTERR_BAD_FORMAT, extra, str, $("date"), escontext);
      fcinfo.isnull = true;
      return 0;
  }
  // Prevent overflow in Julian-day routines
  if (!((tm.tm_year > -4713 || tm.tm_year === -4713 && tm.tm_mon >= 11) && (tm.tm_year < 5874898 || tm.tm_year === 5874898 && tm.tm_mon < 6))) {
    errsave(escontext, $c, 160, 'date_in')?.(errcode(134217858), errmsg("date out of range: \"%s\"", str));
    return 0;
  }
  date = date2j(tm.tm_year, tm.tm_mon, tm.tm_mday) - POSTGRES_EPOCH_JDATE;
  // Now check for just-out-of-range dates
  if (!(-2451545 <= date && date < 2145031949)) {
    errsave(escontext, $c, 168, 'date_in')?.(errcode(134217858), errmsg("date out of range: \"%s\"", str));
    return 0;
  }
  return DateADTGetDatum(date);
}

/**
 * date_out()
 * Given internal format date, convert to text string.
 */
export function date_out(fcinfo: FunctionCallInfoBaseData): Datum {
  const date: DateADT = DatumGetDateADT(fcinfo.args[0].value);
  let result: Ptr = null;
  const tt = new pg_tm();
  const tm: pg_tm = tt;
  const buf = newBytes(129);
  if (date === -2147483648 || date === 2147483647) {
    EncodeSpecialDate(date, buf);
  } else {
    j2date(date + POSTGRES_EPOCH_JDATE, tm.tm_year$, tm.tm_mon$, tm.tm_mday$);
    EncodeDateOnly(tm, DateStyle, buf);
  }
  result = pstrdup(buf);
  return CStringGetDatum(result);
}

/** date_recv      - converts external binary format to date */
export function date_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  let result: DateADT = 0;
  result = pq_getmsgint(buf, 4) | 0;
  // Limit to the same range that date_in() accepts.
  if (result === -2147483648 || result === 2147483647) {
  // ok
  } else if (!(-2451545 <= result && result < 2145031949)) {
    throw ereport(21, $c, 216, 'date_recv')(errcode(134217858), errmsg("date out of range"));
  }
  return DateADTGetDatum(result);
}

/** date_send      - converts date to binary format */
export function date_send(fcinfo: FunctionCallInfoBaseData): Datum {
  const date: DateADT = DatumGetDateADT(fcinfo.args[0].value);
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendint32(buf, date >>> 0);
  return pq_endtypsend(buf) ?? 0;
}

/** make_date      - date constructor */
export function make_date(fcinfo: FunctionCallInfoBaseData): Datum {
  let date: DateADT = 0;
  let dterr: number = 0;
  let bc: boolean = false;
  const tm = new pg_tm();
  tm.tm_year = DatumGetInt32(fcinfo.args[0].value);
  tm.tm_mon = DatumGetInt32(fcinfo.args[1].value);
  tm.tm_mday = DatumGetInt32(fcinfo.args[2].value);
  // Handle negative years as BC
  if (tm.tm_year < 0) {
    const year = [tm.tm_year];
    bc = true;
    if (pg_neg_s32_overflow(year[0], year)) {
      throw ereport(21, $c, 259, 'make_date')(errcode(134217858), errmsg("date field value out of range: %d-%02d-%02d", tm.tm_year, tm.tm_mon, tm.tm_mday));
    }
    tm.tm_year = year[0];
  }
  dterr = ValidateDate(DTK_DATE_M, false, false, bc, tm);
  if (dterr !== 0) {
    throw ereport(21, $c, 269, 'make_date')(errcode(134217858), errmsg("date field value out of range: %d-%02d-%02d", tm.tm_year, tm.tm_mon, tm.tm_mday));
  }
  // Prevent overflow in Julian-day routines
  if (!((tm.tm_year > -4713 || tm.tm_year === -4713 && tm.tm_mon >= 11) && (tm.tm_year < 5874898 || tm.tm_year === 5874898 && tm.tm_mon < 6))) {
    throw ereport(21, $c, 276, 'make_date')(errcode(134217858), errmsg("date out of range: %d-%02d-%02d", tm.tm_year, tm.tm_mon, tm.tm_mday));
  }
  date = date2j(tm.tm_year, tm.tm_mon, tm.tm_mday) - POSTGRES_EPOCH_JDATE;
  // Now check for just-out-of-range dates
  if (!(-2451545 <= date && date < 2145031949)) {
    throw ereport(21, $c, 285, 'make_date')(errcode(134217858), errmsg("date out of range: %d-%02d-%02d", tm.tm_year, tm.tm_mon, tm.tm_mday));
  }
  return DateADTGetDatum(date);
}

/** Convert reserved date values to string. */
export function EncodeSpecialDate(dt: DateADT, str: Ptr): void {
  if (dt === -2147483648) {
    strcpy(str, $("-infinity"));
  } else if (dt === 2147483647) {
    strcpy(str, $("infinity"));
  } else {
    // shouldn't happen
    throw elog(21, $c, 304, 'EncodeSpecialDate')("invalid argument for EncodeSpecialDate");
  }
}

/** GetSQLCurrentDate -- implements CURRENT_DATE */
let GetSQLCurrentDate$cache_year: number = 0;
let GetSQLCurrentDate$cache_mon: number = 0;
let GetSQLCurrentDate$cache_mday: number = 0;
let GetSQLCurrentDate$cache_date: DateADT = 0;

export function GetSQLCurrentDate(): DateADT {
  const tm = new pg_tm();
  GetCurrentDateTime(tm);
  // date2j involves several integer divisions; moreover, unless our session
  // lives across local midnight, we don't really have to do it more than
  // once.  So it seems worth having a separate cache here.
  if (tm.tm_year !== GetSQLCurrentDate$cache_year || tm.tm_mon !== GetSQLCurrentDate$cache_mon || tm.tm_mday !== GetSQLCurrentDate$cache_mday) {
    GetSQLCurrentDate$cache_date = date2j(tm.tm_year, tm.tm_mon, tm.tm_mday) - POSTGRES_EPOCH_JDATE;
    GetSQLCurrentDate$cache_year = tm.tm_year;
    GetSQLCurrentDate$cache_mon = tm.tm_mon;
    GetSQLCurrentDate$cache_mday = tm.tm_mday;
  }
  return GetSQLCurrentDate$cache_date;
}

/** GetSQLCurrentTime -- implements CURRENT_TIME, CURRENT_TIME(n) */
export function GetSQLCurrentTime(typmod: number): TimeTzADT {
  let result: TimeTzADT = null;
  const tt = new pg_tm();
  const tm: pg_tm = tt;
  const fsec = [0];
  const tz = [0];
  GetCurrentTimeUsec(tm, fsec, tz);
  result = TimeTzADT.palloc();
  tm2timetz(tm, fsec[0], tz[0], result);
  AdjustTimeForTypmod(refAt(result, 0, "i64"), typmod);
  return result;
}

/** GetSQLLocalTime -- implements LOCALTIME, LOCALTIME(n) */
export function GetSQLLocalTime(typmod: number): TimeADT {
  const result = [0n];
  const tt = new pg_tm();
  const tm: pg_tm = tt;
  const fsec = [0];
  const tz = [0];
  GetCurrentTimeUsec(tm, fsec, tz);
  tm2time(tm, fsec[0], result);
  AdjustTimeForTypmod(result, typmod);
  return result[0];
}

/** Comparison functions for dates */
export function date_eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const dateVal1: DateADT = DatumGetDateADT(fcinfo.args[0].value);
  const dateVal2: DateADT = DatumGetDateADT(fcinfo.args[1].value);
  return BoolGetDatum(dateVal1 === dateVal2);
}

export function date_ne(fcinfo: FunctionCallInfoBaseData): Datum {
  const dateVal1: DateADT = DatumGetDateADT(fcinfo.args[0].value);
  const dateVal2: DateADT = DatumGetDateADT(fcinfo.args[1].value);
  return BoolGetDatum(dateVal1 !== dateVal2);
}

export function date_lt(fcinfo: FunctionCallInfoBaseData): Datum {
  const dateVal1: DateADT = DatumGetDateADT(fcinfo.args[0].value);
  const dateVal2: DateADT = DatumGetDateADT(fcinfo.args[1].value);
  return BoolGetDatum(dateVal1 < dateVal2);
}

export function date_le(fcinfo: FunctionCallInfoBaseData): Datum {
  const dateVal1: DateADT = DatumGetDateADT(fcinfo.args[0].value);
  const dateVal2: DateADT = DatumGetDateADT(fcinfo.args[1].value);
  return BoolGetDatum(dateVal1 <= dateVal2);
}

export function date_gt(fcinfo: FunctionCallInfoBaseData): Datum {
  const dateVal1: DateADT = DatumGetDateADT(fcinfo.args[0].value);
  const dateVal2: DateADT = DatumGetDateADT(fcinfo.args[1].value);
  return BoolGetDatum(dateVal1 > dateVal2);
}

export function date_ge(fcinfo: FunctionCallInfoBaseData): Datum {
  const dateVal1: DateADT = DatumGetDateADT(fcinfo.args[0].value);
  const dateVal2: DateADT = DatumGetDateADT(fcinfo.args[1].value);
  return BoolGetDatum(dateVal1 >= dateVal2);
}

export function date_cmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const dateVal1: DateADT = DatumGetDateADT(fcinfo.args[0].value);
  const dateVal2: DateADT = DatumGetDateADT(fcinfo.args[1].value);
  if (dateVal1 < dateVal2) {
    return Int32GetDatum(-1);
  } else if (dateVal1 > dateVal2) {
    return Int32GetDatum(1);
  }
  return Int32GetDatum(0);
}

export function date_sortsupport(fcinfo: FunctionCallInfoBaseData): Datum {
  const ssup: SortSupportData = DatumGetPointer(fcinfo.args[0].value);
  ssup.comparator = ssup_datum_int32_cmp;
  return 0;
}

export function date_decrement(rel: RelationData, existing: Datum, underflow: Arr<boolean>): Datum {
  const dexisting: DateADT = DatumGetDateADT(existing);
  if (dexisting === DATEVAL_NOBEGIN) {
    // return value is undefined
    underflow[0] = true;
    return 0;
  }
  underflow[0] = false;
  return DateADTGetDatum(dexisting - 1);
}

export function date_increment(rel: RelationData, existing: Datum, overflow: Arr<boolean>): Datum {
  const dexisting: DateADT = DatumGetDateADT(existing);
  if (dexisting === DATEVAL_NOEND) {
    // return value is undefined
    overflow[0] = true;
    return 0;
  }
  overflow[0] = false;
  return DateADTGetDatum(dexisting + 1);
}

export function date_skipsupport(fcinfo: FunctionCallInfoBaseData): Datum {
  const sksup: SkipSupportData = DatumGetPointer(fcinfo.args[0].value);
  sksup.decrement = date_decrement;
  sksup.increment = date_increment;
  sksup.low_elem = DateADTGetDatum(DATEVAL_NOBEGIN);
  sksup.high_elem = DateADTGetDatum(DATEVAL_NOEND);
  return 0;
}

export function hashdate(fcinfo: FunctionCallInfoBaseData): Datum {
  return hash_uint32(DatumGetDateADT(fcinfo.args[0].value) >>> 0);
}

export function hashdateextended(fcinfo: FunctionCallInfoBaseData): Datum {
  return hash_uint32_extended(DatumGetDateADT(fcinfo.args[0].value) >>> 0, BigInt.asUintN(64, DatumGetInt64(fcinfo.args[1].value)));
}

export function date_finite(fcinfo: FunctionCallInfoBaseData): Datum {
  const date: DateADT = DatumGetDateADT(fcinfo.args[0].value);
  return BoolGetDatum(!(date === -2147483648 || date === 2147483647));
}

export function date_larger(fcinfo: FunctionCallInfoBaseData): Datum {
  const dateVal1: DateADT = DatumGetDateADT(fcinfo.args[0].value);
  const dateVal2: DateADT = DatumGetDateADT(fcinfo.args[1].value);
  return DateADTGetDatum(dateVal1 > dateVal2 ? dateVal1 : dateVal2);
}

export function date_smaller(fcinfo: FunctionCallInfoBaseData): Datum {
  const dateVal1: DateADT = DatumGetDateADT(fcinfo.args[0].value);
  const dateVal2: DateADT = DatumGetDateADT(fcinfo.args[1].value);
  return DateADTGetDatum(dateVal1 < dateVal2 ? dateVal1 : dateVal2);
}

/** Compute difference between two dates in days. */
export function date_mi(fcinfo: FunctionCallInfoBaseData): Datum {
  const dateVal1: DateADT = DatumGetDateADT(fcinfo.args[0].value);
  const dateVal2: DateADT = DatumGetDateADT(fcinfo.args[1].value);
  if (dateVal1 === -2147483648 || dateVal1 === 2147483647 || (dateVal2 === -2147483648 || dateVal2 === 2147483647)) {
    throw ereport(21, $c, 554, 'date_mi')(errcode(134217858), errmsg("cannot subtract infinite dates"));
  }
  return Int32GetDatum(dateVal1 - dateVal2);
}

/**
 * Add a number of days to a date, giving a new date.
 * Must handle both positive and negative numbers of days.
 */
export function date_pli(fcinfo: FunctionCallInfoBaseData): Datum {
  const dateVal: DateADT = DatumGetDateADT(fcinfo.args[0].value);
  const days: number = DatumGetInt32(fcinfo.args[1].value);
  let result: DateADT = 0;
  if (dateVal === -2147483648 || dateVal === 2147483647) {
    return DateADTGetDatum(dateVal); // can't change infinity
  }
  result = dateVal + days;
  // Check for integer overflow and out-of-allowed-range
  if ((days >= 0 ? result < dateVal : result > dateVal) || !(-2451545 <= result && result < 2145031949)) {
    throw ereport(21, $c, 580, 'date_pli')(errcode(134217858), errmsg("date out of range"));
  }
  return DateADTGetDatum(result);
}

/** Subtract a number of days from a date, giving a new date. */
export function date_mii(fcinfo: FunctionCallInfoBaseData): Datum {
  const dateVal: DateADT = DatumGetDateADT(fcinfo.args[0].value);
  const days: number = DatumGetInt32(fcinfo.args[1].value);
  let result: DateADT = 0;
  if (dateVal === -2147483648 || dateVal === 2147483647) {
    return DateADTGetDatum(dateVal); // can't change infinity
  }
  result = dateVal - days;
  // Check for integer overflow and out-of-allowed-range
  if ((days >= 0 ? result > dateVal : result < dateVal) || !(-2451545 <= result && result < 2145031949)) {
    throw ereport(21, $c, 605, 'date_mii')(errcode(134217858), errmsg("date out of range"));
  }
  return DateADTGetDatum(result);
}

/**
 * Promote date to timestamp.
 *
 * If the date falls out of the valid range for the timestamp type, error
 * handling proceeds based on escontext.
 *
 * If escontext is NULL, we throw an out-of-range error (hard error).
 * If escontext is not NULL, we return NOBEGIN or NOEND for lower bound or
 * upper bound overflow, respectively, and record a soft error.
 *
 * Note: Lower bound overflow is currently not possible, as both date and
 * timestamp datatypes share the same lower boundary: Julian day zero.
 */
export function date2timestamp_safe(dateVal: DateADT, escontext: Node): Timestamp {
  let result: Timestamp = 0n;
  if (dateVal === -2147483648) {
    result = -9223372036854775808n;
  } else if (dateVal === 2147483647) {
    result = 9223372036854775807n;
  } else {
    // Since dates have the same minimum values as timestamps, only upper
    // boundary need be checked for overflow.
    if (dateVal >= TIMESTAMP_END_JULIAN - POSTGRES_EPOCH_JDATE) {
      result = 9223372036854775807n;
      errsave(escontext, $c, 644, 'date2timestamp_safe')?.(errcode(134217858), errmsg("date out of range for timestamp"));
      return result;
    }
    // date is days since 2000, timestamp is microseconds since same...
    result = BigInt(dateVal * USECS_PER_DAY);
  }
  return result;
}

/** Promote date to timestamp, throwing error for overflow. */
export function date2timestamp(dateVal: DateADT): TimestampTz {
  return date2timestamp_safe(dateVal, null);
}

/**
 * Promote date to timestamp with time zone.
 *
 * If the date falls out of the valid range for the timestamp type, error
 * handling proceeds based on escontext.
 *
 * If escontext is NULL, we throw an out-of-range error (hard error).
 * If escontext is not NULL, we return NOBEGIN or NOEND for lower bound or
 * upper bound overflow, respectively, and record a soft error.
 */
export function date2timestamptz_safe(dateVal: DateADT, escontext: Node): TimestampTz {
  let result: TimestampTz = 0n;
  const tt = new pg_tm();
  const tm: pg_tm = tt;
  let tz: number = 0;
  if (dateVal === -2147483648) {
    result = -9223372036854775808n;
  } else if (dateVal === 2147483647) {
    result = 9223372036854775807n;
  } else {
    // Since dates have the same minimum values as timestamps, only upper
    // boundary need be checked for overflow.
    if (dateVal >= TIMESTAMP_END_JULIAN - POSTGRES_EPOCH_JDATE) {
      result = 9223372036854775807n;
      errsave(escontext, $c, 696, 'date2timestamptz_safe')?.(errcode(134217858), errmsg("date out of range for timestamp"));
      return result;
    }
    j2date(dateVal + POSTGRES_EPOCH_JDATE, tm.tm_year$, tm.tm_mon$, tm.tm_mday$);
    tm.tm_hour = 0;
    tm.tm_min = 0;
    tm.tm_sec = 0;
    tz = DetermineTimeZoneOffset(tm, session_timezone);
    result = BigInt(dateVal * USECS_PER_DAY + tz * USECS_PER_SEC);
    // Since it is possible to go beyond allowed timestamptz range because
    // of time zone, check for allowed timestamp range after adding tz.
    if (!(-211813488000000000n <= result && result < 9223371331200000000n)) {
      if (result < MIN_TIMESTAMP) {
        result = -9223372036854775808n;
      } else {
        result = 9223372036854775807n;
      }
      errsave(escontext, $c, 721, 'date2timestamptz_safe')?.(errcode(134217858), errmsg("date out of range for timestamp"));
      return result;
    }
  }
  return result;
}

/**
 * date2timestamp_no_overflow
 *
 * This is chartered to produce a double value that is numerically
 * equivalent to the corresponding Timestamp value, if the date is in the
 * valid range of Timestamps, but in any case not throw an overflow error.
 * We can do this since the numerical range of double is greater than
 * that of non-erroneous timestamps.  The results are currently only
 * used for statistical estimation purposes.
 */
export function date2timestamp_no_overflow(dateVal: DateADT): number {
  let result: number = 0;
  if (dateVal === -2147483648) {
    result = -DBL_MAX;
  } else if (dateVal === 2147483647) {
    result = DBL_MAX;
  } else {
    // date is days since 2000, timestamp is microseconds since same...
    result = dateVal * USECS_PER_DAY;
  }
  return result;
}

/** Crosstype comparison functions for dates */
export function date_cmp_timestamp_internal(dateVal: DateADT, dt2: Timestamp): number {
  let dt1: Timestamp = 0n;
  const escontext = new ErrorSaveContext();
  escontext.type = T_ErrorSaveContext;
  dt1 = date2timestamp_safe(dateVal, escontext as any as Node);
  if (escontext.error_occurred) { // NOBEGIN case cannot occur
    // dt1 is larger than any finite timestamp, but less than infinity
    return dt2 === 9223372036854775807n ? -1 : 1;
  }
  return timestamp_cmp_internal(dt1, dt2);
}

export function date_eq_timestamp(fcinfo: FunctionCallInfoBaseData): Datum {
  const dateVal: DateADT = DatumGetDateADT(fcinfo.args[0].value);
  const dt2: Timestamp = DatumGetTimestamp(fcinfo.args[1].value);
  return BoolGetDatum(date_cmp_timestamp_internal(dateVal, dt2) === 0);
}

export function date_ne_timestamp(fcinfo: FunctionCallInfoBaseData): Datum {
  const dateVal: DateADT = DatumGetDateADT(fcinfo.args[0].value);
  const dt2: Timestamp = DatumGetTimestamp(fcinfo.args[1].value);
  return BoolGetDatum(date_cmp_timestamp_internal(dateVal, dt2) !== 0);
}

export function date_lt_timestamp(fcinfo: FunctionCallInfoBaseData): Datum {
  const dateVal: DateADT = DatumGetDateADT(fcinfo.args[0].value);
  const dt2: Timestamp = DatumGetTimestamp(fcinfo.args[1].value);
  return BoolGetDatum(date_cmp_timestamp_internal(dateVal, dt2) < 0);
}

export function date_gt_timestamp(fcinfo: FunctionCallInfoBaseData): Datum {
  const dateVal: DateADT = DatumGetDateADT(fcinfo.args[0].value);
  const dt2: Timestamp = DatumGetTimestamp(fcinfo.args[1].value);
  return BoolGetDatum(date_cmp_timestamp_internal(dateVal, dt2) > 0);
}

export function date_le_timestamp(fcinfo: FunctionCallInfoBaseData): Datum {
  const dateVal: DateADT = DatumGetDateADT(fcinfo.args[0].value);
  const dt2: Timestamp = DatumGetTimestamp(fcinfo.args[1].value);
  return BoolGetDatum(date_cmp_timestamp_internal(dateVal, dt2) <= 0);
}

export function date_ge_timestamp(fcinfo: FunctionCallInfoBaseData): Datum {
  const dateVal: DateADT = DatumGetDateADT(fcinfo.args[0].value);
  const dt2: Timestamp = DatumGetTimestamp(fcinfo.args[1].value);
  return BoolGetDatum(date_cmp_timestamp_internal(dateVal, dt2) >= 0);
}

export function date_cmp_timestamp(fcinfo: FunctionCallInfoBaseData): Datum {
  const dateVal: DateADT = DatumGetDateADT(fcinfo.args[0].value);
  const dt2: Timestamp = DatumGetTimestamp(fcinfo.args[1].value);
  return Int32GetDatum(date_cmp_timestamp_internal(dateVal, dt2));
}

export function date_cmp_timestamptz_internal(dateVal: DateADT, dt2: TimestampTz): number {
  let dt1: TimestampTz = 0n;
  const escontext = new ErrorSaveContext();
  escontext.type = T_ErrorSaveContext;
  dt1 = date2timestamptz_safe(dateVal, escontext as any as Node);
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

export function date_eq_timestamptz(fcinfo: FunctionCallInfoBaseData): Datum {
  const dateVal: DateADT = DatumGetDateADT(fcinfo.args[0].value);
  const dt2: TimestampTz = DatumGetTimestampTz(fcinfo.args[1].value);
  return BoolGetDatum(date_cmp_timestamptz_internal(dateVal, dt2) === 0);
}

export function date_ne_timestamptz(fcinfo: FunctionCallInfoBaseData): Datum {
  const dateVal: DateADT = DatumGetDateADT(fcinfo.args[0].value);
  const dt2: TimestampTz = DatumGetTimestampTz(fcinfo.args[1].value);
  return BoolGetDatum(date_cmp_timestamptz_internal(dateVal, dt2) !== 0);
}

export function date_lt_timestamptz(fcinfo: FunctionCallInfoBaseData): Datum {
  const dateVal: DateADT = DatumGetDateADT(fcinfo.args[0].value);
  const dt2: TimestampTz = DatumGetTimestampTz(fcinfo.args[1].value);
  return BoolGetDatum(date_cmp_timestamptz_internal(dateVal, dt2) < 0);
}

export function date_gt_timestamptz(fcinfo: FunctionCallInfoBaseData): Datum {
  const dateVal: DateADT = DatumGetDateADT(fcinfo.args[0].value);
  const dt2: TimestampTz = DatumGetTimestampTz(fcinfo.args[1].value);
  return BoolGetDatum(date_cmp_timestamptz_internal(dateVal, dt2) > 0);
}

export function date_le_timestamptz(fcinfo: FunctionCallInfoBaseData): Datum {
  const dateVal: DateADT = DatumGetDateADT(fcinfo.args[0].value);
  const dt2: TimestampTz = DatumGetTimestampTz(fcinfo.args[1].value);
  return BoolGetDatum(date_cmp_timestamptz_internal(dateVal, dt2) <= 0);
}

export function date_ge_timestamptz(fcinfo: FunctionCallInfoBaseData): Datum {
  const dateVal: DateADT = DatumGetDateADT(fcinfo.args[0].value);
  const dt2: TimestampTz = DatumGetTimestampTz(fcinfo.args[1].value);
  return BoolGetDatum(date_cmp_timestamptz_internal(dateVal, dt2) >= 0);
}

export function date_cmp_timestamptz(fcinfo: FunctionCallInfoBaseData): Datum {
  const dateVal: DateADT = DatumGetDateADT(fcinfo.args[0].value);
  const dt2: TimestampTz = DatumGetTimestampTz(fcinfo.args[1].value);
  return Int32GetDatum(date_cmp_timestamptz_internal(dateVal, dt2));
}

export function timestamp_eq_date(fcinfo: FunctionCallInfoBaseData): Datum {
  const dt1: Timestamp = DatumGetTimestamp(fcinfo.args[0].value);
  const dateVal: DateADT = DatumGetDateADT(fcinfo.args[1].value);
  return BoolGetDatum(date_cmp_timestamp_internal(dateVal, dt1) === 0);
}

export function timestamp_ne_date(fcinfo: FunctionCallInfoBaseData): Datum {
  const dt1: Timestamp = DatumGetTimestamp(fcinfo.args[0].value);
  const dateVal: DateADT = DatumGetDateADT(fcinfo.args[1].value);
  return BoolGetDatum(date_cmp_timestamp_internal(dateVal, dt1) !== 0);
}

export function timestamp_lt_date(fcinfo: FunctionCallInfoBaseData): Datum {
  const dt1: Timestamp = DatumGetTimestamp(fcinfo.args[0].value);
  const dateVal: DateADT = DatumGetDateADT(fcinfo.args[1].value);
  return BoolGetDatum(date_cmp_timestamp_internal(dateVal, dt1) > 0);
}

export function timestamp_gt_date(fcinfo: FunctionCallInfoBaseData): Datum {
  const dt1: Timestamp = DatumGetTimestamp(fcinfo.args[0].value);
  const dateVal: DateADT = DatumGetDateADT(fcinfo.args[1].value);
  return BoolGetDatum(date_cmp_timestamp_internal(dateVal, dt1) < 0);
}

export function timestamp_le_date(fcinfo: FunctionCallInfoBaseData): Datum {
  const dt1: Timestamp = DatumGetTimestamp(fcinfo.args[0].value);
  const dateVal: DateADT = DatumGetDateADT(fcinfo.args[1].value);
  return BoolGetDatum(date_cmp_timestamp_internal(dateVal, dt1) >= 0);
}

export function timestamp_ge_date(fcinfo: FunctionCallInfoBaseData): Datum {
  const dt1: Timestamp = DatumGetTimestamp(fcinfo.args[0].value);
  const dateVal: DateADT = DatumGetDateADT(fcinfo.args[1].value);
  return BoolGetDatum(date_cmp_timestamp_internal(dateVal, dt1) <= 0);
}

export function timestamp_cmp_date(fcinfo: FunctionCallInfoBaseData): Datum {
  const dt1: Timestamp = DatumGetTimestamp(fcinfo.args[0].value);
  const dateVal: DateADT = DatumGetDateADT(fcinfo.args[1].value);
  return Int32GetDatum(-date_cmp_timestamp_internal(dateVal, dt1));
}

export function timestamptz_eq_date(fcinfo: FunctionCallInfoBaseData): Datum {
  const dt1: TimestampTz = DatumGetTimestampTz(fcinfo.args[0].value);
  const dateVal: DateADT = DatumGetDateADT(fcinfo.args[1].value);
  return BoolGetDatum(date_cmp_timestamptz_internal(dateVal, dt1) === 0);
}

export function timestamptz_ne_date(fcinfo: FunctionCallInfoBaseData): Datum {
  const dt1: TimestampTz = DatumGetTimestampTz(fcinfo.args[0].value);
  const dateVal: DateADT = DatumGetDateADT(fcinfo.args[1].value);
  return BoolGetDatum(date_cmp_timestamptz_internal(dateVal, dt1) !== 0);
}

export function timestamptz_lt_date(fcinfo: FunctionCallInfoBaseData): Datum {
  const dt1: TimestampTz = DatumGetTimestampTz(fcinfo.args[0].value);
  const dateVal: DateADT = DatumGetDateADT(fcinfo.args[1].value);
  return BoolGetDatum(date_cmp_timestamptz_internal(dateVal, dt1) > 0);
}

export function timestamptz_gt_date(fcinfo: FunctionCallInfoBaseData): Datum {
  const dt1: TimestampTz = DatumGetTimestampTz(fcinfo.args[0].value);
  const dateVal: DateADT = DatumGetDateADT(fcinfo.args[1].value);
  return BoolGetDatum(date_cmp_timestamptz_internal(dateVal, dt1) < 0);
}

export function timestamptz_le_date(fcinfo: FunctionCallInfoBaseData): Datum {
  const dt1: TimestampTz = DatumGetTimestampTz(fcinfo.args[0].value);
  const dateVal: DateADT = DatumGetDateADT(fcinfo.args[1].value);
  return BoolGetDatum(date_cmp_timestamptz_internal(dateVal, dt1) >= 0);
}

export function timestamptz_ge_date(fcinfo: FunctionCallInfoBaseData): Datum {
  const dt1: TimestampTz = DatumGetTimestampTz(fcinfo.args[0].value);
  const dateVal: DateADT = DatumGetDateADT(fcinfo.args[1].value);
  return BoolGetDatum(date_cmp_timestamptz_internal(dateVal, dt1) <= 0);
}

export function timestamptz_cmp_date(fcinfo: FunctionCallInfoBaseData): Datum {
  const dt1: TimestampTz = DatumGetTimestampTz(fcinfo.args[0].value);
  const dateVal: DateADT = DatumGetDateADT(fcinfo.args[1].value);
  return Int32GetDatum(-date_cmp_timestamptz_internal(dateVal, dt1));
}

/**
 * in_range support function for date.
 *
 * We implement this by promoting the dates to timestamp (without time zone)
 * and then using the timestamp-and-interval in_range function.
 */
export function in_range_date_interval(fcinfo: FunctionCallInfoBaseData): Datum {
  const val: DateADT = DatumGetDateADT(fcinfo.args[0].value);
  const base: DateADT = DatumGetDateADT(fcinfo.args[1].value);
  const offset: Interval = DatumGetIntervalP(fcinfo.args[2].value);
  const sub: boolean = DatumGetBool(fcinfo.args[3].value);
  const less: boolean = DatumGetBool(fcinfo.args[4].value);
  let valStamp: Timestamp = 0n;
  let baseStamp: Timestamp = 0n;
  // XXX we could support out-of-range cases here, perhaps
  valStamp = date2timestamp(val);
  baseStamp = date2timestamp(base);
  return DirectFunctionCall5Coll(in_range_timestamp_interval, 0, TimestampGetDatum(valStamp), TimestampGetDatum(baseStamp), IntervalPGetDatum(offset), BoolGetDatum(sub), BoolGetDatum(less));
}

/**
 * extract_date()
 * Extract specified field from date type.
 */
export function extract_date(fcinfo: FunctionCallInfoBaseData): Datum {
  const units: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const date: DateADT = DatumGetDateADT(fcinfo.args[1].value);
  let intresult: bigint = 0n;
  let type: number = 0;
  const val = [0];
  let lowunits: Ptr = null;
  const year = [0];
  const mon = [0];
  const mday = [0];
  lowunits = downcase_truncate_identifier(VARDATA_ANY(units), VARSIZE_ANY_EXHDR(units) | 0, false);
  type = DecodeUnits(0, lowunits, val);
  if (type === UNKNOWN_FIELD) {
    type = DecodeSpecial(0, lowunits, val);
  }
  if ((date === -2147483648 || date === 2147483647) && (type === UNITS || type === RESERV)) {
    switch (val[0]) {
      // Oscillating units
      case DTK_DAY:
      case DTK_MONTH:
      case DTK_QUARTER:
      case DTK_WEEK:
      case DTK_DOW:
      case DTK_ISODOW:
      case DTK_DOY:
        fcinfo.isnull = true;
        return 0;
        break;
      // Monotonically-increasing units
      case DTK_YEAR:
      case DTK_DECADE:
      case DTK_CENTURY:
      case DTK_MILLENNIUM:
      case DTK_JULIAN:
      case DTK_ISOYEAR:
      case DTK_EPOCH:
        if (date === -2147483648) {
          return NumericGetDatum(DatumGetNumeric(DirectFunctionCall3Coll(numeric_in, 0, CStringGetDatum($("-Infinity")), ObjectIdGetDatum(0), Int32GetDatum(-1))));
        } else {
          return NumericGetDatum(DatumGetNumeric(DirectFunctionCall3Coll(numeric_in, 0, CStringGetDatum($("Infinity")), ObjectIdGetDatum(0), Int32GetDatum(-1))));
        }
      default:
        throw ereport(21, $c, 1147, 'extract_date')(errcode(1088), errmsg("unit \"%s\" not supported for type %s", lowunits, format_type_be(1082)));
    }
  } else if (type === UNITS) {
    j2date(date + POSTGRES_EPOCH_JDATE, year, mon, mday);
    switch (val[0]) {
      case DTK_DAY:
        intresult = BigInt(mday[0]);
        break;
      case DTK_MONTH:
        intresult = BigInt(mon[0]);
        break;
      case DTK_QUARTER:
        intresult = BigInt(Math.trunc((mon[0] - 1) / 3) + 1);
        break;
      case DTK_WEEK:
        intresult = BigInt(date2isoweek(year[0], mon[0], mday[0]));
        break;
      case DTK_YEAR:
        if (year[0] > 0) {
          intresult = BigInt(year[0]);
        } else {
          // there is no year 0, just 1 BC and 1 AD
          intresult = BigInt(year[0] - 1);
        }
        break;
      case DTK_DECADE:
        // see comments in timestamp_part
        if (year[0] >= 0) {
          intresult = BigInt(Math.trunc(year[0] / 10));
        } else {
          intresult = BigInt(-Math.trunc((8 - (year[0] - 1)) / 10));
        }
        break;
      case DTK_CENTURY:
        // see comments in timestamp_part
        if (year[0] > 0) {
          intresult = BigInt(Math.trunc((year[0] + 99) / 100));
        } else {
          intresult = BigInt(-Math.trunc((99 - (year[0] - 1)) / 100));
        }
        break;
      case DTK_MILLENNIUM:
        // see comments in timestamp_part
        if (year[0] > 0) {
          intresult = BigInt(Math.trunc((year[0] + 999) / 1000));
        } else {
          intresult = BigInt(-Math.trunc((999 - (year[0] - 1)) / 1000));
        }
        break;
      case DTK_JULIAN:
        intresult = BigInt(date + POSTGRES_EPOCH_JDATE);
        break;
      case DTK_ISOYEAR:
        intresult = BigInt(date2isoyear(year[0], mon[0], mday[0]));
        // Adjust BC years
        if (intresult <= 0n) {
          intresult = BigInt.asIntN(64, intresult - 1n);
        }
        break;
      case DTK_DOW:
      case DTK_ISODOW:
        intresult = BigInt(j2day(date + POSTGRES_EPOCH_JDATE));
        if (val[0] === DTK_ISODOW && intresult === 0n) {
          intresult = 7n;
        }
        break;
      case DTK_DOY:
        intresult = BigInt(date2j(year[0], mon[0], mday[0]) - date2j(year[0], 1, 1) + 1);
        break;
      default:
        throw ereport(21, $c, 1230, 'extract_date')(errcode(1088), errmsg("unit \"%s\" not supported for type %s", lowunits, format_type_be(1082)));
        intresult = 0n;
    }
  } else if (type === RESERV) {
    switch (val[0]) {
      case DTK_EPOCH:
        intresult = BigInt.asIntN(64, BigInt.asIntN(64, BigInt.asIntN(64, BigInt(date) + 2451545n) - 2440588n) * 86400n);
        break;
      default:
        throw ereport(21, $c, 1246, 'extract_date')(errcode(1088), errmsg("unit \"%s\" not supported for type %s", lowunits, format_type_be(1082)));
        intresult = 0n;
    }
  } else {
    throw ereport(21, $c, 1255, 'extract_date')(errcode(50856066), errmsg("unit \"%s\" not recognized for type %s", lowunits, format_type_be(1082)));
    intresult = 0n;
  }
  return NumericGetDatum(int64_to_numeric(intresult));
}

/**
 * Add an interval to a date, giving a new date.
 * Must handle both positive and negative intervals.
 *
 * We implement this by promoting the date to timestamp (without time zone)
 * and then using the timestamp plus interval function.
 */
export function date_pl_interval(fcinfo: FunctionCallInfoBaseData): Datum {
  const dateVal: DateADT = DatumGetDateADT(fcinfo.args[0].value);
  const span: Interval = DatumGetIntervalP(fcinfo.args[1].value);
  let dateStamp: Timestamp = 0n;
  dateStamp = date2timestamp(dateVal);
  return DirectFunctionCall2Coll(timestamp_pl_interval, 0, TimestampGetDatum(dateStamp), span ?? 0);
}

/**
 * Subtract an interval from a date, giving a new date.
 * Must handle both positive and negative intervals.
 *
 * We implement this by promoting the date to timestamp (without time zone)
 * and then using the timestamp minus interval function.
 */
export function date_mi_interval(fcinfo: FunctionCallInfoBaseData): Datum {
  const dateVal: DateADT = DatumGetDateADT(fcinfo.args[0].value);
  const span: Interval = DatumGetIntervalP(fcinfo.args[1].value);
  let dateStamp: Timestamp = 0n;
  dateStamp = date2timestamp(dateVal);
  return DirectFunctionCall2Coll(timestamp_mi_interval, 0, TimestampGetDatum(dateStamp), span ?? 0);
}

/**
 * date_timestamp()
 * Convert date to timestamp data type.
 */
export function date_timestamp(fcinfo: FunctionCallInfoBaseData): Datum {
  const dateVal: DateADT = DatumGetDateADT(fcinfo.args[0].value);
  let result: Timestamp = 0n;
  result = date2timestamp_safe(dateVal, fcinfo.context);
  if (fcinfo.context !== null && fcinfo.context.type === T_ErrorSaveContext && (fcinfo.context as any as ErrorSaveContext).error_occurred) {
    fcinfo.isnull = true;
    return 0;
  }
  return TimestampGetDatum(result);
}

/**
 * timestamp_date()
 * Convert timestamp to date data type.
 */
export function timestamp_date(fcinfo: FunctionCallInfoBaseData): Datum {
  const timestamp: Timestamp = DatumGetTimestamp(fcinfo.args[0].value);
  let result: DateADT = 0;
  result = timestamp2date_safe(timestamp, fcinfo.context);
  if (fcinfo.context !== null && fcinfo.context.type === T_ErrorSaveContext && (fcinfo.context as any as ErrorSaveContext).error_occurred) {
    fcinfo.isnull = true;
    return 0;
  }
  return DateADTGetDatum(result);
}

/**
 * Convert timestamp to date.
 *
 * If the timestamp falls out of the valid range for the date type, error
 * handling proceeds based on escontext.
 *
 * If escontext is NULL, we throw an out-of-range error (hard error).
 * If escontext is not NULL, we return NOBEGIN or NOEND for lower bound or
 * upper bound overflow, respectively, and record a soft error.
 *
 * Note: given the ranges of the types, overflow is only possible at
 * the lower bound of the range, but we don't assume that in this code.
 */
export function timestamp2date_safe(timestamp: Timestamp, escontext: Node): DateADT {
  let result: DateADT = 0;
  const tt = new pg_tm();
  const tm: pg_tm = tt;
  const fsec = [0];
  if (timestamp === -9223372036854775808n) {
    result = -2147483648;
  } else if (timestamp === 9223372036854775807n) {
    result = 2147483647;
  } else {
    if (timestamp2tm(timestamp, null, tm, fsec, null, null) !== 0) {
      if (timestamp < 0n) {
        result = -2147483648;
      } else {
        result = 2147483647; // not actually reachable
      }
      errsave(escontext, $c, 1376, 'timestamp2date_safe')?.(errcode(134217858), errmsg("timestamp out of range"));
      return result;
    }
    result = date2j(tm.tm_year, tm.tm_mon, tm.tm_mday) - POSTGRES_EPOCH_JDATE;
  }
  return result;
}

/**
 * date_timestamptz()
 * Convert date to timestamp with time zone data type.
 */
export function date_timestamptz(fcinfo: FunctionCallInfoBaseData): Datum {
  const dateVal: DateADT = DatumGetDateADT(fcinfo.args[0].value);
  let result: TimestampTz = 0n;
  result = date2timestamptz_safe(dateVal, fcinfo.context);
  if (fcinfo.context !== null && fcinfo.context.type === T_ErrorSaveContext && (fcinfo.context as any as ErrorSaveContext).error_occurred) {
    fcinfo.isnull = true;
    return 0;
  }
  return TimestampGetDatum(result);
}

/**
 * timestamptz_date()
 * Convert timestamp with time zone to date data type.
 */
export function timestamptz_date(fcinfo: FunctionCallInfoBaseData): Datum {
  const timestamp: TimestampTz = DatumGetTimestamp(fcinfo.args[0].value);
  let result: DateADT = 0;
  result = timestamptz2date_safe(timestamp, fcinfo.context);
  if (fcinfo.context !== null && fcinfo.context.type === T_ErrorSaveContext && (fcinfo.context as any as ErrorSaveContext).error_occurred) {
    fcinfo.isnull = true;
    return 0;
  }
  return DateADTGetDatum(result);
}

/**
 * Convert timestamptz to date.
 *
 * If the timestamp falls out of the valid range for the date type, error
 * handling proceeds based on escontext.
 *
 * If escontext is NULL, we throw an out-of-range error (hard error).
 * If escontext is not NULL, we return NOBEGIN or NOEND for lower bound or
 * upper bound overflow, respectively, and record a soft error.
 *
 * Note: given the ranges of the types, overflow is only possible at
 * the lower bound of the range, but we don't assume that in this code.
 */
export function timestamptz2date_safe(timestamp: TimestampTz, escontext: Node): DateADT {
  let result: DateADT = 0;
  const tt = new pg_tm();
  const tm: pg_tm = tt;
  const fsec = [0];
  const tz = [0];
  if (timestamp === -9223372036854775808n) {
    result = -2147483648;
  } else if (timestamp === 9223372036854775807n) {
    result = 2147483647;
  } else {
    if (timestamp2tm(timestamp, tz, tm, fsec, null, null) !== 0) {
      if (timestamp < 0n) {
        result = -2147483648;
      } else {
        result = 2147483647; // not actually reachable
      }
      errsave(escontext, $c, 1458, 'timestamptz2date_safe')?.(errcode(134217858), errmsg("timestamp out of range"));
      return result;
    }
    result = date2j(tm.tm_year, tm.tm_mon, tm.tm_mday) - POSTGRES_EPOCH_JDATE;
  }
  return result;
}

/** Time ADT */
export function time_in(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: Ptr = DatumGetCString(fcinfo.args[0].value);
  const typmod: number = DatumGetInt32(fcinfo.args[2].value);
  const escontext: Node = fcinfo.context;
  const result = [0n];
  const fsec = [0];
  const tt = new pg_tm();
  const tm: pg_tm = tt;
  const tz = [0];
  const nf = [0];
  let dterr: number = 0;
  const dtype = [0];
  const ftype = numbers(Int32Array, 25);
  const field: Arr<Ptr> = newArray(25, null);
  const workbuf = newBytes(129);
  dterr = ParseDateTime(str, workbuf, 129, field, ftype, MAXDATEFIELDS, nf);
  const extra = new DateTimeErrorExtra();
  if (dterr === 0) {
    dterr = DecodeTimeOnly(field, ftype, nf[0], dtype, tm, fsec, tz, extra);
  }
  if (dterr !== 0) {
    DateTimeParseError(dterr, extra, str, $("time"), escontext);
    fcinfo.isnull = true;
    return 0;
  }
  tm2time(tm, fsec[0], result);
  AdjustTimeForTypmod(result, typmod);
  return TimeADTGetDatum(result[0]);
}

/**
 * tm2time()
 * Convert a tm structure to a time data type.
 */
export function tm2time(tm: pg_tm, fsec: fsec_t, result: Arr<TimeADT>): number {
  result[0] = BigInt(((tm.tm_hour * MINS_PER_HOUR + tm.tm_min) * SECS_PER_MINUTE + tm.tm_sec) * USECS_PER_SEC + fsec);
  return 0;
}

/**
 * time_overflows()
 * Check to see if a broken-down time-of-day is out of range.
 */
export function time_overflows(hour: number, min: number, sec: number, fsec: fsec_t): boolean {
  // Range-check the fields individually.
  if (hour < 0 || hour > HOURS_PER_DAY || min < 0 || min >= MINS_PER_HOUR || sec < 0 || sec > SECS_PER_MINUTE || fsec < 0 || fsec > USECS_PER_SEC) {
    return true;
  }
  // Because we allow, eg, hour = 24 or sec = 60, we must check separately
  // that the total time value doesn't exceed 24:00:00.
  if (((hour * MINS_PER_HOUR + min) * SECS_PER_MINUTE + sec) * USECS_PER_SEC + fsec > USECS_PER_DAY) {
    return true;
  }
  return false;
}

/**
 * float_time_overflows()
 * Same, when we have seconds + fractional seconds as one "double" value.
 */
export function float_time_overflows(hour: number, min: number, sec: number): boolean {
  // Range-check the fields individually.
  if (hour < 0 || hour > HOURS_PER_DAY || min < 0 || min >= MINS_PER_HOUR) {
    return true;
  }
  // "sec", being double, requires extra care.  Cope with NaN, and round off
  // before applying the range check to avoid unexpected errors due to
  // imprecise input.  (We assume rint() behaves sanely with infinities.)
  if (Number.isNaN(sec)) {
    return true;
  }
  sec = rint(sec * USECS_PER_SEC);
  if (sec < 0 || sec > SECS_PER_MINUTE * USECS_PER_SEC) {
    return true;
  }
  // Because we allow, eg, hour = 24 or sec = 60, we must check separately
  // that the total time value doesn't exceed 24:00:00.  This must match the
  // way that callers will convert the fields to a time.
  if (BigInt.asIntN(64, BigInt((hour * MINS_PER_HOUR + min) * SECS_PER_MINUTE * USECS_PER_SEC) + BigInt(Math.trunc(sec))) > 86400000000n) {
    return true;
  }
  return false;
}

/**
 * time2tm()
 * Convert time data type to POSIX time structure.
 *
 * Note that only the hour/min/sec/fractional-sec fields are filled in.
 */
export function time2tm(time: TimeADT, tm: pg_tm, fsec: Arr<fsec_t>): number {
  tm.tm_hour = Number(BigInt.asIntN(32, time / 3600000000n));
  time = BigInt.asIntN(64, time - BigInt(tm.tm_hour * USECS_PER_HOUR));
  tm.tm_min = Number(BigInt.asIntN(32, time / 60000000n));
  time = BigInt.asIntN(64, time - BigInt(tm.tm_min * USECS_PER_MINUTE));
  tm.tm_sec = Number(BigInt.asIntN(32, time / 1000000n));
  time = BigInt.asIntN(64, time - BigInt(tm.tm_sec * USECS_PER_SEC));
  fsec[0] = Number(BigInt.asIntN(32, time));
  return 0;
}

export function time_out(fcinfo: FunctionCallInfoBaseData): Datum {
  const time: TimeADT = DatumGetTimeADT(fcinfo.args[0].value);
  let result: Ptr = null;
  const tt = new pg_tm();
  const tm: pg_tm = tt;
  const fsec = [0];
  time2tm(time, tm, fsec);
  const buf = newBytes(129);
  EncodeTimeOnly(tm, fsec[0], false, 0, DateStyle, buf);
  result = pstrdup(buf);
  return CStringGetDatum(result);
}

/** time_recv      - converts external binary format to time */
export function time_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  const typmod: number = DatumGetInt32(fcinfo.args[2].value);
  const result = [0n];
  result[0] = pq_getmsgint64(buf);
  if (result[0] < 0n || result[0] > 86400000000n) {
    throw ereport(21, $c, 1639, 'time_recv')(errcode(134217858), errmsg("time out of range"));
  }
  AdjustTimeForTypmod(result, typmod);
  return TimeADTGetDatum(result[0]);
}

/** time_send      - converts time to binary format */
export function time_send(fcinfo: FunctionCallInfoBaseData): Datum {
  const time: TimeADT = DatumGetTimeADT(fcinfo.args[0].value);
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendint64(buf, BigInt.asUintN(64, time));
  return pq_endtypsend(buf) ?? 0;
}

export function timetypmodin(fcinfo: FunctionCallInfoBaseData): Datum {
  const ta: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  return Int32GetDatum(anytime_typmodin(false, ta));
}

export function timetypmodout(fcinfo: FunctionCallInfoBaseData): Datum {
  const typmod: number = DatumGetInt32(fcinfo.args[0].value);
  return CStringGetDatum(anytime_typmodout(false, typmod));
}

/** make_time      - time constructor */
export function make_time(fcinfo: FunctionCallInfoBaseData): Datum {
  const tm_hour: number = DatumGetInt32(fcinfo.args[0].value);
  const tm_min: number = DatumGetInt32(fcinfo.args[1].value);
  const sec: number = DatumGetFloat8(fcinfo.args[2].value);
  let time: TimeADT = 0n;
  // Check for time overflow
  if (float_time_overflows(tm_hour, tm_min, sec)) {
    throw ereport(21, $c, 1691, 'make_time')(errcode(134217858), errmsg("time field value out of range: %d:%02d:%02g", tm_hour, tm_min, sec));
  }
  // This should match tm2time
  time = BigInt.asIntN(64, BigInt((tm_hour * MINS_PER_HOUR + tm_min) * SECS_PER_MINUTE * USECS_PER_SEC) + BigInt(Math.trunc(rint(sec * USECS_PER_SEC))));
  return TimeADTGetDatum(time);
}

/**
 * time_support()
 *
 * Planner support function for the time_scale() and timetz_scale()
 * length coercion functions (we need not distinguish them here).
 */
export function time_support(fcinfo: FunctionCallInfoBaseData): Datum {
  const rawreq: Node = DatumGetPointer(fcinfo.args[0].value);
  let ret: Node = null;
  if (rawreq.type === T_SupportRequestSimplify) {
    const req: SupportRequestSimplify = rawreq as any as SupportRequestSimplify;
    ret = TemporalSimplify(MAX_TIME_PRECISION, req.fcall as any as Node);
  }
  return ret ?? 0;
}

/**
 * time_scale()
 * Adjust time type for specified scale factor.
 * Used by PostgreSQL type system to stuff columns.
 */
export function time_scale(fcinfo: FunctionCallInfoBaseData): Datum {
  const time: TimeADT = DatumGetTimeADT(fcinfo.args[0].value);
  const typmod: number = DatumGetInt32(fcinfo.args[1].value);
  const result = [0n];
  result[0] = time;
  AdjustTimeForTypmod(result, typmod);
  return TimeADTGetDatum(result[0]);
}

/**
 * AdjustTimeForTypmod()
 * Force the precision of the time value to a specified value.
 * Uses *exactly* the same code as in AdjustTimestampForTypmod()
 * but we make a separate copy because those types do not
 * have a fundamental tie together but rather a coincidence of
 * implementation. - thomas
 */
let AdjustTimeForTypmod$TimeScales: Arr<bigint> = new BigInt64Array([1000000n, 100000n, 10000n, 1000n, 100n, 10n, 1n]);
let AdjustTimeForTypmod$TimeOffsets: Arr<bigint> = new BigInt64Array([500000n, 50000n, 5000n, 500n, 50n, 5n, 0n]);

export function AdjustTimeForTypmod(time: Arr<TimeADT>, typmod: number): void {
  if (typmod >= 0 && typmod <= MAX_TIME_PRECISION) {
    if (time[0] >= 0n) {
      time[0] = BigInt.asIntN(64, BigInt.asIntN(64, time[0] + AdjustTimeForTypmod$TimeOffsets[typmod]) / AdjustTimeForTypmod$TimeScales[typmod] * AdjustTimeForTypmod$TimeScales[typmod]);
    } else {
      time[0] = BigInt.asIntN(64, -BigInt.asIntN(64, BigInt.asIntN(64, BigInt.asIntN(64, -time[0]) + AdjustTimeForTypmod$TimeOffsets[typmod]) / AdjustTimeForTypmod$TimeScales[typmod] * AdjustTimeForTypmod$TimeScales[typmod]));
    }
  }
}

export function time_eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const time1: TimeADT = DatumGetTimeADT(fcinfo.args[0].value);
  const time2: TimeADT = DatumGetTimeADT(fcinfo.args[1].value);
  return BoolGetDatum(time1 === time2);
}

export function time_ne(fcinfo: FunctionCallInfoBaseData): Datum {
  const time1: TimeADT = DatumGetTimeADT(fcinfo.args[0].value);
  const time2: TimeADT = DatumGetTimeADT(fcinfo.args[1].value);
  return BoolGetDatum(time1 !== time2);
}

export function time_lt(fcinfo: FunctionCallInfoBaseData): Datum {
  const time1: TimeADT = DatumGetTimeADT(fcinfo.args[0].value);
  const time2: TimeADT = DatumGetTimeADT(fcinfo.args[1].value);
  return BoolGetDatum(time1 < time2);
}

export function time_le(fcinfo: FunctionCallInfoBaseData): Datum {
  const time1: TimeADT = DatumGetTimeADT(fcinfo.args[0].value);
  const time2: TimeADT = DatumGetTimeADT(fcinfo.args[1].value);
  return BoolGetDatum(time1 <= time2);
}

export function time_gt(fcinfo: FunctionCallInfoBaseData): Datum {
  const time1: TimeADT = DatumGetTimeADT(fcinfo.args[0].value);
  const time2: TimeADT = DatumGetTimeADT(fcinfo.args[1].value);
  return BoolGetDatum(time1 > time2);
}

export function time_ge(fcinfo: FunctionCallInfoBaseData): Datum {
  const time1: TimeADT = DatumGetTimeADT(fcinfo.args[0].value);
  const time2: TimeADT = DatumGetTimeADT(fcinfo.args[1].value);
  return BoolGetDatum(time1 >= time2);
}

export function time_cmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const time1: TimeADT = DatumGetTimeADT(fcinfo.args[0].value);
  const time2: TimeADT = DatumGetTimeADT(fcinfo.args[1].value);
  if (time1 < time2) {
    return Int32GetDatum(-1);
  }
  if (time1 > time2) {
    return Int32GetDatum(1);
  }
  return Int32GetDatum(0);
}

export function time_hash(fcinfo: FunctionCallInfoBaseData): Datum {
  return hashint8(fcinfo);
}

export function time_hash_extended(fcinfo: FunctionCallInfoBaseData): Datum {
  return hashint8extended(fcinfo);
}

export function time_larger(fcinfo: FunctionCallInfoBaseData): Datum {
  const time1: TimeADT = DatumGetTimeADT(fcinfo.args[0].value);
  const time2: TimeADT = DatumGetTimeADT(fcinfo.args[1].value);
  return TimeADTGetDatum(time1 > time2 ? time1 : time2);
}

export function time_smaller(fcinfo: FunctionCallInfoBaseData): Datum {
  const time1: TimeADT = DatumGetTimeADT(fcinfo.args[0].value);
  const time2: TimeADT = DatumGetTimeADT(fcinfo.args[1].value);
  return TimeADTGetDatum(time1 < time2 ? time1 : time2);
}

/**
 * overlaps_time() --- implements the SQL OVERLAPS operator.
 *
 * Algorithm is per SQL spec.  This is much harder than you'd think
 * because the spec requires us to deliver a non-null answer in some cases
 * where some of the inputs are null.
 */
export function overlaps_time(fcinfo: FunctionCallInfoBaseData): Datum {
  // The arguments are TimeADT, but we leave them as generic Datums to avoid
  // dereferencing nulls (TimeADT is pass-by-reference!)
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
    if (DatumGetTimeADT(ts1) > DatumGetTimeADT(te1)) {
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
    if (DatumGetTimeADT(ts2) > DatumGetTimeADT(te2)) {
      const tt: Datum = ts2;
      ts2 = te2;
      te2 = tt;
    }
  }
  // At this point neither ts1 nor ts2 is null, so we can consider three
  // cases: ts1 > ts2, ts1 < ts2, ts1 = ts2
  if (DatumGetTimeADT(ts1) > DatumGetTimeADT(ts2)) {
    // This case is ts1 < te2 OR te1 < te2, which may look redundant but
    // in the presence of nulls it's not quite completely so.
    if (te2IsNull) {
      fcinfo.isnull = true;
      return 0;
    }
    if (DatumGetTimeADT(ts1) < DatumGetTimeADT(te2)) {
      return BoolGetDatum(true);
    }
    if (te1IsNull) {
      fcinfo.isnull = true;
      return 0;
    }
    // If te1 is not null then we had ts1 <= te1 above, and we just found
    // ts1 >= te2, hence te1 >= te2.
    return BoolGetDatum(false);
  } else if (DatumGetTimeADT(ts1) < DatumGetTimeADT(ts2)) {
    // This case is ts2 < te1 OR te2 < te1
    if (te1IsNull) {
      fcinfo.isnull = true;
      return 0;
    }
    if (DatumGetTimeADT(ts2) < DatumGetTimeADT(te1)) {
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
    // rather silly way of saying "true if both are nonnull, else null".
    if (te1IsNull || te2IsNull) {
      fcinfo.isnull = true;
      return 0;
    }
    return BoolGetDatum(true);
  }
}

/**
 * timestamp_time()
 * Convert timestamp to time data type.
 */
export function timestamp_time(fcinfo: FunctionCallInfoBaseData): Datum {
  const timestamp: Timestamp = DatumGetTimestamp(fcinfo.args[0].value);
  let result: TimeADT = 0n;
  const tt = new pg_tm();
  const tm: pg_tm = tt;
  const fsec = [0];
  if (timestamp === -9223372036854775808n || timestamp === 9223372036854775807n) {
    fcinfo.isnull = true;
    return 0;
  }
  if (timestamp2tm(timestamp, null, tm, fsec, null, null) !== 0) {
    errsave(fcinfo.context, $c, 2027, 'timestamp_time')?.(errcode(134217858), errmsg("timestamp out of range"));
    return 0;
  }
  // Could also do this with time = (timestamp / USECS_PER_DAY *
  // USECS_PER_DAY) - timestamp;
  result = BigInt(((tm.tm_hour * MINS_PER_HOUR + tm.tm_min) * SECS_PER_MINUTE + tm.tm_sec) * USECS_PER_SEC + fsec[0]);
  return TimeADTGetDatum(result);
}

/**
 * timestamptz_time()
 * Convert timestamptz to time data type.
 */
export function timestamptz_time(fcinfo: FunctionCallInfoBaseData): Datum {
  const timestamp: TimestampTz = DatumGetTimestamp(fcinfo.args[0].value);
  let result: TimeADT = 0n;
  const tt = new pg_tm();
  const tm: pg_tm = tt;
  const tz = [0];
  const fsec = [0];
  if (timestamp === -9223372036854775808n || timestamp === 9223372036854775807n) {
    fcinfo.isnull = true;
    return 0;
  }
  if (timestamp2tm(timestamp, tz, tm, fsec, null, null) !== 0) {
    errsave(fcinfo.context, $c, 2059, 'timestamptz_time')?.(errcode(134217858), errmsg("timestamp out of range"));
    return 0;
  }
  // Could also do this with time = (timestamp / USECS_PER_DAY *
  // USECS_PER_DAY) - timestamp;
  result = BigInt(((tm.tm_hour * MINS_PER_HOUR + tm.tm_min) * SECS_PER_MINUTE + tm.tm_sec) * USECS_PER_SEC + fsec[0]);
  return TimeADTGetDatum(result);
}

/**
 * datetime_timestamp()
 * Convert date and time to timestamp data type.
 */
export function datetime_timestamp(fcinfo: FunctionCallInfoBaseData): Datum {
  const date: DateADT = DatumGetDateADT(fcinfo.args[0].value);
  const time: TimeADT = DatumGetTimeADT(fcinfo.args[1].value);
  let result: Timestamp = 0n;
  result = date2timestamp(date);
  if (!(result === -9223372036854775808n || result === 9223372036854775807n)) {
    result = BigInt.asIntN(64, result + time);
    if (!(-211813488000000000n <= result && result < 9223371331200000000n)) {
      throw ereport(21, $c, 2089, 'datetime_timestamp')(errcode(134217858), errmsg("timestamp out of range"));
    }
  }
  return TimestampGetDatum(result);
}

/**
 * time_interval()
 * Convert time to interval data type.
 */
export function time_interval(fcinfo: FunctionCallInfoBaseData): Datum {
  const time: TimeADT = DatumGetTimeADT(fcinfo.args[0].value);
  let result: Interval = null;
  result = Interval.palloc();
  result.time = time;
  result.day = 0;
  result.month = 0;
  return IntervalPGetDatum(result);
}

/**
 * interval_time()
 * Convert interval to time data type.
 *
 * This is defined as producing the fractional-day portion of the interval.
 * Therefore, we can just ignore the months field.  It is not real clear
 * what to do with negative intervals, but we choose to subtract the floor,
 * so that, say, '-2 hours' becomes '22:00:00'.
 */
export function interval_time(fcinfo: FunctionCallInfoBaseData): Datum {
  const span: Interval = DatumGetIntervalP(fcinfo.args[0].value);
  let result: TimeADT = 0n;
  if (span.month === -2147483648 && span.day === -2147483648 && span.time === -9223372036854775808n || span.month === 2147483647 && span.day === 2147483647 && span.time === 9223372036854775807n) {
    errsave(fcinfo.context, $c, 2132, 'interval_time')?.(errcode(134217858), errmsg("cannot convert infinite interval to time"));
    return 0;
  }
  result = span.time % 86400000000n;
  if (result < 0n) {
    result = BigInt.asIntN(64, result + 86400000000n);
  }
  return TimeADTGetDatum(result);
}

/**
 * time_mi_time()
 * Subtract two times to produce an interval.
 */
export function time_mi_time(fcinfo: FunctionCallInfoBaseData): Datum {
  const time1: TimeADT = DatumGetTimeADT(fcinfo.args[0].value);
  const time2: TimeADT = DatumGetTimeADT(fcinfo.args[1].value);
  let result: Interval = null;
  result = Interval.palloc();
  result.month = 0;
  result.day = 0;
  result.time = BigInt.asIntN(64, time1 - time2);
  return IntervalPGetDatum(result);
}

/**
 * time_pl_interval()
 * Add interval to time.
 */
export function time_pl_interval(fcinfo: FunctionCallInfoBaseData): Datum {
  const time: TimeADT = DatumGetTimeADT(fcinfo.args[0].value);
  const span: Interval = DatumGetIntervalP(fcinfo.args[1].value);
  let result: TimeADT = 0n;
  if (span.month === -2147483648 && span.day === -2147483648 && span.time === -9223372036854775808n || span.month === 2147483647 && span.day === 2147483647 && span.time === 9223372036854775807n) {
    throw ereport(21, $c, 2175, 'time_pl_interval')(errcode(134217858), errmsg("cannot add infinite interval to time"));
  }
  result = BigInt.asIntN(64, time + span.time);
  result = BigInt.asIntN(64, result - BigInt.asIntN(64, result / 86400000000n * 86400000000n));
  if (result < 0n) {
    result = BigInt.asIntN(64, result + 86400000000n);
  }
  return TimeADTGetDatum(result);
}

/**
 * time_mi_interval()
 * Subtract interval from time.
 */
export function time_mi_interval(fcinfo: FunctionCallInfoBaseData): Datum {
  const time: TimeADT = DatumGetTimeADT(fcinfo.args[0].value);
  const span: Interval = DatumGetIntervalP(fcinfo.args[1].value);
  let result: TimeADT = 0n;
  if (span.month === -2147483648 && span.day === -2147483648 && span.time === -9223372036854775808n || span.month === 2147483647 && span.day === 2147483647 && span.time === 9223372036854775807n) {
    throw ereport(21, $c, 2199, 'time_mi_interval')(errcode(134217858), errmsg("cannot subtract infinite interval from time"));
  }
  result = BigInt.asIntN(64, time - span.time);
  result = BigInt.asIntN(64, result - BigInt.asIntN(64, result / 86400000000n * 86400000000n));
  if (result < 0n) {
    result = BigInt.asIntN(64, result + 86400000000n);
  }
  return TimeADTGetDatum(result);
}

/** in_range support function for time. */
export function in_range_time_interval(fcinfo: FunctionCallInfoBaseData): Datum {
  let $b: bigint;
  const val: TimeADT = DatumGetTimeADT(fcinfo.args[0].value);
  const base: TimeADT = DatumGetTimeADT(fcinfo.args[1].value);
  const offset: Interval = DatumGetIntervalP(fcinfo.args[2].value);
  const sub: boolean = DatumGetBool(fcinfo.args[3].value);
  const less: boolean = DatumGetBool(fcinfo.args[4].value);
  let sum: TimeADT = 0n;
  // Like time_pl_interval/time_mi_interval, we disregard the month and day
  // fields of the offset.  So our test for negative should too.  This also
  // catches -infinity, so we only need worry about +infinity below.
  if (offset.time < 0n) {
    throw ereport(21, $c, 2230, 'in_range_time_interval')(errcode(50593922), errmsg("invalid preceding or following size in window function"));
  }
  // We can't use time_pl_interval/time_mi_interval here, because their
  // wraparound behavior would give wrong (or at least undesirable) answers.
  // Fortunately the equivalent non-wrapping behavior is trivial, except
  // that adding an infinite (or very large) interval might cause integer
  // overflow.  Subtraction cannot overflow here.
  if (sub) {
    sum = BigInt.asIntN(64, base - offset.time);
  } else if (($b = base + offset.time) !== (sum = BigInt.asIntN(64, $b))) {
    return BoolGetDatum(less);
  }
  if (less) {
    return BoolGetDatum(val <= sum);
  } else {
    return BoolGetDatum(val >= sum);
  }
}

/**
 * time_part() and extract_time()
 * Extract specified field from time type.
 */
export function time_part_common(fcinfo: FunctionCallInfoBaseData, retnumeric: boolean): Datum {
  const units: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const time: TimeADT = DatumGetTimeADT(fcinfo.args[1].value);
  let intresult: bigint = 0n;
  let type: number = 0;
  const val = [0];
  let lowunits: Ptr = null;
  lowunits = downcase_truncate_identifier(VARDATA_ANY(units), VARSIZE_ANY_EXHDR(units) | 0, false);
  type = DecodeUnits(0, lowunits, val);
  if (type === UNKNOWN_FIELD) {
    type = DecodeSpecial(0, lowunits, val);
  }
  if (type === UNITS) {
    const fsec = [0];
    const tt = new pg_tm();
    const tm: pg_tm = tt;
    time2tm(time, tm, fsec);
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
      case DTK_TZ:
      case DTK_TZ_MINUTE:
      case DTK_TZ_HOUR:
      case DTK_DAY:
      case DTK_MONTH:
      case DTK_QUARTER:
      case DTK_YEAR:
      case DTK_DECADE:
      case DTK_CENTURY:
      case DTK_MILLENNIUM:
      case DTK_ISOYEAR:
      default:
        throw ereport(21, $c, 2331, 'time_part_common')(errcode(1088), errmsg("unit \"%s\" not supported for type %s", lowunits, format_type_be(1083)));
        intresult = 0n;
    }
  } else if (type === RESERV && val[0] === DTK_EPOCH) {
    if (retnumeric) {
      return NumericGetDatum(int64_div_fast_to_numeric(time, 6));
    } else {
      return Float8GetDatum(Number(time) / 1000000);
    }
  } else {
    throw ereport(21, $c, 2347, 'time_part_common')(errcode(50856066), errmsg("unit \"%s\" not recognized for type %s", lowunits, format_type_be(1083)));
    intresult = 0n;
  }
  if (retnumeric) {
    return NumericGetDatum(int64_to_numeric(intresult));
  } else {
    return Float8GetDatum(Number(intresult));
  }
}

export function time_part(fcinfo: FunctionCallInfoBaseData): Datum {
  return time_part_common(fcinfo, false);
}

export function extract_time(fcinfo: FunctionCallInfoBaseData): Datum {
  return time_part_common(fcinfo, true);
}

// Time With Time Zone ADT

/**
 * tm2timetz()
 * Convert a tm structure to a time data type.
 */
export function tm2timetz(tm: pg_tm, fsec: fsec_t, tz: number, result: TimeTzADT): number {
  result.time = BigInt(((tm.tm_hour * MINS_PER_HOUR + tm.tm_min) * SECS_PER_MINUTE + tm.tm_sec) * USECS_PER_SEC + fsec);
  result.zone = tz;
  return 0;
}

export function timetz_in(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: Ptr = DatumGetCString(fcinfo.args[0].value);
  const typmod: number = DatumGetInt32(fcinfo.args[2].value);
  const escontext: Node = fcinfo.context;
  let result: TimeTzADT = null;
  const fsec = [0];
  const tt = new pg_tm();
  const tm: pg_tm = tt;
  const tz = [0];
  const nf = [0];
  let dterr: number = 0;
  const dtype = [0];
  const ftype = numbers(Int32Array, 25);
  const field: Arr<Ptr> = newArray(25, null);
  const workbuf = newBytes(129);
  dterr = ParseDateTime(str, workbuf, 129, field, ftype, MAXDATEFIELDS, nf);
  const extra = new DateTimeErrorExtra();
  if (dterr === 0) {
    dterr = DecodeTimeOnly(field, ftype, nf[0], dtype, tm, fsec, tz, extra);
  }
  if (dterr !== 0) {
    DateTimeParseError(dterr, extra, str, $("time with time zone"), escontext);
    fcinfo.isnull = true;
    return 0;
  }
  result = TimeTzADT.palloc();
  tm2timetz(tm, fsec[0], tz[0], result);
  AdjustTimeForTypmod(refAt(result, 0, "i64"), typmod);
  return TimeTzADTPGetDatum(result);
}

export function timetz_out(fcinfo: FunctionCallInfoBaseData): Datum {
  const time: TimeTzADT = DatumGetTimeTzADTP(fcinfo.args[0].value);
  let result: Ptr = null;
  const tt = new pg_tm();
  const tm: pg_tm = tt;
  const fsec = [0];
  const tz = [0];
  timetz2tm(time, tm, fsec, tz);
  const buf = newBytes(129);
  EncodeTimeOnly(tm, fsec[0], true, tz[0], DateStyle, buf);
  result = pstrdup(buf);
  return CStringGetDatum(result);
}

/** timetz_recv      - converts external binary format to timetz */
export function timetz_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  const typmod: number = DatumGetInt32(fcinfo.args[2].value);
  let result: TimeTzADT = null;
  result = TimeTzADT.palloc();
  result.time = pq_getmsgint64(buf);
  if (result.time < 0n || result.time > 86400000000n) {
    throw ereport(21, $c, 2469, 'timetz_recv')(errcode(134217858), errmsg("time out of range"));
  }
  result.zone = pq_getmsgint(buf, 4) | 0;
  // Check for sane GMT displacement; see notes in datatype/timestamp.h
  if (result.zone <= -TZDISP_LIMIT || result.zone >= TZDISP_LIMIT) {
    throw ereport(21, $c, 2477, 'timetz_recv')(errcode(150995074), errmsg("time zone displacement out of range"));
  }
  AdjustTimeForTypmod(refAt(result, 0, "i64"), typmod);
  return TimeTzADTPGetDatum(result);
}

/** timetz_send      - converts timetz to binary format */
export function timetz_send(fcinfo: FunctionCallInfoBaseData): Datum {
  const time: TimeTzADT = DatumGetTimeTzADTP(fcinfo.args[0].value);
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendint64(buf, BigInt.asUintN(64, time.time));
  pq_sendint32(buf, time.zone >>> 0);
  return pq_endtypsend(buf) ?? 0;
}

export function timetztypmodin(fcinfo: FunctionCallInfoBaseData): Datum {
  const ta: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  return Int32GetDatum(anytime_typmodin(true, ta));
}

export function timetztypmodout(fcinfo: FunctionCallInfoBaseData): Datum {
  const typmod: number = DatumGetInt32(fcinfo.args[0].value);
  return CStringGetDatum(anytime_typmodout(true, typmod));
}

/**
 * timetz2tm()
 * Convert TIME WITH TIME ZONE data type to POSIX time structure.
 */
export function timetz2tm(time: TimeTzADT, tm: pg_tm, fsec: Arr<fsec_t>, tzp: Arr<number>): number {
  let trem: TimeOffset = time.time;
  tm.tm_hour = Number(BigInt.asIntN(32, trem / 3600000000n));
  trem = BigInt.asIntN(64, trem - BigInt(tm.tm_hour * USECS_PER_HOUR));
  tm.tm_min = Number(BigInt.asIntN(32, trem / 60000000n));
  trem = BigInt.asIntN(64, trem - BigInt(tm.tm_min * USECS_PER_MINUTE));
  tm.tm_sec = Number(BigInt.asIntN(32, trem / 1000000n));
  fsec[0] = Number(BigInt.asIntN(32, BigInt.asIntN(64, trem - BigInt(tm.tm_sec * USECS_PER_SEC))));
  if (tzp !== null) {
    tzp[0] = time.zone;
  }
  return 0;
}

/**
 * timetz_scale()
 * Adjust time type for specified scale factor.
 * Used by PostgreSQL type system to stuff columns.
 */
export function timetz_scale(fcinfo: FunctionCallInfoBaseData): Datum {
  const time: TimeTzADT = DatumGetTimeTzADTP(fcinfo.args[0].value);
  const typmod: number = DatumGetInt32(fcinfo.args[1].value);
  let result: TimeTzADT = null;
  result = TimeTzADT.palloc();
  result.time = time.time;
  result.zone = time.zone;
  AdjustTimeForTypmod(refAt(result, 0, "i64"), typmod);
  return TimeTzADTPGetDatum(result);
}

export function timetz_cmp_internal(time1: TimeTzADT, time2: TimeTzADT): number {
  let t1: TimeOffset = 0n;
  let t2: TimeOffset = 0n;
  // Primary sort is by true (GMT-equivalent) time
  t1 = BigInt.asIntN(64, time1.time + BigInt(time1.zone * USECS_PER_SEC));
  t2 = BigInt.asIntN(64, time2.time + BigInt(time2.zone * USECS_PER_SEC));
  if (t1 > t2) {
    return 1;
  }
  if (t1 < t2) {
    return -1;
  }
  // If same GMT time, sort by timezone; we only want to say that two
  // timetz's are equal if both the time and zone parts are equal.
  if (time1.zone > time2.zone) {
    return 1;
  }
  if (time1.zone < time2.zone) {
    return -1;
  }
  return 0;
}

export function timetz_eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const time1: TimeTzADT = DatumGetTimeTzADTP(fcinfo.args[0].value);
  const time2: TimeTzADT = DatumGetTimeTzADTP(fcinfo.args[1].value);
  return BoolGetDatum(timetz_cmp_internal(time1, time2) === 0);
}

export function timetz_ne(fcinfo: FunctionCallInfoBaseData): Datum {
  const time1: TimeTzADT = DatumGetTimeTzADTP(fcinfo.args[0].value);
  const time2: TimeTzADT = DatumGetTimeTzADTP(fcinfo.args[1].value);
  return BoolGetDatum(timetz_cmp_internal(time1, time2) !== 0);
}

export function timetz_lt(fcinfo: FunctionCallInfoBaseData): Datum {
  const time1: TimeTzADT = DatumGetTimeTzADTP(fcinfo.args[0].value);
  const time2: TimeTzADT = DatumGetTimeTzADTP(fcinfo.args[1].value);
  return BoolGetDatum(timetz_cmp_internal(time1, time2) < 0);
}

export function timetz_le(fcinfo: FunctionCallInfoBaseData): Datum {
  const time1: TimeTzADT = DatumGetTimeTzADTP(fcinfo.args[0].value);
  const time2: TimeTzADT = DatumGetTimeTzADTP(fcinfo.args[1].value);
  return BoolGetDatum(timetz_cmp_internal(time1, time2) <= 0);
}

export function timetz_gt(fcinfo: FunctionCallInfoBaseData): Datum {
  const time1: TimeTzADT = DatumGetTimeTzADTP(fcinfo.args[0].value);
  const time2: TimeTzADT = DatumGetTimeTzADTP(fcinfo.args[1].value);
  return BoolGetDatum(timetz_cmp_internal(time1, time2) > 0);
}

export function timetz_ge(fcinfo: FunctionCallInfoBaseData): Datum {
  const time1: TimeTzADT = DatumGetTimeTzADTP(fcinfo.args[0].value);
  const time2: TimeTzADT = DatumGetTimeTzADTP(fcinfo.args[1].value);
  return BoolGetDatum(timetz_cmp_internal(time1, time2) >= 0);
}

export function timetz_cmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const time1: TimeTzADT = DatumGetTimeTzADTP(fcinfo.args[0].value);
  const time2: TimeTzADT = DatumGetTimeTzADTP(fcinfo.args[1].value);
  return Int32GetDatum(timetz_cmp_internal(time1, time2));
}

export function timetz_hash(fcinfo: FunctionCallInfoBaseData): Datum {
  const key: TimeTzADT = DatumGetTimeTzADTP(fcinfo.args[0].value);
  let thash: number = 0;
  // To avoid any problems with padding bytes in the struct, we figure the
  // field hashes separately and XOR them.
  thash = DatumGetUInt32(DirectFunctionCall1Coll(hashint8, 0, Int64GetDatum(key.time)));
  thash = (thash ^ DatumGetUInt32(hash_uint32(key.zone >>> 0))) >>> 0;
  return UInt32GetDatum(thash);
}

export function timetz_hash_extended(fcinfo: FunctionCallInfoBaseData): Datum {
  const key: TimeTzADT = DatumGetTimeTzADTP(fcinfo.args[0].value);
  const seed: Datum = fcinfo.args[1].value;
  let thash: bigint = 0n;
  // Same approach as timetz_hash
  thash = DatumGetUInt64(DirectFunctionCall2Coll(hashint8extended, 0, Int64GetDatum(key.time), seed));
  thash = thash ^ DatumGetUInt64(hash_uint32_extended(key.zone >>> 0, BigInt.asUintN(64, DatumGetInt64(seed))));
  return UInt64GetDatum(thash);
}

export function timetz_larger(fcinfo: FunctionCallInfoBaseData): Datum {
  const time1: TimeTzADT = DatumGetTimeTzADTP(fcinfo.args[0].value);
  const time2: TimeTzADT = DatumGetTimeTzADTP(fcinfo.args[1].value);
  let result: TimeTzADT = null;
  if (timetz_cmp_internal(time1, time2) > 0) {
    result = time1;
  } else {
    result = time2;
  }
  return TimeTzADTPGetDatum(result);
}

export function timetz_smaller(fcinfo: FunctionCallInfoBaseData): Datum {
  const time1: TimeTzADT = DatumGetTimeTzADTP(fcinfo.args[0].value);
  const time2: TimeTzADT = DatumGetTimeTzADTP(fcinfo.args[1].value);
  let result: TimeTzADT = null;
  if (timetz_cmp_internal(time1, time2) < 0) {
    result = time1;
  } else {
    result = time2;
  }
  return TimeTzADTPGetDatum(result);
}

/**
 * timetz_pl_interval()
 * Add interval to timetz.
 */
export function timetz_pl_interval(fcinfo: FunctionCallInfoBaseData): Datum {
  const time: TimeTzADT = DatumGetTimeTzADTP(fcinfo.args[0].value);
  const span: Interval = DatumGetIntervalP(fcinfo.args[1].value);
  let result: TimeTzADT = null;
  if (span.month === -2147483648 && span.day === -2147483648 && span.time === -9223372036854775808n || span.month === 2147483647 && span.day === 2147483647 && span.time === 9223372036854775807n) {
    throw ereport(21, $c, 2725, 'timetz_pl_interval')(errcode(134217858), errmsg("cannot add infinite interval to time"));
  }
  result = TimeTzADT.palloc();
  result.time = BigInt.asIntN(64, time.time + span.time);
  result.time = BigInt.asIntN(64, result.time - BigInt.asIntN(64, result.time / 86400000000n * 86400000000n));
  if (result.time < 0n) {
    result.time = BigInt.asIntN(64, result.time + 86400000000n);
  }
  result.zone = time.zone;
  return TimeTzADTPGetDatum(result);
}

/**
 * timetz_mi_interval()
 * Subtract interval from timetz.
 */
export function timetz_mi_interval(fcinfo: FunctionCallInfoBaseData): Datum {
  const time: TimeTzADT = DatumGetTimeTzADTP(fcinfo.args[0].value);
  const span: Interval = DatumGetIntervalP(fcinfo.args[1].value);
  let result: TimeTzADT = null;
  if (span.month === -2147483648 && span.day === -2147483648 && span.time === -9223372036854775808n || span.month === 2147483647 && span.day === 2147483647 && span.time === 9223372036854775807n) {
    throw ereport(21, $c, 2753, 'timetz_mi_interval')(errcode(134217858), errmsg("cannot subtract infinite interval from time"));
  }
  result = TimeTzADT.palloc();
  result.time = BigInt.asIntN(64, time.time - span.time);
  result.time = BigInt.asIntN(64, result.time - BigInt.asIntN(64, result.time / 86400000000n * 86400000000n));
  if (result.time < 0n) {
    result.time = BigInt.asIntN(64, result.time + 86400000000n);
  }
  result.zone = time.zone;
  return TimeTzADTPGetDatum(result);
}

/** in_range support function for timetz. */
export function in_range_timetz_interval(fcinfo: FunctionCallInfoBaseData): Datum {
  let $b: bigint;
  const val: TimeTzADT = DatumGetTimeTzADTP(fcinfo.args[0].value);
  const base: TimeTzADT = DatumGetTimeTzADTP(fcinfo.args[1].value);
  const offset: Interval = DatumGetIntervalP(fcinfo.args[2].value);
  const sub: boolean = DatumGetBool(fcinfo.args[3].value);
  const less: boolean = DatumGetBool(fcinfo.args[4].value);
  // Like timetz_pl_interval/timetz_mi_interval, we disregard the month and
  // day fields of the offset.  So our test for negative should too. This
  // also catches -infinity, so we only need worry about +infinity below.
  if (offset.time < 0n) {
    throw ereport(21, $c, 2788, 'in_range_timetz_interval')(errcode(50593922), errmsg("invalid preceding or following size in window function"));
  }
  const sum = TimeTzADT.alloc();
  // We can't use timetz_pl_interval/timetz_mi_interval here, because their
  // wraparound behavior would give wrong (or at least undesirable) answers.
  // Fortunately the equivalent non-wrapping behavior is trivial, except
  // that adding an infinite (or very large) interval might cause integer
  // overflow.  Subtraction cannot overflow here.
  if (sub) {
    sum.time = BigInt.asIntN(64, base.time - offset.time);
  } else if (($b = base.time + offset.time) !== (sum.time = BigInt.asIntN(64, $b))) {
    return BoolGetDatum(less);
  }
  sum.zone = base.zone;
  if (less) {
    return BoolGetDatum(timetz_cmp_internal(val, sum) <= 0);
  } else {
    return BoolGetDatum(timetz_cmp_internal(val, sum) >= 0);
  }
}

/**
 * overlaps_timetz() --- implements the SQL OVERLAPS operator.
 *
 * Algorithm is per SQL spec.  This is much harder than you'd think
 * because the spec requires us to deliver a non-null answer in some cases
 * where some of the inputs are null.
 */
export function overlaps_timetz(fcinfo: FunctionCallInfoBaseData): Datum {
  // The arguments are TimeTzADT *, but we leave them as generic Datums for
  // convenience of notation --- and to avoid dereferencing nulls.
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
    if (DatumGetBool(DirectFunctionCall2Coll(timetz_gt, 0, ts1, te1))) {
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
    if (DatumGetBool(DirectFunctionCall2Coll(timetz_gt, 0, ts2, te2))) {
      const tt: Datum = ts2;
      ts2 = te2;
      te2 = tt;
    }
  }
  // At this point neither ts1 nor ts2 is null, so we can consider three
  // cases: ts1 > ts2, ts1 < ts2, ts1 = ts2
  if (DatumGetBool(DirectFunctionCall2Coll(timetz_gt, 0, ts1, ts2))) {
    // This case is ts1 < te2 OR te1 < te2, which may look redundant but
    // in the presence of nulls it's not quite completely so.
    if (te2IsNull) {
      fcinfo.isnull = true;
      return 0;
    }
    if (DatumGetBool(DirectFunctionCall2Coll(timetz_lt, 0, ts1, te2))) {
      return BoolGetDatum(true);
    }
    if (te1IsNull) {
      fcinfo.isnull = true;
      return 0;
    }
    // If te1 is not null then we had ts1 <= te1 above, and we just found
    // ts1 >= te2, hence te1 >= te2.
    return BoolGetDatum(false);
  } else if (DatumGetBool(DirectFunctionCall2Coll(timetz_lt, 0, ts1, ts2))) {
    // This case is ts2 < te1 OR te2 < te1
    if (te1IsNull) {
      fcinfo.isnull = true;
      return 0;
    }
    if (DatumGetBool(DirectFunctionCall2Coll(timetz_lt, 0, ts2, te1))) {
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
    // rather silly way of saying "true if both are nonnull, else null".
    if (te1IsNull || te2IsNull) {
      fcinfo.isnull = true;
      return 0;
    }
    return BoolGetDatum(true);
  }
}

export function timetz_time(fcinfo: FunctionCallInfoBaseData): Datum {
  const timetz: TimeTzADT = DatumGetTimeTzADTP(fcinfo.args[0].value);
  let result: TimeADT = 0n;
  // swallow the time zone and just return the time
  result = timetz.time;
  return TimeADTGetDatum(result);
}

export function time_timetz(fcinfo: FunctionCallInfoBaseData): Datum {
  const time: TimeADT = DatumGetTimeADT(fcinfo.args[0].value);
  let result: TimeTzADT = null;
  const tt = new pg_tm();
  const tm: pg_tm = tt;
  const fsec = [0];
  let tz: number = 0;
  GetCurrentDateTime(tm);
  time2tm(time, tm, fsec);
  tz = DetermineTimeZoneOffset(tm, session_timezone);
  result = TimeTzADT.palloc();
  result.time = time;
  result.zone = tz;
  return TimeTzADTPGetDatum(result);
}

/**
 * timestamptz_timetz()
 * Convert timestamp to timetz data type.
 */
export function timestamptz_timetz(fcinfo: FunctionCallInfoBaseData): Datum {
  const timestamp: TimestampTz = DatumGetTimestamp(fcinfo.args[0].value);
  let result: TimeTzADT = null;
  const tt = new pg_tm();
  const tm: pg_tm = tt;
  const tz = [0];
  const fsec = [0];
  if (timestamp === -9223372036854775808n || timestamp === 9223372036854775807n) {
    fcinfo.isnull = true;
    return 0;
  }
  if (timestamp2tm(timestamp, tz, tm, fsec, null, null) !== 0) {
    errsave(fcinfo.context, $c, 2992, 'timestamptz_timetz')?.(errcode(134217858), errmsg("timestamp out of range"));
    return 0;
  }
  result = TimeTzADT.palloc();
  tm2timetz(tm, fsec[0], tz[0], result);
  return TimeTzADTPGetDatum(result);
}

/**
 * datetimetz_timestamptz()
 * Convert date and timetz to timestamp with time zone data type.
 * Timestamp is stored in GMT, so add the time zone
 * stored with the timetz to the result.
 * - thomas 2000-03-10
 */
export function datetimetz_timestamptz(fcinfo: FunctionCallInfoBaseData): Datum {
  const date: DateADT = DatumGetDateADT(fcinfo.args[0].value);
  const time: TimeTzADT = DatumGetTimeTzADTP(fcinfo.args[1].value);
  let result: TimestampTz = 0n;
  if (date === -2147483648) {
    result = -9223372036854775808n;
  } else if (date === 2147483647) {
    result = 9223372036854775807n;
  } else {
    // Date's range is wider than timestamp's, so check for boundaries.
    // Since dates have the same minimum values as timestamps, only upper
    // boundary need be checked for overflow.
    if (date >= TIMESTAMP_END_JULIAN - POSTGRES_EPOCH_JDATE) {
      throw ereport(21, $c, 3030, 'datetimetz_timestamptz')(errcode(134217858), errmsg("date out of range for timestamp"));
    }
    result = BigInt.asIntN(64, BigInt.asIntN(64, BigInt(date * USECS_PER_DAY) + time.time) + BigInt(time.zone * USECS_PER_SEC));
    // Since it is possible to go beyond allowed timestamptz range because
    // of time zone, check for allowed timestamp range after adding tz.
    if (!(-211813488000000000n <= result && result < 9223371331200000000n)) {
      throw ereport(21, $c, 3040, 'datetimetz_timestamptz')(errcode(134217858), errmsg("date out of range for timestamp"));
    }
  }
  return TimestampGetDatum(result);
}

/**
 * timetz_part() and extract_timetz()
 * Extract specified field from time type.
 */
export function timetz_part_common(fcinfo: FunctionCallInfoBaseData, retnumeric: boolean): Datum {
  const units: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const time: TimeTzADT = DatumGetTimeTzADTP(fcinfo.args[1].value);
  let intresult: bigint = 0n;
  let type: number = 0;
  const val = [0];
  let lowunits: Ptr = null;
  lowunits = downcase_truncate_identifier(VARDATA_ANY(units), VARSIZE_ANY_EXHDR(units) | 0, false);
  type = DecodeUnits(0, lowunits, val);
  if (type === UNKNOWN_FIELD) {
    type = DecodeSpecial(0, lowunits, val);
  }
  if (type === UNITS) {
    const tz = [0];
    const fsec = [0];
    const tt = new pg_tm();
    const tm: pg_tm = tt;
    timetz2tm(time, tm, fsec, tz);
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
      case DTK_MONTH:
      case DTK_QUARTER:
      case DTK_YEAR:
      case DTK_DECADE:
      case DTK_CENTURY:
      case DTK_MILLENNIUM:
      default:
        throw ereport(21, $c, 3136, 'timetz_part_common')(errcode(1088), errmsg("unit \"%s\" not supported for type %s", lowunits, format_type_be(1266)));
        intresult = 0n;
    }
  } else if (type === RESERV && val[0] === DTK_EPOCH) {
    if (retnumeric) {
      // ---
      // time->time / 1'000'000 + time->zone
      // = (time->time + time->zone * 1'000'000) / 1'000'000
      return NumericGetDatum(int64_div_fast_to_numeric(BigInt.asIntN(64, time.time + BigInt(time.zone * 1000000)), 6));
    } else {
      return Float8GetDatum(Number(time.time) / 1000000 + time.zone);
    }
  } else {
    throw ereport(21, $c, 3156, 'timetz_part_common')(errcode(50856066), errmsg("unit \"%s\" not recognized for type %s", lowunits, format_type_be(1266)));
    intresult = 0n;
  }
  if (retnumeric) {
    return NumericGetDatum(int64_to_numeric(intresult));
  } else {
    return Float8GetDatum(Number(intresult));
  }
}

export function timetz_part(fcinfo: FunctionCallInfoBaseData): Datum {
  return timetz_part_common(fcinfo, false);
}

export function extract_timetz(fcinfo: FunctionCallInfoBaseData): Datum {
  return timetz_part_common(fcinfo, true);
}

/**
 * timetz_zone()
 * Encode time with time zone type with specified time zone.
 * Applies DST rules as of the transaction start time.
 */
export function timetz_zone(fcinfo: FunctionCallInfoBaseData): Datum {
  const zone: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const t: TimeTzADT = DatumGetTimeTzADTP(fcinfo.args[1].value);
  let result: TimeTzADT = null;
  const tz = [0];
  let type: number = 0;
  const val = [0];
  const tzp = [null] as Arr<pg_tz>;
  const tzname = newBytes(256);
  // Look up the requested timezone.
  text_to_cstring_buffer(zone, tzname, 256);
  type = DecodeTimezoneName(tzname, val, tzp);
  if (type === TZNAME_FIXED_OFFSET) {
    // fixed-offset abbreviation
    tz[0] = -val[0];
  } else if (type === TZNAME_DYNTZ) {
    // dynamic-offset abbreviation, resolve using transaction start time
    const now: TimestampTz = GetCurrentTransactionStartTimestamp();
    const isdst = [0];
    tz[0] = DetermineTimeZoneAbbrevOffsetTS(now, tzname, tzp[0], isdst);
  } else {
    // Get the offset-from-GMT that is valid now for the zone name
    const now: TimestampTz = GetCurrentTransactionStartTimestamp();
    const fsec = [0];
    const tm = new pg_tm();
    if (timestamp2tm(now, tz, tm, fsec, null, tzp[0]) !== 0) {
      throw ereport(21, $c, 3227, 'timetz_zone')(errcode(134217858), errmsg("timestamp out of range"));
    }
  }
  result = TimeTzADT.palloc();
  result.time = BigInt.asIntN(64, t.time + BigInt((t.zone - tz[0]) * USECS_PER_SEC));
  // C99 modulo has the wrong sign convention for negative input
  while (result.time < 0n) {
    result.time = BigInt.asIntN(64, result.time + 86400000000n);
  }
  if (result.time >= 86400000000n) {
    result.time = result.time % 86400000000n;
  }
  result.zone = tz[0];
  return TimeTzADTPGetDatum(result);
}

/**
 * timetz_izone()
 * Encode time with time zone type with specified time interval as time zone.
 */
export function timetz_izone(fcinfo: FunctionCallInfoBaseData): Datum {
  const zone: Interval = DatumGetIntervalP(fcinfo.args[0].value);
  const time: TimeTzADT = DatumGetTimeTzADTP(fcinfo.args[1].value);
  let result: TimeTzADT = null;
  let tz: number = 0;
  if (zone.month === -2147483648 && zone.day === -2147483648 && zone.time === -9223372036854775808n || zone.month === 2147483647 && zone.day === 2147483647 && zone.time === 9223372036854775807n) {
    throw ereport(21, $c, 3259, 'timetz_izone')(errcode(50856066), errmsg("interval time zone \"%s\" must be finite", DatumGetCString(DirectFunctionCall1Coll(interval_out, 0, zone ?? 0))));
  }
  if (zone.month !== 0 || zone.day !== 0) {
    throw ereport(21, $c, 3266, 'timetz_izone')(errcode(50856066), errmsg("interval time zone \"%s\" must not include months or days", DatumGetCString(DirectFunctionCall1Coll(interval_out, 0, zone ?? 0))));
  }
  tz = Number(BigInt.asIntN(32, BigInt.asIntN(64, -(zone.time / 1000000n))));
  result = TimeTzADT.palloc();
  result.time = BigInt.asIntN(64, time.time + BigInt((time.zone - tz) * USECS_PER_SEC));
  // C99 modulo has the wrong sign convention for negative input
  while (result.time < 0n) {
    result.time = BigInt.asIntN(64, result.time + 86400000000n);
  }
  if (result.time >= 86400000000n) {
    result.time = result.time % 86400000000n;
  }
  result.zone = tz;
  return TimeTzADTPGetDatum(result);
}

/**
 * timetz_at_local()
 *
 * Unlike for timestamp[tz]_at_local, the type for timetz does not flip between
 * time with/without time zone, so we cannot just call the conversion function.
 */
export function timetz_at_local(fcinfo: FunctionCallInfoBaseData): Datum {
  const time: Datum = fcinfo.args[0].value;
  const tzn: Ptr = pg_get_timezone_name(session_timezone);
  const zone: Datum = cstring_to_text(tzn) ?? 0;
  return DirectFunctionCall2Coll(timetz_zone, 0, zone, time);
}

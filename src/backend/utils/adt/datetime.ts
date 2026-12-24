// datetime.c
//   Support functions for date/time types.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/datetime.c
import { heap_form_tuple } from '../../access/common/heaptuple.ts';
import { GetCurrentTransactionStartTimestamp } from '../../access/transam/xact.ts';
import { exprTypmod, relabel_to_typmod } from '../../nodes/nodeFuncs.ts';
import { downcase_truncate_identifier } from '../../parser/scansup.ts';
import { time_overflows } from './date.ts';
import { pg_ultostr, pg_ultostr_zeropad } from './numutils.ts';
import { dt2time, itmin2interval, timestamp2tm, timestamptz_to_time_t } from './timestamp.ts';
import { cstring_to_text } from './varlena.ts';
import { errcode, errdetail, errhint, errmsg } from '../error/elog.ts';
import { InitMaterializedSRF, end_MultiFuncCall, get_call_result_type, init_MultiFuncCall, per_MultiFuncCall } from '../fmgr/funcapi.ts';
import { DateOrder, IntervalStyle } from '../init/globals.ts';
import { tuplestore_putvalues } from '../sort/tuplestore.ts';
import { strtoint } from '../../../common/string.ts';
import { pg_add_s64_overflow } from '../../../include/common/int.inline.ts';
import { DAYS_PER_MONTH, HOURS_PER_DAY, Interval, MAX_INTERVAL_PRECISION, MAX_TIMESTAMP_PRECISION, MAX_TZDISP_HOUR, MINS_PER_HOUR, MONTHS_PER_YEAR, SECS_PER_DAY, SECS_PER_HOUR, SECS_PER_MINUTE, UNIX_EPOCH_JDATE, USECS_PER_DAY, USECS_PER_HOUR, USECS_PER_MINUTE, USECS_PER_SEC, pg_itm, pg_itm_in } from '../../../include/datatype/timestamp.ts';
import { TYPEFUNC_COMPOSITE } from '../../../include/funcapi.ts';
import { HeapTupleGetDatum } from '../../../include/funcapi.inline.ts';
import { DATEORDER_DMY, DATEORDER_YMD, INTSTYLE_ISO_8601, INTSTYLE_POSTGRES, INTSTYLE_POSTGRES_VERBOSE, INTSTYLE_SQL_STANDARD, MAXTZLEN, USE_GERMAN_DATES, USE_ISO_DATES, USE_POSTGRES_DATES, USE_SQL_DATES, USE_XSD_DATES } from '../../../include/miscadmin.ts';
import { ExprEndResult, ExprMultipleResult } from '../../../include/nodes/execnodes.ts';
import { T_Const } from '../../../include/nodes/nodes.ts';
import { list_nth_cell } from '../../../include/nodes/pg_list.inline.ts';
import { pg_tm } from '../../../include/pgtime.ts';
import { ERANGE, INT_MAX, INT_MIN, _ISalnum, _ISalpha, _ISdigit, _ISpunct, _ISspace } from '../../../include/system.ts';
import { MAX_TIME_PRECISION } from '../../../include/utils/date.ts';
import { AD, ADBC, AGO, AM, AMPM, BC, DOW, DTERR_BAD_FORMAT, DTERR_BAD_TIMEZONE, DTERR_BAD_ZONE_ABBREV, DTERR_FIELD_OVERFLOW, DTERR_INTERVAL_OVERFLOW, DTERR_MD_FIELD_OVERFLOW, DTERR_TZDISP_OVERFLOW, DTK_ALL_SECS_M, DTK_CENTURY, DTK_DATE, DTK_DATE_M, DTK_DAY, DTK_DECADE, DTK_DELTA, DTK_DOW, DTK_DOY, DTK_EARLY, DTK_EPOCH, DTK_HOUR, DTK_ISODOW, DTK_ISOYEAR, DTK_JULIAN, DTK_LATE, DTK_MICROSEC, DTK_MILLENNIUM, DTK_MILLISEC, DTK_MINUTE, DTK_MONTH, DTK_NOW, DTK_NUMBER, DTK_QUARTER, DTK_SECOND, DTK_SPECIAL, DTK_STRING, DTK_TIME, DTK_TIME_M, DTK_TODAY, DTK_TOMORROW, DTK_TZ, DTK_TZ_HOUR, DTK_TZ_MINUTE, DTK_WEEK, DTK_YEAR, DTK_YESTERDAY, DTK_ZULU, DTZ, DTZMOD, DYNTZ, DateTimeErrorExtra, DynamicZoneAbbrev, HR24, IGNORE_DTF, ISOTIME, MAXDATEFIELDS, MONTH, PM, RESERV, TOKMAXLEN, TZ, TZNAME_DYNTZ, TZNAME_FIXED_OFFSET, TZNAME_ZONE, TimeZoneAbbrevTable, UNITS, UNKNOWN_FIELD, datetkn } from '../../../include/utils/datetime.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { INTERVAL_FULL_RANGE } from '../../../include/utils/timestamp.ts';
import { IntervalPGetDatum } from '../../../include/utils/timestamp.inline.ts';
import { tzEntry } from '../../../include/utils/tzparser.ts';
import { pg_tolower, pg_toupper } from '../../../port/pgstrcasecmp.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, alignDown, allocArray, asArr, charArray, elemAt, fillAs, firstOf, globalRef, memOf, memcpy, newArray, newBytes, numbers, offOf, padArray, ptrTo, samePtr, setArr, shr64, structArray, toInt8, typed, zeroArr } from '../../../runtime/c.ts';
import { writeStamp, writeZone } from '../../../runtime/clock.ts';
import { BoolGetDatum, DatumGetInt32 } from '../../../runtime/datum.ts';
import { elog, ereport, errsave } from '../../../runtime/error.ts';
import { __ctype_b_loc, abs, atoi, errno, floor, llabs, rint, set_errno, strcat, strchr, strcmp, strcpy, strlcpy, strlen, strncmp, strspn, strtod, strtol, strtoll } from '../../../runtime/libc.ts';
import { pg_sprintf } from '../../../runtime/printf.ts';
import { pg_get_next_timezone_abbrev, pg_get_timezone_name, pg_get_timezone_offset, pg_interpret_timezone_abbrev, pg_next_dst_boundary, pg_timezone_abbrev_is_known } from '../../../timezone/localtime.ts';
import { pg_tzenumerate_end, pg_tzenumerate_next, pg_tzenumerate_start, pg_tzset, pg_tzset_offset, session_timezone } from '../../../timezone/pgtz.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { TimestampTz, fsec_t } from '../../../include/datatype/timestamp.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { FuncCallContext } from '../../../include/funcapi.ts';
import type { ReturnSetInfo } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { Const, FuncExpr } from '../../../include/nodes/primnodes.ts';
import type { pg_time_t } from '../../../include/pgtime.ts';
import type { pg_tz } from '../../../include/pgtz.ts';
import type { pg_tzenum } from '../../../timezone/pgtz.ts';

export class TzAbbrevCache extends Struct {
  /** always NUL-terminated */
  abbrev: Ptr = newBytes(11);
  /** TZ, DTZ, or DYNTZ */
  ftype: number = 0;
  /** GMT offset, if fixed-offset */
  offset: number = 0;
  /** relevant zone, if variable-offset */
  tz: pg_tz = null;
  $copy(s: any): void { setArr(this.abbrev, s.abbrev, 11); this.ftype = s.ftype; this.offset = s.offset; this.tz = s.tz; }
  $clear(): void { zeroArr(this.abbrev, "mem", 11, null); this.ftype = 0; this.offset = 0; this.tz = null; }
  static at(p: TzAbbrevCache, i: number): TzAbbrevCache { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["abbrev", 0, "mem[]", 11], ["ftype", 11, "i8", 0], ["offset", 12, "i32", 0], ["tz", 16, "ptr", 0]];
}

/** For error reports. */
const $c = 'datetime.c';
export const day_tab: Arr<Arr<number>> = [new Int32Array([31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31, 0]), new Int32Array([31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31, 0])];
export const months: Arr<Ptr> = [$("Jan"), $("Feb"), $("Mar"), $("Apr"), $("May"), $("Jun"), $("Jul"), $("Aug"), $("Sep"), $("Oct"), $("Nov"), $("Dec"), null];
export const days: Arr<Ptr> = [$("Sunday"), $("Monday"), $("Tuesday"), $("Wednesday"), $("Thursday"), $("Friday"), $("Saturday"), null];

// PRIVATE ROUTINES                             *
// datetktbl holds date/time keywords.
//
// Note that this table must be strictly alphabetically ordered to allow an
// O(ln(N)) search algorithm to be used.
//
// The token field must be NUL-terminated; we truncate entries to TOKMAXLEN
// characters to fit.
//
// The static table contains no TZ, DTZ, or DYNTZ entries; rather those
// are loaded from configuration files and stored in zoneabbrevtbl, whose
// abbrevs[] field has the same format as the static datetktbl.
export const datetktbl: datetkn = structArray(datetkn, 72, [{ token: charArray("+infinity", 11), type: RESERV, value: DTK_LATE }, { token: charArray("-infinity", 11), type: RESERV, value: DTK_EARLY }, { token: charArray("ad", 11), type: ADBC, value: AD }, { token: charArray("allballs", 11), type: RESERV, value: DTK_ZULU }, { token: charArray("am", 11), type: AMPM, value: AM }, { token: charArray("apr", 11), type: MONTH, value: 4 }, { token: charArray("april", 11), type: MONTH, value: 4 }, { token: charArray("at", 11), type: IGNORE_DTF, value: 0 }, { token: charArray("aug", 11), type: MONTH, value: 8 }, { token: charArray("august", 11), type: MONTH, value: 8 }, { token: charArray("bc", 11), type: ADBC, value: BC }, { token: charArray("d", 11), type: UNITS, value: DTK_DAY }, { token: charArray("dec", 11), type: MONTH, value: 12 }, { token: charArray("december", 11), type: MONTH, value: 12 }, { token: charArray("dow", 11), type: UNITS, value: DTK_DOW }, { token: charArray("doy", 11), type: UNITS, value: DTK_DOY }, { token: charArray("dst", 11), type: DTZMOD, value: SECS_PER_HOUR }, { token: charArray("epoch", 11), type: RESERV, value: DTK_EPOCH }, { token: charArray("feb", 11), type: MONTH, value: 2 }, { token: charArray("february", 11), type: MONTH, value: 2 }, { token: charArray("fri", 11), type: DOW, value: 5 }, { token: charArray("friday", 11), type: DOW, value: 5 }, { token: charArray("h", 11), type: UNITS, value: DTK_HOUR }, { token: charArray("infinity", 11), type: RESERV, value: DTK_LATE }, { token: charArray("isodow", 11), type: UNITS, value: DTK_ISODOW }, { token: charArray("isoyear", 11), type: UNITS, value: DTK_ISOYEAR }, { token: charArray("j", 11), type: UNITS, value: DTK_JULIAN }, { token: charArray("jan", 11), type: MONTH, value: 1 }, { token: charArray("january", 11), type: MONTH, value: 1 }, { token: charArray("jd", 11), type: UNITS, value: DTK_JULIAN }, { token: charArray("jul", 11), type: MONTH, value: 7 }, { token: charArray("julian", 11), type: UNITS, value: DTK_JULIAN }, { token: charArray("july", 11), type: MONTH, value: 7 }, { token: charArray("jun", 11), type: MONTH, value: 6 }, { token: charArray("june", 11), type: MONTH, value: 6 }, { token: charArray("m", 11), type: UNITS, value: DTK_MONTH }, { token: charArray("mar", 11), type: MONTH, value: 3 }, { token: charArray("march", 11), type: MONTH, value: 3 }, { token: charArray("may", 11), type: MONTH, value: 5 }, { token: charArray("mm", 11), type: UNITS, value: DTK_MINUTE }, { token: charArray("mon", 11), type: DOW, value: 1 }, { token: charArray("monday", 11), type: DOW, value: 1 }, { token: charArray("nov", 11), type: MONTH, value: 11 }, { token: charArray("november", 11), type: MONTH, value: 11 }, { token: charArray("now", 11), type: RESERV, value: DTK_NOW }, { token: charArray("oct", 11), type: MONTH, value: 10 }, { token: charArray("october", 11), type: MONTH, value: 10 }, { token: charArray("on", 11), type: IGNORE_DTF, value: 0 }, { token: charArray("pm", 11), type: AMPM, value: PM }, { token: charArray("s", 11), type: UNITS, value: DTK_SECOND }, { token: charArray("sat", 11), type: DOW, value: 6 }, { token: charArray("saturday", 11), type: DOW, value: 6 }, { token: charArray("sep", 11), type: MONTH, value: 9 }, { token: charArray("sept", 11), type: MONTH, value: 9 }, { token: charArray("september", 11), type: MONTH, value: 9 }, { token: charArray("sun", 11), type: DOW, value: 0 }, { token: charArray("sunday", 11), type: DOW, value: 0 }, { token: charArray("t", 11), type: ISOTIME, value: DTK_TIME }, { token: charArray("thu", 11), type: DOW, value: 4 }, { token: charArray("thur", 11), type: DOW, value: 4 }, { token: charArray("thurs", 11), type: DOW, value: 4 }, { token: charArray("thursday", 11), type: DOW, value: 4 }, { token: charArray("today", 11), type: RESERV, value: DTK_TODAY }, { token: charArray("tomorrow", 11), type: RESERV, value: DTK_TOMORROW }, { token: charArray("tue", 11), type: DOW, value: 2 }, { token: charArray("tues", 11), type: DOW, value: 2 }, { token: charArray("tuesday", 11), type: DOW, value: 2 }, { token: charArray("wed", 11), type: DOW, value: 3 }, { token: charArray("wednesday", 11), type: DOW, value: 3 }, { token: charArray("weds", 11), type: DOW, value: 3 }, { token: charArray("y", 11), type: UNITS, value: DTK_YEAR }, { token: charArray("yesterday", 11), type: RESERV, value: DTK_YESTERDAY }]);

// token, type, value
// same as "infinity"
// "-infinity" reserved for "early time"
// "ad" for years > 0
// 00:00:00
// "at" (throwaway)
// "bc" for years <= 0
// "day of month" for ISO input
// day of week
// day of year
// "epoch" reserved for system epoch time
// "hour"
// "infinity" reserved for "late time"
// ISO day of week, Sunday == 7
// year in terms of the ISO week date
// "month" for ISO input
// "minute" for ISO input
// current transaction time
// "on" (throwaway)
// "seconds" for ISO input
// Filler for ISO time fields
// midnight
// tomorrow midnight
// "year" for ISO input
// yesterday midnight
export let szdatetktbl: number = 72;
export function set_szdatetktbl(v: number): number { return (szdatetktbl = v); }

// deltatktbl: same format as datetktbl, but holds keywords used to represent
// time units (eg, for intervals, and for EXTRACT).
export const deltatktbl: datetkn = structArray(datetkn, 61, [{ token: charArray("@", 11), type: IGNORE_DTF, value: 0 }, { token: charArray("ago", 11), type: AGO, value: 0 }, { token: charArray("c", 11), type: UNITS, value: DTK_CENTURY }, { token: charArray("cent", 11), type: UNITS, value: DTK_CENTURY }, { token: charArray("centuries", 11), type: UNITS, value: DTK_CENTURY }, { token: charArray("century", 11), type: UNITS, value: DTK_CENTURY }, { token: charArray("d", 11), type: UNITS, value: DTK_DAY }, { token: charArray("day", 11), type: UNITS, value: DTK_DAY }, { token: charArray("days", 11), type: UNITS, value: DTK_DAY }, { token: charArray("dec", 11), type: UNITS, value: DTK_DECADE }, { token: charArray("decade", 11), type: UNITS, value: DTK_DECADE }, { token: charArray("decades", 11), type: UNITS, value: DTK_DECADE }, { token: charArray("decs", 11), type: UNITS, value: DTK_DECADE }, { token: charArray("h", 11), type: UNITS, value: DTK_HOUR }, { token: charArray("hour", 11), type: UNITS, value: DTK_HOUR }, { token: charArray("hours", 11), type: UNITS, value: DTK_HOUR }, { token: charArray("hr", 11), type: UNITS, value: DTK_HOUR }, { token: charArray("hrs", 11), type: UNITS, value: DTK_HOUR }, { token: charArray("m", 11), type: UNITS, value: DTK_MINUTE }, { token: charArray("microsecon", 11), type: UNITS, value: DTK_MICROSEC }, { token: charArray("mil", 11), type: UNITS, value: DTK_MILLENNIUM }, { token: charArray("millennia", 11), type: UNITS, value: DTK_MILLENNIUM }, { token: charArray("millennium", 11), type: UNITS, value: DTK_MILLENNIUM }, { token: charArray("millisecon", 11), type: UNITS, value: DTK_MILLISEC }, { token: charArray("mils", 11), type: UNITS, value: DTK_MILLENNIUM }, { token: charArray("min", 11), type: UNITS, value: DTK_MINUTE }, { token: charArray("mins", 11), type: UNITS, value: DTK_MINUTE }, { token: charArray("minute", 11), type: UNITS, value: DTK_MINUTE }, { token: charArray("minutes", 11), type: UNITS, value: DTK_MINUTE }, { token: charArray("mon", 11), type: UNITS, value: DTK_MONTH }, { token: charArray("mons", 11), type: UNITS, value: DTK_MONTH }, { token: charArray("month", 11), type: UNITS, value: DTK_MONTH }, { token: charArray("months", 11), type: UNITS, value: DTK_MONTH }, { token: charArray("ms", 11), type: UNITS, value: DTK_MILLISEC }, { token: charArray("msec", 11), type: UNITS, value: DTK_MILLISEC }, { token: charArray("msecond", 11), type: UNITS, value: DTK_MILLISEC }, { token: charArray("mseconds", 11), type: UNITS, value: DTK_MILLISEC }, { token: charArray("msecs", 11), type: UNITS, value: DTK_MILLISEC }, { token: charArray("qtr", 11), type: UNITS, value: DTK_QUARTER }, { token: charArray("quarter", 11), type: UNITS, value: DTK_QUARTER }, { token: charArray("s", 11), type: UNITS, value: DTK_SECOND }, { token: charArray("sec", 11), type: UNITS, value: DTK_SECOND }, { token: charArray("second", 11), type: UNITS, value: DTK_SECOND }, { token: charArray("seconds", 11), type: UNITS, value: DTK_SECOND }, { token: charArray("secs", 11), type: UNITS, value: DTK_SECOND }, { token: charArray("timezone", 11), type: UNITS, value: DTK_TZ }, { token: charArray("timezone_h", 11), type: UNITS, value: DTK_TZ_HOUR }, { token: charArray("timezone_m", 11), type: UNITS, value: DTK_TZ_MINUTE }, { token: charArray("us", 11), type: UNITS, value: DTK_MICROSEC }, { token: charArray("usec", 11), type: UNITS, value: DTK_MICROSEC }, { token: charArray("usecond", 11), type: UNITS, value: DTK_MICROSEC }, { token: charArray("useconds", 11), type: UNITS, value: DTK_MICROSEC }, { token: charArray("usecs", 11), type: UNITS, value: DTK_MICROSEC }, { token: charArray("w", 11), type: UNITS, value: DTK_WEEK }, { token: charArray("week", 11), type: UNITS, value: DTK_WEEK }, { token: charArray("weeks", 11), type: UNITS, value: DTK_WEEK }, { token: charArray("y", 11), type: UNITS, value: DTK_YEAR }, { token: charArray("year", 11), type: UNITS, value: DTK_YEAR }, { token: charArray("years", 11), type: UNITS, value: DTK_YEAR }, { token: charArray("yr", 11), type: UNITS, value: DTK_YEAR }, { token: charArray("yrs", 11), type: UNITS, value: DTK_YEAR }]);

// token, type, value
// postgres relative prefix
// "ago" indicates negative time offset
// "century" relative
// "century" relative
// "centuries" relative
// "century" relative
// "day" relative
// "day" relative
// "days" relative
// "decade" relative
// "decade" relative
// "decades" relative
// "decades" relative
// "hour" relative
// "hour" relative
// "hours" relative
// "hour" relative
// "hours" relative
// "minute" relative
// "microsecond" relative
// "millennium" relative
// "millennia" relative
// "millennium" relative
// relative
// "millennia" relative
// "minute" relative
// "minutes" relative
// "minute" relative
// "minutes" relative
// "months" relative
// "months" relative
// "month" relative
// "quarter" relative
// "quarter" relative
// "timezone" time offset
// timezone hour units
// timezone minutes units
// "microsecond" relative
// "microsecond" relative
// "microsecond" relative
// "microseconds" relative
// "microseconds" relative
// "week" relative
// "week" relative
// "weeks" relative
// "year" relative
// "year" relative
// "years" relative
// "year" relative
// "years" relative
export let szdeltatktbl: number = 61;
export function set_szdeltatktbl(v: number): number { return (szdeltatktbl = v); }

export let zoneabbrevtbl: TimeZoneAbbrevTable = null;
export function set_zoneabbrevtbl(v: TimeZoneAbbrevTable): TimeZoneAbbrevTable { return (zoneabbrevtbl = v); }

// Caches of recent lookup results in the above tables
export const datecache: Arr<datetkn> = padArray(newArray(25, null), [null]);
export const deltacache: Arr<datetkn> = padArray(newArray(25, null), [null]);

// Cache for results of timezone abbreviation lookups
// always NUL-terminated
// TZ, DTZ, or DYNTZ
// GMT offset, if fixed-offset
// relevant zone, if variable-offset
export const tzabbrevcache: TzAbbrevCache[] = allocArray(TzAbbrevCache, 25);

/**
 * Calendar time to Julian date conversions.
 * Julian date is commonly used in astronomical applications,
 * since it is numerically accurate and computationally simple.
 * The algorithms here will accurately convert between Julian day
 * and calendar date for all non-negative Julian days
 * (i.e. from Nov 24, -4713 on).
 *
 * Rewritten to eliminate overflow problems. This now allows the
 * routines to work correctly for all Julian day counts from
 * 0 to 2147483647  (Nov 24, -4713 to Jun 3, 5874898) assuming
 * a 32-bit integer. Longer types should also work to the limits
 * of their precision.
 *
 * Actually, date2j() will work sanely, in the sense of producing
 * valid negative Julian dates, significantly before Nov 24, -4713.
 * We rely on it to do so back to Nov 1, -4713; see IS_VALID_JULIAN()
 * and associated commentary in timestamp.h.
 */
export function date2j(year: number, month: number, day: number): number {
  let julian: number = 0;
  let century: number = 0;
  if (month > 2) {
    month += 1;
    year += 4800;
  } else {
    month += 13;
    year += 4799;
  }
  century = Math.trunc(year / 100);
  julian = year * 365 - 32167;
  julian += Math.trunc(year / 4) - century + Math.trunc(century / 4);
  julian += Math.trunc(7834 * month / 256) + day;
  return julian;
}

export function j2date(jd: number, year: Arr<number>, month: Arr<number>, day: Arr<number>): void {
  let julian: number = 0;
  let quad: number = 0;
  let extra: number = 0;
  let y: number = 0;
  julian = jd >>> 0;
  julian = (julian + 32044) >>> 0;
  quad = (julian / 146097) >>> 0;
  extra = ((Math.imul((julian - (Math.imul(quad, 146097) >>> 0)) >>> 0, 4) >>> 0) + 3) >>> 0;
  julian = (julian + ((((60 + (Math.imul(quad, 3) >>> 0)) >>> 0) + ((extra / 146097) >>> 0)) >>> 0)) >>> 0;
  quad = (julian / 1461) >>> 0;
  julian = (julian - (Math.imul(quad, 1461) >>> 0)) >>> 0;
  y = ((Math.imul(julian, 4) >>> 0) / 1461) >>> 0 | 0;
  julian = ((y !== 0 ? ((julian + 305) >>> 0) % 365 : ((julian + 306) >>> 0) % 366) + 123) >>> 0;
  y = ((y >>> 0) + (Math.imul(quad, 4) >>> 0)) >>> 0 | 0;
  year[0] = y - 4800;
  quad = ((Math.imul(julian, 2141) >>> 0) / 65536) >>> 0;
  day[0] = (julian - (((Math.imul(7834, quad) >>> 0) / 256) >>> 0)) >>> 0 | 0;
  month[0] = (((quad + 10) >>> 0) % MONTHS_PER_YEAR + 1) >>> 0 | 0;
}

/**
 * j2day - convert Julian date to day-of-week (0..6 == Sun..Sat)
 *
 * Note: various places use the locution j2day(date - 1) to produce a
 * result according to the convention 0..6 = Mon..Sun.  This is a bit of
 * a crock, but will work as long as the computation here is just a modulo.
 */
export function j2day(date: number): number {
  date += 1;
  date = date % 7;
  // Cope if division truncates towards zero, as it probably does
  if (date < 0) {
    date += 7;
  }
  return date;
}

/**
 * GetCurrentDateTime()
 *
 * Get the transaction start time ("now()") broken down as a struct pg_tm,
 * converted according to the session timezone setting.
 *
 * This is just a convenience wrapper for GetCurrentTimeUsec, to cover the
 * case where caller doesn't need either fractional seconds or tz offset.
 */
export function GetCurrentDateTime(tm: pg_tm): void {
  const fsec = [0];
  GetCurrentTimeUsec(tm, fsec, null);
}

/**
 * GetCurrentTimeUsec()
 *
 * Get the transaction start time ("now()") broken down as a struct pg_tm,
 * including fractional seconds and timezone offset.  The time is converted
 * according to the session timezone setting.
 *
 * Callers may pass tzp = NULL if they don't need the offset, but this does
 * not affect the conversion behavior (unlike timestamp2tm()).
 *
 * Internally, we cache the result, since this could be called many times
 * in a transaction, within which now() doesn't change.
 */
let GetCurrentTimeUsec$cache_ts: TimestampTz = 0n;
let GetCurrentTimeUsec$cache_timezone: pg_tz = null;
let GetCurrentTimeUsec$cache_tm: pg_tm = new pg_tm();
let GetCurrentTimeUsec$cache_fsec: fsec_t = 0;
let GetCurrentTimeUsec$cache_tz: number = 0;

export function GetCurrentTimeUsec(tm: pg_tm, fsec: Arr<fsec_t>, tzp: Arr<number>): void {
  const cur_ts: TimestampTz = GetCurrentTransactionStartTimestamp();
  // The cache key must include both current time and current timezone.  By
  // representing the timezone by just a pointer, we're assuming that
  // distinct timezone settings could never have the same pointer value.
  // This is true by virtue of the hashtable used inside pg_tzset();
  // however, it might need another look if we ever allow entries in that
  // hash to be recycled.
  if (cur_ts !== GetCurrentTimeUsec$cache_ts || session_timezone !== GetCurrentTimeUsec$cache_timezone) {
    // Make sure cache is marked invalid in case of error after partial
    // update within timestamp2tm.
    GetCurrentTimeUsec$cache_timezone = null;
    // Perform the computation, storing results into cache.  We do not
    // really expect any error here, since current time surely ought to be
    // within range, but check just for sanity's sake.
    if (timestamp2tm(cur_ts, globalRef(() => GetCurrentTimeUsec$cache_tz, (v) => { GetCurrentTimeUsec$cache_tz = v; }, "i32"), GetCurrentTimeUsec$cache_tm, globalRef(() => GetCurrentTimeUsec$cache_fsec, (v) => { GetCurrentTimeUsec$cache_fsec = v; }, "i32"), null, session_timezone) !== 0) {
      throw ereport(21, $c, 431, 'GetCurrentTimeUsec')(errcode(134217858), errmsg("timestamp out of range"));
    }
    // OK, so mark the cache valid.
    GetCurrentTimeUsec$cache_ts = cur_ts;
    GetCurrentTimeUsec$cache_timezone = session_timezone;
  }
  tm.$set(GetCurrentTimeUsec$cache_tm);
  fsec[0] = GetCurrentTimeUsec$cache_fsec;
  if (tzp !== null) {
    tzp[0] = GetCurrentTimeUsec$cache_tz;
  }
}

/**
 * Append seconds and fractional seconds (if any) at *cp.
 *
 * precision is the max number of fraction digits, fillzeros says to
 * pad to two integral-seconds digits.
 *
 * Returns a pointer to the new end of string.  No NUL terminator is put
 * there; callers are responsible for NUL terminating str themselves.
 *
 * Note that any sign is stripped from the input sec and fsec values.
 */
export function AppendSeconds(cp_in: Ptr, sec: number, fsec: fsec_t, precision: number, fillzeros: boolean): Ptr {
  let $tmp: Ptr;
  let cp$ = memOf(cp_in), cp = offOf(cp_in);
  if (fillzeros) {
    cp$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(cp$, cp), abs(sec) >>> 0, 2)), cp = offOf($tmp);
  } else {
    cp$ = memOf($tmp = pg_ultostr(ptrTo(cp$, cp), abs(sec) >>> 0)), cp = offOf($tmp);
  }
  // fsec_t is just an int32
  if (fsec !== 0) {
    let value: number = abs(fsec);
    let end: Ptr = ptrTo(cp$, cp + (precision + 1));
    let gotnonzero: boolean = false;
    cp$.i8[cp++] = 46 /* '.' */;
    // Append the fractional seconds part.  Note that we don't want any
    // trailing zeros here, so since we're building the number in reverse
    // we'll skip appending zeros until we've output a non-zero digit.
    while (precision--) {
      const oldval: number = value;
      let remainder: number = 0;
      value = Math.trunc(value / 10);
      remainder = oldval - value * 10;
      // check if we got a non-zero
      if (remainder) {
        gotnonzero = true;
      }
      if (gotnonzero) {
        cp$.i8[cp + precision] = toInt8(48 /* '0' */ + remainder);
      } else {
        end = ptrTo(cp$, cp + precision);
      }
    }
    // If we still have a non-zero value then precision must have not been
    // enough to print the number.  We punt the problem to pg_ultostr(),
    // which will generate a correct answer in the minimum valid width.
    if (value) {
      return pg_ultostr(ptrTo(cp$, cp), abs(fsec) >>> 0);
    }
    return end;
  } else {
    return ptrTo(cp$, cp);
  }
}

/**
 * Variant of above that's specialized to timestamp case.
 *
 * Returns a pointer to the new end of string.  No NUL terminator is put
 * there; callers are responsible for NUL terminating str themselves.
 */
export function AppendTimestampSeconds(cp: Ptr, tm: pg_tm, fsec: fsec_t): Ptr {
  return AppendSeconds(cp, tm.tm_sec, fsec, MAX_TIMESTAMP_PRECISION, true);
}

/**
 * Add val * multiplier to *sum.
 * Returns true if successful, false on overflow.
 */
export function int64_multiply_add(val: bigint, multiplier: bigint, sum: Arr<bigint>): boolean {
  let $b: bigint;
  let product: bigint = 0n;
  if (($b = val * multiplier) !== (product = BigInt.asIntN(64, $b)) || pg_add_s64_overflow(sum[0], product, sum)) {
    return false;
  }
  return true;
}

/**
 * Multiply frac by scale (to produce microseconds) and add to itm_in->tm_usec.
 * Returns true if successful, false if itm_in overflows.
 */
export function AdjustFractMicroseconds(frac: number, scale: bigint, itm_in: pg_itm_in): boolean {
  let $b: bigint;
  let usec: bigint = 0n;
  // Fast path for common case
  if (frac === 0) {
    return true;
  }
  // We assume the input frac has abs value less than 1, so overflow of frac
  // or usec is not an issue for interesting values of scale.
  frac *= Number(scale);
  usec = BigInt(Math.trunc(frac));
  // Round off any fractional microsecond
  frac -= Number(usec);
  if (frac > 0.5) {
    usec++;
  } else if (frac < -0.5) {
    usec--;
  }
  return !(($b = itm_in.tm_usec + usec) !== (itm_in.tm_usec = BigInt.asIntN(64, $b)));
}

/**
 * Multiply frac by scale (to produce days).  Add the integral part of the
 * result to itm_in->tm_mday, the fractional part to itm_in->tm_usec.
 * Returns true if successful, false if itm_in overflows.
 */
export function AdjustFractDays(frac: number, scale: number, itm_in: pg_itm_in): boolean {
  let $n: number;
  let extra_days: number = 0;
  // Fast path for common case
  if (frac === 0) {
    return true;
  }
  // We assume the input frac has abs value less than 1, so overflow of frac
  // or extra_days is not an issue.
  frac *= scale;
  extra_days = Math.trunc(frac);
  // ... but this could overflow, if tm_mday is already nonzero
  if (($n = itm_in.tm_mday + extra_days) !== (itm_in.tm_mday = $n | 0)) {
    return false;
  }
  // Handle any fractional day
  frac -= extra_days;
  return AdjustFractMicroseconds(frac, 86400000000n, itm_in);
}

/**
 * Multiply frac by scale (to produce years), then further scale up to months.
 * Add the integral part of the result to itm_in->tm_mon, discarding any
 * fractional part.
 * Returns true if successful, false if itm_in overflows.
 */
export function AdjustFractYears(frac: number, scale: number, itm_in: pg_itm_in): boolean {
  let $n: number;
  // As above, we assume abs(frac) < 1, so this can't overflow for any
  // interesting value of scale.
  const extra_months: number = Math.trunc(rint(frac * scale * MONTHS_PER_YEAR));
  return !(($n = itm_in.tm_mon + extra_months) !== (itm_in.tm_mon = $n | 0));
}

/**
 * Add (val + fval) * scale to itm_in->tm_usec.
 * Returns true if successful, false if itm_in overflows.
 */
export function AdjustMicroseconds(val: bigint, fval: number, scale: bigint, itm_in: pg_itm_in): boolean {
  // Handle the integer part
  if (!int64_multiply_add(val, scale, itm_in.tm_usec$)) {
    return false;
  }
  // Handle the float part
  return AdjustFractMicroseconds(fval, scale, itm_in);
}

/**
 * Multiply val by scale (to produce days) and add to itm_in->tm_mday.
 * Returns true if successful, false if itm_in overflows.
 */
export function AdjustDays(val: bigint, scale: number, itm_in: pg_itm_in): boolean {
  let $n: number;
  let days: number = 0;
  if (val < -2147483648n || val > 2147483647n) {
    return false;
  }
  return !(($n = Number(BigInt.asIntN(32, val)) * scale) !== (days = $n | 0)) && !(($n = itm_in.tm_mday + days) !== (itm_in.tm_mday = $n | 0));
}

/**
 * Add val to itm_in->tm_mon (no need for scale here, as val is always
 * in months already).
 * Returns true if successful, false if itm_in overflows.
 */
export function AdjustMonths(val: bigint, itm_in: pg_itm_in): boolean {
  let $n: number;
  if (val < -2147483648n || val > 2147483647n) {
    return false;
  }
  return !(($n = itm_in.tm_mon + Number(BigInt.asIntN(32, val))) !== (itm_in.tm_mon = $n | 0));
}

/**
 * Multiply val by scale (to produce years) and add to itm_in->tm_year.
 * Returns true if successful, false if itm_in overflows.
 */
export function AdjustYears(val: bigint, scale: number, itm_in: pg_itm_in): boolean {
  let $n: number;
  let years: number = 0;
  if (val < -2147483648n || val > 2147483647n) {
    return false;
  }
  return !(($n = Number(BigInt.asIntN(32, val)) * scale) !== (years = $n | 0)) && !(($n = itm_in.tm_year + years) !== (itm_in.tm_year = $n | 0));
}

/**
 * Parse the fractional part of a number (decimal point and optional digits,
 * followed by end of string).  Returns the fractional value into *frac.
 *
 * Returns 0 if successful, DTERR code if bogus input detected.
 */
export function ParseFraction(cp_in: Ptr, frac: Arr<number>): number {
  const cp = [cp_in];
  // Caller should always pass the start of the fraction part
  // We want to allow just "." with no digits, but some versions of strtod
  // will report EINVAL for that, so special-case it.
  if (cp[0].$i8(1) === 0 /* \x0 */) {
    frac[0] = 0;
  } else {
    // On the other hand, let's reject anything that's not digits after
    // the ".".  strtod is happy with input like ".123e9", but that'd
    // break callers' expectation that the result is in 0..1.  (It's quite
    // difficult to get here with such input, but not impossible.)
    if (strspn(cp[0].$add(1), $("0123456789")) !== strlen(cp[0].$add(1))) {
      return DTERR_BAD_FORMAT;
    }
    set_errno(0);
    frac[0] = strtod(cp[0], cp);
    // check for parse failure (probably redundant given prior check)
    if (cp[0].$i8(0) !== 0 /* \x0 */ || errno !== 0) {
      return DTERR_BAD_FORMAT;
    }
  }
  return 0;
}

/**
 * Fetch a fractional-second value with suitable error checking.
 * Same as ParseFraction except we convert the result to integer microseconds.
 */
export function ParseFractionalSecond(cp: Ptr, fsec: Arr<fsec_t>): number {
  const frac = [0];
  let dterr: number = 0;
  dterr = ParseFraction(cp, frac);
  if (dterr) {
    return dterr;
  }
  fsec[0] = Math.trunc(rint(frac[0] * 1000000));
  return 0;
}

/**
 * ParseDateTime()
 * Break string into tokens based on a date/time context.
 * Returns 0 if successful, DTERR code if bogus input detected.
 *
 * timestr - the input string
 * workbuf - workspace for field string storage. This must be
 *  larger than the largest legal input for this datetime type --
 *  some additional space will be needed to NUL terminate fields.
 * buflen - the size of workbuf
 * field[] - pointers to field strings are returned in this array
 * ftype[] - field type indicators are returned in this array
 * maxfields - dimensions of the above two arrays
 * *numfields - set to the actual number of fields detected
 *
 * The fields extracted from the input are stored as separate,
 * null-terminated strings in the workspace at workbuf. Any text is
 * converted to lower case.
 *
 * Several field types are assigned:
 * DTK_NUMBER - digits and (possibly) a decimal point
 * DTK_DATE - digits and two delimiters, or digits and text
 * DTK_TIME - digits, colon delimiters, and possibly a decimal point
 * DTK_STRING - text (no digits or punctuation)
 * DTK_SPECIAL - leading "+" or "-" followed by text
 * DTK_TZ - leading "+" or "-" followed by digits (also eats ':', '.', '-')
 *
 * Note that some field types can hold unexpected items:
 * DTK_NUMBER can hold date fields (yy.ddd)
 * DTK_STRING can hold months (January) and time zones (PST)
 * DTK_DATE can hold time zone names (America/New_York, GMT-8)
 */
export function ParseDateTime(timestr: Ptr, workbuf: Ptr, buflen: number, field: Arr<Ptr>, ftype: Arr<number>, maxfields: number, numfields: Arr<number>): number {
  let nf: number = 0;
  let cp$: Mem = memOf(timestr), cp = offOf(timestr);
  let bufp$: Mem = memOf(workbuf), bufp = offOf(workbuf);
  const bufend: Ptr = workbuf.$add(buflen);
  // Set the character pointed-to by "bufptr" to "newchar", and increment
  // "bufptr". "end" gives the end of the buffer -- we return an error if
  // there is no space left to append a character to the buffer. Note that
  // "bufptr" is evaluated twice.
  // outer loop through fields
  while (cp$.i8[cp] !== 0 /* \x0 */) {
    // Ignore spaces between fields
    if (__ctype_b_loc()[0][cp$.i8[cp] & 0xff] & _ISspace) {
      cp++;
      continue;
    }
    // Record start of current field
    if (nf >= maxfields) {
      return DTERR_BAD_FORMAT;
    }
    field[nf] = ptrTo(bufp$, bufp);
    // leading digit? then date or time
    if (__ctype_b_loc()[0][cp$.i8[cp] & 0xff] & _ISdigit) {
      if (bufp + 1 >= bufend.$o) {
        return -1;
      }
      bufp$.i8[bufp++] = cp$.i8[cp++];
      while (__ctype_b_loc()[0][cp$.i8[cp] & 0xff] & _ISdigit) {
        if (bufp + 1 >= bufend.$o) {
          return -1;
        }
        bufp$.i8[bufp++] = cp$.i8[cp++];
      }
      // time field?
      if (cp$.i8[cp] === 58 /* ':' */) {
        ftype[nf] = DTK_TIME;
        if (bufp + 1 >= bufend.$o) {
          return -1;
        }
        bufp$.i8[bufp++] = cp$.i8[cp++];
        while ((__ctype_b_loc()[0][cp$.i8[cp] & 0xff] & _ISdigit) !== 0 || cp$.i8[cp] === 58 /* ':' */ || cp$.i8[cp] === 46 /* '.' */) {
          if (bufp + 1 >= bufend.$o) {
            return -1;
          }
          bufp$.i8[bufp++] = cp$.i8[cp++];
        }
      // date field? allow embedded text month
      } else if (cp$.i8[cp] === 45 /* '-' */ || cp$.i8[cp] === 47 /* \x2f */ || cp$.i8[cp] === 46 /* '.' */) {
        // save delimiting character to use later
        const delim: number = cp$.i8[cp];
        if (bufp + 1 >= bufend.$o) {
          return -1;
        }
        bufp$.i8[bufp++] = cp$.i8[cp++];
        // second field is all digits? then no embedded text month
        if (__ctype_b_loc()[0][cp$.i8[cp] & 0xff] & _ISdigit) {
          ftype[nf] = delim === 46 /* '.' */ ? DTK_NUMBER : DTK_DATE;
          while (__ctype_b_loc()[0][cp$.i8[cp] & 0xff] & _ISdigit) {
            if (bufp + 1 >= bufend.$o) {
              return -1;
            }
            bufp$.i8[bufp++] = cp$.i8[cp++];
          }
          // insist that the delimiters match to get a three-field
          // date.
          if (cp$.i8[cp] === delim) {
            ftype[nf] = DTK_DATE;
            if (bufp + 1 >= bufend.$o) {
              return -1;
            }
            bufp$.i8[bufp++] = cp$.i8[cp++];
            while ((__ctype_b_loc()[0][cp$.i8[cp] & 0xff] & _ISdigit) !== 0 || cp$.i8[cp] === delim) {
              if (bufp + 1 >= bufend.$o) {
                return -1;
              }
              bufp$.i8[bufp++] = cp$.i8[cp++];
            }
          }
        } else {
          ftype[nf] = DTK_DATE;
          while ((__ctype_b_loc()[0][cp$.i8[cp] & 0xff] & _ISalnum) !== 0 || cp$.i8[cp] === delim) {
            if (bufp + 1 >= bufend.$o) {
              return -1;
            }
            bufp$.i8[bufp++] = toInt8(pg_tolower(cp$.i8[cp++] & 0xff));
          }
        }
      } else {
        // otherwise, number only and will determine year, month, day, or
        // concatenated fields later...
        ftype[nf] = DTK_NUMBER;
      }
    // Leading decimal point? Then fractional seconds...
    } else if (cp$.i8[cp] === 46 /* '.' */) {
      if (bufp + 1 >= bufend.$o) {
        return -1;
      }
      bufp$.i8[bufp++] = cp$.i8[cp++];
      while (__ctype_b_loc()[0][cp$.i8[cp] & 0xff] & _ISdigit) {
        if (bufp + 1 >= bufend.$o) {
          return -1;
        }
        bufp$.i8[bufp++] = cp$.i8[cp++];
      }
      ftype[nf] = DTK_NUMBER;
    // text? then date string, month, day of week, special, or timezone
    } else if (__ctype_b_loc()[0][cp$.i8[cp] & 0xff] & _ISalpha) {
      let is_date: boolean = false;
      ftype[nf] = DTK_STRING;
      if (bufp + 1 >= bufend.$o) {
        return -1;
      }
      bufp$.i8[bufp++] = toInt8(pg_tolower(cp$.i8[cp++] & 0xff));
      while (__ctype_b_loc()[0][cp$.i8[cp] & 0xff] & _ISalpha) {
        if (bufp + 1 >= bufend.$o) {
          return -1;
        }
        bufp$.i8[bufp++] = toInt8(pg_tolower(cp$.i8[cp++] & 0xff));
      }
      // Dates can have embedded '-', '/', or '.' separators.  It could
      // also be a timezone name containing embedded '/', '+', '-', '_',
      // or ':' (but '_' or ':' can't be the first punctuation). If the
      // next character is a digit or '+', we need to check whether what
      // we have so far is a recognized non-timezone keyword --- if so,
      // don't believe that this is the start of a timezone.
      is_date = false;
      if (cp$.i8[cp] === 45 /* '-' */ || cp$.i8[cp] === 47 /* \x2f */ || cp$.i8[cp] === 46 /* '.' */) {
        is_date = true;
      } else if (cp$.i8[cp] === 43 /* '+' */ || (__ctype_b_loc()[0][cp$.i8[cp] & 0xff] & _ISdigit) !== 0) {
        bufp$.i8[bufp] = 0 /* \x0 */; // null-terminate current field value
        // we need search only the core token table, not TZ names
        if (datebsearch(field[nf], datetktbl, szdatetktbl) === null) {
          is_date = true;
        }
      }
      if (is_date) {
        ftype[nf] = DTK_DATE;
        do {
          if (bufp + 1 >= bufend.$o) {
            return -1;
          }
          bufp$.i8[bufp++] = toInt8(pg_tolower(cp$.i8[cp++] & 0xff));
        } while (cp$.i8[cp] === 43 /* '+' */ || cp$.i8[cp] === 45 /* '-' */ || cp$.i8[cp] === 47 /* \x2f */ || cp$.i8[cp] === 95 /* '_' */ || cp$.i8[cp] === 46 /* '.' */ || cp$.i8[cp] === 58 /* ':' */ || (__ctype_b_loc()[0][cp$.i8[cp] & 0xff] & _ISalnum) !== 0);
      }
    // sign? then special or numeric timezone
    } else if (cp$.i8[cp] === 43 /* '+' */ || cp$.i8[cp] === 45 /* '-' */) {
      if (bufp + 1 >= bufend.$o) {
        return -1;
      }
      bufp$.i8[bufp++] = cp$.i8[cp++];
      // soak up leading whitespace
      while (__ctype_b_loc()[0][cp$.i8[cp] & 0xff] & _ISspace) {
        cp++;
      }
      // numeric timezone?
      // note that "DTK_TZ" could also be a signed float or yyyy-mm
      if (__ctype_b_loc()[0][cp$.i8[cp] & 0xff] & _ISdigit) {
        ftype[nf] = DTK_TZ;
        if (bufp + 1 >= bufend.$o) {
          return -1;
        }
        bufp$.i8[bufp++] = cp$.i8[cp++];
        while ((__ctype_b_loc()[0][cp$.i8[cp] & 0xff] & _ISdigit) !== 0 || cp$.i8[cp] === 58 /* ':' */ || cp$.i8[cp] === 46 /* '.' */ || cp$.i8[cp] === 45 /* '-' */) {
          if (bufp + 1 >= bufend.$o) {
            return -1;
          }
          bufp$.i8[bufp++] = cp$.i8[cp++];
        }
      // special?
      } else if (__ctype_b_loc()[0][cp$.i8[cp] & 0xff] & _ISalpha) {
        ftype[nf] = DTK_SPECIAL;
        if (bufp + 1 >= bufend.$o) {
          return -1;
        }
        bufp$.i8[bufp++] = toInt8(pg_tolower(cp$.i8[cp++] & 0xff));
        while (__ctype_b_loc()[0][cp$.i8[cp] & 0xff] & _ISalpha) {
          if (bufp + 1 >= bufend.$o) {
            return -1;
          }
          bufp$.i8[bufp++] = toInt8(pg_tolower(cp$.i8[cp++] & 0xff));
        }
      } else {
        // otherwise something wrong...
        return DTERR_BAD_FORMAT;
      }
    // ignore other punctuation but use as delimiter
    } else if (__ctype_b_loc()[0][cp$.i8[cp] & 0xff] & _ISpunct) {
      cp++;
      continue;
    } else {
      // otherwise, something is not right...
      return DTERR_BAD_FORMAT;
    }
    // force in a delimiter after each field
    bufp$.i8[bufp++] = 0 /* \x0 */;
    nf++;
  }
  numfields[0] = nf;
  return 0;
}

/**
 * DecodeDateTime()
 * Interpret previously parsed fields for general date and time.
 * Return 0 if full date, 1 if only time, and negative DTERR code if problems.
 * (Currently, all callers treat 1 as an error return too.)
 *
 * Inputs are field[] and ftype[] arrays, of length nf.
 * Other arguments are outputs.
 *
 *   External format(s):
 *       "<weekday> <month>-<day>-<year> <hour>:<minute>:<second>"
 *       "Fri Feb-7-1997 15:23:27"
 *       "Feb-7-1997 15:23:27"
 *       "2-7-1997 15:23:27"
 *       "1997-2-7 15:23:27"
 *       "1997.038 15:23:27"    (day of year 1-366)
 *   Also supports input in compact time:
 *       "970207 152327"
 *       "97038 152327"
 *       "20011225T040506.789-07"
 *
 * Use the system-provided functions to get the current time zone
 * if not specified in the input string.
 *
 * If the date is outside the range of pg_time_t (in practice that could only
 * happen if pg_time_t is just 32 bits), then assume UTC time zone - thomas
 * 1997-05-27
 */
export function DecodeDateTime(field: Arr<Ptr>, ftype: Arr<number>, nf: number, dtype: Arr<number>, tm: pg_tm, fsec: Arr<fsec_t>, tzp: Arr<number>, extra: DateTimeErrorExtra): number {
  let fmask: number = 0;
  const tmask = [0];
  const type = [0];
  let ptype: number = 0; // "prefix type" for ISO and Julian formats
  let i: number = 0;
  const val = [0];
  let dterr: number = 0;
  let mer: number = HR24;
  let haveTextMonth: boolean = false;
  let isjulian: boolean = false;
  const is2digits = [false];
  let bc: boolean = false;
  let namedTz: pg_tz = null;
  let abbrevTz: pg_tz = null;
  const valtz = [null] as Arr<pg_tz>;
  let abbrev: Ptr = null;
  // We'll insist on at least all of the date fields, but initialize the
  // remaining fields in case they are not set later...
  dtype[0] = DTK_DATE;
  tm.tm_hour = 0;
  tm.tm_min = 0;
  tm.tm_sec = 0;
  fsec[0] = 0;
  // don't know daylight savings time status apriori
  tm.tm_isdst = -1;
  if (tzp !== null) {
    tzp[0] = 0;
  }
  const cur_tm = new pg_tm();
  for (i = 0; i < nf; i++) {
    switch (ftype[i]) {
      case DTK_DATE:
        // Integral julian day with attached time zone? All other
        // forms with JD will be separated into distinct fields, so we
        // handle just this case here.
        if (ptype === DTK_JULIAN) {
          const cp = [null] as Arr<Ptr>;
          let jday: number = 0;
          if (tzp === null) {
            return DTERR_BAD_FORMAT;
          }
          set_errno(0);
          jday = strtoint(field[i], cp, 10);
          if (errno === ERANGE || jday < 0) {
            return DTERR_FIELD_OVERFLOW;
          }
          j2date(jday, tm.tm_year$, tm.tm_mon$, tm.tm_mday$);
          isjulian = true;
          // Get the time zone from the end of the string
          dterr = DecodeTimezone(cp[0], tzp);
          if (dterr) {
            return dterr;
          }
          tmask[0] = 31790;
          ptype = 0;
          break;
        // Already have a date? Then this might be a time zone name
        // with embedded punctuation (e.g. "America/New_York") or a
        // run-together time with trailing time zone (e.g. hhmmss-zz).
        // - thomas 2001-12-25
        //
        // We consider it a time zone if we already have month & day.
        // This is to allow the form "mmm dd hhmmss tz year", which
        // we've historically accepted.
        } else if (ptype !== 0 || (fmask & 10) === 10) {
          // No time zone accepted? Then quit...
          if (tzp === null) {
            return DTERR_BAD_FORMAT;
          }
          if ((__ctype_b_loc()[0][field[i].$i8(0) & 0xff] & _ISdigit) !== 0 || ptype !== 0) {
            let cp: Ptr = null;
            // Allow a preceding "t" field, but no other units.
            if (ptype !== 0) {
              // Sanity check; should not fail this test
              if (ptype !== DTK_TIME) {
                return DTERR_BAD_FORMAT;
              }
              ptype = 0;
            }
            // Starts with a digit but we already have a time
            // field? Then we are in trouble with a date and time
            // already...
            if ((fmask & DTK_TIME_M) === DTK_TIME_M) {
              return DTERR_BAD_FORMAT;
            }
            if ((cp = strchr(field[i], 45 /* '-' */)) === null) {
              return DTERR_BAD_FORMAT;
            }
            // Get the time zone from the end of the string
            dterr = DecodeTimezone(cp, tzp);
            if (dterr) {
              return dterr;
            }
            cp.$m.i8[cp.$o] = 0 /* \x0 */;
            // Then read the rest of the field as a concatenated
            // time
            dterr = DecodeNumberField(strlen(field[i]) | 0, field[i], fmask, tmask, tm, fsec, is2digits);
            if (dterr < 0) {
              return dterr;
            }
            // modify tmask after returning from
            // DecodeNumberField()
            tmask[0] |= 32;
          } else {
            namedTz = pg_tzset(field[i]);
            if (namedTz === null) {
              extra.dtee_timezone = field[i];
              return DTERR_BAD_TIMEZONE;
            }
            // we'll apply the zone setting below
            tmask[0] = 32;
          }
        } else {
          dterr = DecodeDate(field[i], fmask, tmask, is2digits, tm);
          if (dterr) {
            return dterr;
          }
        }
        break;
      case DTK_TIME:
        // This might be an ISO time following a "t" field.
        if (ptype !== 0) {
          // Sanity check; should not fail this test
          if (ptype !== DTK_TIME) {
            return DTERR_BAD_FORMAT;
          }
          ptype = 0;
        }
        dterr = DecodeTime(field[i], fmask, INTERVAL_FULL_RANGE, tmask, tm, fsec);
        if (dterr) {
          return dterr;
        }
        // check for time overflow
        if (time_overflows(tm.tm_hour, tm.tm_min, tm.tm_sec, fsec[0])) {
          return DTERR_FIELD_OVERFLOW;
        }
        break;
      case DTK_TZ:
        {
          const tz = [0];
          if (tzp === null) {
            return DTERR_BAD_FORMAT;
          }
          dterr = DecodeTimezone(field[i], tz);
          if (dterr) {
            return dterr;
          }
          tzp[0] = tz[0];
          tmask[0] = 32;
        }
        break;
      case DTK_NUMBER:
        // Deal with cases where previous field labeled this one
        if (ptype !== 0) {
          const cp = [null] as Arr<Ptr>;
          let value: number = 0;
          set_errno(0);
          value = strtoint(field[i], cp, 10);
          if (errno === ERANGE) {
            return DTERR_FIELD_OVERFLOW;
          }
          if (cp[0].$i8(0) !== 46 /* '.' */ && cp[0].$i8(0) !== 0 /* \x0 */) {
            return DTERR_BAD_FORMAT;
          }
          switch (ptype) {
            case DTK_JULIAN:
              // previous field was a label for "julian date"
              if (value < 0) {
                return DTERR_FIELD_OVERFLOW;
              }
              tmask[0] = DTK_DATE_M;
              j2date(value, tm.tm_year$, tm.tm_mon$, tm.tm_mday$);
              isjulian = true;
              // fractional Julian Day?
              if (cp[0].$i8(0) === 46 /* '.' */) {
                const time = [0];
                dterr = ParseFraction(cp[0], time);
                if (dterr) {
                  return dterr;
                }
                time[0] *= USECS_PER_DAY;
                dt2time(BigInt(Math.trunc(time[0])), tm.tm_hour$, tm.tm_min$, tm.tm_sec$, fsec);
                tmask[0] |= DTK_TIME_M;
              }
              break;
            case DTK_TIME:
              // previous field was "t" for ISO time
              dterr = DecodeNumberField(strlen(field[i]) | 0, field[i], fmask | DTK_DATE_M, tmask, tm, fsec, is2digits);
              if (dterr < 0) {
                return dterr;
              }
              if (tmask[0] !== DTK_TIME_M) {
                return DTERR_BAD_FORMAT;
              }
              break;
            default:
              return DTERR_BAD_FORMAT;
              break;
          }
          ptype = 0;
          dtype[0] = DTK_DATE;
        } else {
          let cp: Ptr = null;
          let flen: number = 0;
          flen = strlen(field[i]) | 0;
          cp = strchr(field[i], 46 /* '.' */);
          // Embedded decimal and no date yet?
          if (cp !== null && (fmask & DTK_DATE_M) === 0) {
            dterr = DecodeDate(field[i], fmask, tmask, is2digits, tm);
            if (dterr) {
              return dterr;
            }
          // embedded decimal and several digits before?
          } else if (cp !== null && flen - strlen(cp) > 2) {
            // Interpret as a concatenated date or time Set the
            // type field to allow decoding other fields later.
            // Example: 20011223 or 040506
            dterr = DecodeNumberField(flen, field[i], fmask, tmask, tm, fsec, is2digits);
            if (dterr < 0) {
              return dterr;
            }
          // Is this a YMD or HMS specification, or a year number?
          // YMD and HMS are required to be six digits or more, so
          // if it is 5 digits, it is a year.  If it is six or more
          // digits, we assume it is YMD or HMS unless no date and
          // no time values have been specified.  This forces 6+
          // digit years to be at the end of the string, or to use
          // the ISO date specification.
          } else if (flen >= 6 && ((fmask & DTK_DATE_M) === 0 || (fmask & DTK_TIME_M) === 0)) {
            dterr = DecodeNumberField(flen, field[i], fmask, tmask, tm, fsec, is2digits);
            if (dterr < 0) {
              return dterr;
            }
          } else {
            // otherwise it is a single date/time field...
            dterr = DecodeNumber(flen, field[i], haveTextMonth, fmask, tmask, tm, fsec, is2digits);
            if (dterr) {
              return dterr;
            }
          }
        }
        break;
      case DTK_STRING:
      case DTK_SPECIAL:
        // timezone abbrevs take precedence over built-in tokens
        dterr = DecodeTimezoneAbbrev(i, field[i], type, val, valtz, extra);
        if (dterr) {
          return dterr;
        }
        if (type[0] === UNKNOWN_FIELD) {
          type[0] = DecodeSpecial(i, field[i], val);
        }
        if (type[0] === IGNORE_DTF) {
          continue;
        }
        tmask[0] = 0x1 << type[0];
        switch (type[0]) {
          case RESERV:
            switch (val[0]) {
              case DTK_NOW:
                tmask[0] = 31790;
                dtype[0] = DTK_DATE;
                GetCurrentTimeUsec(tm, fsec, tzp);
                break;
              case DTK_YESTERDAY:
                tmask[0] = DTK_DATE_M;
                dtype[0] = DTK_DATE;
                GetCurrentDateTime(cur_tm);
                j2date(date2j(cur_tm.tm_year, cur_tm.tm_mon, cur_tm.tm_mday) - 1, tm.tm_year$, tm.tm_mon$, tm.tm_mday$);
                break;
              case DTK_TODAY:
                tmask[0] = DTK_DATE_M;
                dtype[0] = DTK_DATE;
                GetCurrentDateTime(cur_tm);
                tm.tm_year = cur_tm.tm_year;
                tm.tm_mon = cur_tm.tm_mon;
                tm.tm_mday = cur_tm.tm_mday;
                break;
              case DTK_TOMORROW:
                tmask[0] = DTK_DATE_M;
                dtype[0] = DTK_DATE;
                GetCurrentDateTime(cur_tm);
                j2date(date2j(cur_tm.tm_year, cur_tm.tm_mon, cur_tm.tm_mday) + 1, tm.tm_year$, tm.tm_mon$, tm.tm_mday$);
                break;
              case DTK_ZULU:
                tmask[0] = DTK_TIME_M | 32;
                dtype[0] = DTK_DATE;
                tm.tm_hour = 0;
                tm.tm_min = 0;
                tm.tm_sec = 0;
                if (tzp !== null) {
                  tzp[0] = 0;
                }
                break;
              case DTK_EPOCH:
              case DTK_LATE:
              case DTK_EARLY:
                tmask[0] = 31790;
                dtype[0] = val[0];
                // caller ignores tm for these dtype codes
                break;
              default:
                throw elog(21, $c, 1392, 'DecodeDateTime')("unrecognized RESERV datetime token: %d", val[0]);
            }
            break;
          case MONTH:
            // already have a (numeric) month? then see if we can
            // substitute...
            if ((fmask & 2) !== 0 && !haveTextMonth && (fmask & 8) === 0 && tm.tm_mon >= 1 && tm.tm_mon <= 31) {
              tm.tm_mday = tm.tm_mon;
              tmask[0] = 8;
            }
            haveTextMonth = true;
            tm.tm_mon = val[0];
            break;
          case DTZMOD:
            // daylight savings time modifier (solves "MET DST"
            // syntax)
            tmask[0] |= 64;
            tm.tm_isdst = 1;
            if (tzp === null) {
              return DTERR_BAD_FORMAT;
            }
            tzp[0] -= val[0];
            break;
          case DTZ:
            // set mask for TZ here _or_ check for DTZ later when
            // getting default timezone
            tmask[0] |= 32;
            tm.tm_isdst = 1;
            if (tzp === null) {
              return DTERR_BAD_FORMAT;
            }
            tzp[0] = -val[0];
            break;
          case TZ:
            tm.tm_isdst = 0;
            if (tzp === null) {
              return DTERR_BAD_FORMAT;
            }
            tzp[0] = -val[0];
            break;
          case DYNTZ:
            tmask[0] |= 32;
            if (tzp === null) {
              return DTERR_BAD_FORMAT;
            }
            // we'll determine the actual offset later
            abbrevTz = valtz[0];
            abbrev = field[i];
            break;
          case AMPM:
            mer = val[0];
            break;
          case ADBC:
            bc = val[0] === BC;
            break;
          case DOW:
            tm.tm_wday = val[0];
            break;
          case UNITS:
            tmask[0] = 0;
            // reject consecutive unhandled units
            if (ptype !== 0) {
              return DTERR_BAD_FORMAT;
            }
            ptype = val[0];
            break;
          case ISOTIME:
            // This is a filler field "t" indicating that the next
            // field is time. Try to verify that this is sensible.
            tmask[0] = 0;
            // No preceding date? Then quit...
            if ((fmask & DTK_DATE_M) !== DTK_DATE_M) {
              return DTERR_BAD_FORMAT;
            }
            // reject consecutive unhandled units
            if (ptype !== 0) {
              return DTERR_BAD_FORMAT;
            }
            ptype = val[0];
            break;
          case UNKNOWN_FIELD:
            // Before giving up and declaring error, check to see
            // if it is an all-alpha timezone name.
            namedTz = pg_tzset(field[i]);
            if (namedTz === null) {
              return DTERR_BAD_FORMAT;
            }
            // we'll apply the zone setting below
            tmask[0] = 32;
            break;
          default:
            return DTERR_BAD_FORMAT;
        }
        break;
      default:
        return DTERR_BAD_FORMAT;
    }
    if (tmask[0] & fmask) {
      return DTERR_BAD_FORMAT;
    }
    fmask |= tmask[0];
  }
  // end loop over fields
  // reject if prefix type appeared and was never handled
  if (ptype !== 0) {
    return DTERR_BAD_FORMAT;
  }
  // do additional checking for normal date specs (but not "infinity" etc)
  if (dtype[0] === DTK_DATE) {
    // do final checking/adjustment of Y/M/D fields
    dterr = ValidateDate(fmask, isjulian, is2digits[0], bc, tm);
    if (dterr) {
      return dterr;
    }
    // handle AM/PM
    if (mer !== HR24 && tm.tm_hour > Math.trunc(HOURS_PER_DAY / 2)) {
      return DTERR_FIELD_OVERFLOW;
    }
    if (mer === AM && tm.tm_hour === Math.trunc(HOURS_PER_DAY / 2)) {
      tm.tm_hour = 0;
    } else if (mer === PM && tm.tm_hour !== Math.trunc(HOURS_PER_DAY / 2)) {
      tm.tm_hour += Math.trunc(HOURS_PER_DAY / 2);
    }
    // check for incomplete input
    if ((fmask & DTK_DATE_M) !== DTK_DATE_M) {
      if ((fmask & DTK_TIME_M) === DTK_TIME_M) {
        return 1;
      }
      return DTERR_BAD_FORMAT;
    }
    // If we had a full timezone spec, compute the offset (we could not do
    // it before, because we need the date to resolve DST status).
    if (namedTz !== null) {
      // daylight savings time modifier disallowed with full TZ
      if (fmask & 268435456) {
        return DTERR_BAD_FORMAT;
      }
      tzp[0] = DetermineTimeZoneOffset(tm, namedTz);
    }
    // Likewise, if we had a dynamic timezone abbreviation, resolve it
    // now.
    if (abbrevTz !== null) {
      // daylight savings time modifier disallowed with dynamic TZ
      if (fmask & 268435456) {
        return DTERR_BAD_FORMAT;
      }
      tzp[0] = DetermineTimeZoneAbbrevOffset(tm, abbrev, abbrevTz);
    }
    // timezone not specified? then use session timezone
    if (tzp !== null && (fmask & 32) === 0) {
      // daylight savings time modifier but no standard timezone? then
      // error
      if (fmask & 268435456) {
        return DTERR_BAD_FORMAT;
      }
      tzp[0] = DetermineTimeZoneOffset(tm, session_timezone);
    }
  }
  return 0;
}

/**
 * DetermineTimeZoneOffset()
 *
 * Given a struct pg_tm in which tm_year, tm_mon, tm_mday, tm_hour, tm_min,
 * and tm_sec fields are set, and a zic-style time zone definition, determine
 * the applicable GMT offset and daylight-savings status at that time.
 * Set the struct pg_tm's tm_isdst field accordingly, and return the GMT
 * offset as the function result.
 *
 * Note: if the date is out of the range we can deal with, we return zero
 * as the GMT offset and set tm_isdst = 0.  We don't throw an error here,
 * though probably some higher-level code will.
 */
export function DetermineTimeZoneOffset(tm: pg_tm, tzp: pg_tz): number {
  const t = [0];
  return DetermineTimeZoneOffsetInternal(tm, tzp, t);
}

/**
 * DetermineTimeZoneOffsetInternal()
 *
 * As above, but also return the actual UTC time imputed to the date/time
 * into *tp.
 *
 * In event of an out-of-range date, we punt by returning zero into *tp.
 * This is okay for the immediate callers but is a good reason for not
 * exposing this worker function globally.
 *
 * Note: it might seem that we should use mktime() for this, but bitter
 * experience teaches otherwise.  This code is much faster than most versions
 * of mktime(), anyway.
 */
export function DetermineTimeZoneOffsetInternal(tm: pg_tm, tzp: pg_tz, tp: Arr<pg_time_t>): number {
  let date: number = 0;
  let sec: number = 0;
  let day: pg_time_t = 0;
  let mytime: pg_time_t = 0;
  let prevtime = [0];
  let boundary = [0];
  let beforetime: pg_time_t = 0;
  let aftertime: pg_time_t = 0;
  let before_gmtoff = [0];
  let after_gmtoff = [0];
  let before_isdst = [0];
  let after_isdst = [0];
  let res: number = 0;
  overflow: {
    // First, generate the pg_time_t value corresponding to the given
    // y/m/d/h/m/s taken as GMT time.  If this overflows, punt and decide the
    // timezone is GMT.  (For a valid Julian date, integer overflow should be
    // impossible with 64-bit pg_time_t, but let's check for safety.)
    if (!((tm.tm_year > -4713 || tm.tm_year === -4713 && tm.tm_mon >= 11) && (tm.tm_year < 5874898 || tm.tm_year === 5874898 && tm.tm_mon < 6))) {
      break overflow;
    }
    date = date2j(tm.tm_year, tm.tm_mon, tm.tm_mday) - UNIX_EPOCH_JDATE;
    day = date * SECS_PER_DAY;
    if (Math.trunc(day / SECS_PER_DAY) !== date) {
      break overflow;
    }
    sec = tm.tm_sec + (tm.tm_min + tm.tm_hour * MINS_PER_HOUR) * SECS_PER_MINUTE;
    mytime = day + sec;
    // since sec >= 0, overflow could only be from +day to -mytime
    if (mytime < 0 && day > 0) {
      break overflow;
    }
    // Find the DST time boundary just before or following the target time. We
    // assume that all zones have GMT offsets less than 24 hours, and that DST
    // boundaries can't be closer together than 48 hours, so backing up 24
    // hours and finding the "next" boundary will work.
    prevtime[0] = mytime - SECS_PER_DAY;
    if (mytime < 0 && prevtime[0] > 0) {
      break overflow;
    }
    res = pg_next_dst_boundary(prevtime, before_gmtoff, before_isdst, boundary, after_gmtoff, after_isdst, tzp);
    if (res < 0) {
      break overflow;
    }
    // failure?
    if (res === 0) {
      // Non-DST zone, life is simple
      tm.tm_isdst = before_isdst[0];
      tp[0] = mytime - before_gmtoff[0];
      return -(before_gmtoff[0] | 0);
    }
    // Form the candidate pg_time_t values with local-time adjustment
    beforetime = mytime - before_gmtoff[0];
    if (before_gmtoff[0] > 0 && mytime < 0 && beforetime > 0 || before_gmtoff[0] <= 0 && mytime > 0 && beforetime < 0) {
      break overflow;
    }
    aftertime = mytime - after_gmtoff[0];
    if (after_gmtoff[0] > 0 && mytime < 0 && aftertime > 0 || after_gmtoff[0] <= 0 && mytime > 0 && aftertime < 0) {
      break overflow;
    }
    // If both before or both after the boundary time, we know what to do. The
    // boundary time itself is considered to be after the transition, which
    // means we can accept aftertime == boundary in the second case.
    if (beforetime < boundary[0] && aftertime < boundary[0]) {
      tm.tm_isdst = before_isdst[0];
      tp[0] = beforetime;
      return -(before_gmtoff[0] | 0);
    }
    if (beforetime > boundary[0] && aftertime >= boundary[0]) {
      tm.tm_isdst = after_isdst[0];
      tp[0] = aftertime;
      return -(after_gmtoff[0] | 0);
    }
    // It's an invalid or ambiguous time due to timezone transition.  In a
    // spring-forward transition, prefer the "before" interpretation; in a
    // fall-back transition, prefer "after".  (We used to define and implement
    // this test as "prefer the standard-time interpretation", but that rule
    // does not help to resolve the behavior when both times are reported as
    // standard time; which does happen, eg Europe/Moscow in Oct 2014.  Also,
    // in some zones such as Europe/Dublin, there is widespread confusion
    // about which time offset is "standard" time, so it's fortunate that our
    // behavior doesn't depend on that.)
    if (beforetime > aftertime) {
      tm.tm_isdst = before_isdst[0];
      tp[0] = beforetime;
      return -(before_gmtoff[0] | 0);
    }
    tm.tm_isdst = after_isdst[0];
    tp[0] = aftertime;
    return -(after_gmtoff[0] | 0);
  }
  // Given date is out of range, so assume UTC
  tm.tm_isdst = 0;
  tp[0] = 0;
  return 0;
}

/**
 * DetermineTimeZoneAbbrevOffset()
 *
 * Determine the GMT offset and DST flag to be attributed to a dynamic
 * time zone abbreviation, that is one whose meaning has changed over time.
 * *tm contains the local time at which the meaning should be determined,
 * and tm->tm_isdst receives the DST flag.
 *
 * This differs from the behavior of DetermineTimeZoneOffset() in that a
 * standard-time or daylight-time abbreviation forces use of the corresponding
 * GMT offset even when the zone was then in DS or standard time respectively.
 * (However, that happens only if we can match the given abbreviation to some
 * abbreviation that appears in the IANA timezone data.  Otherwise, we fall
 * back to doing DetermineTimeZoneOffset().)
 */
export function DetermineTimeZoneAbbrevOffset(tm: pg_tm, abbr: Ptr, tzp: pg_tz): number {
  const t = [0];
  let zone_offset: number = 0;
  const abbr_offset = [0];
  const abbr_isdst = [0];
  // Compute the UTC time we want to probe at.  (In event of overflow, we'll
  // probe at the epoch, which is a bit random but probably doesn't matter.)
  zone_offset = DetermineTimeZoneOffsetInternal(tm, tzp, t);
  // Try to match the abbreviation to something in the zone definition.
  if (DetermineTimeZoneAbbrevOffsetInternal(t[0], abbr, tzp, abbr_offset, abbr_isdst)) {
    // Success, so use the abbrev-specific answers.
    tm.tm_isdst = abbr_isdst[0];
    return abbr_offset[0];
  }
  // No match, so use the answers we already got from
  // DetermineTimeZoneOffsetInternal.
  return zone_offset;
}

/**
 * DetermineTimeZoneAbbrevOffsetTS()
 *
 * As above but the probe time is specified as a TimestampTz (hence, UTC time),
 * and DST status is returned into *isdst rather than into tm->tm_isdst.
 */
export function DetermineTimeZoneAbbrevOffsetTS(ts: TimestampTz, abbr: Ptr, tzp: pg_tz, isdst: Arr<number>): number {
  const t: pg_time_t = timestamptz_to_time_t(ts);
  let zone_offset: number = 0;
  const abbr_offset = [0];
  const tz = [0];
  const fsec = [0];
  // If the abbrev matches anything in the zone data, this is pretty easy.
  if (DetermineTimeZoneAbbrevOffsetInternal(t, abbr, tzp, abbr_offset, isdst)) {
    return abbr_offset[0];
  }
  const tm = new pg_tm();
  // Else, break down the timestamp so we can use DetermineTimeZoneOffset.
  if (timestamp2tm(ts, tz, tm, fsec, null, tzp) !== 0) {
    throw ereport(21, $c, 1831, 'DetermineTimeZoneAbbrevOffsetTS')(errcode(134217858), errmsg("timestamp out of range"));
  }
  zone_offset = DetermineTimeZoneOffset(tm, tzp);
  isdst[0] = tm.tm_isdst;
  return zone_offset;
}

/**
 * DetermineTimeZoneAbbrevOffsetInternal()
 *
 * Workhorse for above two functions: work from a pg_time_t probe instant.
 * On success, return GMT offset and DST status into *offset and *isdst.
 */
export function DetermineTimeZoneAbbrevOffsetInternal(t_in: pg_time_t, abbr: Ptr, tzp: pg_tz, offset: Arr<number>, isdst: Arr<number>): boolean {
  const t = [t_in];
  let p$: Mem = null, p = 0;
  const gmtoff = [0];
  const upabbr = newBytes(256);
  // We need to force the abbrev to upper case
  strlcpy(upabbr, abbr, 256);
  for (p$ = memOf(upabbr), p = offOf(upabbr); p$.u8[p]; ptrTo(p$, p++)) {
    p$.u8[p] = pg_toupper(p$.u8[p]);
  }
  // Look up the abbrev's meaning at this time in this zone
  if (pg_interpret_timezone_abbrev(upabbr, t, gmtoff, isdst, tzp)) {
    // Change sign to agree with DetermineTimeZoneOffset()
    offset[0] = -gmtoff[0] | 0;
    return true;
  }
  return false;
}

/**
 * TimeZoneAbbrevIsKnown()
 *
 * Detect whether the given string is a time zone abbreviation that's known
 * in the specified TZDB timezone, and if so whether it's fixed or varying
 * meaning.  The match is not case-sensitive.
 */
export function TimeZoneAbbrevIsKnown(abbr: Ptr, tzp: pg_tz, isfixed: Arr<boolean>, offset: Arr<number>, isdst: Arr<number>): boolean {
  let p$: Mem = null, p = 0;
  const gmtoff = [0];
  const upabbr = newBytes(256);
  // We need to force the abbrev to upper case
  strlcpy(upabbr, abbr, 256);
  for (p$ = memOf(upabbr), p = offOf(upabbr); p$.u8[p]; ptrTo(p$, p++)) {
    p$.u8[p] = pg_toupper(p$.u8[p]);
  }
  // Look up the abbrev's meaning in this zone
  if (pg_timezone_abbrev_is_known(upabbr, isfixed, gmtoff, isdst, tzp)) {
    // Change sign to agree with DetermineTimeZoneOffset()
    offset[0] = -gmtoff[0] | 0;
    return true;
  }
  return false;
}

/**
 * DecodeTimeOnly()
 * Interpret parsed string as time fields only.
 * Returns 0 if successful, DTERR code if bogus input detected.
 *
 * Inputs are field[] and ftype[] arrays, of length nf.
 * Other arguments are outputs.
 *
 * Note that support for time zone is here for
 * SQL TIME WITH TIME ZONE, but it reveals
 * bogosity with SQL date/time standards, since
 * we must infer a time zone from current time.
 * - thomas 2000-03-10
 * Allow specifying date to get a better time zone,
 * if time zones are allowed. - thomas 2001-12-26
 */
export function DecodeTimeOnly(field: Arr<Ptr>, ftype: Arr<number>, nf: number, dtype: Arr<number>, tm: pg_tm, fsec: Arr<fsec_t>, tzp: Arr<number>, extra: DateTimeErrorExtra): number {
  let fmask: number = 0;
  const tmask = [0];
  const type = [0];
  let ptype: number = 0; // "prefix type" for ISO and Julian formats
  let i: number = 0;
  const val = [0];
  let dterr: number = 0;
  let isjulian: boolean = false;
  const is2digits = [false];
  let bc: boolean = false;
  let mer: number = HR24;
  let namedTz: pg_tz = null;
  let abbrevTz: pg_tz = null;
  let abbrev: Ptr = null;
  const valtz = [null] as Arr<pg_tz>;
  dtype[0] = DTK_TIME;
  tm.tm_hour = 0;
  tm.tm_min = 0;
  tm.tm_sec = 0;
  fsec[0] = 0;
  // don't know daylight savings time status apriori
  tm.tm_isdst = -1;
  if (tzp !== null) {
    tzp[0] = 0;
  }
  for (i = 0; i < nf; i++) {
    switch (ftype[i]) {
      case DTK_DATE:
        // Time zone not allowed? Then should not accept dates or time
        // zones no matter what else!
        if (tzp === null) {
          return DTERR_BAD_FORMAT;
        }
        // Under limited circumstances, we will accept a date...
        if (i === 0 && nf >= 2 && (ftype[nf - 1] === DTK_DATE || ftype[1] === DTK_TIME)) {
          dterr = DecodeDate(field[i], fmask, tmask, is2digits, tm);
          if (dterr) {
            return dterr;
          }
        } else {
          // otherwise, this is a time and/or time zone
          if (__ctype_b_loc()[0][field[i].$i8(0) & 0xff] & _ISdigit) {
            let cp: Ptr = null;
            // Starts with a digit but we already have a time
            // field? Then we are in trouble with time already...
            if ((fmask & DTK_TIME_M) === DTK_TIME_M) {
              return DTERR_BAD_FORMAT;
            }
            // Should not get here and fail. Sanity check only...
            if ((cp = strchr(field[i], 45 /* '-' */)) === null) {
              return DTERR_BAD_FORMAT;
            }
            // Get the time zone from the end of the string
            dterr = DecodeTimezone(cp, tzp);
            if (dterr) {
              return dterr;
            }
            cp.$m.i8[cp.$o] = 0 /* \x0 */;
            // Then read the rest of the field as a concatenated
            // time
            dterr = DecodeNumberField(strlen(field[i]) | 0, field[i], fmask | DTK_DATE_M, tmask, tm, fsec, is2digits);
            if (dterr < 0) {
              return dterr;
            }
            ftype[i] = dterr;
            tmask[0] |= 32;
          } else {
            namedTz = pg_tzset(field[i]);
            if (namedTz === null) {
              extra.dtee_timezone = field[i];
              return DTERR_BAD_TIMEZONE;
            }
            // we'll apply the zone setting below
            ftype[i] = DTK_TZ;
            tmask[0] = 32;
          }
        }
        break;
      case DTK_TIME:
        // This might be an ISO time following a "t" field.
        if (ptype !== 0) {
          if (ptype !== DTK_TIME) {
            return DTERR_BAD_FORMAT;
          }
          ptype = 0;
        }
        dterr = DecodeTime(field[i], fmask | DTK_DATE_M, INTERVAL_FULL_RANGE, tmask, tm, fsec);
        if (dterr) {
          return dterr;
        }
        break;
      case DTK_TZ:
        {
          const tz = [0];
          if (tzp === null) {
            return DTERR_BAD_FORMAT;
          }
          dterr = DecodeTimezone(field[i], tz);
          if (dterr) {
            return dterr;
          }
          tzp[0] = tz[0];
          tmask[0] = 32;
        }
        break;
      case DTK_NUMBER:
        // Deal with cases where previous field labeled this one
        if (ptype !== 0) {
          const cp = [null] as Arr<Ptr>;
          let value: number = 0;
          set_errno(0);
          value = strtoint(field[i], cp, 10);
          if (errno === ERANGE) {
            return DTERR_FIELD_OVERFLOW;
          }
          if (cp[0].$i8(0) !== 46 /* '.' */ && cp[0].$i8(0) !== 0 /* \x0 */) {
            return DTERR_BAD_FORMAT;
          }
          switch (ptype) {
            case DTK_JULIAN:
              // previous field was a label for "julian date"
              if (tzp === null) {
                return DTERR_BAD_FORMAT;
              }
              if (value < 0) {
                return DTERR_FIELD_OVERFLOW;
              }
              tmask[0] = DTK_DATE_M;
              j2date(value, tm.tm_year$, tm.tm_mon$, tm.tm_mday$);
              isjulian = true;
              if (cp[0].$i8(0) === 46 /* '.' */) {
                const time = [0];
                dterr = ParseFraction(cp[0], time);
                if (dterr) {
                  return dterr;
                }
                time[0] *= USECS_PER_DAY;
                dt2time(BigInt(Math.trunc(time[0])), tm.tm_hour$, tm.tm_min$, tm.tm_sec$, fsec);
                tmask[0] |= DTK_TIME_M;
              }
              break;
            case DTK_TIME:
              // previous field was "t" for ISO time
              dterr = DecodeNumberField(strlen(field[i]) | 0, field[i], fmask | DTK_DATE_M, tmask, tm, fsec, is2digits);
              if (dterr < 0) {
                return dterr;
              }
              ftype[i] = dterr;
              if (tmask[0] !== DTK_TIME_M) {
                return DTERR_BAD_FORMAT;
              }
              break;
            default:
              return DTERR_BAD_FORMAT;
              break;
          }
          ptype = 0;
          dtype[0] = DTK_DATE;
        } else {
          let cp: Ptr = null;
          let flen: number = 0;
          flen = strlen(field[i]) | 0;
          cp = strchr(field[i], 46 /* '.' */);
          // Embedded decimal?
          if (cp !== null) {
            // Under limited circumstances, we will accept a
            // date...
            if (i === 0 && nf >= 2 && ftype[nf - 1] === DTK_DATE) {
              dterr = DecodeDate(field[i], fmask, tmask, is2digits, tm);
              if (dterr) {
                return dterr;
              }
            // embedded decimal and several digits before?
            } else if (flen - strlen(cp) > 2) {
              // Interpret as a concatenated date or time Set
              // the type field to allow decoding other fields
              // later. Example: 20011223 or 040506
              dterr = DecodeNumberField(flen, field[i], fmask | DTK_DATE_M, tmask, tm, fsec, is2digits);
              if (dterr < 0) {
                return dterr;
              }
              ftype[i] = dterr;
            } else {
              return DTERR_BAD_FORMAT;
            }
          } else if (flen > 4) {
            dterr = DecodeNumberField(flen, field[i], fmask | DTK_DATE_M, tmask, tm, fsec, is2digits);
            if (dterr < 0) {
              return dterr;
            }
            ftype[i] = dterr;
          } else {
            // otherwise it is a single date/time field...
            dterr = DecodeNumber(flen, field[i], false, fmask | DTK_DATE_M, tmask, tm, fsec, is2digits);
            if (dterr) {
              return dterr;
            }
          }
        }
        break;
      case DTK_STRING:
      case DTK_SPECIAL:
        // timezone abbrevs take precedence over built-in tokens
        dterr = DecodeTimezoneAbbrev(i, field[i], type, val, valtz, extra);
        if (dterr) {
          return dterr;
        }
        if (type[0] === UNKNOWN_FIELD) {
          type[0] = DecodeSpecial(i, field[i], val);
        }
        if (type[0] === IGNORE_DTF) {
          continue;
        }
        tmask[0] = 0x1 << type[0];
        switch (type[0]) {
          case RESERV:
            switch (val[0]) {
              case DTK_NOW:
                tmask[0] = DTK_TIME_M;
                dtype[0] = DTK_TIME;
                GetCurrentTimeUsec(tm, fsec, null);
                break;
              case DTK_ZULU:
                tmask[0] = DTK_TIME_M | 32;
                dtype[0] = DTK_TIME;
                tm.tm_hour = 0;
                tm.tm_min = 0;
                tm.tm_sec = 0;
                tm.tm_isdst = 0;
                break;
              default:
                return DTERR_BAD_FORMAT;
            }
            break;
          case DTZMOD:
            // daylight savings time modifier (solves "MET DST"
            // syntax)
            tmask[0] |= 64;
            tm.tm_isdst = 1;
            if (tzp === null) {
              return DTERR_BAD_FORMAT;
            }
            tzp[0] -= val[0];
            break;
          case DTZ:
            // set mask for TZ here _or_ check for DTZ later when
            // getting default timezone
            tmask[0] |= 32;
            tm.tm_isdst = 1;
            if (tzp === null) {
              return DTERR_BAD_FORMAT;
            }
            tzp[0] = -val[0];
            ftype[i] = DTK_TZ;
            break;
          case TZ:
            tm.tm_isdst = 0;
            if (tzp === null) {
              return DTERR_BAD_FORMAT;
            }
            tzp[0] = -val[0];
            ftype[i] = DTK_TZ;
            break;
          case DYNTZ:
            tmask[0] |= 32;
            if (tzp === null) {
              return DTERR_BAD_FORMAT;
            }
            // we'll determine the actual offset later
            abbrevTz = valtz[0];
            abbrev = field[i];
            ftype[i] = DTK_TZ;
            break;
          case AMPM:
            mer = val[0];
            break;
          case ADBC:
            bc = val[0] === BC;
            break;
          case UNITS:
            tmask[0] = 0;
            // reject consecutive unhandled units
            if (ptype !== 0) {
              return DTERR_BAD_FORMAT;
            }
            ptype = val[0];
            break;
          case ISOTIME:
            tmask[0] = 0;
            // reject consecutive unhandled units
            if (ptype !== 0) {
              return DTERR_BAD_FORMAT;
            }
            ptype = val[0];
            break;
          case UNKNOWN_FIELD:
            // Before giving up and declaring error, check to see
            // if it is an all-alpha timezone name.
            namedTz = pg_tzset(field[i]);
            if (namedTz === null) {
              return DTERR_BAD_FORMAT;
            }
            // we'll apply the zone setting below
            tmask[0] = 32;
            break;
          default:
            return DTERR_BAD_FORMAT;
        }
        break;
      default:
        return DTERR_BAD_FORMAT;
    }
    if (tmask[0] & fmask) {
      return DTERR_BAD_FORMAT;
    }
    fmask |= tmask[0];
  }
  // end loop over fields
  // reject if prefix type appeared and was never handled
  if (ptype !== 0) {
    return DTERR_BAD_FORMAT;
  }
  // do final checking/adjustment of Y/M/D fields
  dterr = ValidateDate(fmask, isjulian, is2digits[0], bc, tm);
  if (dterr) {
    return dterr;
  }
  // handle AM/PM
  if (mer !== HR24 && tm.tm_hour > Math.trunc(HOURS_PER_DAY / 2)) {
    return DTERR_FIELD_OVERFLOW;
  }
  if (mer === AM && tm.tm_hour === Math.trunc(HOURS_PER_DAY / 2)) {
    tm.tm_hour = 0;
  } else if (mer === PM && tm.tm_hour !== Math.trunc(HOURS_PER_DAY / 2)) {
    tm.tm_hour += Math.trunc(HOURS_PER_DAY / 2);
  }
  // check for time overflow
  if (time_overflows(tm.tm_hour, tm.tm_min, tm.tm_sec, fsec[0])) {
    return DTERR_FIELD_OVERFLOW;
  }
  if ((fmask & DTK_TIME_M) !== DTK_TIME_M) {
    return DTERR_BAD_FORMAT;
  }
  // If we had a full timezone spec, compute the offset (we could not do it
  // before, because we may need the date to resolve DST status).
  if (namedTz !== null) {
    const gmtoff = [0];
    // daylight savings time modifier disallowed with full TZ
    if (fmask & 268435456) {
      return DTERR_BAD_FORMAT;
    }
    // if non-DST zone, we do not need to know the date
    if (pg_get_timezone_offset(namedTz, gmtoff)) {
      tzp[0] = -(gmtoff[0] | 0);
    } else {
      // a date has to be specified
      if ((fmask & DTK_DATE_M) !== DTK_DATE_M) {
        return DTERR_BAD_FORMAT;
      }
      tzp[0] = DetermineTimeZoneOffset(tm, namedTz);
    }
  }
  // Likewise, if we had a dynamic timezone abbreviation, resolve it now.
  if (abbrevTz !== null) {
    const tt = new pg_tm();
    const tmp: pg_tm = tt;
    // daylight savings time modifier but no standard timezone? then error
    if (fmask & 268435456) {
      return DTERR_BAD_FORMAT;
    }
    if ((fmask & DTK_DATE_M) === 0) {
      GetCurrentDateTime(tmp);
    } else {
      // a date has to be specified
      if ((fmask & DTK_DATE_M) !== DTK_DATE_M) {
        return DTERR_BAD_FORMAT;
      }
      tmp.tm_year = tm.tm_year;
      tmp.tm_mon = tm.tm_mon;
      tmp.tm_mday = tm.tm_mday;
    }
    tmp.tm_hour = tm.tm_hour;
    tmp.tm_min = tm.tm_min;
    tmp.tm_sec = tm.tm_sec;
    tzp[0] = DetermineTimeZoneAbbrevOffset(tmp, abbrev, abbrevTz);
    tm.tm_isdst = tmp.tm_isdst;
  }
  // timezone not specified? then use session timezone
  if (tzp !== null && (fmask & 32) === 0) {
    const tt = new pg_tm();
    const tmp: pg_tm = tt;
    // daylight savings time modifier but no standard timezone? then error
    if (fmask & 268435456) {
      return DTERR_BAD_FORMAT;
    }
    if ((fmask & DTK_DATE_M) === 0) {
      GetCurrentDateTime(tmp);
    } else {
      // a date has to be specified
      if ((fmask & DTK_DATE_M) !== DTK_DATE_M) {
        return DTERR_BAD_FORMAT;
      }
      tmp.tm_year = tm.tm_year;
      tmp.tm_mon = tm.tm_mon;
      tmp.tm_mday = tm.tm_mday;
    }
    tmp.tm_hour = tm.tm_hour;
    tmp.tm_min = tm.tm_min;
    tmp.tm_sec = tm.tm_sec;
    tzp[0] = DetermineTimeZoneOffset(tmp, session_timezone);
    tm.tm_isdst = tmp.tm_isdst;
  }
  return 0;
}

/**
 * DecodeDate()
 * Decode date string which includes delimiters.
 * Return 0 if okay, a DTERR code if not.
 *
 * str: field to be parsed
 * fmask: bitmask for field types already seen
 * *tmask: receives bitmask for fields found here
 * *is2digits: set to true if we find 2-digit year
 * *tm: field values are stored into appropriate members of this struct
 */
export function DecodeDate(str_in: Ptr, fmask: number, tmask: Arr<number>, is2digits: Arr<boolean>, tm: pg_tm): number {
  let str$ = memOf(str_in), str = offOf(str_in);
  const fsec = [0];
  let nf: number = 0;
  let i: number = 0;
  let len: number = 0;
  let dterr: number = 0;
  let haveTextMonth: boolean = false;
  let type: number = 0;
  const val = [0];
  const dmask = [0];
  tmask[0] = 0;
  const field: Arr<Ptr> = newArray(25, null);
  // parse this string...
  while (str$.i8[str] !== 0 /* \x0 */ && nf < MAXDATEFIELDS) {
    // skip field separators
    while (str$.i8[str] !== 0 /* \x0 */ && (__ctype_b_loc()[0][str$.i8[str] & 0xff] & _ISalnum) === 0) {
      str++;
    }
    if (str$.i8[str] === 0 /* \x0 */) {
      return DTERR_BAD_FORMAT; // end of string after separator
    }
    field[nf] = ptrTo(str$, str);
    if (__ctype_b_loc()[0][str$.i8[str] & 0xff] & _ISdigit) {
      while (__ctype_b_loc()[0][str$.i8[str] & 0xff] & _ISdigit) {
        str++;
      }
    } else if (__ctype_b_loc()[0][str$.i8[str] & 0xff] & _ISalpha) {
      while (__ctype_b_loc()[0][str$.i8[str] & 0xff] & _ISalpha) {
        str++;
      }
    }
    // Just get rid of any non-digit, non-alpha characters...
    if (str$.i8[str] !== 0 /* \x0 */) {
      str$.i8[str++] = 0 /* \x0 */;
    }
    nf++;
  }
  // look first for text fields, since that will be unambiguous month
  for (i = 0; i < nf; i++) {
    if (__ctype_b_loc()[0][field[i].$i8(0) & 0xff] & _ISalpha) {
      type = DecodeSpecial(i, field[i], val);
      if (type === IGNORE_DTF) {
        continue;
      }
      dmask[0] = 0x1 << type;
      switch (type) {
        case MONTH:
          tm.tm_mon = val[0];
          haveTextMonth = true;
          break;
        default:
          return DTERR_BAD_FORMAT;
      }
      if (fmask & dmask[0]) {
        return DTERR_BAD_FORMAT;
      }
      fmask |= dmask[0];
      tmask[0] |= dmask[0];
      // mark this field as being completed
      field[i] = null;
    }
  }
  // now pick up remaining numeric fields
  for (i = 0; i < nf; i++) {
    if (field[i] === null) {
      continue;
    }
    if ((len = strlen(field[i]) | 0) <= 0) {
      return DTERR_BAD_FORMAT;
    }
    dterr = DecodeNumber(len, field[i], haveTextMonth, fmask, dmask, tm, fsec, is2digits);
    if (dterr) {
      return dterr;
    }
    if (fmask & dmask[0]) {
      return DTERR_BAD_FORMAT;
    }
    fmask |= dmask[0];
    tmask[0] |= dmask[0];
  }
  if ((fmask & -32801) !== DTK_DATE_M) {
    return DTERR_BAD_FORMAT;
  }
  // validation of the field values must wait until ValidateDate()
  return 0;
}

/**
 * ValidateDate()
 * Check valid year/month/day values, handle BC and DOY cases
 * Return 0 if okay, a DTERR code if not.
 */
export function ValidateDate(fmask: number, isjulian: boolean, is2digits: boolean, bc: boolean, tm: pg_tm): number {
  if (fmask & 4) {
    if (isjulian) {
      // tm_year is correct and should not be touched
    } else if (bc) {
      // there is no year zero in AD/BC notation
      if (tm.tm_year <= 0) {
        return DTERR_FIELD_OVERFLOW;
      }
      // internally, we represent 1 BC as year zero, 2 BC as -1, etc
      tm.tm_year = -(tm.tm_year - 1);
    } else if (is2digits) {
      // process 1 or 2-digit input as 1970-2069 AD, allow '0' and '00'
      if (tm.tm_year < 0) {
        // just paranoia
        return DTERR_FIELD_OVERFLOW;
      }
      if (tm.tm_year < 70) {
        tm.tm_year += 2000;
      } else if (tm.tm_year < 100) {
        tm.tm_year += 1900;
      }
    } else {
      // there is no year zero in AD/BC notation
      if (tm.tm_year <= 0) {
        return DTERR_FIELD_OVERFLOW;
      }
    }
  }
  // now that we have correct year, decode DOY
  if (fmask & 32768) {
    j2date(date2j(tm.tm_year, 1, 1) + tm.tm_yday - 1, tm.tm_year$, tm.tm_mon$, tm.tm_mday$);
  }
  // check for valid month
  if (fmask & 2) {
    if (tm.tm_mon < 1 || tm.tm_mon > MONTHS_PER_YEAR) {
      return DTERR_MD_FIELD_OVERFLOW;
    }
  }
  // minimal check for valid day
  if (fmask & 8) {
    if (tm.tm_mday < 1 || tm.tm_mday > 31) {
      return DTERR_MD_FIELD_OVERFLOW;
    }
  }
  if ((fmask & DTK_DATE_M) === DTK_DATE_M) {
    // Check for valid day of month, now that we know for sure the month
    // and year.  Note we don't use MD_FIELD_OVERFLOW here, since it seems
    // unlikely that "Feb 29" is a YMD-order error.
    if (tm.tm_mday > day_tab[+(tm.tm_year % 4 === 0 && (tm.tm_year % 100 !== 0 || tm.tm_year % 400 === 0))][tm.tm_mon - 1]) {
      return DTERR_FIELD_OVERFLOW;
    }
  }
  return 0;
}

/**
 * DecodeTimeCommon()
 * Decode time string which includes delimiters.
 * Return 0 if okay, a DTERR code if not.
 * tmask and itm are output parameters.
 *
 * This code is shared between the timestamp and interval cases.
 * We return a struct pg_itm (of which only the tm_usec, tm_sec, tm_min,
 * and tm_hour fields are used) and let the wrapper functions below
 * convert and range-check as necessary.
 */
export function DecodeTimeCommon(str: Ptr, fmask: number, range: number, tmask: Arr<number>, itm: pg_itm): number {
  const cp = [null] as Arr<Ptr>;
  let dterr: number = 0;
  const fsec = [0];
  tmask[0] = DTK_TIME_M;
  set_errno(0);
  itm.tm_hour = strtoll(str, cp, 10);
  if (errno === ERANGE) {
    return DTERR_FIELD_OVERFLOW;
  }
  if (cp[0].$i8(0) !== 58 /* ':' */) {
    return DTERR_BAD_FORMAT;
  }
  set_errno(0);
  itm.tm_min = strtoint(cp[0].$add(1), cp, 10);
  if (errno === ERANGE) {
    return DTERR_FIELD_OVERFLOW;
  }
  if (cp[0].$i8(0) === 0 /* \x0 */) {
    itm.tm_sec = 0;
    // If it's a MINUTE TO SECOND interval, take 2 fields as being mm:ss
    if (range === 6144) {
      if (itm.tm_hour > 2147483647n || itm.tm_hour < -2147483648n) {
        return DTERR_FIELD_OVERFLOW;
      }
      itm.tm_sec = itm.tm_min;
      itm.tm_min = Number(BigInt.asIntN(32, itm.tm_hour));
      itm.tm_hour = 0n;
    }
  } else if (cp[0].$i8(0) === 46 /* '.' */) {
    // always assume mm:ss.sss is MINUTE TO SECOND
    dterr = ParseFractionalSecond(cp[0], fsec);
    if (dterr) {
      return dterr;
    }
    if (itm.tm_hour > 2147483647n || itm.tm_hour < -2147483648n) {
      return DTERR_FIELD_OVERFLOW;
    }
    itm.tm_sec = itm.tm_min;
    itm.tm_min = Number(BigInt.asIntN(32, itm.tm_hour));
    itm.tm_hour = 0n;
  } else if (cp[0].$i8(0) === 58 /* ':' */) {
    set_errno(0);
    itm.tm_sec = strtoint(cp[0].$add(1), cp, 10);
    if (errno === ERANGE) {
      return DTERR_FIELD_OVERFLOW;
    }
    if (cp[0].$i8(0) === 46 /* '.' */) {
      dterr = ParseFractionalSecond(cp[0], fsec);
      if (dterr) {
        return dterr;
      }
    } else if (cp[0].$i8(0) !== 0 /* \x0 */) {
      return DTERR_BAD_FORMAT;
    }
  } else {
    return DTERR_BAD_FORMAT;
  }
  // do a sanity check; but caller must check the range of tm_hour
  if (itm.tm_hour < 0n || itm.tm_min < 0 || itm.tm_min > MINS_PER_HOUR - 1 || itm.tm_sec < 0 || itm.tm_sec > SECS_PER_MINUTE || fsec[0] < 0 || fsec[0] > USECS_PER_SEC) {
    return DTERR_FIELD_OVERFLOW;
  }
  itm.tm_usec = fsec[0];
  return 0;
}

/**
 * DecodeTime()
 * Decode time string which includes delimiters.
 * Return 0 if okay, a DTERR code if not.
 *
 * This version is used for timestamps.  The results are returned into
 * the tm_hour/tm_min/tm_sec fields of *tm, and microseconds into *fsec.
 */
export function DecodeTime(str: Ptr, fmask: number, range: number, tmask: Arr<number>, tm: pg_tm, fsec: Arr<fsec_t>): number {
  let dterr: number = 0;
  const itm = new pg_itm();
  dterr = DecodeTimeCommon(str, fmask, range, tmask, itm);
  if (dterr) {
    return dterr;
  }
  if (itm.tm_hour > 2147483647n) {
    return DTERR_FIELD_OVERFLOW;
  }
  tm.tm_hour = Number(BigInt.asIntN(32, itm.tm_hour));
  tm.tm_min = itm.tm_min;
  tm.tm_sec = itm.tm_sec;
  fsec[0] = itm.tm_usec;
  return 0;
}

/**
 * DecodeTimeForInterval()
 * Decode time string which includes delimiters.
 * Return 0 if okay, a DTERR code if not.
 *
 * This version is used for intervals.  The results are returned into
 * itm_in->tm_usec.
 */
export function DecodeTimeForInterval(str: Ptr, fmask: number, range: number, tmask: Arr<number>, itm_in: pg_itm_in): number {
  let dterr: number = 0;
  const itm = new pg_itm();
  dterr = DecodeTimeCommon(str, fmask, range, tmask, itm);
  if (dterr) {
    return dterr;
  }
  itm_in.tm_usec = BigInt(itm.tm_usec);
  if (!int64_multiply_add(itm.tm_hour, 3600000000n, itm_in.tm_usec$) || !int64_multiply_add(BigInt(itm.tm_min), 60000000n, itm_in.tm_usec$) || !int64_multiply_add(BigInt(itm.tm_sec), 1000000n, itm_in.tm_usec$)) {
    return DTERR_FIELD_OVERFLOW;
  }
  return 0;
}

/**
 * DecodeNumber()
 * Interpret plain numeric field as a date value in context.
 * Return 0 if okay, a DTERR code if not.
 */
export function DecodeNumber(flen: number, str: Ptr, haveTextMonth: boolean, fmask: number, tmask: Arr<number>, tm: pg_tm, fsec: Arr<fsec_t>, is2digits: Arr<boolean>): number {
  let val: number = 0;
  const cp = [null] as Arr<Ptr>;
  let dterr: number = 0;
  tmask[0] = 0;
  set_errno(0);
  val = strtoint(str, cp, 10);
  if (errno === ERANGE) {
    return DTERR_FIELD_OVERFLOW;
  }
  if (samePtr(cp[0], str)) {
    return DTERR_BAD_FORMAT;
  }
  if (cp[0].$i8(0) === 46 /* '.' */) {
    // More than two digits before decimal point? Then could be a date or
    // a run-together time: 2001.360 20011225 040506.789
    if (cp[0].$o - str.$o > 2) {
      dterr = DecodeNumberField(flen, str, fmask | DTK_DATE_M, tmask, tm, fsec, is2digits);
      if (dterr < 0) {
        return dterr;
      }
      return 0;
    }
    dterr = ParseFractionalSecond(cp[0], fsec);
    if (dterr) {
      return dterr;
    }
  } else if (cp[0].$i8(0) !== 0 /* \x0 */) {
    return DTERR_BAD_FORMAT;
  }
  // Special case for day of year
  if (flen === 3 && (fmask & DTK_DATE_M) === 4 && val >= 1 && val <= 366) {
    tmask[0] = 32778;
    tm.tm_yday = val;
    // tm_mon and tm_mday can't actually be set yet ...
    return 0;
  }
  // Switch based on what we have so far
  switch (fmask & DTK_DATE_M) {
    case 0:
      // Nothing so far; make a decision about what we think the input
      // is.  There used to be lots of heuristics here, but the
      // consensus now is to be paranoid.  It *must* be either
      // YYYY-MM-DD (with a more-than-two-digit year field), or the
      // field order defined by DateOrder.
      if (flen >= 3 || DateOrder === DATEORDER_YMD) {
        tmask[0] = 4;
        tm.tm_year = val;
      } else if (DateOrder === DATEORDER_DMY) {
        tmask[0] = 8;
        tm.tm_mday = val;
      } else {
        tmask[0] = 2;
        tm.tm_mon = val;
      }
      break;
    case 4:
      // Must be at second field of YY-MM-DD
      tmask[0] = 2;
      tm.tm_mon = val;
      break;
    case 2:
      if (haveTextMonth) {
        // We are at the first numeric field of a date that included a
        // textual month name.  We want to support the variants
        // MON-DD-YYYY, DD-MON-YYYY, and YYYY-MON-DD as unambiguous
        // inputs.  We will also accept MON-DD-YY or DD-MON-YY in
        // either DMY or MDY modes, as well as YY-MON-DD in YMD mode.
        if (flen >= 3 || DateOrder === DATEORDER_YMD) {
          tmask[0] = 4;
          tm.tm_year = val;
        } else {
          tmask[0] = 8;
          tm.tm_mday = val;
        }
      } else {
        // Must be at second field of MM-DD-YY
        tmask[0] = 8;
        tm.tm_mday = val;
      }
      break;
    case 6:
      if (haveTextMonth) {
        // Need to accept DD-MON-YYYY even in YMD mode
        if (flen >= 3 && is2digits[0]) {
          // Guess that first numeric field is day was wrong
          tmask[0] = 8; // YEAR is already set
          tm.tm_mday = tm.tm_year;
          tm.tm_year = val;
          is2digits[0] = false;
        } else {
          tmask[0] = 8;
          tm.tm_mday = val;
        }
      } else {
        // Must be at third field of YY-MM-DD
        tmask[0] = 8;
        tm.tm_mday = val;
      }
      break;
    case 8:
      // Must be at second field of DD-MM-YY
      tmask[0] = 2;
      tm.tm_mon = val;
      break;
    case 10:
      // Must be at third field of DD-MM-YY or MM-DD-YY
      tmask[0] = 4;
      tm.tm_year = val;
      break;
    case 14:
      // we have all the date, so it must be a time field
      dterr = DecodeNumberField(flen, str, fmask, tmask, tm, fsec, is2digits);
      if (dterr < 0) {
        return dterr;
      }
      return 0;
    default:
      // Anything else is bogus input
      return DTERR_BAD_FORMAT;
  }
  // When processing a year field, mark it for adjustment if it's only one
  // or two digits.
  if (tmask[0] === 4) {
    is2digits[0] = flen <= 2;
  }
  return 0;
}

/**
 * DecodeNumberField()
 * Interpret numeric string as a concatenated date or time field.
 * Return a DTK token (>= 0) if successful, a DTERR code (< 0) if not.
 *
 * Use the context of previously decoded fields to help with
 * the interpretation.
 */
export function DecodeNumberField(len: number, str: Ptr, fmask: number, tmask: Arr<number>, tm: pg_tm, fsec: Arr<fsec_t>, is2digits: Arr<boolean>): number {
  let cp: Ptr = null;
  // This function was originally meant to cope only with DTK_NUMBER fields,
  // but we now sometimes abuse it to parse (parts of) DTK_DATE fields,
  // which can contain letters and other punctuation.  Reject if it's not a
  // valid DTK_NUMBER, that is digits and decimal point(s).  (ParseFraction
  // will reject if there's more than one decimal point.)
  if (strspn(str, $("0123456789.")) !== len) {
    return DTERR_BAD_FORMAT;
  }
  // Have a decimal point? Then this is a date or something with a seconds
  // field...
  if ((cp = strchr(str, 46 /* '.' */)) !== null) {
    let dterr: number = 0;
    // Convert the fraction and store at *fsec
    dterr = ParseFractionalSecond(cp, fsec);
    if (dterr) {
      return dterr;
    }
    // Now truncate off the fraction for further processing
    cp.$m.i8[cp.$o] = 0 /* \x0 */;
    len = strlen(str) | 0;
  // No decimal point and no complete date yet?
  } else if ((fmask & DTK_DATE_M) !== DTK_DATE_M) {
    if (len >= 6) {
      tmask[0] = DTK_DATE_M;
      // Start from end and consider first 2 as Day, next 2 as Month,
      // and the rest as Year.
      tm.tm_mday = atoi(str.$add(len - 2));
      str.$add(len - 2).$put(0, 0 /* \x0 */);
      tm.tm_mon = atoi(str.$add(len - 4));
      str.$add(len - 4).$put(0, 0 /* \x0 */);
      tm.tm_year = atoi(str);
      if (len - 4 === 2) {
        is2digits[0] = true;
      }
      return DTK_DATE;
    }
  }
  // not all time fields are specified?
  if ((fmask & DTK_TIME_M) !== DTK_TIME_M) {
    // hhmmss
    if (len === 6) {
      tmask[0] = DTK_TIME_M;
      tm.tm_sec = atoi(str.$add(4));
      str.$add(4).$put(0, 0 /* \x0 */);
      tm.tm_min = atoi(str.$add(2));
      str.$add(2).$put(0, 0 /* \x0 */);
      tm.tm_hour = atoi(str);
      return DTK_TIME;
    // hhmm?
    } else if (len === 4) {
      tmask[0] = DTK_TIME_M;
      tm.tm_sec = 0;
      tm.tm_min = atoi(str.$add(2));
      str.$add(2).$put(0, 0 /* \x0 */);
      tm.tm_hour = atoi(str);
      return DTK_TIME;
    }
  }
  return DTERR_BAD_FORMAT;
}

/**
 * DecodeTimezone()
 * Interpret string as a numeric timezone.
 *
 * Return 0 if okay (and set *tzp), a DTERR code if not okay.
 */
export function DecodeTimezone(str: Ptr, tzp: Arr<number>): number {
  let tz: number = 0;
  let hr: number = 0;
  let min: number = 0;
  let sec: number = 0;
  const cp = [null] as Arr<Ptr>;
  // leading character must be "+" or "-"
  if (str.$m.i8[str.$o] !== 43 /* '+' */ && str.$m.i8[str.$o] !== 45 /* '-' */) {
    return DTERR_BAD_FORMAT;
  }
  set_errno(0);
  hr = strtoint(str.$add(1), cp, 10);
  if (errno === ERANGE) {
    return DTERR_TZDISP_OVERFLOW;
  }
  // explicit delimiter?
  if (cp[0].$i8(0) === 58 /* ':' */) {
    set_errno(0);
    min = strtoint(cp[0].$add(1), cp, 10);
    if (errno === ERANGE) {
      return DTERR_TZDISP_OVERFLOW;
    }
    if (cp[0].$i8(0) === 58 /* ':' */) {
      set_errno(0);
      sec = strtoint(cp[0].$add(1), cp, 10);
      if (errno === ERANGE) {
        return DTERR_TZDISP_OVERFLOW;
      }
    }
  // otherwise, might have run things together...
  } else if (cp[0].$i8(0) === 0 /* \x0 */ && strlen(str) > 3) {
    min = hr % 100;
    hr = Math.trunc(hr / 100);
    // we could, but don't, support a run-together hhmmss format
  } else {
    min = 0;
  }
  // Range-check the values; see notes in datatype/timestamp.h
  if (hr < 0 || hr > MAX_TZDISP_HOUR) {
    return DTERR_TZDISP_OVERFLOW;
  }
  if (min < 0 || min >= MINS_PER_HOUR) {
    return DTERR_TZDISP_OVERFLOW;
  }
  if (sec < 0 || sec >= SECS_PER_MINUTE) {
    return DTERR_TZDISP_OVERFLOW;
  }
  tz = (hr * MINS_PER_HOUR + min) * SECS_PER_MINUTE + sec;
  if (str.$m.i8[str.$o] === 45 /* '-' */) {
    tz = -tz;
  }
  tzp[0] = -tz;
  if (cp[0].$i8(0) !== 0 /* \x0 */) {
    return DTERR_BAD_FORMAT;
  }
  return 0;
}

/**
 * DecodeTimezoneAbbrev()
 * Interpret string as a timezone abbreviation, if possible.
 *
 * Sets *ftype to an abbreviation type (TZ, DTZ, or DYNTZ), or UNKNOWN_FIELD if
 * string is not any known abbreviation.  On success, set *offset and *tz to
 * represent the UTC offset (for TZ or DTZ) or underlying zone (for DYNTZ).
 * Note that full timezone names (such as America/New_York) are not handled
 * here, mostly for historical reasons.
 *
 * The function result is 0 or a DTERR code; in the latter case, *extra
 * is filled as needed.  Note that unknown-abbreviation is not considered
 * an error case.  Also note that many callers assume that the DTERR code
 * is one that DateTimeParseError does not require "str" or "datatype"
 * strings for.
 *
 * Given string must be lowercased already.
 *
 * Implement a cache lookup since it is likely that dates
 * will be related in format.
 */
export function DecodeTimezoneAbbrev(field: number, lowtoken: Ptr, ftype: Arr<number>, offset: Arr<number>, tz: Arr<pg_tz>, extra: DateTimeErrorExtra): number {
  const tzc: TzAbbrevCache = tzabbrevcache[field];
  const isfixed = [false];
  const isdst = [0];
  let tp: datetkn = null;
  // Do we have a cached result?  Use strncmp so that we match truncated
  // names, although we shouldn't really see that happen with normal
  // abbreviations.
  if (strncmp(lowtoken, tzc.abbrev, TOKMAXLEN) === 0) {
    ftype[0] = tzc.ftype;
    offset[0] = tzc.offset;
    tz[0] = tzc.tz;
    return 0;
  }
  // See if the current session_timezone recognizes it.  Checking this
  // before zoneabbrevtbl allows us to correctly handle abbreviations whose
  // meaning varies across zones, such as "LMT".
  if (session_timezone !== null && TimeZoneAbbrevIsKnown(lowtoken, session_timezone, isfixed, offset, isdst)) {
    ftype[0] = isfixed[0] ? isdst[0] ? DTZ : TZ : DYNTZ;
    tz[0] = isfixed[0] ? null : session_timezone;
    // flip sign to agree with the convention used in zoneabbrevtbl
    offset[0] = -offset[0];
    // cache result; use strlcpy to truncate name if necessary
    strlcpy(tzc.abbrev, lowtoken, TOKMAXLEN + 1);
    tzc.ftype = toInt8(ftype[0]);
    tzc.offset = offset[0];
    tzc.tz = tz[0];
    return 0;
  }
  // Nope, so look in zoneabbrevtbl
  if (zoneabbrevtbl) {
    tp = datebsearch(lowtoken, zoneabbrevtbl.abbrevs, zoneabbrevtbl.numabbrevs);
  } else {
    tp = null;
  }
  if (tp === null) {
    ftype[0] = UNKNOWN_FIELD;
    offset[0] = 0;
    tz[0] = null;
    // failure results are not cached
  } else {
    ftype[0] = tp.type;
    if (tp.type === DYNTZ) {
      offset[0] = 0;
      tz[0] = FetchDynamicTimeZone(zoneabbrevtbl, tp, extra);
      if (tz[0] === null) {
        return DTERR_BAD_ZONE_ABBREV;
      }
    } else {
      offset[0] = tp.value;
      tz[0] = null;
    }
    // cache result; use strlcpy to truncate name if necessary
    strlcpy(tzc.abbrev, lowtoken, TOKMAXLEN + 1);
    tzc.ftype = toInt8(ftype[0]);
    tzc.offset = offset[0];
    tzc.tz = tz[0];
  }
  return 0;
}

/** Reset tzabbrevcache after a change in session_timezone. */
export function ClearTimeZoneAbbrevCache(): void {
  fillAs(firstOf(tzabbrevcache), "obj", 0, 600);
}

/**
 * DecodeSpecial()
 * Decode text string using lookup table.
 *
 * Recognizes the keywords listed in datetktbl.
 * Note: at one time this would also recognize timezone abbreviations,
 * but no more; use DecodeTimezoneAbbrev for that.
 *
 * Given string must be lowercased already.
 *
 * Implement a cache lookup since it is likely that dates
 * will be related in format.
 */
export function DecodeSpecial(field: number, lowtoken: Ptr, val: Arr<number>): number {
  let type: number = 0;
  let tp: datetkn = null;
  tp = datecache[field];
  // use strncmp so that we match truncated tokens
  if (tp === null || strncmp(lowtoken, tp.token, TOKMAXLEN) !== 0) {
    tp = datebsearch(lowtoken, datetktbl, szdatetktbl);
  }
  if (tp === null) {
    type = UNKNOWN_FIELD;
    val[0] = 0;
  } else {
    datecache[field] = tp;
    type = tp.type;
    val[0] = tp.value;
  }
  return type;
}

/**
 * DecodeTimezoneName()
 * Interpret string as a timezone abbreviation or name.
 * Throw error if the name is not recognized.
 *
 * The return value indicates what kind of zone identifier it is:
 * TZNAME_FIXED_OFFSET: fixed offset from UTC
 * TZNAME_DYNTZ: dynamic timezone abbreviation
 * TZNAME_ZONE: full tzdb zone name
 *
 * For TZNAME_FIXED_OFFSET, *offset receives the UTC offset (in seconds,
 * with ISO sign convention: positive is east of Greenwich).
 * For the other two cases, *tz receives the timezone struct representing
 * the zone name or the abbreviation's underlying zone.
 */
export function DecodeTimezoneName(tzname: Ptr, offset: Arr<number>, tz: Arr<pg_tz>): number {
  let lowzone: Ptr = null;
  let dterr: number = 0;
  const type = [0];
  // First we look in the timezone abbreviation table (to handle cases like
  // "EST"), and if that fails, we look in the timezone database (to handle
  // cases like "America/New_York").  This matches the order in which
  // timestamp input checks the cases; it's important because the timezone
  // database unwisely uses a few zone names that are identical to offset
  // abbreviations.
  // DecodeTimezoneAbbrev requires lowercase input
  lowzone = downcase_truncate_identifier(tzname, strlen(tzname) | 0, false);
  const extra = new DateTimeErrorExtra();
  dterr = DecodeTimezoneAbbrev(0, lowzone, type, offset, tz, extra);
  if (dterr) {
    DateTimeParseError(dterr, extra, null, null, null);
  }
  if (type[0] === TZ || type[0] === DTZ) {
    // fixed-offset abbreviation, return the offset
    return TZNAME_FIXED_OFFSET;
  } else if (type[0] === DYNTZ) {
    // dynamic-offset abbreviation, return its referenced timezone
    return TZNAME_DYNTZ;
  } else {
    // try it as a full zone name
    tz[0] = pg_tzset(tzname);
    if (tz[0] === null) {
      throw ereport(21, $c, 3349, 'DecodeTimezoneName')(errcode(50856066), errmsg("time zone \"%s\" not recognized", tzname));
    }
    return TZNAME_ZONE;
  }
}

/**
 * DecodeTimezoneNameToTz()
 * Interpret string as a timezone abbreviation or name.
 * Throw error if the name is not recognized.
 *
 * This is a simple wrapper for DecodeTimezoneName that produces a pg_tz *
 * result in all cases.
 */
export function DecodeTimezoneNameToTz(tzname: Ptr): pg_tz {
  const result = [null] as Arr<pg_tz>;
  const offset = [0];
  if (DecodeTimezoneName(tzname, offset, result) === TZNAME_FIXED_OFFSET) {
    // fixed-offset abbreviation, get a pg_tz descriptor for that
    result[0] = pg_tzset_offset(-offset[0]); // flip to POSIX sign convention
  }
  return result[0];
}

/**
 * DecodeTimezoneAbbrevPrefix()
 * Interpret prefix of string as a timezone abbreviation, if possible.
 *
 * This has roughly the same functionality as DecodeTimezoneAbbrev(),
 * but the API is adapted to the needs of formatting.c.  Notably,
 * we will match the longest possible prefix of the given string
 * rather than insisting on a complete match, and downcasing is applied
 * here rather than in the caller.
 *
 * Returns the length of the timezone abbreviation, or -1 if not recognized.
 * On success, sets *offset to the GMT offset for the abbreviation if it
 * is a fixed-offset abbreviation, or sets *tz to the pg_tz struct for
 * a dynamic abbreviation.
 */
export function DecodeTimezoneAbbrevPrefix(str_in: Ptr, offset: Arr<number>, tz: Arr<pg_tz>): number {
  let str$ = memOf(str_in), str = offOf(str_in);
  let len: number = 0;
  offset[0] = 0; // avoid uninitialized vars on failure
  tz[0] = null;
  const lowtoken = newBytes(11);
  // Downcase as much of the string as we could need
  for (len = 0; len < TOKMAXLEN; len++) {
    if (str$.i8[str] === 0 /* \x0 */ || (__ctype_b_loc()[0][str$.i8[str] & 0xff] & _ISalpha) === 0) {
      break;
    }
    lowtoken.$m.i8[lowtoken.$o + len] = toInt8(pg_tolower(str$.i8[str++] & 0xff));
  }
  lowtoken.$m.i8[lowtoken.$o + len] = 0 /* \x0 */;
  // We could avoid doing repeated binary searches if we cared to duplicate
  // datebsearch here, but it's not clear that such an optimization would be
  // worth the trouble.  In common cases there's probably not anything after
  // the zone abbrev anyway.  So just search with successively truncated
  // strings.
  while (len > 0) {
    const isfixed = [false];
    const isdst = [0];
    let tp: datetkn = null;
    // See if the current session_timezone recognizes it.
    if (session_timezone !== null && TimeZoneAbbrevIsKnown(lowtoken, session_timezone, isfixed, offset, isdst)) {
      if (isfixed[0]) {
        // flip sign to agree with the convention in zoneabbrevtbl
        offset[0] = -offset[0];
      } else {
        // Caller must resolve the abbrev's current meaning
        tz[0] = session_timezone;
      }
      return len;
    }
    // Known in zoneabbrevtbl?
    if (zoneabbrevtbl) {
      tp = datebsearch(lowtoken, zoneabbrevtbl.abbrevs, zoneabbrevtbl.numabbrevs);
    } else {
      tp = null;
    }
    if (tp !== null) {
      if (tp.type === DYNTZ) {
        const extra = new DateTimeErrorExtra();
        const tzp: pg_tz = FetchDynamicTimeZone(zoneabbrevtbl, tp, extra);
        if (tzp !== null) {
          // Caller must resolve the abbrev's current meaning
          tz[0] = tzp;
          return len;
        }
      } else {
        // Fixed-offset zone abbrev, so it's easy
        offset[0] = tp.value;
        return len;
      }
    }
    // Nope, try the next shorter string.
    lowtoken.$m.i8[lowtoken.$o + --len] = 0 /* \x0 */;
  }
  // Did not find a match
  return -1;
}

/**
 * ClearPgItmIn
 *
 * Zero out a pg_itm_in
 */
export function ClearPgItmIn(itm_in: pg_itm_in): void {
  itm_in.tm_usec = 0n;
  itm_in.tm_mday = 0;
  itm_in.tm_mon = 0;
  itm_in.tm_year = 0;
}

/**
 * DecodeInterval()
 * Interpret previously parsed fields for general time interval.
 * Returns 0 if successful, DTERR code if bogus input detected.
 * dtype and itm_in are output parameters.
 *
 * Allow "date" field DTK_DATE since this could be just
 * an unsigned floating point number. - thomas 1997-11-16
 *
 * Allow ISO-style time span, with implicit units on number of days
 * preceding an hh:mm:ss field. - thomas 1998-04-30
 *
 * itm_in remains undefined for infinite interval values for which dtype alone
 * suffices.
 */
export function DecodeInterval(field: Arr<Ptr>, ftype: Arr<number>, nf: number, range: number, dtype: Arr<number>, itm_in: pg_itm_in): number {
  let $b: bigint;
  let force_negative: boolean = false;
  let is_before: boolean = false;
  let parsing_unit_val: boolean = false;
  const cp = [null] as Arr<Ptr>;
  let fmask: number = 0;
  const tmask = [0];
  let type: number = 0;
  const uval = [0];
  let i: number = 0;
  let dterr: number = 0;
  let val: bigint = 0n;
  const fval = [0];
  dtype[0] = DTK_DELTA;
  type = IGNORE_DTF;
  ClearPgItmIn(itm_in);
  // The SQL standard defines the interval literal
  //  '-1 1:00:00'
  // to mean "negative 1 days and negative 1 hours", while Postgres
  // traditionally treats this as meaning "negative 1 days and positive
  // 1 hours".  In SQL_STANDARD intervalstyle, we apply the leading sign
  // to all fields if there are no other explicit signs.
  //
  // We leave the signs alone if there are additional explicit signs.
  // This protects us against misinterpreting postgres-style dump output,
  // since the postgres-style output code has always put an explicit sign on
  // all fields following a negative field.  But note that SQL-spec output
  // is ambiguous and can be misinterpreted on load!  (So it's best practice
  // to dump in postgres style, not SQL style.)
  if (IntervalStyle === INTSTYLE_SQL_STANDARD && nf > 0 && field[0].$i8(0) === 45 /* '-' */) {
    force_negative = true;
    // Check for additional explicit signs
    for (i = 1; i < nf; i++) {
      if (field[i].$i8(0) === 45 /* '-' */ || field[i].$i8(0) === 43 /* '+' */) {
        force_negative = false;
        break;
      }
    }
  }
  // read through list backwards to pick up units before values
  for (i = nf - 1; i >= 0; i--) {
    switch (ftype[i]) {
      case DTK_TIME:
        dterr = DecodeTimeForInterval(field[i], fmask, range, tmask, itm_in);
        if (dterr) {
          return dterr;
        }
        if (force_negative && itm_in.tm_usec > 0n) {
          itm_in.tm_usec = BigInt.asIntN(64, -itm_in.tm_usec);
        }
        type = DTK_DAY;
        parsing_unit_val = false;
        break;
      case DTK_TZ:
        // Timezone means a token with a leading sign character and at
        // least one digit; there could be ':', '.', '-' embedded in
        // it as well.
        // Check for signed hh:mm or hh:mm:ss.  If so, process exactly
        // like DTK_TIME case above, plus handling the sign.
        if (strchr(field[i].$add(1), 58 /* ':' */) !== null && DecodeTimeForInterval(field[i].$add(1), fmask, range, tmask, itm_in) === 0) {
          if (field[i].$i8(0) === 45 /* '-' */) {
            // flip the sign on time field
            if (itm_in.tm_usec === -9223372036854775808n) {
              return DTERR_FIELD_OVERFLOW;
            }
            itm_in.tm_usec = BigInt.asIntN(64, -itm_in.tm_usec);
          }
          if (force_negative && itm_in.tm_usec > 0n) {
            itm_in.tm_usec = BigInt.asIntN(64, -itm_in.tm_usec);
          }
          // Set the next type to be a day, if units are not
          // specified. This handles the case of '1 +02:03' since we
          // are reading right to left.
          type = DTK_DAY;
          parsing_unit_val = false;
          break;
        }
        // Otherwise, fall through to DTK_NUMBER case, which can
        // handle signed float numbers and signed year-month values.
      case DTK_DATE:
      case DTK_NUMBER:
        if (type === IGNORE_DTF) {
          // use typmod to decide what rightmost field is
          switch (range) {
            case 4:
              type = DTK_YEAR;
              break;
            case 2:
            case 6:
              type = DTK_MONTH;
              break;
            case 8:
              type = DTK_DAY;
              break;
            case 1024:
            case 1032:
              type = DTK_HOUR;
              break;
            case 2048:
            case 3072:
            case 3080:
              type = DTK_MINUTE;
              break;
            case 4096:
            case 6144:
            case 7168:
            case 7176:
              type = DTK_SECOND;
              break;
            default:
              type = DTK_SECOND;
              break;
          }
        }
        set_errno(0);
        val = strtoll(field[i], cp, 10);
        if (errno === ERANGE) {
          return DTERR_FIELD_OVERFLOW;
        }
        if (cp[0].$i8(0) === 45 /* '-' */) {
          // SQL "years-months" syntax
          let val2: number = 0;
          val2 = strtoint(cp[0].$add(1), cp, 10);
          if (errno === ERANGE || val2 < 0 || val2 >= MONTHS_PER_YEAR) {
            return DTERR_FIELD_OVERFLOW;
          }
          if (cp[0].$i8(0) !== 0 /* \x0 */) {
            return DTERR_BAD_FORMAT;
          }
          type = DTK_MONTH;
          if (field[i].$i8(0) === 45 /* '-' */) {
            val2 = -val2;
          }
          if (($b = val * 12n) !== (val = BigInt.asIntN(64, $b))) {
            return DTERR_FIELD_OVERFLOW;
          }
          if (($b = val + BigInt(val2)) !== (val = BigInt.asIntN(64, $b))) {
            return DTERR_FIELD_OVERFLOW;
          }
          fval[0] = 0;
        } else if (cp[0].$i8(0) === 46 /* '.' */) {
          dterr = ParseFraction(cp[0], fval);
          if (dterr) {
            return dterr;
          }
          if (field[i].$i8(0) === 45 /* '-' */) {
            fval[0] = -fval[0];
          }
        } else if (cp[0].$i8(0) === 0 /* \x0 */) {
          fval[0] = 0;
        } else {
          return DTERR_BAD_FORMAT;
        }
        tmask[0] = 0; // DTK_M(type);
        if (force_negative) {
          // val and fval should be of same sign, but test anyway
          if (val > 0n) {
            val = BigInt.asIntN(64, -val);
          }
          if (fval[0] > 0) {
            fval[0] = -fval[0];
          }
        }
        switch (type) {
          case DTK_MICROSEC:
            if (!AdjustMicroseconds(val, fval[0], 1n, itm_in)) {
              return DTERR_FIELD_OVERFLOW;
            }
            tmask[0] = 16384;
            break;
          case DTK_MILLISEC:
            if (!AdjustMicroseconds(val, fval[0], 1000n, itm_in)) {
              return DTERR_FIELD_OVERFLOW;
            }
            tmask[0] = 8192;
            break;
          case DTK_SECOND:
            if (!AdjustMicroseconds(val, fval[0], 1000000n, itm_in)) {
              return DTERR_FIELD_OVERFLOW;
            }
            // If any subseconds were specified, consider this
            // microsecond and millisecond input as well.
            if (fval[0] === 0) {
              tmask[0] = 4096;
            } else {
              tmask[0] = DTK_ALL_SECS_M;
            }
            break;
          case DTK_MINUTE:
            if (!AdjustMicroseconds(val, fval[0], 60000000n, itm_in)) {
              return DTERR_FIELD_OVERFLOW;
            }
            tmask[0] = 2048;
            break;
          case DTK_HOUR:
            if (!AdjustMicroseconds(val, fval[0], 3600000000n, itm_in)) {
              return DTERR_FIELD_OVERFLOW;
            }
            tmask[0] = 1024;
            type = DTK_DAY; // set for next field
            break;
          case DTK_DAY:
            if (!AdjustDays(val, 1, itm_in) || !AdjustFractMicroseconds(fval[0], 86400000000n, itm_in)) {
              return DTERR_FIELD_OVERFLOW;
            }
            tmask[0] = 8;
            break;
          case DTK_WEEK:
            if (!AdjustDays(val, 7, itm_in) || !AdjustFractDays(fval[0], 7, itm_in)) {
              return DTERR_FIELD_OVERFLOW;
            }
            tmask[0] = 16777216;
            break;
          case DTK_MONTH:
            if (!AdjustMonths(val, itm_in) || !AdjustFractDays(fval[0], DAYS_PER_MONTH, itm_in)) {
              return DTERR_FIELD_OVERFLOW;
            }
            tmask[0] = 2;
            break;
          case DTK_YEAR:
            if (!AdjustYears(val, 1, itm_in) || !AdjustFractYears(fval[0], 1, itm_in)) {
              return DTERR_FIELD_OVERFLOW;
            }
            tmask[0] = 4;
            break;
          case DTK_DECADE:
            if (!AdjustYears(val, 10, itm_in) || !AdjustFractYears(fval[0], 10, itm_in)) {
              return DTERR_FIELD_OVERFLOW;
            }
            tmask[0] = 33554432;
            break;
          case DTK_CENTURY:
            if (!AdjustYears(val, 100, itm_in) || !AdjustFractYears(fval[0], 100, itm_in)) {
              return DTERR_FIELD_OVERFLOW;
            }
            tmask[0] = 67108864;
            break;
          case DTK_MILLENNIUM:
            if (!AdjustYears(val, 1000, itm_in) || !AdjustFractYears(fval[0], 1000, itm_in)) {
              return DTERR_FIELD_OVERFLOW;
            }
            tmask[0] = 134217728;
            break;
          default:
            return DTERR_BAD_FORMAT;
        }
        parsing_unit_val = false;
        break;
      case DTK_STRING:
      case DTK_SPECIAL:
        // reject consecutive unhandled units
        if (parsing_unit_val) {
          return DTERR_BAD_FORMAT;
        }
        type = DecodeUnits(i, field[i], uval);
        if (type === UNKNOWN_FIELD) {
          type = DecodeSpecial(i, field[i], uval);
        }
        if (type === IGNORE_DTF) {
          continue;
        }
        tmask[0] = 0; // DTK_M(type);
        switch (type) {
          case UNITS:
            type = uval[0];
            parsing_unit_val = true;
            break;
          case AGO:
            // "ago" is only allowed to appear at the end of the
            // interval.
            if (i !== nf - 1) {
              return DTERR_BAD_FORMAT;
            }
            is_before = true;
            type = uval[0];
            break;
          case RESERV:
            tmask[0] = DTK_DATE_M | DTK_TIME_M;
            // Only reserved words corresponding to infinite
            // intervals are accepted.
            if (uval[0] !== DTK_LATE && uval[0] !== DTK_EARLY) {
              return DTERR_BAD_FORMAT;
            }
            // Infinity cannot be followed by anything else. We
            // could allow "ago" to reverse the sign of infinity
            // but using signed infinity is more intuitive.
            if (i !== nf - 1) {
              return DTERR_BAD_FORMAT;
            }
            dtype[0] = uval[0];
            break;
          default:
            return DTERR_BAD_FORMAT;
        }
        break;
      default:
        return DTERR_BAD_FORMAT;
    }
    if (tmask[0] & fmask) {
      return DTERR_BAD_FORMAT;
    }
    fmask |= tmask[0];
  }
  // ensure that at least one time field has been found
  if (fmask === 0) {
    return DTERR_BAD_FORMAT;
  }
  // reject if unit appeared and was never handled
  if (parsing_unit_val) {
    return DTERR_BAD_FORMAT;
  }
  // finally, AGO negates everything
  if (is_before) {
    if (itm_in.tm_usec === -9223372036854775808n || itm_in.tm_mday === INT_MIN || itm_in.tm_mon === INT_MIN || itm_in.tm_year === INT_MIN) {
      return DTERR_FIELD_OVERFLOW;
    }
    itm_in.tm_usec = BigInt.asIntN(64, -itm_in.tm_usec);
    itm_in.tm_mday = -itm_in.tm_mday;
    itm_in.tm_mon = -itm_in.tm_mon;
    itm_in.tm_year = -itm_in.tm_year;
  }
  return 0;
}

/**
 * Helper functions to avoid duplicated code in DecodeISO8601Interval.
 *
 * Parse a decimal value and break it into integer and fractional parts.
 * Set *endptr to end+1 of the parsed substring.
 * Returns 0 or DTERR code.
 */
export function ParseISO8601Number(str: Ptr, endptr: Arr<Ptr>, ipart: Arr<bigint>, fpart: Arr<number>): number {
  let val: number = 0;
  // Historically this has accepted anything that strtod() would take,
  // notably including "e" notation, so continue doing that.  This is
  // slightly annoying because the precision of double is less than that of
  // int64, so we would lose accuracy for inputs larger than 2^53 or so.
  // However, historically we rejected inputs outside the int32 range,
  // making that concern moot.  What we do now is reject abs(val) above
  // 1.0e15 (a round number a bit less than 2^50), so that any accepted
  // value will have an exact integer part, and thereby a fraction part with
  // abs(*fpart) less than 1.  In the absence of field complaints it doesn't
  // seem worth working harder.
  if (!((__ctype_b_loc()[0][str.$m.i8[str.$o] & 0xff] & _ISdigit) !== 0 || str.$m.i8[str.$o] === 45 /* '-' */ || str.$m.i8[str.$o] === 46 /* '.' */)) {
    return DTERR_BAD_FORMAT;
  }
  set_errno(0);
  val = strtod(str, endptr);
  // did we not see anything that looks like a double?
  if (samePtr(endptr[0], str) || errno !== 0) {
    return DTERR_BAD_FORMAT;
  }
  // watch out for overflow, including infinities; reject NaN too
  if (Number.isNaN(val) || val < -1000000000000000 || val > 1000000000000000) {
    return DTERR_FIELD_OVERFLOW;
  }
  // be very sure we truncate towards zero (cf dtrunc())
  if (val >= 0) {
    ipart[0] = BigInt(Math.trunc(floor(val)));
  } else {
    ipart[0] = BigInt(Math.trunc(-floor(-val)));
  }
  fpart[0] = val - Number(ipart[0]);
  // Callers expect this to hold
  return 0;
}

/**
 * Determine number of integral digits in a valid ISO 8601 number field
 * (we should ignore sign and any fraction part)
 */
export function ISO8601IntegerWidth(fieldstart_in: Ptr): number {
  let fieldstart$ = memOf(fieldstart_in), fieldstart = offOf(fieldstart_in);
  // We might have had a leading '-'
  if (fieldstart$.i8[fieldstart] === 45 /* '-' */) {
    fieldstart++;
  }
  return strspn(ptrTo(fieldstart$, fieldstart), $("0123456789")) | 0;
}

/**
 * DecodeISO8601Interval()
 * Decode an ISO 8601 time interval of the "format with designators"
 * (section 4.4.3.2) or "alternative format" (section 4.4.3.3)
 * Examples:  P1D  for 1 day
 *        PT1H for 1 hour
 *        P2Y6M7DT1H30M for 2 years, 6 months, 7 days 1 hour 30 min
 *        P0002-06-07T01:30:00 the same value in alternative format
 *
 * Returns 0 if successful, DTERR code if bogus input detected.
 * Note: error code should be DTERR_BAD_FORMAT if input doesn't look like
 * ISO8601, otherwise this could cause unexpected error messages.
 * dtype and itm_in are output parameters.
 *
 * A couple exceptions from the spec:
 *  - a week field ('W') may coexist with other units
 *  - allows decimals in fields other than the least significant unit.
 */
export function DecodeISO8601Interval(str_in: Ptr, dtype: Arr<number>, itm_in: pg_itm_in): number {
  const str = [str_in];
  let datepart: boolean = true;
  let havefield: boolean = false;
  dtype[0] = DTK_DELTA;
  ClearPgItmIn(itm_in);
  if (strlen(str[0]) < 2 || str[0].$i8(0) !== 80 /* 'P' */) {
    return DTERR_BAD_FORMAT;
  }
  str[0] = str[0].$add(1);
  while (str[0].$i8(0)) {
    let fieldstart: Ptr = null;
    const val = [0n];
    const fval = [0];
    let unit: number = 0;
    let dterr: number = 0;
    if (str[0].$i8(0) === 84 /* 'T' */) {
      // T indicates the beginning of the time part
      datepart = false;
      havefield = false;
      str[0] = str[0].$add(1);
      continue;
    }
    fieldstart = str[0];
    dterr = ParseISO8601Number(str[0], str, val, fval);
    if (dterr) {
      return dterr;
    }
    // Note: we could step off the end of the string here.  Code below
    // *must* exit the loop if unit == '\0'.
    unit = (str[0] = str[0].$add(1), str[0].$add(-1)).$i8(0);
    if (datepart) {
      switch (unit) {
        // before T: Y M W D
        case 89 /* 'Y' */:
          if (!AdjustYears(val[0], 1, itm_in) || !AdjustFractYears(fval[0], 1, itm_in)) {
            return DTERR_FIELD_OVERFLOW;
          }
          break;
        case 77 /* 'M' */:
          if (!AdjustMonths(val[0], itm_in) || !AdjustFractDays(fval[0], DAYS_PER_MONTH, itm_in)) {
            return DTERR_FIELD_OVERFLOW;
          }
          break;
        case 87 /* 'W' */:
          if (!AdjustDays(val[0], 7, itm_in) || !AdjustFractDays(fval[0], 7, itm_in)) {
            return DTERR_FIELD_OVERFLOW;
          }
          break;
        case 68 /* 'D' */:
          if (!AdjustDays(val[0], 1, itm_in) || !AdjustFractMicroseconds(fval[0], 86400000000n, itm_in)) {
            return DTERR_FIELD_OVERFLOW;
          }
          break;
        case 84 /* 'T' */: // ISO 8601 4.4.3.3 Alternative Format / Basic
        case 0 /* \x0 */:
          if (ISO8601IntegerWidth(fieldstart) === 8 && !havefield) {
            if (!AdjustYears(val[0] / 10000n, 1, itm_in) || !AdjustMonths(val[0] / 100n % 100n, itm_in) || !AdjustDays(val[0] % 100n, 1, itm_in) || !AdjustFractMicroseconds(fval[0], 86400000000n, itm_in)) {
              return DTERR_FIELD_OVERFLOW;
            }
            if (unit === 0 /* \x0 */) {
              return 0;
            }
            datepart = false;
            havefield = false;
            continue;
          }
          // Else fall through to extended alternative format
        case 45 /* '-' */:
          // ISO 8601 4.4.3.3 Alternative Format,
          // Extended
          if (havefield) {
            return DTERR_BAD_FORMAT;
          }
          if (!AdjustYears(val[0], 1, itm_in) || !AdjustFractYears(fval[0], 1, itm_in)) {
            return DTERR_FIELD_OVERFLOW;
          }
          if (unit === 0 /* \x0 */) {
            return 0;
          }
          if (unit === 84 /* 'T' */) {
            datepart = false;
            havefield = false;
            continue;
          }
          dterr = ParseISO8601Number(str[0], str, val, fval);
          if (dterr) {
            return dterr;
          }
          if (!AdjustMonths(val[0], itm_in) || !AdjustFractDays(fval[0], DAYS_PER_MONTH, itm_in)) {
            return DTERR_FIELD_OVERFLOW;
          }
          if (str[0].$i8(0) === 0 /* \x0 */) {
            return 0;
          }
          if (str[0].$i8(0) === 84 /* 'T' */) {
            datepart = false;
            havefield = false;
            continue;
          }
          if (str[0].$i8(0) !== 45 /* '-' */) {
            return DTERR_BAD_FORMAT;
          }
          str[0] = str[0].$add(1);
          dterr = ParseISO8601Number(str[0], str, val, fval);
          if (dterr) {
            return dterr;
          }
          if (!AdjustDays(val[0], 1, itm_in) || !AdjustFractMicroseconds(fval[0], 86400000000n, itm_in)) {
            return DTERR_FIELD_OVERFLOW;
          }
          if (str[0].$i8(0) === 0 /* \x0 */) {
            return 0;
          }
          if (str[0].$i8(0) === 84 /* 'T' */) {
            datepart = false;
            havefield = false;
            continue;
          }
          return DTERR_BAD_FORMAT;
        default:
          // not a valid date unit suffix
          return DTERR_BAD_FORMAT;
      }
    } else {
      switch (unit) {
        // after T: H M S
        case 72 /* 'H' */:
          if (!AdjustMicroseconds(val[0], fval[0], 3600000000n, itm_in)) {
            return DTERR_FIELD_OVERFLOW;
          }
          break;
        case 77 /* 'M' */:
          if (!AdjustMicroseconds(val[0], fval[0], 60000000n, itm_in)) {
            return DTERR_FIELD_OVERFLOW;
          }
          break;
        case 83 /* 'S' */:
          if (!AdjustMicroseconds(val[0], fval[0], 1000000n, itm_in)) {
            return DTERR_FIELD_OVERFLOW;
          }
          break;
        case 0 /* \x0 */: // ISO 8601 4.4.3.3 Alternative Format
          if (ISO8601IntegerWidth(fieldstart) === 6 && !havefield) {
            if (!AdjustMicroseconds(val[0] / 10000n, 0, 3600000000n, itm_in) || !AdjustMicroseconds(val[0] / 100n % 100n, 0, 60000000n, itm_in) || !AdjustMicroseconds(val[0] % 100n, 0, 1000000n, itm_in) || !AdjustFractMicroseconds(fval[0], 1n, itm_in)) {
              return DTERR_FIELD_OVERFLOW;
            }
            return 0;
          }
          // Else fall through to extended alternative format
        case 58 /* ':' */:
          // ISO 8601 4.4.3.3 Alternative Format,
          // Extended
          if (havefield) {
            return DTERR_BAD_FORMAT;
          }
          if (!AdjustMicroseconds(val[0], fval[0], 3600000000n, itm_in)) {
            return DTERR_FIELD_OVERFLOW;
          }
          if (unit === 0 /* \x0 */) {
            return 0;
          }
          dterr = ParseISO8601Number(str[0], str, val, fval);
          if (dterr) {
            return dterr;
          }
          if (!AdjustMicroseconds(val[0], fval[0], 60000000n, itm_in)) {
            return DTERR_FIELD_OVERFLOW;
          }
          if (str[0].$i8(0) === 0 /* \x0 */) {
            return 0;
          }
          if (str[0].$i8(0) !== 58 /* ':' */) {
            return DTERR_BAD_FORMAT;
          }
          str[0] = str[0].$add(1);
          dterr = ParseISO8601Number(str[0], str, val, fval);
          if (dterr) {
            return dterr;
          }
          if (!AdjustMicroseconds(val[0], fval[0], 1000000n, itm_in)) {
            return DTERR_FIELD_OVERFLOW;
          }
          if (str[0].$i8(0) === 0 /* \x0 */) {
            return 0;
          }
          return DTERR_BAD_FORMAT;
        default:
          // not a valid time unit suffix
          return DTERR_BAD_FORMAT;
      }
    }
    havefield = true;
  }
  return 0;
}

/**
 * DecodeUnits()
 * Decode text string using lookup table.
 *
 * This routine recognizes keywords associated with time interval units.
 *
 * Given string must be lowercased already.
 *
 * Implement a cache lookup since it is likely that dates
 * will be related in format.
 */
export function DecodeUnits(field: number, lowtoken: Ptr, val: Arr<number>): number {
  let type: number = 0;
  let tp: datetkn = null;
  tp = deltacache[field];
  // use strncmp so that we match truncated tokens
  if (tp === null || strncmp(lowtoken, tp.token, TOKMAXLEN) !== 0) {
    tp = datebsearch(lowtoken, deltatktbl, szdeltatktbl);
  }
  if (tp === null) {
    type = UNKNOWN_FIELD;
    val[0] = 0;
  } else {
    deltacache[field] = tp;
    type = tp.type;
    val[0] = tp.value;
  }
  return type;
}

/**
 * Report an error detected by one of the datetime input processing routines.
 *
 * dterr is the error code, and *extra contains any auxiliary info we need
 * for the error report.  extra can be NULL if not needed for the particular
 * dterr value.
 *
 * str is the original input string, and datatype is the name of the datatype
 * we were trying to accept.  (For some DTERR codes, these are not used and
 * can be NULL.)
 *
 * If escontext points to an ErrorSaveContext node, that is filled instead
 * of throwing an error.
 *
 * Note: it might seem useless to distinguish DTERR_INTERVAL_OVERFLOW and
 * DTERR_TZDISP_OVERFLOW from DTERR_FIELD_OVERFLOW, but SQL99 mandates three
 * separate SQLSTATE codes, so ...
 */
export function DateTimeParseError(dterr: number, extra: DateTimeErrorExtra, str: Ptr, datatype: Ptr, escontext: Node): void {
  switch (dterr) {
    case DTERR_FIELD_OVERFLOW:
      errsave(escontext, $c, 4248, 'DateTimeParseError')?.(errcode(134217858), errmsg("date/time field value out of range: \"%s\"", str));
      break;
    case DTERR_MD_FIELD_OVERFLOW:
      // <nanny>same as above, but add hint about DateStyle</nanny>
      errsave(escontext, $c, 4255, 'DateTimeParseError')?.(errcode(134217858), errmsg("date/time field value out of range: \"%s\"", str), errhint("Perhaps you need a different \"DateStyle\" setting."));
      break;
    case DTERR_INTERVAL_OVERFLOW:
      errsave(escontext, $c, 4262, 'DateTimeParseError')?.(errcode(84148354), errmsg("interval field value out of range: \"%s\"", str));
      break;
    case DTERR_TZDISP_OVERFLOW:
      errsave(escontext, $c, 4268, 'DateTimeParseError')?.(errcode(150995074), errmsg("time zone displacement out of range: \"%s\"", str));
      break;
    case DTERR_BAD_TIMEZONE:
      errsave(escontext, $c, 4274, 'DateTimeParseError')?.(errcode(50856066), errmsg("time zone \"%s\" not recognized", extra.dtee_timezone));
      break;
    case DTERR_BAD_ZONE_ABBREV:
      errsave(escontext, $c, 4280, 'DateTimeParseError')?.(errcode(22), errmsg("time zone \"%s\" not recognized", extra.dtee_timezone), errdetail("This time zone name appears in the configuration file for time zone abbreviation \"%s\".", extra.dtee_abbrev));
      break;
    case DTERR_BAD_FORMAT:
    default:
      errsave(escontext, $c, 4289, 'DateTimeParseError')?.(errcode(117440642), errmsg("invalid input syntax for type %s: \"%s\"", datatype, str));
      break;
  }
}

/**
 * datebsearch()
 * Binary search -- from Knuth (6.2.1) Algorithm B.  Special case like this
 * is WAY faster than the generic bsearch().
 */
export function datebsearch(key: Ptr, base: datetkn, nel: number): datetkn {
  if (nel > 0) {
    let last: datetkn = datetkn.at(datetkn.at(base, nel), -1);
    let position: datetkn = null;
    let result: number = 0;
    while (last.$o >= base.$o) {
      position = datetkn.at(base, shr64((last.$o - base.$o) / 16, 1));
      // precheck the first character for a bit of extra speed
      result = key.$m.i8[key.$o] - position.token$at(0);
      if (result === 0) {
        // use strncmp so that we match truncated tokens
        result = strncmp(key, position.token, TOKMAXLEN);
        if (result === 0) {
          return position;
        }
      }
      if (result < 0) {
        last = datetkn.at(position, -1);
      } else {
        base = datetkn.at(position, 1);
      }
    }
  }
  return null;
}

/**
 * EncodeTimezone()
 *   Copies representation of a numeric timezone offset to str.
 *
 * Returns a pointer to the new end of string.  No NUL terminator is put
 * there; callers are responsible for NUL terminating str themselves.
 */
export function EncodeTimezone(str_in: Ptr, tz: number, style: number): Ptr {
  if (style !== USE_XSD_DATES && writeZone(str_in.$m, str_in.$o, tz)) {
    return str_in.$add(3);
  }
  let $tmp: Ptr;
  let str$ = memOf(str_in), str = offOf(str_in);
  let hour: number = 0;
  let min: number = 0;
  let sec: number = 0;
  sec = abs(tz);
  min = Math.trunc(sec / SECS_PER_MINUTE);
  sec -= min * SECS_PER_MINUTE;
  hour = Math.trunc(min / MINS_PER_HOUR);
  min -= hour * MINS_PER_HOUR;
  // TZ is negated compared to sign we wish to display ...
  str$.i8[str++] = toInt8(tz <= 0 ? 43 /* '+' */ : 45 /* '-' */);
  if (sec !== 0) {
    str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), hour >>> 0, 2)), str = offOf($tmp);
    str$.i8[str++] = 58 /* ':' */;
    str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), min >>> 0, 2)), str = offOf($tmp);
    str$.i8[str++] = 58 /* ':' */;
    str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), sec >>> 0, 2)), str = offOf($tmp);
  } else if (min !== 0 || style === USE_XSD_DATES) {
    str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), hour >>> 0, 2)), str = offOf($tmp);
    str$.i8[str++] = 58 /* ':' */;
    str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), min >>> 0, 2)), str = offOf($tmp);
  } else {
    str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), hour >>> 0, 2)), str = offOf($tmp);
  }
  return ptrTo(str$, str);
}

/**
 * EncodeDateOnly()
 * Encode date as local time.
 */
export function EncodeDateOnly(tm: pg_tm, style: number, str_in: Ptr): void {
  let $tmp: Ptr;
  let str$ = memOf(str_in), str = offOf(str_in);
  switch (style) {
    case USE_ISO_DATES:
    case USE_XSD_DATES:
      // compatible with ISO date formats
      str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), (tm.tm_year > 0 ? tm.tm_year : -(tm.tm_year - 1)) >>> 0, 4)), str = offOf($tmp);
      str$.i8[str++] = 45 /* '-' */;
      str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), tm.tm_mon >>> 0, 2)), str = offOf($tmp);
      str$.i8[str++] = 45 /* '-' */;
      str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), tm.tm_mday >>> 0, 2)), str = offOf($tmp);
      break;
    case USE_SQL_DATES:
      // compatible with Oracle/Ingres date formats
      if (DateOrder === DATEORDER_DMY) {
        str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), tm.tm_mday >>> 0, 2)), str = offOf($tmp);
        str$.i8[str++] = 47 /* \x2f */;
        str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), tm.tm_mon >>> 0, 2)), str = offOf($tmp);
      } else {
        str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), tm.tm_mon >>> 0, 2)), str = offOf($tmp);
        str$.i8[str++] = 47 /* \x2f */;
        str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), tm.tm_mday >>> 0, 2)), str = offOf($tmp);
      }
      str$.i8[str++] = 47 /* \x2f */;
      str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), (tm.tm_year > 0 ? tm.tm_year : -(tm.tm_year - 1)) >>> 0, 4)), str = offOf($tmp);
      break;
    case USE_GERMAN_DATES:
      // German-style date format
      str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), tm.tm_mday >>> 0, 2)), str = offOf($tmp);
      str$.i8[str++] = 46 /* '.' */;
      str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), tm.tm_mon >>> 0, 2)), str = offOf($tmp);
      str$.i8[str++] = 46 /* '.' */;
      str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), (tm.tm_year > 0 ? tm.tm_year : -(tm.tm_year - 1)) >>> 0, 4)), str = offOf($tmp);
      break;
    case USE_POSTGRES_DATES:
    default:
      // traditional date-only style for Postgres
      if (DateOrder === DATEORDER_DMY) {
        str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), tm.tm_mday >>> 0, 2)), str = offOf($tmp);
        str$.i8[str++] = 45 /* '-' */;
        str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), tm.tm_mon >>> 0, 2)), str = offOf($tmp);
      } else {
        str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), tm.tm_mon >>> 0, 2)), str = offOf($tmp);
        str$.i8[str++] = 45 /* '-' */;
        str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), tm.tm_mday >>> 0, 2)), str = offOf($tmp);
      }
      str$.i8[str++] = 45 /* '-' */;
      str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), (tm.tm_year > 0 ? tm.tm_year : -(tm.tm_year - 1)) >>> 0, 4)), str = offOf($tmp);
      break;
  }
  if (tm.tm_year <= 0) {
    memcpy(ptrTo(str$, str), $(" BC"), 3); // Don't copy NUL
    str += 3;
  }
  str$.i8[str] = 0 /* \x0 */;
}

/**
 * EncodeTimeOnly()
 * Encode time fields only.
 *
 * tm and fsec are the value to encode, print_tz determines whether to include
 * a time zone (the difference between time and timetz types), tz is the
 * numeric time zone offset, style is the date style, str is where to write the
 * output.
 */
export function EncodeTimeOnly(tm: pg_tm, fsec: fsec_t, print_tz: boolean, tz: number, style: number, str_in: Ptr): void {
  let $tmp: Ptr;
  let str$ = memOf(str_in), str = offOf(str_in);
  str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), tm.tm_hour >>> 0, 2)), str = offOf($tmp);
  str$.i8[str++] = 58 /* ':' */;
  str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), tm.tm_min >>> 0, 2)), str = offOf($tmp);
  str$.i8[str++] = 58 /* ':' */;
  str$ = memOf($tmp = AppendSeconds(ptrTo(str$, str), tm.tm_sec, fsec, MAX_TIME_PRECISION, true)), str = offOf($tmp);
  if (print_tz) {
    str$ = memOf($tmp = EncodeTimezone(ptrTo(str$, str), tz, style)), str = offOf($tmp);
  }
  str$.i8[str] = 0 /* \x0 */;
}

/**
 * EncodeDateTime()
 * Encode date and time interpreted as local time.
 *
 * tm and fsec are the value to encode, print_tz determines whether to include
 * a time zone (the difference between timestamp and timestamptz types), tz is
 * the numeric time zone offset, tzn is the textual time zone, which if
 * specified will be used instead of tz by some styles, style is the date
 * style, str is where to write the output.
 *
 * Supported date styles:
 * Postgres - day mon hh:mm:ss yyyy tz
 * SQL - mm/dd/yyyy hh:mm:ss.ss tz
 * ISO - yyyy-mm-dd hh:mm:ss+/-tz
 * German - dd.mm.yyyy hh:mm:ss tz
 * XSD - yyyy-mm-ddThh:mm:ss.ss+/-tz
 */
export function EncodeDateTime(tm: pg_tm, fsec: fsec_t, print_tz: boolean, tz: number, tzn: Ptr, style: number, str_in: Ptr): void {
  if (style === USE_ISO_DATES && tm.tm_year > 0 && tm.tm_year <= 9999 && fsec >= 0) {
    const m = str_in.$m;
    let end = writeStamp(m, str_in.$o, tm, fsec);
    if (print_tz && tm.tm_isdst >= 0) {
      end = EncodeTimezone(new Ptr(m, end), tz, style).$o;
    }
    m.u8[end] = 0;
    return;
  }
  let $tmp: Ptr;
  let str$ = memOf(str_in), str = offOf(str_in);
  let day: number = 0;
  // Negative tm_isdst means we have no valid time zone translation.
  if (tm.tm_isdst < 0) {
    print_tz = false;
  }
  switch (style) {
    case USE_ISO_DATES:
    case USE_XSD_DATES:
      // Compatible with ISO-8601 date formats
      str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), (tm.tm_year > 0 ? tm.tm_year : -(tm.tm_year - 1)) >>> 0, 4)), str = offOf($tmp);
      str$.i8[str++] = 45 /* '-' */;
      str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), tm.tm_mon >>> 0, 2)), str = offOf($tmp);
      str$.i8[str++] = 45 /* '-' */;
      str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), tm.tm_mday >>> 0, 2)), str = offOf($tmp);
      str$.i8[str++] = toInt8(style === USE_ISO_DATES ? 32 /* ' ' */ : 84 /* 'T' */);
      str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), tm.tm_hour >>> 0, 2)), str = offOf($tmp);
      str$.i8[str++] = 58 /* ':' */;
      str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), tm.tm_min >>> 0, 2)), str = offOf($tmp);
      str$.i8[str++] = 58 /* ':' */;
      str$ = memOf($tmp = AppendTimestampSeconds(ptrTo(str$, str), tm, fsec)), str = offOf($tmp);
      if (print_tz) {
        str$ = memOf($tmp = EncodeTimezone(ptrTo(str$, str), tz, style)), str = offOf($tmp);
      }
      break;
    case USE_SQL_DATES:
      // Compatible with Oracle/Ingres date formats
      if (DateOrder === DATEORDER_DMY) {
        str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), tm.tm_mday >>> 0, 2)), str = offOf($tmp);
        str$.i8[str++] = 47 /* \x2f */;
        str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), tm.tm_mon >>> 0, 2)), str = offOf($tmp);
      } else {
        str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), tm.tm_mon >>> 0, 2)), str = offOf($tmp);
        str$.i8[str++] = 47 /* \x2f */;
        str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), tm.tm_mday >>> 0, 2)), str = offOf($tmp);
      }
      str$.i8[str++] = 47 /* \x2f */;
      str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), (tm.tm_year > 0 ? tm.tm_year : -(tm.tm_year - 1)) >>> 0, 4)), str = offOf($tmp);
      str$.i8[str++] = 32 /* ' ' */;
      str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), tm.tm_hour >>> 0, 2)), str = offOf($tmp);
      str$.i8[str++] = 58 /* ':' */;
      str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), tm.tm_min >>> 0, 2)), str = offOf($tmp);
      str$.i8[str++] = 58 /* ':' */;
      str$ = memOf($tmp = AppendTimestampSeconds(ptrTo(str$, str), tm, fsec)), str = offOf($tmp);
      // Note: the uses of %.*s in this function would be risky if the
      // timezone names ever contain non-ASCII characters, since we are
      // not being careful to do encoding-aware clipping.  However, all
      // TZ abbreviations in the IANA database are plain ASCII.
      if (print_tz) {
        if (tzn) {
          pg_sprintf(ptrTo(str$, str), " %.*s", MAXTZLEN, tzn);
          str += strlen(ptrTo(str$, str));
        } else {
          str$ = memOf($tmp = EncodeTimezone(ptrTo(str$, str), tz, style)), str = offOf($tmp);
        }
      }
      break;
    case USE_GERMAN_DATES:
      // German variant on European style
      str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), tm.tm_mday >>> 0, 2)), str = offOf($tmp);
      str$.i8[str++] = 46 /* '.' */;
      str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), tm.tm_mon >>> 0, 2)), str = offOf($tmp);
      str$.i8[str++] = 46 /* '.' */;
      str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), (tm.tm_year > 0 ? tm.tm_year : -(tm.tm_year - 1)) >>> 0, 4)), str = offOf($tmp);
      str$.i8[str++] = 32 /* ' ' */;
      str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), tm.tm_hour >>> 0, 2)), str = offOf($tmp);
      str$.i8[str++] = 58 /* ':' */;
      str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), tm.tm_min >>> 0, 2)), str = offOf($tmp);
      str$.i8[str++] = 58 /* ':' */;
      str$ = memOf($tmp = AppendTimestampSeconds(ptrTo(str$, str), tm, fsec)), str = offOf($tmp);
      if (print_tz) {
        if (tzn) {
          pg_sprintf(ptrTo(str$, str), " %.*s", MAXTZLEN, tzn);
          str += strlen(ptrTo(str$, str));
        } else {
          str$ = memOf($tmp = EncodeTimezone(ptrTo(str$, str), tz, style)), str = offOf($tmp);
        }
      }
      break;
    case USE_POSTGRES_DATES:
    default:
      // Backward-compatible with traditional Postgres abstime dates
      day = date2j(tm.tm_year, tm.tm_mon, tm.tm_mday);
      tm.tm_wday = j2day(day);
      memcpy(ptrTo(str$, str), days[tm.tm_wday], 3);
      str += 3;
      str$.i8[str++] = 32 /* ' ' */;
      if (DateOrder === DATEORDER_DMY) {
        str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), tm.tm_mday >>> 0, 2)), str = offOf($tmp);
        str$.i8[str++] = 32 /* ' ' */;
        memcpy(ptrTo(str$, str), months[tm.tm_mon - 1], 3);
        str += 3;
      } else {
        memcpy(ptrTo(str$, str), months[tm.tm_mon - 1], 3);
        str += 3;
        str$.i8[str++] = 32 /* ' ' */;
        str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), tm.tm_mday >>> 0, 2)), str = offOf($tmp);
      }
      str$.i8[str++] = 32 /* ' ' */;
      str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), tm.tm_hour >>> 0, 2)), str = offOf($tmp);
      str$.i8[str++] = 58 /* ':' */;
      str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), tm.tm_min >>> 0, 2)), str = offOf($tmp);
      str$.i8[str++] = 58 /* ':' */;
      str$ = memOf($tmp = AppendTimestampSeconds(ptrTo(str$, str), tm, fsec)), str = offOf($tmp);
      str$.i8[str++] = 32 /* ' ' */;
      str$ = memOf($tmp = pg_ultostr_zeropad(ptrTo(str$, str), (tm.tm_year > 0 ? tm.tm_year : -(tm.tm_year - 1)) >>> 0, 4)), str = offOf($tmp);
      if (print_tz) {
        if (tzn) {
          pg_sprintf(ptrTo(str$, str), " %.*s", MAXTZLEN, tzn);
          str += strlen(ptrTo(str$, str));
        } else {
          // We have a time zone, but no string version. Use the
          // numeric form, but be sure to include a leading space to
          // avoid formatting something which would be rejected by
          // the date/time parser later. - thomas 2001-10-19
          str$.i8[str++] = 32 /* ' ' */;
          str$ = memOf($tmp = EncodeTimezone(ptrTo(str$, str), tz, style)), str = offOf($tmp);
        }
      }
      break;
  }
  if (tm.tm_year <= 0) {
    memcpy(ptrTo(str$, str), $(" BC"), 3); // Don't copy NUL
    str += 3;
  }
  str$.i8[str] = 0 /* \x0 */;
}

// Helper functions to avoid duplicated code in EncodeInterval.

/** Append an ISO-8601-style interval field, but only if value isn't zero */
export function AddISO8601IntPart(cp: Ptr, value: bigint, units: number): Ptr {
  if (value === 0n) {
    return cp;
  }
  pg_sprintf(cp, "%ld%c", value, units);
  return cp.$add(strlen(cp));
}

/** Append a postgres-style interval field, but only if value isn't zero */
export function AddPostgresIntPart(cp: Ptr, value: bigint, units: Ptr, is_zero: Arr<boolean>, is_before: Arr<boolean>): Ptr {
  if (value === 0n) {
    return cp;
  }
  pg_sprintf(cp, "%s%s%ld %s%s", !is_zero[0] ? $(" ") : $(""), is_before[0] && value > 0n ? $("+") : $(""), value, units, value !== 1n ? $("s") : $(""));
  // Each nonzero field sets is_before for (only) the next one.  This is a
  // tad bizarre but it's how it worked before...
  is_before[0] = value < 0n;
  is_zero[0] = false;
  return cp.$add(strlen(cp));
}

/** Append a verbose-style interval field, but only if value isn't zero */
export function AddVerboseIntPart(cp: Ptr, value: bigint, units: Ptr, is_zero: Arr<boolean>, is_before: Arr<boolean>): Ptr {
  if (value === 0n) {
    return cp;
  }
  // first nonzero value sets is_before
  if (is_zero[0]) {
    is_before[0] = value < 0n;
    value = llabs(value);
  } else if (is_before[0]) {
    value = BigInt.asIntN(64, -value);
  }
  pg_sprintf(cp, " %ld %s%s", value, units, value === 1n ? $("") : $("s"));
  is_zero[0] = false;
  return cp.$add(strlen(cp));
}

/**
 * EncodeInterval()
 * Interpret time structure as a delta time and convert to string.
 *
 * Support "traditional Postgres" and ISO-8601 styles.
 * Actually, afaik ISO does not address time interval formatting,
 * but this looks similar to the spec for absolute date/time.
 * - thomas 1998-04-30
 *
 * Actually, afaik, ISO 8601 does specify formats for "time
 * intervals...[of the]...format with time-unit designators", which
 * are pretty ugly.  The format looks something like
 *    P1Y1M1DT1H1M1.12345S
 * but useful for exchanging data with computers instead of humans.
 * - ron 2003-07-14
 *
 * And ISO's SQL 2008 standard specifies standards for
 * "year-month literal"s (that look like '2-3') and
 * "day-time literal"s (that look like ('4 5:6:7')
 */
export function EncodeInterval(itm: pg_itm, style: number, str: Ptr): void {
  let $tmp: Ptr;
  let cp$: Mem = memOf(str), cp = offOf(str);
  let year: number = itm.tm_year;
  let mon: number = itm.tm_mon;
  let mday: bigint = BigInt(itm.tm_mday); // tm_mday could be INT_MIN
  let hour: bigint = itm.tm_hour;
  let min: number = itm.tm_min;
  let sec: number = itm.tm_sec;
  let fsec: number = itm.tm_usec;
  const is_before = [false];
  const is_zero = [true];
  // The sign of year and month are guaranteed to match, since they are
  // stored internally as "month". But we'll need to check for is_before and
  // is_zero when determining the signs of day and hour/minute/seconds
  // fields.
  switch (style) {
    // SQL Standard interval format
    case INTSTYLE_SQL_STANDARD:
      {
        const has_negative: boolean = year < 0 || mon < 0 || mday < 0n || hour < 0n || min < 0 || sec < 0 || fsec < 0;
        const has_positive: boolean = year > 0 || mon > 0 || mday > 0n || hour > 0n || min > 0 || sec > 0 || fsec > 0;
        const has_year_month: boolean = year !== 0 || mon !== 0;
        const has_day_time: boolean = mday !== 0n || hour !== 0n || min !== 0 || sec !== 0 || fsec !== 0;
        const has_day: boolean = mday !== 0n;
        const sql_standard_value: boolean = !(has_negative && has_positive) && !(has_year_month && has_day_time);
        // SQL Standard wants only 1 "<sign>" preceding the whole
        // interval ... but can't do that if mixed signs.
        if (has_negative && sql_standard_value) {
          cp$.i8[cp++] = 45 /* '-' */;
          year = -year;
          mon = -mon;
          mday = BigInt.asIntN(64, -mday);
          hour = BigInt.asIntN(64, -hour);
          min = -min;
          sec = -sec;
          fsec = -fsec;
        }
        if (!has_negative && !has_positive) {
          pg_sprintf(ptrTo(cp$, cp), "0");
        } else if (!sql_standard_value) {
          // For non sql-standard interval values, force outputting
          // the signs to avoid ambiguities with intervals with
          // mixed sign components.
          const year_sign: number = toInt8(year < 0 || mon < 0 ? 45 /* '-' */ : 43 /* '+' */);
          const day_sign: number = toInt8(mday < 0n ? 45 /* '-' */ : 43 /* '+' */);
          const sec_sign: number = toInt8(hour < 0n || min < 0 || sec < 0 || fsec < 0 ? 45 /* '-' */ : 43 /* '+' */);
          pg_sprintf(ptrTo(cp$, cp), "%c%d-%d %c%ld %c%ld:%02d:", year_sign, abs(year), abs(mon), day_sign, llabs(mday), sec_sign, llabs(hour), abs(min));
          cp += strlen(ptrTo(cp$, cp));
          cp$ = memOf($tmp = AppendSeconds(ptrTo(cp$, cp), sec, fsec, MAX_INTERVAL_PRECISION, true)), cp = offOf($tmp);
          cp$.i8[cp] = 0 /* \x0 */;
        } else if (has_year_month) {
          pg_sprintf(ptrTo(cp$, cp), "%d-%d", year, mon);
        } else if (has_day) {
          pg_sprintf(ptrTo(cp$, cp), "%ld %ld:%02d:", mday, hour, min);
          cp += strlen(ptrTo(cp$, cp));
          cp$ = memOf($tmp = AppendSeconds(ptrTo(cp$, cp), sec, fsec, MAX_INTERVAL_PRECISION, true)), cp = offOf($tmp);
          cp$.i8[cp] = 0 /* \x0 */;
        } else {
          pg_sprintf(ptrTo(cp$, cp), "%ld:%02d:", hour, min);
          cp += strlen(ptrTo(cp$, cp));
          cp$ = memOf($tmp = AppendSeconds(ptrTo(cp$, cp), sec, fsec, MAX_INTERVAL_PRECISION, true)), cp = offOf($tmp);
          cp$.i8[cp] = 0 /* \x0 */;
        }
      }
      break;
    // ISO 8601 "time-intervals by duration only"
    case INTSTYLE_ISO_8601:
      // special-case zero to avoid printing nothing
      if (year === 0 && mon === 0 && mday === 0n && hour === 0n && min === 0 && sec === 0 && fsec === 0) {
        pg_sprintf(ptrTo(cp$, cp), "PT0S");
        break;
      }
      cp$.i8[cp++] = 80 /* 'P' */;
      cp$ = memOf($tmp = AddISO8601IntPart(ptrTo(cp$, cp), BigInt(year), 89 /* 'Y' */)), cp = offOf($tmp);
      cp$ = memOf($tmp = AddISO8601IntPart(ptrTo(cp$, cp), BigInt(mon), 77 /* 'M' */)), cp = offOf($tmp);
      cp$ = memOf($tmp = AddISO8601IntPart(ptrTo(cp$, cp), mday, 68 /* 'D' */)), cp = offOf($tmp);
      if (hour !== 0n || min !== 0 || sec !== 0 || fsec !== 0) {
        cp$.i8[cp++] = 84 /* 'T' */;
      }
      cp$ = memOf($tmp = AddISO8601IntPart(ptrTo(cp$, cp), hour, 72 /* 'H' */)), cp = offOf($tmp);
      cp$ = memOf($tmp = AddISO8601IntPart(ptrTo(cp$, cp), BigInt(min), 77 /* 'M' */)), cp = offOf($tmp);
      if (sec !== 0 || fsec !== 0) {
        if (sec < 0 || fsec < 0) {
          cp$.i8[cp++] = 45 /* '-' */;
        }
        cp$ = memOf($tmp = AppendSeconds(ptrTo(cp$, cp), sec, fsec, MAX_INTERVAL_PRECISION, false)), cp = offOf($tmp);
        cp$.i8[cp++] = 83 /* 'S' */;
        cp$.i8[cp++] = 0 /* \x0 */;
      }
      break;
    // Compatible with postgresql < 8.4 when DateStyle = 'iso'
    case INTSTYLE_POSTGRES:
      cp$ = memOf($tmp = AddPostgresIntPart(ptrTo(cp$, cp), BigInt(year), $("year"), is_zero, is_before)), cp = offOf($tmp);
      // Ideally we should spell out "month" like we do for "year" and
      // "day".  However, for backward compatibility, we can't easily
      // fix this.  bjm 2011-05-24
      cp$ = memOf($tmp = AddPostgresIntPart(ptrTo(cp$, cp), BigInt(mon), $("mon"), is_zero, is_before)), cp = offOf($tmp);
      cp$ = memOf($tmp = AddPostgresIntPart(ptrTo(cp$, cp), mday, $("day"), is_zero, is_before)), cp = offOf($tmp);
      if (is_zero[0] || hour !== 0n || min !== 0 || sec !== 0 || fsec !== 0) {
        const minus: boolean = hour < 0n || min < 0 || sec < 0 || fsec < 0;
        pg_sprintf(ptrTo(cp$, cp), "%s%s%02ld:%02d:", is_zero[0] ? $("") : $(" "), minus ? $("-") : is_before[0] ? $("+") : $(""), llabs(hour), abs(min));
        cp += strlen(ptrTo(cp$, cp));
        cp$ = memOf($tmp = AppendSeconds(ptrTo(cp$, cp), sec, fsec, MAX_INTERVAL_PRECISION, true)), cp = offOf($tmp);
        cp$.i8[cp] = 0 /* \x0 */;
      }
      break;
    // Compatible with postgresql < 8.4 when DateStyle != 'iso'
    case INTSTYLE_POSTGRES_VERBOSE:
    default:
      strcpy(ptrTo(cp$, cp), $("@"));
      cp++;
      cp$ = memOf($tmp = AddVerboseIntPart(ptrTo(cp$, cp), BigInt(year), $("year"), is_zero, is_before)), cp = offOf($tmp);
      cp$ = memOf($tmp = AddVerboseIntPart(ptrTo(cp$, cp), BigInt(mon), $("mon"), is_zero, is_before)), cp = offOf($tmp);
      cp$ = memOf($tmp = AddVerboseIntPart(ptrTo(cp$, cp), mday, $("day"), is_zero, is_before)), cp = offOf($tmp);
      cp$ = memOf($tmp = AddVerboseIntPart(ptrTo(cp$, cp), hour, $("hour"), is_zero, is_before)), cp = offOf($tmp);
      cp$ = memOf($tmp = AddVerboseIntPart(ptrTo(cp$, cp), BigInt(min), $("min"), is_zero, is_before)), cp = offOf($tmp);
      if (sec !== 0 || fsec !== 0) {
        cp$.i8[cp++] = 32 /* ' ' */;
        if (sec < 0 || sec === 0 && fsec < 0) {
          if (is_zero[0]) {
            is_before[0] = true;
          } else if (!is_before[0]) {
            cp$.i8[cp++] = 45 /* '-' */;
          }
        } else if (is_before[0]) {
          cp$.i8[cp++] = 45 /* '-' */;
        }
        cp$ = memOf($tmp = AppendSeconds(ptrTo(cp$, cp), sec, fsec, MAX_INTERVAL_PRECISION, false)), cp = offOf($tmp);
        // We output "ago", not negatives, so use abs().
        pg_sprintf(ptrTo(cp$, cp), " sec%s", abs(sec) !== 1 || fsec !== 0 ? $("s") : $(""));
        is_zero[0] = false;
      }
      // identically zero? then put in a unitless zero...
      if (is_zero[0]) {
        strcat(ptrTo(cp$, cp), $(" 0"));
      }
      if (is_before[0]) {
        strcat(ptrTo(cp$, cp), $(" ago"));
      }
      break;
  }
}

/**
 * We've been burnt by stupid errors in the ordering of the datetkn tables
 * once too often.  Arrange to check them during postmaster start.
 */
export function CheckDateTokenTable(tablename: Ptr, base: datetkn, nel: number): boolean {
  let ok: boolean = true;
  let i: number = 0;
  for (i = 0; i < nel; i++) {
    // check for token strings that don't fit
    if (strlen(datetkn.at(base, i).token) > TOKMAXLEN) {
      // %.*s is safe since all our tokens are ASCII
      elog(15, $c, 4945, 'CheckDateTokenTable')?.("token too long in %s table: \"%.*s\"", tablename, 11, datetkn.at(base, i).token);
      ok = false;
      break;
      // don't risk applying strcmp
    }
    // check for out of order
    if (i > 0 && strcmp(datetkn.at(base, i - 1).token, datetkn.at(base, i).token) >= 0) {
      elog(15, $c, 4955, 'CheckDateTokenTable')?.("ordering error in %s table: \"%s\" >= \"%s\"", tablename, datetkn.at(base, i - 1).token, datetkn.at(base, i).token);
      ok = false;
    }
  }
  return ok;
}

export function CheckDateTokenTables(): boolean {
  let ok: boolean = true;
  ok = (+ok & +CheckDateTokenTable($("datetktbl"), datetktbl, szdatetktbl)) !== 0;
  ok = (+ok & +CheckDateTokenTable($("deltatktbl"), deltatktbl, szdeltatktbl)) !== 0;
  return ok;
}

/**
 * Common code for temporal prosupport functions: simplify, if possible,
 * a call to a temporal type's length-coercion function.
 *
 * Types time, timetz, timestamp and timestamptz each have a range of allowed
 * precisions.  An unspecified precision is rigorously equivalent to the
 * highest specifiable precision.  We can replace the function call with a
 * no-op RelabelType if it is coercing to the same or higher precision as the
 * input is known to have.
 *
 * The input Node is always a FuncExpr, but to reduce the #include footprint
 * of datetime.h, we declare it as Node *.
 *
 * Note: timestamp_scale throws an error when the typmod is out of range, but
 * we can't get there from a cast: our typmodin will have caught it already.
 */
export function TemporalSimplify(max_precis: number, node: Node): Node {
  const expr: FuncExpr = node as any as FuncExpr;
  let ret: Node = null;
  let typmod: Node = null;
  typmod = list_nth_cell(expr.args, 1).ptr_value;
  if (typmod.type === T_Const && !(typmod as any as Const).constisnull) {
    const source: Node = list_nth_cell(expr.args, 0).ptr_value;
    const old_precis: number = exprTypmod(source);
    const new_precis: number = DatumGetInt32((typmod as any as Const).constvalue);
    if (new_precis < 0 || new_precis === max_precis || old_precis >= 0 && new_precis >= old_precis) {
      ret = relabel_to_typmod(source, new_precis);
    }
  }
  return ret;
}

/**
 * This function gets called during timezone config file load or reload
 * to create the final array of timezone tokens.  The argument array
 * is already sorted in name order.
 *
 * The result is a TimeZoneAbbrevTable (which must be a single guc_malloc'd
 * chunk) or NULL on alloc failure.  No other error conditions are defined.
 */
export function ConvertTimeZoneAbbrevs(abbrevs: tzEntry, n: number): TimeZoneAbbrevTable {
  let tbl: TimeZoneAbbrevTable = null;
  let tbl_size: number = 0;
  let i: number = 0;
  // Space for fixed fields and datetkn array
  tbl_size = 12 /* abbrevs */ + n * datetkn.$size;
  tbl_size = alignDown(tbl_size + 7, 8);
  // Count up space for dynamic abbreviations
  for (i = 0; i < n; i++) {
    const abbr: tzEntry = tzEntry.at(abbrevs, i);
    if (abbr.zone !== null) {
      let dsize: number = 0;
      dsize = 8 /* zone */ + strlen(abbr.zone) + 1;
      tbl_size += alignDown(dsize + 7, 8);
    }
  }
  // Alloc the result ...
  tbl = TimeZoneAbbrevTable.alloc(tbl_size);
  if (tbl === null) {
    return null;
  }
  // ... and fill it in
  tbl.tblsize = tbl_size;
  tbl.numabbrevs = n;
  // in this loop, tbl_size reprises the space calculation above
  tbl_size = 12 /* abbrevs */ + n * datetkn.$size;
  tbl_size = alignDown(tbl_size + 7, 8);
  for (i = 0; i < n; i++) {
    const abbr: tzEntry = tzEntry.at(abbrevs, i);
    const dtoken: datetkn = datetkn.at(tbl.abbrevs, i);
    // use strlcpy to truncate name if necessary
    strlcpy(dtoken.token, abbr.abbrev, TOKMAXLEN + 1);
    if (abbr.zone !== null) {
      // Allocate a DynamicZoneAbbrev for this abbreviation
      let dtza: DynamicZoneAbbrev = null;
      let dsize: number = 0;
      dtza = DynamicZoneAbbrev.from(tbl, tbl_size);
      dtza.tz = null;
      strcpy(dtza.zone, abbr.zone);
      dtoken.type = DYNTZ;
      // value is offset from table start to DynamicZoneAbbrev
      dtoken.value = tbl_size | 0;
      dsize = 8 /* zone */ + strlen(abbr.zone) + 1;
      tbl_size += alignDown(dsize + 7, 8);
    } else {
      dtoken.type = toInt8(abbr.is_dst ? DTZ : TZ);
      dtoken.value = abbr.offset;
    }
  }
  // Assert the two loops above agreed on size calculations
  // Check the ordering, if testing
  return tbl;
}

/**
 * Install a TimeZoneAbbrevTable as the active table.
 *
 * Caller is responsible that the passed table doesn't go away while in use.
 */
export function InstallTimeZoneAbbrevs(tbl: TimeZoneAbbrevTable): void {
  zoneabbrevtbl = tbl;
  // reset tzabbrevcache, which may contain results from old table
  fillAs(firstOf(tzabbrevcache), "obj", 0, 600);
}

/**
 * Helper subroutine to locate pg_tz timezone for a dynamic abbreviation.
 *
 * On failure, returns NULL and fills *extra for a DTERR_BAD_ZONE_ABBREV error.
 */
export function FetchDynamicTimeZone(tbl: TimeZoneAbbrevTable, tp: datetkn, extra: DateTimeErrorExtra): pg_tz {
  let dtza: DynamicZoneAbbrev = null;
  // Just some sanity checks to prevent indexing off into nowhere
  dtza = DynamicZoneAbbrev.from(tbl, tp.value);
  // Look up the underlying zone if we haven't already
  if (dtza.tz === null) {
    dtza.tz = pg_tzset(dtza.zone);
    if (dtza.tz === null) {
      // Ooops, bogus zone name in config file entry
      extra.dtee_timezone = dtza.zone;
      extra.dtee_abbrev = tp.token;
    }
  }
  return dtza.tz;
}

/**
 * This set-returning function reads all the time zone abbreviations
 * defined by the IANA data for the current timezone setting,
 * and returns a set of (abbrev, utc_offset, is_dst).
 */
export function pg_timezone_abbrevs_zone(fcinfo: FunctionCallInfoBaseData): Datum {
  let funcctx: FuncCallContext = null;
  let pindex: Arr<number> = null;
  let result: Datum = 0;
  let tuple: HeapTupleData = null;
  const now: TimestampTz = GetCurrentTransactionStartTimestamp();
  const t = [timestamptz_to_time_t(now)];
  let abbrev: Ptr = null;
  const gmtoff = [0];
  const isdst = [0];
  let resInterval: Interval = null;
  // stuff done only on the first call of the function
  if (fcinfo.flinfo.fn_extra === null) {
    const tupdesc = [null] as Arr<TupleDescData>;
    let oldcontext: MemoryContextData = null;
    // create a function context for cross-call persistence
    funcctx = init_MultiFuncCall(fcinfo);
    // switch to memory context appropriate for multiple function calls
    oldcontext = MemoryContextSwitchTo(funcctx.multi_call_memory_ctx);
    // allocate memory for user context
    pindex = numbers(Int32Array, 1);
    pindex[0] = 0;
    funcctx.user_fctx = typed(pindex, "i32");
    if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
      throw elog(21, $c, 5193, 'pg_timezone_abbrevs_zone')("return type must be a row type");
    }
    funcctx.tuple_desc = tupdesc[0];
    MemoryContextSwitchTo(oldcontext);
  }
  // stuff done on every call of the function
  funcctx = per_MultiFuncCall(fcinfo);
  pindex = asArr(funcctx.user_fctx, "i32");
  const itm_in = new pg_itm_in();
  const nulls = padArray(newArray(3, false), [false]);
  const values = newArray<Datum>(3, 0);
  while ((abbrev = pg_get_next_timezone_abbrev(pindex, session_timezone)) !== null) {
    // Ignore abbreviations that aren't all-alphabetic
    if (strspn(abbrev, $("ABCDEFGHIJKLMNOPQRSTUVWXYZ")) !== strlen(abbrev)) {
      continue;
    }
    // Determine the current meaning of the abbrev
    if (!pg_interpret_timezone_abbrev(abbrev, t, gmtoff, isdst, session_timezone)) {
      continue;
    }
    // hm, not actually used in this zone?
    values[0] = cstring_to_text(abbrev) ?? 0;
    // Convert offset (in seconds) to an interval; can't overflow
    itm_in.$zero();
    itm_in.tm_usec = BigInt.asIntN(64, BigInt(gmtoff[0]) * 1000000n);
    resInterval = Interval.palloc();
    itmin2interval(itm_in, resInterval);
    values[1] = IntervalPGetDatum(resInterval);
    values[2] = BoolGetDatum(isdst[0] !== 0);
    tuple = heap_form_tuple(funcctx.tuple_desc, values, nulls);
    result = HeapTupleGetDatum(tuple);
    {
      let rsi: ReturnSetInfo = null;
      funcctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return result;
    }
  }
  {
    let rsi: ReturnSetInfo = null;
    end_MultiFuncCall(fcinfo, funcctx);
    rsi = fcinfo.resultinfo as any as ReturnSetInfo;
    rsi.isDone = ExprEndResult;
    fcinfo.isnull = true;
    return 0;
  }
}

/**
 * This set-returning function reads all the time zone abbreviations
 * defined by the timezone_abbreviations setting,
 * and returns a set of (abbrev, utc_offset, is_dst).
 */
export function pg_timezone_abbrevs_abbrevs(fcinfo: FunctionCallInfoBaseData): Datum {
  let funcctx: FuncCallContext = null;
  let pindex: Arr<number> = null;
  let result: Datum = 0;
  let tuple: HeapTupleData = null;
  let tp: datetkn = null;
  let gmtoffset: number = 0;
  let is_dst: boolean = false;
  let p$: Mem = null, p = 0;
  let resInterval: Interval = null;
  // stuff done only on the first call of the function
  if (fcinfo.flinfo.fn_extra === null) {
    const tupdesc = [null] as Arr<TupleDescData>;
    let oldcontext: MemoryContextData = null;
    // create a function context for cross-call persistence
    funcctx = init_MultiFuncCall(fcinfo);
    // switch to memory context appropriate for multiple function calls
    oldcontext = MemoryContextSwitchTo(funcctx.multi_call_memory_ctx);
    // allocate memory for user context
    pindex = numbers(Int32Array, 1);
    pindex[0] = 0;
    funcctx.user_fctx = typed(pindex, "i32");
    if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
      throw elog(21, $c, 5280, 'pg_timezone_abbrevs_abbrevs')("return type must be a row type");
    }
    funcctx.tuple_desc = tupdesc[0];
    MemoryContextSwitchTo(oldcontext);
  }
  // stuff done on every call of the function
  funcctx = per_MultiFuncCall(fcinfo);
  pindex = asArr(funcctx.user_fctx, "i32");
  if (zoneabbrevtbl === null || pindex[0] >= zoneabbrevtbl.numabbrevs) {
    {
      let rsi: ReturnSetInfo = null;
      end_MultiFuncCall(fcinfo, funcctx);
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprEndResult;
      fcinfo.isnull = true;
      return 0;
    }
  }
  tp = datetkn.at(zoneabbrevtbl.abbrevs, pindex[0]);
  switch (tp.type) {
    case TZ:
      gmtoffset = tp.value;
      is_dst = false;
      break;
    case DTZ:
      gmtoffset = tp.value;
      is_dst = true;
      break;
    case DYNTZ:
      {
        // Determine the current meaning of the abbrev
        let tzp: pg_tz = null;
        let now: TimestampTz = 0n;
        const isdst = [0];
        const extra = new DateTimeErrorExtra();
        tzp = FetchDynamicTimeZone(zoneabbrevtbl, tp, extra);
        if (tzp === null) {
          DateTimeParseError(DTERR_BAD_ZONE_ABBREV, extra, null, null, null);
        }
        now = GetCurrentTransactionStartTimestamp();
        gmtoffset = -DetermineTimeZoneAbbrevOffsetTS(now, tp.token, tzp, isdst);
        is_dst = isdst[0] !== 0;
        break;
      }
    default:
      throw elog(21, $c, 5327, 'pg_timezone_abbrevs_abbrevs')("unrecognized timezone type %d", tp.type);
      gmtoffset = 0; // keep compiler quiet
      is_dst = false;
      break;
  }
  const buffer = newBytes(11);
  // Convert name to text, using upcasing conversion that is the inverse of
  // what ParseDateTime() uses.
  strlcpy(buffer, tp.token, 11);
  for (p$ = memOf(buffer), p = offOf(buffer); p$.u8[p]; ptrTo(p$, p++)) {
    p$.u8[p] = pg_toupper(p$.u8[p]);
  }
  const values = newArray<Datum>(3, 0);
  values[0] = cstring_to_text(buffer) ?? 0;
  const itm_in = new pg_itm_in();
  // Convert offset (in seconds) to an interval; can't overflow
  itm_in.tm_usec = BigInt.asIntN(64, BigInt(gmtoffset) * 1000000n);
  resInterval = Interval.palloc();
  itmin2interval(itm_in, resInterval);
  values[1] = IntervalPGetDatum(resInterval);
  values[2] = BoolGetDatum(is_dst);
  pindex[0]++;
  const nulls = padArray(newArray(3, false), [false]);
  tuple = heap_form_tuple(funcctx.tuple_desc, values, nulls);
  result = HeapTupleGetDatum(tuple);
  {
    let rsi: ReturnSetInfo = null;
    funcctx.call_cntr++;
    rsi = fcinfo.resultinfo as any as ReturnSetInfo;
    rsi.isDone = ExprMultipleResult;
    return result;
  }
}

/**
 * This set-returning function reads all the available full time zones
 * and returns a set of (name, abbrev, utc_offset, is_dst).
 */
export function pg_timezone_names(fcinfo: FunctionCallInfoBaseData): Datum {
  const rsinfo: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  let tzenum: pg_tzenum = null;
  let tz: pg_tz = null;
  const tzoff = [0];
  const fsec = [0];
  const tzn = [null] as Arr<Ptr>;
  let resInterval: Interval = null;
  InitMaterializedSRF(fcinfo, 0);
  // initialize timezone scanning code
  tzenum = pg_tzenumerate_start();
  const itm_in = new pg_itm_in();
  const tm = new pg_tm();
  const nulls = padArray(newArray(4, false), [false]);
  const values = newArray<Datum>(4, 0);
  // search for another zone to display
  for (;;) {
    tz = pg_tzenumerate_next(tzenum);
    if (tz === null) {
      break;
    }
    // Convert now() to local time in this zone
    if (timestamp2tm(GetCurrentTransactionStartTimestamp(), tzoff, tm, fsec, tzn, tz) !== 0) {
      continue;
    }
    // ignore if conversion fails
    // IANA's rather silly "Factory" time zone used to emit ridiculously
    // long "abbreviations" such as "Local time zone must be set--see zic
    // manual page" or "Local time zone must be set--use tzsetup".  While
    // modern versions of tzdb emit the much saner "-00", it seems some
    // benighted packagers are hacking the IANA data so that it continues
    // to produce these strings.  To prevent producing a weirdly wide
    // abbrev column, reject ridiculously long abbreviations.
    if (tzn[0] !== null && strlen(tzn[0]) > 31) {
      continue;
    }
    values[0] = cstring_to_text(pg_get_timezone_name(tz)) ?? 0;
    values[1] = cstring_to_text(tzn[0] ? tzn[0] : $("")) ?? 0;
    // Convert tzoff to an interval; can't overflow
    itm_in.$zero();
    itm_in.tm_usec = BigInt.asIntN(64, BigInt(-tzoff[0]) * 1000000n);
    resInterval = Interval.palloc();
    itmin2interval(itm_in, resInterval);
    values[2] = IntervalPGetDatum(resInterval);
    values[3] = BoolGetDatum(tm.tm_isdst > 0);
    tuplestore_putvalues(rsinfo.setResult, rsinfo.setDesc, values, nulls);
  }
  pg_tzenumerate_end(tzenum);
  return 0;
}

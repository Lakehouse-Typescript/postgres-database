// formatting.c
//
// src/backend/utils/adt/formatting.c
//
//
//  Portions Copyright (c) 1999-2026, PostgreSQL Global Development Group
//
//
//  TO_CHAR(); TO_TIMESTAMP(); TO_DATE(); TO_NUMBER();
//
//  The PostgreSQL routines for a timestamp/int/float/numeric formatting,
//  inspired by the Oracle TO_CHAR() / TO_DATE() / TO_NUMBER() routines.
//
//
//  Cache & Memory:
// Routines use (itself) internal cache for format pictures.
//
// The cache uses a static buffer and is persistent across transactions.  If
// the format-picture is bigger than the cache buffer, the parser is called
// always.
//
//  NOTE for Number version:
// All in this version is implemented as keywords ( => not used
// suffixes), because a format picture is for *one* item (number)
// only. It not is as a timestamp version, where each keyword (can)
// has suffix.
//
//  NOTE for Timestamp routines:
// In this module the POSIX 'struct tm' type is *not* used, but rather
// PgSQL type, which has tm_mon based on one (*non* zero) and
// year *not* based on 1900, but is used full year number.
// Module supports AD / BC / AM / PM.
//
// Supported types for to_char():
//
//   Timestamp, Numeric, int4, int8, float4, float8
//
// Supported types for reverse conversion:
//
//   Timestamp  - to_timestamp()
//   Date    - to_date()
//   Numeric    - to_number()
//
//
// Karel Zak
//
// TODO
// - better number building (formatting) / parsing, now it isn't
//     ideal code
// - use Assert()
// - add support for number spelling
// - add support for string to string formatting (we must be better
//   than Oracle :-),
//   to_char('Hello', 'X X X X X') -> 'H e l l o'
import { scanner_isspace } from '../../parser/scansup.ts';
import { AdjustTimeForTypmod, tm2time, tm2timetz } from './date.ts';
import { DateTimeParseError, DecodeTimezoneAbbrevPrefix, DetermineTimeZoneAbbrevOffset, DetermineTimeZoneOffset, ValidateDate, date2j, days, j2date, months } from './datetime.ts';
import { dtoi4 } from './float.ts';
import { int4mul, int4out } from './int.ts';
import { dtoi8, int8mul, int8out } from './int8.ts';
import { int64_to_numeric, numeric_in, numeric_int4_safe, numeric_mul, numeric_out, numeric_out_sci, numeric_power, numeric_round } from './numeric.ts';
import { PGLC_localeconv, cache_locale_time, localized_abbrev_days, localized_abbrev_months, localized_full_days, localized_full_months, pg_newlocale_from_collation, pg_strfold, pg_strlower, pg_strtitle, pg_strupper } from './pg_locale.ts';
import { AdjustTimestampForTypmod, date2isoweek, date2isoyear, date2isoyearday, interval2itm, isoweek2date, isoweek2j, isoweekdate2date, timestamp2tm, tm2timestamp } from './timestamp.ts';
import { cstring_to_text, text_to_cstring } from './varlena.ts';
import { errcode, errdetail, errhint, errmsg } from '../error/elog.ts';
import { DirectFunctionCall1Coll, DirectFunctionCall2Coll, DirectFunctionCall3Coll, pg_detoast_datum_packed } from '../fmgr/fmgr.ts';
import { GetDatabaseEncoding, pg_mbcliplen, pg_mblen_cstr, pg_mblen_range, pg_mbstrlen, pg_mbstrlen_with_len } from '../mb/mbutils.ts';
import { TopMemoryContext, mul_size, pnstrdup, pstrdup } from '../mmgr/mcxt.ts';
import { psprintf } from '../../../common/psprintf.ts';
import { PG_INT32_MAX, PG_INT32_MIN } from '../../../include/c.ts';
import { DATEOID, TIMEOID, TIMESTAMPOID, TIMESTAMPTZOID, TIMETZOID } from '../../../include/catalog/pg_type_d.ts';
import { pg_add_s32_overflow } from '../../../include/common/int.inline.ts';
import { DAYS_PER_MONTH, HOURS_PER_DAY, Interval, MAX_TZDISP_HOUR, MINS_PER_HOUR, MONTHS_PER_YEAR, POSTGRES_EPOCH_JDATE, SECS_PER_HOUR, SECS_PER_MINUTE, USECS_PER_SEC, pg_itm } from '../../../include/datatype/timestamp.ts';
import { PG_UTF8 } from '../../../include/mb/pg_wchar.ts';
import { ErrorSaveContext } from '../../../include/nodes/miscnodes.ts';
import { T_ErrorSaveContext } from '../../../include/nodes/nodes.ts';
import { pg_tm } from '../../../include/pgtime.ts';
import { pg_ascii_tolower, pg_ascii_toupper } from '../../../include/port.inline.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { DBL_DIG, ERANGE, FLT_DIG, INT_MAX, INT_MIN, _ISalpha, _ISdigit, _ISspace } from '../../../include/system.ts';
import { TimeTzADT } from '../../../include/utils/date.ts';
import { DateADTGetDatum, TimeADTGetDatum, TimeTzADTPGetDatum } from '../../../include/utils/date.inline.ts';
import { DTERR_FIELD_OVERFLOW, DTERR_TZDISP_OVERFLOW, DTK_DATE_M } from '../../../include/utils/datetime.ts';
import { DatumGetNumeric, NumericGetDatum } from '../../../include/utils/numeric.inline.ts';
import { DatumGetIntervalP, DatumGetTimestamp, TimestampGetDatum, TimestampTzGetDatum } from '../../../include/utils/timestamp.inline.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, allocArray, allocObjs, arrDiff, bare, elemAt, fieldBox, firstOf, isinf, memOf, memcpy, memset, newArray, newBytes, offOf, ptrTo, refAt, samePtr, setArr, setPlain, struct, structArray, subArr, toInt8, zeroArr } from '../../../runtime/c.ts';
import { CStringGetDatum, DatumGetCString, DatumGetFloat4, DatumGetFloat8, DatumGetInt32, DatumGetInt64, DatumGetPointer, Float8GetDatum, Int32GetDatum, Int64GetDatum, ObjectIdGetDatum, SET_VARSIZE, VARDATA, VARDATA_ANY, VARSIZE_ANY_EXHDR } from '../../../runtime/datum.ts';
import { ereport, errsave } from '../../../runtime/error.ts';
import { __ctype_b_loc, abs, errno, fabs, pow, rint, set_errno, strcat, strchr, strcmp, strcpy, strlcpy, strlen, strncmp, strtol } from '../../../runtime/libc.ts';
import { palloc, palloc0, pfree, repalloc } from '../../../runtime/memory.ts';
import { pg_snprintf, pg_sprintf, sscanf } from '../../../runtime/printf.ts';
import { session_timezone } from '../../../timezone/pgtz.ts';
import type { NumericData } from './numeric.ts';
import type { Timestamp, TimestampTz, fsec_t } from '../../../include/datatype/timestamp.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { pg_tz } from '../../../include/pgtz.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { lconv } from '../../../include/system.ts';
import type { DateADT, TimeADT } from '../../../include/utils/date.ts';
import type { pg_locale_struct } from '../../../include/utils/pg_locale.ts';

export const DCH_SUFFIX_TH = 2;
export const DCH_SUFFIX_th = 4;
export const DCH_SUFFIX_FM = 1;
export const DCH_SUFFIX_TM = 16;
export const TM_SUFFIX_LEN = 2;
export const DCH_SUFFIX_SP = 8;
export const NUM_F_ZERO = 8;
export const NUM_F_BLANK = 16;
export const NUM_F_LDECIMAL = 4;
export const NUM_F_DECIMAL = 2;
export const NUM_F_FILLMODE = 32;
export const NUM_F_LSIGN = 64;
export const NUM_F_MINUS = 256;
export const NUM_F_MINUS_POST = 8192;
export const NUM_F_PLUS = 512;
export const NUM_F_PLUS_POST = 4096;
export const NUM_F_BRACKET = 128;
export const NUM_F_ROMAN = 1024;
export const NUM_F_MULTI = 2048;
export const NUM_F_EEEE = 16384;
export const DCH_FLAG = 1;
export const NUM_FLAG = 2;
export const STD_FLAG = 4;
export const DCH_MAX_ITEM_SIZ = 12;
export const DCH_TIMED = 2;
export const DCH_ZONED = 4;
export const DCH_DATED = 1;
export const DCH_CACHE_ENTRIES = 20;
export const DCH_CACHE_SIZE = 80;
export const NUM_CACHE_ENTRIES = 20;
export const NUM_CACHE_SIZE = 38;
export const MAX_ROMAN_LEN = 15;
export const NUM_MAX_ITEM_SIZ = 8;

export type KeySuffixType = number;
export const SUFFTYPE_PREFIX: number = 1;
export const SUFFTYPE_POSTFIX: number = 2;

/**
 * FromCharDateMode
 *
 * This value is used to nominate one of several distinct (and mutually
 * exclusive) date conventions that a keyword can belong to.
 */

export const FROM_CHAR_DATE_NONE: number = 0;
export const FROM_CHAR_DATE_GREGORIAN: number = 1;
export const FROM_CHAR_DATE_ISOWEEK: number = 2;

export type FormatNodeType = number;
export const NODE_TYPE_END: number = 1;
export const NODE_TYPE_ACTION: number = 2;
export const NODE_TYPE_CHAR: number = 3;
export const NODE_TYPE_SEPARATOR: number = 4;
export const NODE_TYPE_SPACE: number = 5;

/** Flags & Options: */

export type TH_Case = number;
export const TH_UPPER: number = 1;
export const TH_LOWER: number = 2;

export type NUMDesc_lsign = number;
export const NUM_LSIGN_PRE: number = -1;
export const NUM_LSIGN_POST: number = 1;
export const NUM_LSIGN_NONE: number = 0;
export const DCH_A_D: number = 0;
export const DCH_A_M: number = 1;
export const DCH_AD: number = 2;
export const DCH_AM: number = 3;
export const DCH_B_C: number = 4;
export const DCH_BC: number = 5;
export const DCH_CC: number = 6;
export const DCH_DAY: number = 7;
export const DCH_DDD: number = 8;
export const DCH_DD: number = 9;
export const DCH_DY: number = 10;
export const DCH_Day: number = 11;
export const DCH_Dy: number = 12;
export const DCH_D: number = 13;
export const DCH_FF1: number = 14;
export const DCH_FF2: number = 15;
export const DCH_FF3: number = 16;
export const DCH_FF4: number = 17;
export const DCH_FF5: number = 18;
export const DCH_FF6: number = 19;
export const DCH_FX: number = 20;
export const DCH_HH24: number = 21;
export const DCH_HH12: number = 22;
export const DCH_HH: number = 23;
export const DCH_IDDD: number = 24;
export const DCH_ID: number = 25;
export const DCH_IW: number = 26;
export const DCH_IYYY: number = 27;
export const DCH_IYY: number = 28;
export const DCH_IY: number = 29;
export const DCH_I: number = 30;
export const DCH_J: number = 31;
export const DCH_MI: number = 32;
export const DCH_MM: number = 33;
export const DCH_MONTH: number = 34;
export const DCH_MON: number = 35;
export const DCH_MS: number = 36;
export const DCH_Month: number = 37;
export const DCH_Mon: number = 38;
export const DCH_OF: number = 39;
export const DCH_P_M: number = 40;
export const DCH_PM: number = 41;
export const DCH_Q: number = 42;
export const DCH_RM: number = 43;
export const DCH_SSSSS: number = 44;
export const DCH_SSSS: number = 45;
export const DCH_SS: number = 46;
export const DCH_TZH: number = 47;
export const DCH_TZM: number = 48;
export const DCH_TZ: number = 49;
export const DCH_US: number = 50;
export const DCH_WW: number = 51;
export const DCH_W: number = 52;
export const DCH_Y_YYY: number = 53;
export const DCH_YYYY: number = 54;
export const DCH_YYY: number = 55;
export const DCH_YY: number = 56;
export const DCH_Y: number = 57;
export const DCH_a_d: number = 58;
export const DCH_a_m: number = 59;
export const DCH_ad: number = 60;
export const DCH_am: number = 61;
export const DCH_b_c: number = 62;
export const DCH_bc: number = 63;
export const DCH_cc: number = 64;
export const DCH_day: number = 65;
export const DCH_ddd: number = 66;
export const DCH_dd: number = 67;
export const DCH_dy: number = 68;
export const DCH_d: number = 69;
export const DCH_ff1: number = 70;
export const DCH_ff2: number = 71;
export const DCH_ff3: number = 72;
export const DCH_ff4: number = 73;
export const DCH_ff5: number = 74;
export const DCH_ff6: number = 75;
export const DCH_fx: number = 76;
export const DCH_hh24: number = 77;
export const DCH_hh12: number = 78;
export const DCH_hh: number = 79;
export const DCH_iddd: number = 80;
export const DCH_id: number = 81;
export const DCH_iw: number = 82;
export const DCH_iyyy: number = 83;
export const DCH_iyy: number = 84;
export const DCH_iy: number = 85;
export const DCH_i: number = 86;
export const DCH_j: number = 87;
export const DCH_mi: number = 88;
export const DCH_mm: number = 89;
export const DCH_month: number = 90;
export const DCH_mon: number = 91;
export const DCH_ms: number = 92;
export const DCH_of: number = 93;
export const DCH_p_m: number = 94;
export const DCH_pm: number = 95;
export const DCH_q: number = 96;
export const DCH_rm: number = 97;
export const DCH_sssss: number = 98;
export const DCH_ssss: number = 99;
export const DCH_ss: number = 100;
export const DCH_tzh: number = 101;
export const DCH_tzm: number = 102;
export const DCH_tz: number = 103;
export const DCH_us: number = 104;
export const DCH_ww: number = 105;
export const DCH_w: number = 106;
export const DCH_y_yyy: number = 107;
export const DCH_yyyy: number = 108;
export const DCH_yyy: number = 109;
export const DCH_yy: number = 110;
export const DCH_y: number = 111;
export const _DCH_last_: number = 112;
export const NUM_COMMA: number = 0;
export const NUM_DEC: number = 1;
export const NUM_0: number = 2;
export const NUM_9: number = 3;
export const NUM_B: number = 4;
export const NUM_C: number = 5;
export const NUM_D: number = 6;
export const NUM_E: number = 7;
export const NUM_FM: number = 8;
export const NUM_G: number = 9;
export const NUM_L: number = 10;
export const NUM_MI: number = 11;
export const NUM_PL: number = 12;
export const NUM_PR: number = 13;
export const NUM_RN: number = 14;
export const NUM_SG: number = 15;
export const NUM_SP: number = 16;
export const NUM_S: number = 17;
export const NUM_TH: number = 18;
export const NUM_V: number = 19;
export const NUM_b: number = 20;
export const NUM_c: number = 21;
export const NUM_d: number = 22;
export const NUM_e: number = 23;
export const NUM_fm: number = 24;
export const NUM_g: number = 25;
export const NUM_l: number = 26;
export const NUM_mi: number = 27;
export const NUM_pl: number = 28;
export const NUM_pr: number = 29;
export const NUM_rn: number = 30;
export const NUM_sg: number = 31;
export const NUM_sp: number = 32;
export const NUM_s: number = 33;
export const NUM_th: number = 34;
export const NUM_v: number = 35;
export const _NUM_last_: number = 36;

export type FromCharDateMode = number;

export type DCH_poz = number;

export type NUM_poz = number;

export class KeySuffix extends Struct {
  /** suffix string */
  name: Ptr = null;
  /** suffix length */
  len: number = 0;
  /** used in node->suffix */
  id: number = 0;
  /** prefix / postfix */
  type: number = 0;
  $copy(s: any): void { this.name = s.name; this.len = s.len; this.id = s.id; this.type = s.type; }
  $clear(): void { this.name = null; this.len = 0; this.id = 0; this.type = 0; }
  static at(p: KeySuffix, i: number): KeySuffix { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["name", 0, "ptr", 0], ["len", 8, "un64", 0], ["id", 16, "i32", 0], ["type", 20, "e32", 0]];
}

export class KeyWord extends Struct {
  name: Ptr = null;
  len: number = 0;
  id: number = 0;
  is_digit: boolean = false;
  date_mode: number = 0;
  $copy(s: any): void { this.name = s.name; this.len = s.len; this.id = s.id; this.is_digit = s.is_digit; this.date_mode = s.date_mode; }
  $clear(): void { this.name = null; this.len = 0; this.id = 0; this.is_digit = false; this.date_mode = 0; }
  static at(p: KeyWord, i: number): KeyWord { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["name", 0, "ptr", 0], ["len", 8, "un64", 0], ["id", 16, "i32", 0], ["is_digit", 20, "bool", 0], ["date_mode", 24, "e32", 0]];
}

export class FormatNode extends Struct {
  type: number = 0;
  /** if type is CHAR */
  character: Ptr = newBytes(5);
  suffix: number = 0;
  /** if type is ACTION */
  key: KeyWord = null;
  $copy(s: any): void { this.type = s.type; setArr(this.character, s.character, 5); this.suffix = s.suffix; this.key = s.key; }
  $clear(): void { this.type = 0; zeroArr(this.character, "mem", 5, null); this.suffix = 0; this.key = null; }
  static at(p: FormatNode, i: number): FormatNode { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["character", 4, "mem[]", 5], ["suffix", 9, "u8", 0], ["key", 16, "ptr", 0]];
}

/** Number description struct */
export class NUMDesc extends Struct {
  /** (count) numbers before decimal */
  pre: number = 0;
  /** (count) numbers after decimal */
  post: number = 0;
  /** want locales sign */
  lsign: number = 0;
  /** number parameters (NUM_F_*) */
  flag: number = 0;
  /** tmp value for lsign */
  pre_lsign_num: number = 0;
  /** multiplier for 'V' */
  multi: number = 0;
  /** position of first zero */
  zero_start: number = 0;
  /** position of last zero */
  zero_end: number = 0;
  /** needs it locale */
  need_locale: boolean = false;
  $copy(s: any): void { this.pre = s.pre; this.post = s.post; this.lsign = s.lsign; this.flag = s.flag; this.pre_lsign_num = s.pre_lsign_num; this.multi = s.multi; this.zero_start = s.zero_start; this.zero_end = s.zero_end; this.need_locale = s.need_locale; }
  $clear(): void { this.pre = 0; this.post = 0; this.lsign = 0; this.flag = 0; this.pre_lsign_num = 0; this.multi = 0; this.zero_start = 0; this.zero_end = 0; this.need_locale = false; }
  static at(p: NUMDesc, i: number): NUMDesc { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 36;
  static $layout: Layout = [["pre", 0, "i32", 0], ["post", 4, "i32", 0], ["lsign", 8, "e32", 0], ["flag", 12, "i32", 0], ["pre_lsign_num", 16, "i32", 0], ["multi", 20, "i32", 0], ["zero_start", 24, "i32", 0], ["zero_end", 28, "i32", 0], ["need_locale", 32, "bool", 0]];
}

export class DCHCacheEntry extends Struct {
  format: FormatNode[] = allocArray(FormatNode, 81);
  str: Ptr = newBytes(81);
  std: boolean = false;
  valid: boolean = false;
  age: number = 0;
  $copy(s: any): void { setArr(this.format, s.format, 81); setArr(this.str, s.str, 81); this.std = s.std; this.valid = s.valid; this.age = s.age; }
  $clear(): void { zeroArr(this.format, "obj", 81, null); zeroArr(this.str, "mem", 81, null); this.std = false; this.valid = false; this.age = 0; }
  static at(p: DCHCacheEntry, i: number): DCHCacheEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 2032;
  static $layout: Layout = [["format", 0, "obj[]", 81, () => FormatNode], ["str", 1944, "mem[]", 81], ["std", 2025, "bool", 0], ["valid", 2026, "bool", 0], ["age", 2028, "i32", 0]];
}

export class NUMCacheEntry extends Struct {
  format: FormatNode[] = allocArray(FormatNode, 39);
  str: Ptr = newBytes(39);
  valid: boolean = false;
  age: number = 0;
  Num: NUMDesc = new NUMDesc();
  $copy(s: any): void { setArr(this.format, s.format, 39); setArr(this.str, s.str, 39); this.valid = s.valid; this.age = s.age; this.Num.$set(s.Num); }
  $clear(): void { zeroArr(this.format, "obj", 39, null); zeroArr(this.str, "mem", 39, null); this.valid = false; this.age = 0; this.Num.$zero(); }
  static at(p: NUMCacheEntry, i: number): NUMCacheEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 1016;
  static $layout: Layout = [["format", 0, "obj[]", 39, () => FormatNode], ["str", 936, "mem[]", 39], ["valid", 975, "bool", 0], ["age", 976, "i32", 0], ["Num", 980, "obj", 0, () => NUMDesc]];
}

/** For char->date/time conversion */
export class TmFromChar extends Struct {
  mode: number = 0;
  hh$v: number = 0;
  hh$p: Arr<number> = null;
  get hh(): number { const p = this.hh$p; return p === null ? this.hh$v : p[0]; }
  set hh(v: number) { const p = this.hh$p; if (p === null) this.hh$v = v; else p[0] = v; }
  get hh$(): Arr<number> { return (this.hh$p ??= fieldBox(this.hh$v, "i32")); }
  pm$v: number = 0;
  pm$p: Arr<number> = null;
  get pm(): number { const p = this.pm$p; return p === null ? this.pm$v : p[0]; }
  set pm(v: number) { const p = this.pm$p; if (p === null) this.pm$v = v; else p[0] = v; }
  get pm$(): Arr<number> { return (this.pm$p ??= fieldBox(this.pm$v, "i32")); }
  mi$v: number = 0;
  mi$p: Arr<number> = null;
  get mi(): number { const p = this.mi$p; return p === null ? this.mi$v : p[0]; }
  set mi(v: number) { const p = this.mi$p; if (p === null) this.mi$v = v; else p[0] = v; }
  get mi$(): Arr<number> { return (this.mi$p ??= fieldBox(this.mi$v, "i32")); }
  ss$v: number = 0;
  ss$p: Arr<number> = null;
  get ss(): number { const p = this.ss$p; return p === null ? this.ss$v : p[0]; }
  set ss(v: number) { const p = this.ss$p; if (p === null) this.ss$v = v; else p[0] = v; }
  get ss$(): Arr<number> { return (this.ss$p ??= fieldBox(this.ss$v, "i32")); }
  ssss$v: number = 0;
  ssss$p: Arr<number> = null;
  get ssss(): number { const p = this.ssss$p; return p === null ? this.ssss$v : p[0]; }
  set ssss(v: number) { const p = this.ssss$p; if (p === null) this.ssss$v = v; else p[0] = v; }
  get ssss$(): Arr<number> { return (this.ssss$p ??= fieldBox(this.ssss$v, "i32")); }
  /** stored as 1-7, Sunday = 1, 0 means missing */
  d$v: number = 0;
  d$p: Arr<number> = null;
  get d(): number { const p = this.d$p; return p === null ? this.d$v : p[0]; }
  set d(v: number) { const p = this.d$p; if (p === null) this.d$v = v; else p[0] = v; }
  get d$(): Arr<number> { return (this.d$p ??= fieldBox(this.d$v, "i32")); }
  dd$v: number = 0;
  dd$p: Arr<number> = null;
  get dd(): number { const p = this.dd$p; return p === null ? this.dd$v : p[0]; }
  set dd(v: number) { const p = this.dd$p; if (p === null) this.dd$v = v; else p[0] = v; }
  get dd$(): Arr<number> { return (this.dd$p ??= fieldBox(this.dd$v, "i32")); }
  ddd$v: number = 0;
  ddd$p: Arr<number> = null;
  get ddd(): number { const p = this.ddd$p; return p === null ? this.ddd$v : p[0]; }
  set ddd(v: number) { const p = this.ddd$p; if (p === null) this.ddd$v = v; else p[0] = v; }
  get ddd$(): Arr<number> { return (this.ddd$p ??= fieldBox(this.ddd$v, "i32")); }
  mm$v: number = 0;
  mm$p: Arr<number> = null;
  get mm(): number { const p = this.mm$p; return p === null ? this.mm$v : p[0]; }
  set mm(v: number) { const p = this.mm$p; if (p === null) this.mm$v = v; else p[0] = v; }
  get mm$(): Arr<number> { return (this.mm$p ??= fieldBox(this.mm$v, "i32")); }
  ms$v: number = 0;
  ms$p: Arr<number> = null;
  get ms(): number { const p = this.ms$p; return p === null ? this.ms$v : p[0]; }
  set ms(v: number) { const p = this.ms$p; if (p === null) this.ms$v = v; else p[0] = v; }
  get ms$(): Arr<number> { return (this.ms$p ??= fieldBox(this.ms$v, "i32")); }
  year$v: number = 0;
  year$p: Arr<number> = null;
  get year(): number { const p = this.year$p; return p === null ? this.year$v : p[0]; }
  set year(v: number) { const p = this.year$p; if (p === null) this.year$v = v; else p[0] = v; }
  get year$(): Arr<number> { return (this.year$p ??= fieldBox(this.year$v, "i32")); }
  bc$v: number = 0;
  bc$p: Arr<number> = null;
  get bc(): number { const p = this.bc$p; return p === null ? this.bc$v : p[0]; }
  set bc(v: number) { const p = this.bc$p; if (p === null) this.bc$v = v; else p[0] = v; }
  get bc$(): Arr<number> { return (this.bc$p ??= fieldBox(this.bc$v, "i32")); }
  ww$v: number = 0;
  ww$p: Arr<number> = null;
  get ww(): number { const p = this.ww$p; return p === null ? this.ww$v : p[0]; }
  set ww(v: number) { const p = this.ww$p; if (p === null) this.ww$v = v; else p[0] = v; }
  get ww$(): Arr<number> { return (this.ww$p ??= fieldBox(this.ww$v, "i32")); }
  w$v: number = 0;
  w$p: Arr<number> = null;
  get w(): number { const p = this.w$p; return p === null ? this.w$v : p[0]; }
  set w(v: number) { const p = this.w$p; if (p === null) this.w$v = v; else p[0] = v; }
  get w$(): Arr<number> { return (this.w$p ??= fieldBox(this.w$v, "i32")); }
  cc$v: number = 0;
  cc$p: Arr<number> = null;
  get cc(): number { const p = this.cc$p; return p === null ? this.cc$v : p[0]; }
  set cc(v: number) { const p = this.cc$p; if (p === null) this.cc$v = v; else p[0] = v; }
  get cc$(): Arr<number> { return (this.cc$p ??= fieldBox(this.cc$v, "i32")); }
  j$v: number = 0;
  j$p: Arr<number> = null;
  get j(): number { const p = this.j$p; return p === null ? this.j$v : p[0]; }
  set j(v: number) { const p = this.j$p; if (p === null) this.j$v = v; else p[0] = v; }
  get j$(): Arr<number> { return (this.j$p ??= fieldBox(this.j$v, "i32")); }
  us$v: number = 0;
  us$p: Arr<number> = null;
  get us(): number { const p = this.us$p; return p === null ? this.us$v : p[0]; }
  set us(v: number) { const p = this.us$p; if (p === null) this.us$v = v; else p[0] = v; }
  get us$(): Arr<number> { return (this.us$p ??= fieldBox(this.us$v, "i32")); }
  /** is it YY or YYYY ? */
  yysz: number = 0;
  /** 12 or 24 hour clock? */
  clock_12_hour: boolean = false;
  /** +1, -1, or 0 if no TZH/TZM fields */
  tzsign: number = 0;
  tzh$v: number = 0;
  tzh$p: Arr<number> = null;
  get tzh(): number { const p = this.tzh$p; return p === null ? this.tzh$v : p[0]; }
  set tzh(v: number) { const p = this.tzh$p; if (p === null) this.tzh$v = v; else p[0] = v; }
  get tzh$(): Arr<number> { return (this.tzh$p ??= fieldBox(this.tzh$v, "i32")); }
  tzm$v: number = 0;
  tzm$p: Arr<number> = null;
  get tzm(): number { const p = this.tzm$p; return p === null ? this.tzm$v : p[0]; }
  set tzm(v: number) { const p = this.tzm$p; if (p === null) this.tzm$v = v; else p[0] = v; }
  get tzm$(): Arr<number> { return (this.tzm$p ??= fieldBox(this.tzm$v, "i32")); }
  /** fractional precision */
  ff: number = 0;
  /** was there a TZ field? */
  has_tz: boolean = false;
  /** GMT offset of fixed-offset zone abbrev */
  gmtoffset$v: number = 0;
  gmtoffset$p: Arr<number> = null;
  get gmtoffset(): number { const p = this.gmtoffset$p; return p === null ? this.gmtoffset$v : p[0]; }
  set gmtoffset(v: number) { const p = this.gmtoffset$p; if (p === null) this.gmtoffset$v = v; else p[0] = v; }
  get gmtoffset$(): Arr<number> { return (this.gmtoffset$p ??= fieldBox(this.gmtoffset$v, "i32")); }
  /** pg_tz for dynamic abbrev */
  tzp$v: pg_tz = null;
  tzp$p: Arr<pg_tz> = null;
  get tzp(): pg_tz { const p = this.tzp$p; return p === null ? this.tzp$v : p[0]; }
  set tzp(v: pg_tz) { const p = this.tzp$p; if (p === null) this.tzp$v = v; else p[0] = v; }
  get tzp$(): Arr<pg_tz> { return (this.tzp$p ??= fieldBox(this.tzp$v, "ptr")); }
  /** dynamic abbrev */
  abbrev: Ptr = null;
  $copy(s: any): void { this.mode = s.mode; this.hh = s.hh; this.pm = s.pm; this.mi = s.mi; this.ss = s.ss; this.ssss = s.ssss; this.d = s.d; this.dd = s.dd; this.ddd = s.ddd; this.mm = s.mm; this.ms = s.ms; this.year = s.year; this.bc = s.bc; this.ww = s.ww; this.w = s.w; this.cc = s.cc; this.j = s.j; this.us = s.us; this.yysz = s.yysz; this.clock_12_hour = s.clock_12_hour; this.tzsign = s.tzsign; this.tzh = s.tzh; this.tzm = s.tzm; this.ff = s.ff; this.has_tz = s.has_tz; this.gmtoffset = s.gmtoffset; this.tzp = s.tzp; this.abbrev = s.abbrev; }
  $clear(): void { this.mode = 0; this.hh = 0; this.pm = 0; this.mi = 0; this.ss = 0; this.ssss = 0; this.d = 0; this.dd = 0; this.ddd = 0; this.mm = 0; this.ms = 0; this.year = 0; this.bc = 0; this.ww = 0; this.w = 0; this.cc = 0; this.j = 0; this.us = 0; this.yysz = 0; this.clock_12_hour = false; this.tzsign = 0; this.tzh = 0; this.tzm = 0; this.ff = 0; this.has_tz = false; this.gmtoffset = 0; this.tzp = null; this.abbrev = null; }
  static at(p: TmFromChar, i: number): TmFromChar { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 120;
  static $layout: Layout = [["mode", 0, "e32", 0], ["hh", 4, "i32", 0], ["pm", 8, "i32", 0], ["mi", 12, "i32", 0], ["ss", 16, "i32", 0], ["ssss", 20, "i32", 0], ["d", 24, "i32", 0], ["dd", 28, "i32", 0], ["ddd", 32, "i32", 0], ["mm", 36, "i32", 0], ["ms", 40, "i32", 0], ["year", 44, "i32", 0], ["bc", 48, "i32", 0], ["ww", 52, "i32", 0], ["w", 56, "i32", 0], ["cc", 60, "i32", 0], ["j", 64, "i32", 0], ["us", 68, "i32", 0], ["yysz", 72, "i32", 0], ["clock_12_hour", 76, "bool", 0], ["tzsign", 80, "i32", 0], ["tzh", 84, "i32", 0], ["tzm", 88, "i32", 0], ["ff", 92, "i32", 0], ["has_tz", 96, "bool", 0], ["gmtoffset", 100, "i32", 0], ["tzp", 104, "ptr", 0], ["abbrev", 112, "ptr", 0]];
}

export class fmt_tz extends Struct {
  /** was there any TZ/TZH/TZM field? */
  has_tz: boolean = false;
  /** GMT offset in seconds */
  gmtoffset: number = 0;
  $copy(s: any): void { this.has_tz = s.has_tz; this.gmtoffset = s.gmtoffset; }
  $clear(): void { this.has_tz = false; this.gmtoffset = 0; }
  static at(p: fmt_tz, i: number): fmt_tz { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["has_tz", 0, "bool", 0], ["gmtoffset", 4, "i32", 0]];
}

/**
 * Datetime to char conversion
 *
 * To support intervals as well as timestamps, we use a custom "tm" struct
 * that is almost like struct pg_tm, but has a 64-bit tm_hour field.
 * We omit the tm_isdst and tm_zone fields, which are not used here.
 */
export class fmt_tm extends Struct {
  tm_sec: number = 0;
  tm_min: number = 0;
  tm_hour: bigint = 0n;
  tm_mday: number = 0;
  tm_mon: number = 0;
  tm_year: number = 0;
  tm_wday: number = 0;
  tm_yday: number = 0;
  tm_gmtoff: number = 0;
  $copy(s: any): void { this.tm_sec = s.tm_sec; this.tm_min = s.tm_min; this.tm_hour = s.tm_hour; this.tm_mday = s.tm_mday; this.tm_mon = s.tm_mon; this.tm_year = s.tm_year; this.tm_wday = s.tm_wday; this.tm_yday = s.tm_yday; this.tm_gmtoff = s.tm_gmtoff; }
  $clear(): void { this.tm_sec = 0; this.tm_min = 0; this.tm_hour = 0n; this.tm_mday = 0; this.tm_mon = 0; this.tm_year = 0; this.tm_wday = 0; this.tm_yday = 0; this.tm_gmtoff = 0; }
  static at(p: fmt_tm, i: number): fmt_tm { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["tm_sec", 0, "i32", 0], ["tm_min", 4, "i32", 0], ["tm_hour", 8, "i64", 0], ["tm_mday", 16, "i32", 0], ["tm_mon", 20, "i32", 0], ["tm_year", 24, "i32", 0], ["tm_wday", 28, "i32", 0], ["tm_yday", 32, "i32", 0], ["tm_gmtoff", 40, "n64", 0]];
}

export class TmToChar extends bare(fmt_tm) {
  /** fractional seconds */
  fsec$v: fsec_t = 0;
  fsec$p: Arr<fsec_t> = null;
  get fsec(): fsec_t { const p = this.fsec$p; return p === null ? this.fsec$v : p[0]; }
  set fsec(v: fsec_t) { const p = this.fsec$p; if (p === null) this.fsec$v = v; else p[0] = v; }
  get fsec$(): Arr<fsec_t> { return (this.fsec$p ??= fieldBox(this.fsec$v, "i32")); }
  /** timezone */
  tzn$v: Ptr = null;
  tzn$p: Arr<Ptr> = null;
  get tzn(): Ptr { const p = this.tzn$p; return p === null ? this.tzn$v : p[0]; }
  set tzn(v: Ptr) { const p = this.tzn$p; if (p === null) this.tzn$v = v; else p[0] = v; }
  get tzn$(): Arr<Ptr> { return (this.tzn$p ??= fieldBox(this.tzn$v, "ptr")); }
  constructor() { super(); this.tm_sec = 0; this.tm_min = 0; this.tm_hour = 0n; this.tm_mday = 0; this.tm_mon = 0; this.tm_year = 0; this.tm_wday = 0; this.tm_yday = 0; this.tm_gmtoff = 0; }
  $copy(s: any): void { super.$copy(s); this.fsec = s.fsec; this.tzn = s.tzn; }
  $clear(): void { super.$clear(); this.fsec = 0; this.tzn = null; }
  static at(p: TmToChar, i: number): TmToChar { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["fsec", 48, "i32", 0], ["tzn", 56, "ptr", 0]];
}

/** Number processor struct */
export class NUMProc extends Struct {
  is_to_char: boolean = false;
  /** number description */
  Num: NUMDesc = null;
  /** '-' or '+' */
  sign: number = 0;
  /** was sign write */
  sign_wrote: number = 0;
  /** number of write digits */
  num_count: number = 0;
  /** is inside number */
  num_in: number = 0;
  /** current position in number */
  num_curr: number = 0;
  /** spaces before first digit */
  out_pre_spaces: number = 0;
  /** to_number - was read dec. point */
  read_dec: number = 0;
  /** to_number - number of dec. digit */
  read_post: number = 0;
  /** to_number - number non-dec. digit */
  read_pre: number = 0;
  /** string with number */
  number: Ptr = null;
  /** pointer to current number position */
  number_p: Ptr = null;
  /** in / out buffer */
  inout: Ptr = null;
  /** pointer to current inout position */
  inout_p: Ptr = null;
  /** last relevant number after decimal point */
  last_relevant: Ptr = null;
  /** Locale */
  L_negative_sign: Ptr = null;
  L_positive_sign: Ptr = null;
  decimal: Ptr = null;
  L_thousands_sep: Ptr = null;
  L_currency_symbol: Ptr = null;
  $copy(s: any): void { this.is_to_char = s.is_to_char; this.Num = s.Num; this.sign = s.sign; this.sign_wrote = s.sign_wrote; this.num_count = s.num_count; this.num_in = s.num_in; this.num_curr = s.num_curr; this.out_pre_spaces = s.out_pre_spaces; this.read_dec = s.read_dec; this.read_post = s.read_post; this.read_pre = s.read_pre; this.number = s.number; this.number_p = s.number_p; this.inout = s.inout; this.inout_p = s.inout_p; this.last_relevant = s.last_relevant; this.L_negative_sign = s.L_negative_sign; this.L_positive_sign = s.L_positive_sign; this.decimal = s.decimal; this.L_thousands_sep = s.L_thousands_sep; this.L_currency_symbol = s.L_currency_symbol; }
  $clear(): void { this.is_to_char = false; this.Num = null; this.sign = 0; this.sign_wrote = 0; this.num_count = 0; this.num_in = 0; this.num_curr = 0; this.out_pre_spaces = 0; this.read_dec = 0; this.read_post = 0; this.read_pre = 0; this.number = null; this.number_p = null; this.inout = null; this.inout_p = null; this.last_relevant = null; this.L_negative_sign = null; this.L_positive_sign = null; this.decimal = null; this.L_thousands_sep = null; this.L_currency_symbol = null; }
  static at(p: NUMProc, i: number): NUMProc { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 136;
  static $layout: Layout = [["is_to_char", 0, "bool", 0], ["Num", 8, "ptr", 0], ["sign", 16, "i32", 0], ["sign_wrote", 20, "i32", 0], ["num_count", 24, "i32", 0], ["num_in", 28, "i32", 0], ["num_curr", 32, "i32", 0], ["out_pre_spaces", 36, "i32", 0], ["read_dec", 40, "i32", 0], ["read_post", 44, "i32", 0], ["read_pre", 48, "i32", 0], ["number", 56, "ptr", 0], ["number_p", 64, "ptr", 0], ["inout", 72, "ptr", 0], ["inout_p", 80, "ptr", 0], ["last_relevant", 88, "ptr", 0], ["L_negative_sign", 96, "ptr", 0], ["L_positive_sign", 104, "ptr", 0], ["decimal", 112, "ptr", 0], ["L_thousands_sep", 120, "ptr", 0], ["L_currency_symbol", 128, "ptr", 0]];
}

/** For error reports. */
const $c = 'formatting.c';

// Routines flags
// DATE-TIME flag
// NUMBER flag
// STANDARD flag
// KeyWord Index (ascii from position 32 (' ') to 126 (~))
// Maximal length of one node
// max localized day name
// roman number (RN has 15 chars)
// max localized day or month name
// Format parser structs
// suffix string
// suffix length
// used in node->suffix
// prefix / postfix
// FromCharDateMode
//
// This value is used to nominate one of several distinct (and mutually
// exclusive) date conventions that a keyword can belong to.
// Value does not affect date mode.
// Gregorian (day, month, year) style date
// ISO 8601 week date
// if type is CHAR
// keyword prefix/suffix code, if any
// (DCH_SUFFIX_*)
// if type is ACTION
// Full months
export const months_full: Arr<Ptr> = [$("January"), $("February"), $("March"), $("April"), $("May"), $("June"), $("July"), $("August"), $("September"), $("October"), $("November"), $("December"), null];
export const days_short: Arr<Ptr> = [$("Sun"), $("Mon"), $("Tue"), $("Wed"), $("Thu"), $("Fri"), $("Sat"), null];

// AD / BC
//
// There is no 0 AD.  Years go from 1 BC to 1 AD, so we make it
// positive and map year == -1 to year zero, and shift all negative
// years up one.  For interval years, we just return the year.
// AD / BC strings for seq_search.
//
// These are given in two variants, a long form with periods and a standard
// form without.
//
// The array is laid out such that matches for AD have an even index, and
// matches for BC have an odd index.  So the boolean value for BC is given by
// taking the array index of the match, modulo 2.
export const adbc_strings: Arr<Ptr> = [$("ad"), $("bc"), $("AD"), $("BC"), null];
export const adbc_strings_long: Arr<Ptr> = [$("a.d."), $("b.c."), $("A.D."), $("B.C."), null];

// AM / PM
// AM / PM strings for seq_search.
//
// These are given in two variants, a long form with periods and a standard
// form without.
//
// The array is laid out such that matches for AM have an even index, and
// matches for PM have an odd index.  So the boolean value for PM is given by
// taking the array index of the match, modulo 2.
export const ampm_strings: Arr<Ptr> = [$("am"), $("pm"), $("AM"), $("PM"), null];
export const ampm_strings_long: Arr<Ptr> = [$("a.m."), $("p.m."), $("A.M."), $("P.M."), null];

// Months in roman-numeral
// (Must be in reverse order for seq_search (in FROM_CHAR), because
// 'VIII' must have higher precedence than 'V')
export const rm_months_upper: Arr<Ptr> = [$("XII"), $("XI"), $("X"), $("IX"), $("VIII"), $("VII"), $("VI"), $("V"), $("IV"), $("III"), $("II"), $("I"), null];
export const rm_months_lower: Arr<Ptr> = [$("xii"), $("xi"), $("x"), $("ix"), $("viii"), $("vii"), $("vi"), $("v"), $("iv"), $("iii"), $("ii"), $("i"), null];

// Roman numerals
export const rm1: Arr<Ptr> = [$("I"), $("II"), $("III"), $("IV"), $("V"), $("VI"), $("VII"), $("VIII"), $("IX"), null];
export const rm10: Arr<Ptr> = [$("X"), $("XX"), $("XXX"), $("XL"), $("L"), $("LX"), $("LXX"), $("LXXX"), $("XC"), null];
export const rm100: Arr<Ptr> = [$("C"), $("CC"), $("CCC"), $("CD"), $("D"), $("DC"), $("DCC"), $("DCCC"), $("CM"), null];

// MACRO: Check if the current and next characters form a valid subtraction
// combination for roman numerals.
// MACRO: Roman numeral value, or 0 if character isn't a roman numeral.
// 'MMMDCCCLXXXVIII' (3888) is the longest valid roman numeral (15 characters).
// Ordinal postfixes
export const numTH: Arr<Ptr> = [$("ST"), $("ND"), $("RD"), $("TH"), null];
export const numth: Arr<Ptr> = [$("st"), $("nd"), $("rd"), $("th"), null];

// Flags & Options:
// Number description struct
// (count) numbers before decimal
// (count) numbers after decimal
// want locales sign
// number parameters (NUM_F_*)
// tmp value for lsign
// multiplier for 'V'
// position of first zero
// position of last zero
// needs it locale
// Flags for NUMBER version
// Tests
// Format picture cache
//
// We will cache datetime format pictures up to DCH_CACHE_SIZE bytes long;
// likewise number format pictures up to NUM_CACHE_SIZE bytes long.
//
// For simplicity, the cache entries are fixed-size, so they allow for the
// worst case of a FormatNode for each byte in the picture string.
//
// The CACHE_SIZE constants are computed to make sizeof(DCHCacheEntry) and
// sizeof(NUMCacheEntry) be powers of 2, or just less than that, so that
// we don't waste too much space by palloc'ing them individually.  Be sure
// to adjust those macros if you add fields to those structs.
//
// The max number of entries in each cache is DCH_CACHE_ENTRIES
// resp. NUM_CACHE_ENTRIES.
// global cache for date/time format pictures
export const DCHCache: Arr<DCHCacheEntry> = newArray(20, null);

export let n_DCHCache: number = 0; // current number of entries
export function set_n_DCHCache(v: number): number { return (n_DCHCache = v); }

export let DCHCounter: number = 0; // aging-event counter
export function set_DCHCounter(v: number): number { return (DCHCounter = v); }

// global cache for number format pictures
export const NUMCache: Arr<NUMCacheEntry> = newArray(20, null);

export let n_NUMCache: number = 0; // current number of entries
export function set_n_NUMCache(v: number): number { return (n_NUMCache = v); }

export let NUMCounter: number = 0; // aging-event counter
export function set_NUMCounter(v: number): number { return (NUMCounter = v); }

// For char->date/time conversion

// stored as 1-7, Sunday = 1, 0 means missing

// is it YY or YYYY ?

// 12 or 24 hour clock?

// +1, -1, or 0 if no TZH/TZM fields

// fractional precision

// was there a TZ field?

// GMT offset of fixed-offset zone abbrev

// pg_tz for dynamic abbrev

// dynamic abbrev

// do_to_timestamp's timezone info output

// was there any TZ/TZH/TZM field?

// GMT offset in seconds

// Debug

// Datetime to char conversion
//
// To support intervals as well as timestamps, we use a custom "tm" struct
// that is almost like struct pg_tm, but has a 64-bit tm_hour field.
// We omit the tm_isdst and tm_zone fields, which are not used here.

// almost the classic 'tm' struct

// fractional seconds

// timezone

// Note: this is used to copy pg_tm to fmt_tm, so not quite a bitwise copy

// Caution: this is used to zero both pg_tm and fmt_tm structs

// to_char(time) appears to to_char() as an interval, so this check
// is really for interval and time data types.

// KeyWord definitions

// Suffixes (FormatNode.suffix is an OR of these codes)

/** Suffix tests */
export function IS_SUFFIX_TH(_s: number): boolean {
  return (_s & DCH_SUFFIX_TH) !== 0;
}

export function IS_SUFFIX_th(_s: number): boolean {
  return (_s & DCH_SUFFIX_th) !== 0;
}

export function IS_SUFFIX_THth(_s: number): boolean {
  return IS_SUFFIX_TH(_s) || IS_SUFFIX_th(_s);
}

export function SUFFIX_TH_TYPE(_s: number): number {
  return (_s & DCH_SUFFIX_TH ? TH_UPPER : TH_LOWER) >>> 0;
}

/** Oracle toggles FM behavior, we don't; see docs. */
export function IS_SUFFIX_FM(_s: number): boolean {
  return (_s & DCH_SUFFIX_FM) !== 0;
}

export function IS_SUFFIX_TM(_s: number): boolean {
  return (_s & DCH_SUFFIX_TM) !== 0;
}

// Suffixes definition for DATE-TIME TO/FROM CHAR
export const DCH_suff: KeySuffix[] = structArray(KeySuffix, 8, [{ name: $("FM"), len: 2, id: DCH_SUFFIX_FM, type: SUFFTYPE_PREFIX }, { name: $("fm"), len: 2, id: DCH_SUFFIX_FM, type: SUFFTYPE_PREFIX }, { name: $("TM"), len: TM_SUFFIX_LEN, id: DCH_SUFFIX_TM, type: SUFFTYPE_PREFIX }, { name: $("tm"), len: 2, id: DCH_SUFFIX_TM, type: SUFFTYPE_PREFIX }, { name: $("TH"), len: 2, id: DCH_SUFFIX_TH, type: SUFFTYPE_POSTFIX }, { name: $("th"), len: 2, id: DCH_SUFFIX_th, type: SUFFTYPE_POSTFIX }, { name: $("SP"), len: 2, id: DCH_SUFFIX_SP, type: SUFFTYPE_POSTFIX }, { name: null, len: 0, id: 0, type: 0 }]);

// last
// Format-pictures (KeyWord).
//
// The KeyWord field; alphabetic sorted, *BUT* strings alike is sorted
//     complicated -to-> easy:
//
// (example: "DDD","DD","Day","D" )
//
// (this specific sort needs the algorithm for sequential search for strings,
// which not has exact end; -> How keyword is in "HH12blabla" ? - "HH"
// or "HH12"? You must first try "HH12", because "HH" is in string, but
// it is not good.
//
// (!)
//  - Position for the keyword is similar as position in the enum DCH/NUM_poz.
// (!)
//
// For fast search is used the 'int index[]', index is ascii table from position
// 32 (' ') to 126 (~), in this index is DCH_ / NUM_ enums for each ASCII
// position or -1 if char is not used in the KeyWord. Search example for
// string "MM":
// 1)  see in index to index['M' - 32],
// 2)  take keywords position (enum DCH_MI) from index
// 3)  run sequential search in keywords[] from this position
// FFn codes must be consecutive
// global suffix
// last
// last
// KeyWords for DATE-TIME version
export const DCH_keywords: KeyWord[] = structArray(KeyWord, 113, [{ name: $("A.D."), len: 4, id: DCH_A_D, is_digit: false, date_mode: FROM_CHAR_DATE_NONE }, { name: $("A.M."), len: 4, id: DCH_A_M, is_digit: false, date_mode: FROM_CHAR_DATE_NONE }, { name: $("AD"), len: 2, id: DCH_AD, is_digit: false, date_mode: FROM_CHAR_DATE_NONE }, { name: $("AM"), len: 2, id: DCH_AM, is_digit: false, date_mode: FROM_CHAR_DATE_NONE }, { name: $("B.C."), len: 4, id: DCH_B_C, is_digit: false, date_mode: FROM_CHAR_DATE_NONE }, { name: $("BC"), len: 2, id: DCH_BC, is_digit: false, date_mode: FROM_CHAR_DATE_NONE }, { name: $("CC"), len: 2, id: DCH_CC, is_digit: true, date_mode: FROM_CHAR_DATE_NONE }, { name: $("DAY"), len: 3, id: DCH_DAY, is_digit: false, date_mode: FROM_CHAR_DATE_NONE }, { name: $("DDD"), len: 3, id: DCH_DDD, is_digit: true, date_mode: FROM_CHAR_DATE_GREGORIAN }, { name: $("DD"), len: 2, id: DCH_DD, is_digit: true, date_mode: FROM_CHAR_DATE_GREGORIAN }, { name: $("DY"), len: 2, id: DCH_DY, is_digit: false, date_mode: FROM_CHAR_DATE_NONE }, { name: $("Day"), len: 3, id: DCH_Day, is_digit: false, date_mode: FROM_CHAR_DATE_NONE }, { name: $("Dy"), len: 2, id: DCH_Dy, is_digit: false, date_mode: FROM_CHAR_DATE_NONE }, { name: $("D"), len: 1, id: DCH_D, is_digit: true, date_mode: FROM_CHAR_DATE_GREGORIAN }, { name: $("FF1"), len: 3, id: DCH_FF1, is_digit: true, date_mode: FROM_CHAR_DATE_NONE }, { name: $("FF2"), len: 3, id: DCH_FF2, is_digit: true, date_mode: FROM_CHAR_DATE_NONE }, { name: $("FF3"), len: 3, id: DCH_FF3, is_digit: true, date_mode: FROM_CHAR_DATE_NONE }, { name: $("FF4"), len: 3, id: DCH_FF4, is_digit: true, date_mode: FROM_CHAR_DATE_NONE }, { name: $("FF5"), len: 3, id: DCH_FF5, is_digit: true, date_mode: FROM_CHAR_DATE_NONE }, { name: $("FF6"), len: 3, id: DCH_FF6, is_digit: true, date_mode: FROM_CHAR_DATE_NONE }, { name: $("FX"), len: 2, id: DCH_FX, is_digit: false, date_mode: FROM_CHAR_DATE_NONE }, { name: $("HH24"), len: 4, id: DCH_HH24, is_digit: true, date_mode: FROM_CHAR_DATE_NONE }, { name: $("HH12"), len: 4, id: DCH_HH12, is_digit: true, date_mode: FROM_CHAR_DATE_NONE }, { name: $("HH"), len: 2, id: DCH_HH, is_digit: true, date_mode: FROM_CHAR_DATE_NONE }, { name: $("IDDD"), len: 4, id: DCH_IDDD, is_digit: true, date_mode: FROM_CHAR_DATE_ISOWEEK }, { name: $("ID"), len: 2, id: DCH_ID, is_digit: true, date_mode: FROM_CHAR_DATE_ISOWEEK }, { name: $("IW"), len: 2, id: DCH_IW, is_digit: true, date_mode: FROM_CHAR_DATE_ISOWEEK }, { name: $("IYYY"), len: 4, id: DCH_IYYY, is_digit: true, date_mode: FROM_CHAR_DATE_ISOWEEK }, { name: $("IYY"), len: 3, id: DCH_IYY, is_digit: true, date_mode: FROM_CHAR_DATE_ISOWEEK }, { name: $("IY"), len: 2, id: DCH_IY, is_digit: true, date_mode: FROM_CHAR_DATE_ISOWEEK }, { name: $("I"), len: 1, id: DCH_I, is_digit: true, date_mode: FROM_CHAR_DATE_ISOWEEK }, { name: $("J"), len: 1, id: DCH_J, is_digit: true, date_mode: FROM_CHAR_DATE_NONE }, { name: $("MI"), len: 2, id: DCH_MI, is_digit: true, date_mode: FROM_CHAR_DATE_NONE }, { name: $("MM"), len: 2, id: DCH_MM, is_digit: true, date_mode: FROM_CHAR_DATE_GREGORIAN }, { name: $("MONTH"), len: 5, id: DCH_MONTH, is_digit: false, date_mode: FROM_CHAR_DATE_GREGORIAN }, { name: $("MON"), len: 3, id: DCH_MON, is_digit: false, date_mode: FROM_CHAR_DATE_GREGORIAN }, { name: $("MS"), len: 2, id: DCH_MS, is_digit: true, date_mode: FROM_CHAR_DATE_NONE }, { name: $("Month"), len: 5, id: DCH_Month, is_digit: false, date_mode: FROM_CHAR_DATE_GREGORIAN }, { name: $("Mon"), len: 3, id: DCH_Mon, is_digit: false, date_mode: FROM_CHAR_DATE_GREGORIAN }, { name: $("OF"), len: 2, id: DCH_OF, is_digit: false, date_mode: FROM_CHAR_DATE_NONE }, { name: $("P.M."), len: 4, id: DCH_P_M, is_digit: false, date_mode: FROM_CHAR_DATE_NONE }, { name: $("PM"), len: 2, id: DCH_PM, is_digit: false, date_mode: FROM_CHAR_DATE_NONE }, { name: $("Q"), len: 1, id: DCH_Q, is_digit: true, date_mode: FROM_CHAR_DATE_NONE }, { name: $("RM"), len: 2, id: DCH_RM, is_digit: false, date_mode: FROM_CHAR_DATE_GREGORIAN }, { name: $("SSSSS"), len: 5, id: DCH_SSSS, is_digit: true, date_mode: FROM_CHAR_DATE_NONE }, { name: $("SSSS"), len: 4, id: DCH_SSSS, is_digit: true, date_mode: FROM_CHAR_DATE_NONE }, { name: $("SS"), len: 2, id: DCH_SS, is_digit: true, date_mode: FROM_CHAR_DATE_NONE }, { name: $("TZH"), len: 3, id: DCH_TZH, is_digit: false, date_mode: FROM_CHAR_DATE_NONE }, { name: $("TZM"), len: 3, id: DCH_TZM, is_digit: true, date_mode: FROM_CHAR_DATE_NONE }, { name: $("TZ"), len: 2, id: DCH_TZ, is_digit: false, date_mode: FROM_CHAR_DATE_NONE }, { name: $("US"), len: 2, id: DCH_US, is_digit: true, date_mode: FROM_CHAR_DATE_NONE }, { name: $("WW"), len: 2, id: DCH_WW, is_digit: true, date_mode: FROM_CHAR_DATE_GREGORIAN }, { name: $("W"), len: 1, id: DCH_W, is_digit: true, date_mode: FROM_CHAR_DATE_GREGORIAN }, { name: $("Y,YYY"), len: 5, id: DCH_Y_YYY, is_digit: true, date_mode: FROM_CHAR_DATE_GREGORIAN }, { name: $("YYYY"), len: 4, id: DCH_YYYY, is_digit: true, date_mode: FROM_CHAR_DATE_GREGORIAN }, { name: $("YYY"), len: 3, id: DCH_YYY, is_digit: true, date_mode: FROM_CHAR_DATE_GREGORIAN }, { name: $("YY"), len: 2, id: DCH_YY, is_digit: true, date_mode: FROM_CHAR_DATE_GREGORIAN }, { name: $("Y"), len: 1, id: DCH_Y, is_digit: true, date_mode: FROM_CHAR_DATE_GREGORIAN }, { name: $("a.d."), len: 4, id: DCH_a_d, is_digit: false, date_mode: FROM_CHAR_DATE_NONE }, { name: $("a.m."), len: 4, id: DCH_a_m, is_digit: false, date_mode: FROM_CHAR_DATE_NONE }, { name: $("ad"), len: 2, id: DCH_ad, is_digit: false, date_mode: FROM_CHAR_DATE_NONE }, { name: $("am"), len: 2, id: DCH_am, is_digit: false, date_mode: FROM_CHAR_DATE_NONE }, { name: $("b.c."), len: 4, id: DCH_b_c, is_digit: false, date_mode: FROM_CHAR_DATE_NONE }, { name: $("bc"), len: 2, id: DCH_bc, is_digit: false, date_mode: FROM_CHAR_DATE_NONE }, { name: $("cc"), len: 2, id: DCH_CC, is_digit: true, date_mode: FROM_CHAR_DATE_NONE }, { name: $("day"), len: 3, id: DCH_day, is_digit: false, date_mode: FROM_CHAR_DATE_NONE }, { name: $("ddd"), len: 3, id: DCH_DDD, is_digit: true, date_mode: FROM_CHAR_DATE_GREGORIAN }, { name: $("dd"), len: 2, id: DCH_DD, is_digit: true, date_mode: FROM_CHAR_DATE_GREGORIAN }, { name: $("dy"), len: 2, id: DCH_dy, is_digit: false, date_mode: FROM_CHAR_DATE_NONE }, { name: $("d"), len: 1, id: DCH_D, is_digit: true, date_mode: FROM_CHAR_DATE_GREGORIAN }, { name: $("ff1"), len: 3, id: DCH_FF1, is_digit: true, date_mode: FROM_CHAR_DATE_NONE }, { name: $("ff2"), len: 3, id: DCH_FF2, is_digit: true, date_mode: FROM_CHAR_DATE_NONE }, { name: $("ff3"), len: 3, id: DCH_FF3, is_digit: true, date_mode: FROM_CHAR_DATE_NONE }, { name: $("ff4"), len: 3, id: DCH_FF4, is_digit: true, date_mode: FROM_CHAR_DATE_NONE }, { name: $("ff5"), len: 3, id: DCH_FF5, is_digit: true, date_mode: FROM_CHAR_DATE_NONE }, { name: $("ff6"), len: 3, id: DCH_FF6, is_digit: true, date_mode: FROM_CHAR_DATE_NONE }, { name: $("fx"), len: 2, id: DCH_FX, is_digit: false, date_mode: FROM_CHAR_DATE_NONE }, { name: $("hh24"), len: 4, id: DCH_HH24, is_digit: true, date_mode: FROM_CHAR_DATE_NONE }, { name: $("hh12"), len: 4, id: DCH_HH12, is_digit: true, date_mode: FROM_CHAR_DATE_NONE }, { name: $("hh"), len: 2, id: DCH_HH, is_digit: true, date_mode: FROM_CHAR_DATE_NONE }, { name: $("iddd"), len: 4, id: DCH_IDDD, is_digit: true, date_mode: FROM_CHAR_DATE_ISOWEEK }, { name: $("id"), len: 2, id: DCH_ID, is_digit: true, date_mode: FROM_CHAR_DATE_ISOWEEK }, { name: $("iw"), len: 2, id: DCH_IW, is_digit: true, date_mode: FROM_CHAR_DATE_ISOWEEK }, { name: $("iyyy"), len: 4, id: DCH_IYYY, is_digit: true, date_mode: FROM_CHAR_DATE_ISOWEEK }, { name: $("iyy"), len: 3, id: DCH_IYY, is_digit: true, date_mode: FROM_CHAR_DATE_ISOWEEK }, { name: $("iy"), len: 2, id: DCH_IY, is_digit: true, date_mode: FROM_CHAR_DATE_ISOWEEK }, { name: $("i"), len: 1, id: DCH_I, is_digit: true, date_mode: FROM_CHAR_DATE_ISOWEEK }, { name: $("j"), len: 1, id: DCH_J, is_digit: true, date_mode: FROM_CHAR_DATE_NONE }, { name: $("mi"), len: 2, id: DCH_MI, is_digit: true, date_mode: FROM_CHAR_DATE_NONE }, { name: $("mm"), len: 2, id: DCH_MM, is_digit: true, date_mode: FROM_CHAR_DATE_GREGORIAN }, { name: $("month"), len: 5, id: DCH_month, is_digit: false, date_mode: FROM_CHAR_DATE_GREGORIAN }, { name: $("mon"), len: 3, id: DCH_mon, is_digit: false, date_mode: FROM_CHAR_DATE_GREGORIAN }, { name: $("ms"), len: 2, id: DCH_MS, is_digit: true, date_mode: FROM_CHAR_DATE_NONE }, { name: $("of"), len: 2, id: DCH_OF, is_digit: false, date_mode: FROM_CHAR_DATE_NONE }, { name: $("p.m."), len: 4, id: DCH_p_m, is_digit: false, date_mode: FROM_CHAR_DATE_NONE }, { name: $("pm"), len: 2, id: DCH_pm, is_digit: false, date_mode: FROM_CHAR_DATE_NONE }, { name: $("q"), len: 1, id: DCH_Q, is_digit: true, date_mode: FROM_CHAR_DATE_NONE }, { name: $("rm"), len: 2, id: DCH_rm, is_digit: false, date_mode: FROM_CHAR_DATE_GREGORIAN }, { name: $("sssss"), len: 5, id: DCH_SSSS, is_digit: true, date_mode: FROM_CHAR_DATE_NONE }, { name: $("ssss"), len: 4, id: DCH_SSSS, is_digit: true, date_mode: FROM_CHAR_DATE_NONE }, { name: $("ss"), len: 2, id: DCH_SS, is_digit: true, date_mode: FROM_CHAR_DATE_NONE }, { name: $("tzh"), len: 3, id: DCH_TZH, is_digit: false, date_mode: FROM_CHAR_DATE_NONE }, { name: $("tzm"), len: 3, id: DCH_TZM, is_digit: true, date_mode: FROM_CHAR_DATE_NONE }, { name: $("tz"), len: 2, id: DCH_tz, is_digit: false, date_mode: FROM_CHAR_DATE_NONE }, { name: $("us"), len: 2, id: DCH_US, is_digit: true, date_mode: FROM_CHAR_DATE_NONE }, { name: $("ww"), len: 2, id: DCH_WW, is_digit: true, date_mode: FROM_CHAR_DATE_GREGORIAN }, { name: $("w"), len: 1, id: DCH_W, is_digit: true, date_mode: FROM_CHAR_DATE_GREGORIAN }, { name: $("y,yyy"), len: 5, id: DCH_Y_YYY, is_digit: true, date_mode: FROM_CHAR_DATE_GREGORIAN }, { name: $("yyyy"), len: 4, id: DCH_YYYY, is_digit: true, date_mode: FROM_CHAR_DATE_GREGORIAN }, { name: $("yyy"), len: 3, id: DCH_YYY, is_digit: true, date_mode: FROM_CHAR_DATE_GREGORIAN }, { name: $("yy"), len: 2, id: DCH_YY, is_digit: true, date_mode: FROM_CHAR_DATE_GREGORIAN }, { name: $("y"), len: 1, id: DCH_Y, is_digit: true, date_mode: FROM_CHAR_DATE_GREGORIAN }, { name: null, len: 0, id: 0, is_digit: false, date_mode: 0 }]);

// name, len, id, is_digit, date_mode
// A
// B
// C
// D
// F
// H
// I
// J
// M
// O
// P
// Q
// R
// S
// T
// U
// W
// Y
// a
// b
// c
// d
// f
// h
// i
// j
// m
// o
// p
// q
// r
// s
// t
// u
// w
// y
// last
// KeyWords for NUMBER version
//
// The is_digit and date_mode fields are not relevant here.
export const NUM_keywords: KeyWord[] = structArray(KeyWord, 37, [{ name: $(","), len: 1, id: NUM_COMMA }, { name: $("."), len: 1, id: NUM_DEC }, { name: $("0"), len: 1, id: NUM_0 }, { name: $("9"), len: 1, id: NUM_9 }, { name: $("B"), len: 1, id: NUM_B }, { name: $("C"), len: 1, id: NUM_C }, { name: $("D"), len: 1, id: NUM_D }, { name: $("EEEE"), len: 4, id: NUM_E }, { name: $("FM"), len: 2, id: NUM_FM }, { name: $("G"), len: 1, id: NUM_G }, { name: $("L"), len: 1, id: NUM_L }, { name: $("MI"), len: 2, id: NUM_MI }, { name: $("PL"), len: 2, id: NUM_PL }, { name: $("PR"), len: 2, id: NUM_PR }, { name: $("RN"), len: 2, id: NUM_RN }, { name: $("SG"), len: 2, id: NUM_SG }, { name: $("SP"), len: 2, id: NUM_SP }, { name: $("S"), len: 1, id: NUM_S }, { name: $("TH"), len: 2, id: NUM_TH }, { name: $("V"), len: 1, id: NUM_V }, { name: $("b"), len: 1, id: NUM_B }, { name: $("c"), len: 1, id: NUM_C }, { name: $("d"), len: 1, id: NUM_D }, { name: $("eeee"), len: 4, id: NUM_E }, { name: $("fm"), len: 2, id: NUM_FM }, { name: $("g"), len: 1, id: NUM_G }, { name: $("l"), len: 1, id: NUM_L }, { name: $("mi"), len: 2, id: NUM_MI }, { name: $("pl"), len: 2, id: NUM_PL }, { name: $("pr"), len: 2, id: NUM_PR }, { name: $("rn"), len: 2, id: NUM_rn }, { name: $("sg"), len: 2, id: NUM_SG }, { name: $("sp"), len: 2, id: NUM_SP }, { name: $("s"), len: 1, id: NUM_S }, { name: $("th"), len: 2, id: NUM_th }, { name: $("v"), len: 1, id: NUM_V }, { name: null, len: 0, id: 0 }]);

// name, len, id      is in Index
// ,
// .
// 0
// 9
// B
// C
// D
// E
// F
// G
// L
// M
// P
// R
// S
// T
// V
// b
// c
// d
// e
// f
// g
// l
// m
// p
// r
// s
// t
// v
// last
// KeyWords index for DATE-TIME version
export const DCH_index: Arr<number> = new Int32Array([-1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, DCH_A_D, DCH_B_C, DCH_CC, DCH_DAY, -1, DCH_FF1, -1, DCH_HH24, DCH_IDDD, DCH_J, -1, -1, DCH_MI, -1, DCH_OF, DCH_P_M, DCH_Q, DCH_RM, DCH_SSSSS, DCH_TZH, DCH_US, -1, DCH_WW, -1, DCH_Y_YYY, -1, -1, -1, -1, -1, -1, -1, DCH_a_d, DCH_b_c, DCH_cc, DCH_day, -1, DCH_ff1, -1, DCH_hh24, DCH_iddd, DCH_j, -1, -1, DCH_mi, -1, DCH_of, DCH_p_m, DCH_q, DCH_rm, DCH_sssss, DCH_tzh, DCH_us, -1, DCH_ww, -1, DCH_y_yyy, -1, -1, -1, -1]);

// 0  1  2  3  4  5  6  7  8  9
// ---- first 0..31 chars are skipped ----
// ---- chars over 126 are skipped ----
// KeyWords index for NUMBER version
export const NUM_index: Arr<number> = new Int32Array([-1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, NUM_COMMA, -1, NUM_DEC, -1, NUM_0, -1, -1, -1, -1, -1, -1, -1, -1, NUM_9, -1, -1, -1, -1, -1, -1, -1, -1, NUM_B, NUM_C, NUM_D, NUM_E, NUM_FM, NUM_G, -1, -1, -1, -1, NUM_L, NUM_MI, -1, -1, NUM_PL, -1, NUM_RN, NUM_SG, NUM_TH, -1, NUM_V, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, NUM_b, NUM_c, NUM_d, NUM_e, NUM_fm, NUM_g, -1, -1, -1, -1, NUM_l, NUM_mi, -1, -1, NUM_pl, -1, NUM_rn, NUM_sg, NUM_th, -1, NUM_v, -1, -1, -1, -1, -1, -1, -1]);

// 0  1  2  3  4  5  6  7  8  9

// ---- first 0..31 chars are skipped ----

// ---- chars over 126 are skipped ----

// Number processor struct

// number description

// '-' or '+'

// was sign write

// number of write digits

// is inside number

// current position in number

// spaces before first digit

// to_number - was read dec. point

// to_number - number of dec. digit

// to_number - number non-dec. digit

// string with number

// pointer to current number position

// in / out buffer

// pointer to current inout position

// last relevant number after decimal point

// Locale

// Return flags for DCH_from_char()

// These macros are used in NUM_processor() and its subsidiary routines.
// OVERLOAD_TEST: true if we've reached end of input string
// AMOUNT_TEST(s): true if at least s bytes remain in string

// Functions

/**
 * Fast sequential search, use index for data selection which
 * go to seq. cycle (it is very fast for unwanted strings)
 * (can't be used binary search in format parsing)
 */
export function index_seq_search(str: Ptr, kw: KeyWord, index: Arr<number>): KeyWord {
  let poz: number = 0;
  if ((str.$m.i8[str.$o] <= 32 /* ' ' */ || str.$m.i8[str.$o] >= 126 /* '~' */ ? 0 : 1) === 0) {
    return null;
  }
  if ((poz = index[str.$m.i8[str.$o] - 32 /* ' ' */]) > -1) {
    let k: KeyWord = KeyWord.at(kw, poz);
    do {
      if (strncmp(str, k.name, k.len) === 0) {
        return k;
      }
      k = KeyWord.at(k, 1);
      if (k.name === null) {
        return null;
      }
    } while (str.$m.i8[str.$o] === k.name.$i8(0));
  }
  return null;
}

export function suff_search(str: Ptr, suf: KeySuffix, type: number): KeySuffix {
  for (let s: KeySuffix = suf; s.name !== null; s = KeySuffix.at(s, 1)) {
    if (s.type !== type) {
      continue;
    }
    if (strncmp(str, s.name, s.len) === 0) {
      return s;
    }
  }
  return null;
}

export function is_separator_char(str: Ptr): boolean {
  // ASCII printable character, but not letter or digit
  return str.$m.i8[str.$o] > 0x20 && str.$m.i8[str.$o] < 0x7f && !(str.$m.i8[str.$o] >= 65 /* 'A' */ && str.$m.i8[str.$o] <= 90 /* 'Z' */) && !(str.$m.i8[str.$o] >= 97 /* 'a' */ && str.$m.i8[str.$o] <= 122 /* 'z' */) && !(str.$m.i8[str.$o] >= 48 /* '0' */ && str.$m.i8[str.$o] <= 57 /* '9' */);
}

/** Prepare NUMDesc (number description struct) via FormatNode struct */
export function NUMDesc_prepare(num: NUMDesc, n: FormatNode): void {
  if (n.type !== NODE_TYPE_ACTION) {
    return;
  }
  if ((num.flag & 16384) !== 0 && n.key.id !== NUM_E) {
    throw ereport(21, $c, 1193, 'NUMDesc_prepare')(errcode(16801924), errmsg("\"EEEE\" must be the last pattern used"));
  }
  switch (n.key.id) {
    case NUM_9:
      if (num.flag & 128) {
        throw ereport(21, $c, 1201, 'NUMDesc_prepare')(errcode(16801924), errmsg("\"9\" must be ahead of \"PR\""));
      }
      if (num.flag & 2048) {
        ++num.multi;
        break;
      }
      if (num.flag & 2) {
        ++num.post;
      } else {
        ++num.pre;
      }
      break;
    case NUM_0:
      if (num.flag & 128) {
        throw ereport(21, $c, 1217, 'NUMDesc_prepare')(errcode(16801924), errmsg("\"0\" must be ahead of \"PR\""));
      }
      if ((num.flag & 8) === 0 && (num.flag & 2) === 0) {
        num.flag |= NUM_F_ZERO;
        num.zero_start = num.pre + 1;
      }
      if ((num.flag & 2) === 0) {
        ++num.pre;
      } else {
        ++num.post;
      }
      num.zero_end = num.pre + num.post;
      break;
    case NUM_B:
      if (num.pre === 0 && num.post === 0 && (num.flag & 8) === 0) {
        num.flag |= NUM_F_BLANK;
      }
      break;
    case NUM_D:
      num.flag |= NUM_F_LDECIMAL;
      num.need_locale = true;
    case NUM_DEC:
      if (num.flag & 2) {
        throw ereport(21, $c, 1244, 'NUMDesc_prepare')(errcode(16801924), errmsg("multiple decimal points"));
      }
      if (num.flag & 2048) {
        throw ereport(21, $c, 1248, 'NUMDesc_prepare')(errcode(16801924), errmsg("cannot use \"V\" and decimal point together"));
      }
      num.flag |= NUM_F_DECIMAL;
      break;
    case NUM_FM:
      num.flag |= NUM_F_FILLMODE;
      break;
    case NUM_S:
      if (num.flag & 64) {
        throw ereport(21, $c, 1260, 'NUMDesc_prepare')(errcode(16801924), errmsg("cannot use \"S\" twice"));
      }
      if ((num.flag & 512) !== 0 || (num.flag & 256) !== 0 || (num.flag & 128) !== 0) {
        throw ereport(21, $c, 1264, 'NUMDesc_prepare')(errcode(16801924), errmsg("cannot use \"S\" and \"PL\"/\"MI\"/\"SG\"/\"PR\" together"));
      }
      if ((num.flag & 2) === 0) {
        num.lsign = 4294967295;
        num.pre_lsign_num = num.pre;
        num.need_locale = true;
        num.flag |= NUM_F_LSIGN;
      } else if ((num.lsign | 0) === NUM_LSIGN_NONE) {
        num.lsign = NUM_LSIGN_POST;
        num.need_locale = true;
        num.flag |= NUM_F_LSIGN;
      }
      break;
    case NUM_MI:
      if (num.flag & 64) {
        throw ereport(21, $c, 1284, 'NUMDesc_prepare')(errcode(16801924), errmsg("cannot use \"S\" and \"MI\" together"));
      }
      num.flag |= NUM_F_MINUS;
      if (num.flag & 2) {
        num.flag |= NUM_F_MINUS_POST;
      }
      break;
    case NUM_PL:
      if (num.flag & 64) {
        throw ereport(21, $c, 1294, 'NUMDesc_prepare')(errcode(16801924), errmsg("cannot use \"S\" and \"PL\" together"));
      }
      num.flag |= NUM_F_PLUS;
      if (num.flag & 2) {
        num.flag |= NUM_F_PLUS_POST;
      }
      break;
    case NUM_SG:
      if (num.flag & 64) {
        throw ereport(21, $c, 1304, 'NUMDesc_prepare')(errcode(16801924), errmsg("cannot use \"S\" and \"SG\" together"));
      }
      num.flag |= NUM_F_MINUS;
      num.flag |= NUM_F_PLUS;
      break;
    case NUM_PR:
      if ((num.flag & 64) !== 0 || (num.flag & 512) !== 0 || (num.flag & 256) !== 0) {
        throw ereport(21, $c, 1313, 'NUMDesc_prepare')(errcode(16801924), errmsg("cannot use \"PR\" and \"S\"/\"PL\"/\"MI\"/\"SG\" together"));
      }
      num.flag |= NUM_F_BRACKET;
      break;
    case NUM_rn:
    case NUM_RN:
      if (num.flag & 1024) {
        throw ereport(21, $c, 1322, 'NUMDesc_prepare')(errcode(16801924), errmsg("cannot use \"RN\" twice"));
      }
      num.flag |= NUM_F_ROMAN;
      break;
    case NUM_L:
    case NUM_G:
      num.need_locale = true;
      break;
    case NUM_V:
      if (num.flag & 2) {
        throw ereport(21, $c, 1335, 'NUMDesc_prepare')(errcode(16801924), errmsg("cannot use \"V\" and decimal point together"));
      }
      num.flag |= NUM_F_MULTI;
      break;
    case NUM_E:
      if (num.flag & 16384) {
        throw ereport(21, $c, 1343, 'NUMDesc_prepare')(errcode(16801924), errmsg("cannot use \"EEEE\" twice"));
      }
      if ((num.flag & 16) !== 0 || (num.flag & 32) !== 0 || (num.flag & 64) !== 0 || (num.flag & 128) !== 0 || (num.flag & 256) !== 0 || (num.flag & 512) !== 0 || (num.flag & 1024) !== 0 || (num.flag & 2048) !== 0) {
        throw ereport(21, $c, 1349, 'NUMDesc_prepare')(errcode(16801924), errmsg("\"EEEE\" is incompatible with other formats"), errdetail("\"EEEE\" may only be used together with digit and decimal point patterns."));
      }
      num.flag |= NUM_F_EEEE;
      break;
  }
  if ((num.flag & 1024) !== 0 && (num.flag & -1057) !== 0) {
    throw ereport(21, $c, 1359, 'NUMDesc_prepare')(errcode(16801924), errmsg("\"RN\" is incompatible with other formats"), errdetail("\"RN\" may only be used together with \"FM\"."));
  }
}

/**
 * Format parser, search small keywords and keyword's suffixes, and make
 * format-node tree.
 *
 * for DATE-TIME & NUMBER version
 */
export function parse_format(node: FormatNode, str_in: Ptr, kw: KeyWord, suf: KeySuffix, index: Arr<number>, flags: number, Num: NUMDesc): void {
  let str$ = memOf(str_in), str = offOf(str_in);
  let n: FormatNode = null;
  n = node;
  while (str$.i8[str]) {
    let suffix: number = 0;
    let s: KeySuffix = null;
    // Prefix
    if ((flags & DCH_FLAG) !== 0 && (s = suff_search(ptrTo(str$, str), suf, SUFFTYPE_PREFIX)) !== null) {
      suffix |= s.id;
      if (s.len) {
        str += s.len;
      }
    }
    // Keyword
    if (str$.i8[str] !== 0 && (n.key = index_seq_search(ptrTo(str$, str), kw, index)) !== null) {
      n.type = NODE_TYPE_ACTION;
      n.suffix = suffix & 0xff;
      if (n.key.len) {
        str += n.key.len;
      }
      // NUM version: Prepare global NUMDesc struct
      if (flags & NUM_FLAG) {
        NUMDesc_prepare(Num, n);
      }
      // Postfix
      if ((flags & DCH_FLAG) !== 0 && str$.i8[str] !== 0 && (s = suff_search(ptrTo(str$, str), suf, SUFFTYPE_POSTFIX)) !== null) {
        n.suffix |= s.id;
        if (s.len) {
          str += s.len;
        }
      }
      n = FormatNode.at(n, 1);
    } else if (str$.i8[str]) {
      let chlen: number = 0;
      if ((flags & STD_FLAG) !== 0 && str$.i8[str] !== 34 /* '"' */) {
        // Standard mode, allow only following separators: "-./,':; ".
        // However, we support double quotes even in standard mode
        // (see below).  This is our extension of standard mode.
        if (strchr($("-./,':; "), str$.i8[str]) === null) {
          throw ereport(21, $c, 1440, 'parse_format')(errcode(117440642), errmsg("invalid datetime format separator: \"%s\"", pnstrdup(ptrTo(str$, str), pg_mblen_cstr(ptrTo(str$, str)))));
        }
        if (str$.i8[str] === 32 /* ' ' */) {
          n.type = NODE_TYPE_SPACE;
        } else {
          n.type = NODE_TYPE_SEPARATOR;
        }
        n.character.$put(0, str$.i8[str]);
        n.character.$put(1, 0 /* \x0 */);
        n.key = null;
        n.suffix = 0;
        n = FormatNode.at(n, 1);
        str++;
      } else if (str$.i8[str] === 34 /* '"' */) {
        // Process double-quoted literal string, if any
        str++;
        while (str$.i8[str]) {
          if (str$.i8[str] === 34 /* '"' */) {
            str++;
            break;
          }
          // backslash quotes the next character, if any
          if (str$.i8[str] === 92 /* '\' */ && str$.i8[str + 1] !== 0) {
            str++;
          }
          chlen = pg_mblen_cstr(ptrTo(str$, str));
          n.type = NODE_TYPE_CHAR;
          memcpy(n.character, ptrTo(str$, str), chlen);
          n.character.$put(chlen, 0 /* \x0 */);
          n.key = null;
          n.suffix = 0;
          n = FormatNode.at(n, 1);
          str += chlen;
        }
      } else {
        // Outside double-quoted strings, backslash is only special if
        // it immediately precedes a double quote.
        if (str$.i8[str] === 92 /* '\' */ && str$.i8[str + 1] === 34 /* '"' */) {
          str++;
        }
        chlen = pg_mblen_cstr(ptrTo(str$, str));
        if ((flags & DCH_FLAG) !== 0 && is_separator_char(ptrTo(str$, str))) {
          n.type = NODE_TYPE_SEPARATOR;
        } else if (__ctype_b_loc()[0][str$.i8[str] & 0xff] & _ISspace) {
          n.type = NODE_TYPE_SPACE;
        } else {
          n.type = NODE_TYPE_CHAR;
        }
        memcpy(n.character, ptrTo(str$, str), chlen);
        n.character.$put(chlen, 0 /* \x0 */);
        n.key = null;
        n.suffix = 0;
        n = FormatNode.at(n, 1);
        str += chlen;
      }
    }
  }
  n.type = NODE_TYPE_END;
  n.suffix = 0;
}

// DEBUG: Dump the FormatNode Tree (debug)

// DEBUG

// Private utils

/** Return ST/ND/RD/TH for simple (1..9) numbers */
export function get_th(num: Ptr, type: number): Ptr {
  const len: number = strlen(num);
  let last: number = 0;
  last = num.$m.i8[num.$o + (len - 1)];
  if ((__ctype_b_loc()[0][last & 0xff] & _ISdigit) === 0) {
    throw ereport(21, $c, 1566, 'get_th')(errcode(33685634), errmsg("\"%s\" is not a number", num));
  }
  // All "teens" (<x>1[0-9]) get 'TH/th', while <x>[02-9][123] still get
  // 'ST/st', 'ND/nd', 'RD/rd', respectively
  if (len > 1 && num.$m.i8[num.$o + (len - 2)] === 49 /* '1' */) {
    last = 0;
  }
  switch (last) {
    case 49 /* '1' */:
      if (type === TH_UPPER) {
        return numTH[0];
      }
      return numth[0];
    case 50 /* '2' */:
      if (type === TH_UPPER) {
        return numTH[1];
      }
      return numth[1];
    case 51 /* '3' */:
      if (type === TH_UPPER) {
        return numTH[2];
      }
      return numth[2];
    default:
      if (type === TH_UPPER) {
        return numTH[3];
      }
      return numth[3];
  }
}

/** Convert string-number to ordinal string-number */
export function str_numth(dest: Ptr, num: Ptr, type: number): Ptr {
  if (!samePtr(dest, num)) {
    strcpy(dest, num);
  }
  strcat(dest, get_th(num, type));
  return dest;
}

// upper/lower/initcap functions

/**
 * collation-aware, wide-character-aware lower function
 *
 * We pass the number of bytes so we can pass varlena and char*
 * to this function.  The result is a palloc'd, null-terminated string.
 */
export function str_tolower(buff: Ptr, nbytes: number, collid: Oid): Ptr {
  let result: Ptr = null;
  let mylocale: pg_locale_struct = null;
  if (buff === null) {
    return null;
  }
  if (collid === 0) {
    // This typically means that the parser could not resolve a conflict
    // of implicit collations, so report it that way.
    throw ereport(21, $c, 1635, 'str_tolower')(errcode(34209924), errmsg("could not determine which collation to use for %s function", "lower()"), errhint("Use the COLLATE clause to set the collation explicitly."));
  }
  mylocale = pg_newlocale_from_collation(collid);
  // C/POSIX collations use this path regardless of database encoding
  if (mylocale.ctype_is_c) {
    result = asc_tolower(buff, nbytes);
  } else {
    const src: Ptr = buff;
    const srclen: number = nbytes;
    let dstsize: number = 0;
    let dst: Ptr = null;
    let needed: number = 0;
    // first try buffer of equal size plus terminating NUL
    dstsize = srclen + 1;
    dst = palloc(dstsize);
    needed = pg_strlower(dst, dstsize, src, srclen, mylocale);
    if (needed + 1 > dstsize) {
      // grow buffer if needed and retry
      dstsize = needed + 1;
      dst = repalloc(dst, dstsize);
      needed = pg_strlower(dst, dstsize, src, srclen, mylocale);
    }
    result = dst;
  }
  return result;
}

/**
 * collation-aware, wide-character-aware upper function
 *
 * We pass the number of bytes so we can pass varlena and char*
 * to this function.  The result is a palloc'd, null-terminated string.
 */
export function str_toupper(buff: Ptr, nbytes: number, collid: Oid): Ptr {
  let result: Ptr = null;
  let mylocale: pg_locale_struct = null;
  if (buff === null) {
    return null;
  }
  if (collid === 0) {
    // This typically means that the parser could not resolve a conflict
    // of implicit collations, so report it that way.
    throw ereport(21, $c, 1699, 'str_toupper')(errcode(34209924), errmsg("could not determine which collation to use for %s function", "upper()"), errhint("Use the COLLATE clause to set the collation explicitly."));
  }
  mylocale = pg_newlocale_from_collation(collid);
  // C/POSIX collations use this path regardless of database encoding
  if (mylocale.ctype_is_c) {
    result = asc_toupper(buff, nbytes);
  } else {
    const src: Ptr = buff;
    const srclen: number = nbytes;
    let dstsize: number = 0;
    let dst: Ptr = null;
    let needed: number = 0;
    // first try buffer of equal size plus terminating NUL
    dstsize = srclen + 1;
    dst = palloc(dstsize);
    needed = pg_strupper(dst, dstsize, src, srclen, mylocale);
    if (needed + 1 > dstsize) {
      // grow buffer if needed and retry
      dstsize = needed + 1;
      dst = repalloc(dst, dstsize);
      needed = pg_strupper(dst, dstsize, src, srclen, mylocale);
    }
    result = dst;
  }
  return result;
}

/**
 * collation-aware, wide-character-aware initcap function
 *
 * We pass the number of bytes so we can pass varlena and char*
 * to this function.  The result is a palloc'd, null-terminated string.
 */
export function str_initcap(buff: Ptr, nbytes: number, collid: Oid): Ptr {
  let result: Ptr = null;
  let mylocale: pg_locale_struct = null;
  if (buff === null) {
    return null;
  }
  if (collid === 0) {
    // This typically means that the parser could not resolve a conflict
    // of implicit collations, so report it that way.
    throw ereport(21, $c, 1763, 'str_initcap')(errcode(34209924), errmsg("could not determine which collation to use for %s function", "initcap()"), errhint("Use the COLLATE clause to set the collation explicitly."));
  }
  mylocale = pg_newlocale_from_collation(collid);
  // C/POSIX collations use this path regardless of database encoding
  if (mylocale.ctype_is_c) {
    result = asc_initcap(buff, nbytes);
  } else {
    const src: Ptr = buff;
    const srclen: number = nbytes;
    let dstsize: number = 0;
    let dst: Ptr = null;
    let needed: number = 0;
    // first try buffer of equal size plus terminating NUL
    dstsize = srclen + 1;
    dst = palloc(dstsize);
    needed = pg_strtitle(dst, dstsize, src, srclen, mylocale);
    if (needed + 1 > dstsize) {
      // grow buffer if needed and retry
      dstsize = needed + 1;
      dst = repalloc(dst, dstsize);
      needed = pg_strtitle(dst, dstsize, src, srclen, mylocale);
    }
    result = dst;
  }
  return result;
}

/**
 * collation-aware, wide-character-aware case folding
 *
 * We pass the number of bytes so we can pass varlena and char*
 * to this function.  The result is a palloc'd, null-terminated string.
 */
export function str_casefold(buff: Ptr, nbytes: number, collid: Oid): Ptr {
  let result: Ptr = null;
  let mylocale: pg_locale_struct = null;
  if (buff === null) {
    return null;
  }
  if (collid === 0) {
    // This typically means that the parser could not resolve a conflict
    // of implicit collations, so report it that way.
    throw ereport(21, $c, 1827, 'str_casefold')(errcode(34209924), errmsg("could not determine which collation to use for %s function", "casefold()"), errhint("Use the COLLATE clause to set the collation explicitly."));
  }
  if (GetDatabaseEncoding() !== PG_UTF8) {
    throw ereport(21, $c, 1835, 'str_casefold')(errcode(16801924), errmsg("Unicode case folding can only be performed if server encoding is UTF8"));
  }
  mylocale = pg_newlocale_from_collation(collid);
  // C/POSIX collations use this path regardless of database encoding
  if (mylocale.ctype_is_c) {
    result = asc_tolower(buff, nbytes);
  } else {
    const src: Ptr = buff;
    const srclen: number = nbytes;
    let dstsize: number = 0;
    let dst: Ptr = null;
    let needed: number = 0;
    // first try buffer of equal size plus terminating NUL
    dstsize = srclen + 1;
    dst = palloc(dstsize);
    needed = pg_strfold(dst, dstsize, src, srclen, mylocale);
    if (needed + 1 > dstsize) {
      // grow buffer if needed and retry
      dstsize = needed + 1;
      dst = repalloc(dst, dstsize);
      needed = pg_strfold(dst, dstsize, src, srclen, mylocale);
    }
    result = dst;
  }
  return result;
}

/**
 * ASCII-only lower function
 *
 * We pass the number of bytes so we can pass varlena and char*
 * to this function.  The result is a palloc'd, null-terminated string.
 */
export function asc_tolower(buff: Ptr, nbytes: number): Ptr {
  let result: Ptr = null;
  if (buff === null) {
    return null;
  }
  result = pnstrdup(buff, nbytes);
  for (let p$: Mem = memOf(result), p = offOf(result); p$.i8[p]; ptrTo(p$, p++)) {
    p$.i8[p] = toInt8(pg_ascii_tolower(p$.i8[p] & 0xff));
  }
  return result;
}

/**
 * ASCII-only upper function
 *
 * We pass the number of bytes so we can pass varlena and char*
 * to this function.  The result is a palloc'd, null-terminated string.
 */
export function asc_toupper(buff: Ptr, nbytes: number): Ptr {
  let result: Ptr = null;
  if (buff === null) {
    return null;
  }
  result = pnstrdup(buff, nbytes);
  for (let p$: Mem = memOf(result), p = offOf(result); p$.i8[p]; ptrTo(p$, p++)) {
    p$.i8[p] = toInt8(pg_ascii_toupper(p$.i8[p] & 0xff));
  }
  return result;
}

/**
 * ASCII-only initcap function
 *
 * We pass the number of bytes so we can pass varlena and char*
 * to this function.  The result is a palloc'd, null-terminated string.
 */
export function asc_initcap(buff: Ptr, nbytes: number): Ptr {
  let result: Ptr = null;
  let wasalnum: number = 0;
  if (buff === null) {
    return null;
  }
  result = pnstrdup(buff, nbytes);
  for (let p$: Mem = memOf(result), p = offOf(result); p$.i8[p]; ptrTo(p$, p++)) {
    let c: number = 0;
    if (wasalnum) {
      p$.i8[p] = c = toInt8(pg_ascii_tolower(p$.i8[p] & 0xff));
    } else {
      p$.i8[p] = c = toInt8(pg_ascii_toupper(p$.i8[p] & 0xff));
    }
    // we don't trust isalnum() here
    wasalnum = +(c >= 65 /* 'A' */ && c <= 90 /* 'Z' */ || c >= 97 /* 'a' */ && c <= 122 /* 'z' */ || c >= 48 /* '0' */ && c <= 57 /* '9' */);
  }
  return result;
}

/** convenience routines for when the input is null-terminated */
export function str_tolower_z(buff: Ptr, collid: Oid): Ptr {
  return str_tolower(buff, strlen(buff), collid);
}

export function str_toupper_z(buff: Ptr, collid: Oid): Ptr {
  return str_toupper(buff, strlen(buff), collid);
}

export function str_initcap_z(buff: Ptr, collid: Oid): Ptr {
  return str_initcap(buff, strlen(buff), collid);
}

export function asc_tolower_z(buff: Ptr): Ptr {
  return asc_tolower(buff, strlen(buff));
}

export function asc_toupper_z(buff: Ptr): Ptr {
  return asc_toupper(buff, strlen(buff));
}

// asc_initcap_z is not currently needed

// Skip TM / th in FROM_CHAR
//
// If IS_SUFFIX_THth is on, skip two chars, assuming there are two available

// DEBUG

/** Return true if next format picture is not digit value */
export function is_next_separator(n: FormatNode): boolean {
  if (n.type === NODE_TYPE_END) {
    return false;
  }
  if (n.type === NODE_TYPE_ACTION && IS_SUFFIX_THth(n.suffix)) {
    return true;
  }
  // Next node
  n = FormatNode.at(n, 1);
  // end of format string is treated like a non-digit separator
  if (n.type === NODE_TYPE_END) {
    return true;
  }
  if (n.type === NODE_TYPE_ACTION) {
    if (n.key.is_digit) {
      return false;
    }
    return true;
  } else if (n.character.$i8(1) === 0 /* \x0 */ && (__ctype_b_loc()[0][n.character.$i8(0) & 0xff] & _ISdigit) !== 0) {
    return false;
  }
  return true; // some non-digit input (separator)
}

export function adjust_partial_year_to_2020(year: number): number {
  // Adjust all dates toward 2020; this is effectively what happens when we
  // assume '70' is 1970 and '69' is 2069.
  // Force 0-69 into the 2000's
  if (year < 70) {
    return year + 2000;
  // Force 70-99 into the 1900's
  } else if (year < 100) {
    return year + 1900;
  // Force 100-519 into the 2000's
  } else if (year < 520) {
    return year + 2000;
  // Force 520-999 into the 1000's
  } else if (year < 1000) {
    return year + 1000;
  } else {
    return year;
  }
}

export function strspace_len(str_in: Ptr): number {
  let str$ = memOf(str_in), str = offOf(str_in);
  let len: number = 0;
  while (str$.i8[str] !== 0 && (__ctype_b_loc()[0][str$.i8[str] & 0xff] & _ISspace) !== 0) {
    str++;
    len++;
  }
  return len;
}

/**
 * Set the date mode of a from-char conversion.
 *
 * Puke if the date mode has already been set, and the caller attempts to set
 * it to a conflicting mode.
 *
 * Returns true on success, false on failure (if escontext points to an
 * ErrorSaveContext; otherwise errors are thrown).
 */
export function from_char_set_mode(tmfc: TmFromChar, mode: number, escontext: Node): boolean {
  if (mode !== FROM_CHAR_DATE_NONE) {
    if (tmfc.mode === FROM_CHAR_DATE_NONE) {
      tmfc.mode = mode;
    } else if (tmfc.mode !== mode) {
      errsave(escontext, $c, 2125, 'from_char_set_mode')?.(errcode(117440642), errmsg("invalid combination of date conventions"), errhint("Do not mix Gregorian and ISO week date conventions in a formatting template."));
      return false;
    }
  }
  return true;
}

/**
 * Set the integer pointed to by 'dest' to the given value.
 *
 * Puke if the destination integer has previously been set to some other
 * non-zero value.
 *
 * Returns true on success, false on failure (if escontext points to an
 * ErrorSaveContext; otherwise errors are thrown).
 */
export function from_char_set_int(dest: Arr<number>, value: number, node: FormatNode, escontext: Node): boolean {
  if (dest[0] !== 0 && dest[0] !== value) {
    errsave(escontext, $c, 2147, 'from_char_set_int')?.(errcode(117440642), errmsg("conflicting values for \"%s\" field in formatting string", node.key.name), errdetail("This value contradicts a previous setting for the same field type."));
    return false;
  }
  dest[0] = value;
  return true;
}

/**
 * Read a single integer from the source string, into the int pointed to by
 * 'dest'. If 'dest' is NULL, the result is discarded.
 *
 * In fixed-width mode (the node does not have the FM suffix), consume at most
 * 'len' characters.  However, any leading whitespace isn't counted in 'len'.
 *
 * We use strtol() to recover the integer value from the source string, in
 * accordance with the given FormatNode.
 *
 * If the conversion completes successfully, src will have been advanced to
 * point at the character immediately following the last character used in the
 * conversion.
 *
 * Returns the number of characters consumed, or -1 on error (if escontext
 * points to an ErrorSaveContext; otherwise errors are thrown).
 *
 * Note that from_char_parse_int() provides a more convenient wrapper where
 * the length of the field is the same as the length of the format keyword (as
 * with DD and MI).
 */
export function from_char_parse_int_len(dest: Arr<number>, src: Arr<Ptr>, len: number, node: FormatNode, escontext: Node): number {
  let result: number = 0;
  const init: Ptr = src[0];
  let used: number = 0;
  // Skip any whitespace before parsing the integer.
  src[0] = src[0].$add(strspace_len(src[0]));
  const copy = newBytes(13);
  used = strlcpy(copy, src[0], len + 1);
  if (IS_SUFFIX_FM(node.suffix) || is_next_separator(node)) {
    // This node is in Fill Mode, or the next node is known to be a
    // non-digit value, so we just slurp as many characters as we can get.
    const endptr = [null] as Arr<Ptr>;
    set_errno(0);
    result = strtol(init, endptr, 10);
    src[0] = endptr[0];
  } else {
    // We need to pull exactly the number of characters given in 'len' out
    // of the string, and convert those.
    const last = [null] as Arr<Ptr>;
    if (used < len) {
      errsave(escontext, $c, 2215, 'from_char_parse_int_len')?.(errcode(117440642), errmsg("source string too short for \"%s\" formatting field", node.key.name), errdetail("Field requires %zu characters, but only %zu remain.", len, used), errhint("If your source string is not fixed-width, try using the \"FM\" modifier."));
      return -1;
    }
    set_errno(0);
    result = strtol(copy, last, 10);
    used = last[0].$o - copy.$o;
    if (used > 0 && used < len) {
      errsave(escontext, $c, 2228, 'from_char_parse_int_len')?.(errcode(117440642), errmsg("invalid value \"%s\" for \"%s\"", copy, node.key.name), errdetail("Field requires %zu characters, but only %zu could be parsed.", len, used), errhint("If your source string is not fixed-width, try using the \"FM\" modifier."));
      return -1;
    }
    src[0] = src[0].$add(used);
  }
  if (samePtr(src[0], init)) {
    errsave(escontext, $c, 2240, 'from_char_parse_int_len')?.(errcode(117440642), errmsg("invalid value \"%s\" for \"%s\"", copy, node.key.name), errdetail("Value must be an integer."));
    return -1;
  }
  if (errno === ERANGE || result < INT_MIN || result > INT_MAX) {
    errsave(escontext, $c, 2247, 'from_char_parse_int_len')?.(errcode(134217858), errmsg("value for \"%s\" in source string is out of range", node.key.name), errdetail("Value must be in the range %d to %d.", -2147483648, 2147483647));
    return -1;
  }
  if (dest !== null) {
    if (!from_char_set_int(dest, result | 0, node, escontext)) {
      return -1;
    }
  }
  return src[0].$o - init.$o | 0;
}

/**
 * Call from_char_parse_int_len(), using the length of the format keyword as
 * the expected length of the field.
 *
 * Don't call this function if the field differs in length from the format
 * keyword (as with HH24; the keyword length is 4, but the field length is 2).
 * In such cases, call from_char_parse_int_len() instead to specify the
 * required length explicitly.
 */
export function from_char_parse_int(dest: Arr<number>, src: Arr<Ptr>, node: FormatNode, escontext: Node): number {
  return from_char_parse_int_len(dest, src, node.key.len, node, escontext);
}

/**
 * Sequentially search null-terminated "array" for a case-insensitive match
 * to the initial character(s) of "name".
 *
 * Returns array index of match, or -1 for no match.
 *
 * *len is set to the length of the match, or 0 for no match.
 *
 * Case-insensitivity is defined per pg_ascii_tolower, so this is only
 * suitable for comparisons to ASCII strings.
 */
export function seq_search_ascii(name: Ptr, array: Arr<Ptr>, len: Arr<number>): number {
  let $tmp: Ptr;
  let firstc: number = 0;
  len[0] = 0;
  // empty string can't match anything
  if (name.$m.i8[name.$o] === 0) {
    return -1;
  }
  // we handle first char specially to gain some speed
  firstc = pg_ascii_tolower(name.$m.i8[name.$o] & 0xff);
  for (let a$: Arr<Ptr> = array, a = 0; a$[a] !== null; subArr(a$, a++)) {
    // compare first chars
    if (pg_ascii_tolower(a$[a].$i8(0) & 0xff) !== firstc) {
      continue;
    }
    // compare rest of string
    {
      let p$: Mem = memOf($tmp = a$[a].$add(1)), p = offOf($tmp);
      let n$: Mem = memOf($tmp = name.$add(1)), n = offOf($tmp);
      for (; ; p++, n++) {
        // return success if we matched whole array entry
        if (p$.i8[p] === 0 /* \x0 */) {
          len[0] = n - name.$o;
          return arrDiff(a$, a, array, 0) | 0;
        }
        // else, must have another character in "name" ...
        if (n$.i8[n] === 0 /* \x0 */) {
          break;
        }
        // ... and it must match
        if (pg_ascii_tolower(p$.i8[p] & 0xff) !== pg_ascii_tolower(n$.i8[n] & 0xff)) {
          break;
        }
      }
    }
  }
  return -1;
}

/**
 * Compare 'name' with 'element' in a case-insensitive way, by first
 * converting 'name' to upper case, then lower case. ('element' is already
 * case-folded that way.)
 *
 * A helper function for seq_search_localized().
 */
export function casefold_str_cmp(name: Ptr, name_len: number, element: Ptr, element_len: number, mylocale: pg_locale_struct): boolean {
  // 'name' is expected to fit in MAX_L10N_DATA, even with the case
  // conversions.
  let upper_substr_len: number = 0;
  let lower_substr_len: number = 0;
  const upper_substr = newBytes(80);
  upper_substr_len = pg_strupper(upper_substr, 80, name, name_len, mylocale);
  if (upper_substr_len > 79) {
    return false; // shouldn't happen
  }
  const lower_substr = newBytes(80);
  lower_substr_len = pg_strlower(lower_substr, 80, upper_substr, upper_substr_len, mylocale);
  if (lower_substr_len > 79) {
    return false; // shouldn't happen
  }
  return strcmp(lower_substr, element) === 0;
}

/**
 * Sequentially search an array of possibly non-English words for
 * a case-insensitive match to the initial character(s) of "name".
 *
 * This has the same API as seq_search_ascii(), but we use a more general
 * case-folding transformation to achieve case-insensitivity.  Case folding
 * is done per the rules of the collation identified by "collid".
 *
 * The array is treated as const, but we don't declare it that way because
 * the arrays exported by pg_locale.c aren't const.
 */
export function seq_search_localized(name: Ptr, array: Arr<Ptr>, len: Arr<number>, collid: Oid): number {
  const name_len: number = strlen(name);
  const name_end: Ptr = name.$add(name_len);
  let upper_name: Ptr = null;
  let lower_name: Ptr = null;
  let mylocale: pg_locale_struct = null;
  len[0] = 0;
  // empty string can't match anything
  if (name.$m.i8[name.$o] === 0) {
    return -1;
  }
  // The case-folding processing done below is fairly expensive, so before
  // doing that, make a quick pass to see if there is an exact match.
  for (let a$: Arr<Ptr> = array, a = 0; a$[a] !== null; subArr(a$, a++)) {
    const element_len: number = strlen(a$[a]);
    if (strncmp(name, a$[a], element_len) === 0) {
      len[0] = element_len;
      return arrDiff(a$, a, array, 0) | 0;
    }
  }
  mylocale = pg_newlocale_from_collation(collid);
  // Fold to upper case, then to lower case, so that we can match reliably
  // even in languages in which case conversions are not injective.
  upper_name = str_toupper(name, name_len, collid);
  lower_name = str_tolower(upper_name, strlen(upper_name), collid);
  pfree(upper_name);
  for (let a$: Arr<Ptr> = array, a = 0; a$[a] !== null; subArr(a$, a++)) {
    let upper_element_len: number = 0;
    let lower_element_len: number = 0;
    const upper_element = newBytes(80);
    // Likewise upper/lower-case array element
    upper_element_len = pg_strupper(upper_element, 80, a$[a], strlen(a$[a]), mylocale);
    if (upper_element_len > 79) {
      continue;
    }
    const lower_element = newBytes(80);
    // shouldn't happen
    lower_element_len = pg_strlower(lower_element, 80, upper_element, upper_element_len, mylocale);
    if (lower_element_len > 79) {
      continue;
    }
    // shouldn't happen
    // Is 'lower_element' a prefix of 'lower_name' ?
    if (strncmp(lower_name, lower_element, lower_element_len) === 0) {
      // We have a match, but we still need to figure out how long the
      // match is.  The case conversions could have changed the lengths
      // of either string, or both.
      let ep$: Mem = null, ep = 0;
      let element_end: Ptr = null;
      let element_nchars: number = 0;
      let substr_len: number = 0;
      let substr_nchars: number = 0;
      // First, check the easy case that the string matches as whole.
      if (strlen(lower_name) === lower_element_len) {
        len[0] = name_len;
        pfree(lower_name);
        return arrDiff(a$, a, array, 0) | 0;
      }
      // Another good guess is that the case conversions did not change
      // the number of characters.
      // count characters in the element
      ep$ = memOf(lower_element), ep = offOf(lower_element);
      element_end = lower_element.$add(lower_element_len);
      for (element_nchars = 0; ep < element_end.$o; element_nchars++) {
        ep += pg_mblen_range(ptrTo(ep$, ep), element_end);
      }
      // count the byte length of a substring of 'name' having the same
      // character count as the element
      substr_len = 0;
      for (substr_nchars = 0; substr_nchars < element_nchars && substr_len < name_len; substr_nchars++) {
        substr_len += pg_mblen_range(name.$add(substr_len), name_end);
      }
      if (casefold_str_cmp(name, substr_len, lower_element, lower_element_len, mylocale)) {
        len[0] = substr_len;
        pfree(lower_name);
        return arrDiff(a$, a, array, 0) | 0;
      }
      // As last resort, try the case conversion and comparison for
      // every substring from the beginning of the original string until
      // we find a match.
      substr_len = 0;
      while (substr_len < name_len) {
        substr_len += pg_mblen_range(name.$add(substr_len), name_end);
        if (casefold_str_cmp(name, substr_len, lower_element, lower_element_len, mylocale)) {
          len[0] = substr_len;
          pfree(lower_name);
          return arrDiff(a$, a, array, 0) | 0;
        }
      }
    }
  }
  pfree(lower_name);
  return -1;
}

/**
 * Perform a sequential search in 'array' (or 'localized_array', if that's
 * not NULL) for an entry matching the first character(s) of the 'src'
 * string case-insensitively.
 *
 * The 'array' is presumed to be English words (all-ASCII), but
 * if 'localized_array' is supplied, that might be non-English
 * so we need a more expensive case-folding transformation
 * (which will follow the rules of the collation 'collid').
 *
 * If a match is found, copy the array index of the match into the integer
 * pointed to by 'dest' and advance 'src' to the end of the part of the string
 * which matched.
 *
 * Returns true on match, false on failure (if escontext points to an
 * ErrorSaveContext; otherwise errors are thrown).
 *
 * 'node' is used only for error reports: node->key->name identifies the
 * field type we were searching for.
 */
export function from_char_seq_search(dest: Arr<number>, src: Arr<Ptr>, array: Arr<Ptr>, localized_array: Arr<Ptr>, collid: Oid, node: FormatNode, escontext: Node): boolean {
  const len = [0];
  if (localized_array === null) {
    dest[0] = seq_search_ascii(src[0], array, len);
  } else {
    dest[0] = seq_search_localized(src[0], localized_array, len, collid);
  }
  if (len[0] <= 0) {
    // In the error report, truncate the string at the next whitespace (if
    // any) to avoid including irrelevant data.
    const copy: Ptr = pstrdup(src[0]);
    for (let c$: Mem = memOf(copy), c = offOf(copy); c$.i8[c]; ptrTo(c$, c++)) {
      if (scanner_isspace(c$.i8[c])) {
        c$.i8[c] = 0 /* \x0 */;
        break;
      }
    }
    errsave(escontext, $c, 2566, 'from_char_seq_search')?.(errcode(117440642), errmsg("invalid value \"%s\" for \"%s\"", copy, node.key.name), errdetail("The given value did not match any of the allowed values for this field."));
    return false;
  }
  src[0] = src[0].$add(len[0]);
  return true;
}

/**
 * Process a TmToChar struct as denoted by a list of FormatNodes.
 * The formatted data is written to the string pointed to by 'out'.
 */
export function DCH_to_char(node: FormatNode, is_interval: boolean, in_: TmToChar, out: Ptr, collid: Oid): void {
  let s$: Mem = null, s = 0;
  const tm: fmt_tm = in_;
  let i: number = 0;
  // cache localized days and months
  cache_locale_time();
  s$ = memOf(out), s = offOf(out);
  for (let n: FormatNode = node; n.type !== NODE_TYPE_END; n = FormatNode.at(n, 1)) {
    if (n.type !== NODE_TYPE_ACTION) {
      strcpy(ptrTo(s$, s), n.character);
      s += strlen(ptrTo(s$, s));
      continue;
    }
    switch (n.key.id) {
      case DCH_A_M:
      case DCH_P_M:
        strcpy(ptrTo(s$, s), tm.tm_hour % 24n >= 12n ? $("P.M.") : $("A.M."));
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_AM:
      case DCH_PM:
        strcpy(ptrTo(s$, s), tm.tm_hour % 24n >= 12n ? $("PM") : $("AM"));
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_a_m:
      case DCH_p_m:
        strcpy(ptrTo(s$, s), tm.tm_hour % 24n >= 12n ? $("p.m.") : $("a.m."));
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_am:
      case DCH_pm:
        strcpy(ptrTo(s$, s), tm.tm_hour % 24n >= 12n ? $("pm") : $("am"));
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_HH:
      case DCH_HH12:
        // display time as shown on a 12-hour clock, even for
        // intervals
        pg_sprintf(ptrTo(s$, s), "%0*lld", IS_SUFFIX_FM(n.suffix) ? 0 : tm.tm_hour >= 0n ? 2 : 3, tm.tm_hour % 12n === 0n ? 12n : tm.tm_hour % 12n);
        if (IS_SUFFIX_THth(n.suffix)) {
          str_numth(ptrTo(s$, s), ptrTo(s$, s), SUFFIX_TH_TYPE(n.suffix));
        }
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_HH24:
        pg_sprintf(ptrTo(s$, s), "%0*lld", IS_SUFFIX_FM(n.suffix) ? 0 : tm.tm_hour >= 0n ? 2 : 3, tm.tm_hour);
        if (IS_SUFFIX_THth(n.suffix)) {
          str_numth(ptrTo(s$, s), ptrTo(s$, s), SUFFIX_TH_TYPE(n.suffix));
        }
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_MI:
        pg_sprintf(ptrTo(s$, s), "%0*d", IS_SUFFIX_FM(n.suffix) ? 0 : tm.tm_min >= 0 ? 2 : 3, tm.tm_min);
        if (IS_SUFFIX_THth(n.suffix)) {
          str_numth(ptrTo(s$, s), ptrTo(s$, s), SUFFIX_TH_TYPE(n.suffix));
        }
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_SS:
        pg_sprintf(ptrTo(s$, s), "%0*d", IS_SUFFIX_FM(n.suffix) ? 0 : tm.tm_sec >= 0 ? 2 : 3, tm.tm_sec);
        if (IS_SUFFIX_THth(n.suffix)) {
          str_numth(ptrTo(s$, s), ptrTo(s$, s), SUFFIX_TH_TYPE(n.suffix));
        }
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_FF1: // tenth of second
        pg_sprintf(ptrTo(s$, s), "%01d", Math.trunc(in_.fsec / 100000));
        if (IS_SUFFIX_THth(n.suffix)) {
          str_numth(ptrTo(s$, s), ptrTo(s$, s), SUFFIX_TH_TYPE(n.suffix));
        }
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_FF2: // hundredth of second
        pg_sprintf(ptrTo(s$, s), "%02d", Math.trunc(in_.fsec / 10000));
        if (IS_SUFFIX_THth(n.suffix)) {
          str_numth(ptrTo(s$, s), ptrTo(s$, s), SUFFIX_TH_TYPE(n.suffix));
        }
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_FF3:
      case DCH_MS: // millisecond
        pg_sprintf(ptrTo(s$, s), "%03d", Math.trunc(in_.fsec / 1000));
        if (IS_SUFFIX_THth(n.suffix)) {
          str_numth(ptrTo(s$, s), ptrTo(s$, s), SUFFIX_TH_TYPE(n.suffix));
        }
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_FF4: // tenth of a millisecond
        pg_sprintf(ptrTo(s$, s), "%04d", Math.trunc(in_.fsec / 100));
        if (IS_SUFFIX_THth(n.suffix)) {
          str_numth(ptrTo(s$, s), ptrTo(s$, s), SUFFIX_TH_TYPE(n.suffix));
        }
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_FF5: // hundredth of a millisecond
        pg_sprintf(ptrTo(s$, s), "%05d", Math.trunc(in_.fsec / 10));
        if (IS_SUFFIX_THth(n.suffix)) {
          str_numth(ptrTo(s$, s), ptrTo(s$, s), SUFFIX_TH_TYPE(n.suffix));
        }
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_FF6:
      case DCH_US: // microsecond
        pg_sprintf(ptrTo(s$, s), "%06d", in_.fsec);
        if (IS_SUFFIX_THth(n.suffix)) {
          str_numth(ptrTo(s$, s), ptrTo(s$, s), SUFFIX_TH_TYPE(n.suffix));
        }
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_SSSS:
        pg_sprintf(ptrTo(s$, s), "%lld", BigInt.asIntN(64, BigInt.asIntN(64, BigInt.asIntN(64, tm.tm_hour * 3600n) + BigInt(tm.tm_min * SECS_PER_MINUTE)) + BigInt(tm.tm_sec)));
        if (IS_SUFFIX_THth(n.suffix)) {
          str_numth(ptrTo(s$, s), ptrTo(s$, s), SUFFIX_TH_TYPE(n.suffix));
        }
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_tz:
        if (is_interval) {
          throw ereport(21, $c, 2700, 'DCH_to_char')(errcode(117440642), errmsg("invalid format specification for an interval value"), errhint("Intervals are not tied to specific calendar dates."));
        }
        if (in_.tzn) {
          // We assume here that timezone abbreviations aren't
          // localized, so ASCII-only downcasing is sufficient.
          const p: Ptr = asc_tolower_z(in_.tzn);
          if (strlen(p) <= n.key.len * DCH_MAX_ITEM_SIZ) {
            strcpy(ptrTo(s$, s), p);
          } else {
            throw ereport(21, $c, 2712, 'DCH_to_char')(errcode(134217858), errmsg("time zone format value too long"));
          }
          pfree(p);
          s += strlen(ptrTo(s$, s));
        }
        break;
      case DCH_TZ:
        if (is_interval) {
          throw ereport(21, $c, 2720, 'DCH_to_char')(errcode(117440642), errmsg("invalid format specification for an interval value"), errhint("Intervals are not tied to specific calendar dates."));
        }
        if (in_.tzn) {
          const p: Ptr = in_.tzn;
          if (strlen(p) <= n.key.len * DCH_MAX_ITEM_SIZ) {
            strcpy(ptrTo(s$, s), p);
          } else {
            throw ereport(21, $c, 2728, 'DCH_to_char')(errcode(134217858), errmsg("time zone format value too long"));
          }
          s += strlen(ptrTo(s$, s));
        }
        break;
      case DCH_TZH:
        if (is_interval) {
          throw ereport(21, $c, 2735, 'DCH_to_char')(errcode(117440642), errmsg("invalid format specification for an interval value"), errhint("Intervals are not tied to specific calendar dates."));
        }
        pg_sprintf(ptrTo(s$, s), "%c%02d", tm.tm_gmtoff >= 0 ? 43 /* '+' */ : 45 /* '-' */, Math.trunc(abs(tm.tm_gmtoff | 0) / SECS_PER_HOUR));
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_TZM:
        if (is_interval) {
          throw ereport(21, $c, 2742, 'DCH_to_char')(errcode(117440642), errmsg("invalid format specification for an interval value"), errhint("Intervals are not tied to specific calendar dates."));
        }
        pg_sprintf(ptrTo(s$, s), "%02d", Math.trunc(abs(tm.tm_gmtoff | 0) % SECS_PER_HOUR / SECS_PER_MINUTE));
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_OF:
        if (is_interval) {
          throw ereport(21, $c, 2748, 'DCH_to_char')(errcode(117440642), errmsg("invalid format specification for an interval value"), errhint("Intervals are not tied to specific calendar dates."));
        }
        pg_sprintf(ptrTo(s$, s), "%c%0*d", tm.tm_gmtoff >= 0 ? 43 /* '+' */ : 45 /* '-' */, IS_SUFFIX_FM(n.suffix) ? 0 : 2, Math.trunc(abs(tm.tm_gmtoff | 0) / SECS_PER_HOUR));
        s += strlen(ptrTo(s$, s));
        if (abs(tm.tm_gmtoff | 0) % SECS_PER_HOUR !== 0) {
          pg_sprintf(ptrTo(s$, s), ":%02d", Math.trunc(abs(tm.tm_gmtoff | 0) % SECS_PER_HOUR / SECS_PER_MINUTE));
          s += strlen(ptrTo(s$, s));
        }
        break;
      case DCH_A_D:
      case DCH_B_C:
        if (is_interval) {
          throw ereport(21, $c, 2763, 'DCH_to_char')(errcode(117440642), errmsg("invalid format specification for an interval value"), errhint("Intervals are not tied to specific calendar dates."));
        }
        strcpy(ptrTo(s$, s), tm.tm_year <= 0 ? $("B.C.") : $("A.D."));
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_AD:
      case DCH_BC:
        if (is_interval) {
          throw ereport(21, $c, 2769, 'DCH_to_char')(errcode(117440642), errmsg("invalid format specification for an interval value"), errhint("Intervals are not tied to specific calendar dates."));
        }
        strcpy(ptrTo(s$, s), tm.tm_year <= 0 ? $("BC") : $("AD"));
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_a_d:
      case DCH_b_c:
        if (is_interval) {
          throw ereport(21, $c, 2775, 'DCH_to_char')(errcode(117440642), errmsg("invalid format specification for an interval value"), errhint("Intervals are not tied to specific calendar dates."));
        }
        strcpy(ptrTo(s$, s), tm.tm_year <= 0 ? $("b.c.") : $("a.d."));
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_ad:
      case DCH_bc:
        if (is_interval) {
          throw ereport(21, $c, 2781, 'DCH_to_char')(errcode(117440642), errmsg("invalid format specification for an interval value"), errhint("Intervals are not tied to specific calendar dates."));
        }
        strcpy(ptrTo(s$, s), tm.tm_year <= 0 ? $("bc") : $("ad"));
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_MONTH:
        if (is_interval) {
          throw ereport(21, $c, 2786, 'DCH_to_char')(errcode(117440642), errmsg("invalid format specification for an interval value"), errhint("Intervals are not tied to specific calendar dates."));
        }
        if (tm.tm_mon === 0) {
          break;
        }
        if (IS_SUFFIX_TM(n.suffix)) {
          const str: Ptr = str_toupper_z(localized_full_months[tm.tm_mon - 1], collid);
          if (strlen(str) <= (n.key.len + TM_SUFFIX_LEN) * DCH_MAX_ITEM_SIZ) {
            strcpy(ptrTo(s$, s), str);
          } else {
            throw ereport(21, $c, 2796, 'DCH_to_char')(errcode(134217858), errmsg("localized string format value too long"));
          }
        } else {
          pg_sprintf(ptrTo(s$, s), "%*s", IS_SUFFIX_FM(n.suffix) ? 0 : -9, asc_toupper_z(months_full[tm.tm_mon - 1]));
        }
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_Month:
        if (is_interval) {
          throw ereport(21, $c, 2806, 'DCH_to_char')(errcode(117440642), errmsg("invalid format specification for an interval value"), errhint("Intervals are not tied to specific calendar dates."));
        }
        if (tm.tm_mon === 0) {
          break;
        }
        if (IS_SUFFIX_TM(n.suffix)) {
          const str: Ptr = str_initcap_z(localized_full_months[tm.tm_mon - 1], collid);
          if (strlen(str) <= (n.key.len + TM_SUFFIX_LEN) * DCH_MAX_ITEM_SIZ) {
            strcpy(ptrTo(s$, s), str);
          } else {
            throw ereport(21, $c, 2816, 'DCH_to_char')(errcode(134217858), errmsg("localized string format value too long"));
          }
        } else {
          pg_sprintf(ptrTo(s$, s), "%*s", IS_SUFFIX_FM(n.suffix) ? 0 : -9, months_full[tm.tm_mon - 1]);
        }
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_month:
        if (is_interval) {
          throw ereport(21, $c, 2826, 'DCH_to_char')(errcode(117440642), errmsg("invalid format specification for an interval value"), errhint("Intervals are not tied to specific calendar dates."));
        }
        if (tm.tm_mon === 0) {
          break;
        }
        if (IS_SUFFIX_TM(n.suffix)) {
          const str: Ptr = str_tolower_z(localized_full_months[tm.tm_mon - 1], collid);
          if (strlen(str) <= (n.key.len + TM_SUFFIX_LEN) * DCH_MAX_ITEM_SIZ) {
            strcpy(ptrTo(s$, s), str);
          } else {
            throw ereport(21, $c, 2836, 'DCH_to_char')(errcode(134217858), errmsg("localized string format value too long"));
          }
        } else {
          pg_sprintf(ptrTo(s$, s), "%*s", IS_SUFFIX_FM(n.suffix) ? 0 : -9, asc_tolower_z(months_full[tm.tm_mon - 1]));
        }
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_MON:
        if (is_interval) {
          throw ereport(21, $c, 2846, 'DCH_to_char')(errcode(117440642), errmsg("invalid format specification for an interval value"), errhint("Intervals are not tied to specific calendar dates."));
        }
        if (tm.tm_mon === 0) {
          break;
        }
        if (IS_SUFFIX_TM(n.suffix)) {
          const str: Ptr = str_toupper_z(localized_abbrev_months[tm.tm_mon - 1], collid);
          if (strlen(str) <= (n.key.len + TM_SUFFIX_LEN) * DCH_MAX_ITEM_SIZ) {
            strcpy(ptrTo(s$, s), str);
          } else {
            throw ereport(21, $c, 2856, 'DCH_to_char')(errcode(134217858), errmsg("localized string format value too long"));
          }
        } else {
          strcpy(ptrTo(s$, s), asc_toupper_z(months[tm.tm_mon - 1]));
        }
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_Mon:
        if (is_interval) {
          throw ereport(21, $c, 2865, 'DCH_to_char')(errcode(117440642), errmsg("invalid format specification for an interval value"), errhint("Intervals are not tied to specific calendar dates."));
        }
        if (tm.tm_mon === 0) {
          break;
        }
        if (IS_SUFFIX_TM(n.suffix)) {
          const str: Ptr = str_initcap_z(localized_abbrev_months[tm.tm_mon - 1], collid);
          if (strlen(str) <= (n.key.len + TM_SUFFIX_LEN) * DCH_MAX_ITEM_SIZ) {
            strcpy(ptrTo(s$, s), str);
          } else {
            throw ereport(21, $c, 2875, 'DCH_to_char')(errcode(134217858), errmsg("localized string format value too long"));
          }
        } else {
          strcpy(ptrTo(s$, s), months[tm.tm_mon - 1]);
        }
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_mon:
        if (is_interval) {
          throw ereport(21, $c, 2884, 'DCH_to_char')(errcode(117440642), errmsg("invalid format specification for an interval value"), errhint("Intervals are not tied to specific calendar dates."));
        }
        if (tm.tm_mon === 0) {
          break;
        }
        if (IS_SUFFIX_TM(n.suffix)) {
          const str: Ptr = str_tolower_z(localized_abbrev_months[tm.tm_mon - 1], collid);
          if (strlen(str) <= (n.key.len + TM_SUFFIX_LEN) * DCH_MAX_ITEM_SIZ) {
            strcpy(ptrTo(s$, s), str);
          } else {
            throw ereport(21, $c, 2894, 'DCH_to_char')(errcode(134217858), errmsg("localized string format value too long"));
          }
        } else {
          strcpy(ptrTo(s$, s), asc_tolower_z(months[tm.tm_mon - 1]));
        }
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_MM:
        pg_sprintf(ptrTo(s$, s), "%0*d", IS_SUFFIX_FM(n.suffix) ? 0 : tm.tm_mon >= 0 ? 2 : 3, tm.tm_mon);
        if (IS_SUFFIX_THth(n.suffix)) {
          str_numth(ptrTo(s$, s), ptrTo(s$, s), SUFFIX_TH_TYPE(n.suffix));
        }
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_DAY:
        if (is_interval) {
          throw ereport(21, $c, 2910, 'DCH_to_char')(errcode(117440642), errmsg("invalid format specification for an interval value"), errhint("Intervals are not tied to specific calendar dates."));
        }
        if (IS_SUFFIX_TM(n.suffix)) {
          const str: Ptr = str_toupper_z(localized_full_days[tm.tm_wday], collid);
          if (strlen(str) <= (n.key.len + TM_SUFFIX_LEN) * DCH_MAX_ITEM_SIZ) {
            strcpy(ptrTo(s$, s), str);
          } else {
            throw ereport(21, $c, 2918, 'DCH_to_char')(errcode(134217858), errmsg("localized string format value too long"));
          }
        } else {
          pg_sprintf(ptrTo(s$, s), "%*s", IS_SUFFIX_FM(n.suffix) ? 0 : -9, asc_toupper_z(days[tm.tm_wday]));
        }
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_Day:
        if (is_interval) {
          throw ereport(21, $c, 2928, 'DCH_to_char')(errcode(117440642), errmsg("invalid format specification for an interval value"), errhint("Intervals are not tied to specific calendar dates."));
        }
        if (IS_SUFFIX_TM(n.suffix)) {
          const str: Ptr = str_initcap_z(localized_full_days[tm.tm_wday], collid);
          if (strlen(str) <= (n.key.len + TM_SUFFIX_LEN) * DCH_MAX_ITEM_SIZ) {
            strcpy(ptrTo(s$, s), str);
          } else {
            throw ereport(21, $c, 2936, 'DCH_to_char')(errcode(134217858), errmsg("localized string format value too long"));
          }
        } else {
          pg_sprintf(ptrTo(s$, s), "%*s", IS_SUFFIX_FM(n.suffix) ? 0 : -9, days[tm.tm_wday]);
        }
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_day:
        if (is_interval) {
          throw ereport(21, $c, 2946, 'DCH_to_char')(errcode(117440642), errmsg("invalid format specification for an interval value"), errhint("Intervals are not tied to specific calendar dates."));
        }
        if (IS_SUFFIX_TM(n.suffix)) {
          const str: Ptr = str_tolower_z(localized_full_days[tm.tm_wday], collid);
          if (strlen(str) <= (n.key.len + TM_SUFFIX_LEN) * DCH_MAX_ITEM_SIZ) {
            strcpy(ptrTo(s$, s), str);
          } else {
            throw ereport(21, $c, 2954, 'DCH_to_char')(errcode(134217858), errmsg("localized string format value too long"));
          }
        } else {
          pg_sprintf(ptrTo(s$, s), "%*s", IS_SUFFIX_FM(n.suffix) ? 0 : -9, asc_tolower_z(days[tm.tm_wday]));
        }
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_DY:
        if (is_interval) {
          throw ereport(21, $c, 2964, 'DCH_to_char')(errcode(117440642), errmsg("invalid format specification for an interval value"), errhint("Intervals are not tied to specific calendar dates."));
        }
        if (IS_SUFFIX_TM(n.suffix)) {
          const str: Ptr = str_toupper_z(localized_abbrev_days[tm.tm_wday], collid);
          if (strlen(str) <= (n.key.len + TM_SUFFIX_LEN) * DCH_MAX_ITEM_SIZ) {
            strcpy(ptrTo(s$, s), str);
          } else {
            throw ereport(21, $c, 2972, 'DCH_to_char')(errcode(134217858), errmsg("localized string format value too long"));
          }
        } else {
          strcpy(ptrTo(s$, s), asc_toupper_z(days_short[tm.tm_wday]));
        }
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_Dy:
        if (is_interval) {
          throw ereport(21, $c, 2981, 'DCH_to_char')(errcode(117440642), errmsg("invalid format specification for an interval value"), errhint("Intervals are not tied to specific calendar dates."));
        }
        if (IS_SUFFIX_TM(n.suffix)) {
          const str: Ptr = str_initcap_z(localized_abbrev_days[tm.tm_wday], collid);
          if (strlen(str) <= (n.key.len + TM_SUFFIX_LEN) * DCH_MAX_ITEM_SIZ) {
            strcpy(ptrTo(s$, s), str);
          } else {
            throw ereport(21, $c, 2989, 'DCH_to_char')(errcode(134217858), errmsg("localized string format value too long"));
          }
        } else {
          strcpy(ptrTo(s$, s), days_short[tm.tm_wday]);
        }
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_dy:
        if (is_interval) {
          throw ereport(21, $c, 2998, 'DCH_to_char')(errcode(117440642), errmsg("invalid format specification for an interval value"), errhint("Intervals are not tied to specific calendar dates."));
        }
        if (IS_SUFFIX_TM(n.suffix)) {
          const str: Ptr = str_tolower_z(localized_abbrev_days[tm.tm_wday], collid);
          if (strlen(str) <= (n.key.len + TM_SUFFIX_LEN) * DCH_MAX_ITEM_SIZ) {
            strcpy(ptrTo(s$, s), str);
          } else {
            throw ereport(21, $c, 3006, 'DCH_to_char')(errcode(134217858), errmsg("localized string format value too long"));
          }
        } else {
          strcpy(ptrTo(s$, s), asc_tolower_z(days_short[tm.tm_wday]));
        }
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_DDD:
      case DCH_IDDD:
        pg_sprintf(ptrTo(s$, s), "%0*d", IS_SUFFIX_FM(n.suffix) ? 0 : 3, n.key.id === DCH_DDD ? tm.tm_yday : date2isoyearday(tm.tm_year, tm.tm_mon, tm.tm_mday));
        if (IS_SUFFIX_THth(n.suffix)) {
          str_numth(ptrTo(s$, s), ptrTo(s$, s), SUFFIX_TH_TYPE(n.suffix));
        }
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_DD:
        pg_sprintf(ptrTo(s$, s), "%0*d", IS_SUFFIX_FM(n.suffix) ? 0 : 2, tm.tm_mday);
        if (IS_SUFFIX_THth(n.suffix)) {
          str_numth(ptrTo(s$, s), ptrTo(s$, s), SUFFIX_TH_TYPE(n.suffix));
        }
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_D:
        if (is_interval) {
          throw ereport(21, $c, 3031, 'DCH_to_char')(errcode(117440642), errmsg("invalid format specification for an interval value"), errhint("Intervals are not tied to specific calendar dates."));
        }
        pg_sprintf(ptrTo(s$, s), "%d", tm.tm_wday + 1);
        if (IS_SUFFIX_THth(n.suffix)) {
          str_numth(ptrTo(s$, s), ptrTo(s$, s), SUFFIX_TH_TYPE(n.suffix));
        }
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_ID:
        if (is_interval) {
          throw ereport(21, $c, 3038, 'DCH_to_char')(errcode(117440642), errmsg("invalid format specification for an interval value"), errhint("Intervals are not tied to specific calendar dates."));
        }
        pg_sprintf(ptrTo(s$, s), "%d", tm.tm_wday === 0 ? 7 : tm.tm_wday);
        if (IS_SUFFIX_THth(n.suffix)) {
          str_numth(ptrTo(s$, s), ptrTo(s$, s), SUFFIX_TH_TYPE(n.suffix));
        }
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_WW:
        pg_sprintf(ptrTo(s$, s), "%0*d", IS_SUFFIX_FM(n.suffix) ? 0 : 2, Math.trunc((tm.tm_yday - 1) / 7) + 1);
        if (IS_SUFFIX_THth(n.suffix)) {
          str_numth(ptrTo(s$, s), ptrTo(s$, s), SUFFIX_TH_TYPE(n.suffix));
        }
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_IW:
        pg_sprintf(ptrTo(s$, s), "%0*d", IS_SUFFIX_FM(n.suffix) ? 0 : 2, date2isoweek(tm.tm_year, tm.tm_mon, tm.tm_mday));
        if (IS_SUFFIX_THth(n.suffix)) {
          str_numth(ptrTo(s$, s), ptrTo(s$, s), SUFFIX_TH_TYPE(n.suffix));
        }
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_Q:
        if (tm.tm_mon === 0) {
          break;
        }
        pg_sprintf(ptrTo(s$, s), "%d", Math.trunc((tm.tm_mon - 1) / 3) + 1);
        if (IS_SUFFIX_THth(n.suffix)) {
          str_numth(ptrTo(s$, s), ptrTo(s$, s), SUFFIX_TH_TYPE(n.suffix));
        }
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_CC:
        if (is_interval) { // straight calculation
          i = Math.trunc(tm.tm_year / 100);
        } else {
          if (tm.tm_year > 0) {
            // Century 20 == 1901 - 2000
            i = Math.trunc((tm.tm_year - 1) / 100) + 1;
          } else {
            // Century 6BC == 600BC - 501BC
            i = Math.trunc(tm.tm_year / 100) - 1;
          }
        }
        if (i <= 99 && i >= -99) {
          pg_sprintf(ptrTo(s$, s), "%0*d", IS_SUFFIX_FM(n.suffix) ? 0 : i >= 0 ? 2 : 3, i);
        } else {
          pg_sprintf(ptrTo(s$, s), "%d", i);
        }
        if (IS_SUFFIX_THth(n.suffix)) {
          str_numth(ptrTo(s$, s), ptrTo(s$, s), SUFFIX_TH_TYPE(n.suffix));
        }
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_Y_YYY:
        i = Math.trunc((is_interval ? tm.tm_year : tm.tm_year <= 0 ? -(tm.tm_year - 1) : tm.tm_year) / 1000);
        pg_sprintf(ptrTo(s$, s), "%d,%03d", i, (is_interval ? tm.tm_year : tm.tm_year <= 0 ? -(tm.tm_year - 1) : tm.tm_year) - i * 1000);
        if (IS_SUFFIX_THth(n.suffix)) {
          str_numth(ptrTo(s$, s), ptrTo(s$, s), SUFFIX_TH_TYPE(n.suffix));
        }
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_YYYY:
      case DCH_IYYY:
        pg_sprintf(ptrTo(s$, s), "%0*d", IS_SUFFIX_FM(n.suffix) ? 0 : (is_interval ? tm.tm_year : tm.tm_year <= 0 ? -(tm.tm_year - 1) : tm.tm_year) >= 0 ? 4 : 5, n.key.id === DCH_YYYY ? is_interval ? tm.tm_year : tm.tm_year <= 0 ? -(tm.tm_year - 1) : tm.tm_year : is_interval ? date2isoyear(tm.tm_year, tm.tm_mon, tm.tm_mday) : date2isoyear(tm.tm_year, tm.tm_mon, tm.tm_mday) <= 0 ? -(date2isoyear(tm.tm_year, tm.tm_mon, tm.tm_mday) - 1) : date2isoyear(tm.tm_year, tm.tm_mon, tm.tm_mday));
        if (IS_SUFFIX_THth(n.suffix)) {
          str_numth(ptrTo(s$, s), ptrTo(s$, s), SUFFIX_TH_TYPE(n.suffix));
        }
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_YYY:
      case DCH_IYY:
        pg_sprintf(ptrTo(s$, s), "%0*d", IS_SUFFIX_FM(n.suffix) ? 0 : (is_interval ? tm.tm_year : tm.tm_year <= 0 ? -(tm.tm_year - 1) : tm.tm_year) >= 0 ? 3 : 4, (n.key.id === DCH_YYY ? is_interval ? tm.tm_year : tm.tm_year <= 0 ? -(tm.tm_year - 1) : tm.tm_year : is_interval ? date2isoyear(tm.tm_year, tm.tm_mon, tm.tm_mday) : date2isoyear(tm.tm_year, tm.tm_mon, tm.tm_mday) <= 0 ? -(date2isoyear(tm.tm_year, tm.tm_mon, tm.tm_mday) - 1) : date2isoyear(tm.tm_year, tm.tm_mon, tm.tm_mday)) % 1000);
        if (IS_SUFFIX_THth(n.suffix)) {
          str_numth(ptrTo(s$, s), ptrTo(s$, s), SUFFIX_TH_TYPE(n.suffix));
        }
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_YY:
      case DCH_IY:
        pg_sprintf(ptrTo(s$, s), "%0*d", IS_SUFFIX_FM(n.suffix) ? 0 : (is_interval ? tm.tm_year : tm.tm_year <= 0 ? -(tm.tm_year - 1) : tm.tm_year) >= 0 ? 2 : 3, (n.key.id === DCH_YY ? is_interval ? tm.tm_year : tm.tm_year <= 0 ? -(tm.tm_year - 1) : tm.tm_year : is_interval ? date2isoyear(tm.tm_year, tm.tm_mon, tm.tm_mday) : date2isoyear(tm.tm_year, tm.tm_mon, tm.tm_mday) <= 0 ? -(date2isoyear(tm.tm_year, tm.tm_mon, tm.tm_mday) - 1) : date2isoyear(tm.tm_year, tm.tm_mon, tm.tm_mday)) % 100);
        if (IS_SUFFIX_THth(n.suffix)) {
          str_numth(ptrTo(s$, s), ptrTo(s$, s), SUFFIX_TH_TYPE(n.suffix));
        }
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_Y:
      case DCH_I:
        pg_sprintf(ptrTo(s$, s), "%1d", (n.key.id === DCH_Y ? is_interval ? tm.tm_year : tm.tm_year <= 0 ? -(tm.tm_year - 1) : tm.tm_year : is_interval ? date2isoyear(tm.tm_year, tm.tm_mon, tm.tm_mday) : date2isoyear(tm.tm_year, tm.tm_mon, tm.tm_mday) <= 0 ? -(date2isoyear(tm.tm_year, tm.tm_mon, tm.tm_mday) - 1) : date2isoyear(tm.tm_year, tm.tm_mon, tm.tm_mday)) % 10);
        if (IS_SUFFIX_THth(n.suffix)) {
          str_numth(ptrTo(s$, s), ptrTo(s$, s), SUFFIX_TH_TYPE(n.suffix));
        }
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_RM:
      case DCH_rm:
        // For intervals, values like '12 month' will be reduced to 0
        // month and some years.  These should be processed.
        if (tm.tm_mon === 0 && tm.tm_year === 0) {
          break;
        } else {
          let mon: number = 0;
          let months: Arr<Ptr> = null;
          if (n.key.id === DCH_RM) {
            months = rm_months_upper;
          } else {
            months = rm_months_lower;
          }
          // Compute the position in the roman-numeral array.  Note
          // that the contents of the array are reversed, December
          // being first and January last.
          if (tm.tm_mon === 0) {
            // This case is special, and tracks the case of full
            // interval years.
            mon = tm.tm_year >= 0 ? 0 : MONTHS_PER_YEAR - 1;
          } else if (tm.tm_mon < 0) {
            // Negative case.  In this case, the calculation is
            // reversed, where -1 means December, -2 November,
            // etc.
            mon = -1 * (tm.tm_mon + 1);
          } else {
            // Common case, with a strictly positive value.  The
            // position in the array matches with the value of
            // tm_mon.
            mon = MONTHS_PER_YEAR - tm.tm_mon;
          }
          pg_sprintf(ptrTo(s$, s), "%*s", IS_SUFFIX_FM(n.suffix) ? 0 : -4, months[mon]);
          s += strlen(ptrTo(s$, s));
        }
        break;
      case DCH_W:
        pg_sprintf(ptrTo(s$, s), "%d", Math.trunc((tm.tm_mday - 1) / 7) + 1);
        if (IS_SUFFIX_THth(n.suffix)) {
          str_numth(ptrTo(s$, s), ptrTo(s$, s), SUFFIX_TH_TYPE(n.suffix));
        }
        s += strlen(ptrTo(s$, s));
        break;
      case DCH_J:
        pg_sprintf(ptrTo(s$, s), "%d", date2j(tm.tm_year, tm.tm_mon, tm.tm_mday));
        if (IS_SUFFIX_THth(n.suffix)) {
          str_numth(ptrTo(s$, s), ptrTo(s$, s), SUFFIX_TH_TYPE(n.suffix));
        }
        s += strlen(ptrTo(s$, s));
        break;
    }
  }
  s$.i8[s] = 0 /* \x0 */;
}

/**
 * Process the string 'in' as denoted by the array of FormatNodes 'node[]'.
 * The TmFromChar struct pointed to by 'out' is populated with the results.
 *
 * 'collid' identifies the collation to use, if needed.
 * 'std' specifies standard parsing mode.
 *
 * If escontext points to an ErrorSaveContext, data errors will be reported
 * by filling that struct; the caller must test SOFT_ERROR_OCCURRED() to see
 * whether an error occurred.  Otherwise, errors are thrown.
 *
 * Note: we currently don't have any to_interval() function, so there
 * is no need here for INVALID_FOR_INTERVAL checks.
 */
export function DCH_from_char(node: FormatNode, in_: Ptr, out: TmFromChar, collid: Oid, std: boolean, escontext: Node): void {
  let $n: number;
  let n: FormatNode = null;
  const s = [null] as Arr<Ptr>;
  let len: number = 0;
  const value = [0];
  let fx_mode: boolean = std;
  // number of extra skipped characters (more than given in format string)
  let extra_skip: number = 0;
  // cache localized days and months
  cache_locale_time();
  for (n = node, s[0] = in_; n.type !== NODE_TYPE_END && s[0].$i8(0) !== 0 /* \x0 */; n = FormatNode.at(n, 1)) {
    // Ignore spaces at the beginning of the string and before fields when
    // not in FX (fixed width) mode.
    if (!fx_mode && (n.type !== NODE_TYPE_ACTION || n.key.id !== DCH_FX) && (n.type === NODE_TYPE_ACTION || n === node)) {
      while (s[0].$i8(0) !== 0 /* \x0 */ && (__ctype_b_loc()[0][s[0].$i8(0) & 0xff] & _ISspace) !== 0) {
        s[0] = s[0].$add(1);
        extra_skip++;
      }
    }
    if (n.type === NODE_TYPE_SPACE || n.type === NODE_TYPE_SEPARATOR) {
      if (std) {
        // Standard mode requires strict matching between format
        // string separators/spaces and input string.
        if (s[0].$i8(0) === n.character.$i8(0)) {
          s[0] = s[0].$add(1);
        } else {
          errsave(escontext, $c, 3286, 'DCH_from_char')?.(errcode(117440642), errmsg("unmatched format separator \"%c\"", n.character.$i8(0)));
          return;
        }
      } else if (!fx_mode) {
        // In non FX (fixed format) mode one format string space or
        // separator match to one space or separator in input string.
        // Or match nothing if there is no space or separator in the
        // current position of input string.
        extra_skip--;
        if ((__ctype_b_loc()[0][s[0].$i8(0) & 0xff] & _ISspace) !== 0 || is_separator_char(s[0])) {
          s[0] = s[0].$add(1);
          extra_skip++;
        }
      } else {
        // In FX mode, on format string space or separator we consume
        // exactly one character from input string.  Notice we don't
        // insist that the consumed character match the format's
        // character.
        s[0] = s[0].$add(pg_mblen_cstr(s[0]));
      }
      continue;
    } else if (n.type !== NODE_TYPE_ACTION) {
      // Text character, so consume one character from input string.
      // Notice we don't insist that the consumed character match the
      // format's character.
      if (!fx_mode) {
        // In non FX mode we might have skipped some extra characters
        // (more than specified in format string) before.  In this
        // case we don't skip input string character, because it might
        // be part of field.
        if (extra_skip > 0) {
          extra_skip--;
        } else {
          s[0] = s[0].$add(pg_mblen_cstr(s[0]));
        }
      } else {
        const chlen: number = pg_mblen_cstr(s[0]);
        // Standard mode requires strict match of format characters.
        if (std && n.type === NODE_TYPE_CHAR && strncmp(s[0], n.character, chlen) !== 0) {
          errsave(escontext, $c, 3347, 'DCH_from_char')?.(errcode(117440642), errmsg("unmatched format character \"%s\"", n.character));
          return;
        }
        s[0] = s[0].$add(chlen);
      }
      continue;
    }
    if (!from_char_set_mode(out, n.key.date_mode, escontext)) {
      return;
    }
    switch (n.key.id) {
      case DCH_FX:
        fx_mode = true;
        break;
      case DCH_A_M:
      case DCH_P_M:
      case DCH_a_m:
      case DCH_p_m:
        if (!from_char_seq_search(value, s, ampm_strings_long, null, InvalidOid, n, escontext)) {
          return;
        }
        if (!from_char_set_int(out.pm$, value[0] % 2, n, escontext)) {
          return;
        }
        out.clock_12_hour = true;
        break;
      case DCH_AM:
      case DCH_PM:
      case DCH_am:
      case DCH_pm:
        if (!from_char_seq_search(value, s, ampm_strings, null, InvalidOid, n, escontext)) {
          return;
        }
        if (!from_char_set_int(out.pm$, value[0] % 2, n, escontext)) {
          return;
        }
        out.clock_12_hour = true;
        break;
      case DCH_HH:
      case DCH_HH12:
        if (from_char_parse_int_len(out.hh$, s, 2, n, escontext) < 0) {
          return;
        }
        out.clock_12_hour = true;
        if (IS_SUFFIX_THth(n.suffix)) {
          if (s[0].$i8(0)) {
            s[0] = s[0].$add(pg_mblen_cstr(s[0]));
          }
          if (s[0].$i8(0)) {
            s[0] = s[0].$add(pg_mblen_cstr(s[0]));
          }
        }
        break;
      case DCH_HH24:
        if (from_char_parse_int_len(out.hh$, s, 2, n, escontext) < 0) {
          return;
        }
        if (IS_SUFFIX_THth(n.suffix)) {
          if (s[0].$i8(0)) {
            s[0] = s[0].$add(pg_mblen_cstr(s[0]));
          }
          if (s[0].$i8(0)) {
            s[0] = s[0].$add(pg_mblen_cstr(s[0]));
          }
        }
        break;
      case DCH_MI:
        if (from_char_parse_int(out.mi$, s, n, escontext) < 0) {
          return;
        }
        if (IS_SUFFIX_THth(n.suffix)) {
          if (s[0].$i8(0)) {
            s[0] = s[0].$add(pg_mblen_cstr(s[0]));
          }
          if (s[0].$i8(0)) {
            s[0] = s[0].$add(pg_mblen_cstr(s[0]));
          }
        }
        break;
      case DCH_SS:
        if (from_char_parse_int(out.ss$, s, n, escontext) < 0) {
          return;
        }
        if (IS_SUFFIX_THth(n.suffix)) {
          if (s[0].$i8(0)) {
            s[0] = s[0].$add(pg_mblen_cstr(s[0]));
          }
          if (s[0].$i8(0)) {
            s[0] = s[0].$add(pg_mblen_cstr(s[0]));
          }
        }
        break;
      case DCH_MS: // millisecond
        len = from_char_parse_int_len(out.ms$, s, 3, n, escontext);
        if (len < 0) {
          return;
        }
        // 25 is 0.25 and 250 is 0.25 too; 025 is 0.025 and not 0.25
        out.ms = out.ms * (len === 1 ? 100 : len === 2 ? 10 : 1);
        if (IS_SUFFIX_THth(n.suffix)) {
          if (s[0].$i8(0)) {
            s[0] = s[0].$add(pg_mblen_cstr(s[0]));
          }
          if (s[0].$i8(0)) {
            s[0] = s[0].$add(pg_mblen_cstr(s[0]));
          }
        }
        break;
      case DCH_FF1:
      case DCH_FF2:
      case DCH_FF3:
      case DCH_FF4:
      case DCH_FF5:
      case DCH_FF6:
        out.ff = n.key.id - DCH_FF1 + 1;
      case DCH_US: // microsecond
        len = from_char_parse_int_len(out.us$, s, n.key.id === DCH_US ? 6 : out.ff, n, escontext);
        if (len < 0) {
          return;
        }
        out.us = out.us * (len === 1 ? 100000 : len === 2 ? 10000 : len === 3 ? 1000 : len === 4 ? 100 : len === 5 ? 10 : 1);
        if (IS_SUFFIX_THth(n.suffix)) {
          if (s[0].$i8(0)) {
            s[0] = s[0].$add(pg_mblen_cstr(s[0]));
          }
          if (s[0].$i8(0)) {
            s[0] = s[0].$add(pg_mblen_cstr(s[0]));
          }
        }
        break;
      case DCH_SSSS:
        if (from_char_parse_int(out.ssss$, s, n, escontext) < 0) {
          return;
        }
        if (IS_SUFFIX_THth(n.suffix)) {
          if (s[0].$i8(0)) {
            s[0] = s[0].$add(pg_mblen_cstr(s[0]));
          }
          if (s[0].$i8(0)) {
            s[0] = s[0].$add(pg_mblen_cstr(s[0]));
          }
        }
        break;
      case DCH_tz:
      case DCH_TZ:
        {
          let tzlen: number = 0;
          tzlen = DecodeTimezoneAbbrevPrefix(s[0], out.gmtoffset$, out.tzp$);
          if (tzlen > 0) {
            out.has_tz = true;
            // we only need the zone abbrev for DYNTZ case
            if (out.tzp) {
              out.abbrev = pnstrdup(s[0], tzlen);
            }
            out.tzsign = 0; // drop any earlier TZH/TZM info
            s[0] = s[0].$add(tzlen);
            break;
          } else if (__ctype_b_loc()[0][s[0].$i8(0) & 0xff] & _ISalpha) {
            // It doesn't match any abbreviation, but it starts
            // with a letter.  OF format certainly won't succeed;
            // assume it's a misspelled abbreviation and complain
            // accordingly.
            errsave(escontext, $c, 3478, 'DCH_from_char')?.(errcode(117440642), errmsg("invalid value \"%s\" for \"%s\"", s[0], n.key.name), errdetail("Time zone abbreviation is not recognized."));
            return;
          }
          // otherwise parse it like OF
        }
      case DCH_OF:
        // OF is equivalent to TZH or TZH:TZM
        // see TZH comments below
        if (s[0].$i8(0) === 43 /* '+' */ || s[0].$i8(0) === 45 /* '-' */ || s[0].$i8(0) === 32 /* ' ' */) {
          out.tzsign = s[0].$i8(0) === 45 /* '-' */ ? -1 : 1;
          s[0] = s[0].$add(1);
        } else {
          if (extra_skip > 0 && s[0].$add(-1).$i8(0) === 45 /* '-' */) {
            out.tzsign = -1;
          } else {
            out.tzsign = 1;
          }
        }
        if (from_char_parse_int_len(out.tzh$, s, 2, n, escontext) < 0) {
          return;
        }
        if (s[0].$i8(0) === 58 /* ':' */) {
          s[0] = s[0].$add(1);
          if (from_char_parse_int_len(out.tzm$, s, 2, n, escontext) < 0) {
            return;
          }
        }
        break;
      case DCH_TZH:
        // Value of TZH might be negative.  And the issue is that we
        // might swallow minus sign as the separator.  So, if we have
        // skipped more characters than specified in the format
        // string, then we consider prepending last skipped minus to
        // TZH.
        if (s[0].$i8(0) === 43 /* '+' */ || s[0].$i8(0) === 45 /* '-' */ || s[0].$i8(0) === 32 /* ' ' */) {
          out.tzsign = s[0].$i8(0) === 45 /* '-' */ ? -1 : 1;
          s[0] = s[0].$add(1);
        } else {
          if (extra_skip > 0 && s[0].$add(-1).$i8(0) === 45 /* '-' */) {
            out.tzsign = -1;
          } else {
            out.tzsign = 1;
          }
        }
        if (from_char_parse_int_len(out.tzh$, s, 2, n, escontext) < 0) {
          return;
        }
        break;
      case DCH_TZM:
        // assign positive timezone sign if TZH was not seen before
        if (out.tzsign === 0) {
          out.tzsign = 1;
        }
        if (from_char_parse_int_len(out.tzm$, s, 2, n, escontext) < 0) {
          return;
        }
        break;
      case DCH_A_D:
      case DCH_B_C:
      case DCH_a_d:
      case DCH_b_c:
        if (!from_char_seq_search(value, s, adbc_strings_long, null, InvalidOid, n, escontext)) {
          return;
        }
        if (!from_char_set_int(out.bc$, value[0] % 2, n, escontext)) {
          return;
        }
        break;
      case DCH_AD:
      case DCH_BC:
      case DCH_ad:
      case DCH_bc:
        if (!from_char_seq_search(value, s, adbc_strings, null, InvalidOid, n, escontext)) {
          return;
        }
        if (!from_char_set_int(out.bc$, value[0] % 2, n, escontext)) {
          return;
        }
        break;
      case DCH_MONTH:
      case DCH_Month:
      case DCH_month:
        if (!from_char_seq_search(value, s, months_full, IS_SUFFIX_TM(n.suffix) ? localized_full_months : null, collid, n, escontext)) {
          return;
        }
        if (!from_char_set_int(out.mm$, value[0] + 1, n, escontext)) {
          return;
        }
        break;
      case DCH_MON:
      case DCH_Mon:
      case DCH_mon:
        if (!from_char_seq_search(value, s, months, IS_SUFFIX_TM(n.suffix) ? localized_abbrev_months : null, collid, n, escontext)) {
          return;
        }
        if (!from_char_set_int(out.mm$, value[0] + 1, n, escontext)) {
          return;
        }
        break;
      case DCH_MM:
        if (from_char_parse_int(out.mm$, s, n, escontext) < 0) {
          return;
        }
        if (IS_SUFFIX_THth(n.suffix)) {
          if (s[0].$i8(0)) {
            s[0] = s[0].$add(pg_mblen_cstr(s[0]));
          }
          if (s[0].$i8(0)) {
            s[0] = s[0].$add(pg_mblen_cstr(s[0]));
          }
        }
        break;
      case DCH_DAY:
      case DCH_Day:
      case DCH_day:
        if (!from_char_seq_search(value, s, days, IS_SUFFIX_TM(n.suffix) ? localized_full_days : null, collid, n, escontext)) {
          return;
        }
        if (!from_char_set_int(out.d$, value[0], n, escontext)) {
          return;
        }
        out.d++;
        break;
      case DCH_DY:
      case DCH_Dy:
      case DCH_dy:
        if (!from_char_seq_search(value, s, days_short, IS_SUFFIX_TM(n.suffix) ? localized_abbrev_days : null, collid, n, escontext)) {
          return;
        }
        if (!from_char_set_int(out.d$, value[0], n, escontext)) {
          return;
        }
        out.d++;
        break;
      case DCH_DDD:
        if (from_char_parse_int(out.ddd$, s, n, escontext) < 0) {
          return;
        }
        if (IS_SUFFIX_THth(n.suffix)) {
          if (s[0].$i8(0)) {
            s[0] = s[0].$add(pg_mblen_cstr(s[0]));
          }
          if (s[0].$i8(0)) {
            s[0] = s[0].$add(pg_mblen_cstr(s[0]));
          }
        }
        break;
      case DCH_IDDD:
        if (from_char_parse_int_len(out.ddd$, s, 3, n, escontext) < 0) {
          return;
        }
        if (IS_SUFFIX_THth(n.suffix)) {
          if (s[0].$i8(0)) {
            s[0] = s[0].$add(pg_mblen_cstr(s[0]));
          }
          if (s[0].$i8(0)) {
            s[0] = s[0].$add(pg_mblen_cstr(s[0]));
          }
        }
        break;
      case DCH_DD:
        if (from_char_parse_int(out.dd$, s, n, escontext) < 0) {
          return;
        }
        if (IS_SUFFIX_THth(n.suffix)) {
          if (s[0].$i8(0)) {
            s[0] = s[0].$add(pg_mblen_cstr(s[0]));
          }
          if (s[0].$i8(0)) {
            s[0] = s[0].$add(pg_mblen_cstr(s[0]));
          }
        }
        break;
      case DCH_D:
        if (from_char_parse_int(out.d$, s, n, escontext) < 0) {
          return;
        }
        if (IS_SUFFIX_THth(n.suffix)) {
          if (s[0].$i8(0)) {
            s[0] = s[0].$add(pg_mblen_cstr(s[0]));
          }
          if (s[0].$i8(0)) {
            s[0] = s[0].$add(pg_mblen_cstr(s[0]));
          }
        }
        break;
      case DCH_ID:
        if (from_char_parse_int_len(out.d$, s, 1, n, escontext) < 0) {
          return;
        }
        // Shift numbering to match Gregorian where Sunday = 1
        if (++out.d > 7) {
          out.d = 1;
        }
        if (IS_SUFFIX_THth(n.suffix)) {
          if (s[0].$i8(0)) {
            s[0] = s[0].$add(pg_mblen_cstr(s[0]));
          }
          if (s[0].$i8(0)) {
            s[0] = s[0].$add(pg_mblen_cstr(s[0]));
          }
        }
        break;
      case DCH_WW:
      case DCH_IW:
        if (from_char_parse_int(out.ww$, s, n, escontext) < 0) {
          return;
        }
        if (IS_SUFFIX_THth(n.suffix)) {
          if (s[0].$i8(0)) {
            s[0] = s[0].$add(pg_mblen_cstr(s[0]));
          }
          if (s[0].$i8(0)) {
            s[0] = s[0].$add(pg_mblen_cstr(s[0]));
          }
        }
        break;
      case DCH_Q:
        // We ignore 'Q' when converting to date because it is unclear
        // which date in the quarter to use, and some people specify
        // both quarter and month, so if it was honored it might
        // conflict with the supplied month. That is also why we don't
        // throw an error.
        //
        // We still parse the source string for an integer, but it
        // isn't stored anywhere in 'out'.
        if (from_char_parse_int(null, s, n, escontext) < 0) {
          return;
        }
        if (IS_SUFFIX_THth(n.suffix)) {
          if (s[0].$i8(0)) {
            s[0] = s[0].$add(pg_mblen_cstr(s[0]));
          }
          if (s[0].$i8(0)) {
            s[0] = s[0].$add(pg_mblen_cstr(s[0]));
          }
        }
        break;
      case DCH_CC:
        if (from_char_parse_int(out.cc$, s, n, escontext) < 0) {
          return;
        }
        if (IS_SUFFIX_THth(n.suffix)) {
          if (s[0].$i8(0)) {
            s[0] = s[0].$add(pg_mblen_cstr(s[0]));
          }
          if (s[0].$i8(0)) {
            s[0] = s[0].$add(pg_mblen_cstr(s[0]));
          }
        }
        break;
      case DCH_Y_YYY:
        {
          let matched: number = 0;
          const years = [0];
          const millennia = [0];
          const nch = [0];
          matched = sscanf(s[0], "%d,%03d%n", millennia, years, nch);
          if (matched < 2) {
            errsave(escontext, $c, 3680, 'DCH_from_char')?.(errcode(117440642), errmsg("invalid value \"%s\" for \"%s\"", s[0], "Y,YYY"));
            return;
          }
          // years += (millennia * 1000);
          if (($n = millennia[0] * 1000) !== (millennia[0] = $n | 0) || ($n = years[0] + millennia[0]) !== (years[0] = $n | 0)) {
            errsave(escontext, $c, 3687, 'DCH_from_char')?.(errcode(134217858), errmsg("value for \"%s\" in source string is out of range", "Y,YYY"));
            return;
          }
          if (!from_char_set_int(out.year$, years[0], n, escontext)) {
            return;
          }
          out.yysz = 4;
          s[0] = s[0].$add(nch[0]);
          if (IS_SUFFIX_THth(n.suffix)) {
            if (s[0].$i8(0)) {
              s[0] = s[0].$add(pg_mblen_cstr(s[0]));
            }
            if (s[0].$i8(0)) {
              s[0] = s[0].$add(pg_mblen_cstr(s[0]));
            }
          }
        }
        break;
      case DCH_YYYY:
      case DCH_IYYY:
        if (from_char_parse_int(out.year$, s, n, escontext) < 0) {
          return;
        }
        out.yysz = 4;
        if (IS_SUFFIX_THth(n.suffix)) {
          if (s[0].$i8(0)) {
            s[0] = s[0].$add(pg_mblen_cstr(s[0]));
          }
          if (s[0].$i8(0)) {
            s[0] = s[0].$add(pg_mblen_cstr(s[0]));
          }
        }
        break;
      case DCH_YYY:
      case DCH_IYY:
        len = from_char_parse_int(out.year$, s, n, escontext);
        if (len < 0) {
          return;
        }
        if (len < 4) {
          out.year = adjust_partial_year_to_2020(out.year);
        }
        out.yysz = 3;
        if (IS_SUFFIX_THth(n.suffix)) {
          if (s[0].$i8(0)) {
            s[0] = s[0].$add(pg_mblen_cstr(s[0]));
          }
          if (s[0].$i8(0)) {
            s[0] = s[0].$add(pg_mblen_cstr(s[0]));
          }
        }
        break;
      case DCH_YY:
      case DCH_IY:
        len = from_char_parse_int(out.year$, s, n, escontext);
        if (len < 0) {
          return;
        }
        if (len < 4) {
          out.year = adjust_partial_year_to_2020(out.year);
        }
        out.yysz = 2;
        if (IS_SUFFIX_THth(n.suffix)) {
          if (s[0].$i8(0)) {
            s[0] = s[0].$add(pg_mblen_cstr(s[0]));
          }
          if (s[0].$i8(0)) {
            s[0] = s[0].$add(pg_mblen_cstr(s[0]));
          }
        }
        break;
      case DCH_Y:
      case DCH_I:
        len = from_char_parse_int(out.year$, s, n, escontext);
        if (len < 0) {
          return;
        }
        if (len < 4) {
          out.year = adjust_partial_year_to_2020(out.year);
        }
        out.yysz = 1;
        if (IS_SUFFIX_THth(n.suffix)) {
          if (s[0].$i8(0)) {
            s[0] = s[0].$add(pg_mblen_cstr(s[0]));
          }
          if (s[0].$i8(0)) {
            s[0] = s[0].$add(pg_mblen_cstr(s[0]));
          }
        }
        break;
      case DCH_RM:
      case DCH_rm:
        if (!from_char_seq_search(value, s, rm_months_lower, null, InvalidOid, n, escontext)) {
          return;
        }
        if (!from_char_set_int(out.mm$, MONTHS_PER_YEAR - value[0], n, escontext)) {
          return;
        }
        break;
      case DCH_W:
        if (from_char_parse_int(out.w$, s, n, escontext) < 0) {
          return;
        }
        if (IS_SUFFIX_THth(n.suffix)) {
          if (s[0].$i8(0)) {
            s[0] = s[0].$add(pg_mblen_cstr(s[0]));
          }
          if (s[0].$i8(0)) {
            s[0] = s[0].$add(pg_mblen_cstr(s[0]));
          }
        }
        break;
      case DCH_J:
        if (from_char_parse_int(out.j$, s, n, escontext) < 0) {
          return;
        }
        if (IS_SUFFIX_THth(n.suffix)) {
          if (s[0].$i8(0)) {
            s[0] = s[0].$add(pg_mblen_cstr(s[0]));
          }
          if (s[0].$i8(0)) {
            s[0] = s[0].$add(pg_mblen_cstr(s[0]));
          }
        }
        break;
    }
    // Ignore all spaces after fields
    if (!fx_mode) {
      extra_skip = 0;
      while (s[0].$i8(0) !== 0 /* \x0 */ && (__ctype_b_loc()[0][s[0].$i8(0) & 0xff] & _ISspace) !== 0) {
        s[0] = s[0].$add(1);
        extra_skip++;
      }
    }
  }
  // Standard parsing mode doesn't allow unmatched format patterns or
  // trailing characters in the input string.
  if (std) {
    if (n.type !== NODE_TYPE_END) {
      errsave(escontext, $c, 3776, 'DCH_from_char')?.(errcode(117440642), errmsg("input string is too short for datetime format"));
      return;
    }
    while (s[0].$i8(0) !== 0 /* \x0 */ && (__ctype_b_loc()[0][s[0].$i8(0) & 0xff] & _ISspace) !== 0) {
      s[0] = s[0].$add(1);
    }
    if (s[0].$i8(0) !== 0 /* \x0 */) {
      errsave(escontext, $c, 3784, 'DCH_from_char')?.(errcode(117440642), errmsg("trailing characters remain in input string after datetime format"));
      return;
    }
  }
}

/**
 * The invariant for DCH cache entry management is that DCHCounter is equal
 * to the maximum age value among the existing entries, and we increment it
 * whenever an access occurs.  If we approach overflow, deal with that by
 * halving all the age values, so that we retain a fairly accurate idea of
 * which entries are oldest.
 */
export function DCH_prevent_counter_overflow(): void {
  if (DCHCounter >= INT_MAX - 1) {
    for (let i: number = 0; i < n_DCHCache; i++) {
      DCHCache[i].age >>= 1;
    }
    DCHCounter >>= 1;
  }
}

/** Get mask of date/time/zone components present in format nodes. */
export function DCH_datetime_type(node: FormatNode): number {
  let flags: number = 0;
  for (let n: FormatNode = node; n.type !== NODE_TYPE_END; n = FormatNode.at(n, 1)) {
    if (n.type !== NODE_TYPE_ACTION) {
      continue;
    }
    switch (n.key.id) {
      case DCH_FX:
        break;
      case DCH_A_M:
      case DCH_P_M:
      case DCH_a_m:
      case DCH_p_m:
      case DCH_AM:
      case DCH_PM:
      case DCH_am:
      case DCH_pm:
      case DCH_HH:
      case DCH_HH12:
      case DCH_HH24:
      case DCH_MI:
      case DCH_SS:
      case DCH_MS: // millisecond
      case DCH_US: // microsecond
      case DCH_FF1:
      case DCH_FF2:
      case DCH_FF3:
      case DCH_FF4:
      case DCH_FF5:
      case DCH_FF6:
      case DCH_SSSS:
        flags |= DCH_TIMED;
        break;
      case DCH_tz:
      case DCH_TZ:
      case DCH_OF:
      case DCH_TZH:
      case DCH_TZM:
        flags |= DCH_ZONED;
        break;
      case DCH_A_D:
      case DCH_B_C:
      case DCH_a_d:
      case DCH_b_c:
      case DCH_AD:
      case DCH_BC:
      case DCH_ad:
      case DCH_bc:
      case DCH_MONTH:
      case DCH_Month:
      case DCH_month:
      case DCH_MON:
      case DCH_Mon:
      case DCH_mon:
      case DCH_MM:
      case DCH_DAY:
      case DCH_Day:
      case DCH_day:
      case DCH_DY:
      case DCH_Dy:
      case DCH_dy:
      case DCH_DDD:
      case DCH_IDDD:
      case DCH_DD:
      case DCH_D:
      case DCH_ID:
      case DCH_WW:
      case DCH_Q:
      case DCH_CC:
      case DCH_Y_YYY:
      case DCH_YYYY:
      case DCH_IYYY:
      case DCH_YYY:
      case DCH_IYY:
      case DCH_YY:
      case DCH_IY:
      case DCH_Y:
      case DCH_I:
      case DCH_RM:
      case DCH_rm:
      case DCH_W:
      case DCH_J:
        flags |= DCH_DATED;
        break;
    }
  }
  return flags;
}

/** select a DCHCacheEntry to hold the given format picture */
export function DCH_cache_getnew(str: Ptr, std: boolean): DCHCacheEntry {
  let ent: DCHCacheEntry = null;
  // Ensure we can advance DCHCounter below
  DCH_prevent_counter_overflow();
  // If cache is full, remove oldest entry (or recycle first not-valid one)
  if (n_DCHCache >= DCH_CACHE_ENTRIES) {
    let old: DCHCacheEntry = DCHCache[0];
    if (old.valid) {
      for (let i: number = 1; i < DCH_CACHE_ENTRIES; i++) {
        ent = DCHCache[i];
        if (!ent.valid) {
          old = ent;
          break;
        }
        if (ent.age < old.age) {
          old = ent;
        }
      }
    }
    old.valid = false;
    strlcpy(old.str, str, DCH_CACHE_SIZE + 1);
    old.age = ++DCHCounter;
    // caller is expected to fill format, then set valid
    return old;
  } else {
    DCHCache[n_DCHCache] = ent = new DCHCacheEntry();
    ent.valid = false;
    strlcpy(ent.str, str, DCH_CACHE_SIZE + 1);
    ent.std = std;
    ent.age = ++DCHCounter;
    // caller is expected to fill format, then set valid
    ++n_DCHCache;
    return ent;
  }
}

/** look for an existing DCHCacheEntry matching the given format picture */
export function DCH_cache_search(str: Ptr, std: boolean): DCHCacheEntry {
  // Ensure we can advance DCHCounter below
  DCH_prevent_counter_overflow();
  for (let i: number = 0; i < n_DCHCache; i++) {
    const ent: DCHCacheEntry = DCHCache[i];
    if (ent.valid && strcmp(ent.str, str) === 0 && ent.std === std) {
      ent.age = ++DCHCounter;
      return ent;
    }
  }
  return null;
}

/** Find or create a DCHCacheEntry for the given format picture */
export function DCH_cache_fetch(str: Ptr, std: boolean): DCHCacheEntry {
  let ent: DCHCacheEntry = null;
  if ((ent = DCH_cache_search(str, std)) === null) {
    // Not in the cache, must run parser and save a new format-picture to
    // the cache.  Do not mark the cache entry valid until parsing
    // succeeds.
    ent = DCH_cache_getnew(str, std);
    parse_format(firstOf(ent.format), str, firstOf(DCH_keywords), firstOf(DCH_suff), DCH_index, (DCH_FLAG | (std ? STD_FLAG : 0)) >>> 0, null);
    ent.valid = true;
  }
  return ent;
}

/**
 * Format a date/time or interval into a string according to fmt.
 * We parse fmt into a list of FormatNodes.  This is then passed to DCH_to_char
 * for formatting.
 */
export function datetime_to_char_body(tmtc: TmToChar, fmt: Ptr, is_interval: boolean, collid: Oid): Ptr {
  let format: FormatNode = null;
  let fmt_str: Ptr = null;
  let result: Ptr = null;
  let incache: boolean = false;
  let fmt_len: number = 0;
  let res: Ptr = null;
  // Convert fmt to C string
  fmt_str = text_to_cstring(fmt);
  fmt_len = strlen(fmt_str);
  // Allocate workspace for result as C string
  result = palloc(mul_size(fmt_len, DCH_MAX_ITEM_SIZ) + 1);
  result.$m.i8[result.$o] = 0 /* \x0 */;
  if (fmt_len > DCH_CACHE_SIZE) {
    // Allocate new memory if format picture is bigger than static cache
    // and do not use cache (call parser always)
    incache = false;
    format = allocObjs(FormatNode, fmt_len + 1);
    parse_format(format, fmt_str, firstOf(DCH_keywords), firstOf(DCH_suff), DCH_index, DCH_FLAG, null);
  } else {
    // Use cache buffers
    const ent: DCHCacheEntry = DCH_cache_fetch(fmt_str, false);
    incache = true;
    format = firstOf(ent.format);
  }
  // The real work is here
  DCH_to_char(format, is_interval, tmtc, result, collid);
  if (!incache) {
    pfree(format);
  }
  pfree(fmt_str);
  // convert C-string result to TEXT format
  res = cstring_to_text(result);
  pfree(result);
  return res;
}

// Public routines

/** TIMESTAMP to_char() */
export function timestamp_to_char(fcinfo: FunctionCallInfoBaseData): Datum {
  const dt: Timestamp = DatumGetTimestamp(fcinfo.args[0].value);
  const fmt: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let res: Ptr = null;
  let tm: fmt_tm = null;
  let thisdate: number = 0;
  if (VARSIZE_ANY_EXHDR(fmt) <= 0 || (dt === -9223372036854775808n || dt === 9223372036854775807n)) {
    fcinfo.isnull = true;
    return 0;
  }
  const tmtc = new TmToChar();
  tmtc.tm_mday = tmtc.tm_mon = 1;
  tmtc.fsec = 0;
  tmtc.tzn = null;
  tm = tmtc;
  const tt = new pg_tm();
  if (timestamp2tm(dt, null, tt, tmtc.fsec$, null, null) !== 0) {
    throw ereport(21, $c, 4101, 'timestamp_to_char')(errcode(134217858), errmsg("timestamp out of range"));
  }
  // calculate wday and yday, because timestamp2tm doesn't
  thisdate = date2j(tt.tm_year, tt.tm_mon, tt.tm_mday);
  tt.tm_wday = (thisdate + 1) % 7;
  tt.tm_yday = thisdate - date2j(tt.tm_year, 1, 1) + 1;
  tm.tm_sec = tt.tm_sec;
  tm.tm_min = tt.tm_min;
  tm.tm_hour = BigInt(tt.tm_hour);
  tm.tm_mday = tt.tm_mday;
  tm.tm_mon = tt.tm_mon;
  tm.tm_year = tt.tm_year;
  tm.tm_wday = tt.tm_wday;
  tm.tm_yday = tt.tm_yday;
  tm.tm_gmtoff = tt.tm_gmtoff;
  if ((res = datetime_to_char_body(tmtc, fmt, false, fcinfo.fncollation)) === null) {
    fcinfo.isnull = true;
    return 0;
  }
  return res ?? 0;
}

export function timestamptz_to_char(fcinfo: FunctionCallInfoBaseData): Datum {
  const dt: TimestampTz = DatumGetTimestamp(fcinfo.args[0].value);
  const fmt: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let res: Ptr = null;
  const tz = [0];
  let tm: fmt_tm = null;
  let thisdate: number = 0;
  if (VARSIZE_ANY_EXHDR(fmt) <= 0 || (dt === -9223372036854775808n || dt === 9223372036854775807n)) {
    fcinfo.isnull = true;
    return 0;
  }
  const tmtc = new TmToChar();
  tmtc.tm_mday = tmtc.tm_mon = 1;
  tmtc.fsec = 0;
  tmtc.tzn = null;
  tm = tmtc;
  const tt = new pg_tm();
  if (timestamp2tm(dt, tz, tt, tmtc.fsec$, tmtc.tzn$, null) !== 0) {
    throw ereport(21, $c, 4137, 'timestamptz_to_char')(errcode(134217858), errmsg("timestamp out of range"));
  }
  // calculate wday and yday, because timestamp2tm doesn't
  thisdate = date2j(tt.tm_year, tt.tm_mon, tt.tm_mday);
  tt.tm_wday = (thisdate + 1) % 7;
  tt.tm_yday = thisdate - date2j(tt.tm_year, 1, 1) + 1;
  tm.tm_sec = tt.tm_sec;
  tm.tm_min = tt.tm_min;
  tm.tm_hour = BigInt(tt.tm_hour);
  tm.tm_mday = tt.tm_mday;
  tm.tm_mon = tt.tm_mon;
  tm.tm_year = tt.tm_year;
  tm.tm_wday = tt.tm_wday;
  tm.tm_yday = tt.tm_yday;
  tm.tm_gmtoff = tt.tm_gmtoff;
  if ((res = datetime_to_char_body(tmtc, fmt, false, fcinfo.fncollation)) === null) {
    fcinfo.isnull = true;
    return 0;
  }
  return res ?? 0;
}

/** INTERVAL to_char() */
export function interval_to_char(fcinfo: FunctionCallInfoBaseData): Datum {
  const it: Interval = DatumGetIntervalP(fcinfo.args[0].value);
  const fmt: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let res: Ptr = null;
  let tm: fmt_tm = null;
  const tt = new pg_itm();
  const itm: pg_itm = tt;
  if (VARSIZE_ANY_EXHDR(fmt) <= 0 || (it.month === -2147483648 && it.day === -2147483648 && it.time === -9223372036854775808n || it.month === 2147483647 && it.day === 2147483647 && it.time === 9223372036854775807n)) {
    fcinfo.isnull = true;
    return 0;
  }
  const tmtc = new TmToChar();
  tmtc.tm_mday = tmtc.tm_mon = 1;
  tmtc.fsec = 0;
  tmtc.tzn = null;
  tm = tmtc;
  interval2itm(setPlain(Interval.alloc(), it, 16), itm);
  tmtc.fsec = itm.tm_usec;
  tm.tm_sec = itm.tm_sec;
  tm.tm_min = itm.tm_min;
  tm.tm_hour = itm.tm_hour;
  tm.tm_mday = itm.tm_mday;
  tm.tm_mon = itm.tm_mon;
  tm.tm_year = itm.tm_year;
  // wday is meaningless, yday approximates the total span in days
  tm.tm_yday = (tm.tm_year * MONTHS_PER_YEAR + tm.tm_mon) * DAYS_PER_MONTH + tm.tm_mday;
  if ((res = datetime_to_char_body(tmtc, fmt, true, fcinfo.fncollation)) === null) {
    fcinfo.isnull = true;
    return 0;
  }
  return res ?? 0;
}

/**
 * TO_TIMESTAMP()
 *
 * Make Timestamp from date_str which is formatted at argument 'fmt'
 * ( to_timestamp is reverse to_char() )
 */
export function to_timestamp(fcinfo: FunctionCallInfoBaseData): Datum {
  const date_txt: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const fmt: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const collid: Oid = fcinfo.fncollation;
  const result = [0n];
  const tz = [0];
  const fsec = [0];
  const fprec = [0];
  const ftz = new fmt_tz();
  const tm = new pg_tm();
  do_to_timestamp(date_txt, fmt, collid, false, tm, fsec, ftz, fprec, null, null);
  // Use the specified time zone, if any.
  if (ftz.has_tz) {
    tz[0] = ftz.gmtoffset;
  } else {
    tz[0] = DetermineTimeZoneOffset(tm, session_timezone);
  }
  if (tm2timestamp(tm, fsec[0], tz, result) !== 0) {
    throw ereport(21, $c, 4222, 'to_timestamp')(errcode(134217858), errmsg("timestamp out of range"));
  }
  // Use the specified fractional precision, if any.
  if (fprec[0]) {
    AdjustTimestampForTypmod(result, fprec[0], null);
  }
  return TimestampGetDatum(result[0]);
}

/**
 * TO_DATE
 * Make Date from date_str which is formatted at argument 'fmt'
 */
export function to_date(fcinfo: FunctionCallInfoBaseData): Datum {
  const date_txt: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const fmt: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const collid: Oid = fcinfo.fncollation;
  let result: DateADT = 0;
  const fsec = [0];
  const ftz = new fmt_tz();
  const tm = new pg_tm();
  do_to_timestamp(date_txt, fmt, collid, false, tm, fsec, ftz, null, null, null);
  // Prevent overflow in Julian-day routines
  if (!((tm.tm_year > -4713 || tm.tm_year === -4713 && tm.tm_mon >= 11) && (tm.tm_year < 5874898 || tm.tm_year === 5874898 && tm.tm_mon < 6))) {
    throw ereport(21, $c, 4253, 'to_date')(errcode(134217858), errmsg("date out of range: \"%s\"", text_to_cstring(date_txt)));
  }
  result = date2j(tm.tm_year, tm.tm_mon, tm.tm_mday) - POSTGRES_EPOCH_JDATE;
  // Now check for just-out-of-range dates
  if (!(-2451545 <= result && result < 2145031949)) {
    throw ereport(21, $c, 4261, 'to_date')(errcode(134217858), errmsg("date out of range: \"%s\"", text_to_cstring(date_txt)));
  }
  return DateADTGetDatum(result);
}

/**
 * Convert the 'date_txt' input to a datetime type using argument 'fmt'
 * as a format string.  The collation 'collid' may be used for case-folding
 * rules in some cases.  'strict' specifies standard parsing mode.
 *
 * The actual data type (returned in 'typid', 'typmod') is determined by
 * the presence of date/time/zone components in the format string.
 *
 * When a timezone component is present, the corresponding offset is
 * returned in '*tz'.
 *
 * If escontext points to an ErrorSaveContext, data errors will be reported
 * by filling that struct; the caller must test SOFT_ERROR_OCCURRED() to see
 * whether an error occurred.  Otherwise, errors are thrown.
 */
export function parse_datetime(date_txt: Ptr, fmt: Ptr, collid: Oid, strict: boolean, typid: Arr<Oid>, typmod: Arr<number>, tz: Arr<number>, escontext: Node): Datum {
  const fsec = [0];
  const fprec = [0];
  const flags = [0];
  const ftz = new fmt_tz();
  const tm = new pg_tm();
  if (!do_to_timestamp(date_txt, fmt, collid, strict, tm, fsec, ftz, fprec, flags, escontext)) {
    return 0;
  }
  typmod[0] = fprec[0] ? fprec[0] : -1; // fractional part precision
  if (flags[0] & DCH_DATED) {
    if (flags[0] & DCH_TIMED) {
      if (flags[0] & DCH_ZONED) {
        const result = [0n];
        if (ftz.has_tz) {
          tz[0] = ftz.gmtoffset;
        } else {
          // Time zone is present in format string, but not in input
          // string.  Assuming do_to_timestamp() triggers no error
          // this should be possible only in non-strict case.
          errsave(escontext, $c, 4321, 'parse_datetime')?.(errcode(117440642), errmsg("missing time zone in input string for type timestamptz"));
          return 0;
        }
        if (tm2timestamp(tm, fsec[0], tz, result) !== 0) {
          errsave(escontext, $c, 4327, 'parse_datetime')?.(errcode(134217858), errmsg("timestamptz out of range"));
          return 0;
        }
        AdjustTimestampForTypmod(result, typmod[0], escontext);
        typid[0] = TIMESTAMPTZOID;
        return TimestampTzGetDatum(result[0]);
      } else {
        const result = [0n];
        if (tm2timestamp(tm, fsec[0], null, result) !== 0) {
          errsave(escontext, $c, 4341, 'parse_datetime')?.(errcode(134217858), errmsg("timestamp out of range"));
          return 0;
        }
        AdjustTimestampForTypmod(result, typmod[0], escontext);
        typid[0] = TIMESTAMPOID;
        return TimestampGetDatum(result[0]);
      }
    } else {
      if (flags[0] & DCH_ZONED) {
        errsave(escontext, $c, 4355, 'parse_datetime')?.(errcode(117440642), errmsg("datetime format is zoned but not timed"));
        return 0;
      } else {
        let result: DateADT = 0;
        // Prevent overflow in Julian-day routines
        if (!((tm.tm_year > -4713 || tm.tm_year === -4713 && tm.tm_mon >= 11) && (tm.tm_year < 5874898 || tm.tm_year === 5874898 && tm.tm_mon < 6))) {
          errsave(escontext, $c, 4365, 'parse_datetime')?.(errcode(134217858), errmsg("date out of range: \"%s\"", text_to_cstring(date_txt)));
          return 0;
        }
        result = date2j(tm.tm_year, tm.tm_mon, tm.tm_mday) - POSTGRES_EPOCH_JDATE;
        // Now check for just-out-of-range dates
        if (!(-2451545 <= result && result < 2145031949)) {
          errsave(escontext, $c, 4374, 'parse_datetime')?.(errcode(134217858), errmsg("date out of range: \"%s\"", text_to_cstring(date_txt)));
          return 0;
        }
        typid[0] = DATEOID;
        return DateADTGetDatum(result);
      }
    }
  } else if (flags[0] & DCH_TIMED) {
    if (flags[0] & DCH_ZONED) {
      const result: TimeTzADT = TimeTzADT.palloc();
      if (ftz.has_tz) {
        tz[0] = ftz.gmtoffset;
      } else {
        // Time zone is present in format string, but not in input
        // string.  Assuming do_to_timestamp() triggers no error this
        // should be possible only in non-strict case.
        errsave(escontext, $c, 4402, 'parse_datetime')?.(errcode(117440642), errmsg("missing time zone in input string for type timetz"));
        return 0;
      }
      if (tm2timetz(tm, fsec[0], tz[0], result) !== 0) {
        errsave(escontext, $c, 4408, 'parse_datetime')?.(errcode(134217858), errmsg("timetz out of range"));
        return 0;
      }
      AdjustTimeForTypmod(refAt(result, 0, "i64"), typmod[0]);
      typid[0] = TIMETZOID;
      return TimeTzADTPGetDatum(result);
    } else {
      const result = [0n];
      if (tm2time(tm, fsec[0], result) !== 0) {
        errsave(escontext, $c, 4422, 'parse_datetime')?.(errcode(134217858), errmsg("time out of range"));
        return 0;
      }
      AdjustTimeForTypmod(result, typmod[0]);
      typid[0] = TIMEOID;
      return TimeADTGetDatum(result[0]);
    }
  } else {
    errsave(escontext, $c, 4434, 'parse_datetime')?.(errcode(117440642), errmsg("datetime format is not dated and not timed"));
    return 0;
  }
}

/**
 * Parses the datetime format string in 'fmt_str' and returns true if it
 * contains a timezone specifier, false if not.
 */
export function datetime_format_has_tz(fmt_str: Ptr): boolean {
  let incache: boolean = false;
  const fmt_len: number = strlen(fmt_str);
  let result: number = 0;
  let format: FormatNode = null;
  if (fmt_len > DCH_CACHE_SIZE) {
    // Allocate new memory if format picture is bigger than static cache
    // and do not use cache (call parser always)
    incache = false;
    format = allocObjs(FormatNode, fmt_len + 1);
    parse_format(format, fmt_str, firstOf(DCH_keywords), firstOf(DCH_suff), DCH_index, DCH_FLAG, null);
  } else {
    // Use cache buffers
    const ent: DCHCacheEntry = DCH_cache_fetch(fmt_str, false);
    incache = true;
    format = firstOf(ent.format);
  }
  result = DCH_datetime_type(format);
  if (!incache) {
    pfree(format);
  }
  return (result & DCH_ZONED) !== 0;
}

/**
 * do_to_timestamp: shared code for to_timestamp and to_date
 *
 * Parse the 'date_txt' according to 'fmt', return results as a struct pg_tm,
 * fractional seconds, struct fmt_tz, and fractional precision.
 *
 * 'collid' identifies the collation to use, if needed.
 * 'std' specifies standard parsing mode.
 *
 * Bit mask of date/time/zone components found in 'fmt' is returned in 'flags',
 * if that is not NULL.
 *
 * Returns true on success, false on failure (if escontext points to an
 * ErrorSaveContext; otherwise errors are thrown).  Note that currently,
 * soft-error behavior is provided for bad data but not bad format.
 *
 * We parse 'fmt' into a list of FormatNodes, which is then passed to
 * DCH_from_char to populate a TmFromChar with the parsed contents of
 * 'date_txt'.
 *
 * The TmFromChar is then analysed and converted into the final results in
 * struct 'tm', 'fsec', struct 'tz', and 'fprec'.
 */
let do_to_timestamp$ysum: Arr<Arr<number>> = [new Int32Array([0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334, 365]), new Int32Array([0, 31, 60, 91, 121, 152, 182, 213, 244, 274, 305, 335, 366])];

export function do_to_timestamp(date_txt: Ptr, fmt: Ptr, collid: Oid, std: boolean, tm: pg_tm, fsec: Arr<fsec_t>, tz: fmt_tz, fprec: Arr<number>, flags: Arr<number>, escontext: Node): boolean {
  let $n: number;
  let format: FormatNode = null;
  let tmfc: TmFromChar;
  let fmt_len: number = 0;
  let date_str: Ptr = null;
  let fmask: number = 0;
  let incache: boolean = false;
  fail: {
    format = null;
    tmfc = struct(TmFromChar, { mode: 0 });
    incache = false;
    date_str = text_to_cstring(date_txt);
    tm.$zero();
    tm.tm_mday = tm.tm_mon = 1;
    fsec[0] = 0;
    tz.has_tz = false;
    if (fprec) {
      fprec[0] = 0;
    }
    if (flags) {
      flags[0] = 0;
    }
    fmask = 0; // bit mask for ValidateDate()
    fmt_len = VARSIZE_ANY_EXHDR(fmt) | 0;
    if (fmt_len) {
      let fmt_str: Ptr = null;
      fmt_str = text_to_cstring(fmt);
      if (fmt_len > DCH_CACHE_SIZE) {
        // Allocate new memory if format picture is bigger than static
        // cache and do not use cache (call parser always)
        format = allocObjs(FormatNode, fmt_len + 1);
        parse_format(format, fmt_str, firstOf(DCH_keywords), firstOf(DCH_suff), DCH_index, (DCH_FLAG | (std ? STD_FLAG : 0)) >>> 0, null);
      } else {
        // Use cache buffers
        const ent: DCHCacheEntry = DCH_cache_fetch(fmt_str, std);
        incache = true;
        format = firstOf(ent.format);
      }
      DCH_from_char(format, date_str, tmfc, collid, std, escontext);
      pfree(fmt_str);
      if (escontext !== null && escontext.type === T_ErrorSaveContext && (escontext as any as ErrorSaveContext).error_occurred) {
        break fail;
      }
      if (flags) {
        flags[0] = DCH_datetime_type(format) >>> 0;
      }
      if (!incache) {
        pfree(format);
        format = null;
      }
    }
    // Convert to_date/to_timestamp input fields to standard 'tm'
    if (tmfc.ssss) {
      let x: number = tmfc.ssss;
      tm.tm_hour = Math.trunc(x / SECS_PER_HOUR);
      x = x % SECS_PER_HOUR;
      tm.tm_min = Math.trunc(x / SECS_PER_MINUTE);
      x = x % SECS_PER_MINUTE;
      tm.tm_sec = x;
    }
    if (tmfc.ss) {
      tm.tm_sec = tmfc.ss;
    }
    if (tmfc.mi) {
      tm.tm_min = tmfc.mi;
    }
    if (tmfc.hh) {
      tm.tm_hour = tmfc.hh;
    }
    if (tmfc.clock_12_hour) {
      if (tm.tm_hour < 1 || tm.tm_hour > Math.trunc(HOURS_PER_DAY / 2)) {
        errsave(escontext, $c, 4610, 'do_to_timestamp')?.(errcode(117440642), errmsg("hour \"%d\" is invalid for the 12-hour clock", tm.tm_hour), errhint("Use the 24-hour clock, or give an hour between 1 and 12."));
        break fail;
      }
      if (tmfc.pm !== 0 && tm.tm_hour < Math.trunc(HOURS_PER_DAY / 2)) {
        tm.tm_hour += Math.trunc(HOURS_PER_DAY / 2);
      } else if (tmfc.pm === 0 && tm.tm_hour === Math.trunc(HOURS_PER_DAY / 2)) {
        tm.tm_hour = 0;
      }
    }
    if (tmfc.year) {
      // If CC and YY (or Y) are provided, use YY as 2 low-order digits for
      // the year in the given century.  Keep in mind that the 21st century
      // AD runs from 2001-2100, not 2000-2099; 6th century BC runs from
      // 600BC to 501BC.
      if (tmfc.cc !== 0 && tmfc.yysz <= 2) {
        if (tmfc.bc) {
          tmfc.cc = -tmfc.cc;
        }
        tm.tm_year = tmfc.year % 100;
        if (tm.tm_year) {
          let tmp: number = 0;
          if (tmfc.cc >= 0) {
            // tm->tm_year += (tmfc.cc - 1) * 100;
            tmp = tmfc.cc - 1;
            if (($n = tmp * 100) !== (tmp = $n | 0) || ($n = tm.tm_year + tmp) !== (tm.tm_year = $n | 0)) {
              DateTimeParseError(DTERR_FIELD_OVERFLOW, null, text_to_cstring(date_txt), $("timestamp"), escontext);
              break fail;
            }
          } else {
            // tm->tm_year = (tmfc.cc + 1) * 100 - tm->tm_year + 1;
            tmp = tmfc.cc + 1;
            if (($n = tmp * 100) !== (tmp = $n | 0) || ($n = tmp - tm.tm_year) !== (tmp = $n | 0) || ($n = tmp + 1) !== (tm.tm_year = $n | 0)) {
              DateTimeParseError(DTERR_FIELD_OVERFLOW, null, text_to_cstring(date_txt), $("timestamp"), escontext);
              break fail;
            }
          }
        } else {
          // find century year for dates ending in "00"
          tm.tm_year = tmfc.cc * 100 + (tmfc.cc >= 0 ? 0 : 1);
        }
      } else {
        // If a 4-digit year is provided, we use that and ignore CC.
        tm.tm_year = tmfc.year;
        if (tmfc.bc) {
          tm.tm_year = -tm.tm_year;
        }
        // correct for our representation of BC years
        if (tm.tm_year < 0) {
          tm.tm_year++;
        }
      }
      fmask |= 4;
    } else if (tmfc.cc) {
      // use first year of century
      if (tmfc.bc) {
        tmfc.cc = -tmfc.cc;
      }
      if (tmfc.cc >= 0) {
        // +1 because 21st century started in 2001
        // tm->tm_year = (tmfc.cc - 1) * 100 + 1;
        if (($n = (tmfc.cc - 1) * 100) !== (tm.tm_year = $n | 0) || ($n = tm.tm_year + 1) !== (tm.tm_year = $n | 0)) {
          DateTimeParseError(DTERR_FIELD_OVERFLOW, null, text_to_cstring(date_txt), $("timestamp"), escontext);
          break fail;
        }
      } else {
        // +1 because year == 599 is 600 BC
        // tm->tm_year = tmfc.cc * 100 + 1;
        if (($n = tmfc.cc * 100) !== (tm.tm_year = $n | 0) || ($n = tm.tm_year + 1) !== (tm.tm_year = $n | 0)) {
          DateTimeParseError(DTERR_FIELD_OVERFLOW, null, text_to_cstring(date_txt), $("timestamp"), escontext);
          break fail;
        }
      }
      fmask |= 4;
    }
    if (tmfc.j) {
      j2date(tmfc.j, tm.tm_year$, tm.tm_mon$, tm.tm_mday$);
      fmask |= DTK_DATE_M;
    }
    if (tmfc.ww) {
      if (tmfc.mode === FROM_CHAR_DATE_ISOWEEK) {
        // If tmfc.d is not set, then the date is left at the beginning of
        // the ISO week (Monday).
        if (tmfc.d) {
          isoweekdate2date(tmfc.ww, tmfc.d, tm.tm_year$, tm.tm_mon$, tm.tm_mday$);
        } else {
          isoweek2date(tmfc.ww, tm.tm_year$, tm.tm_mon$, tm.tm_mday$);
        }
        fmask |= DTK_DATE_M;
      } else {
        // tmfc.ddd = (tmfc.ww - 1) * 7 + 1;
        if (($n = tmfc.ww - 1) !== (tmfc.ddd = $n | 0) || ($n = tmfc.ddd * 7) !== (tmfc.ddd = $n | 0) || ($n = tmfc.ddd + 1) !== (tmfc.ddd = $n | 0)) {
          DateTimeParseError(DTERR_FIELD_OVERFLOW, null, date_str, $("timestamp"), escontext);
          break fail;
        }
      }
    }
    if (tmfc.w) {
      // tmfc.dd = (tmfc.w - 1) * 7 + 1;
      if (($n = tmfc.w - 1) !== (tmfc.dd = $n | 0) || ($n = tmfc.dd * 7) !== (tmfc.dd = $n | 0) || ($n = tmfc.dd + 1) !== (tmfc.dd = $n | 0)) {
        DateTimeParseError(DTERR_FIELD_OVERFLOW, null, date_str, $("timestamp"), escontext);
        break fail;
      }
    }
    if (tmfc.dd) {
      tm.tm_mday = tmfc.dd;
      fmask |= 8;
    }
    if (tmfc.mm) {
      tm.tm_mon = tmfc.mm;
      fmask |= 2;
    }
    if (tmfc.ddd !== 0 && (tm.tm_mon <= 1 || tm.tm_mday <= 1)) {
      // The month and day field have not been set, so we use the
      // day-of-year field to populate them.  Depending on the date mode,
      // this field may be interpreted as a Gregorian day-of-year, or an ISO
      // week date day-of-year.
      if (tm.tm_year === 0 && tmfc.bc === 0) {
        errsave(escontext, $c, 4788, 'do_to_timestamp')?.(errcode(117440642), errmsg("cannot calculate day of year without year information"));
        break fail;
      }
      if (tmfc.mode === FROM_CHAR_DATE_ISOWEEK) {
        let j0: number = 0; // zeroth day of the ISO year, in Julian
        j0 = isoweek2j(tm.tm_year, 1) - 1;
        j2date(j0 + tmfc.ddd, tm.tm_year$, tm.tm_mon$, tm.tm_mday$);
        fmask |= DTK_DATE_M;
      } else {
        let y: Arr<number> = null;
        let i: number = 0;
        y = do_to_timestamp$ysum[+(tm.tm_year % 4 === 0 && (tm.tm_year % 100 !== 0 || tm.tm_year % 400 === 0))];
        for (i = 1; i <= MONTHS_PER_YEAR; i++) {
          if (tmfc.ddd <= y[i]) {
            break;
          }
        }
        if (tm.tm_mon <= 1) {
          tm.tm_mon = i;
        }
        if (tm.tm_mday <= 1) {
          tm.tm_mday = tmfc.ddd - y[i - 1];
        }
        fmask |= 10;
      }
    }
    if (tmfc.ms) {
      let tmp: number = 0;
      // fsec += tmfc.ms * 1000;
      if (($n = tmfc.ms * 1000) !== (tmp = $n | 0) || pg_add_s32_overflow(fsec[0], tmp, fsec)) {
        DateTimeParseError(DTERR_FIELD_OVERFLOW, null, date_str, $("timestamp"), escontext);
        break fail;
      }
    }
    if (tmfc.us) {
      fsec[0] += tmfc.us;
    }
    if (fprec) {
      fprec[0] = tmfc.ff; // fractional precision, if specified
    }
    // Range-check date fields according to bit mask computed above
    if (fmask !== 0) {
      // We already dealt with AD/BC, so pass isjulian = true
      const dterr: number = ValidateDate(fmask, true, false, false, tm);
      if (dterr !== 0) {
        // Force the error to be DTERR_FIELD_OVERFLOW even if ValidateDate
        // said DTERR_MD_FIELD_OVERFLOW, because we don't want to print an
        // irrelevant hint about datestyle.
        DateTimeParseError(DTERR_FIELD_OVERFLOW, null, date_str, $("timestamp"), escontext);
        break fail;
      }
    }
    // Range-check time fields too
    if (tm.tm_hour < 0 || tm.tm_hour >= HOURS_PER_DAY || tm.tm_min < 0 || tm.tm_min >= MINS_PER_HOUR || tm.tm_sec < 0 || tm.tm_sec >= SECS_PER_MINUTE || fsec[0] < 0 || fsec[0] >= USECS_PER_SEC) {
      DateTimeParseError(DTERR_FIELD_OVERFLOW, null, date_str, $("timestamp"), escontext);
      break fail;
    }
    // If timezone info was present, reduce it to a GMT offset.  (We cannot do
    // this until we've filled all of the tm struct, since the zone's offset
    // might be time-varying.)
    if (tmfc.tzsign) {
      // TZH and/or TZM fields
      if (tmfc.tzh < 0 || tmfc.tzh > MAX_TZDISP_HOUR || tmfc.tzm < 0 || tmfc.tzm >= MINS_PER_HOUR) {
        DateTimeParseError(DTERR_TZDISP_OVERFLOW, null, date_str, $("timestamp"), escontext);
        break fail;
      }
      tz.has_tz = true;
      tz.gmtoffset = (tmfc.tzh * MINS_PER_HOUR + tmfc.tzm) * SECS_PER_MINUTE;
      // note we are flipping the sign convention here
      if (tmfc.tzsign > 0) {
        tz.gmtoffset = -tz.gmtoffset;
      }
    } else if (tmfc.has_tz) {
      // TZ field
      tz.has_tz = true;
      if (tmfc.tzp === null) {
        // fixed-offset abbreviation; flip the sign convention
        tz.gmtoffset = -tmfc.gmtoffset;
      } else {
        // dynamic-offset abbreviation, resolve using specified time
        tz.gmtoffset = DetermineTimeZoneAbbrevOffset(tm, tmfc.abbrev, tmfc.tzp);
      }
    }
    if (format !== null && !incache) {
      pfree(format);
    }
    pfree(date_str);
    return true;
  }
  if (format !== null && !incache) {
    pfree(format);
  }
  pfree(date_str);
  return false;
}

// the NUMBER version part

/**
 * Fill str with character c max times, and add terminating \0.  (So max+1
 * bytes are written altogether!)
 */
export function fill_str(str: Ptr, c: number, max: number): void {
  memset(str, c, max);
  str.$m.i8[str.$o + max] = 0 /* \x0 */;
}

/** This works the same as DCH_prevent_counter_overflow */
export function NUM_prevent_counter_overflow(): void {
  if (NUMCounter >= INT_MAX - 1) {
    for (let i: number = 0; i < n_NUMCache; i++) {
      NUMCache[i].age >>= 1;
    }
    NUMCounter >>= 1;
  }
}

/** select a NUMCacheEntry to hold the given format picture */
export function NUM_cache_getnew(str: Ptr): NUMCacheEntry {
  let ent: NUMCacheEntry = null;
  // Ensure we can advance NUMCounter below
  NUM_prevent_counter_overflow();
  // If cache is full, remove oldest entry (or recycle first not-valid one)
  if (n_NUMCache >= NUM_CACHE_ENTRIES) {
    let old: NUMCacheEntry = NUMCache[0];
    if (old.valid) {
      for (let i: number = 1; i < NUM_CACHE_ENTRIES; i++) {
        ent = NUMCache[i];
        if (!ent.valid) {
          old = ent;
          break;
        }
        if (ent.age < old.age) {
          old = ent;
        }
      }
    }
    old.valid = false;
    strlcpy(old.str, str, NUM_CACHE_SIZE + 1);
    old.age = ++NUMCounter;
    // caller is expected to fill format and Num, then set valid
    return old;
  } else {
    NUMCache[n_NUMCache] = ent = new NUMCacheEntry();
    ent.valid = false;
    strlcpy(ent.str, str, NUM_CACHE_SIZE + 1);
    ent.age = ++NUMCounter;
    // caller is expected to fill format and Num, then set valid
    ++n_NUMCache;
    return ent;
  }
}

/** look for an existing NUMCacheEntry matching the given format picture */
export function NUM_cache_search(str: Ptr): NUMCacheEntry {
  // Ensure we can advance NUMCounter below
  NUM_prevent_counter_overflow();
  for (let i: number = 0; i < n_NUMCache; i++) {
    const ent: NUMCacheEntry = NUMCache[i];
    if (ent.valid && strcmp(ent.str, str) === 0) {
      ent.age = ++NUMCounter;
      return ent;
    }
  }
  return null;
}

/** Find or create a NUMCacheEntry for the given format picture */
export function NUM_cache_fetch(str: Ptr): NUMCacheEntry {
  let ent: NUMCacheEntry = null;
  if ((ent = NUM_cache_search(str)) === null) {
    // Not in the cache, must run parser and save a new format-picture to
    // the cache.  Do not mark the cache entry valid until parsing
    // succeeds.
    ent = NUM_cache_getnew(str);
    ent.Num.$zero();
    parse_format(firstOf(ent.format), str, firstOf(NUM_keywords), null, NUM_index, NUM_FLAG, ent.Num);
    ent.valid = true;
  }
  return ent;
}

/** Cache routine for NUM to_char version */
export function NUM_cache(len: number, Num: NUMDesc, pars_str: Ptr, shouldFree: Arr<boolean>): FormatNode {
  let format: FormatNode = null;
  let str: Ptr = null;
  str = text_to_cstring(pars_str);
  if (len > NUM_CACHE_SIZE) {
    // Allocate new memory if format picture is bigger than static cache
    // and do not use cache (call parser always)
    format = allocObjs(FormatNode, len + 1);
    shouldFree[0] = true;
    Num.$zero();
    parse_format(format, str, firstOf(NUM_keywords), null, NUM_index, NUM_FLAG, Num);
  } else {
    // Use cache buffers
    const ent: NUMCacheEntry = NUM_cache_fetch(str);
    shouldFree[0] = false;
    format = firstOf(ent.format);
    // Copy cache to used struct
    Num.flag = ent.Num.flag;
    Num.lsign = ent.Num.lsign;
    Num.pre = ent.Num.pre;
    Num.post = ent.Num.post;
    Num.pre_lsign_num = ent.Num.pre_lsign_num;
    Num.need_locale = ent.Num.need_locale;
    Num.multi = ent.Num.multi;
    Num.zero_start = ent.Num.zero_start;
    Num.zero_end = ent.Num.zero_end;
  }
  pfree(str);
  return format;
}

/**
 * Convert integer to Roman numerals
 * Result is upper-case and not blank-padded (NUM_processor converts as needed)
 * If input is out-of-range, produce '###############'
 */
export function int_to_roman(number: number): Ptr {
  let len: number = 0;
  let num: number = 0;
  let result: Ptr = null;
  result = palloc(MAX_ROMAN_LEN + 1);
  result.$m.i8[result.$o] = 0 /* \x0 */;
  // This range limit is the same as in Oracle(TM).  The difficulty with
  // handling 4000 or more is that we'd need to use more than 3 "M"'s, and
  // more than 3 of the same digit isn't considered a valid Roman string.
  if (number > 3999 || number < 1) {
    fill_str(result, 35 /* '#' */, MAX_ROMAN_LEN);
    return result;
  }
  const numstr = newBytes(12);
  // Convert to decimal, then examine each digit
  len = pg_snprintf(numstr, 12, "%d", number);
  for (let p$: Mem = memOf(numstr), p = offOf(numstr); p$.i8[p] !== 0 /* \x0 */; p++, --len) {
    num = p$.i8[p] - 49;
    if (num < 0) {
      continue;
    }
    // ignore zeroes
    // switch on current column position
    switch (len) {
      case 4:
        while (num-- >= 0) {
          strcat(result, $("M"));
        }
        break;
      case 3:
        strcat(result, rm100[num]);
        break;
      case 2:
        strcat(result, rm10[num]);
        break;
      case 1:
        strcat(result, rm1[num]);
        break;
    }
  }
  return result;
}

/**
 * Convert a roman numeral (standard form) to an integer.
 * Result is an integer between 1 and 3999.
 * Np->inout_p is advanced past the characters consumed.
 *
 * If input is invalid, return -1.
 */
export function roman_to_int(Np: NUMProc, input_len: number): number {
  let result: number = 0;
  let len: number = 0;
  let repeatCount: number = 1;
  let vCount: number = 0;
  let lCount: number = 0;
  let dCount: number = 0;
  let subtractionEncountered: boolean = false;
  let lastSubtractedValue: number = 0;
  // Skip any leading whitespace.  Perhaps we should limit the amount of
  // space skipped to MAX_ROMAN_LEN, but that seems unnecessarily picky.
  while (!(Np.inout_p.$o >= Np.inout.$add(input_len).$o) && (__ctype_b_loc()[0][Np.inout_p.$i8(0) & 0xff] & _ISspace) !== 0) {
    Np.inout_p = Np.inout_p.$add(1);
  }
  const romanValues = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const romanChars = newBytes(15);
  // Collect and decode valid roman numerals, consuming at most
  // MAX_ROMAN_LEN characters.  We do this in a separate loop to avoid
  // repeated decoding and because the main loop needs to know when it's at
  // the last numeral.
  for (len = 0; len < MAX_ROMAN_LEN && !(Np.inout_p.$o >= Np.inout.$add(input_len).$o); len++) {
    const currChar: number = toInt8(pg_ascii_toupper(Np.inout_p.$i8(0) & 0xff));
    const currValue: number = currChar === 73 /* 'I' */ ? 1 : currChar === 86 /* 'V' */ ? 5 : currChar === 88 /* 'X' */ ? 10 : currChar === 76 /* 'L' */ ? 50 : currChar === 67 /* 'C' */ ? 100 : currChar === 68 /* 'D' */ ? 500 : currChar === 77 /* 'M' */ ? 1000 : 0;
    if (currValue === 0) {
      break;
    }
    // Not a valid roman numeral.
    romanChars.$m.i8[romanChars.$o + len] = currChar;
    romanValues[len] = currValue;
    Np.inout_p = Np.inout_p.$add(1);
  }
  if (len === 0) {
    return -1; // No valid roman numerals.
  }
  // Check for valid combinations and compute the represented value.
  for (let i: number = 0; i < len; i++) {
    const currChar: number = romanChars.$m.i8[romanChars.$o + i];
    const currValue: number = romanValues[i];
    // Ensure no numeral greater than or equal to the subtracted numeral
    // appears after a subtraction.
    if (subtractionEncountered && currValue >= lastSubtractedValue) {
      return -1;
    }
    // V, L, and D should not appear before a larger numeral, nor should
    // they be repeated.
    if (vCount !== 0 && currValue >= 5 || lCount !== 0 && currValue >= 50 || dCount !== 0 && currValue >= 500) {
      return -1;
    }
    if (currChar === 86 /* 'V' */) {
      vCount++;
    } else if (currChar === 76 /* 'L' */) {
      lCount++;
    } else if (currChar === 68 /* 'D' */) {
      dCount++;
    }
    if (i < len - 1) {
      // Compare current numeral to next numeral.
      const nextChar: number = romanChars.$m.i8[romanChars.$o + (i + 1)];
      const nextValue: number = romanValues[i + 1];
      // If the current value is less than the next value, handle
      // subtraction. Verify valid subtractive combinations and update
      // the result accordingly.
      if (currValue < nextValue) {
        if (!(currChar === 73 /* 'I' */ && (nextChar === 86 /* 'V' */ || nextChar === 88 /* 'X' */) || currChar === 88 /* 'X' */ && (nextChar === 76 /* 'L' */ || nextChar === 67 /* 'C' */) || currChar === 67 /* 'C' */ && (nextChar === 68 /* 'D' */ || nextChar === 77 /* 'M' */))) {
          return -1;
        }
        // Reject cases where same numeral is repeated with
        // subtraction (e.g. 'MCCM' or 'DCCCD').
        if (repeatCount > 1) {
          return -1;
        }
        // We are going to skip nextChar, so first make checks needed
        // for V, L, and D.  These are the same as we'd have applied
        // if we reached nextChar without a subtraction.
        if (vCount !== 0 && nextValue >= 5 || lCount !== 0 && nextValue >= 50 || dCount !== 0 && nextValue >= 500) {
          return -1;
        }
        if (nextChar === 86 /* 'V' */) {
          vCount++;
        } else if (nextChar === 76 /* 'L' */) {
          lCount++;
        } else if (nextChar === 68 /* 'D' */) {
          dCount++;
        }
        // Skip the next numeral as it is part of the subtractive
        // combination.
        i++;
        // Update state.
        repeatCount = 1;
        subtractionEncountered = true;
        lastSubtractedValue = currValue;
        result += nextValue - currValue;
      } else {
        // For same numerals, check for repetition.
        if (currChar === nextChar) {
          repeatCount++;
          if (repeatCount > 3) {
            return -1;
          }
        } else {
          repeatCount = 1;
        }
        result += currValue;
      }
    } else {
      // This is the last numeral; just add it to the result.
      result += currValue;
    }
  }
  return result;
}

/** Locale */
export function NUM_prepare_locale(Np: NUMProc): void {
  if (Np.Num.need_locale) {
    let lconv_: lconv = null;
    // Get locales
    lconv_ = PGLC_localeconv();
    // Positive / Negative number sign
    if (lconv_.negative_sign !== null && lconv_.negative_sign.$i8(0) !== 0) {
      Np.L_negative_sign = lconv_.negative_sign;
    } else {
      Np.L_negative_sign = $("-");
    }
    if (lconv_.positive_sign !== null && lconv_.positive_sign.$i8(0) !== 0) {
      Np.L_positive_sign = lconv_.positive_sign;
    } else {
      Np.L_positive_sign = $("+");
    }
    // Number decimal point
    if (lconv_.decimal_point !== null && lconv_.decimal_point.$i8(0) !== 0) {
      Np.decimal = lconv_.decimal_point;
    } else {
      Np.decimal = $(".");
    }
    if ((Np.Num.flag & 4) === 0) {
      Np.decimal = $(".");
    }
    // Number thousands separator
    //
    // Some locales (e.g. broken glibc pt_BR), have a comma for decimal,
    // but "" for thousands_sep, so we set the thousands_sep too.
    // http://archives.postgresql.org/pgsql-hackers/2007-11/msg00772.php
    if (lconv_.thousands_sep !== null && lconv_.thousands_sep.$i8(0) !== 0) {
      Np.L_thousands_sep = lconv_.thousands_sep;
    // Make sure thousands separator doesn't match decimal point symbol.
    } else if (strcmp(Np.decimal, $(",")) !== 0) {
      Np.L_thousands_sep = $(",");
    } else {
      Np.L_thousands_sep = $(".");
    }
    // Currency symbol
    if (lconv_.currency_symbol !== null && lconv_.currency_symbol.$i8(0) !== 0) {
      Np.L_currency_symbol = lconv_.currency_symbol;
    } else {
      Np.L_currency_symbol = $(" ");
    }
  } else {
    // Default values
    Np.L_negative_sign = $("-");
    Np.L_positive_sign = $("+");
    Np.decimal = $(".");
    Np.L_thousands_sep = $(",");
    Np.L_currency_symbol = $(" ");
  }
}

/**
 * Return pointer of last relevant number after decimal point
 * 12.0500 --> last relevant is '5'
 * 12.0000 --> last relevant is '.'
 * If there is no decimal point, return NULL (which will result in same
 * behavior as if FM hadn't been specified).
 */
export function get_last_relevant_decnum(num: Ptr): Ptr {
  let $tmp: Ptr;
  let result: Ptr = null;
  let p$: Mem = memOf($tmp = strchr(num, 46 /* '.' */)), p = offOf($tmp);
  if (p$ === null) {
    return null;
  }
  result = ptrTo(p$, p);
  while (p$.i8[++p]) {
    if (p$.i8[p] !== 48 /* '0' */) {
      result = ptrTo(p$, p);
    }
  }
  return result;
}

/** Number extraction for TO_NUMBER() */
export function NUM_numpart_from_char(Np: NUMProc, id: number, input_len: number): void {
  let isread: boolean = false;
  if (Np.inout_p.$o >= Np.inout.$add(input_len).$o) {
    return;
  }
  if (Np.inout_p.$i8(0) === 32 /* ' ' */) {
    Np.inout_p = Np.inout_p.$add(1);
  }
  if (Np.inout_p.$o >= Np.inout.$add(input_len).$o) {
    return;
  }
  // read sign before number
  if (Np.number.$i8(0) === 32 /* ' ' */ && (id === NUM_0 || id === NUM_9) && Np.read_pre + Np.read_post === 0) {
    // locale sign
    if ((Np.Num.flag & 64) !== 0 && (Np.Num.lsign | 0) === NUM_LSIGN_PRE) {
      let x: number = 0;
      if ((x = strlen(Np.L_negative_sign)) !== 0 && Np.inout_p.$o <= Np.inout.$add(input_len - x).$o && strncmp(Np.inout_p, Np.L_negative_sign, x) === 0) {
        Np.inout_p = Np.inout_p.$add(x);
        Np.number.$put(0, 45 /* '-' */);
      } else if ((x = strlen(Np.L_positive_sign)) !== 0 && Np.inout_p.$o <= Np.inout.$add(input_len - x).$o && strncmp(Np.inout_p, Np.L_positive_sign, x) === 0) {
        Np.inout_p = Np.inout_p.$add(x);
        Np.number.$put(0, 43 /* '+' */);
      }
    } else {
      // simple + - < >
      if (Np.inout_p.$i8(0) === 45 /* '-' */ || (Np.Num.flag & 128) !== 0 && Np.inout_p.$i8(0) === 60 /* '<' */) {
        Np.number.$put(0, 45 /* '-' */); // set -
        Np.inout_p = Np.inout_p.$add(1);
      } else if (Np.inout_p.$i8(0) === 43 /* '+' */) {
        Np.number.$put(0, 43 /* '+' */); // set +
        Np.inout_p = Np.inout_p.$add(1);
      }
    }
  }
  if (Np.inout_p.$o >= Np.inout.$add(input_len).$o) {
    return;
  }
  // read digit or decimal point
  if (__ctype_b_loc()[0][Np.inout_p.$i8(0) & 0xff] & _ISdigit) {
    if (Np.read_dec !== 0 && Np.read_post === Np.Num.post) {
      return;
    }
    Np.number_p.$put(0, Np.inout_p.$i8(0));
    Np.number_p = Np.number_p.$add(1);
    if (Np.read_dec) {
      Np.read_post++;
    } else {
      Np.read_pre++;
    }
    isread = true;
  } else if ((Np.Num.flag & 2) !== 0 && Np.read_dec === 0) {
    // We need not test IS_LDECIMAL(Np->Num) explicitly here, because
    // Np->decimal is always just "." if we don't have a D format token.
    // So we just unconditionally match to Np->decimal.
    const x: number = strlen(Np.decimal);
    if (x !== 0 && Np.inout_p.$o <= Np.inout.$add(input_len - x).$o && strncmp(Np.inout_p, Np.decimal, x) === 0) {
      Np.inout_p = Np.inout_p.$add(x - 1);
      Np.number_p.$put(0, 46 /* '.' */);
      Np.number_p = Np.number_p.$add(1);
      Np.read_dec = 1;
      isread = true;
    }
  }
  if (Np.inout_p.$o >= Np.inout.$add(input_len).$o) {
    return;
  }
  // Read sign behind "last" number
  //
  // We need sign detection because determine exact position of post-sign is
  // difficult:
  //
  // FM9999.9999999S     -> 123.001- 9.9S         -> .5- FM9.999999MI ->
  // 5.01-
  if (Np.number.$i8(0) === 32 /* ' ' */ && Np.read_pre + Np.read_post > 0) {
    // locale sign (NUM_S) is always anchored behind a last number, if: -
    // locale sign expected - last read char was NUM_0/9 or NUM_DEC - and
    // next char is not digit
    if ((Np.Num.flag & 64) !== 0 && isread && Np.inout_p.$add(1).$o < Np.inout.$add(input_len).$o && (__ctype_b_loc()[0][Np.inout_p.$add(1).$i8(0) & 0xff] & _ISdigit) === 0) {
      let x: number = 0;
      const tmp: Ptr = (Np.inout_p = Np.inout_p.$add(1), Np.inout_p.$add(-1));
      if ((x = strlen(Np.L_negative_sign)) !== 0 && Np.inout_p.$o <= Np.inout.$add(input_len - x).$o && strncmp(Np.inout_p, Np.L_negative_sign, x) === 0) {
        Np.inout_p = Np.inout_p.$add(x - 1); // -1 .. NUM_processor() do inout_p++
        Np.number.$put(0, 45 /* '-' */);
      } else if ((x = strlen(Np.L_positive_sign)) !== 0 && Np.inout_p.$o <= Np.inout.$add(input_len - x).$o && strncmp(Np.inout_p, Np.L_positive_sign, x) === 0) {
        Np.inout_p = Np.inout_p.$add(x - 1); // -1 .. NUM_processor() do inout_p++
        Np.number.$put(0, 43 /* '+' */);
      }
      if (Np.number.$i8(0) === 32 /* ' ' */) {
        // no sign read
        Np.inout_p = tmp;
      }
    // try read non-locale sign, which happens only if format is not exact
    // and we cannot determine sign position of MI/PL/SG, an example:
    //
    // FM9.999999MI         -> 5.01-
    //
    // if (.... && IS_LSIGN(Np->Num)==false) prevents read wrong formats
    // like to_number('1 -', '9S') where sign is not anchored to last
    // number.
    } else if (isread === false && (Np.Num.flag & 64) === 0 && ((Np.Num.flag & 512) !== 0 || (Np.Num.flag & 256) !== 0)) {
      // simple + -
      if (Np.inout_p.$i8(0) === 45 /* '-' */ || Np.inout_p.$i8(0) === 43 /* '+' */) {
        // NUM_processor() do inout_p++
        Np.number.$put(0, Np.inout_p.$i8(0));
      }
    }
  }
}

/** Add digit or sign to number-string */
export function NUM_numpart_to_char(Np: NUMProc, id: number): void {
  let end: number = 0;
  if (Np.Num.flag & 1024) {
    return;
  }
  // Note: in this elog() output not set '\0' in 'inout'
  Np.num_in = 0;
  // Write sign if real number will write to output Note: IS_PREDEC_SPACE()
  // handle "9.9" --> " .1"
  if (Np.sign_wrote === 0 && (Np.num_curr >= Np.out_pre_spaces || (Np.Num.flag & 8) !== 0 && Np.Num.zero_start === Np.num_curr) && (((Np.Num.flag & 8) === 0 && samePtr(Np.number, Np.number_p) && Np.number.$i8(0) === 48 /* '0' */ && Np.Num.post !== 0) === false || Np.last_relevant !== null && Np.last_relevant.$i8(0) === 46 /* '.' */)) {
    if (Np.Num.flag & 64) {
      if ((Np.Num.lsign | 0) === NUM_LSIGN_PRE) {
        NUM_add_locale_symbol(Np, Np.sign === 45 /* '-' */ ? Np.L_negative_sign : Np.L_positive_sign);
        Np.sign_wrote = 1;
      }
    } else if (Np.Num.flag & 128) {
      Np.inout_p.$put(0, toInt8(Np.sign === 43 /* '+' */ ? 32 /* ' ' */ : 60 /* '<' */));
      Np.inout_p = Np.inout_p.$add(1);
      Np.sign_wrote = 1;
    } else if (Np.sign === 43 /* '+' */) {
      if ((Np.Num.flag & 32) === 0) {
        Np.inout_p.$put(0, 32 /* ' ' */); // Write +
        Np.inout_p = Np.inout_p.$add(1);
      }
      Np.sign_wrote = 1;
    } else if (Np.sign === 45 /* '-' */) {
      // Write -
      Np.inout_p.$put(0, 45 /* '-' */);
      Np.inout_p = Np.inout_p.$add(1);
      Np.sign_wrote = 1;
    }
  }
  // digits / FM / Zero / Dec. point
  if (id === NUM_9 || id === NUM_0 || id === NUM_D || id === NUM_DEC) {
    if (Np.num_curr < Np.out_pre_spaces && (Np.Num.zero_start > Np.num_curr || (Np.Num.flag & 8) === 0)) {
      // Write blank space
      if ((Np.Num.flag & 32) === 0) {
        Np.inout_p.$put(0, 32 /* ' ' */); // Write ' '
        Np.inout_p = Np.inout_p.$add(1);
      }
    } else if ((Np.Num.flag & 8) !== 0 && Np.num_curr < Np.out_pre_spaces && Np.Num.zero_start <= Np.num_curr) {
      // Write ZERO
      Np.inout_p.$put(0, 48 /* '0' */); // Write '0'
      Np.inout_p = Np.inout_p.$add(1);
      Np.num_in = 1;
    } else {
      // Write Decimal point
      if (Np.number_p.$i8(0) === 46 /* '.' */) {
        if (Np.last_relevant === null || Np.last_relevant.$i8(0) !== 46 /* '.' */) {
          NUM_add_locale_symbol(Np, Np.decimal); // Write DEC/D
        // Ora 'n' -- FM9.9 --> 'n.'
        } else if ((Np.Num.flag & 32) !== 0 && Np.last_relevant !== null && Np.last_relevant.$i8(0) === 46 /* '.' */) {
          NUM_add_locale_symbol(Np, Np.decimal); // Write DEC/D
        }
      } else {
        // Write Digits
        if (Np.last_relevant !== null && Np.number_p.$o > Np.last_relevant.$o && id !== NUM_0) {
        // '0.1' -- 9.9 --> '  .1'
        } else if ((Np.Num.flag & 8) === 0 && samePtr(Np.number, Np.number_p) && Np.number.$i8(0) === 48 /* '0' */ && Np.Num.post !== 0) {
          if ((Np.Num.flag & 32) === 0) {
            Np.inout_p.$put(0, 32 /* ' ' */);
            Np.inout_p = Np.inout_p.$add(1);
          // '0' -- FM9.9 --> '0.'
          } else if (Np.last_relevant !== null && Np.last_relevant.$i8(0) === 46 /* '.' */) {
            Np.inout_p.$put(0, 48 /* '0' */);
            Np.inout_p = Np.inout_p.$add(1);
          }
        } else if (Np.number_p.$i8(0)) {
          Np.inout_p.$put(0, Np.number_p.$i8(0)); // Write DIGIT
          Np.inout_p = Np.inout_p.$add(1);
          Np.num_in = 1;
        }
      }
      // do not advance past end of string
      if (Np.number_p.$i8(0)) {
        Np.number_p = Np.number_p.$add(1);
      }
    }
    end = Np.num_count + (Np.out_pre_spaces ? 1 : 0) + (Np.Num.flag & 2 ? 1 : 0);
    if (Np.last_relevant !== null && samePtr(Np.last_relevant, Np.number_p)) {
      end = Np.num_curr;
    }
    if (Np.num_curr + 1 === end) {
      if (Np.sign_wrote === 1 && (Np.Num.flag & 128) !== 0) {
        Np.inout_p.$put(0, toInt8(Np.sign === 43 /* '+' */ ? 32 /* ' ' */ : 62 /* '>' */));
        Np.inout_p = Np.inout_p.$add(1);
      } else if ((Np.Num.flag & 64) !== 0 && (Np.Num.lsign | 0) === NUM_LSIGN_POST) {
        NUM_add_locale_symbol(Np, Np.sign === 45 /* '-' */ ? Np.L_negative_sign : Np.L_positive_sign);
      }
    }
  }
  ++Np.num_curr;
}

/**
 * Append locale-specific symbol to Np->inout.
 * Note we don't null-terminate the output
 */
export function NUM_add_locale_symbol(Np: NUMProc, pattern: Ptr): void {
  let pattern_len: number = strlen(pattern);
  // Truncate symbol if it's potentially too long
  if (pattern_len > 8) {
    pattern_len = pg_mbcliplen(pattern, pattern_len | 0, NUM_MAX_ITEM_SIZ);
  }
  memcpy(Np.inout_p, pattern, pattern_len);
  Np.inout_p = Np.inout_p.$add(pattern_len);
}

/** Skip over "n" input characters, but only if they aren't numeric data */
export function NUM_eat_non_data_chars(Np: NUMProc, n: number, input_len: number): void {
  const end: Ptr = Np.inout.$add(input_len);
  while (n-- > 0) {
    if (Np.inout_p.$o >= Np.inout.$add(input_len).$o) {
      break;
    }
    // end of input
    if (strchr($("0123456789.,+-"), Np.inout_p.$i8(0)) !== null) {
      break;
    }
    // it's a data character
    Np.inout_p = Np.inout_p.$add(pg_mblen_range(Np.inout_p, end));
  }
}

export function NUM_processor(node: FormatNode, Num: NUMDesc, inout: Ptr, number: Ptr, input_len: number, to_char_out_pre_spaces: number, sign: number, is_to_char: boolean, collid: Oid): Ptr {
  let n: FormatNode = null;
  const _Np = new NUMProc();
  const Np: NUMProc = _Np;
  let pattern: Ptr = null;
  let pattern_len: number = 0;
  Np.$zero();
  Np.Num = Num;
  Np.is_to_char = is_to_char;
  Np.number = number;
  Np.inout = inout;
  Np.last_relevant = null;
  Np.read_post = 0;
  Np.read_pre = 0;
  Np.read_dec = 0;
  if (Np.Num.zero_start) {
    --Np.Num.zero_start;
  }
  if (Np.Num.flag & 16384) {
    if (!Np.is_to_char) {
      throw ereport(21, $c, 5906, 'NUM_processor')(errcode(1088), errmsg("\"EEEE\" not supported for input"));
    }
    return strcpy(inout, number);
  }
  // Sign
  if (is_to_char) {
    Np.sign = sign;
    // MI/PL/SG - write sign itself and not in number
    if ((Np.Num.flag & 512) !== 0 || (Np.Num.flag & 256) !== 0) {
      if ((Np.Num.flag & 512) !== 0 && (Np.Num.flag & 256) === 0) {
        Np.sign_wrote = 0; // need sign
      } else {
        Np.sign_wrote = 1; // needn't sign
      }
    } else {
      if (Np.sign !== 45 /* '-' */) {
        if (Np.Num.flag & 32) {
          Np.Num.flag &= ~NUM_F_BRACKET;
        }
      }
      if (Np.sign === 43 /* '+' */ && (Np.Num.flag & 32) !== 0 && (Np.Num.flag & 64) === 0) {
        Np.sign_wrote = 1; // needn't sign
      } else {
        Np.sign_wrote = 0; // need sign
      }
      if ((Np.Num.lsign | 0) === NUM_LSIGN_PRE && Np.Num.pre === Np.Num.pre_lsign_num) {
        Np.Num.lsign = NUM_LSIGN_POST;
      }
    }
  } else {
    Np.sign = 0;
  }
  // Count
  Np.num_count = Np.Num.post + Np.Num.pre - 1;
  if (is_to_char) {
    Np.out_pre_spaces = to_char_out_pre_spaces;
    if ((Np.Num.flag & 32) !== 0 && (Np.Num.flag & 2) !== 0) {
      Np.last_relevant = get_last_relevant_decnum(Np.number);
      // If any '0' specifiers are present, make sure we don't strip
      // those digits.  But don't advance last_relevant beyond the last
      // character of the Np->number string, which is a hazard if the
      // number got shortened due to precision limitations.
      if (Np.last_relevant !== null && Np.Num.zero_end > Np.out_pre_spaces) {
        let last_zero_pos: number = 0;
        let last_zero: Ptr = null;
        // note that Np->number cannot be zero-length here
        last_zero_pos = strlen(Np.number) - 1;
        last_zero_pos = last_zero_pos < Np.Num.zero_end - Np.out_pre_spaces ? last_zero_pos : Np.Num.zero_end - Np.out_pre_spaces;
        last_zero = Np.number.$add(last_zero_pos);
        if (Np.last_relevant.$o < last_zero.$o) {
          Np.last_relevant = last_zero;
        }
      }
    }
    if (Np.sign_wrote === 0 && Np.out_pre_spaces === 0) {
      ++Np.num_count;
    }
  } else {
    Np.out_pre_spaces = 0;
    Np.number.$put(0, 32 /* ' ' */); // sign space
    Np.number.$add(1).$put(0, 0 /* \x0 */);
  }
  Np.num_in = 0;
  Np.num_curr = 0;
  // Locale
  NUM_prepare_locale(Np);
  // Processor direct cycle
  if (Np.is_to_char) {
    Np.number_p = Np.number;
  } else {
    Np.number_p = Np.number.$add(1); // first char is space for sign
  }
  for (n = node, Np.inout_p = Np.inout; n.type !== NODE_TYPE_END; n = FormatNode.at(n, 1)) {
    if (!Np.is_to_char) {
      // Check at least one byte remains to be scanned.  (In actions
      // below, must use AMOUNT_TEST if we want to read more bytes than
      // that.)
      if (Np.inout_p.$o >= Np.inout.$add(input_len).$o) {
        break;
      }
    }
    // Format pictures actions
    if (n.type === NODE_TYPE_ACTION) {
      // Create/read digit/zero/blank/sign/special-case
      //
      // 'NUM_S' note: The locale sign is anchored to number and we
      // read/write it when we work with first or last number
      // (NUM_0/NUM_9).  This is why NUM_S is missing in switch().
      //
      // Notice the "Np->inout_p++" at the bottom of the loop.  This is
      // why most of the actions advance inout_p one less than you might
      // expect.  In cases where we don't want that increment to happen,
      // a switch case ends with "continue" not "break".
      switch (n.key.id) {
        case NUM_9:
        case NUM_0:
        case NUM_DEC:
        case NUM_D:
          if (Np.is_to_char) {
            NUM_numpart_to_char(Np, n.key.id);
            continue;
            // for()
          } else {
            NUM_numpart_from_char(Np, n.key.id, input_len);
            break;
            // switch() case:
          }
        case NUM_COMMA:
          if (Np.is_to_char) {
            if (Np.num_in === 0) {
              if (Np.Num.flag & 32) {
                continue;
              } else {
                Np.inout_p.$put(0, 32 /* ' ' */);
              }
            } else {
              Np.inout_p.$put(0, 44 /* ',' */);
            }
          } else {
            if (Np.num_in === 0) {
              if (Np.Num.flag & 32) {
                continue;
              }
            }
            if (Np.inout_p.$i8(0) !== 44 /* ',' */) {
              continue;
            }
          }
          break;
        case NUM_G:
          pattern = Np.L_thousands_sep;
          pattern_len = strlen(pattern);
          if (Np.is_to_char) {
            // Truncate symbol if it's potentially too long
            if (pattern_len > 8) {
              pattern_len = pg_mbcliplen(pattern, pattern_len | 0, NUM_MAX_ITEM_SIZ);
            }
            if (Np.num_in === 0) {
              if (Np.Num.flag & 32) {
                continue;
              } else {
                // just in case there are MB chars
                pattern_len = pg_mbstrlen_with_len(pattern, pattern_len | 0);
                memset(Np.inout_p, 32 /* ' ' */, pattern_len);
                Np.inout_p = Np.inout_p.$add(pattern_len - 1);
              }
            } else {
              memcpy(Np.inout_p, pattern, pattern_len);
              Np.inout_p = Np.inout_p.$add(pattern_len - 1);
            }
          } else {
            // Here we do not truncate the symbol ...
            if (Np.num_in === 0) {
              if (Np.Num.flag & 32) {
                continue;
              }
            }
            // Because L_thousands_sep typically contains data
            // characters (either '.' or ','), we can't use
            // NUM_eat_non_data_chars here.  Instead skip only if
            // the input matches L_thousands_sep.
            if (Np.inout_p.$o <= Np.inout.$add(input_len - pattern_len).$o && strncmp(Np.inout_p, pattern, pattern_len) === 0) {
              Np.inout_p = Np.inout_p.$add(pattern_len - 1);
            } else {
              continue;
            }
          }
          break;
        case NUM_L:
          pattern = Np.L_currency_symbol;
          if (Np.is_to_char) {
            // Truncate symbol if it's potentially too long
            pattern_len = strlen(pattern);
            if (pattern_len > 8) {
              pattern_len = pg_mbcliplen(pattern, pattern_len | 0, NUM_MAX_ITEM_SIZ);
            }
            memcpy(Np.inout_p, pattern, pattern_len);
            Np.inout_p = Np.inout_p.$add(pattern_len - 1);
          } else {
            // Here we do not truncate the symbol ...
            NUM_eat_non_data_chars(Np, pg_mbstrlen(pattern), input_len);
            continue;
          }
          break;
        case NUM_RN:
        case NUM_rn:
          if (Np.is_to_char) {
            let number_p: Ptr = null;
            if (n.key.id === NUM_rn) {
              number_p = asc_tolower_z(Np.number_p);
            } else {
              number_p = Np.number_p;
            }
            if (Np.Num.flag & 32) {
              strcpy(Np.inout_p, number_p);
            } else {
              pg_sprintf(Np.inout_p, "%15s", number_p);
            }
            Np.inout_p = Np.inout_p.$add(strlen(Np.inout_p) - 1);
          } else {
            const roman_result: number = roman_to_int(Np, input_len);
            let numlen: number = 0;
            if (roman_result < 0) {
              throw ereport(21, $c, 6196, 'NUM_processor')(errcode(33685634), errmsg("invalid Roman numeral"));
            }
            numlen = pg_sprintf(Np.number_p, "%d", roman_result);
            Np.number_p = Np.number_p.$add(numlen);
            Np.Num.pre = numlen;
            Np.Num.post = 0;
            continue;
            // roman_to_int ate all the chars
          }
          break;
        case NUM_th:
          if ((Np.Num.flag & 1024) !== 0 || Np.number.$i8(0) === 35 /* '#' */ || Np.sign === 45 /* '-' */ || (Np.Num.flag & 2) !== 0) {
            continue;
          }
          if (Np.is_to_char) {
            strcpy(Np.inout_p, get_th(Np.number, TH_LOWER));
            Np.inout_p = Np.inout_p.$add(1);
          } else {
            // All variants of 'th' occupy 2 characters
            NUM_eat_non_data_chars(Np, 2, input_len);
            continue;
          }
          break;
        case NUM_TH:
          if ((Np.Num.flag & 1024) !== 0 || Np.number.$i8(0) === 35 /* '#' */ || Np.sign === 45 /* '-' */ || (Np.Num.flag & 2) !== 0) {
            continue;
          }
          if (Np.is_to_char) {
            strcpy(Np.inout_p, get_th(Np.number, TH_UPPER));
            Np.inout_p = Np.inout_p.$add(1);
          } else {
            // All variants of 'TH' occupy 2 characters
            NUM_eat_non_data_chars(Np, 2, input_len);
            continue;
          }
          break;
        case NUM_MI:
          if (Np.is_to_char) {
            if (Np.sign === 45 /* '-' */) {
              Np.inout_p.$put(0, 45 /* '-' */);
            } else if (Np.Num.flag & 32) {
              continue;
            } else {
              Np.inout_p.$put(0, 32 /* ' ' */);
            }
          } else {
            if (Np.inout_p.$i8(0) === 45 /* '-' */) {
              Np.number.$put(0, 45 /* '-' */);
            } else {
              NUM_eat_non_data_chars(Np, 1, input_len);
              continue;
            }
          }
          break;
        case NUM_PL:
          if (Np.is_to_char) {
            if (Np.sign === 43 /* '+' */) {
              Np.inout_p.$put(0, 43 /* '+' */);
            } else if (Np.Num.flag & 32) {
              continue;
            } else {
              Np.inout_p.$put(0, 32 /* ' ' */);
            }
          } else {
            if (Np.inout_p.$i8(0) === 43 /* '+' */) {
              Np.number.$put(0, 43 /* '+' */);
            } else {
              NUM_eat_non_data_chars(Np, 1, input_len);
              continue;
            }
          }
          break;
        case NUM_SG:
          if (Np.is_to_char) {
            Np.inout_p.$put(0, toInt8(Np.sign));
          } else {
            if (Np.inout_p.$i8(0) === 45 /* '-' */) {
              Np.number.$put(0, 45 /* '-' */);
            } else if (Np.inout_p.$i8(0) === 43 /* '+' */) {
              Np.number.$put(0, 43 /* '+' */);
            } else {
              NUM_eat_non_data_chars(Np, 1, input_len);
              continue;
            }
          }
          break;
        default:
          continue;
          break;
      }
    } else {
      // In TO_CHAR, non-pattern characters in the format are copied to
      // the output.  In TO_NUMBER, we skip one input character for each
      // non-pattern format character, whether or not it matches the
      // format character.
      if (Np.is_to_char) {
        strcpy(Np.inout_p, n.character);
        Np.inout_p = Np.inout_p.$add(strlen(Np.inout_p));
      } else {
        Np.inout_p = Np.inout_p.$add(pg_mblen_range(Np.inout_p, Np.inout.$add(input_len)));
      }
      continue;
    }
    Np.inout_p = Np.inout_p.$add(1);
  }
  if (Np.is_to_char) {
    Np.inout_p.$put(0, 0 /* \x0 */);
    return Np.inout;
  } else {
    if (Np.number_p.$add(-1).$i8(0) === 46 /* '.' */) {
      Np.number_p.$add(-1).$put(0, 0 /* \x0 */);
    } else {
      Np.number_p.$put(0, 0 /* \x0 */);
    }
    // Correction - precision of dec. number
    Np.Num.post = Np.read_post;
    return Np.number;
  }
}

// MACRO: Start part of NUM - for all NUM's to_char variants
// (sorry, but I hate copy same code - macro is better..)

// MACRO: Finish part of NUM

// \
// Convert null-terminated representation of result to standard text. \
// The result is usually much bigger than it needs to be, but there \
// seems little point in realloc'ing it smaller. \

/** NUMERIC to_number() (convert string to numeric) */
export function numeric_to_number(fcinfo: FunctionCallInfoBaseData): Datum {
  const value: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const fmt: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let result: Datum = 0;
  let format: FormatNode = null;
  let numstr: Ptr = null;
  const shouldFree = [false];
  let len: number = 0;
  let scale: number = 0;
  let precision: number = 0;
  len = VARSIZE_ANY_EXHDR(fmt) | 0;
  if (len <= 0 || len >= Math.trunc(INT_MAX / NUM_MAX_ITEM_SIZ)) {
    fcinfo.isnull = true;
    return 0;
  }
  const Num = new NUMDesc();
  format = NUM_cache(len, Num, fmt, shouldFree);
  numstr = palloc(len * NUM_MAX_ITEM_SIZ + 1);
  NUM_processor(format, Num, VARDATA_ANY(value), numstr, VARSIZE_ANY_EXHDR(value), 0, 0, false, fcinfo.fncollation);
  scale = Num.post;
  precision = Num.pre + Num.multi + scale;
  if (shouldFree[0]) {
    pfree(format);
  }
  result = DirectFunctionCall3Coll(numeric_in, 0, CStringGetDatum(numstr), ObjectIdGetDatum(0), Int32GetDatum((precision << 16 | scale) + 4));
  if (Num.flag & 2048) {
    let x: NumericData = null;
    const a: NumericData = int64_to_numeric(10n);
    const b: NumericData = int64_to_numeric(BigInt(-Num.multi));
    x = DatumGetNumeric(DirectFunctionCall2Coll(numeric_power, 0, NumericGetDatum(a), NumericGetDatum(b)));
    result = DirectFunctionCall2Coll(numeric_mul, 0, result, NumericGetDatum(x));
  }
  pfree(numstr);
  return result;
}

/** NUMERIC to_char() */
export function numeric_to_char(fcinfo: FunctionCallInfoBaseData): Datum {
  const value: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  const fmt: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let format: FormatNode = null;
  let result: Ptr = null;
  const shouldFree = [false];
  let out_pre_spaces: number = 0;
  let sign: number = 0;
  let numstr: Ptr = null;
  let orgnum: Ptr = null;
  let p: Ptr = null;
  const Num = new NUMDesc();
  {
    const len: number = VARSIZE_ANY_EXHDR(fmt) | 0;
    if (len <= 0 || len >= 268435455) {
      return cstring_to_text($("")) ?? 0;
    }
    result = palloc0(len * 8 + 1 + 4);
    format = NUM_cache(len, Num, fmt, shouldFree);
  }
  // On DateType depend part (numeric)
  if (Num.flag & 1024) {
    let intvalue: number = 0;
    const escontext = new ErrorSaveContext();
    escontext.type = T_ErrorSaveContext;
    // Round and convert to int
    intvalue = numeric_int4_safe(value, escontext as any as Node);
    // On overflow, just use PG_INT32_MAX; int_to_roman will cope
    if (escontext.error_occurred) {
      intvalue = PG_INT32_MAX;
    }
    numstr = int_to_roman(intvalue);
  } else if (Num.flag & 16384) {
    orgnum = numeric_out_sci(value, Num.post);
    // numeric_out_sci() does not emit a sign for positive numbers.  We
    // need to add a space in this case so that positive and negative
    // numbers are aligned.  Also must check for NaN/infinity cases, which
    // we handle the same way as in float8_to_char.
    if (strcmp(orgnum, $("NaN")) === 0 || strcmp(orgnum, $("Infinity")) === 0 || strcmp(orgnum, $("-Infinity")) === 0) {
      // Allow 6 characters for the leading sign, the decimal point,
      // "e", the exponent's sign and two exponent digits.
      numstr = palloc(Num.pre + Num.post + 7);
      fill_str(numstr, 35 /* '#' */, Num.pre + Num.post + 6);
      numstr.$m.i8[numstr.$o] = 32 /* ' ' */;
      numstr.$add(Num.pre + 1).$put(0, 46 /* '.' */);
    } else if (orgnum.$m.i8[orgnum.$o] !== 45 /* '-' */) {
      numstr = palloc(strlen(orgnum) + 2);
      numstr.$m.i8[numstr.$o] = 32 /* ' ' */;
      strcpy(numstr.$add(1), orgnum);
    } else {
      numstr = orgnum;
    }
  } else {
    let numstr_pre_len: number = 0;
    let val: NumericData = value;
    let x: NumericData = null;
    if (Num.flag & 2048) {
      const a: NumericData = int64_to_numeric(10n);
      const b: NumericData = int64_to_numeric(BigInt(Num.multi));
      x = DatumGetNumeric(DirectFunctionCall2Coll(numeric_power, 0, NumericGetDatum(a), NumericGetDatum(b)));
      val = DatumGetNumeric(DirectFunctionCall2Coll(numeric_mul, 0, NumericGetDatum(value), NumericGetDatum(x)));
      Num.pre += Num.multi;
    }
    x = DatumGetNumeric(DirectFunctionCall2Coll(numeric_round, 0, NumericGetDatum(val), Int32GetDatum(Num.post)));
    orgnum = DatumGetCString(DirectFunctionCall1Coll(numeric_out, 0, NumericGetDatum(x)));
    if (orgnum.$m.i8[orgnum.$o] === 45 /* '-' */) {
      sign = 45 /* '-' */;
      numstr = orgnum.$add(1);
    } else {
      sign = 43 /* '+' */;
      numstr = orgnum;
    }
    if (p = strchr(numstr, 46 /* '.' */)) {
      numstr_pre_len = p.$o - numstr.$o;
    } else {
      numstr_pre_len = strlen(numstr);
    }
    // needs padding?
    if (numstr_pre_len < Num.pre) {
      out_pre_spaces = Num.pre - numstr_pre_len | 0;
    // overflowed prefix digit format?
    } else if (numstr_pre_len > Num.pre) {
      numstr = palloc(Num.pre + Num.post + 2);
      fill_str(numstr, 35 /* '#' */, Num.pre + Num.post + 1);
      numstr.$add(Num.pre).$put(0, 46 /* '.' */);
    }
  }
  {
    let len: number = 0;
    NUM_processor(format, Num, VARDATA(result), numstr, 0, out_pre_spaces, sign, true, fcinfo.fncollation);
    if (shouldFree[0]) {
      pfree(format);
    }
    len = strlen(VARDATA(result));
    SET_VARSIZE(result, len + 4);
  }
  return result ?? 0;
}

/** INT4 to_char() */
export function int4_to_char(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  let value: number = DatumGetInt32(fcinfo.args[0].value);
  const fmt: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let format: FormatNode = null;
  let result: Ptr = null;
  const shouldFree = [false];
  let out_pre_spaces: number = 0;
  let sign: number = 0;
  let numstr: Ptr = null;
  let orgnum$: Mem = null, orgnum = 0;
  const Num = new NUMDesc();
  {
    const len: number = VARSIZE_ANY_EXHDR(fmt) | 0;
    if (len <= 0 || len >= 268435455) {
      return cstring_to_text($("")) ?? 0;
    }
    result = palloc0(len * 8 + 1 + 4);
    format = NUM_cache(len, Num, fmt, shouldFree);
  }
  // On DateType depend part (int32)
  if (Num.flag & 1024) {
    numstr = int_to_roman(value);
  } else if (Num.flag & 16384) {
    // we can do it easily because float8 won't lose any precision
    const val: number = value;
    orgnum$ = memOf($tmp = psprintf("%+.*e", Num.post, val)), orgnum = offOf($tmp);
    // Swap a leading positive sign for a space.
    if (orgnum$.i8[orgnum] === 43 /* '+' */) {
      orgnum$.i8[orgnum] = 32 /* ' ' */;
    }
    numstr = ptrTo(orgnum$, orgnum);
  } else {
    let numstr_pre_len: number = 0;
    if (Num.flag & 2048) {
      const multi: number = pow(10, Num.multi);
      value = DatumGetInt32(DirectFunctionCall2Coll(int4mul, 0, Int32GetDatum(value), DirectFunctionCall1Coll(dtoi4, 0, Float8GetDatum(multi))));
      Num.pre += Num.multi;
    }
    orgnum$ = memOf($tmp = DatumGetCString(DirectFunctionCall1Coll(int4out, 0, Int32GetDatum(value)))), orgnum = offOf($tmp);
    if (orgnum$.i8[orgnum] === 45 /* '-' */) {
      sign = 45 /* '-' */;
      orgnum++;
    } else {
      sign = 43 /* '+' */;
    }
    numstr_pre_len = strlen(ptrTo(orgnum$, orgnum));
    // post-decimal digits?  Pad out with zeros.
    if (Num.post) {
      numstr = palloc(numstr_pre_len + Num.post + 2);
      strcpy(numstr, ptrTo(orgnum$, orgnum));
      numstr.$add(numstr_pre_len).$put(0, 46 /* '.' */);
      memset(numstr.$add(numstr_pre_len + 1), 48 /* '0' */, Num.post);
      numstr.$add((numstr_pre_len + Num.post) + 1).$put(0, 0 /* \x0 */);
    } else {
      numstr = ptrTo(orgnum$, orgnum);
    }
    // needs padding?
    if (numstr_pre_len < Num.pre) {
      out_pre_spaces = Num.pre - numstr_pre_len | 0;
    // overflowed prefix digit format?
    } else if (numstr_pre_len > Num.pre) {
      numstr = palloc(Num.pre + Num.post + 2);
      fill_str(numstr, 35 /* '#' */, Num.pre + Num.post + 1);
      numstr.$add(Num.pre).$put(0, 46 /* '.' */);
    }
  }
  {
    let len: number = 0;
    NUM_processor(format, Num, VARDATA(result), numstr, 0, out_pre_spaces, sign, true, fcinfo.fncollation);
    if (shouldFree[0]) {
      pfree(format);
    }
    len = strlen(VARDATA(result));
    SET_VARSIZE(result, len + 4);
  }
  return result ?? 0;
}

/** INT8 to_char() */
export function int8_to_char(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  let value: bigint = DatumGetInt64(fcinfo.args[0].value);
  const fmt: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let format: FormatNode = null;
  let result: Ptr = null;
  const shouldFree = [false];
  let out_pre_spaces: number = 0;
  let sign: number = 0;
  let numstr: Ptr = null;
  let orgnum$: Mem = null, orgnum = 0;
  const Num = new NUMDesc();
  {
    const len: number = VARSIZE_ANY_EXHDR(fmt) | 0;
    if (len <= 0 || len >= 268435455) {
      return cstring_to_text($("")) ?? 0;
    }
    result = palloc0(len * 8 + 1 + 4);
    format = NUM_cache(len, Num, fmt, shouldFree);
  }
  // On DateType depend part (int64)
  if (Num.flag & 1024) {
    let intvalue: number = 0;
    // On overflow, just use PG_INT32_MAX; int_to_roman will cope
    if (value <= 2147483647n && value >= -2147483648n) {
      intvalue = Number(BigInt.asIntN(32, value));
    } else {
      intvalue = PG_INT32_MAX;
    }
    numstr = int_to_roman(intvalue);
  } else if (Num.flag & 16384) {
    // to avoid loss of precision, must go via numeric not float8
    orgnum$ = memOf($tmp = numeric_out_sci(int64_to_numeric(value), Num.post)), orgnum = offOf($tmp);
    // numeric_out_sci() does not emit a sign for positive numbers.  We
    // need to add a space in this case so that positive and negative
    // numbers are aligned.  We don't have to worry about NaN/inf here.
    if (orgnum$.i8[orgnum] !== 45 /* '-' */) {
      numstr = palloc(strlen(ptrTo(orgnum$, orgnum)) + 2);
      numstr.$m.i8[numstr.$o] = 32 /* ' ' */;
      strcpy(numstr.$add(1), ptrTo(orgnum$, orgnum));
    } else {
      numstr = ptrTo(orgnum$, orgnum);
    }
  } else {
    let numstr_pre_len: number = 0;
    if (Num.flag & 2048) {
      const multi: number = pow(10, Num.multi);
      value = DatumGetInt64(DirectFunctionCall2Coll(int8mul, 0, Int64GetDatum(value), DirectFunctionCall1Coll(dtoi8, 0, Float8GetDatum(multi))));
      Num.pre += Num.multi;
    }
    orgnum$ = memOf($tmp = DatumGetCString(DirectFunctionCall1Coll(int8out, 0, Int64GetDatum(value)))), orgnum = offOf($tmp);
    if (orgnum$.i8[orgnum] === 45 /* '-' */) {
      sign = 45 /* '-' */;
      orgnum++;
    } else {
      sign = 43 /* '+' */;
    }
    numstr_pre_len = strlen(ptrTo(orgnum$, orgnum));
    // post-decimal digits?  Pad out with zeros.
    if (Num.post) {
      numstr = palloc(numstr_pre_len + Num.post + 2);
      strcpy(numstr, ptrTo(orgnum$, orgnum));
      numstr.$add(numstr_pre_len).$put(0, 46 /* '.' */);
      memset(numstr.$add(numstr_pre_len + 1), 48 /* '0' */, Num.post);
      numstr.$add((numstr_pre_len + Num.post) + 1).$put(0, 0 /* \x0 */);
    } else {
      numstr = ptrTo(orgnum$, orgnum);
    }
    // needs padding?
    if (numstr_pre_len < Num.pre) {
      out_pre_spaces = Num.pre - numstr_pre_len | 0;
    // overflowed prefix digit format?
    } else if (numstr_pre_len > Num.pre) {
      numstr = palloc(Num.pre + Num.post + 2);
      fill_str(numstr, 35 /* '#' */, Num.pre + Num.post + 1);
      numstr.$add(Num.pre).$put(0, 46 /* '.' */);
    }
  }
  {
    let len: number = 0;
    NUM_processor(format, Num, VARDATA(result), numstr, 0, out_pre_spaces, sign, true, fcinfo.fncollation);
    if (shouldFree[0]) {
      pfree(format);
    }
    len = strlen(VARDATA(result));
    SET_VARSIZE(result, len + 4);
  }
  return result ?? 0;
}

/** FLOAT4 to_char() */
export function float4_to_char(fcinfo: FunctionCallInfoBaseData): Datum {
  let value: number = DatumGetFloat4(fcinfo.args[0].value);
  const fmt: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let format: FormatNode = null;
  let result: Ptr = null;
  const shouldFree = [false];
  let out_pre_spaces: number = 0;
  let sign: number = 0;
  let numstr: Ptr = null;
  let p: Ptr = null;
  const Num = new NUMDesc();
  {
    const len: number = VARSIZE_ANY_EXHDR(fmt) | 0;
    if (len <= 0 || len >= 268435455) {
      return cstring_to_text($("")) ?? 0;
    }
    result = palloc0(len * 8 + 1 + 4);
    format = NUM_cache(len, Num, fmt, shouldFree);
  }
  if (Num.flag & 1024) {
    let intvalue: number = 0;
    // See notes in ftoi4()
    value = Math.fround(rint(value));
    // On overflow, just use PG_INT32_MAX; int_to_roman will cope
    if (!Number.isNaN(value) && (value >= Math.fround(-2147483648) && value < -Math.fround(-2147483648))) {
      intvalue = Math.trunc(value);
    } else {
      intvalue = PG_INT32_MAX;
    }
    numstr = int_to_roman(intvalue);
  } else if (Num.flag & 16384) {
    if (Number.isNaN(value) || isinf(value) !== 0) {
      // Allow 6 characters for the leading sign, the decimal point,
      // "e", the exponent's sign and two exponent digits.
      numstr = palloc(Num.pre + Num.post + 7);
      fill_str(numstr, 35 /* '#' */, Num.pre + Num.post + 6);
      numstr.$m.i8[numstr.$o] = 32 /* ' ' */;
      numstr.$add(Num.pre + 1).$put(0, 46 /* '.' */);
    } else {
      numstr = psprintf("%+.*e", Num.post, value);
      // Swap a leading positive sign for a space.
      if (numstr.$m.i8[numstr.$o] === 43 /* '+' */) {
        numstr.$m.i8[numstr.$o] = 32 /* ' ' */;
      }
    }
  } else {
    let val: number = value;
    let orgnum: Ptr = null;
    let numstr_pre_len: number = 0;
    if (Num.flag & 2048) {
      const multi: number = Math.fround(pow(10, Num.multi));
      val = Math.fround(value * multi);
      Num.pre += Num.multi;
    }
    orgnum = psprintf("%.0f", fabs(val));
    numstr_pre_len = strlen(orgnum);
    // adjust post digits to fit max float digits
    if (numstr_pre_len >= FLT_DIG) {
      Num.post = 0;
    } else if (numstr_pre_len + Num.post > FLT_DIG) {
      Num.post = FLT_DIG - numstr_pre_len | 0;
    }
    orgnum = psprintf("%.*f", Num.post, val);
    if (orgnum.$m.i8[orgnum.$o] === 45 /* '-' */) {
      // < 0
      sign = 45 /* '-' */;
      numstr = orgnum.$add(1);
    } else {
      sign = 43 /* '+' */;
      numstr = orgnum;
    }
    if (p = strchr(numstr, 46 /* '.' */)) {
      numstr_pre_len = p.$o - numstr.$o;
    } else {
      numstr_pre_len = strlen(numstr);
    }
    // needs padding?
    if (numstr_pre_len < Num.pre) {
      out_pre_spaces = Num.pre - numstr_pre_len | 0;
    // overflowed prefix digit format?
    } else if (numstr_pre_len > Num.pre) {
      numstr = palloc(Num.pre + Num.post + 2);
      fill_str(numstr, 35 /* '#' */, Num.pre + Num.post + 1);
      numstr.$add(Num.pre).$put(0, 46 /* '.' */);
    }
  }
  {
    let len: number = 0;
    NUM_processor(format, Num, VARDATA(result), numstr, 0, out_pre_spaces, sign, true, fcinfo.fncollation);
    if (shouldFree[0]) {
      pfree(format);
    }
    len = strlen(VARDATA(result));
    SET_VARSIZE(result, len + 4);
  }
  return result ?? 0;
}

/** FLOAT8 to_char() */
export function float8_to_char(fcinfo: FunctionCallInfoBaseData): Datum {
  let value: number = DatumGetFloat8(fcinfo.args[0].value);
  const fmt: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let format: FormatNode = null;
  let result: Ptr = null;
  const shouldFree = [false];
  let out_pre_spaces: number = 0;
  let sign: number = 0;
  let numstr: Ptr = null;
  let p: Ptr = null;
  const Num = new NUMDesc();
  {
    const len: number = VARSIZE_ANY_EXHDR(fmt) | 0;
    if (len <= 0 || len >= 268435455) {
      return cstring_to_text($("")) ?? 0;
    }
    result = palloc0(len * 8 + 1 + 4);
    format = NUM_cache(len, Num, fmt, shouldFree);
  }
  if (Num.flag & 1024) {
    let intvalue: number = 0;
    // See notes in dtoi4()
    value = rint(value);
    // On overflow, just use PG_INT32_MAX; int_to_roman will cope
    if (!Number.isNaN(value) && (value >= -2147483648 && value < -(-2147483648))) {
      intvalue = Math.trunc(value);
    } else {
      intvalue = PG_INT32_MAX;
    }
    numstr = int_to_roman(intvalue);
  } else if (Num.flag & 16384) {
    if (Number.isNaN(value) || isinf(value) !== 0) {
      // Allow 6 characters for the leading sign, the decimal point,
      // "e", the exponent's sign and two exponent digits.
      numstr = palloc(Num.pre + Num.post + 7);
      fill_str(numstr, 35 /* '#' */, Num.pre + Num.post + 6);
      numstr.$m.i8[numstr.$o] = 32 /* ' ' */;
      numstr.$add(Num.pre + 1).$put(0, 46 /* '.' */);
    } else {
      numstr = psprintf("%+.*e", Num.post, value);
      // Swap a leading positive sign for a space.
      if (numstr.$m.i8[numstr.$o] === 43 /* '+' */) {
        numstr.$m.i8[numstr.$o] = 32 /* ' ' */;
      }
    }
  } else {
    let val: number = value;
    let orgnum: Ptr = null;
    let numstr_pre_len: number = 0;
    if (Num.flag & 2048) {
      const multi: number = pow(10, Num.multi);
      val = value * multi;
      Num.pre += Num.multi;
    }
    orgnum = psprintf("%.0f", fabs(val));
    numstr_pre_len = strlen(orgnum);
    // adjust post digits to fit max double digits
    if (numstr_pre_len >= DBL_DIG) {
      Num.post = 0;
    } else if (numstr_pre_len + Num.post > DBL_DIG) {
      Num.post = DBL_DIG - numstr_pre_len | 0;
    }
    orgnum = psprintf("%.*f", Num.post, val);
    if (orgnum.$m.i8[orgnum.$o] === 45 /* '-' */) {
      // < 0
      sign = 45 /* '-' */;
      numstr = orgnum.$add(1);
    } else {
      sign = 43 /* '+' */;
      numstr = orgnum;
    }
    if (p = strchr(numstr, 46 /* '.' */)) {
      numstr_pre_len = p.$o - numstr.$o;
    } else {
      numstr_pre_len = strlen(numstr);
    }
    // needs padding?
    if (numstr_pre_len < Num.pre) {
      out_pre_spaces = Num.pre - numstr_pre_len | 0;
    // overflowed prefix digit format?
    } else if (numstr_pre_len > Num.pre) {
      numstr = palloc(Num.pre + Num.post + 2);
      fill_str(numstr, 35 /* '#' */, Num.pre + Num.post + 1);
      numstr.$add(Num.pre).$put(0, 46 /* '.' */);
    }
  }
  {
    let len: number = 0;
    NUM_processor(format, Num, VARDATA(result), numstr, 0, out_pre_spaces, sign, true, fcinfo.fncollation);
    if (shouldFree[0]) {
      pfree(format);
    }
    len = strlen(VARDATA(result));
    SET_VARSIZE(result, len + 4);
  }
  return result ?? 0;
}

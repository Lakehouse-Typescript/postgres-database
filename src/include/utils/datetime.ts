import { pg_tz } from '../pgtz.ts';
import { Layout, Mem, Ptr, Struct, View, allocator, asView, elemAt, getPtr, reserve, reserved, setArr, setPtr } from '../../runtime/c.ts';

export const MAXDATEFIELDS = 25;
export const DTK_DATE = 2;
export const DTK_EPOCH = 11;
export const DTK_LATE = 10;
export const DTK_EARLY = 9;
export const DTERR_BAD_FORMAT = -1;
export const DTK_DATE_M = 14;
export const UNKNOWN_FIELD = 31;
export const UNITS = 17;
export const RESERV = 0;
export const DTK_DAY = 21;
export const DTK_MONTH = 23;
export const DTK_QUARTER = 24;
export const DTK_WEEK = 22;
export const DTK_DOW = 32;
export const DTK_ISODOW = 37;
export const DTK_DOY = 33;
export const DTK_YEAR = 25;
export const DTK_DECADE = 26;
export const DTK_CENTURY = 27;
export const DTK_MILLENNIUM = 28;
export const DTK_JULIAN = 31;
export const DTK_ISOYEAR = 36;
export const DTK_MICROSEC = 30;
export const DTK_MILLISEC = 29;
export const DTK_SECOND = 18;
export const DTK_MINUTE = 19;
export const DTK_HOUR = 20;
export const DTK_TZ = 4;
export const DTK_TZ_MINUTE = 35;
export const DTK_TZ_HOUR = 34;
export const TZNAME_FIXED_OFFSET = 0;
export const TZNAME_DYNTZ = 1;
export const ADBC = 18;
export const AD = 0;
export const DTK_ZULU = 16;
export const AMPM = 9;
export const AM = 0;
export const MONTH = 1;
export const IGNORE_DTF = 8;
export const BC = 1;
export const DTZMOD = 28;
export const DOW = 16;
export const DTK_NOW = 12;
export const PM = 1;
export const ISOTIME = 23;
export const DTK_TIME = 3;
export const DTK_TODAY = 14;
export const DTK_TOMORROW = 15;
export const DTK_YESTERDAY = 13;
export const AGO = 19;
export const DTK_NUMBER = 0;
export const DTK_STRING = 1;
export const DTK_SPECIAL = 6;
export const HR24 = 2;
export const DTERR_FIELD_OVERFLOW = -2;
export const DTK_TIME_M = 31744;
export const DTERR_BAD_TIMEZONE = -6;
export const DTZ = 6;
export const TZ = 5;
export const DYNTZ = 7;
export const DTERR_MD_FIELD_OVERFLOW = -3;
export const DTERR_TZDISP_OVERFLOW = -5;
export const TOKMAXLEN = 10;
export const DTERR_BAD_ZONE_ABBREV = -7;
export const TZNAME_ZONE = 2;
export const DTK_DELTA = 17;
export const DTK_ALL_SECS_M = 28672;
export const DTERR_INTERVAL_OVERFLOW = -4;
export const MAXDATELEN = 128;

/** keep this struct small; it gets used a lot */
export class datetkn extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** always NUL-terminated */
  token$at(i: number): number { return this.$m.getI8(this.$o + i); }
  token$put(i: number, v: number): number { this.$m.setI8(this.$o + i, v); return v; }
  get token(): Ptr { return new Ptr(this.$m, this.$o); }
  set token(v: Ptr) { setArr(this.token, v, 11); }
  /** see field type codes above */
  get type(): number { return this.$m.getI8(this.$o + 11); }
  set type(v: number) { this.$m.setI8(this.$o + 11, v); }
  /** meaning depends on type */
  get value(): number { return this.$m.getI32(this.$o + 12); }
  set value(v: number) { this.$m.setI32(this.$o + 12, v); }
  static of(p: any): datetkn { return p === null || p.constructor === datetkn ? p : p.$m !== undefined ? new datetkn(p.$m, p.$o) : asView(datetkn, p); }
  static at(p: Ptr, i: number): datetkn { return new datetkn(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): datetkn { return new datetkn(p.$m, p.$o + n); }
  static alloc(n: number = 16): datetkn { const o = reserve(n); return new datetkn(reserved, o); }
  static palloc(n: number = 16): datetkn { const o = allocator.take(allocator.current(), n); return new datetkn(reserved, o); }
  static $size = 16;
}

/** one of its uses is in tables of time zone abbreviations */
export class TimeZoneAbbrevTable extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** size in bytes of TimeZoneAbbrevTable */
  get tblsize(): number { return this.$m.getUn64(this.$o); }
  set tblsize(v: number) { this.$m.setUn64(this.$o, v); }
  /** number of entries in abbrevs[] array */
  get numabbrevs(): number { return this.$m.getI32(this.$o + 8); }
  set numabbrevs(v: number) { this.$m.setI32(this.$o + 8, v); }
  get abbrevs(): datetkn { return new datetkn(this.$m, this.$o + 12); }
  set abbrevs(v: datetkn) { setArr(this.abbrevs, v, -1); }
  static of(p: any): TimeZoneAbbrevTable { return p === null || p.constructor === TimeZoneAbbrevTable ? p : p.$m !== undefined ? new TimeZoneAbbrevTable(p.$m, p.$o) : asView(TimeZoneAbbrevTable, p); }
  static at(p: Ptr, i: number): TimeZoneAbbrevTable { return new TimeZoneAbbrevTable(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): TimeZoneAbbrevTable { return new TimeZoneAbbrevTable(p.$m, p.$o + n); }
  static alloc(n: number = 16): TimeZoneAbbrevTable { const o = reserve(n); return new TimeZoneAbbrevTable(reserved, o); }
  static palloc(n: number = 16): TimeZoneAbbrevTable { const o = allocator.take(allocator.current(), n); return new TimeZoneAbbrevTable(reserved, o); }
  static $size = 16;
}

/** auxiliary data for a dynamic time zone abbreviation (non-fixed-offset) */
export class DynamicZoneAbbrev extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** NULL if not yet looked up */
  get tz(): pg_tz { return getPtr(this.$m, this.$o, pg_tz) as any; }
  set tz(v: pg_tz) { setPtr(this.$m, this.$o, v); }
  /** NUL-terminated zone name */
  zone$at(i: number): number { return this.$m.getI8(this.$o + 8 + i); }
  zone$put(i: number, v: number): number { this.$m.setI8(this.$o + 8 + i, v); return v; }
  get zone(): Ptr { return new Ptr(this.$m, this.$o + 8); }
  set zone(v: Ptr) { setArr(this.zone, v, -1); }
  static of(p: any): DynamicZoneAbbrev { return p === null || p.constructor === DynamicZoneAbbrev ? p : p.$m !== undefined ? new DynamicZoneAbbrev(p.$m, p.$o) : asView(DynamicZoneAbbrev, p); }
  static at(p: Ptr, i: number): DynamicZoneAbbrev { return new DynamicZoneAbbrev(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): DynamicZoneAbbrev { return new DynamicZoneAbbrev(p.$m, p.$o + n); }
  static alloc(n: number = 8): DynamicZoneAbbrev { const o = reserve(n); return new DynamicZoneAbbrev(reserved, o); }
  static palloc(n: number = 8): DynamicZoneAbbrev { const o = allocator.take(allocator.current(), n); return new DynamicZoneAbbrev(reserved, o); }
  static $size = 8;
}

export class DateTimeErrorExtra extends Struct {
  /** incorrect time zone name */
  dtee_timezone: Ptr = null;
  /** relevant time zone abbreviation */
  dtee_abbrev: Ptr = null;
  $copy(s: any): void { this.dtee_timezone = s.dtee_timezone; this.dtee_abbrev = s.dtee_abbrev; }
  $clear(): void { this.dtee_timezone = null; this.dtee_abbrev = null; }
  static at(p: DateTimeErrorExtra, i: number): DateTimeErrorExtra { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["dtee_timezone", 0, "ptr", 0], ["dtee_abbrev", 8, "ptr", 0]];
}

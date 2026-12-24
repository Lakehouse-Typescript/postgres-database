// Convert timestamp from pg_time_t to struct pg_tm.
import { POSTGRES_EPOCH_JDATE, SECS_PER_DAY, UNIX_EPOCH_JDATE } from '../include/datatype/timestamp.ts';
import { pg_tm } from '../include/pgtime.ts';
import { lsinfo, state } from '../include/pgtz.ts';
import { EINVAL, ENOENT, EOVERFLOW, INT_MAX, INT_MIN } from '../include/system.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, View, allocator, asView, charArray, elemAt, fieldBox, memOf, memcpy, memmove, memset, offOf, or64, ptrTo, reserve, reserved, setArr, shl64, signed64, subArr } from '../runtime/c.ts';
import { setLocal } from '../runtime/clock.ts';
import { close, read } from '../runtime/io.ts';
import { errno, free, set_errno, strcmp, strcpy, strlen } from '../runtime/libc.ts';
import { pg_open_tzfile } from './pgtz.ts';
import { AVGSECSPERYEAR, DAYSPERLYEAR, DAYSPERNYEAR, DAYSPERWEEK, EPOCH_WDAY, EPOCH_YEAR, HOURSPERDAY, MINSPERHOUR, MONSPERYEAR, SECSPERDAY, SECSPERHOUR, SECSPERMIN, SECSPERREPEAT, SECSPERREPEAT_BITS, TIME_T_MAX, TIME_T_MIN, TM_YEAR_BASE, YEARSPERREPEAT } from './private.ts';
import { TZ_MAX_CHARS, TZ_MAX_LEAPS, TZ_MAX_TIMES, TZ_MAX_TYPES, tzhead } from './tzfile.ts';
import type { pg_time_t } from '../include/pgtime.ts';
import type { pg_tz, ttinfo } from '../include/pgtz.ts';

export type r_type = number;
export const JULIAN_DAY: number = 0;
export const DAY_OF_YEAR: number = 1;
export const MONTH_NTH_DAY_OF_WEEK: number = 2;

export class rule extends Struct {
  /** type of rule */
  r_type: number = 0;
  /** day number of rule */
  r_day$v: number = 0;
  r_day$p: Arr<number> = null;
  get r_day(): number { const p = this.r_day$p; return p === null ? this.r_day$v : p[0]; }
  set r_day(v: number) { const p = this.r_day$p; if (p === null) this.r_day$v = v; else p[0] = v; }
  get r_day$(): Arr<number> { return (this.r_day$p ??= fieldBox(this.r_day$v, "i32")); }
  /** week number of rule */
  r_week$v: number = 0;
  r_week$p: Arr<number> = null;
  get r_week(): number { const p = this.r_week$p; return p === null ? this.r_week$v : p[0]; }
  set r_week(v: number) { const p = this.r_week$p; if (p === null) this.r_week$v = v; else p[0] = v; }
  get r_week$(): Arr<number> { return (this.r_week$p ??= fieldBox(this.r_week$v, "i32")); }
  /** month number of rule */
  r_mon$v: number = 0;
  r_mon$p: Arr<number> = null;
  get r_mon(): number { const p = this.r_mon$p; return p === null ? this.r_mon$v : p[0]; }
  set r_mon(v: number) { const p = this.r_mon$p; if (p === null) this.r_mon$v = v; else p[0] = v; }
  get r_mon$(): Arr<number> { return (this.r_mon$p ??= fieldBox(this.r_mon$v, "i32")); }
  /** transition time of rule */
  r_time$v: number = 0;
  r_time$p: Arr<number> = null;
  get r_time(): number { const p = this.r_time$p; return p === null ? this.r_time$v : p[0]; }
  set r_time(v: number) { const p = this.r_time$p; if (p === null) this.r_time$v = v; else p[0] = v; }
  get r_time$(): Arr<number> { return (this.r_time$p ??= fieldBox(this.r_time$v, "n64")); }
  $copy(s: any): void { this.r_type = s.r_type; this.r_day = s.r_day; this.r_week = s.r_week; this.r_mon = s.r_mon; this.r_time = s.r_time; }
  $clear(): void { this.r_type = 0; this.r_day = 0; this.r_week = 0; this.r_mon = 0; this.r_time = 0; }
  static at(p: rule, i: number): rule { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["r_type", 0, "e32", 0], ["r_day", 4, "i32", 0], ["r_week", 8, "i32", 0], ["r_mon", 12, "i32", 0], ["r_time", 16, "n64", 0]];
}

/** Input buffer for data read from a compiled tz file. */
export class input_buffer extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get tzhead(): tzhead { return new tzhead(this.$m, this.$o); }
  set tzhead(v: tzhead) { this.tzhead.$set(v); }
  buf$at(i: number): number { return this.$m.getI8(this.$o + i); }
  buf$put(i: number, v: number): number { this.$m.setI8(this.$o + i, v); return v; }
  get buf(): Ptr { return new Ptr(this.$m, this.$o); }
  set buf(v: Ptr) { setArr(this.buf, v, 59064); }
  static of(p: any): input_buffer { return p === null || p.constructor === input_buffer ? p : p.$m !== undefined ? new input_buffer(p.$m, p.$o) : asView(input_buffer, p); }
  static at(p: Ptr, i: number): input_buffer { return new input_buffer(p.$m, p.$o + i * 59064); }
  static from(p: Ptr, n: number): input_buffer { return new input_buffer(p.$m, p.$o + n); }
  static alloc(n: number = 59064): input_buffer { const o = reserve(n); return new input_buffer(reserved, o); }
  static palloc(n: number = 59064): input_buffer { const o = allocator.take(allocator.current(), n); return new input_buffer(reserved, o); }
  static $size = 59064;
}

/** Local storage needed for 'tzloadbody'. */
export class local_storage extends Struct {
  $u: file_analysis = undefined;
  get u(): file_analysis { return (this.$u ??= new file_analysis()); }
  set u(v: file_analysis) { this.u.$set(v); }
  $copy(s: any): void { if (s.$u !== undefined) this.u.$set(s.$u); }
  $clear(): void { this.$u = undefined; }
  static at(p: local_storage, i: number): local_storage { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 84552;
  static $layout: Layout = [["u", 0, "lazy", 0]];
}

/** The results of analyzing the file's contents after it is opened. */
export class file_analysis extends Struct {
  u: input_buffer = input_buffer.alloc();
  st: state = new state();
  $copy(s: any): void { this.u.$set(s.u); this.st.$set(s.st); }
  $clear(): void { memset(this.u, 0, input_buffer.$size); this.st.$zero(); }
  static at(p: file_analysis, i: number): file_analysis { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 84552;
  static $layout: Layout = [["u", 0, "mem", 0, () => input_buffer], ["st", 59064, "obj", 0, () => state]];
}

// This file is in the public domain, so clarified as of
// 1996-06-05 by Arthur David Olson.
//
// IDENTIFICATION
//   src/timezone/localtime.c
// Leap second handling from Bradley White.
// POSIX-style TZ environment variable handling from Guy Harris.
// this file needs to build in both frontend and backend contexts
// Someone might make incorrect use of a time zone abbreviation:
// 1.  They might reference tzname[0] before calling tzset (explicitly
//   or implicitly).
// 2.  They might reference tzname[1] before calling tzset (explicitly
//   or implicitly).
// 3.  They might reference tzname[1] after setting to a time zone
//   in which Daylight Saving Time is never observed.
// 4.  They might reference tzname[0] after setting to a time zone
//   in which Standard Time is never observed.
// 5.  They might reference tm.tm_zone after calling offtime.
// What's best to do in the above cases is open to debate;
// for now, we just set things up so that in any of the five cases
// WILDABBR is used. Another possibility: initialize tzname[0] to the
// string "tzname[0] used before set", and similarly for the other cases.
// And another: initialize tzname[0] to "ERA", with an explanation in the
// manual page of what this "time zone abbreviation" means (doing this so
// that tzname[0] has the "normal" length of three characters).
// !defined WILDABBR
export const wildabbr: Ptr = charArray("   ", 4);
export const gmt: Ptr = charArray("GMT", 4);

// The DST rules to use if a POSIX TZ string has no rules.
// Default to US rules as of 2017-05-07.
// POSIX does not specify the default DST rules;
// for historical reasons, US rules are a common default.
// structs ttinfo, lsinfo, state have been moved to pgtz.h
// Jn = Julian day
// n = day of year
// Mm.n.d = month, week, day of week
// type of rule
// day number of rule
// week number of rule
// month number of rule
// transition time of rule
// Prototypes for static functions.
// Section 4.12.3 of X3.159-1989 requires that
// Except for the strftime function, these functions [asctime,
// ctime, gmtime, localtime] return values in one of two static
// objects: a broken-down time structure and an array of char.
// Thanks to Paul Eggert for noting this.
export const tm: pg_tm = new pg_tm();

/** Initialize *S to a value based on UTOFF, ISDST, and DESIGIDX. */
export function init_ttinfo(s: ttinfo, utoff: number, isdst: boolean, desigidx: number): void {
  s.tt_utoff = utoff;
  s.tt_isdst = isdst;
  s.tt_desigidx = desigidx;
  s.tt_ttisstd = false;
  s.tt_ttisut = false;
}

export function detzcode(codep: Ptr): number {
  let result: number = 0;
  let i: number = 0;
  const one: number = 1;
  const halfmaxval: number = shl64(one, 30);
  const maxval: number = halfmaxval - 1 + halfmaxval;
  const minval: number = -1 - maxval;
  result = codep.$m.i8[codep.$o] & 0x7f;
  for (i = 1; i < 4; ++i) {
    result = or64(shl64(result, 8), codep.$m.i8[codep.$o + i] & 0xff);
  }
  if (codep.$m.i8[codep.$o] & 0x80) {
    // Do two's-complement negation even on non-two's-complement machines.
    // If the result would be minval - 1, return minval.
    result = result - 0;
    result += minval;
  }
  return result;
}

export function detzcode64(codep: Ptr): number {
  const u = codep.$m.u8, o = codep.$o;
  const high = u[o] << 24 | u[o + 1] << 16 | u[o + 2] << 8 | u[o + 3], low = (u[o + 4] << 24 | u[o + 5] << 16 | u[o + 6] << 8 | u[o + 7]) >>> 0;
  return high * 4294967296 + low;
}

export function differ_by_repeat(t1: pg_time_t, t0: pg_time_t): boolean {
  if (64 - 1 < SECSPERREPEAT_BITS) {
    return false;
  }
  return t1 - t0 === SECSPERREPEAT;
}

// Input buffer for data read from a compiled tz file.

// The first part of the buffer, interpreted as a header.

// The entire buffer.

// Local storage needed for 'tzloadbody'.

// The results of analyzing the file's contents after it is opened.

// The input buffer.

// A temporary state used for parsing a TZ string in the file.

// We don't need the "fullname" member

/**
 * Load tz data from the file named NAME into *SP.  Read extended
 * format if DOEXTEND.  Use *LSP for temporary storage.  Return 0 on
 * success, an errno value on failure.
 * PG: If "canonname" is not NULL, then on success the canonical spelling of
 * given name is stored there (the buffer must be > TZ_STRLEN_MAX bytes!).
 */
export function tzloadbody(name_in: Ptr, canonname: Ptr, sp: state, doextend: boolean, lsp: local_storage): number {
  let $tmp: Ptr;
  let name$ = memOf(name_in), name = offOf(name_in);
  let i: number = 0;
  let fid: number = 0;
  let stored: number = 0;
  let nread: number = 0;
  const up: input_buffer = lsp.u.u;
  const tzheadsize: number = tzhead.$size;
  sp.goback = sp.goahead = false;
  if (name$ === null) {
    name$ = memOf($tmp = $("/etc/localtime")), name = offOf($tmp);
    if (name$ === null) {
      return EINVAL;
    }
  }
  if (name$.i8[name] === 58 /* ':' */) {
    ++name;
  }
  fid = pg_open_tzfile(ptrTo(name$, name), canonname);
  if (fid < 0) {
    return ENOENT; // pg_open_tzfile may not set errno
  }
  nread = read(fid, up.buf, 59064);
  if (nread < tzheadsize) {
    const err: number = nread < 0 ? errno : EINVAL;
    close(fid);
    return err;
  }
  if (close(fid) < 0) {
    return errno;
  }
  for (stored = 4; stored <= 8; stored = stored * 2) {
    const ttisstdcnt: number = detzcode(up.tzhead.tzh_ttisstdcnt);
    const ttisutcnt: number = detzcode(up.tzhead.tzh_ttisutcnt);
    let prevtr: number = 0;
    let prevcorr: number = 0;
    let leapcnt: number = detzcode(up.tzhead.tzh_leapcnt);
    let timecnt: number = detzcode(up.tzhead.tzh_timecnt);
    const typecnt: number = detzcode(up.tzhead.tzh_typecnt);
    const charcnt: number = detzcode(up.tzhead.tzh_charcnt);
    let p$: Mem = memOf($tmp = up.buf.$add(tzheadsize)), p = offOf($tmp);
    // Although tzfile(5) currently requires typecnt to be nonzero,
    // support future formats that may allow zero typecnt in files that
    // have a TZ string and no transitions.
    if (!(0 <= leapcnt && leapcnt < TZ_MAX_LEAPS && 0 <= typecnt && typecnt < TZ_MAX_TYPES && 0 <= timecnt && timecnt < TZ_MAX_TIMES && 0 <= charcnt && charcnt < TZ_MAX_CHARS && (ttisstdcnt === typecnt || ttisstdcnt === 0) && (ttisutcnt === typecnt || ttisutcnt === 0))) {
      return EINVAL;
    }
    if (nread < tzheadsize + timecnt * stored + timecnt + typecnt * 6 + charcnt + leapcnt * (stored + 4) + ttisstdcnt + ttisutcnt) {
      // struct tzhead
      // ats
      // types
      // ttinfos
      // chars
      // lsinfos
      // ttisstds
      // ttisuts
      return EINVAL;
    }
    sp.leapcnt = leapcnt | 0;
    sp.timecnt = timecnt | 0;
    sp.typecnt = typecnt | 0;
    sp.charcnt = charcnt | 0;
    // Read transitions, discarding those out of pg_time_t range. But
    // pretend the last transition before TIME_T_MIN occurred at
    // TIME_T_MIN.
    timecnt = 0;
    for (i = 0; i < sp.timecnt; ++i) {
      const at: number = stored === 4 ? detzcode(ptrTo(p$, p)) : detzcode64(ptrTo(p$, p));
      sp.types.$put(i, +(at <= 9223372036854775807));
      if (sp.types.$u8(i)) {
        const attime: pg_time_t = Number(at < -9223372036854775808 ? TIME_T_MIN : BigInt(at));
        if (timecnt !== 0 && attime <= sp.ats[timecnt - 1]) {
          if (attime < sp.ats[timecnt - 1]) {
            return EINVAL;
          }
          sp.types.$put(i - 1, 0);
          timecnt--;
        }
        sp.ats[timecnt++] = attime;
      }
      p += stored;
    }
    timecnt = 0;
    for (i = 0; i < sp.timecnt; ++i) {
      const typ: number = p$.i8[p++] & 0xff;
      if (sp.typecnt <= typ) {
        return EINVAL;
      }
      if (sp.types.$u8(i)) {
        sp.types.$put(timecnt++, typ);
      }
    }
    sp.timecnt = timecnt | 0;
    for (i = 0; i < sp.typecnt; ++i) {
      let ttisp: ttinfo = null;
      let isdst: number = 0;
      let desigidx: number = 0;
      ttisp = sp.ttis[i];
      ttisp.tt_utoff = detzcode(ptrTo(p$, p));
      p += 4;
      isdst = p$.i8[p++] & 0xff;
      if (!(isdst < 2)) {
        return EINVAL;
      }
      ttisp.tt_isdst = isdst !== 0;
      desigidx = p$.i8[p++] & 0xff;
      if (!(desigidx < sp.charcnt)) {
        return EINVAL;
      }
      ttisp.tt_desigidx = desigidx;
    }
    for (i = 0; i < sp.charcnt; ++i) {
      sp.chars.$put(i, p$.i8[p++]);
    }
    sp.chars.$put(i, 0 /* \x0 */); // ensure '\0' at end
    // Read leap seconds, discarding those out of pg_time_t range.
    leapcnt = 0;
    for (i = 0; i < sp.leapcnt; ++i) {
      const tr: number = stored === 4 ? detzcode(ptrTo(p$, p)) : detzcode64(ptrTo(p$, p));
      const corr: number = detzcode(ptrTo(p$, p + stored));
      p += stored + 4;
      // Leap seconds cannot occur before the Epoch.
      if (tr < 0) {
        return EINVAL;
      }
      if (tr <= 9223372036854775807) {
        // Leap seconds cannot occur more than once per UTC month, and
        // UTC months are at least 28 days long (minus 1 second for a
        // negative leap second).  Each leap second's correction must
        // differ from the previous one's by 1 second.
        if (tr - prevtr < 2419199 || corr !== prevcorr - 1 && corr !== prevcorr + 1) {
          return EINVAL;
        }
        sp.lsis[leapcnt].ls_trans = prevtr = tr;
        sp.lsis[leapcnt].ls_corr = prevcorr = corr;
        leapcnt++;
      }
    }
    sp.leapcnt = leapcnt | 0;
    for (i = 0; i < sp.typecnt; ++i) {
      let ttisp: ttinfo = null;
      ttisp = sp.ttis[i];
      if (ttisstdcnt === 0) {
        ttisp.tt_ttisstd = false;
      } else {
        if (p$.i8[p] !== 1 && p$.i8[p] !== 0) {
          return EINVAL;
        }
        ttisp.tt_ttisstd = p$.i8[p++] !== 0;
      }
    }
    for (i = 0; i < sp.typecnt; ++i) {
      let ttisp: ttinfo = null;
      ttisp = sp.ttis[i];
      if (ttisutcnt === 0) {
        ttisp.tt_ttisut = false;
      } else {
        if (p$.i8[p] !== 1 && p$.i8[p] !== 0) {
          return EINVAL;
        }
        ttisp.tt_ttisut = p$.i8[p++] !== 0;
      }
    }
    // If this is an old file, we're done.
    if (up.tzhead.tzh_version$at(0) === 0 /* \x0 */) {
      break;
    }
    nread -= p - up.buf.$o;
    memmove(up.buf, ptrTo(p$, p), nread);
  }
  if (doextend && nread > 2 && up.buf$at(0) === 10 /* \xa */ && up.buf$at(nread - 1) === 10 /* \xa */ && sp.typecnt + 2 <= TZ_MAX_TYPES) {
    const ts: state = lsp.u.st;
    up.buf$put(nread - 1, 0 /* \x0 */);
    if (tzparse(up.buf.$add(1), ts, false)) {
      // Attempt to reuse existing abbreviations. Without this,
      // America/Anchorage would be right on the edge after 2037 when
      // TZ_MAX_CHARS is 50, as sp->charcnt equals 40 (for LMT AST AWT
      // APT AHST AHDT YST AKDT AKST) and ts->charcnt equals 10 (for
      // AKST AKDT).  Reusing means sp->charcnt can stay 40 in this
      // example.
      let gotabbr: number = 0;
      let charcnt: number = sp.charcnt;
      for (i = 0; i < ts.typecnt; i++) {
        const tsabbr: Ptr = ts.chars.$add(ts.ttis[i].tt_desigidx);
        let j: number = 0;
        for (j = 0; j < charcnt; j++) {
          if (strcmp(sp.chars.$add(j), tsabbr) === 0) {
            ts.ttis[i].tt_desigidx = j;
            gotabbr++;
            break;
          }
        }
        if (!(j < charcnt)) {
          const tsabbrlen: number = strlen(tsabbr) | 0;
          if (j + tsabbrlen < TZ_MAX_CHARS) {
            strcpy(sp.chars.$add(j), tsabbr);
            charcnt = j + tsabbrlen + 1;
            ts.ttis[i].tt_desigidx = j;
            gotabbr++;
          }
        }
      }
      if (gotabbr === ts.typecnt) {
        sp.charcnt = charcnt;
        // Ignore any trailing, no-op transitions generated by zic as
        // they don't help here and can run afoul of bugs in zic 2016j
        // or earlier.
        while (1 < sp.timecnt && sp.types.$u8(sp.timecnt - 1) === sp.types.$u8(sp.timecnt - 2)) {
          sp.timecnt--;
        }
        for (i = 0; i < ts.timecnt; i++) {
          if (sp.timecnt === 0 || sp.ats[sp.timecnt - 1] < ts.ats[i] + leapcorr(sp, ts.ats[i])) {
            break;
          }
        }
        while (i < ts.timecnt && sp.timecnt < TZ_MAX_TIMES) {
          sp.ats[sp.timecnt] = ts.ats[i] + leapcorr(sp, ts.ats[i]);
          sp.types.$put(sp.timecnt, sp.typecnt + ts.types.$u8(i) & 0xff);
          sp.timecnt++;
          i++;
        }
        for (i = 0; i < ts.typecnt; i++) {
          sp.ttis[sp.typecnt++].$set(ts.ttis[i]);
        }
      }
    }
  }
  if (sp.typecnt === 0) {
    return EINVAL;
  }
  if (sp.timecnt > 1) {
    for (i = 1; i < sp.timecnt; ++i) {
      if (typesequiv(sp, sp.types.$u8(i), sp.types.$u8(0)) && differ_by_repeat(sp.ats[i], sp.ats[0])) {
        sp.goback = true;
        break;
      }
    }
    for (i = sp.timecnt - 2; i >= 0; --i) {
      if (typesequiv(sp, sp.types.$u8(sp.timecnt - 1), sp.types.$u8(i)) && differ_by_repeat(sp.ats[sp.timecnt - 1], sp.ats[i])) {
        sp.goahead = true;
        break;
      }
    }
  }
  // Infer sp->defaulttype from the data.  Although this default type is
  // always zero for data from recent tzdb releases, things are trickier for
  // data from tzdb 2018e or earlier.
  //
  // The first set of heuristics work around bugs in 32-bit data generated
  // by tzdb 2013c or earlier.  The workaround is for zones like
  // Australia/Macquarie where timestamps before the first transition have a
  // time type that is not the earliest standard-time type.  See:
  // https://mm.icann.org/pipermail/tz/2013-May/019368.html
  // If type 0 is unused in transitions, it's the type to use for early
  // times.
  for (i = 0; i < sp.timecnt; ++i) {
    if (sp.types.$u8(i) === 0) {
      break;
    }
  }
  i = i < sp.timecnt ? -1 : 0;
  // Absent the above, if there are transition times and the first
  // transition is to a daylight time find the standard type less than and
  // closest to the type of the first transition.
  if (i < 0 && sp.timecnt > 0 && sp.ttis[sp.types.$u8(0)].tt_isdst) {
    i = sp.types.$u8(0);
    while (--i >= 0) {
      if (!sp.ttis[i].tt_isdst) {
        break;
      }
    }
  }
  // The next heuristics are for data generated by tzdb 2018e or earlier,
  // for zones like EST5EDT where the first transition is to DST.
  // If no result yet, find the first standard type. If there is none, punt
  // to type zero.
  if (i < 0) {
    i = 0;
    while (sp.ttis[i].tt_isdst) {
      if (++i >= sp.typecnt) {
        i = 0;
        break;
      }
    }
  }
  // A simple 'sp->defaulttype = 0;' would suffice here if we didn't have to
  // worry about 2018e-or-earlier data.  Even simpler would be to remove the
  // defaulttype member and just use 0 in its place.
  sp.defaulttype = i;
  return 0;
}

/**
 * Load tz data from the file named NAME into *SP.  Read extended
 * format if DOEXTEND.  Return 0 on success, an errno value on failure.
 * PG: If "canonname" is not NULL, then on success the canonical spelling of
 * given name is stored there (the buffer must be > TZ_STRLEN_MAX bytes!).
 */
export function tzload(name: Ptr, canonname: Ptr, sp: state, doextend: boolean): number {
  // PG: by default, we allocate the "union local_storage" space via malloc,
  // since it's about 70kB which seems like a lot of stack space, and we're
  // hardly concerned about an extra malloc/free cycle here.  But under
  // USE_VALGRIND, put the variable on the stack, to intentionally increase
  // the amount of stack space allocated in the postmaster.  This prevents a
  // bad interaction between Valgrind and Python 3.14, for reasons that are
  // obscure and most likely no fault of ours.
  let r: number = 0;
  let lsp: local_storage = null;
  lsp = new local_storage();
  if (lsp === null) {
    return errno;
  }
  r = tzloadbody(name, canonname, sp, doextend, lsp);
  free(lsp);
  return r;
}

export function typesequiv(sp: state, a: number, b: number): boolean {
  let result: boolean = false;
  if (sp === null || a < 0 || a >= sp.typecnt || b < 0 || b >= sp.typecnt) {
    result = false;
  } else {
    const ap: ttinfo = sp.ttis[a];
    const bp: ttinfo = sp.ttis[b];
    result = ap.tt_utoff === bp.tt_utoff && ap.tt_isdst === bp.tt_isdst && ap.tt_ttisstd === bp.tt_ttisstd && ap.tt_ttisut === bp.tt_ttisut && strcmp(sp.chars.$add(ap.tt_desigidx), sp.chars.$add(bp.tt_desigidx)) === 0;
  }
  return result;
}

export const mon_lengths: Arr<Arr<number>> = [new Int32Array([31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]), new Int32Array([31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31])];
export const year_lengths: Arr<number> = new Int32Array([DAYSPERNYEAR, DAYSPERLYEAR]);

/**
 * Given a pointer into a timezone string, scan until a character that is not
 * a valid character in a time zone abbreviation is found.
 * Return a pointer to that character.
 */
export function getzname(strp_in: Ptr): Ptr {
  let strp$ = memOf(strp_in), strp = offOf(strp_in);
  let c: number = 0;
  while ((c = strp$.i8[strp]) !== 0 /* \x0 */ && !(((c >>> 0) - 48 /* '0' */) >>> 0 <= 9) && c !== 44 /* ',' */ && c !== 45 /* '-' */ && c !== 43 /* '+' */) {
    ++strp;
  }
  return ptrTo(strp$, strp);
}

/**
 * Given a pointer into an extended timezone string, scan until the ending
 * delimiter of the time zone abbreviation is located.
 * Return a pointer to the delimiter.
 *
 * As with getzname above, the legal character set is actually quite
 * restricted, with other characters producing undefined results.
 * We don't do any checking here; checking is done later in common-case code.
 */
export function getqzname(strp_in: Ptr, delim: number): Ptr {
  let strp$ = memOf(strp_in), strp = offOf(strp_in);
  let c: number = 0;
  while ((c = strp$.i8[strp]) !== 0 /* \x0 */ && c !== delim) {
    ++strp;
  }
  return ptrTo(strp$, strp);
}

/**
 * Given a pointer into a timezone string, extract a number from that string.
 * Check that the number is within a specified range; if it is not, return
 * NULL.
 * Otherwise, return a pointer to the first character not part of the number.
 */
export function getnum(strp_in: Ptr, nump: Arr<number>, min: number, max: number): Ptr {
  let strp$ = memOf(strp_in), strp = offOf(strp_in);
  let c: number = 0;
  let num: number = 0;
  if (strp$ === null || !((((c = strp$.i8[strp]) >>> 0) - 48 /* '0' */) >>> 0 <= 9)) {
    return null;
  }
  num = 0;
  do {
    num = num * 10 + (c - 48 /* '0' */);
    if (num > max) {
      return null; // illegal value
    }
    c = strp$.i8[++strp];
  } while (((c >>> 0) - 48 /* '0' */) >>> 0 <= 9);
  if (num < min) {
    return null; // illegal value
  }
  nump[0] = num;
  return ptrTo(strp$, strp);
}

/**
 * Given a pointer into a timezone string, extract a number of seconds,
 * in hh[:mm[:ss]] form, from the string.
 * If any error occurs, return NULL.
 * Otherwise, return a pointer to the first character not part of the number
 * of seconds.
 */
export function getsecs(strp_in: Ptr, secsp: Arr<number>): Ptr {
  let $tmp: Ptr;
  let strp$ = memOf(strp_in), strp = offOf(strp_in);
  const num = [0];
  // 'HOURSPERDAY * DAYSPERWEEK - 1' allows quasi-Posix rules like
  // "M10.4.6/26", which does not conform to Posix, but which specifies the
  // equivalent of "02:00 on the first Sunday on or after 23 Oct".
  strp$ = memOf($tmp = getnum(ptrTo(strp$, strp), num, 0, 167)), strp = offOf($tmp);
  if (strp$ === null) {
    return null;
  }
  secsp[0] = num[0] * SECSPERHOUR;
  if (strp$.i8[strp] === 58 /* ':' */) {
    ++strp;
    strp$ = memOf($tmp = getnum(ptrTo(strp$, strp), num, 0, MINSPERHOUR - 1)), strp = offOf($tmp);
    if (strp$ === null) {
      return null;
    }
    secsp[0] += num[0] * SECSPERMIN;
    if (strp$.i8[strp] === 58 /* ':' */) {
      ++strp;
      // 'SECSPERMIN' allows for leap seconds.
      strp$ = memOf($tmp = getnum(ptrTo(strp$, strp), num, 0, SECSPERMIN)), strp = offOf($tmp);
      if (strp$ === null) {
        return null;
      }
      secsp[0] += num[0];
    }
  }
  return ptrTo(strp$, strp);
}

/**
 * Given a pointer into a timezone string, extract an offset, in
 * [+-]hh[:mm[:ss]] form, from the string.
 * If any error occurs, return NULL.
 * Otherwise, return a pointer to the first character not part of the time.
 */
export function getoffset(strp_in: Ptr, offsetp: Arr<number>): Ptr {
  let $tmp: Ptr;
  let strp$ = memOf(strp_in), strp = offOf(strp_in);
  let neg: boolean = false;
  if (strp$.i8[strp] === 45 /* '-' */) {
    neg = true;
    ++strp;
  } else if (strp$.i8[strp] === 43 /* '+' */) {
    ++strp;
  }
  strp$ = memOf($tmp = getsecs(ptrTo(strp$, strp), offsetp)), strp = offOf($tmp);
  if (strp$ === null) {
    return null; // illegal time
  }
  if (neg) {
    offsetp[0] = -offsetp[0];
  }
  return ptrTo(strp$, strp);
}

/**
 * Given a pointer into a timezone string, extract a rule in the form
 * date[/time]. See POSIX section 8 for the format of "date" and "time".
 * If a valid rule is not found, return NULL.
 * Otherwise, return a pointer to the first character not part of the rule.
 */
export function getrule(strp_in: Ptr, rulep: rule): Ptr {
  let $tmp: Ptr;
  let strp$ = memOf(strp_in), strp = offOf(strp_in);
  if (strp$.i8[strp] === 74 /* 'J' */) {
    // Julian day.
    rulep.r_type = JULIAN_DAY;
    ++strp;
    strp$ = memOf($tmp = getnum(ptrTo(strp$, strp), rulep.r_day$, 1, DAYSPERNYEAR)), strp = offOf($tmp);
  } else if (strp$.i8[strp] === 77 /* 'M' */) {
    // Month, week, day.
    rulep.r_type = MONTH_NTH_DAY_OF_WEEK;
    ++strp;
    strp$ = memOf($tmp = getnum(ptrTo(strp$, strp), rulep.r_mon$, 1, MONSPERYEAR)), strp = offOf($tmp);
    if (strp$ === null) {
      return null;
    }
    if (strp$.i8[strp++] !== 46 /* '.' */) {
      return null;
    }
    strp$ = memOf($tmp = getnum(ptrTo(strp$, strp), rulep.r_week$, 1, 5)), strp = offOf($tmp);
    if (strp$ === null) {
      return null;
    }
    if (strp$.i8[strp++] !== 46 /* '.' */) {
      return null;
    }
    strp$ = memOf($tmp = getnum(ptrTo(strp$, strp), rulep.r_day$, 0, DAYSPERWEEK - 1)), strp = offOf($tmp);
  } else if (((strp$.i8[strp] >>> 0) - 48 /* '0' */) >>> 0 <= 9) {
    // Day of year.
    rulep.r_type = DAY_OF_YEAR;
    strp$ = memOf($tmp = getnum(ptrTo(strp$, strp), rulep.r_day$, 0, DAYSPERLYEAR - 1)), strp = offOf($tmp);
  } else {
    return null; // invalid format
  }
  if (strp$ === null) {
    return null;
  }
  if (strp$.i8[strp] === 47 /* \x2f */) {
    // Time specified.
    ++strp;
    strp$ = memOf($tmp = getoffset(ptrTo(strp$, strp), rulep.r_time$)), strp = offOf($tmp);
  } else {
    rulep.r_time = 2 * SECSPERHOUR; // default = 2:00:00
  }
  return ptrTo(strp$, strp);
}

/**
 * Given a year, a rule, and the offset from UT at the time that rule takes
 * effect, calculate the year-relative time that rule takes effect.
 */
export function transtime(year: number, rulep: rule, offset: number): number {
  let leapyear: boolean = false;
  let value: number = 0;
  let i: number = 0;
  let d: number = 0;
  let m1: number = 0;
  let yy0: number = 0;
  let yy1: number = 0;
  let yy2: number = 0;
  let dow: number = 0;
  value = 0;
  leapyear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  switch (rulep.r_type) {
    case JULIAN_DAY:
      // Jn - Julian day, 1 == January 1, 60 == March 1 even in leap
      // years. In non-leap years, or if the day number is 59 or less,
      // just add SECSPERDAY times the day number-1 to the time of
      // January 1, midnight, to get the day.
      value = (rulep.r_day - 1) * SECSPERDAY;
      if (leapyear && rulep.r_day >= 60) {
        value += 86400;
      }
      break;
    case DAY_OF_YEAR:
      // n - day of year. Just add SECSPERDAY times the day number to
      // the time of January 1, midnight, to get the day.
      value = rulep.r_day * SECSPERDAY;
      break;
    case MONTH_NTH_DAY_OF_WEEK:
      // Mm.n.d - nth "dth day" of month m.
      // Use Zeller's Congruence to get day-of-week of first day of
      // month.
      m1 = (rulep.r_mon + 9) % 12 + 1;
      yy0 = rulep.r_mon <= 2 ? year - 1 : year;
      yy1 = Math.trunc(yy0 / 100);
      yy2 = yy0 % 100;
      dow = (Math.trunc((26 * m1 - 2) / 10) + 1 + yy2 + Math.trunc(yy2 / 4) + Math.trunc(yy1 / 4) - 2 * yy1) % 7;
      if (dow < 0) {
        dow += DAYSPERWEEK;
      }
      // "dow" is the day-of-week of the first day of the month. Get the
      // day-of-month (zero-origin) of the first "dow" day of the month.
      d = rulep.r_day - dow;
      if (d < 0) {
        d += DAYSPERWEEK;
      }
      for (i = 1; i < rulep.r_week; ++i) {
        if (d + DAYSPERWEEK >= mon_lengths[+leapyear][rulep.r_mon - 1]) {
          break;
        }
        d += DAYSPERWEEK;
      }
      // "d" is the day-of-month (zero-origin) of the day we want.
      value = d * SECSPERDAY;
      for (i = 0; i < rulep.r_mon - 1; ++i) {
        value += mon_lengths[+leapyear][i] * SECSPERDAY;
      }
      break;
  }
  // "value" is the year-relative time of 00:00:00 UT on the day in
  // question. To get the year-relative time of the specified local time on
  // that day, add the transition time and the current offset from UT.
  return value + rulep.r_time + offset;
}

/**
 * Given a POSIX section 8-style TZ string, fill in the rule tables as
 * appropriate.
 * Returns true on success, false on failure.
 */
export function tzparse(name_in: Ptr, sp: state, lastditch: boolean): boolean {
  let $tmp: Ptr;
  let name$ = memOf(name_in), name = offOf(name_in);
  let stdname: Ptr = null;
  let dstname: Ptr = null;
  let stdlen: number = 0;
  let dstlen: number = 0;
  let charcnt: number = 0;
  const stdoffset = [0];
  const dstoffset = [0];
  let cp$: Mem = null, cp = 0;
  let load_ok: boolean = false;
  stdname = ptrTo(name$, name);
  if (lastditch) {
    // Unlike IANA, don't assume name is exactly "GMT"
    stdlen = strlen(ptrTo(name$, name)); // length of standard zone name
    name += stdlen;
    stdoffset[0] = 0;
  } else {
    if (name$.i8[name] === 60 /* '<' */) {
      name++;
      stdname = ptrTo(name$, name);
      name$ = memOf($tmp = getqzname(ptrTo(name$, name), 62 /* '>' */)), name = offOf($tmp);
      if (name$.i8[name] !== 62 /* '>' */) {
        return false;
      }
      stdlen = name - stdname.$o;
      name++;
    } else {
      name$ = memOf($tmp = getzname(ptrTo(name$, name))), name = offOf($tmp);
      stdlen = name - stdname.$o;
    }
    if (name$.i8[name] === 0 /* \x0 */) {
      // we allow empty STD abbrev, unlike IANA
      return false;
    }
    name$ = memOf($tmp = getoffset(ptrTo(name$, name), stdoffset)), name = offOf($tmp);
    if (name$ === null) {
      return false;
    }
  }
  charcnt = stdlen + 1;
  if (512 < charcnt) {
    return false;
  }
  // The IANA code always tries to tzload(TZDEFRULES) here.  We do not want
  // to do that; it would be bad news in the lastditch case, where we can't
  // assume pg_open_tzfile() is sane yet.  Moreover, if we did load it and
  // it contains leap-second-dependent info, that would cause problems too.
  // Finally, IANA has deprecated the TZDEFRULES feature, so it presumably
  // will die at some point.  Desupporting it now seems like good
  // future-proofing.
  load_ok = false;
  sp.goback = sp.goahead = false; // simulate failed tzload()
  sp.leapcnt = 0; // intentionally assume no leap seconds
  if (name$.i8[name] !== 0 /* \x0 */) {
    if (name$.i8[name] === 60 /* '<' */) {
      dstname = ptrTo(name$, ++name);
      name$ = memOf($tmp = getqzname(ptrTo(name$, name), 62 /* '>' */)), name = offOf($tmp);
      if (name$.i8[name] !== 62 /* '>' */) {
        return false;
      }
      dstlen = name - dstname.$o;
      name++;
    } else {
      dstname = ptrTo(name$, name);
      name$ = memOf($tmp = getzname(ptrTo(name$, name))), name = offOf($tmp);
      dstlen = name - dstname.$o; // length of DST abbr.
    }
    if (dstlen === 0) {
      return false;
    }
    charcnt += dstlen + 1;
    if (512 < charcnt) {
      return false;
    }
    if (name$.i8[name] !== 0 /* \x0 */ && name$.i8[name] !== 44 /* ',' */ && name$.i8[name] !== 59 /* ';' */) {
      name$ = memOf($tmp = getoffset(ptrTo(name$, name), dstoffset)), name = offOf($tmp);
      if (name$ === null) {
        return false;
      }
    } else {
      dstoffset[0] = stdoffset[0] - SECSPERHOUR;
    }
    if (name$.i8[name] === 0 /* \x0 */ && !load_ok) {
      name$ = memOf($tmp = $(",M3.2.0,M11.1.0")), name = offOf($tmp);
    }
    if (name$.i8[name] === 44 /* ',' */ || name$.i8[name] === 59 /* ';' */) {
      let year: number = 0;
      let yearlim: number = 0;
      let timecnt: number = 0;
      const janfirst = [0];
      let janoffset: number = 0;
      let yearbeg: number = 0;
      ++name;
      const start = new rule();
      if ((name$ = memOf($tmp = getrule(ptrTo(name$, name), start)), name = offOf($tmp), $tmp) === null) {
        return false;
      }
      if (name$.i8[name++] !== 44 /* ',' */) {
        return false;
      }
      const end = new rule();
      if ((name$ = memOf($tmp = getrule(ptrTo(name$, name), end)), name = offOf($tmp), $tmp) === null) {
        return false;
      }
      if (name$.i8[name] !== 0 /* \x0 */) {
        return false;
      }
      sp.typecnt = 2; // standard time and DST
      // Two transitions per year, from EPOCH_YEAR forward.
      init_ttinfo(sp.ttis[0], -stdoffset[0], false, 0);
      init_ttinfo(sp.ttis[1], -dstoffset[0], true, stdlen + 1 | 0);
      sp.defaulttype = 0;
      timecnt = 0;
      janfirst[0] = 0;
      yearbeg = EPOCH_YEAR;
      do {
        const yearsecs: number = year_lengths[+((yearbeg - 1) % 4 === 0 && ((yearbeg - 1) % 100 !== 0 || (yearbeg - 1) % 400 === 0))] * SECSPERDAY;
        yearbeg--;
        if (increment_overflow_time(janfirst, -yearsecs)) {
          janoffset = -yearsecs;
          break;
        }
      } while (EPOCH_YEAR - Math.trunc(YEARSPERREPEAT / 2) < yearbeg);
      yearlim = yearbeg + YEARSPERREPEAT + 1;
      for (year = yearbeg; year < yearlim; year++) {
        let starttime: number = transtime(year, start, stdoffset[0]);
        let endtime: number = transtime(year, end, dstoffset[0]);
        const yearsecs: number = year_lengths[+(year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0))] * SECSPERDAY;
        const reversed: boolean = endtime < starttime;
        if (reversed) {
          const swap: number = starttime;
          starttime = endtime;
          endtime = swap;
        }
        if (reversed || starttime < endtime && endtime - starttime < yearsecs + (stdoffset[0] - dstoffset[0])) {
          if (TZ_MAX_TIMES - 2 < timecnt) {
            break;
          }
          sp.ats[timecnt] = janfirst[0];
          if (!increment_overflow_time(subArr(sp.ats, timecnt), janoffset + starttime)) {
            sp.types.$put(timecnt++, +!reversed);
          }
          sp.ats[timecnt] = janfirst[0];
          if (!increment_overflow_time(subArr(sp.ats, timecnt), janoffset + endtime)) {
            sp.types.$put(timecnt++, +reversed);
            yearlim = year + YEARSPERREPEAT + 1;
          }
        }
        if (increment_overflow_time(janfirst, janoffset + yearsecs)) {
          break;
        }
        janoffset = 0;
      }
      sp.timecnt = timecnt;
      if (timecnt === 0) {
        sp.ttis[0].$set(sp.ttis[1]);
        sp.typecnt = 1; // Perpetual DST.
      } else if (YEARSPERREPEAT < year - yearbeg) {
        sp.goback = sp.goahead = true;
      }
    } else {
      let theirstdoffset: number = 0;
      let theirdstoffset: number = 0;
      let theiroffset: number = 0;
      let isdst: boolean = false;
      let i: number = 0;
      let j: number = 0;
      if (name$.i8[name] !== 0 /* \x0 */) {
        return false;
      }
      // Initial values of theirstdoffset and theirdstoffset.
      theirstdoffset = 0;
      for (i = 0; i < sp.timecnt; ++i) {
        j = sp.types.$u8(i);
        if (!sp.ttis[j].tt_isdst) {
          theirstdoffset = -sp.ttis[j].tt_utoff;
          break;
        }
      }
      theirdstoffset = 0;
      for (i = 0; i < sp.timecnt; ++i) {
        j = sp.types.$u8(i);
        if (sp.ttis[j].tt_isdst) {
          theirdstoffset = -sp.ttis[j].tt_utoff;
          break;
        }
      }
      // Initially we're assumed to be in standard time.
      isdst = false;
      theiroffset = theirstdoffset;
      // Now juggle transition times and types tracking offsets as you
      // do.
      for (i = 0; i < sp.timecnt; ++i) {
        j = sp.types.$u8(i);
        sp.types.$put(i, +sp.ttis[j].tt_isdst);
        if (sp.ttis[j].tt_ttisut) {
          // No adjustment to transition time
        } else {
          // If daylight saving time is in effect, and the
          // transition time was not specified as standard time, add
          // the daylight saving time offset to the transition time;
          // otherwise, add the standard time offset to the
          // transition time.
          // Transitions from DST to DDST will effectively disappear
          // since POSIX provides for only one DST offset.
          if (isdst && !sp.ttis[j].tt_ttisstd) {
            sp.ats[i] += dstoffset[0] - theirdstoffset;
          } else {
            sp.ats[i] += stdoffset[0] - theirstdoffset;
          }
        }
        theiroffset = -sp.ttis[j].tt_utoff;
        if (sp.ttis[j].tt_isdst) {
          theirdstoffset = theiroffset;
        } else {
          theirstdoffset = theiroffset;
        }
      }
      // Finally, fill in ttis.
      init_ttinfo(sp.ttis[0], -stdoffset[0], false, 0);
      init_ttinfo(sp.ttis[1], -dstoffset[0], true, stdlen + 1 | 0);
      sp.typecnt = 2;
      sp.defaulttype = 0;
    }
  } else {
    dstlen = 0;
    sp.typecnt = 1; // only standard time
    sp.timecnt = 0;
    init_ttinfo(sp.ttis[0], -stdoffset[0], false, 0);
    sp.defaulttype = 0;
  }
  sp.charcnt = charcnt | 0;
  cp$ = memOf($tmp = sp.chars), cp = offOf($tmp);
  memcpy(ptrTo(cp$, cp), stdname, stdlen);
  cp += stdlen;
  cp$.i8[cp++] = 0 /* \x0 */;
  if (dstlen !== 0) {
    memcpy(ptrTo(cp$, cp), dstname, dstlen);
    cp$.i8[cp + dstlen] = 0 /* \x0 */;
  }
  return true;
}

export function gmtload(sp: state): void {
  if (tzload(gmt, null, sp, true) !== 0) {
    tzparse(gmt, sp, true);
  }
}

/**
 * The easy way to behave "as if no library function calls" localtime
 * is to not call it, so we drop its guts into "localsub", which can be
 * freely called. (And no, the PANS doesn't require the above behavior,
 * but it *is* desirable.)
 */
export function localsub(sp: state, timep: Arr<pg_time_t>, tmp: pg_tm): pg_tm {
  let ttisp: ttinfo = null;
  let i: number = 0;
  let result: pg_tm = null;
  const t = [timep[0]];
  if (sp === null) {
    return gmtsub(timep, 0, tmp);
  }
  if (sp.goback && t[0] < sp.ats[0] || sp.goahead && t[0] > sp.ats[sp.timecnt - 1]) {
    const newt = [t[0]];
    let seconds: pg_time_t = 0;
    let years: pg_time_t = 0;
    if (t[0] < sp.ats[0]) {
      seconds = sp.ats[0] - t[0];
    } else {
      seconds = t[0] - sp.ats[sp.timecnt - 1];
    }
    --seconds;
    years = (Math.trunc(seconds / SECSPERREPEAT) + 1) * YEARSPERREPEAT;
    seconds = years * AVGSECSPERYEAR;
    if (t[0] < sp.ats[0]) {
      newt[0] += seconds;
    } else {
      newt[0] -= seconds;
    }
    if (newt[0] < sp.ats[0] || newt[0] > sp.ats[sp.timecnt - 1]) {
      return null; // "cannot happen"
    }
    result = localsub(sp, newt, tmp);
    if (result) {
      let newy: number = 0;
      newy = result.tm_year;
      if (t[0] < sp.ats[0]) {
        newy -= years;
      } else {
        newy += years;
      }
      if (!(INT_MIN <= newy && newy <= INT_MAX)) {
        return null;
      }
      result.tm_year = newy | 0;
    }
    return result;
  }
  if (sp.timecnt === 0 || t[0] < sp.ats[0]) {
    i = sp.defaulttype;
  } else {
    let lo: number = 1;
    let hi: number = sp.timecnt;
    while (lo < hi) {
      const mid: number = lo + hi >> 1;
      if (t[0] < sp.ats[mid]) {
        hi = mid;
      } else {
        lo = mid + 1;
      }
    }
    i = sp.types.$u8(lo - 1);
  }
  ttisp = sp.ttis[i];
  // To get (wrong) behavior that's compatible with System V Release 2.0
  // you'd replace the statement below with t += ttisp->tt_utoff;
  // timesub(&t, 0L, sp, tmp);
  result = timesub(t, ttisp.tt_utoff, sp, tmp);
  if (result) {
    result.tm_isdst = +ttisp.tt_isdst;
    result.tm_zone = sp.chars.$add(ttisp.tt_desigidx);
  }
  return result;
}

export function pg_localtime(timep: Arr<pg_time_t>, tz: pg_tz): pg_tm {
  return localsub(tz.state, timep, tm);
}

/**
 * gmtsub is to gmtime as localsub is to localtime.
 *
 * Except we have a private "struct state" for GMT, so no sp is passed in.
 */
let gmtsub$gmtptr: state = null;

export function gmtsub(timep: Arr<pg_time_t>, offset: number, tmp: pg_tm): pg_tm {
  let result: pg_tm = null;
  // GMT timezone state data is kept here
  if (gmtsub$gmtptr === null) {
    // Allocate on first use
    gmtsub$gmtptr = new state();
    if (gmtsub$gmtptr === null) {
      return null; // errno should be set by malloc
    }
    gmtload(gmtsub$gmtptr);
  }
  result = timesub(timep, offset, gmtsub$gmtptr, tmp);
  // Could get fancy here and deliver something such as "+xx" or "-xx" if
  // offset is non-zero, but this is no time for a treasure hunt.
  if (offset !== 0) {
    tmp.tm_zone = wildabbr;
  } else {
    tmp.tm_zone = gmtsub$gmtptr.chars;
  }
  return result;
}

export function pg_gmtime(timep: Arr<pg_time_t>): pg_tm {
  return gmtsub(timep, 0, tm);
}

/**
 * Return the number of leap years through the end of the given year
 * where, to make the math easy, the answer for year zero is defined as zero.
 */
export function leaps_thru_end_of_nonneg(y: number): number {
  return Math.trunc(y / 4) - Math.trunc(y / 100) + Math.trunc(y / 400);
}

export function leaps_thru_end_of(y: number): number {
  return y < 0 ? -1 - leaps_thru_end_of_nonneg(-1 - y) : leaps_thru_end_of_nonneg(y);
}

export function timesub(timep: Arr<pg_time_t>, offset: number, sp: state, tmp: pg_tm): pg_tm {
  if ((sp === null || sp.leapcnt === 0) && Math.abs(timep[0]) < 1e11) {
    setLocal(tmp, timep[0], offset);
    return tmp;
  }
  let lp: lsinfo = null;
  let tdays: pg_time_t = 0;
  let idays: number = 0;
  let rem: number = 0;
  let y = [0];
  let ip: Arr<number> = null;
  let corr: number = 0;
  let hit: boolean = false;
  let i: number = 0;
  out_of_range: { // unsigned would be so 2003
    corr = 0;
    hit = false;
    i = sp === null ? 0 : sp.leapcnt;
    while (--i >= 0) {
      lp = sp.lsis[i];
      if (timep[0] >= lp.ls_trans) {
        corr = lp.ls_corr;
        hit = timep[0] === lp.ls_trans && (i === 0 ? 0 : lsinfo.at(lp, -1).ls_corr) < corr;
        break;
      }
    }
    y[0] = EPOCH_YEAR;
    tdays = Math.trunc(timep[0] / SECSPERDAY);
    rem = timep[0] % SECSPERDAY;
    while (tdays < 0 || tdays >= year_lengths[+(y[0] % 4 === 0 && (y[0] % 100 !== 0 || y[0] % 400 === 0))]) {
      const newy = [0];
      let tdelta: pg_time_t = 0;
      let idelta: number = 0;
      let leapdays: number = 0;
      tdelta = Math.trunc(tdays / DAYSPERLYEAR);
      if (!(INT_MIN <= tdelta && tdelta <= INT_MAX)) {
        break out_of_range;
      }
      idelta = tdelta | 0;
      if (idelta === 0) {
        idelta = tdays < 0 ? -1 : 1;
      }
      newy[0] = y[0];
      if (increment_overflow(newy, idelta)) {
        break out_of_range;
      }
      leapdays = leaps_thru_end_of(newy[0] - 1) - leaps_thru_end_of(y[0] - 1);
      tdays -= (newy[0] - y[0]) * DAYSPERNYEAR;
      tdays -= leapdays;
      y[0] = newy[0];
    }
    // Given the range, we can now fearlessly cast...
    idays = tdays | 0;
    rem += offset - corr;
    while (rem < 0) {
      rem += 86400;
      --idays;
    }
    while (rem >= SECSPERDAY) {
      rem -= 86400;
      ++idays;
    }
    while (idays < 0) {
      if (increment_overflow(y, -1)) {
        break out_of_range;
      }
      idays += year_lengths[+(y[0] % 4 === 0 && (y[0] % 100 !== 0 || y[0] % 400 === 0))];
    }
    while (idays >= year_lengths[+(y[0] % 4 === 0 && (y[0] % 100 !== 0 || y[0] % 400 === 0))]) {
      idays -= year_lengths[+(y[0] % 4 === 0 && (y[0] % 100 !== 0 || y[0] % 400 === 0))];
      if (increment_overflow(y, 1)) {
        break out_of_range;
      }
    }
    tmp.tm_year = y[0];
    if (increment_overflow(tmp.tm_year$, -TM_YEAR_BASE)) {
      break out_of_range;
    }
    tmp.tm_yday = idays;
    // The "extra" mods below avoid overflow problems.
    tmp.tm_wday = EPOCH_WDAY + (y[0] - EPOCH_YEAR) % DAYSPERWEEK * (DAYSPERNYEAR % DAYSPERWEEK) + leaps_thru_end_of(y[0] - 1) - leaps_thru_end_of(EPOCH_YEAR - 1) + idays;
    tmp.tm_wday = tmp.tm_wday % DAYSPERWEEK;
    if (tmp.tm_wday < 0) {
      tmp.tm_wday += DAYSPERWEEK;
    }
    tmp.tm_hour = Math.trunc(rem / SECSPERHOUR) | 0;
    rem = rem % SECSPERHOUR;
    tmp.tm_min = Math.trunc(rem / SECSPERMIN) | 0;
    // A positive leap second requires a special representation. This uses
    // "... ??:59:60" et seq.
    tmp.tm_sec = (rem % SECSPERMIN | 0) + +hit;
    ip = mon_lengths[+(y[0] % 4 === 0 && (y[0] % 100 !== 0 || y[0] % 400 === 0))];
    for (tmp.tm_mon = 0; idays >= ip[tmp.tm_mon]; ++tmp.tm_mon) {
      idays -= ip[tmp.tm_mon];
    }
    tmp.tm_mday = idays + 1;
    tmp.tm_isdst = 0;
    tmp.tm_gmtoff = offset;
    return tmp;
  }
  set_errno(EOVERFLOW);
  return null;
}

/** Normalize logic courtesy Paul Eggert. */
export function increment_overflow(ip: Arr<number>, j: number): boolean {
  const i: number = ip[0];
  // If i >= 0 there can only be overflow if i + j > INT_MAX
  // or if j > INT_MAX - i; given i >= 0, INT_MAX - i cannot overflow.
  // If i < 0 there can only be overflow if i + j < INT_MIN
  // or if j < INT_MIN - i; given i < 0, INT_MIN - i cannot overflow.
  if (i >= 0 ? j > INT_MAX - i : j < INT_MIN - i) {
    return true;
  }
  ip[0] += j;
  return false;
}

export function increment_overflow_time(tp: Arr<pg_time_t>, j: number): boolean {
  // This is like
  // 'if (! (TIME_T_MIN <= *tp + j && *tp + j <= TIME_T_MAX)) ...',
  // except that it does the right thing even if *tp + j would overflow.
  if (!(j < 0 ? BigInt.asIntN(64, TIME_T_MIN - BigInt(j)) <= BigInt(tp[0]) : BigInt(tp[0]) <= BigInt.asIntN(64, TIME_T_MAX - BigInt(j)))) {
    return true;
  }
  tp[0] += j;
  return false;
}

export function leapcorr(sp: state, t: pg_time_t): number {
  let lp: lsinfo = null;
  let i: number = 0;
  i = sp.leapcnt;
  while (--i >= 0) {
    lp = sp.lsis[i];
    if (t >= lp.ls_trans) {
      return lp.ls_corr;
    }
  }
  return 0;
}

/**
 * Find the next DST transition time in the given zone after the given time
 *
 * *timep and *tz are input arguments, the other parameters are output values.
 *
 * When the function result is 1, *boundary is set to the pg_time_t
 * representation of the next DST transition time after *timep,
 * *before_gmtoff and *before_isdst are set to the GMT offset and isdst
 * state prevailing just before that boundary (in particular, the state
 * prevailing at *timep), and *after_gmtoff and *after_isdst are set to
 * the state prevailing just after that boundary.
 *
 * When the function result is 0, there is no known DST transition
 * after *timep, but *before_gmtoff and *before_isdst indicate the GMT
 * offset and isdst state prevailing at *timep.  (This would occur in
 * DST-less time zones, or if a zone has permanently ceased using DST.)
 *
 * A function result of -1 indicates failure (this case does not actually
 * occur in our current implementation).
 */
export function pg_next_dst_boundary(timep: Arr<pg_time_t>, before_gmtoff: Arr<number>, before_isdst: Arr<number>, boundary: Arr<pg_time_t>, after_gmtoff: Arr<number>, after_isdst: Arr<number>, tz: pg_tz): number {
  let sp: state = null;
  let ttisp: ttinfo = null;
  let i: number = 0;
  let j: number = 0;
  const t: pg_time_t = timep[0];
  sp = tz.state;
  if (sp.timecnt === 0) {
    // non-DST zone, use the defaulttype
    ttisp = sp.ttis[sp.defaulttype];
    before_gmtoff[0] = ttisp.tt_utoff;
    before_isdst[0] = +ttisp.tt_isdst;
    return 0;
  }
  if (sp.goback && t < sp.ats[0] || sp.goahead && t > sp.ats[sp.timecnt - 1]) {
    // For values outside the transition table, extrapolate
    const newt = [t];
    let seconds: pg_time_t = 0;
    let tcycles: pg_time_t = 0;
    let icycles: bigint = 0n;
    let result: number = 0;
    if (t < sp.ats[0]) {
      seconds = sp.ats[0] - t;
    } else {
      seconds = t - sp.ats[sp.timecnt - 1];
    }
    --seconds;
    tcycles = Math.trunc(Math.trunc(seconds / YEARSPERREPEAT) / AVGSECSPERYEAR);
    ++tcycles;
    icycles = BigInt(tcycles);
    if (BigInt.asIntN(64, BigInt(tcycles) - icycles) >= 1n || BigInt.asIntN(64, icycles - BigInt(tcycles)) >= 1n) {
      return -1;
    }
    seconds = Number(icycles);
    seconds *= YEARSPERREPEAT;
    seconds *= AVGSECSPERYEAR;
    if (t < sp.ats[0]) {
      newt[0] += seconds;
    } else {
      newt[0] -= seconds;
    }
    if (newt[0] < sp.ats[0] || newt[0] > sp.ats[sp.timecnt - 1]) {
      return -1; // "cannot happen"
    }
    result = pg_next_dst_boundary(newt, before_gmtoff, before_isdst, boundary, after_gmtoff, after_isdst, tz);
    if (t < sp.ats[0]) {
      boundary[0] -= seconds;
    } else {
      boundary[0] += seconds;
    }
    return result;
  }
  if (t >= sp.ats[sp.timecnt - 1]) {
    // No known transition > t, so use last known segment's type
    i = sp.types.$u8(sp.timecnt - 1);
    ttisp = sp.ttis[i];
    before_gmtoff[0] = ttisp.tt_utoff;
    before_isdst[0] = +ttisp.tt_isdst;
    return 0;
  }
  if (t < sp.ats[0]) {
    // For "before", use the defaulttype
    ttisp = sp.ttis[sp.defaulttype];
    before_gmtoff[0] = ttisp.tt_utoff;
    before_isdst[0] = +ttisp.tt_isdst;
    boundary[0] = sp.ats[0];
    // And for "after", use the first segment's type
    i = sp.types.$u8(0);
    ttisp = sp.ttis[i];
    after_gmtoff[0] = ttisp.tt_utoff;
    after_isdst[0] = +ttisp.tt_isdst;
    return 1;
  }
  {
    // Else search to find the boundary following t
    let lo: number = 1;
    let hi: number = sp.timecnt - 1;
    while (lo < hi) {
      const mid: number = lo + hi >> 1;
      if (t < sp.ats[mid]) {
        hi = mid;
      } else {
        lo = mid + 1;
      }
    }
    i = lo;
  }
  j = sp.types.$u8(i - 1);
  ttisp = sp.ttis[j];
  before_gmtoff[0] = ttisp.tt_utoff;
  before_isdst[0] = +ttisp.tt_isdst;
  boundary[0] = sp.ats[i];
  j = sp.types.$u8(i);
  ttisp = sp.ttis[j];
  after_gmtoff[0] = ttisp.tt_utoff;
  after_isdst[0] = +ttisp.tt_isdst;
  return 1;
}

/**
 * Identify a timezone abbreviation's meaning in the given zone
 *
 * Determine the GMT offset and DST flag associated with the abbreviation.
 * This is generally used only when the abbreviation has actually changed
 * meaning over time; therefore, we also take a UTC cutoff time, and return
 * the meaning in use at or most recently before that time, or the meaning
 * in first use after that time if the abbrev was never used before that.
 *
 * On success, returns true and sets *gmtoff and *isdst.  If the abbreviation
 * was never used at all in this zone, returns false.
 *
 * Note: abbrev is matched case-sensitively; it should be all-upper-case.
 */
export function pg_interpret_timezone_abbrev(abbrev: Ptr, timep: Arr<pg_time_t>, gmtoff: Arr<number>, isdst: Arr<number>, tz: pg_tz): boolean {
  let sp: state = null;
  let abbrs: Ptr = null;
  let ttisp: ttinfo = null;
  let abbrind: number = 0;
  let cutoff: number = 0;
  let i: number = 0;
  const t: pg_time_t = timep[0];
  sp = tz.state;
  // Locate the abbreviation in the zone's abbreviation list.  We assume
  // there are not duplicates in the list.
  abbrs = sp.chars;
  abbrind = 0;
  while (abbrind < sp.charcnt) {
    if (strcmp(abbrev, abbrs.$add(abbrind)) === 0) {
      break;
    }
    while (abbrs.$m.i8[abbrs.$o + abbrind] !== 0 /* \x0 */) {
      abbrind++;
    }
    abbrind++;
  }
  if (abbrind >= sp.charcnt) {
    return false; // not there!
  }
  {
    // Unlike pg_next_dst_boundary, we needn't sweat about extrapolation
    // (goback/goahead zones).  Finding the newest or oldest meaning of the
    // abbreviation should get us what we want, since extrapolation would just
    // be repeating the newest or oldest meanings.
    //
    // Use binary search to locate the first transition > cutoff time.  (Note
    // that sp->timecnt could be zero, in which case this loop does nothing
    // and only the defaulttype entry will be checked.)
    let lo: number = 0;
    let hi: number = sp.timecnt;
    while (lo < hi) {
      const mid: number = lo + hi >> 1;
      if (t < sp.ats[mid]) {
        hi = mid;
      } else {
        lo = mid + 1;
      }
    }
    cutoff = lo;
  }
  // Scan backwards to find the latest interval using the given abbrev
  // before the cutoff time.
  for (i = cutoff - 1; i >= 0; i--) {
    ttisp = sp.ttis[sp.types.$u8(i)];
    if (ttisp.tt_desigidx === abbrind) {
      gmtoff[0] = ttisp.tt_utoff;
      isdst[0] = +ttisp.tt_isdst;
      return true;
    }
  }
  // Not found yet; check the defaulttype, which is notionally the era
  // before any of the entries in sp->types[].
  ttisp = sp.ttis[sp.defaulttype];
  if (ttisp.tt_desigidx === abbrind) {
    gmtoff[0] = ttisp.tt_utoff;
    isdst[0] = +ttisp.tt_isdst;
    return true;
  }
  // Not there, so scan forwards to find the first one after the cutoff.
  for (i = cutoff; i < sp.timecnt; i++) {
    ttisp = sp.ttis[sp.types.$u8(i)];
    if (ttisp.tt_desigidx === abbrind) {
      gmtoff[0] = ttisp.tt_utoff;
      isdst[0] = +ttisp.tt_isdst;
      return true;
    }
  }
  return false; // hm, not actually used in any interval?
}

/**
 * Detect whether a timezone abbreviation is defined within the given zone.
 *
 * This is similar to pg_interpret_timezone_abbrev() but is not concerned
 * with a specific point in time.  We want to know if the abbreviation is
 * known at all, and if so whether it has one meaning or several.
 *
 * Returns true if the abbreviation is known, false if not.
 * If the abbreviation is known and has a single meaning (only one value
 * of gmtoff/isdst), sets *isfixed = true and sets *gmtoff and *isdst.
 * If there are multiple meanings, sets *isfixed = false.
 *
 * Note: abbrev is matched case-sensitively; it should be all-upper-case.
 */
export function pg_timezone_abbrev_is_known(abbrev: Ptr, isfixed: Arr<boolean>, gmtoff: Arr<number>, isdst: Arr<number>, tz: pg_tz): boolean {
  let result: boolean = false;
  const sp: state = tz.state;
  let abbrs: Ptr = null;
  let abbrind: number = 0;
  // Locate the abbreviation in the zone's abbreviation list.  We assume
  // there are not duplicates in the list.
  abbrs = sp.chars;
  abbrind = 0;
  while (abbrind < sp.charcnt) {
    if (strcmp(abbrev, abbrs.$add(abbrind)) === 0) {
      break;
    }
    while (abbrs.$m.i8[abbrs.$o + abbrind] !== 0 /* \x0 */) {
      abbrind++;
    }
    abbrind++;
  }
  if (abbrind >= sp.charcnt) {
    return false; // definitely not there
  }
  // Scan the ttinfo array to find uses of the abbreviation.
  for (let i: number = 0; i < sp.typecnt; i++) {
    const ttisp: ttinfo = sp.ttis[i];
    if (ttisp.tt_desigidx === abbrind) {
      if (!result) {
        // First usage
        isfixed[0] = true; // for the moment
        gmtoff[0] = ttisp.tt_utoff;
        isdst[0] = +ttisp.tt_isdst;
        result = true;
      } else {
        // Second or later usage, does it match?
        if (gmtoff[0] !== ttisp.tt_utoff || isdst[0] !== +ttisp.tt_isdst) {
          isfixed[0] = false;
          break;
          // no point in looking further
        }
      }
    }
  }
  return result;
}

/**
 * Iteratively fetch all the abbreviations used in the given time zone.
 *
 * *indx is a state counter that the caller must initialize to zero
 * before the first call, and not touch between calls.
 *
 * Returns the next known abbreviation, or NULL if there are no more.
 *
 * Note: the caller typically applies pg_interpret_timezone_abbrev()
 * to each result.  While that nominally results in O(N^2) time spent
 * searching the sp->chars[] array, we don't expect any zone to have
 * enough abbreviations to make that meaningful.
 */
export function pg_get_next_timezone_abbrev(indx: Arr<number>, tz: pg_tz): Ptr {
  let result: Ptr = null;
  const sp: state = tz.state;
  let abbrs: Ptr = null;
  let abbrind: number = 0;
  // If we're still in range, the result is the current abbrev.
  abbrs = sp.chars;
  abbrind = indx[0];
  if (abbrind < 0 || abbrind >= sp.charcnt) {
    return null;
  }
  result = abbrs.$add(abbrind);
  // Advance *indx past this abbrev and its trailing null.
  while (abbrs.$m.i8[abbrs.$o + abbrind] !== 0 /* \x0 */) {
    abbrind++;
  }
  abbrind++;
  indx[0] = abbrind;
  return result;
}

/**
 * If the given timezone uses only one GMT offset, store that offset
 * into *gmtoff and return true, else return false.
 */
export function pg_get_timezone_offset(tz: pg_tz, gmtoff: Arr<number>): boolean {
  // The zone could have more than one ttinfo, if it's historically used
  // more than one abbreviation.  We return true as long as they all have
  // the same gmtoff.
  let sp: state = null;
  let i: number = 0;
  sp = tz.state;
  for (i = 1; i < sp.typecnt; i++) {
    if (sp.ttis[i].tt_utoff !== sp.ttis[0].tt_utoff) {
      return false;
    }
  }
  gmtoff[0] = sp.ttis[0].tt_utoff;
  return true;
}

/** Return the name of the current timezone */
export function pg_get_timezone_name(tz: pg_tz): Ptr {
  if (tz) {
    return tz.TZname;
  }
  return null;
}

/**
 * Check whether timezone is acceptable.
 *
 * What we are doing here is checking for leap-second-aware timekeeping.
 * We need to reject such TZ settings because they'll wreak havoc with our
 * date/time arithmetic.
 */
export function pg_tz_acceptable(tz: pg_tz): boolean {
  let tt: pg_tm = null;
  const time2000 = [0];
  // To detect leap-second timekeeping, run pg_localtime for what should be
  // GMT midnight, 2000-01-01.  Insist that the tm_sec value be zero; any
  // other result has to be due to leap seconds.
  time2000[0] = (POSTGRES_EPOCH_JDATE - UNIX_EPOCH_JDATE) * SECS_PER_DAY;
  tt = pg_localtime(time2000, tz);
  if (tt === null || tt.tm_sec !== 0) {
    return false;
  }
  return true;
}

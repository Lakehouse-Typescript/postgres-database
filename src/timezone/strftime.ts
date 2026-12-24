// Convert a broken-down timestamp to a string.
import { EOVERFLOW, ERANGE } from '../include/system.ts';
import { $, Arr, Layout, Ptr, Struct, elemAt, memOf, newArray, newBytes, offOf, ptrTo, samePtr, setArr, struct, zeroArr } from '../runtime/c.ts';
import { errno, set_errno } from '../runtime/libc.ts';
import { pg_sprintf } from '../runtime/printf.ts';
import { DAYSPERLYEAR, DAYSPERNYEAR, DAYSPERWEEK, HOURSPERDAY, MINSPERHOUR, MONSPERYEAR, SECSPERMIN, TM_YEAR_BASE } from './private.ts';
import type { pg_tm } from '../include/pgtime.ts';

export const DIVISOR = 100;

export type warn = number;
export const IN_NONE: number = 0;
export const IN_SOME: number = 1;
export const IN_THIS: number = 2;
export const IN_ALL: number = 3;

export class lc_time_T extends Struct {
  mon: Arr<Ptr> = newArray(12, null);
  month: Arr<Ptr> = newArray(12, null);
  wday: Arr<Ptr> = newArray(7, null);
  weekday: Arr<Ptr> = newArray(7, null);
  X_fmt: Ptr = null;
  x_fmt: Ptr = null;
  c_fmt: Ptr = null;
  am: Ptr = null;
  pm: Ptr = null;
  date_fmt: Ptr = null;
  $copy(s: any): void { setArr(this.mon, s.mon, 12); setArr(this.month, s.month, 12); setArr(this.wday, s.wday, 7); setArr(this.weekday, s.weekday, 7); this.X_fmt = s.X_fmt; this.x_fmt = s.x_fmt; this.c_fmt = s.c_fmt; this.am = s.am; this.pm = s.pm; this.date_fmt = s.date_fmt; }
  $clear(): void { zeroArr(this.mon, "ptr", 12, null); zeroArr(this.month, "ptr", 12, null); zeroArr(this.wday, "ptr", 7, null); zeroArr(this.weekday, "ptr", 7, null); this.X_fmt = null; this.x_fmt = null; this.c_fmt = null; this.am = null; this.pm = null; this.date_fmt = null; }
  static at(p: lc_time_T, i: number): lc_time_T { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 352;
  static $layout: Layout = [["mon", 0, "ptr[]", 12], ["month", 96, "ptr[]", 12], ["wday", 192, "ptr[]", 7], ["weekday", 248, "ptr[]", 7], ["X_fmt", 304, "ptr", 0], ["x_fmt", 312, "ptr", 0], ["c_fmt", 320, "ptr", 0], ["am", 328, "ptr", 0], ["pm", 336, "ptr", 0], ["date_fmt", 344, "ptr", 0]];
}

// Copyright 1989 The Regents of the University of California.
// All rights reserved.
//
// Redistribution and use in source and binary forms, with or without
// modification, are permitted provided that the following conditions
// are met:
// 1. Redistributions of source code must retain the above copyright
//   notice, this list of conditions and the following disclaimer.
// 2. Redistributions in binary form must reproduce the above copyright
//   notice, this list of conditions and the following disclaimer in the
//   documentation and/or other materials provided with the distribution.
// 3. Neither the name of the University nor the names of its contributors
//   may be used to endorse or promote products derived from this software
//   without specific prior written permission.
//
// THIS SOFTWARE IS PROVIDED BY THE REGENTS AND CONTRIBUTORS "AS IS" AND
// ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
// IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE
// ARE DISCLAIMED.  IN NO EVENT SHALL THE REGENTS OR CONTRIBUTORS BE LIABLE
// FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
// DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS
// OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION)
// HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT
// LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY
// OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF
// SUCH DAMAGE.
// Based on the UCB version with the copyright notice appearing above.
//
// This is ANSIish only when "multibyte character == plain character".
//
// IDENTIFICATION
//   src/timezone/strftime.c
export const C_time_locale: lc_time_T = struct(lc_time_T, { mon: [$("Jan"), $("Feb"), $("Mar"), $("Apr"), $("May"), $("Jun"), $("Jul"), $("Aug"), $("Sep"), $("Oct"), $("Nov"), $("Dec")], month: [$("January"), $("February"), $("March"), $("April"), $("May"), $("June"), $("July"), $("August"), $("September"), $("October"), $("November"), $("December")], wday: [$("Sun"), $("Mon"), $("Tue"), $("Wed"), $("Thu"), $("Fri"), $("Sat")], weekday: [$("Sunday"), $("Monday"), $("Tuesday"), $("Wednesday"), $("Thursday"), $("Friday"), $("Saturday")], X_fmt: $("%H:%M:%S"), x_fmt: $("%m/%d/%y"), c_fmt: $("%a %b %e %T %Y"), am: $("AM"), pm: $("PM"), date_fmt: $("%a %b %e %H:%M:%S %Z %Y") });

// X_fmt

// x_fmt
//
// C99 and later require this format. Using just numbers (as here) makes
// Quakers happier; it's also compatible with SVR4.

// c_fmt
//
// C99 and later require this format. Previously this code used "%D %X",
// but we now conform to C99. Note that "%a %b %d %H:%M:%S %Y" is used by
// Solaris 2.3.

// am

// pm

// date_fmt

/**
 * Convert timestamp t to string s, a caller-allocated buffer of size maxsize,
 * using the given format pattern.
 *
 * Unlike standard strftime(), we guarantee to provide a null-terminated
 * result even on failure, so long as maxsize > 0.  If we overrun the buffer,
 * return an empty string rather than risking mis-encoded multibyte output.
 * (Since this module only supports C locale, you might think multibyte
 * characters are impossible --- but the time zone name printed by %Z comes
 * from outside and could contain such.)
 *
 * See also timestamptz_to_str.
 */
export function pg_strftime(s: Ptr, maxsize: number, format: Ptr, t: pg_tm): number {
  let p: Ptr = null;
  const saved_errno: number = errno;
  const warn = [IN_NONE];
  p = _fmt(format, t, s, s.$add(maxsize), warn);
  if (p === null) {
    set_errno(EOVERFLOW);
    if (maxsize > 0) {
      s.$m.i8[s.$o] = 0 /* \x0 */;
    }
    return 0;
  }
  if (samePtr(p, s.$add(maxsize))) {
    set_errno(ERANGE);
    if (maxsize > 0) {
      s.$m.i8[s.$o] = 0 /* \x0 */;
    }
    return 0;
  }
  p.$m.i8[p.$o] = 0 /* \x0 */;
  set_errno(saved_errno);
  return p.$o - s.$o;
}

export function _fmt(format_in: Ptr, t: pg_tm, pt_in: Ptr, ptlim: Ptr, warnp: Arr<number>): Ptr {
  let $tmp: Ptr;
  let format$ = memOf(format_in), format = offOf(format_in);
  let pt$ = memOf(pt_in), pt = offOf(pt_in);
  loop: for (; format$.i8[format]; ptrTo(format$, ++format)) {
    if (format$.i8[format] === 37 /* '%' */) {
      label$again: for (;;) {
        switch (format$.i8[++format]) {
          case 0 /* \x0 */:
            --format;
            break;
          case 65 /* 'A' */:
            pt$ = memOf($tmp = _add(t.tm_wday < 0 || t.tm_wday >= DAYSPERWEEK ? $("?") : C_time_locale.weekday[t.tm_wday], ptrTo(pt$, pt), ptlim)), pt = offOf($tmp);
            continue loop;
          case 97 /* 'a' */:
            pt$ = memOf($tmp = _add(t.tm_wday < 0 || t.tm_wday >= DAYSPERWEEK ? $("?") : C_time_locale.wday[t.tm_wday], ptrTo(pt$, pt), ptlim)), pt = offOf($tmp);
            continue loop;
          case 66 /* 'B' */:
            pt$ = memOf($tmp = _add(t.tm_mon < 0 || t.tm_mon >= MONSPERYEAR ? $("?") : C_time_locale.month[t.tm_mon], ptrTo(pt$, pt), ptlim)), pt = offOf($tmp);
            continue loop;
          case 98 /* 'b' */:
          case 104 /* 'h' */:
            pt$ = memOf($tmp = _add(t.tm_mon < 0 || t.tm_mon >= MONSPERYEAR ? $("?") : C_time_locale.mon[t.tm_mon], ptrTo(pt$, pt), ptlim)), pt = offOf($tmp);
            continue loop;
          case 67 /* 'C' */:
            // %C used to do a... _fmt("%a %b %e %X %Y", t);
            // ...whereas now POSIX 1003.2 calls for something
            // completely different. (ado, 1993-05-24)
            pt$ = memOf($tmp = _yconv(t.tm_year, TM_YEAR_BASE, true, false, ptrTo(pt$, pt), ptlim)), pt = offOf($tmp);
            continue loop;
          case 99 /* 'c' */:
            {
              const warn2 = [IN_SOME];
              pt$ = memOf($tmp = _fmt(C_time_locale.c_fmt, t, ptrTo(pt$, pt), ptlim, warn2)), pt = offOf($tmp);
              if (warn2[0] === IN_ALL) {
                warn2[0] = IN_THIS;
              }
              if (warn2[0] > warnp[0]) {
                warnp[0] = warn2[0];
              }
            }
            continue loop;
          case 68 /* 'D' */:
            pt$ = memOf($tmp = _fmt($("%m/%d/%y"), t, ptrTo(pt$, pt), ptlim, warnp)), pt = offOf($tmp);
            continue loop;
          case 100 /* 'd' */:
            pt$ = memOf($tmp = _conv(t.tm_mday, $("%02d"), ptrTo(pt$, pt), ptlim)), pt = offOf($tmp);
            continue loop;
          case 69 /* 'E' */:
          case 79 /* 'O' */:
            // Locale modifiers of C99 and later. The sequences %Ec
            // %EC %Ex %EX %Ey %EY %Od %oe %OH %OI %Om %OM %OS %Ou %OU
            // %OV %Ow %OW %Oy are supposed to provide alternative
            // representations.
            continue label$again;
          case 101 /* 'e' */:
            pt$ = memOf($tmp = _conv(t.tm_mday, $("%2d"), ptrTo(pt$, pt), ptlim)), pt = offOf($tmp);
            continue loop;
          case 70 /* 'F' */:
            pt$ = memOf($tmp = _fmt($("%Y-%m-%d"), t, ptrTo(pt$, pt), ptlim, warnp)), pt = offOf($tmp);
            continue loop;
          case 72 /* 'H' */:
            pt$ = memOf($tmp = _conv(t.tm_hour, $("%02d"), ptrTo(pt$, pt), ptlim)), pt = offOf($tmp);
            continue loop;
          case 73 /* 'I' */:
            pt$ = memOf($tmp = _conv(t.tm_hour % 12 ? t.tm_hour % 12 : 12, $("%02d"), ptrTo(pt$, pt), ptlim)), pt = offOf($tmp);
            continue loop;
          case 106 /* 'j' */:
            pt$ = memOf($tmp = _conv(t.tm_yday + 1, $("%03d"), ptrTo(pt$, pt), ptlim)), pt = offOf($tmp);
            continue loop;
          case 107 /* 'k' */:
            // This used to be... _conv(t->tm_hour % 12 ? t->tm_hour %
            // 12 : 12, 2, ' '); ...and has been changed to the below
            // to match SunOS 4.1.1 and Arnold Robbins' strftime
            // version 3.0. That is, "%k" and "%l" have been swapped.
            // (ado, 1993-05-24)
            pt$ = memOf($tmp = _conv(t.tm_hour, $("%2d"), ptrTo(pt$, pt), ptlim)), pt = offOf($tmp);
            continue loop;
          // defined KITCHEN_SINK
          case 108 /* 'l' */:
            // This used to be... _conv(t->tm_hour, 2, ' '); ...and
            // has been changed to the below to match SunOS 4.1.1 and
            // Arnold Robbin's strftime version 3.0. That is, "%k" and
            // "%l" have been swapped. (ado, 1993-05-24)
            pt$ = memOf($tmp = _conv(t.tm_hour % 12 ? t.tm_hour % 12 : 12, $("%2d"), ptrTo(pt$, pt), ptlim)), pt = offOf($tmp);
            continue loop;
          case 77 /* 'M' */:
            pt$ = memOf($tmp = _conv(t.tm_min, $("%02d"), ptrTo(pt$, pt), ptlim)), pt = offOf($tmp);
            continue loop;
          case 109 /* 'm' */:
            pt$ = memOf($tmp = _conv(t.tm_mon + 1, $("%02d"), ptrTo(pt$, pt), ptlim)), pt = offOf($tmp);
            continue loop;
          case 110 /* 'n' */:
            pt$ = memOf($tmp = _add($("\n"), ptrTo(pt$, pt), ptlim)), pt = offOf($tmp);
            continue loop;
          case 112 /* 'p' */:
            pt$ = memOf($tmp = _add(t.tm_hour >= Math.trunc(HOURSPERDAY / 2) ? C_time_locale.pm : C_time_locale.am, ptrTo(pt$, pt), ptlim)), pt = offOf($tmp);
            continue loop;
          case 82 /* 'R' */:
            pt$ = memOf($tmp = _fmt($("%H:%M"), t, ptrTo(pt$, pt), ptlim, warnp)), pt = offOf($tmp);
            continue loop;
          case 114 /* 'r' */:
            pt$ = memOf($tmp = _fmt($("%I:%M:%S %p"), t, ptrTo(pt$, pt), ptlim, warnp)), pt = offOf($tmp);
            continue loop;
          case 83 /* 'S' */:
            pt$ = memOf($tmp = _conv(t.tm_sec, $("%02d"), ptrTo(pt$, pt), ptlim)), pt = offOf($tmp);
            continue loop;
          case 84 /* 'T' */:
            pt$ = memOf($tmp = _fmt($("%H:%M:%S"), t, ptrTo(pt$, pt), ptlim, warnp)), pt = offOf($tmp);
            continue loop;
          case 116 /* 't' */:
            pt$ = memOf($tmp = _add($("\t"), ptrTo(pt$, pt), ptlim)), pt = offOf($tmp);
            continue loop;
          case 85 /* 'U' */:
            pt$ = memOf($tmp = _conv(Math.trunc((t.tm_yday + DAYSPERWEEK - t.tm_wday) / DAYSPERWEEK), $("%02d"), ptrTo(pt$, pt), ptlim)), pt = offOf($tmp);
            continue loop;
          case 117 /* 'u' */:
            // From Arnold Robbins' strftime version 3.0: "ISO 8601:
            // Weekday as a decimal number [1 (Monday) - 7]" (ado,
            // 1993-05-24)
            pt$ = memOf($tmp = _conv(t.tm_wday === 0 ? DAYSPERWEEK : t.tm_wday, $("%d"), ptrTo(pt$, pt), ptlim)), pt = offOf($tmp);
            continue loop;
          case 86 /* 'V' */: // ISO 8601 week number
          case 71 /* 'G' */: // ISO 8601 year (four digits)
          case 103 /* 'g' */: // ISO 8601 year (two digits)
            {
              // From Arnold Robbins' strftime version 3.0: "the week number of the
              // year (the first Monday as the first day of week 1) as a decimal number
              // (01-53)."
              // (ado, 1993-05-24)
              //
              // From <https://www.cl.cam.ac.uk/~mgk25/iso-time.html> by Markus Kuhn:
              // "Week 01 of a year is per definition the first week which has the
              // Thursday in this year, which is equivalent to the week which contains
              // the fourth day of January. In other words, the first week of a new year
              // is the week which has the majority of its days in the new year. Week 01
              // might also contain days from the previous year and the week before week
              // 01 of a year is the last week (52 or 53) of the previous year even if
              // it contains days from the new year. A week starts with Monday (day 1)
              // and ends with Sunday (day 7). For example, the first week of the year
              // 1997 lasts from 1996-12-30 to 1997-01-05..."
              // (ado, 1996-01-02)
              let year: number = 0;
              let base: number = 0;
              let yday: number = 0;
              let wday: number = 0;
              let w: number = 0;
              year = t.tm_year;
              base = TM_YEAR_BASE;
              yday = t.tm_yday;
              wday = t.tm_wday;
              for (;;) {
                let len: number = 0;
                let bot: number = 0;
                let top: number = 0;
                len = (year % 400 + base % 400) % 4 === 0 && ((year % 400 + base % 400) % 100 !== 0 || (year % 400 + base % 400) % 400 === 0) ? DAYSPERLYEAR : DAYSPERNYEAR;
                // What yday (-3 ... 3) does the ISO year begin
                // on?
                bot = (yday + 11 - wday) % DAYSPERWEEK - 3;
                // What yday does the NEXT ISO year begin on?
                top = bot - len % DAYSPERWEEK;
                if (top < -3) {
                  top += DAYSPERWEEK;
                }
                top += len;
                if (yday >= top) {
                  ++base;
                  w = 1;
                  break;
                }
                if (yday >= bot) {
                  w = 1 + Math.trunc((yday - bot) / DAYSPERWEEK);
                  break;
                }
                --base;
                yday += (year % 400 + base % 400) % 4 === 0 && ((year % 400 + base % 400) % 100 !== 0 || (year % 400 + base % 400) % 400 === 0) ? DAYSPERLYEAR : DAYSPERNYEAR;
              }
              if (format$.i8[format] === 86 /* 'V' */) {
                pt$ = memOf($tmp = _conv(w, $("%02d"), ptrTo(pt$, pt), ptlim)), pt = offOf($tmp);
              } else if (format$.i8[format] === 103 /* 'g' */) {
                warnp[0] = IN_ALL;
                pt$ = memOf($tmp = _yconv(year, base, false, true, ptrTo(pt$, pt), ptlim)), pt = offOf($tmp);
              } else {
                pt$ = memOf($tmp = _yconv(year, base, true, true, ptrTo(pt$, pt), ptlim)), pt = offOf($tmp);
              }
            }
            continue loop;
          case 118 /* 'v' */:
            // From Arnold Robbins' strftime version 3.0: "date as
            // dd-bbb-YYYY" (ado, 1993-05-24)
            pt$ = memOf($tmp = _fmt($("%e-%b-%Y"), t, ptrTo(pt$, pt), ptlim, warnp)), pt = offOf($tmp);
            continue loop;
          case 87 /* 'W' */:
            pt$ = memOf($tmp = _conv(Math.trunc((t.tm_yday + DAYSPERWEEK - (t.tm_wday ? t.tm_wday - 1 : DAYSPERWEEK - 1)) / DAYSPERWEEK), $("%02d"), ptrTo(pt$, pt), ptlim)), pt = offOf($tmp);
            continue loop;
          case 119 /* 'w' */:
            pt$ = memOf($tmp = _conv(t.tm_wday, $("%d"), ptrTo(pt$, pt), ptlim)), pt = offOf($tmp);
            continue loop;
          case 88 /* 'X' */:
            pt$ = memOf($tmp = _fmt(C_time_locale.X_fmt, t, ptrTo(pt$, pt), ptlim, warnp)), pt = offOf($tmp);
            continue loop;
          case 120 /* 'x' */:
            {
              const warn2 = [IN_SOME];
              pt$ = memOf($tmp = _fmt(C_time_locale.x_fmt, t, ptrTo(pt$, pt), ptlim, warn2)), pt = offOf($tmp);
              if (warn2[0] === IN_ALL) {
                warn2[0] = IN_THIS;
              }
              if (warn2[0] > warnp[0]) {
                warnp[0] = warn2[0];
              }
            }
            continue loop;
          case 121 /* 'y' */:
            warnp[0] = IN_ALL;
            pt$ = memOf($tmp = _yconv(t.tm_year, TM_YEAR_BASE, false, true, ptrTo(pt$, pt), ptlim)), pt = offOf($tmp);
            continue loop;
          case 89 /* 'Y' */:
            pt$ = memOf($tmp = _yconv(t.tm_year, TM_YEAR_BASE, true, true, ptrTo(pt$, pt), ptlim)), pt = offOf($tmp);
            continue loop;
          case 90 /* 'Z' */:
            if (t.tm_zone !== null) {
              pt$ = memOf($tmp = _add(t.tm_zone, ptrTo(pt$, pt), ptlim)), pt = offOf($tmp);
            }
            // C99 and later say that %Z must be replaced by the empty
            // string if the time zone abbreviation is not
            // determinable.
            continue loop;
          case 122 /* 'z' */:
            {
              let diff: number = 0;
              let sign: Ptr = null;
              let negative: boolean = false;
              if (t.tm_isdst < 0) {
                continue loop;
              }
              diff = t.tm_gmtoff;
              negative = diff < 0;
              if (diff === 0) {
                if (t.tm_zone !== null) {
                  negative = t.tm_zone.$i8(0) === 45 /* '-' */;
                }
              }
              if (negative) {
                sign = $("-");
                diff = -diff;
              } else {
                sign = $("+");
              }
              pt$ = memOf($tmp = _add(sign, ptrTo(pt$, pt), ptlim)), pt = offOf($tmp);
              diff = Math.trunc(diff / SECSPERMIN);
              diff = Math.trunc(diff / MINSPERHOUR) * 100 + diff % MINSPERHOUR;
              pt$ = memOf($tmp = _conv(diff | 0, $("%04d"), ptrTo(pt$, pt), ptlim)), pt = offOf($tmp);
            }
            continue loop;
          case 43 /* '+' */:
            pt$ = memOf($tmp = _fmt(C_time_locale.date_fmt, t, ptrTo(pt$, pt), ptlim, warnp)), pt = offOf($tmp);
            continue loop;
          case 37 /* '%' */:
          // X311J/88-090 (4.12.3.5): if conversion char is
          // undefined, behavior is undefined. Print out the
          // character itself as printf(3) also does.
          default:
            break;
        }
        break;
      }
    }
    if (samePtr(ptrTo(pt$, pt), ptlim)) {
      break;
    }
    pt$.i8[pt++] = format$.i8[format];
  }
  return ptrTo(pt$, pt);
}

export function _conv(n: number, format: Ptr, pt: Ptr, ptlim: Ptr): Ptr {
  const buf = newBytes(12);
  pg_sprintf(buf, format, n);
  return _add(buf, pt, ptlim);
}

export function _add(str_in: Ptr, pt_in: Ptr, ptlim: Ptr): Ptr {
  let str$ = memOf(str_in), str = offOf(str_in);
  let pt$ = memOf(pt_in), pt = offOf(pt_in);
  while (pt < ptlim.$o && (pt$.i8[pt] = str$.i8[str++]) !== 0 /* \x0 */) {
    ++pt;
  }
  return ptrTo(pt$, pt);
}

/**
 * POSIX and the C Standard are unclear or inconsistent about
 * what %C and %y do if the year is negative or exceeds 9999.
 * Use the convention that %C concatenated with %y yields the
 * same output as %Y, and that %Y contains at least 4 bytes,
 * with more only if necessary.
 */
export function _yconv(a: number, b: number, convert_top: boolean, convert_yy: boolean, pt: Ptr, ptlim: Ptr): Ptr {
  let lead: number = 0;
  let trail: number = 0;
  trail = a % DIVISOR + b % DIVISOR;
  lead = Math.trunc(a / DIVISOR) + Math.trunc(b / DIVISOR) + Math.trunc(trail / DIVISOR);
  trail = trail % DIVISOR;
  if (trail < 0 && lead > 0) {
    trail += DIVISOR;
    --lead;
  } else if (lead < 0 && trail > 0) {
    trail -= DIVISOR;
    ++lead;
  }
  if (convert_top) {
    if (lead === 0 && trail < 0) {
      pt = _add($("-0"), pt, ptlim);
    } else {
      pt = _conv(lead, $("%02d"), pt, ptlim);
    }
  }
  if (convert_yy) {
    pt = _conv(trail < 0 ? -trail : trail, $("%02d"), pt, ptlim);
  }
  return pt;
}

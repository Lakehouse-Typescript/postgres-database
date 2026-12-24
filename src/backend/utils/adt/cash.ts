// cash.c
// Written by D'Arcy J.M. Cain
// darcy@druid.net
// http://www.druid.net/darcy/
//
// Functions to allow input and output of money normally but store
// and handle it as 64 bit ints
//
// A slightly modified version of this file and a discussion of the
// workings can be found in the book "Software Solutions in C" by
// Dale Schumacher, Academic Press, ISBN: 0-12-632360-7 except that
// this version handles 64 bit numbers and so can hold values up to
// $92,233,720,368,547,758.07.
//
// src/backend/utils/adt/cash.c
import { pq_begintypsend, pq_endtypsend, pq_getmsgint64 } from '../../libpq/pqformat.ts';
import { int64_to_numeric, numeric_div, numeric_int8_safe, numeric_mul_safe, numeric_round } from './numeric.ts';
import { PGLC_localeconv } from './pg_locale.ts';
import { cstring_to_text_with_len } from './varlena.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { DirectFunctionCall2Coll } from '../fmgr/fmgr.ts';
import { psprintf } from '../../../common/psprintf.ts';
import { appendStringInfo, appendStringInfoString, initStringInfo } from '../../../common/stringinfo.ts';
import { pg_abs_s64 } from '../../../include/common/int.inline.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { pq_sendint64 } from '../../../include/libpq/pqformat.inline.ts';
import { T_ErrorSaveContext } from '../../../include/nodes/nodes.ts';
import { pg_ascii_toupper } from '../../../include/port.inline.ts';
import { _ISdigit, _ISspace } from '../../../include/system.ts';
import { CashGetDatum, DatumGetCash } from '../../../include/utils/cash.inline.ts';
import { float8_div, float8_mul } from '../../../include/utils/float.inline.ts';
import { DatumGetNumeric, NumericGetDatum } from '../../../include/utils/numeric.inline.ts';
import { $, Arr, Datum, Mem, Ptr, memOf, memcpy, newBytes, offOf, ptrTo, subArr, toInt8 } from '../../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetCString, DatumGetFloat4, DatumGetFloat8, DatumGetInt16, DatumGetInt32, DatumGetInt64, DatumGetPointer, Float8GetDatum, Int32GetDatum } from '../../../runtime/datum.ts';
import { ereport, errsave } from '../../../runtime/error.ts';
import { __ctype_b_loc, rint, strlen, strncmp } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import type { NumericData } from './numeric.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { ErrorSaveContext } from '../../../include/nodes/miscnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { lconv } from '../../../include/system.ts';
import type { Cash } from '../../../include/utils/cash.ts';

/** For error reports. */
const $c = 'cash.c';

/** Private routines */
let append_num_word$small: Arr<Ptr> = [$("zero"), $("one"), $("two"), $("three"), $("four"), $("five"), $("six"), $("seven"), $("eight"), $("nine"), $("ten"), $("eleven"), $("twelve"), $("thirteen"), $("fourteen"), $("fifteen"), $("sixteen"), $("seventeen"), $("eighteen"), $("nineteen"), $("twenty"), $("thirty"), $("forty"), $("fifty"), $("sixty"), $("seventy"), $("eighty"), $("ninety")];

export function append_num_word(buf: StringInfoData, value: Cash): void {
  let big$: Arr<Ptr> = append_num_word$small, big = 18;
  const tu: number = Number(BigInt.asIntN(32, value % 100n));
  // deal with the simple cases first
  if (value <= 20n) {
    appendStringInfoString(buf, append_num_word$small[Number(value)]);
    return;
  }
  // is it an even multiple of 100?
  if (tu === 0) {
    appendStringInfo(buf, "%s hundred", append_num_word$small[Number(value / 100n)]);
    return;
  }
  // more than 99?
  if (value > 99n) {
    // is it an even multiple of 10 other than 10?
    if (value % 10n === 0n && tu > 10) {
      appendStringInfo(buf, "%s hundred %s", append_num_word$small[Number(value / 100n)], big$[big + Math.trunc(tu / 10)]);
    } else if (tu < 20) {
      appendStringInfo(buf, "%s hundred and %s", append_num_word$small[Number(value / 100n)], append_num_word$small[tu]);
    } else {
      appendStringInfo(buf, "%s hundred %s %s", append_num_word$small[Number(value / 100n)], big$[big + Math.trunc(tu / 10)], append_num_word$small[tu % 10]);
    }
  } else {
    // is it an even multiple of 10 other than 10?
    if (value % 10n === 0n && tu > 10) {
      appendStringInfoString(buf, big$[big + Math.trunc(tu / 10)]);
    } else if (tu < 20) {
      appendStringInfoString(buf, append_num_word$small[tu]);
    } else {
      appendStringInfo(buf, "%s %s", big$[big + Math.trunc(tu / 10)], append_num_word$small[tu % 10]);
    }
  }
}

export function cash_pl_cash(c1: Cash, c2: Cash): Cash {
  let $b: bigint;
  let res: Cash = 0n;
  if (($b = c1 + c2) !== (res = BigInt.asIntN(64, $b))) {
    throw ereport(21, $c, 97, 'cash_pl_cash')(errcode(50331778), errmsg("money out of range"));
  }
  return res;
}

export function cash_mi_cash(c1: Cash, c2: Cash): Cash {
  let $b: bigint;
  let res: Cash = 0n;
  if (($b = c1 - c2) !== (res = BigInt.asIntN(64, $b))) {
    throw ereport(21, $c, 110, 'cash_mi_cash')(errcode(50331778), errmsg("money out of range"));
  }
  return res;
}

export function cash_mul_float8(c: Cash, f: number): Cash {
  const res: number = rint(float8_mul(Number(c), f));
  if (Number.isNaN(res) || !(res >= -9223372036854775808 && res < -(-9223372036854775808))) {
    throw ereport(21, $c, 123, 'cash_mul_float8')(errcode(50331778), errmsg("money out of range"));
  }
  return BigInt(Math.trunc(res));
}

export function cash_div_float8(c: Cash, f: number): Cash {
  const res: number = rint(float8_div(Number(c), f));
  if (Number.isNaN(res) || !(res >= -9223372036854775808 && res < -(-9223372036854775808))) {
    throw ereport(21, $c, 136, 'cash_div_float8')(errcode(50331778), errmsg("money out of range"));
  }
  return BigInt(Math.trunc(res));
}

export function cash_mul_int64(c: Cash, i: bigint): Cash {
  let $b: bigint;
  let res: Cash = 0n;
  if (($b = c * i) !== (res = BigInt.asIntN(64, $b))) {
    throw ereport(21, $c, 149, 'cash_mul_int64')(errcode(50331778), errmsg("money out of range"));
  }
  return res;
}

export function cash_div_int64(c: Cash, i: bigint): Cash {
  if (i === 0n) {
    throw ereport(21, $c, 160, 'cash_div_int64')(errcode(33816706), errmsg("division by zero"));
  }
  // INT64_MIN / -1 is problematic, since the result can't be represented on
  // a two's-complement machine.  Some machines produce INT64_MIN, some
  // produce zero, some throw an exception.  We can dodge the problem by
  // recognizing that division by -1 is the same as negation.
  if (i === -1n) {
    if (c === -9223372036854775808n) {
      throw ereport(21, $c, 173, 'cash_div_int64')(errcode(50331778), errmsg("money out of range"));
    }
    return BigInt.asIntN(64, -c);
  }
  // No overflow is possible
  return c / i;
}

/**
 * cash_in()
 * Convert a string to a cash data type.
 * Format is [$]###[,]###[.##]
 * Examples: 123.45 $123.45 $123,456.78
 */
export function cash_in(fcinfo: FunctionCallInfoBaseData): Datum {
  let $b: bigint;
  const str: Ptr = DatumGetCString(fcinfo.args[0].value);
  const escontext: Node = fcinfo.context;
  let result: Cash = 0n;
  let value: Cash = 0n;
  let dec: Cash = 0n;
  let sgn: Cash = 1n;
  let seen_dot: boolean = false;
  let s$: Mem = memOf(str), s = offOf(str);
  let fpoint: number = 0;
  let dsymbol: number = 0;
  let ssymbol: Ptr = null;
  let psymbol: Ptr = null;
  let nsymbol: Ptr = null;
  let csymbol: Ptr = null;
  const lconvert: lconv = PGLC_localeconv();
  // frac_digits will be CHAR_MAX in some locales, notably C.  However, just
  // testing for == CHAR_MAX is risky, because of compilers like gcc that
  // "helpfully" let you alter the platform-standard definition of whether
  // char is signed or not.  If we are so unfortunate as to get compiled
  // with a nonstandard -fsigned-char or -funsigned-char switch, then our
  // idea of CHAR_MAX will not agree with libc's. The safest course is not
  // to test for CHAR_MAX at all, but to impose a range check for plausible
  // frac_digits values.
  fpoint = lconvert.frac_digits;
  if (fpoint < 0 || fpoint > 10) {
    fpoint = 2; // best guess in this case, I think
  }
  // we restrict dsymbol to be a single byte, but not the other symbols
  if (lconvert.mon_decimal_point.$i8(0) !== 0 /* \x0 */ && lconvert.mon_decimal_point.$i8(1) === 0 /* \x0 */) {
    dsymbol = lconvert.mon_decimal_point.$i8(0);
  } else {
    dsymbol = 46 /* '.' */;
  }
  if (lconvert.mon_thousands_sep.$i8(0) !== 0 /* \x0 */) {
    ssymbol = lconvert.mon_thousands_sep;
  } else {
    // ssymbol should not equal dsymbol
    ssymbol = dsymbol !== 44 /* ',' */ ? $(",") : $(".");
  }
  csymbol = lconvert.currency_symbol.$i8(0) !== 0 /* \x0 */ ? lconvert.currency_symbol : $("$");
  psymbol = lconvert.positive_sign.$i8(0) !== 0 /* \x0 */ ? lconvert.positive_sign : $("+");
  nsymbol = lconvert.negative_sign.$i8(0) !== 0 /* \x0 */ ? lconvert.negative_sign : $("-");
  // we need to add all sorts of checking here.  For now just
  // strip all leading whitespace and any leading currency symbol
  while (__ctype_b_loc()[0][s$.i8[s] & 0xff] & _ISspace) {
    s++;
  }
  if (strncmp(ptrTo(s$, s), csymbol, strlen(csymbol)) === 0) {
    s += strlen(csymbol);
  }
  while (__ctype_b_loc()[0][s$.i8[s] & 0xff] & _ISspace) {
    s++;
  }
  // a leading minus or paren signifies a negative number
  // again, better heuristics needed
  // XXX - doesn't properly check for balanced parens - djmc
  if (strncmp(ptrTo(s$, s), nsymbol, strlen(nsymbol)) === 0) {
    sgn = -1n;
    s += strlen(nsymbol);
  } else if (s$.i8[s] === 40 /* '(' */) {
    sgn = -1n;
    s++;
  } else if (strncmp(ptrTo(s$, s), psymbol, strlen(psymbol)) === 0) {
    s += strlen(psymbol);
  }
  // allow whitespace and currency symbol after the sign, too
  while (__ctype_b_loc()[0][s$.i8[s] & 0xff] & _ISspace) {
    s++;
  }
  if (strncmp(ptrTo(s$, s), csymbol, strlen(csymbol)) === 0) {
    s += strlen(csymbol);
  }
  while (__ctype_b_loc()[0][s$.i8[s] & 0xff] & _ISspace) {
    s++;
  }
  // We accumulate the absolute amount in "value" and then apply the sign at
  // the end.  (The sign can appear before or after the digits, so it would
  // be more complicated to do otherwise.)  Because of the larger range of
  // negative signed integers, we build "value" in the negative and then
  // flip the sign at the end, catching most-negative-number overflow if
  // necessary.
  for (; s$.i8[s]; ptrTo(s$, s++)) {
    // We look for digits as long as we have found less than the required
    // number of decimal places.
    if ((__ctype_b_loc()[0][s$.i8[s] & 0xff] & _ISdigit) !== 0 && (!seen_dot || dec < BigInt(fpoint))) {
      const digit: number = toInt8(s$.i8[s] - 48 /* '0' */);
      if (($b = value * 10n) !== (value = BigInt.asIntN(64, $b)) || ($b = value - BigInt(digit)) !== (value = BigInt.asIntN(64, $b))) {
        errsave(escontext, $c, 308, 'cash_in')?.(errcode(50331778), errmsg("value \"%s\" is out of range for type %s", str, "money"));
        return 0;
      }
      if (seen_dot) {
        dec++;
      }
    // decimal point? then start counting fractions...
    } else if (s$.i8[s] === dsymbol && !seen_dot) {
      seen_dot = true;
    // ignore if "thousands" separator, else we're done
    } else if (strncmp(ptrTo(s$, s), ssymbol, strlen(ssymbol)) === 0) {
      s += strlen(ssymbol) - 1;
    } else {
      break;
    }
  }
  // round off if there's another digit
  if ((__ctype_b_loc()[0][s$.i8[s] & 0xff] & _ISdigit) !== 0 && s$.i8[s] >= 53 /* '5' */) {
    // remember we build the value in the negative
    if (($b = value - 1n) !== (value = BigInt.asIntN(64, $b))) {
      errsave(escontext, $c, 333, 'cash_in')?.(errcode(50331778), errmsg("value \"%s\" is out of range for type %s", str, "money"));
      return 0;
    }
  }
  // adjust for less than required decimal places
  for (; dec < BigInt(fpoint); dec++) {
    if (($b = value * 10n) !== (value = BigInt.asIntN(64, $b))) {
      errsave(escontext, $c, 343, 'cash_in')?.(errcode(50331778), errmsg("value \"%s\" is out of range for type %s", str, "money"));
      return 0;
    }
  }
  // should only be trailing digits followed by whitespace, right paren,
  // trailing sign, and/or trailing currency symbol
  while (__ctype_b_loc()[0][s$.i8[s] & 0xff] & _ISdigit) {
    s++;
  }
  while (s$.i8[s]) {
    if ((__ctype_b_loc()[0][s$.i8[s] & 0xff] & _ISspace) !== 0 || s$.i8[s] === 41 /* ')' */) {
      s++;
    } else if (strncmp(ptrTo(s$, s), nsymbol, strlen(nsymbol)) === 0) {
      sgn = -1n;
      s += strlen(nsymbol);
    } else if (strncmp(ptrTo(s$, s), psymbol, strlen(psymbol)) === 0) {
      s += strlen(psymbol);
    } else if (strncmp(ptrTo(s$, s), csymbol, strlen(csymbol)) === 0) {
      s += strlen(csymbol);
    } else {
      errsave(escontext, $c, 370, 'cash_in')?.(errcode(33685634), errmsg("invalid input syntax for type %s: \"%s\"", "money", str));
      return 0;
    }
  }
  // If the value is supposed to be positive, flip the sign, but check for
  // the most negative number.
  if (sgn > 0n) {
    if (value === -9223372036854775808n) {
      errsave(escontext, $c, 383, 'cash_in')?.(errcode(50331778), errmsg("value \"%s\" is out of range for type %s", str, "money"));
      return 0;
    }
    result = BigInt.asIntN(64, -value);
  } else {
    result = value;
  }
  return CashGetDatum(result);
}

/**
 * cash_out()
 * Function to convert cash to a dollars and cents representation, using
 * the lc_monetary locale's formatting.
 */
export function cash_out(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  const value: Cash = DatumGetCash(fcinfo.args[0].value);
  let uvalue: bigint = 0n;
  let result: Ptr = null;
  let bufptr$: Mem = null, bufptr = 0;
  let digit_pos: number = 0;
  let points: number = 0;
  let mon_group: number = 0;
  let dsymbol: number = 0;
  let ssymbol: Ptr = null;
  let csymbol: Ptr = null;
  let signsymbol: Ptr = null;
  let sign_posn: number = 0;
  let cs_precedes: number = 0;
  let sep_by_space: number = 0;
  const lconvert: lconv = PGLC_localeconv();
  // see comments about frac_digits in cash_in()
  points = lconvert.frac_digits;
  if (points < 0 || points > 10) {
    points = 2; // best guess in this case, I think
  }
  // As with frac_digits, must apply a range check to mon_grouping to avoid
  // being fooled by variant CHAR_MAX values.
  mon_group = lconvert.mon_grouping.$i8(0);
  if (mon_group <= 0 || mon_group > 6) {
    mon_group = 3;
  }
  // we restrict dsymbol to be a single byte, but not the other symbols
  if (lconvert.mon_decimal_point.$i8(0) !== 0 /* \x0 */ && lconvert.mon_decimal_point.$i8(1) === 0 /* \x0 */) {
    dsymbol = lconvert.mon_decimal_point.$i8(0);
  } else {
    dsymbol = 46 /* '.' */;
  }
  if (lconvert.mon_thousands_sep.$i8(0) !== 0 /* \x0 */) {
    ssymbol = lconvert.mon_thousands_sep;
  } else {
    // ssymbol should not equal dsymbol
    ssymbol = dsymbol !== 44 /* ',' */ ? $(",") : $(".");
  }
  csymbol = lconvert.currency_symbol.$i8(0) !== 0 /* \x0 */ ? lconvert.currency_symbol : $("$");
  if (value < 0n) {
    // set up formatting data
    signsymbol = lconvert.negative_sign.$i8(0) !== 0 /* \x0 */ ? lconvert.negative_sign : $("-");
    sign_posn = lconvert.n_sign_posn;
    cs_precedes = lconvert.n_cs_precedes;
    sep_by_space = lconvert.n_sep_by_space;
  } else {
    signsymbol = lconvert.positive_sign;
    sign_posn = lconvert.p_sign_posn;
    cs_precedes = lconvert.p_cs_precedes;
    sep_by_space = lconvert.p_sep_by_space;
  }
  // make the amount positive for digit-reconstruction loop
  uvalue = pg_abs_s64(value);
  const buf = newBytes(128);
  // we build the digits+decimal-point+sep string right-to-left in buf[]
  bufptr$ = memOf($tmp = buf.$add(128 + -1)), bufptr = offOf($tmp);
  bufptr$.i8[bufptr] = 0 /* \x0 */;
  // Generate digits till there are no non-zero digits left and we emitted
  // at least one to the left of the decimal point.  digit_pos is the
  // current digit position, with zero as the digit just left of the decimal
  // point, increasing to the right.
  digit_pos = points;
  do {
    if (points !== 0 && digit_pos === 0) {
      // insert decimal point, but not if value cannot be fractional
      bufptr$.i8[--bufptr] = dsymbol;
    } else if (digit_pos < 0 && digit_pos % mon_group === 0) {
      // insert thousands sep, but only to left of radix point
      bufptr -= strlen(ssymbol);
      memcpy(ptrTo(bufptr$, bufptr), ssymbol, strlen(ssymbol));
    }
    bufptr$.i8[--bufptr] = Number(BigInt.asIntN(8, BigInt.asUintN(64, uvalue % 10n + 48n)));
    uvalue = uvalue / 10n;
    digit_pos--;
  } while (uvalue !== 0n || digit_pos >= 0);
  // Now, attach currency symbol and sign symbol in the correct order.
  //
  // The POSIX spec defines these values controlling this code:
  //
  // p/n_sign_posn:
  // 0  Parentheses enclose the quantity and the currency_symbol.
  // 1  The sign string precedes the quantity and the currency_symbol.
  // 2  The sign string succeeds the quantity and the currency_symbol.
  // 3  The sign string precedes the currency_symbol.
  // 4  The sign string succeeds the currency_symbol.
  //
  // p/n_cs_precedes: 0 means currency symbol after value, else before it.
  //
  // p/n_sep_by_space:
  // 0  No <space> separates the currency symbol and value.
  // 1  If the currency symbol and sign string are adjacent, a <space>
  //   separates them from the value; otherwise, a <space> separates
  //   the currency symbol from the value.
  // 2  If the currency symbol and sign string are adjacent, a <space>
  //   separates them; otherwise, a <space> separates the sign string
  //   from the value.
  switch (sign_posn) {
    case 0:
      if (cs_precedes) {
        result = psprintf("(%s%s%s)", csymbol, sep_by_space === 1 ? $(" ") : $(""), ptrTo(bufptr$, bufptr));
      } else {
        result = psprintf("(%s%s%s)", ptrTo(bufptr$, bufptr), sep_by_space === 1 ? $(" ") : $(""), csymbol);
      }
      break;
    case 1:
    default:
      if (cs_precedes) {
        result = psprintf("%s%s%s%s%s", signsymbol, sep_by_space === 2 ? $(" ") : $(""), csymbol, sep_by_space === 1 ? $(" ") : $(""), ptrTo(bufptr$, bufptr));
      } else {
        result = psprintf("%s%s%s%s%s", signsymbol, sep_by_space === 2 ? $(" ") : $(""), ptrTo(bufptr$, bufptr), sep_by_space === 1 ? $(" ") : $(""), csymbol);
      }
      break;
    case 2:
      if (cs_precedes) {
        result = psprintf("%s%s%s%s%s", csymbol, sep_by_space === 1 ? $(" ") : $(""), ptrTo(bufptr$, bufptr), sep_by_space === 2 ? $(" ") : $(""), signsymbol);
      } else {
        result = psprintf("%s%s%s%s%s", ptrTo(bufptr$, bufptr), sep_by_space === 1 ? $(" ") : $(""), csymbol, sep_by_space === 2 ? $(" ") : $(""), signsymbol);
      }
      break;
    case 3:
      if (cs_precedes) {
        result = psprintf("%s%s%s%s%s", signsymbol, sep_by_space === 2 ? $(" ") : $(""), csymbol, sep_by_space === 1 ? $(" ") : $(""), ptrTo(bufptr$, bufptr));
      } else {
        result = psprintf("%s%s%s%s%s", ptrTo(bufptr$, bufptr), sep_by_space === 1 ? $(" ") : $(""), signsymbol, sep_by_space === 2 ? $(" ") : $(""), csymbol);
      }
      break;
    case 4:
      if (cs_precedes) {
        result = psprintf("%s%s%s%s%s", csymbol, sep_by_space === 2 ? $(" ") : $(""), signsymbol, sep_by_space === 1 ? $(" ") : $(""), ptrTo(bufptr$, bufptr));
      } else {
        result = psprintf("%s%s%s%s%s", ptrTo(bufptr$, bufptr), sep_by_space === 1 ? $(" ") : $(""), csymbol, sep_by_space === 2 ? $(" ") : $(""), signsymbol);
      }
      break;
  }
  return CStringGetDatum(result);
}

/** cash_recv      - converts external binary format to cash */
export function cash_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  return CashGetDatum(pq_getmsgint64(buf));
}

/** cash_send      - converts cash to binary format */
export function cash_send(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Cash = DatumGetCash(fcinfo.args[0].value);
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendint64(buf, BigInt.asUintN(64, arg1));
  return pq_endtypsend(buf) ?? 0;
}

/** Comparison functions */
export function cash_eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const c1: Cash = DatumGetCash(fcinfo.args[0].value);
  const c2: Cash = DatumGetCash(fcinfo.args[1].value);
  return BoolGetDatum(c1 === c2);
}

export function cash_ne(fcinfo: FunctionCallInfoBaseData): Datum {
  const c1: Cash = DatumGetCash(fcinfo.args[0].value);
  const c2: Cash = DatumGetCash(fcinfo.args[1].value);
  return BoolGetDatum(c1 !== c2);
}

export function cash_lt(fcinfo: FunctionCallInfoBaseData): Datum {
  const c1: Cash = DatumGetCash(fcinfo.args[0].value);
  const c2: Cash = DatumGetCash(fcinfo.args[1].value);
  return BoolGetDatum(c1 < c2);
}

export function cash_le(fcinfo: FunctionCallInfoBaseData): Datum {
  const c1: Cash = DatumGetCash(fcinfo.args[0].value);
  const c2: Cash = DatumGetCash(fcinfo.args[1].value);
  return BoolGetDatum(c1 <= c2);
}

export function cash_gt(fcinfo: FunctionCallInfoBaseData): Datum {
  const c1: Cash = DatumGetCash(fcinfo.args[0].value);
  const c2: Cash = DatumGetCash(fcinfo.args[1].value);
  return BoolGetDatum(c1 > c2);
}

export function cash_ge(fcinfo: FunctionCallInfoBaseData): Datum {
  const c1: Cash = DatumGetCash(fcinfo.args[0].value);
  const c2: Cash = DatumGetCash(fcinfo.args[1].value);
  return BoolGetDatum(c1 >= c2);
}

export function cash_cmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const c1: Cash = DatumGetCash(fcinfo.args[0].value);
  const c2: Cash = DatumGetCash(fcinfo.args[1].value);
  if (c1 > c2) {
    return Int32GetDatum(1);
  } else if (c1 === c2) {
    return Int32GetDatum(0);
  } else {
    return Int32GetDatum(-1);
  }
}

/**
 * cash_pl()
 * Add two cash values.
 */
export function cash_pl(fcinfo: FunctionCallInfoBaseData): Datum {
  const c1: Cash = DatumGetCash(fcinfo.args[0].value);
  const c2: Cash = DatumGetCash(fcinfo.args[1].value);
  return CashGetDatum(cash_pl_cash(c1, c2));
}

/**
 * cash_mi()
 * Subtract two cash values.
 */
export function cash_mi(fcinfo: FunctionCallInfoBaseData): Datum {
  const c1: Cash = DatumGetCash(fcinfo.args[0].value);
  const c2: Cash = DatumGetCash(fcinfo.args[1].value);
  return CashGetDatum(cash_mi_cash(c1, c2));
}

/**
 * cash_div_cash()
 * Divide cash by cash, returning float8.
 */
export function cash_div_cash(fcinfo: FunctionCallInfoBaseData): Datum {
  const dividend: Cash = DatumGetCash(fcinfo.args[0].value);
  const divisor: Cash = DatumGetCash(fcinfo.args[1].value);
  let quotient: number = 0;
  if (divisor === 0n) {
    throw ereport(21, $c, 745, 'cash_div_cash')(errcode(33816706), errmsg("division by zero"));
  }
  quotient = Number(dividend) / Number(divisor);
  return Float8GetDatum(quotient);
}

/**
 * cash_mul_flt8()
 * Multiply cash by float8.
 */
export function cash_mul_flt8(fcinfo: FunctionCallInfoBaseData): Datum {
  const c: Cash = DatumGetCash(fcinfo.args[0].value);
  const f: number = DatumGetFloat8(fcinfo.args[1].value);
  return CashGetDatum(cash_mul_float8(c, f));
}

/**
 * flt8_mul_cash()
 * Multiply float8 by cash.
 */
export function flt8_mul_cash(fcinfo: FunctionCallInfoBaseData): Datum {
  const f: number = DatumGetFloat8(fcinfo.args[0].value);
  const c: Cash = DatumGetCash(fcinfo.args[1].value);
  return CashGetDatum(cash_mul_float8(c, f));
}

/**
 * cash_div_flt8()
 * Divide cash by float8.
 */
export function cash_div_flt8(fcinfo: FunctionCallInfoBaseData): Datum {
  const c: Cash = DatumGetCash(fcinfo.args[0].value);
  const f: number = DatumGetFloat8(fcinfo.args[1].value);
  return CashGetDatum(cash_div_float8(c, f));
}

/**
 * cash_mul_flt4()
 * Multiply cash by float4.
 */
export function cash_mul_flt4(fcinfo: FunctionCallInfoBaseData): Datum {
  const c: Cash = DatumGetCash(fcinfo.args[0].value);
  const f: number = DatumGetFloat4(fcinfo.args[1].value);
  return CashGetDatum(cash_mul_float8(c, f));
}

/**
 * flt4_mul_cash()
 * Multiply float4 by cash.
 */
export function flt4_mul_cash(fcinfo: FunctionCallInfoBaseData): Datum {
  const f: number = DatumGetFloat4(fcinfo.args[0].value);
  const c: Cash = DatumGetCash(fcinfo.args[1].value);
  return CashGetDatum(cash_mul_float8(c, f));
}

/**
 * cash_div_flt4()
 * Divide cash by float4.
 */
export function cash_div_flt4(fcinfo: FunctionCallInfoBaseData): Datum {
  const c: Cash = DatumGetCash(fcinfo.args[0].value);
  const f: number = DatumGetFloat4(fcinfo.args[1].value);
  return CashGetDatum(cash_div_float8(c, f));
}

/**
 * cash_mul_int8()
 * Multiply cash by int8.
 */
export function cash_mul_int8(fcinfo: FunctionCallInfoBaseData): Datum {
  const c: Cash = DatumGetCash(fcinfo.args[0].value);
  const i: bigint = DatumGetInt64(fcinfo.args[1].value);
  return CashGetDatum(cash_mul_int64(c, i));
}

/**
 * int8_mul_cash()
 * Multiply int8 by cash.
 */
export function int8_mul_cash(fcinfo: FunctionCallInfoBaseData): Datum {
  const i: bigint = DatumGetInt64(fcinfo.args[0].value);
  const c: Cash = DatumGetCash(fcinfo.args[1].value);
  return CashGetDatum(cash_mul_int64(c, i));
}

/**
 * cash_div_int8()
 * Divide cash by 8-byte integer.
 */
export function cash_div_int8(fcinfo: FunctionCallInfoBaseData): Datum {
  const c: Cash = DatumGetCash(fcinfo.args[0].value);
  const i: bigint = DatumGetInt64(fcinfo.args[1].value);
  return CashGetDatum(cash_div_int64(c, i));
}

/**
 * cash_mul_int4()
 * Multiply cash by int4.
 */
export function cash_mul_int4(fcinfo: FunctionCallInfoBaseData): Datum {
  const c: Cash = DatumGetCash(fcinfo.args[0].value);
  const i: number = DatumGetInt32(fcinfo.args[1].value);
  return CashGetDatum(cash_mul_int64(c, BigInt(i)));
}

/**
 * int4_mul_cash()
 * Multiply int4 by cash.
 */
export function int4_mul_cash(fcinfo: FunctionCallInfoBaseData): Datum {
  const i: number = DatumGetInt32(fcinfo.args[0].value);
  const c: Cash = DatumGetCash(fcinfo.args[1].value);
  return CashGetDatum(cash_mul_int64(c, BigInt(i)));
}

/**
 * cash_div_int4()
 * Divide cash by 4-byte integer.
 */
export function cash_div_int4(fcinfo: FunctionCallInfoBaseData): Datum {
  const c: Cash = DatumGetCash(fcinfo.args[0].value);
  const i: number = DatumGetInt32(fcinfo.args[1].value);
  return CashGetDatum(cash_div_int64(c, BigInt(i)));
}

/**
 * cash_mul_int2()
 * Multiply cash by int2.
 */
export function cash_mul_int2(fcinfo: FunctionCallInfoBaseData): Datum {
  const c: Cash = DatumGetCash(fcinfo.args[0].value);
  const s: number = DatumGetInt16(fcinfo.args[1].value);
  return CashGetDatum(cash_mul_int64(c, BigInt(s)));
}

/**
 * int2_mul_cash()
 * Multiply int2 by cash.
 */
export function int2_mul_cash(fcinfo: FunctionCallInfoBaseData): Datum {
  const s: number = DatumGetInt16(fcinfo.args[0].value);
  const c: Cash = DatumGetCash(fcinfo.args[1].value);
  return CashGetDatum(cash_mul_int64(c, BigInt(s)));
}

/**
 * cash_div_int2()
 * Divide cash by int2.
 */
export function cash_div_int2(fcinfo: FunctionCallInfoBaseData): Datum {
  const c: Cash = DatumGetCash(fcinfo.args[0].value);
  const s: number = DatumGetInt16(fcinfo.args[1].value);
  return CashGetDatum(cash_div_int64(c, BigInt(s)));
}

/**
 * cashlarger()
 * Return larger of two cash values.
 */
export function cashlarger(fcinfo: FunctionCallInfoBaseData): Datum {
  const c1: Cash = DatumGetCash(fcinfo.args[0].value);
  const c2: Cash = DatumGetCash(fcinfo.args[1].value);
  let result: Cash = 0n;
  result = c1 > c2 ? c1 : c2;
  return CashGetDatum(result);
}

/**
 * cashsmaller()
 * Return smaller of two cash values.
 */
export function cashsmaller(fcinfo: FunctionCallInfoBaseData): Datum {
  const c1: Cash = DatumGetCash(fcinfo.args[0].value);
  const c2: Cash = DatumGetCash(fcinfo.args[1].value);
  let result: Cash = 0n;
  result = c1 < c2 ? c1 : c2;
  return CashGetDatum(result);
}

/**
 * cash_words()
 * This converts an int4 as well but to a representation using words
 * Obviously way North American centric - sorry
 */
export function cash_words(fcinfo: FunctionCallInfoBaseData): Datum {
  let value: Cash = DatumGetCash(fcinfo.args[0].value);
  let val: bigint = 0n;
  let res: Ptr = null;
  let dollars: Cash = 0n;
  let m0: Cash = 0n;
  let m1: Cash = 0n;
  let m2: Cash = 0n;
  let m3: Cash = 0n;
  let m4: Cash = 0n;
  let m5: Cash = 0n;
  let m6: Cash = 0n;
  const buf = new StringInfoData();
  initStringInfo(buf);
  // work with positive numbers
  if (value < 0n) {
    value = BigInt.asIntN(64, -value);
    appendStringInfoString(buf, $("minus "));
  }
  // Now treat as unsigned, to avoid trouble at INT_MIN
  val = BigInt.asUintN(64, value);
  dollars = BigInt.asIntN(64, val / 100n);
  m0 = BigInt.asIntN(64, val % 100n); // cents
  m1 = BigInt.asIntN(64, val / 100n % 1000n); // hundreds
  m2 = BigInt.asIntN(64, val / 100000n % 1000n); // thousands
  m3 = BigInt.asIntN(64, val / 100000000n % 1000n); // millions
  m4 = BigInt.asIntN(64, val / 100000000000n % 1000n); // billions
  m5 = BigInt.asIntN(64, val / 100000000000000n % 1000n); // trillions
  m6 = BigInt.asIntN(64, val / 100000000000000000n % 1000n); // quadrillions
  if (m6) {
    append_num_word(buf, m6);
    appendStringInfoString(buf, $(" quadrillion "));
  }
  if (m5) {
    append_num_word(buf, m5);
    appendStringInfoString(buf, $(" trillion "));
  }
  if (m4) {
    append_num_word(buf, m4);
    appendStringInfoString(buf, $(" billion "));
  }
  if (m3) {
    append_num_word(buf, m3);
    appendStringInfoString(buf, $(" million "));
  }
  if (m2) {
    append_num_word(buf, m2);
    appendStringInfoString(buf, $(" thousand "));
  }
  if (m1) {
    append_num_word(buf, m1);
  }
  if (dollars === 0n) {
    appendStringInfoString(buf, $("zero"));
  }
  appendStringInfoString(buf, dollars === 1n ? $(" dollar and ") : $(" dollars and "));
  append_num_word(buf, m0);
  appendStringInfoString(buf, m0 === 1n ? $(" cent") : $(" cents"));
  // capitalize output
  buf.data.$put(0, toInt8(pg_ascii_toupper(buf.data.$i8(0) & 0xff)));
  // return as text datum
  res = cstring_to_text_with_len(buf.data, buf.len);
  pfree(buf.data);
  return res ?? 0;
}

/**
 * cash_numeric()
 * Convert cash to numeric.
 */
export function cash_numeric(fcinfo: FunctionCallInfoBaseData): Datum {
  const money: Cash = DatumGetCash(fcinfo.args[0].value);
  let result: Datum = 0;
  let fpoint: number = 0;
  const lconvert: lconv = PGLC_localeconv();
  // see comments about frac_digits in cash_in()
  fpoint = lconvert.frac_digits;
  if (fpoint < 0 || fpoint > 10) {
    fpoint = 2;
  }
  // convert the integral money value to numeric
  result = NumericGetDatum(int64_to_numeric(money));
  // scale appropriately, if needed
  if (fpoint > 0) {
    let scale: bigint = 0n;
    let i: number = 0;
    let numeric_scale: Datum = 0;
    let quotient: Datum = 0;
    // compute required scale factor
    scale = 1n;
    for (i = 0; i < fpoint; i++) {
      scale = BigInt.asIntN(64, scale * 10n);
    }
    numeric_scale = NumericGetDatum(int64_to_numeric(scale));
    // Given integral inputs approaching INT64_MAX, select_div_scale()
    // might choose a result scale of zero, causing loss of fractional
    // digits in the quotient.  We can ensure an exact result by setting
    // the dscale of either input to be at least as large as the desired
    // result scale.  numeric_round() will do that for us.
    numeric_scale = DirectFunctionCall2Coll(numeric_round, 0, numeric_scale, Int32GetDatum(fpoint));
    // Now we can safely divide ...
    quotient = DirectFunctionCall2Coll(numeric_div, 0, result, numeric_scale);
    // ... and forcibly round to exactly the intended number of digits
    result = DirectFunctionCall2Coll(numeric_round, 0, quotient, Int32GetDatum(fpoint));
  }
  return result;
}

/**
 * numeric_cash()
 * Convert numeric to cash.
 */
export function numeric_cash(fcinfo: FunctionCallInfoBaseData): Datum {
  let amount: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  let result: Cash = 0n;
  let fpoint: number = 0;
  let scale: bigint = 0n;
  let i: number = 0;
  let numeric_scale: NumericData = null;
  const lconvert: lconv = PGLC_localeconv();
  // see comments about frac_digits in cash_in()
  fpoint = lconvert.frac_digits;
  if (fpoint < 0 || fpoint > 10) {
    fpoint = 2;
  }
  // compute required scale factor
  scale = 1n;
  for (i = 0; i < fpoint; i++) {
    scale = BigInt.asIntN(64, scale * 10n);
  }
  // multiply the input amount by scale factor
  numeric_scale = int64_to_numeric(scale);
  amount = numeric_mul_safe(amount, numeric_scale, fcinfo.context);
  if (fcinfo.context !== null && fcinfo.context.type === T_ErrorSaveContext && (fcinfo.context as any as ErrorSaveContext).error_occurred) {
    fcinfo.isnull = true;
    return 0;
  }
  // note that numeric_int8 will round to nearest integer for us
  result = numeric_int8_safe(amount, fcinfo.context);
  if (fcinfo.context !== null && fcinfo.context.type === T_ErrorSaveContext && (fcinfo.context as any as ErrorSaveContext).error_occurred) {
    fcinfo.isnull = true;
    return 0;
  }
  return CashGetDatum(result);
}

/**
 * int4_cash()
 * Convert int4 (int) to cash
 */
export function int4_cash(fcinfo: FunctionCallInfoBaseData): Datum {
  let $b: bigint;
  const amount: number = DatumGetInt32(fcinfo.args[0].value);
  let result: Cash = 0n;
  let fpoint: number = 0;
  let scale: bigint = 0n;
  let i: number = 0;
  const lconvert: lconv = PGLC_localeconv();
  // see comments about frac_digits in cash_in()
  fpoint = lconvert.frac_digits;
  if (fpoint < 0 || fpoint > 10) {
    fpoint = 2;
  }
  // compute required scale factor
  scale = 1n;
  for (i = 0; i < fpoint; i++) {
    scale = BigInt.asIntN(64, scale * 10n);
  }
  // compute amount * scale, checking for overflow
  if (($b = BigInt(amount) * scale) !== (result = BigInt.asIntN(64, $b))) {
    errsave(fcinfo.context, $c, 1210, 'int4_cash')?.(errcode(50331778), errmsg("bigint out of range"));
    return 0;
  }
  return CashGetDatum(result);
}

/**
 * int8_cash()
 * Convert int8 (bigint) to cash
 */
export function int8_cash(fcinfo: FunctionCallInfoBaseData): Datum {
  let $b: bigint;
  const amount: bigint = DatumGetInt64(fcinfo.args[0].value);
  let result: Cash = 0n;
  let fpoint: number = 0;
  let scale: bigint = 0n;
  let i: number = 0;
  const lconvert: lconv = PGLC_localeconv();
  // see comments about frac_digits in cash_in()
  fpoint = lconvert.frac_digits;
  if (fpoint < 0 || fpoint > 10) {
    fpoint = 2;
  }
  // compute required scale factor
  scale = 1n;
  for (i = 0; i < fpoint; i++) {
    scale = BigInt.asIntN(64, scale * 10n);
  }
  // compute amount * scale, checking for overflow
  if (($b = amount * scale) !== (result = BigInt.asIntN(64, $b))) {
    errsave(fcinfo.context, $c, 1243, 'int8_cash')?.(errcode(50331778), errmsg("bigint out of range"));
    return 0;
  }
  return CashGetDatum(result);
}

// numutils.c
//   utility functions for I/O of built-in numeric types.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/numutils.c
import { errcode, errmsg } from '../error/elog.ts';
import { PG_INT16_MAX, PG_INT32_MAX, PG_INT64_MAX } from '../../../include/c.ts';
import { pg_neg_u16_overflow, pg_neg_u32_overflow, pg_neg_u64_overflow } from '../../../include/common/int.inline.ts';
import { pg_leftmost_one_pos32, pg_leftmost_one_pos64 } from '../../../include/port/pg_bitutils.inline.ts';
import { ERANGE, _ISdigit, _ISspace, _ISxdigit } from '../../../include/system.ts';
import { Arr, Mem, Ptr, byteArray, charArray, memOf, memcpy, memmove, memset, offOf, ptrTo, samePtr, toInt16 } from '../../../runtime/c.ts';
import { writeTwo } from '../../../runtime/clock.ts';
import { errsave } from '../../../runtime/error.ts';
import { __ctype_b_loc, errno, set_errno, strtoul, strtoull } from '../../../runtime/libc.ts';
import { pg_ltoa, pg_ultoa_n } from '../../../runtime/text.ts';
import type { Node } from '../../../include/nodes/nodes.ts';

/** For error reports. */
const $c = 'numutils.c';

// A table of all two-digit numbers. This is used to speed up decimal digit
// generation by copying pairs of digits into the final output.
export const DIGIT_TABLE: Ptr = charArray("00010203040506070809101112131415161718192021222324252627282930313233343536373839404142434445464748495051525354555657585960616263646566676869707172737475767778798081828384858687888990919293949596979899", 200);

/** Adapted from http://graphics.stanford.edu/~seander/bithacks.html#IntegerLog10 */
let decimalLength32$PowersOfTen: Arr<number> = new Uint32Array([1, 10, 100, 1000, 10000, 100000, 1000000, 10000000, 100000000, 1000000000]);

export function decimalLength32(v: number): number {
  let t: number = 0;
  // Compute base-10 logarithm by dividing the base-2 logarithm by a
  // good-enough approximation of the base-2 logarithm of 10
  t = Math.trunc((pg_leftmost_one_pos32(v) + 1) * 1233 / 4096);
  return t + +(v >= decimalLength32$PowersOfTen[t]);
}

let decimalLength64$PowersOfTen: Arr<bigint> = new BigUint64Array([1n, 10n, 100n, 1000n, 10000n, 100000n, 1000000n, 10000000n, 100000000n, 1000000000n, 10000000000n, 100000000000n, 1000000000000n, 10000000000000n, 100000000000000n, 1000000000000000n, 10000000000000000n, 100000000000000000n, 1000000000000000000n, 10000000000000000000n]);

export function decimalLength64(v: bigint): number {
  let t: number = 0;
  // Compute base-10 logarithm by dividing the base-2 logarithm by a
  // good-enough approximation of the base-2 logarithm of 10
  t = Math.trunc((pg_leftmost_one_pos64(v) + 1) * 1233 / 4096);
  return t + +(v >= decimalLength64$PowersOfTen[t]);
}

export const hexlookup: Ptr = byteArray([-1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, -1, -1, -1, -1, -1, -1, -1, 10, 11, 12, 13, 14, 15, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, 10, 11, 12, 13, 14, 15, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1], 128);

/**
 * Convert input string to a signed 16 bit integer.  Input strings may be
 * expressed in base-10, hexadecimal, octal, or binary format, all of which
 * can be prefixed by an optional sign character, either '+' (the default) or
 * '-' for negative numbers.  Hex strings are recognized by the digits being
 * prefixed by 0x or 0X while octal strings are recognized by the 0o or 0O
 * prefix.  The binary representation is recognized by the 0b or 0B prefix.
 *
 * Allows any number of leading or trailing whitespace characters.  Digits may
 * optionally be separated by a single underscore character.  These can only
 * come between digits and not before or after the digits.  Underscores have
 * no effect on the return value and are supported only to assist in improving
 * the human readability of the input strings.
 *
 * pg_strtoint16() will throw ereport() upon bad input format or overflow;
 * while pg_strtoint16_safe() instead returns such complaints in *escontext,
 * if it's an ErrorSaveContext.
 *
 * NB: Accumulate input as an unsigned number, to deal with two's complement
 * representation of the most negative number, which can't be represented as a
 * signed positive number.
 */
export function pg_strtoint16(s: Ptr): number {
  return pg_strtoint16_safe(s, null);
}

export function pg_strtoint16_safe(s: Ptr, escontext: Node): number {
  let ptr$: Mem = null, ptr = 0;
  let firstdigit: Ptr = null;
  let tmp: number = 0;
  let neg: boolean = false;
  let digit: number = 0;
  let result = [0];
  let $pc = 0;
  jump: for (;;) {
    switch ($pc) {
      case 0:
        ptr$ = memOf(s), ptr = offOf(s);
        tmp = 0;
        neg = false;
        // The majority of cases are likely to be base-10 digits without any
        // underscore separator characters.  We'll first try to parse the string
        // with the assumption that's the case and only fallback on a slower
        // implementation which handles hex, octal and binary strings and
        // underscores if the fastpath version cannot parse the string.
        // leave it up to the slow path to look for leading spaces
        if (ptr$.i8[ptr] === 45 /* '-' */) {
          ptr++;
          neg = true;
        }
        // a leading '+' is uncommon so leave that for the slow path
        // process the first digit
        digit = ptr$.i8[ptr] - 48 /* '0' */ & 0xff;
        // Exploit unsigned arithmetic to save having to check both the upper and
        // lower bounds of the digit.
        if (digit < 10) {
          ptr++;
          tmp = digit;
        } else {
          // we need at least one digit
          { $pc = 1; continue jump; }
        }
        // process remaining digits
        for (;;) {
          digit = ptr$.i8[ptr] - 48 /* '0' */ & 0xff;
          if (digit >= 10) {
            break;
          }
          ptr++;
          if (tmp > 3276) {
            { $pc = 2; continue jump; }
          }
          tmp = tmp * 10 + digit & 0xffff;
        }
        // when the string does not end in a digit, let the slow path handle it
        if (ptr$.i8[ptr] !== 0 /* \x0 */) {
          { $pc = 1; continue jump; }
        }
        if (neg) {
          if (pg_neg_u16_overflow(tmp, result)) {
            { $pc = 2; continue jump; }
          }
          return result[0];
        }
        if (tmp > 32767) {
          { $pc = 2; continue jump; }
        }
        return toInt16(tmp);
      case 1: // slow
        tmp = 0;
        ptr$ = memOf(s), ptr = offOf(s);
        // no need to reset neg
        // skip leading spaces
        while (__ctype_b_loc()[0][ptr$.i8[ptr] & 0xff] & _ISspace) {
          ptr++;
        }
        // handle sign
        if (ptr$.i8[ptr] === 45 /* '-' */) {
          ptr++;
          neg = true;
        } else if (ptr$.i8[ptr] === 43 /* '+' */) {
          ptr++;
        }
        // process digits
        if (ptr$.i8[ptr] === 48 /* '0' */ && (ptr$.i8[ptr + 1] === 120 /* 'x' */ || ptr$.i8[ptr + 1] === 88 /* 'X' */)) {
          firstdigit = ptrTo(ptr$, ptr += 2);
          for (;;) {
            if (__ctype_b_loc()[0][ptr$.i8[ptr] & 0xff] & _ISxdigit) {
              if (tmp > 2048) {
                { $pc = 2; continue jump; }
              }
              tmp = tmp * 16 + hexlookup.$m.i8[hexlookup.$o + (ptr$.i8[ptr++] & 0xff)] & 0xffff;
            } else if (ptr$.i8[ptr] === 95 /* '_' */) {
              // underscore must be followed by more digits
              ptr++;
              if (ptr$.i8[ptr] === 0 /* \x0 */ || (__ctype_b_loc()[0][ptr$.i8[ptr] & 0xff] & _ISxdigit) === 0) {
                { $pc = 3; continue jump; }
              }
            } else {
              break;
            }
          }
        } else if (ptr$.i8[ptr] === 48 /* '0' */ && (ptr$.i8[ptr + 1] === 111 /* 'o' */ || ptr$.i8[ptr + 1] === 79 /* 'O' */)) {
          firstdigit = ptrTo(ptr$, ptr += 2);
          for (;;) {
            if (ptr$.i8[ptr] >= 48 /* '0' */ && ptr$.i8[ptr] <= 55 /* '7' */) {
              if (tmp > 4096) {
                { $pc = 2; continue jump; }
              }
              tmp = tmp * 8 + (ptr$.i8[ptr++] - 48 /* '0' */) & 0xffff;
            } else if (ptr$.i8[ptr] === 95 /* '_' */) {
              // underscore must be followed by more digits
              ptr++;
              if (ptr$.i8[ptr] === 0 /* \x0 */ || ptr$.i8[ptr] < 48 /* '0' */ || ptr$.i8[ptr] > 55 /* '7' */) {
                { $pc = 3; continue jump; }
              }
            } else {
              break;
            }
          }
        } else if (ptr$.i8[ptr] === 48 /* '0' */ && (ptr$.i8[ptr + 1] === 98 /* 'b' */ || ptr$.i8[ptr + 1] === 66 /* 'B' */)) {
          firstdigit = ptrTo(ptr$, ptr += 2);
          for (;;) {
            if (ptr$.i8[ptr] >= 48 /* '0' */ && ptr$.i8[ptr] <= 49 /* '1' */) {
              if (tmp > 16384) {
                { $pc = 2; continue jump; }
              }
              tmp = tmp * 2 + (ptr$.i8[ptr++] - 48 /* '0' */) & 0xffff;
            } else if (ptr$.i8[ptr] === 95 /* '_' */) {
              // underscore must be followed by more digits
              ptr++;
              if (ptr$.i8[ptr] === 0 /* \x0 */ || ptr$.i8[ptr] < 48 /* '0' */ || ptr$.i8[ptr] > 49 /* '1' */) {
                { $pc = 3; continue jump; }
              }
            } else {
              break;
            }
          }
        } else {
          firstdigit = ptrTo(ptr$, ptr);
          for (;;) {
            if (ptr$.i8[ptr] >= 48 /* '0' */ && ptr$.i8[ptr] <= 57 /* '9' */) {
              if (tmp > 3276) {
                { $pc = 2; continue jump; }
              }
              tmp = tmp * 10 + (ptr$.i8[ptr++] - 48 /* '0' */) & 0xffff;
            } else if (ptr$.i8[ptr] === 95 /* '_' */) {
              // underscore may not be first
              if (samePtr(ptrTo(ptr$, ptr), firstdigit)) {
                { $pc = 3; continue jump; }
              }
              // and it must be followed by more digits
              ptr++;
              if (ptr$.i8[ptr] === 0 /* \x0 */ || (__ctype_b_loc()[0][ptr$.i8[ptr] & 0xff] & _ISdigit) === 0) {
                { $pc = 3; continue jump; }
              }
            } else {
              break;
            }
          }
        }
        // require at least one digit
        if (samePtr(ptrTo(ptr$, ptr), firstdigit)) {
          { $pc = 3; continue jump; }
        }
        // allow trailing whitespace, but not other trailing chars
        while (__ctype_b_loc()[0][ptr$.i8[ptr] & 0xff] & _ISspace) {
          ptr++;
        }
        if (ptr$.i8[ptr] !== 0 /* \x0 */) {
          { $pc = 3; continue jump; }
        }
        if (neg) {
          if (pg_neg_u16_overflow(tmp, result)) {
            { $pc = 2; continue jump; }
          }
          return result[0];
        }
        if (tmp > PG_INT16_MAX) {
          { $pc = 2; continue jump; }
        }
        return toInt16(tmp);
      case 2: // out_of_range
        errsave(escontext, $c, 347, 'pg_strtoint16_safe')?.(errcode(50331778), errmsg("value \"%s\" is out of range for type %s", s, "smallint"));
        return 0;
      case 3: // invalid_syntax
        errsave(escontext, $c, 353, 'pg_strtoint16_safe')?.(errcode(33685634), errmsg("invalid input syntax for type %s: \"%s\"", "smallint", s));
        return 0;
    }
    break;
  }
}

/**
 * Convert input string to a signed 32 bit integer.  Input strings may be
 * expressed in base-10, hexadecimal, octal, or binary format, all of which
 * can be prefixed by an optional sign character, either '+' (the default) or
 * '-' for negative numbers.  Hex strings are recognized by the digits being
 * prefixed by 0x or 0X while octal strings are recognized by the 0o or 0O
 * prefix.  The binary representation is recognized by the 0b or 0B prefix.
 *
 * Allows any number of leading or trailing whitespace characters.  Digits may
 * optionally be separated by a single underscore character.  These can only
 * come between digits and not before or after the digits.  Underscores have
 * no effect on the return value and are supported only to assist in improving
 * the human readability of the input strings.
 *
 * pg_strtoint32() will throw ereport() upon bad input format or overflow;
 * while pg_strtoint32_safe() instead returns such complaints in *escontext,
 * if it's an ErrorSaveContext.
 *
 * NB: Accumulate input as an unsigned number, to deal with two's complement
 * representation of the most negative number, which can't be represented as a
 * signed positive number.
 */
export function pg_strtoint32(s: Ptr): number {
  return pg_strtoint32_safe(s, null);
}

export function pg_strtoint32_safe(s: Ptr, escontext: Node): number {
  let ptr$: Mem = null, ptr = 0;
  let firstdigit: Ptr = null;
  let tmp: number = 0;
  let neg: boolean = false;
  let digit: number = 0;
  let result = [0];
  let $pc = 0;
  jump: for (;;) {
    switch ($pc) {
      case 0:
        ptr$ = memOf(s), ptr = offOf(s);
        tmp = 0;
        neg = false;
        // The majority of cases are likely to be base-10 digits without any
        // underscore separator characters.  We'll first try to parse the string
        // with the assumption that's the case and only fallback on a slower
        // implementation which handles hex, octal and binary strings and
        // underscores if the fastpath version cannot parse the string.
        // leave it up to the slow path to look for leading spaces
        if (ptr$.i8[ptr] === 45 /* '-' */) {
          ptr++;
          neg = true;
        }
        // a leading '+' is uncommon so leave that for the slow path
        // process the first digit
        digit = ptr$.i8[ptr] - 48 /* '0' */ & 0xff;
        // Exploit unsigned arithmetic to save having to check both the upper and
        // lower bounds of the digit.
        if (digit < 10) {
          ptr++;
          tmp = digit;
        } else {
          // we need at least one digit
          { $pc = 1; continue jump; }
        }
        // process remaining digits
        for (;;) {
          digit = ptr$.i8[ptr] - 48 /* '0' */ & 0xff;
          if (digit >= 10) {
            break;
          }
          ptr++;
          if (tmp > 214748364) {
            { $pc = 2; continue jump; }
          }
          tmp = ((Math.imul(tmp, 10) >>> 0) + digit) >>> 0;
        }
        // when the string does not end in a digit, let the slow path handle it
        if (ptr$.i8[ptr] !== 0 /* \x0 */) {
          { $pc = 1; continue jump; }
        }
        if (neg) {
          if (pg_neg_u32_overflow(tmp, result)) {
            { $pc = 2; continue jump; }
          }
          return result[0];
        }
        if (tmp > 2147483647) {
          { $pc = 2; continue jump; }
        }
        return tmp | 0;
      case 1: // slow
        tmp = 0;
        ptr$ = memOf(s), ptr = offOf(s);
        // no need to reset neg
        // skip leading spaces
        while (__ctype_b_loc()[0][ptr$.i8[ptr] & 0xff] & _ISspace) {
          ptr++;
        }
        // handle sign
        if (ptr$.i8[ptr] === 45 /* '-' */) {
          ptr++;
          neg = true;
        } else if (ptr$.i8[ptr] === 43 /* '+' */) {
          ptr++;
        }
        // process digits
        if (ptr$.i8[ptr] === 48 /* '0' */ && (ptr$.i8[ptr + 1] === 120 /* 'x' */ || ptr$.i8[ptr + 1] === 88 /* 'X' */)) {
          firstdigit = ptrTo(ptr$, ptr += 2);
          for (;;) {
            if (__ctype_b_loc()[0][ptr$.i8[ptr] & 0xff] & _ISxdigit) {
              if (tmp > 134217728) {
                { $pc = 2; continue jump; }
              }
              tmp = ((Math.imul(tmp, 16) >>> 0) + (hexlookup.$m.i8[hexlookup.$o + (ptr$.i8[ptr++] & 0xff)] >>> 0)) >>> 0;
            } else if (ptr$.i8[ptr] === 95 /* '_' */) {
              // underscore must be followed by more digits
              ptr++;
              if (ptr$.i8[ptr] === 0 /* \x0 */ || (__ctype_b_loc()[0][ptr$.i8[ptr] & 0xff] & _ISxdigit) === 0) {
                { $pc = 3; continue jump; }
              }
            } else {
              break;
            }
          }
        } else if (ptr$.i8[ptr] === 48 /* '0' */ && (ptr$.i8[ptr + 1] === 111 /* 'o' */ || ptr$.i8[ptr + 1] === 79 /* 'O' */)) {
          firstdigit = ptrTo(ptr$, ptr += 2);
          for (;;) {
            if (ptr$.i8[ptr] >= 48 /* '0' */ && ptr$.i8[ptr] <= 55 /* '7' */) {
              if (tmp > 268435456) {
                { $pc = 2; continue jump; }
              }
              tmp = ((Math.imul(tmp, 8) >>> 0) + (ptr$.i8[ptr++] - 48 /* '0' */ >>> 0)) >>> 0;
            } else if (ptr$.i8[ptr] === 95 /* '_' */) {
              // underscore must be followed by more digits
              ptr++;
              if (ptr$.i8[ptr] === 0 /* \x0 */ || ptr$.i8[ptr] < 48 /* '0' */ || ptr$.i8[ptr] > 55 /* '7' */) {
                { $pc = 3; continue jump; }
              }
            } else {
              break;
            }
          }
        } else if (ptr$.i8[ptr] === 48 /* '0' */ && (ptr$.i8[ptr + 1] === 98 /* 'b' */ || ptr$.i8[ptr + 1] === 66 /* 'B' */)) {
          firstdigit = ptrTo(ptr$, ptr += 2);
          for (;;) {
            if (ptr$.i8[ptr] >= 48 /* '0' */ && ptr$.i8[ptr] <= 49 /* '1' */) {
              if (tmp > 1073741824) {
                { $pc = 2; continue jump; }
              }
              tmp = ((Math.imul(tmp, 2) >>> 0) + (ptr$.i8[ptr++] - 48 /* '0' */ >>> 0)) >>> 0;
            } else if (ptr$.i8[ptr] === 95 /* '_' */) {
              // underscore must be followed by more digits
              ptr++;
              if (ptr$.i8[ptr] === 0 /* \x0 */ || ptr$.i8[ptr] < 48 /* '0' */ || ptr$.i8[ptr] > 49 /* '1' */) {
                { $pc = 3; continue jump; }
              }
            } else {
              break;
            }
          }
        } else {
          firstdigit = ptrTo(ptr$, ptr);
          for (;;) {
            if (ptr$.i8[ptr] >= 48 /* '0' */ && ptr$.i8[ptr] <= 57 /* '9' */) {
              if (tmp > 214748364) {
                { $pc = 2; continue jump; }
              }
              tmp = ((Math.imul(tmp, 10) >>> 0) + (ptr$.i8[ptr++] - 48 /* '0' */ >>> 0)) >>> 0;
            } else if (ptr$.i8[ptr] === 95 /* '_' */) {
              // underscore may not be first
              if (samePtr(ptrTo(ptr$, ptr), firstdigit)) {
                { $pc = 3; continue jump; }
              }
              // and it must be followed by more digits
              ptr++;
              if (ptr$.i8[ptr] === 0 /* \x0 */ || (__ctype_b_loc()[0][ptr$.i8[ptr] & 0xff] & _ISdigit) === 0) {
                { $pc = 3; continue jump; }
              }
            } else {
              break;
            }
          }
        }
        // require at least one digit
        if (samePtr(ptrTo(ptr$, ptr), firstdigit)) {
          { $pc = 3; continue jump; }
        }
        // allow trailing whitespace, but not other trailing chars
        while (__ctype_b_loc()[0][ptr$.i8[ptr] & 0xff] & _ISspace) {
          ptr++;
        }
        if (ptr$.i8[ptr] !== 0 /* \x0 */) {
          { $pc = 3; continue jump; }
        }
        if (neg) {
          if (pg_neg_u32_overflow(tmp, result)) {
            { $pc = 2; continue jump; }
          }
          return result[0];
        }
        if (tmp > PG_INT32_MAX) {
          { $pc = 2; continue jump; }
        }
        return tmp | 0;
      case 2: // out_of_range
        errsave(escontext, $c, 608, 'pg_strtoint32_safe')?.(errcode(50331778), errmsg("value \"%s\" is out of range for type %s", s, "integer"));
        return 0;
      case 3: // invalid_syntax
        errsave(escontext, $c, 614, 'pg_strtoint32_safe')?.(errcode(33685634), errmsg("invalid input syntax for type %s: \"%s\"", "integer", s));
        return 0;
    }
    break;
  }
}

/**
 * Convert input string to a signed 64 bit integer.  Input strings may be
 * expressed in base-10, hexadecimal, octal, or binary format, all of which
 * can be prefixed by an optional sign character, either '+' (the default) or
 * '-' for negative numbers.  Hex strings are recognized by the digits being
 * prefixed by 0x or 0X while octal strings are recognized by the 0o or 0O
 * prefix.  The binary representation is recognized by the 0b or 0B prefix.
 *
 * Allows any number of leading or trailing whitespace characters.  Digits may
 * optionally be separated by a single underscore character.  These can only
 * come between digits and not before or after the digits.  Underscores have
 * no effect on the return value and are supported only to assist in improving
 * the human readability of the input strings.
 *
 * pg_strtoint64() will throw ereport() upon bad input format or overflow;
 * while pg_strtoint64_safe() instead returns such complaints in *escontext,
 * if it's an ErrorSaveContext.
 *
 * NB: Accumulate input as an unsigned number, to deal with two's complement
 * representation of the most negative number, which can't be represented as a
 * signed positive number.
 */
export function pg_strtoint64(s: Ptr): bigint {
  return pg_strtoint64_safe(s, null);
}

export function pg_strtoint64_safe(s: Ptr, escontext: Node): bigint {
  // Read up to 19 decimal digits as two exact numbers. Leave other syntax and range errors to the full parser.
  const bytes = s.$m.u8, minus = bytes[s.$o] === 45, start = s.$o + (minus ? 1 : 0);
  let pos = start, leading = 0, trailing = 0;
  while (pos < start + 10 && bytes[pos] >= 48 && bytes[pos] <= 57) {
    leading = leading * 10 + (bytes[pos++] - 48);
  }
  while (pos < start + 19 && bytes[pos] >= 48 && bytes[pos] <= 57) {
    trailing = trailing * 10 + (bytes[pos++] - 48);
  }
  if (pos > start && bytes[pos] === 0) {
    const digits = pos - start;
    const magnitude = digits <= 10 ? BigInt(leading) : BigInt(leading) * BigInt(10 ** (digits - 10)) + BigInt(trailing);
    const value = minus ? -magnitude : magnitude;
    if (value >= -9223372036854775808n && value <= 9223372036854775807n) {
      return value;
    }
  }
  let ptr$: Mem = null, ptr = 0;
  let firstdigit: Ptr = null;
  let tmp: bigint = 0n;
  let neg: boolean = false;
  let digit: number = 0;
  let result = [0n];
  let $pc = 0;
  jump: for (;;) {
    switch ($pc) {
      case 0:
        ptr$ = memOf(s), ptr = offOf(s);
        tmp = 0n;
        neg = false;
        // The majority of cases are likely to be base-10 digits without any
        // underscore separator characters.  We'll first try to parse the string
        // with the assumption that's the case and only fallback on a slower
        // implementation which handles hex, octal and binary strings and
        // underscores if the fastpath version cannot parse the string.
        // leave it up to the slow path to look for leading spaces
        if (ptr$.i8[ptr] === 45 /* '-' */) {
          ptr++;
          neg = true;
        }
        // a leading '+' is uncommon so leave that for the slow path
        // process the first digit
        digit = ptr$.i8[ptr] - 48 /* '0' */ & 0xff;
        // Exploit unsigned arithmetic to save having to check both the upper and
        // lower bounds of the digit.
        if (digit < 10) {
          ptr++;
          tmp = BigInt(digit);
        } else {
          // we need at least one digit
          { $pc = 1; continue jump; }
        }
        // process remaining digits
        for (;;) {
          digit = ptr$.i8[ptr] - 48 /* '0' */ & 0xff;
          if (digit >= 10) {
            break;
          }
          ptr++;
          if (tmp > 922337203685477580n) {
            { $pc = 2; continue jump; }
          }
          tmp = BigInt.asUintN(64, BigInt.asUintN(64, tmp * 10n) + BigInt(digit));
        }
        // when the string does not end in a digit, let the slow path handle it
        if (ptr$.i8[ptr] !== 0 /* \x0 */) {
          { $pc = 1; continue jump; }
        }
        if (neg) {
          if (pg_neg_u64_overflow(tmp, result)) {
            { $pc = 2; continue jump; }
          }
          return result[0];
        }
        if (tmp > 9223372036854775807n) {
          { $pc = 2; continue jump; }
        }
        return BigInt.asIntN(64, tmp);
      case 1: // slow
        tmp = 0n;
        ptr$ = memOf(s), ptr = offOf(s);
        // no need to reset neg
        // skip leading spaces
        while (__ctype_b_loc()[0][ptr$.i8[ptr] & 0xff] & _ISspace) {
          ptr++;
        }
        // handle sign
        if (ptr$.i8[ptr] === 45 /* '-' */) {
          ptr++;
          neg = true;
        } else if (ptr$.i8[ptr] === 43 /* '+' */) {
          ptr++;
        }
        // process digits
        if (ptr$.i8[ptr] === 48 /* '0' */ && (ptr$.i8[ptr + 1] === 120 /* 'x' */ || ptr$.i8[ptr + 1] === 88 /* 'X' */)) {
          firstdigit = ptrTo(ptr$, ptr += 2);
          for (;;) {
            if (__ctype_b_loc()[0][ptr$.i8[ptr] & 0xff] & _ISxdigit) {
              if (tmp > 576460752303423488n) {
                { $pc = 2; continue jump; }
              }
              tmp = BigInt.asUintN(64, BigInt.asUintN(64, tmp * 16n) + BigInt.asUintN(64, BigInt(hexlookup.$m.i8[hexlookup.$o + (ptr$.i8[ptr++] & 0xff)])));
            } else if (ptr$.i8[ptr] === 95 /* '_' */) {
              // underscore must be followed by more digits
              ptr++;
              if (ptr$.i8[ptr] === 0 /* \x0 */ || (__ctype_b_loc()[0][ptr$.i8[ptr] & 0xff] & _ISxdigit) === 0) {
                { $pc = 3; continue jump; }
              }
            } else {
              break;
            }
          }
        } else if (ptr$.i8[ptr] === 48 /* '0' */ && (ptr$.i8[ptr + 1] === 111 /* 'o' */ || ptr$.i8[ptr + 1] === 79 /* 'O' */)) {
          firstdigit = ptrTo(ptr$, ptr += 2);
          for (;;) {
            if (ptr$.i8[ptr] >= 48 /* '0' */ && ptr$.i8[ptr] <= 55 /* '7' */) {
              if (tmp > 1152921504606846976n) {
                { $pc = 2; continue jump; }
              }
              tmp = BigInt.asUintN(64, BigInt.asUintN(64, tmp * 8n) + BigInt.asUintN(64, BigInt(ptr$.i8[ptr++] - 48 /* '0' */)));
            } else if (ptr$.i8[ptr] === 95 /* '_' */) {
              // underscore must be followed by more digits
              ptr++;
              if (ptr$.i8[ptr] === 0 /* \x0 */ || ptr$.i8[ptr] < 48 /* '0' */ || ptr$.i8[ptr] > 55 /* '7' */) {
                { $pc = 3; continue jump; }
              }
            } else {
              break;
            }
          }
        } else if (ptr$.i8[ptr] === 48 /* '0' */ && (ptr$.i8[ptr + 1] === 98 /* 'b' */ || ptr$.i8[ptr + 1] === 66 /* 'B' */)) {
          firstdigit = ptrTo(ptr$, ptr += 2);
          for (;;) {
            if (ptr$.i8[ptr] >= 48 /* '0' */ && ptr$.i8[ptr] <= 49 /* '1' */) {
              if (tmp > 4611686018427387904n) {
                { $pc = 2; continue jump; }
              }
              tmp = BigInt.asUintN(64, BigInt.asUintN(64, tmp * 2n) + BigInt.asUintN(64, BigInt(ptr$.i8[ptr++] - 48 /* '0' */)));
            } else if (ptr$.i8[ptr] === 95 /* '_' */) {
              // underscore must be followed by more digits
              ptr++;
              if (ptr$.i8[ptr] === 0 /* \x0 */ || ptr$.i8[ptr] < 48 /* '0' */ || ptr$.i8[ptr] > 49 /* '1' */) {
                { $pc = 3; continue jump; }
              }
            } else {
              break;
            }
          }
        } else {
          firstdigit = ptrTo(ptr$, ptr);
          for (;;) {
            if (ptr$.i8[ptr] >= 48 /* '0' */ && ptr$.i8[ptr] <= 57 /* '9' */) {
              if (tmp > 922337203685477580n) {
                { $pc = 2; continue jump; }
              }
              tmp = BigInt.asUintN(64, BigInt.asUintN(64, tmp * 10n) + BigInt.asUintN(64, BigInt(ptr$.i8[ptr++] - 48 /* '0' */)));
            } else if (ptr$.i8[ptr] === 95 /* '_' */) {
              // underscore may not be first
              if (samePtr(ptrTo(ptr$, ptr), firstdigit)) {
                { $pc = 3; continue jump; }
              }
              // and it must be followed by more digits
              ptr++;
              if (ptr$.i8[ptr] === 0 /* \x0 */ || (__ctype_b_loc()[0][ptr$.i8[ptr] & 0xff] & _ISdigit) === 0) {
                { $pc = 3; continue jump; }
              }
            } else {
              break;
            }
          }
        }
        // require at least one digit
        if (samePtr(ptrTo(ptr$, ptr), firstdigit)) {
          { $pc = 3; continue jump; }
        }
        // allow trailing whitespace, but not other trailing chars
        while (__ctype_b_loc()[0][ptr$.i8[ptr] & 0xff] & _ISspace) {
          ptr++;
        }
        if (ptr$.i8[ptr] !== 0 /* \x0 */) {
          { $pc = 3; continue jump; }
        }
        if (neg) {
          if (pg_neg_u64_overflow(tmp, result)) {
            { $pc = 2; continue jump; }
          }
          return result[0];
        }
        if (tmp > PG_INT64_MAX) {
          { $pc = 2; continue jump; }
        }
        return BigInt.asIntN(64, tmp);
      case 2: // out_of_range
        errsave(escontext, $c, 869, 'pg_strtoint64_safe')?.(errcode(50331778), errmsg("value \"%s\" is out of range for type %s", s, "bigint"));
        return 0n;
      case 3: // invalid_syntax
        errsave(escontext, $c, 875, 'pg_strtoint64_safe')?.(errcode(33685634), errmsg("invalid input syntax for type %s: \"%s\"", "bigint", s));
        return 0n;
    }
    break;
  }
}

/**
 * Convert input string to an unsigned 32 bit integer.
 *
 * Allows any number of leading or trailing whitespace characters.
 *
 * If endloc isn't NULL, store a pointer to the rest of the string there,
 * so that caller can parse the rest.  Otherwise, it's an error if anything
 * but whitespace follows.
 *
 * typname is what is reported in error messages.
 *
 * If escontext points to an ErrorSaveContext node, that is filled instead
 * of throwing an error; the caller must check SOFT_ERROR_OCCURRED()
 * to detect errors.
 */
export function uint32in_subr(s: Ptr, endloc: Arr<Ptr>, typname: Ptr, escontext: Node): number {
  let result: number = 0;
  let cvt: number = 0;
  const endptr = [null] as Arr<Ptr>;
  set_errno(0);
  cvt = Number(BigInt.asIntN(64, strtoull(s, endptr, 0)));
  // strtoul() normally only sets ERANGE.  On some systems it may also set
  // EINVAL, which simply means it couldn't parse the input string.  Be sure
  // to report that the same way as the standard error indication (that
  // endptr == s).
  if (errno !== 0 && errno !== ERANGE || samePtr(endptr[0], s)) {
    errsave(escontext, $c, 914, 'uint32in_subr')?.(errcode(33685634), errmsg("invalid input syntax for type %s: \"%s\"", typname, s));
    return 0;
  }
  if (errno === ERANGE) {
    errsave(escontext, $c, 920, 'uint32in_subr')?.(errcode(50331778), errmsg("value \"%s\" is out of range for type %s", s, typname));
    return 0;
  }
  if (endloc) {
    // caller wants to deal with rest of string
    endloc[0] = endptr[0];
  } else {
    // allow only whitespace after number
    while (endptr[0].$i8(0) !== 0 && (__ctype_b_loc()[0][endptr[0].$i8(0) & 0xff] & _ISspace) !== 0) {
      endptr[0] = endptr[0].$add(1);
    }
    if (endptr[0].$i8(0)) {
      errsave(escontext, $c, 936, 'uint32in_subr')?.(errcode(33685634), errmsg("invalid input syntax for type %s: \"%s\"", typname, s));
      return 0;
    }
  }
  result = cvt >>> 0;
  // Cope with possibility that unsigned long is wider than uint32, in which
  // case strtoul will not raise an error for some values that are out of
  // the range of uint32.
  //
  // For backwards compatibility, we want to accept inputs that are given
  // with a minus sign, so allow the input value if it matches after either
  // signed or unsigned extension to long.
  //
  // To ensure consistent results on 32-bit and 64-bit platforms, make sure
  // the error message is the same as if strtoul() had returned ERANGE.
  if (cvt !== result && cvt !== (result | 0)) {
    errsave(escontext, $c, 959, 'uint32in_subr')?.(errcode(50331778), errmsg("value \"%s\" is out of range for type %s", s, typname));
    return 0;
  }
  return result;
}

/**
 * Convert input string to an unsigned 64 bit integer.
 *
 * Allows any number of leading or trailing whitespace characters.
 *
 * If endloc isn't NULL, store a pointer to the rest of the string there,
 * so that caller can parse the rest.  Otherwise, it's an error if anything
 * but whitespace follows.
 *
 * typname is what is reported in error messages.
 *
 * If escontext points to an ErrorSaveContext node, that is filled instead
 * of throwing an error; the caller must check SOFT_ERROR_OCCURRED()
 * to detect errors.
 */
export function uint64in_subr(s: Ptr, endloc: Arr<Ptr>, typname: Ptr, escontext: Node): bigint {
  let result: bigint = 0n;
  const endptr = [null] as Arr<Ptr>;
  set_errno(0);
  result = strtoull(s, endptr, 0);
  // strtoul[l] normally only sets ERANGE.  On some systems it may also set
  // EINVAL, which simply means it couldn't parse the input string.  Be sure
  // to report that the same way as the standard error indication (that
  // endptr == s).
  if (errno !== 0 && errno !== ERANGE || samePtr(endptr[0], s)) {
    errsave(escontext, $c, 1000, 'uint64in_subr')?.(errcode(33685634), errmsg("invalid input syntax for type %s: \"%s\"", typname, s));
    return 0n;
  }
  if (errno === ERANGE) {
    errsave(escontext, $c, 1006, 'uint64in_subr')?.(errcode(50331778), errmsg("value \"%s\" is out of range for type %s", s, typname));
    return 0n;
  }
  if (endloc) {
    // caller wants to deal with rest of string
    endloc[0] = endptr[0];
  } else {
    // allow only whitespace after number
    while (endptr[0].$i8(0) !== 0 && (__ctype_b_loc()[0][endptr[0].$i8(0) & 0xff] & _ISspace) !== 0) {
      endptr[0] = endptr[0].$add(1);
    }
    if (endptr[0].$i8(0)) {
      errsave(escontext, $c, 1022, 'uint64in_subr')?.(errcode(33685634), errmsg("invalid input syntax for type %s: \"%s\"", typname, s));
      return 0n;
    }
  }
  return result;
}

/**
 * pg_itoa: converts a signed 16-bit integer to its string representation
 * and returns strlen(a).
 *
 * Caller must ensure that 'a' points to enough memory to hold the result
 * (at least 7 bytes, counting a leading sign and trailing NUL).
 *
 * It doesn't seem worth implementing this separately.
 */
export function pg_itoa(i: number, a: Ptr): number {
  return pg_ltoa(i, a);
}

// pg_ultoa_n: converts an unsigned 32-bit integer to its string representation,
// not NUL-terminated, and returns the length of that string representation
//
// Caller must ensure that 'a' points to enough memory to hold the result (at
// least 10 bytes)

// Degenerate case

// Compute the result string.

// pg_ltoa: converts a signed 32-bit integer to its string representation and
// returns strlen(a).
//
// It is the caller's responsibility to ensure that a is at least 12 bytes long,
// which is enough room to hold a minus sign, a maximally long int32, and the
// above terminating NUL.

// Get the decimal representation, not NUL-terminated, and return the length of
// same.  Caller must ensure that a points to at least MAXINT8LEN bytes.

// Degenerate case

// Compute the result string.

// Switch to 32-bit for speed

// pg_lltoa: converts a signed 64-bit integer to its string representation and
// returns strlen(a).
//
// Caller must ensure that 'a' points to enough memory to hold the result
// (at least MAXINT8LEN + 1 bytes, counting a leading sign and trailing NUL).

/**
 * pg_ultostr_zeropad
 *   Converts 'value' into a decimal string representation stored at 'str'.
 *   'minwidth' specifies the minimum width of the result; any extra space
 *   is filled up by prefixing the number with zeros.
 *
 * Returns the ending address of the string result (the last character written
 * plus 1).  Note that no NUL terminator is written.
 *
 * The intended use-case for this function is to build strings that contain
 * multiple individual numbers, for example:
 *
 * str = pg_ultostr_zeropad(str, hours, 2);
 * *str++ = ':';
 * str = pg_ultostr_zeropad(str, mins, 2);
 * *str++ = ':';
 * str = pg_ultostr_zeropad(str, secs, 2);
 * *str = '\0';
 *
 * Note: Caller must ensure that 'str' points to enough memory to hold the
 * result.
 */
export function pg_ultostr_zeropad(str: Ptr, value: number, minwidth: number): Ptr {
  if (value < 100 && minwidth === 2) {
    writeTwo(str.$m, str.$o, value);
    return str.$add(2);
  }
  let len: number = 0;
  if (value < 100 && minwidth === 2) {
    // Short cut for common case
    memcpy(str, DIGIT_TABLE.$add(Math.imul(value, 2) >>> 0), 2);
    return str.$add(2);
  }
  len = pg_ultoa_n(value, str);
  if (len >= minwidth) {
    return str.$add(len);
  }
  memmove(str.$add(minwidth + -len), str, len);
  memset(str, 48 /* '0' */, minwidth - len);
  return str.$add(minwidth);
}

/**
 * pg_ultostr
 *   Converts 'value' into a decimal string representation stored at 'str'.
 *
 * Returns the ending address of the string result (the last character written
 * plus 1).  Note that no NUL terminator is written.
 *
 * The intended use-case for this function is to build strings that contain
 * multiple individual numbers, for example:
 *
 * str = pg_ultostr(str, a);
 * *str++ = ' ';
 * str = pg_ultostr(str, b);
 * *str = '\0';
 *
 * Note: Caller must ensure that 'str' points to enough memory to hold the
 * result.
 */
export function pg_ultostr(str: Ptr, value: number): Ptr {
  const len: number = pg_ultoa_n(value, str);
  return str.$add(len);
}

// pgstrcasecmp.c
//    Portable SQL-like case-independent comparisons and conversions.
//
// SQL99 specifies Unicode-aware case normalization, which we don't yet
// have the infrastructure for.  Instead we use tolower() to provide a
// locale-aware translation.  However, there are some locales where this
// is not right either (eg, Turkish may do strange things with 'i' and
// 'I').  Our current compromise is to use tolower() for characters with
// the high bit set, and use an ASCII-only downcasing for 7-bit
// characters.
//
// NB: this code should match downcase_truncate_identifier() in scansup.c.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
// src/port/pgstrcasecmp.c
import { _ISlower, _ISupper } from '../include/system.ts';
import { Ptr, memOf, offOf } from '../runtime/c.ts';
import { __ctype_b_loc, tolower, toupper } from '../runtime/libc.ts';

/** Case-independent comparison of two null-terminated strings. */
export function pg_strcasecmp(s1_in: Ptr, s2_in: Ptr): number {
  let s1$ = memOf(s1_in), s1 = offOf(s1_in);
  let s2$ = memOf(s2_in), s2 = offOf(s2_in);
  for (;;) {
    let ch1: number = s1$.i8[s1++] & 0xff;
    let ch2: number = s2$.i8[s2++] & 0xff;
    if (ch1 !== ch2) {
      if (ch1 >= 65 /* 'A' */ && ch1 <= 90 /* 'Z' */) {
        ch1 = ch1 + 32 & 0xff;
      } else if ((ch1 & 0x80) !== 0 && (__ctype_b_loc()[0][ch1] & _ISupper) !== 0) {
        ch1 = tolower(ch1) & 0xff;
      }
      if (ch2 >= 65 /* 'A' */ && ch2 <= 90 /* 'Z' */) {
        ch2 = ch2 + 32 & 0xff;
      } else if ((ch2 & 0x80) !== 0 && (__ctype_b_loc()[0][ch2] & _ISupper) !== 0) {
        ch2 = tolower(ch2) & 0xff;
      }
      if (ch1 !== ch2) {
        return ch1 - ch2;
      }
    }
    if (ch1 === 0) {
      break;
    }
  }
  return 0;
}

/**
 * Case-independent comparison of two not-necessarily-null-terminated strings.
 * At most n bytes will be examined from each string.
 */
export function pg_strncasecmp(s1_in: Ptr, s2_in: Ptr, n: number): number {
  let s1$ = memOf(s1_in), s1 = offOf(s1_in);
  let s2$ = memOf(s2_in), s2 = offOf(s2_in);
  while (n-- > 0) {
    let ch1: number = s1$.i8[s1++] & 0xff;
    let ch2: number = s2$.i8[s2++] & 0xff;
    if (ch1 !== ch2) {
      if (ch1 >= 65 /* 'A' */ && ch1 <= 90 /* 'Z' */) {
        ch1 = ch1 + 32 & 0xff;
      } else if ((ch1 & 0x80) !== 0 && (__ctype_b_loc()[0][ch1] & _ISupper) !== 0) {
        ch1 = tolower(ch1) & 0xff;
      }
      if (ch2 >= 65 /* 'A' */ && ch2 <= 90 /* 'Z' */) {
        ch2 = ch2 + 32 & 0xff;
      } else if ((ch2 & 0x80) !== 0 && (__ctype_b_loc()[0][ch2] & _ISupper) !== 0) {
        ch2 = tolower(ch2) & 0xff;
      }
      if (ch1 !== ch2) {
        return ch1 - ch2;
      }
    }
    if (ch1 === 0) {
      break;
    }
  }
  return 0;
}

/**
 * Fold a character to upper case.
 *
 * Unlike some versions of toupper(), this is safe to apply to characters
 * that aren't lower case letters.  Note however that the whole thing is
 * a bit bogus for multibyte character sets.
 */
export function pg_toupper(ch: number): number {
  if (ch >= 97 /* 'a' */ && ch <= 122 /* 'z' */) {
    ch = ch + -32 & 0xff;
  } else if ((ch & 0x80) !== 0 && (__ctype_b_loc()[0][ch] & _ISlower) !== 0) {
    ch = toupper(ch) & 0xff;
  }
  return ch;
}

/**
 * Fold a character to lower case.
 *
 * Unlike some versions of tolower(), this is safe to apply to characters
 * that aren't upper case letters.  Note however that the whole thing is
 * a bit bogus for multibyte character sets.
 */
export function pg_tolower(ch: number): number {
  if (ch >= 65 /* 'A' */ && ch <= 90 /* 'Z' */) {
    ch = ch + 32 & 0xff;
  } else if ((ch & 0x80) !== 0 && (__ctype_b_loc()[0][ch] & _ISupper) !== 0) {
    ch = tolower(ch) & 0xff;
  }
  return ch;
}

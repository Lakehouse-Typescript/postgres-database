// wchar.c
//   Functions for working with multibyte characters in various encodings.
//
// Portions Copyright (c) 1998-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/common/wchar.c
import { PG_GB18030, PG_SQL_ASCII, PG_UNUSED_1, PG_UTF8, SS2, SS3, _PG_LAST_ENCODING_, pg_wchar_tbl } from '../include/mb/pg_wchar.ts';
import { unicode_to_utf8, utf8_to_unicode } from '../include/mb/pg_wchar.inline.ts';
import { INT_MAX } from '../include/system.ts';
import { is_valid_ascii } from '../include/utils/ascii.inline.ts';
import { Arr, Layout, Ptr, Struct, elemAt, firstOf, memOf, offOf, ptrTo, structArray, toInt8 } from '../runtime/c.ts';
import { memchr, strnlen } from '../runtime/libc.ts';
import type { pg_wchar } from '../include/mb/pg_wchar.ts';

export const NONUTF8_INVALID_BYTE0 = 141;
export const NONUTF8_INVALID_BYTE1 = 32;
export const ILL = 0;
export const ASC = 22528;
export const CR1 = 1091239968;
export const CR2 = 51052576;
export const CR3 = 34276384;
export const L2A = 32768;
export const L3A = 12288;
export const L3B = 2048;
export const L3C = 40960;
export const L4A = 51200;
export const L4B = 10240;
export const L4C = 61440;
export const BGN = 11;
export const STRIDE_LENGTH = 16;
export const END = 11;
export const ERR = 0;

export class mbinterval extends Struct {
  first: number = 0;
  last: number = 0;
  $copy(s: any): void { this.first = s.first; this.last = s.last; }
  $clear(): void { this.first = 0; this.last = 0; }
  static at(p: mbinterval, i: number): mbinterval { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["first", 0, "u32", 0], ["last", 4, "u32", 0]];
}

// In today's multibyte encodings other than UTF8, this two-byte sequence
// ensures pg_encoding_mblen() == 2 && pg_encoding_verifymbstr() == 0.
//
// For historical reasons, several verifychar implementations opt to reject
// this pair specifically.  Byte pair range constraints, in encoding
// originator documentation, always excluded this pair.  No core conversion
// could translate it.  However, longstanding verifychar implementations
// accepted any non-NUL byte.  big5_to_euc_tw even translates pairs not
// valid per encoding originator documentation.  To avoid tightening core
// or non-core conversions in a security patch, we sought this one pair.
//
// PQescapeString() historically used spaces for BYTE1; many other values
// could suffice for BYTE1.

// Operations on multi-byte encodings are driven by a table of helper
// functions.
//
// To add an encoding support, define mblen(), dsplen(), verifychar() and
// verifystr() for the encoding.  For server-encodings, also define mb2wchar()
// and wchar2mb() conversion functions.
//
// These functions generally assume that their input is validly formed.
// The "verifier" functions, further down in the file, have to be more
// paranoid.
//
// We expect that mblen() does not need to examine more than the first byte
// of the character to discover the correct length.  GB18030 is an exception
// to that rule, though, as it also looks at second byte.  But even that
// behaves in a predictable way, if you only pass the first byte: it will
// treat 4-byte encoded characters as two 2-byte encoded characters, which is
// good enough for all current uses.
//
// Note: for the display output of psql to work properly, the return values
// of the dsplen functions must conform to the Unicode standard. In particular
// the NUL character is zero width and control characters are generally
// width -1. It is recommended that non-ASCII encodings refer their ASCII
// subset to the ASCII routines to ensure consistency.

// No error-reporting facility.  Ignore incomplete trailing byte sequence.

/** SQL/ASCII */
export function pg_ascii2wchar_with_len(from_in: Ptr, to_in: Arr<pg_wchar>, len: number): number {
  let from$ = memOf(from_in), from = offOf(from_in);
  let to$ = to_in, to = 0;
  let cnt: number = 0;
  while (len > 0 && from$.u8[from] !== 0) {
    to$[to++] = from$.u8[from++];
    len--;
    cnt++;
  }
  to$[to] = 0;
  return cnt;
}

export function pg_ascii_mblen(s: Ptr): number {
  return 1;
}

export function pg_ascii_dsplen(s: Ptr): number {
  if (s.$m.u8[s.$o] === 0 /* \x0 */) {
    return 0;
  }
  if (s.$m.u8[s.$o] < 0x20 || s.$m.u8[s.$o] === 0x7f) {
    return -1;
  }
  return 1;
}

/** EUC */
export function pg_euc2wchar_with_len(from_in: Ptr, to_in: Arr<pg_wchar>, len: number): number {
  let from$ = memOf(from_in), from = offOf(from_in);
  let to$ = to_in, to = 0;
  let cnt: number = 0;
  while (len > 0 && from$.u8[from] !== 0) {
    if (from$.u8[from] === SS2) {
      // JIS X 0201 (so called "1 byte KANA")
      if (len < 2) {
        break;
      }
      from++;
      to$[to] = (SS2 << 8 | from$.u8[from++]) >>> 0;
      len -= 2;
    } else if (from$.u8[from] === SS3) {
      // JIS X 0212 KANJI
      if (len < 3) {
        break;
      }
      from++;
      to$[to] = (SS3 << 16 | from$.u8[from++] << 8) >>> 0;
      to$[to] = (to$[to] | from$.u8[from++]) >>> 0;
      len -= 3;
    } else if (from$.u8[from] & 0x80) {
      // JIS X 0208 KANJI
      if (len < 2) {
        break;
      }
      to$[to] = from$.u8[from++] << 8 >>> 0;
      to$[to] = (to$[to] | from$.u8[from++]) >>> 0;
      len -= 2;
    } else {
      // must be ASCII
      to$[to] = from$.u8[from++];
      len--;
    }
    to++;
    cnt++;
  }
  to$[to] = 0;
  return cnt;
}

export function pg_euc_mblen(s: Ptr): number {
  let len: number = 0;
  if (s.$m.u8[s.$o] === SS2) {
    len = 2;
  } else if (s.$m.u8[s.$o] === SS3) {
    len = 3;
  } else if (s.$m.u8[s.$o] & 0x80) {
    len = 2;
  } else {
    len = 1;
  }
  return len;
}

export function pg_euc_dsplen(s: Ptr): number {
  let len: number = 0;
  if (s.$m.u8[s.$o] === SS2) {
    len = 2;
  } else if (s.$m.u8[s.$o] === SS3) {
    len = 2;
  } else if (s.$m.u8[s.$o] & 0x80) {
    len = 2;
  } else {
    len = pg_ascii_dsplen(s);
  }
  return len;
}

/** EUC_JP */
export function pg_eucjp2wchar_with_len(from: Ptr, to: Arr<pg_wchar>, len: number): number {
  return pg_euc2wchar_with_len(from, to, len);
}

export function pg_eucjp_mblen(s: Ptr): number {
  return pg_euc_mblen(s);
}

export function pg_eucjp_dsplen(s: Ptr): number {
  let len: number = 0;
  if (s.$m.u8[s.$o] === SS2) {
    len = 1;
  } else if (s.$m.u8[s.$o] === SS3) {
    len = 2;
  } else if (s.$m.u8[s.$o] & 0x80) {
    len = 2;
  } else {
    len = pg_ascii_dsplen(s);
  }
  return len;
}

/** EUC_KR */
export function pg_euckr2wchar_with_len(from: Ptr, to: Arr<pg_wchar>, len: number): number {
  return pg_euc2wchar_with_len(from, to, len);
}

export function pg_euckr_mblen(s: Ptr): number {
  return pg_euc_mblen(s);
}

export function pg_euckr_dsplen(s: Ptr): number {
  return pg_euc_dsplen(s);
}

/** EUC_CN */
export function pg_euccn2wchar_with_len(from_in: Ptr, to_in: Arr<pg_wchar>, len: number): number {
  let from$ = memOf(from_in), from = offOf(from_in);
  let to$ = to_in, to = 0;
  let cnt: number = 0;
  while (len > 0 && from$.u8[from] !== 0) {
    if (from$.u8[from] === SS2) {
      // code set 2 (unused?)
      if (len < 3) {
        break;
      }
      from++;
      to$[to] = (SS2 << 16 | from$.u8[from++] << 8) >>> 0;
      to$[to] = (to$[to] | from$.u8[from++]) >>> 0;
      len -= 3;
    } else if (from$.u8[from] === SS3) {
      // code set 3 (unused ?)
      if (len < 3) {
        break;
      }
      from++;
      to$[to] = (SS3 << 16 | from$.u8[from++] << 8) >>> 0;
      to$[to] = (to$[to] | from$.u8[from++]) >>> 0;
      len -= 3;
    } else if (from$.u8[from] & 0x80) {
      // code set 1
      if (len < 2) {
        break;
      }
      to$[to] = from$.u8[from++] << 8 >>> 0;
      to$[to] = (to$[to] | from$.u8[from++]) >>> 0;
      len -= 2;
    } else {
      to$[to] = from$.u8[from++];
      len--;
    }
    to++;
    cnt++;
  }
  to$[to] = 0;
  return cnt;
}

/**
 * mbverifychar does not accept SS2 or SS3 (CS2 and CS3 are not defined for
 * EUC_CN), but mb2wchar_with_len does.  Tell a coherent story for code that
 * relies on agreement between mb2wchar_with_len and mblen.  Invalid text
 * datums (e.g. from shared catalogs) reach this.
 */
export function pg_euccn_mblen(s: Ptr): number {
  let len: number = 0;
  if (s.$m.u8[s.$o] === SS2) {
    len = 3;
  } else if (s.$m.u8[s.$o] === SS3) {
    len = 3;
  } else if (s.$m.u8[s.$o] & 0x80) {
    len = 2;
  } else {
    len = 1;
  }
  return len;
}

export function pg_euccn_dsplen(s: Ptr): number {
  let len: number = 0;
  if (s.$m.u8[s.$o] & 0x80) {
    len = 2;
  } else {
    len = pg_ascii_dsplen(s);
  }
  return len;
}

/** EUC_TW */
export function pg_euctw2wchar_with_len(from_in: Ptr, to_in: Arr<pg_wchar>, len: number): number {
  let from$ = memOf(from_in), from = offOf(from_in);
  let to$ = to_in, to = 0;
  let cnt: number = 0;
  while (len > 0 && from$.u8[from] !== 0) {
    if (from$.u8[from] === SS2) {
      // code set 2
      if (len < 4) {
        break;
      }
      from++;
      to$[to] = ((SS2 << 24) >>> 0 | from$.u8[from++] << 16 >>> 0) >>> 0;
      to$[to] = (to$[to] | from$.u8[from++] << 8 >>> 0) >>> 0;
      to$[to] = (to$[to] | from$.u8[from++]) >>> 0;
      len -= 4;
    } else if (from$.u8[from] === SS3) {
      // code set 3 (unused?)
      if (len < 3) {
        break;
      }
      from++;
      to$[to] = (SS3 << 16 | from$.u8[from++] << 8) >>> 0;
      to$[to] = (to$[to] | from$.u8[from++]) >>> 0;
      len -= 3;
    } else if (from$.u8[from] & 0x80) {
      // code set 2
      if (len < 2) {
        break;
      }
      to$[to] = from$.u8[from++] << 8 >>> 0;
      to$[to] = (to$[to] | from$.u8[from++]) >>> 0;
      len -= 2;
    } else {
      to$[to] = from$.u8[from++];
      len--;
    }
    to++;
    cnt++;
  }
  to$[to] = 0;
  return cnt;
}

export function pg_euctw_mblen(s: Ptr): number {
  let len: number = 0;
  if (s.$m.u8[s.$o] === SS2) {
    len = 4;
  } else if (s.$m.u8[s.$o] === SS3) {
    len = 3;
  } else if (s.$m.u8[s.$o] & 0x80) {
    len = 2;
  } else {
    len = 1;
  }
  return len;
}

export function pg_euctw_dsplen(s: Ptr): number {
  let len: number = 0;
  if (s.$m.u8[s.$o] === SS2) {
    len = 2;
  } else if (s.$m.u8[s.$o] === SS3) {
    len = 2;
  } else if (s.$m.u8[s.$o] & 0x80) {
    len = 2;
  } else {
    len = pg_ascii_dsplen(s);
  }
  return len;
}

/**
 * Convert pg_wchar to EUC_* encoding.
 * caller must allocate enough space for "to", including a trailing zero!
 * len: length of from.
 * "from" not necessarily null terminated.
 */
export function pg_wchar2euc_with_len(from_in: Arr<pg_wchar>, to_in: Ptr, len: number): number {
  let from$ = from_in, from = 0;
  let to$ = memOf(to_in), to = offOf(to_in);
  let cnt: number = 0;
  while (len > 0 && from$[from] !== 0) {
    let c: number = 0;
    if (c = from$[from] >>> 24 & 0xff) {
      to$.u8[to++] = c;
      to$.u8[to++] = (from$[from] >>> 16 & 0xff) & 0xff;
      to$.u8[to++] = (from$[from] >>> 8 & 0xff) & 0xff;
      to$.u8[to++] = (from$[from] & 0xff) & 0xff;
      cnt += 4;
    } else if (c = from$[from] >>> 16 & 0xff) {
      to$.u8[to++] = c;
      to$.u8[to++] = (from$[from] >>> 8 & 0xff) & 0xff;
      to$.u8[to++] = (from$[from] & 0xff) & 0xff;
      cnt += 3;
    } else if (c = from$[from] >>> 8 & 0xff) {
      to$.u8[to++] = c;
      to$.u8[to++] = (from$[from] & 0xff) & 0xff;
      cnt += 2;
    } else {
      to$.u8[to++] = from$[from] & 0xff;
      cnt++;
    }
    from++;
    len--;
  }
  to$.u8[to] = 0;
  return cnt;
}

/** JOHAB */
export function pg_johab_mblen(s: Ptr): number {
  return pg_euc_mblen(s);
}

export function pg_johab_dsplen(s: Ptr): number {
  return pg_euc_dsplen(s);
}

/**
 * convert UTF8 string to pg_wchar (UCS-4)
 * caller must allocate enough space for "to", including a trailing zero!
 * len: length of from.
 * "from" not necessarily null terminated.
 */
export function pg_utf2wchar_with_len(from_in: Ptr, to_in: Arr<pg_wchar>, len: number): number {
  let from$ = memOf(from_in), from = offOf(from_in);
  let to$ = to_in, to = 0;
  let cnt: number = 0;
  let c1: number = 0;
  let c2: number = 0;
  let c3: number = 0;
  let c4: number = 0;
  while (len > 0 && from$.u8[from] !== 0) {
    if ((from$.u8[from] & 0x80) === 0) {
      to$[to] = from$.u8[from++];
      len--;
    } else if ((from$.u8[from] & 0xe0) === 0xc0) {
      if (len < 2) {
        break;
      }
      c1 = (from$.u8[from++] & 0x1f) >>> 0;
      c2 = (from$.u8[from++] & 0x3f) >>> 0;
      to$[to] = ((c1 << 6) >>> 0 | c2) >>> 0;
      len -= 2;
    } else if ((from$.u8[from] & 0xf0) === 0xe0) {
      if (len < 3) {
        break;
      }
      c1 = (from$.u8[from++] & 0xf) >>> 0;
      c2 = (from$.u8[from++] & 0x3f) >>> 0;
      c3 = (from$.u8[from++] & 0x3f) >>> 0;
      to$[to] = (((c1 << 12) >>> 0 | (c2 << 6) >>> 0) >>> 0 | c3) >>> 0;
      len -= 3;
    } else if ((from$.u8[from] & 0xf8) === 0xf0) {
      if (len < 4) {
        break;
      }
      c1 = (from$.u8[from++] & 0x7) >>> 0;
      c2 = (from$.u8[from++] & 0x3f) >>> 0;
      c3 = (from$.u8[from++] & 0x3f) >>> 0;
      c4 = (from$.u8[from++] & 0x3f) >>> 0;
      to$[to] = ((((c1 << 18) >>> 0 | (c2 << 12) >>> 0) >>> 0 | (c3 << 6) >>> 0) >>> 0 | c4) >>> 0;
      len -= 4;
    } else {
      // treat a bogus char as length 1; not ours to raise error
      to$[to] = from$.u8[from++];
      len--;
    }
    to++;
    cnt++;
  }
  to$[to] = 0;
  return cnt;
}

/**
 * Trivial conversion from pg_wchar to UTF-8.
 * caller should allocate enough space for "to"
 * len: length of from.
 * "from" not necessarily null terminated.
 */
export function pg_wchar2utf_with_len(from_in: Arr<pg_wchar>, to_in: Ptr, len: number): number {
  let from$ = from_in, from = 0;
  let to$ = memOf(to_in), to = offOf(to_in);
  let cnt: number = 0;
  while (len > 0 && from$[from] !== 0) {
    let char_len: number = 0;
    unicode_to_utf8(from$[from], ptrTo(to$, to));
    char_len = pg_utf_mblen_private(ptrTo(to$, to));
    cnt += char_len;
    to += char_len;
    from++;
    len--;
  }
  to$.u8[to] = 0;
  return cnt;
}

/**
 * Return the byte length of a UTF8 character pointed to by s
 *
 * Note: in the current implementation we do not support UTF8 sequences
 * of more than 4 bytes; hence do NOT return a value larger than 4.
 * We return "1" for any leading byte that is either flat-out illegal or
 * indicates a length larger than we support.
 *
 * pg_utf2wchar_with_len(), utf8_to_unicode(), pg_utf8_islegal(), and perhaps
 * other places would need to be fixed to change this.
 */
export function pg_utf_mblen_private(s: Ptr): number {
  let len: number = 0;
  if ((s.$m.u8[s.$o] & 0x80) === 0) {
    len = 1;
  } else if ((s.$m.u8[s.$o] & 0xe0) === 0xc0) {
    len = 2;
  } else if ((s.$m.u8[s.$o] & 0xf0) === 0xe0) {
    len = 3;
  } else if ((s.$m.u8[s.$o] & 0xf8) === 0xf0) {
    len = 4;
  } else {
    len = 1;
  }
  return len;
}

// This is an implementation of wcwidth() and wcswidth() as defined in
// "The Single UNIX Specification, Version 2, The Open Group, 1997"
// <http://www.unix.org/online.html>
//
// Markus Kuhn -- 2001-09-08 -- public domain
//
// customised for PostgreSQL
//
// original available at : http://www.cl.cam.ac.uk/~mgk25/ucs/wcwidth.c

/** auxiliary function for binary search in interval table */
export function mbbisearch(ucs: pg_wchar, table: mbinterval, max: number): number {
  let min: number = 0;
  let mid: number = 0;
  if (ucs < table.first || ucs > mbinterval.at(table, max).last) {
    return 0;
  }
  while (max >= min) {
    mid = Math.trunc((min + max) / 2);
    if (ucs > mbinterval.at(table, mid).last) {
      min = mid + 1;
    } else if (ucs < mbinterval.at(table, mid).first) {
      max = mid - 1;
    } else {
      return 1;
    }
  }
  return 0;
}

/**
 * The following functions define the column width of an ISO 10646
 * character as follows:
 *
 *   - The null character (U+0000) has a column width of 0.
 *
 *   - Other C0/C1 control characters and DEL will lead to a return
 *   value of -1.
 *
 *   - Non-spacing and enclosing combining characters (general
 *   category code Mn, Me or Cf in the Unicode database) have a
 *   column width of 0.
 *
 *   - Spacing characters in the East Asian Wide (W) or East Asian
 *   FullWidth (F) category as defined in Unicode Technical
 *   Report #11 have a column width of 2.
 *
 *   - All remaining characters (including all printable
 *   ISO 8859-1 and WGL4 characters, Unicode control characters,
 *   etc.) have a column width of 1.
 *
 * This implementation assumes that wchar_t characters are encoded
 * in ISO 10646.
 */
let ucs_wcwidth$nonspacing: mbinterval[] = structArray(mbinterval, 341, [{ first: 0xad, last: 0xad }, { first: 0x300, last: 0x36f }, { first: 0x483, last: 0x489 }, { first: 0x591, last: 0x5bd }, { first: 0x5bf, last: 0x5bf }, { first: 0x5c1, last: 0x5c2 }, { first: 0x5c4, last: 0x5c5 }, { first: 0x5c7, last: 0x5c7 }, { first: 0x600, last: 0x605 }, { first: 0x610, last: 0x61a }, { first: 0x61c, last: 0x61c }, { first: 0x64b, last: 0x65f }, { first: 0x670, last: 0x670 }, { first: 0x6d6, last: 0x6dd }, { first: 0x6df, last: 0x6e4 }, { first: 0x6e7, last: 0x6e8 }, { first: 0x6ea, last: 0x6ed }, { first: 0x70f, last: 0x70f }, { first: 0x711, last: 0x711 }, { first: 0x730, last: 0x74a }, { first: 0x7a6, last: 0x7b0 }, { first: 0x7eb, last: 0x7f3 }, { first: 0x7fd, last: 0x7fd }, { first: 0x816, last: 0x819 }, { first: 0x81b, last: 0x823 }, { first: 0x825, last: 0x827 }, { first: 0x829, last: 0x82d }, { first: 0x859, last: 0x85b }, { first: 0x890, last: 0x89f }, { first: 0x8ca, last: 0x902 }, { first: 0x93a, last: 0x93a }, { first: 0x93c, last: 0x93c }, { first: 0x941, last: 0x948 }, { first: 0x94d, last: 0x94d }, { first: 0x951, last: 0x957 }, { first: 0x962, last: 0x963 }, { first: 0x981, last: 0x981 }, { first: 0x9bc, last: 0x9bc }, { first: 0x9c1, last: 0x9c4 }, { first: 0x9cd, last: 0x9cd }, { first: 0x9e2, last: 0x9e3 }, { first: 0x9fe, last: 0xa02 }, { first: 0xa3c, last: 0xa3c }, { first: 0xa41, last: 0xa51 }, { first: 0xa70, last: 0xa71 }, { first: 0xa75, last: 0xa75 }, { first: 0xa81, last: 0xa82 }, { first: 0xabc, last: 0xabc }, { first: 0xac1, last: 0xac8 }, { first: 0xacd, last: 0xacd }, { first: 0xae2, last: 0xae3 }, { first: 0xafa, last: 0xb01 }, { first: 0xb3c, last: 0xb3c }, { first: 0xb3f, last: 0xb3f }, { first: 0xb41, last: 0xb44 }, { first: 0xb4d, last: 0xb56 }, { first: 0xb62, last: 0xb63 }, { first: 0xb82, last: 0xb82 }, { first: 0xbc0, last: 0xbc0 }, { first: 0xbcd, last: 0xbcd }, { first: 0xc00, last: 0xc00 }, { first: 0xc04, last: 0xc04 }, { first: 0xc3c, last: 0xc3c }, { first: 0xc3e, last: 0xc40 }, { first: 0xc46, last: 0xc56 }, { first: 0xc62, last: 0xc63 }, { first: 0xc81, last: 0xc81 }, { first: 0xcbc, last: 0xcbc }, { first: 0xcbf, last: 0xcbf }, { first: 0xcc6, last: 0xcc6 }, { first: 0xccc, last: 0xccd }, { first: 0xce2, last: 0xce3 }, { first: 0xd00, last: 0xd01 }, { first: 0xd3b, last: 0xd3c }, { first: 0xd41, last: 0xd44 }, { first: 0xd4d, last: 0xd4d }, { first: 0xd62, last: 0xd63 }, { first: 0xd81, last: 0xd81 }, { first: 0xdca, last: 0xdca }, { first: 0xdd2, last: 0xdd6 }, { first: 0xe31, last: 0xe31 }, { first: 0xe34, last: 0xe3a }, { first: 0xe47, last: 0xe4e }, { first: 0xeb1, last: 0xeb1 }, { first: 0xeb4, last: 0xebc }, { first: 0xec8, last: 0xece }, { first: 0xf18, last: 0xf19 }, { first: 0xf35, last: 0xf35 }, { first: 0xf37, last: 0xf37 }, { first: 0xf39, last: 0xf39 }, { first: 0xf71, last: 0xf7e }, { first: 0xf80, last: 0xf84 }, { first: 0xf86, last: 0xf87 }, { first: 0xf8d, last: 0xfbc }, { first: 0xfc6, last: 0xfc6 }, { first: 0x102d, last: 0x1030 }, { first: 0x1032, last: 0x1037 }, { first: 0x1039, last: 0x103a }, { first: 0x103d, last: 0x103e }, { first: 0x1058, last: 0x1059 }, { first: 0x105e, last: 0x1060 }, { first: 0x1071, last: 0x1074 }, { first: 0x1082, last: 0x1082 }, { first: 0x1085, last: 0x1086 }, { first: 0x108d, last: 0x108d }, { first: 0x109d, last: 0x109d }, { first: 0x135d, last: 0x135f }, { first: 0x1712, last: 0x1714 }, { first: 0x1732, last: 0x1733 }, { first: 0x1752, last: 0x1753 }, { first: 0x1772, last: 0x1773 }, { first: 0x17b4, last: 0x17b5 }, { first: 0x17b7, last: 0x17bd }, { first: 0x17c6, last: 0x17c6 }, { first: 0x17c9, last: 0x17d3 }, { first: 0x17dd, last: 0x17dd }, { first: 0x180b, last: 0x180f }, { first: 0x1885, last: 0x1886 }, { first: 0x18a9, last: 0x18a9 }, { first: 0x1920, last: 0x1922 }, { first: 0x1927, last: 0x1928 }, { first: 0x1932, last: 0x1932 }, { first: 0x1939, last: 0x193b }, { first: 0x1a17, last: 0x1a18 }, { first: 0x1a1b, last: 0x1a1b }, { first: 0x1a56, last: 0x1a56 }, { first: 0x1a58, last: 0x1a60 }, { first: 0x1a62, last: 0x1a62 }, { first: 0x1a65, last: 0x1a6c }, { first: 0x1a73, last: 0x1a7f }, { first: 0x1ab0, last: 0x1b03 }, { first: 0x1b34, last: 0x1b34 }, { first: 0x1b36, last: 0x1b3a }, { first: 0x1b3c, last: 0x1b3c }, { first: 0x1b42, last: 0x1b42 }, { first: 0x1b6b, last: 0x1b73 }, { first: 0x1b80, last: 0x1b81 }, { first: 0x1ba2, last: 0x1ba5 }, { first: 0x1ba8, last: 0x1ba9 }, { first: 0x1bab, last: 0x1bad }, { first: 0x1be6, last: 0x1be6 }, { first: 0x1be8, last: 0x1be9 }, { first: 0x1bed, last: 0x1bed }, { first: 0x1bef, last: 0x1bf1 }, { first: 0x1c2c, last: 0x1c33 }, { first: 0x1c36, last: 0x1c37 }, { first: 0x1cd0, last: 0x1cd2 }, { first: 0x1cd4, last: 0x1ce0 }, { first: 0x1ce2, last: 0x1ce8 }, { first: 0x1ced, last: 0x1ced }, { first: 0x1cf4, last: 0x1cf4 }, { first: 0x1cf8, last: 0x1cf9 }, { first: 0x1dc0, last: 0x1dff }, { first: 0x200b, last: 0x200f }, { first: 0x202a, last: 0x202e }, { first: 0x2060, last: 0x206f }, { first: 0x20d0, last: 0x20f0 }, { first: 0x2cef, last: 0x2cf1 }, { first: 0x2d7f, last: 0x2d7f }, { first: 0x2de0, last: 0x2dff }, { first: 0x302a, last: 0x302d }, { first: 0x3099, last: 0x309a }, { first: 0xa66f, last: 0xa672 }, { first: 0xa674, last: 0xa67d }, { first: 0xa69e, last: 0xa69f }, { first: 0xa6f0, last: 0xa6f1 }, { first: 0xa802, last: 0xa802 }, { first: 0xa806, last: 0xa806 }, { first: 0xa80b, last: 0xa80b }, { first: 0xa825, last: 0xa826 }, { first: 0xa82c, last: 0xa82c }, { first: 0xa8c4, last: 0xa8c5 }, { first: 0xa8e0, last: 0xa8f1 }, { first: 0xa8ff, last: 0xa8ff }, { first: 0xa926, last: 0xa92d }, { first: 0xa947, last: 0xa951 }, { first: 0xa980, last: 0xa982 }, { first: 0xa9b3, last: 0xa9b3 }, { first: 0xa9b6, last: 0xa9b9 }, { first: 0xa9bc, last: 0xa9bd }, { first: 0xa9e5, last: 0xa9e5 }, { first: 0xaa29, last: 0xaa2e }, { first: 0xaa31, last: 0xaa32 }, { first: 0xaa35, last: 0xaa36 }, { first: 0xaa43, last: 0xaa43 }, { first: 0xaa4c, last: 0xaa4c }, { first: 0xaa7c, last: 0xaa7c }, { first: 0xaab0, last: 0xaab0 }, { first: 0xaab2, last: 0xaab4 }, { first: 0xaab7, last: 0xaab8 }, { first: 0xaabe, last: 0xaabf }, { first: 0xaac1, last: 0xaac1 }, { first: 0xaaec, last: 0xaaed }, { first: 0xaaf6, last: 0xaaf6 }, { first: 0xabe5, last: 0xabe5 }, { first: 0xabe8, last: 0xabe8 }, { first: 0xabed, last: 0xabed }, { first: 0xfb1e, last: 0xfb1e }, { first: 0xfe00, last: 0xfe0f }, { first: 0xfe20, last: 0xfe2f }, { first: 0xfeff, last: 0xfeff }, { first: 0xfff9, last: 0xfffb }, { first: 0x101fd, last: 0x101fd }, { first: 0x102e0, last: 0x102e0 }, { first: 0x10376, last: 0x1037a }, { first: 0x10a01, last: 0x10a0f }, { first: 0x10a38, last: 0x10a3f }, { first: 0x10ae5, last: 0x10ae6 }, { first: 0x10d24, last: 0x10d27 }, { first: 0x10d69, last: 0x10d6d }, { first: 0x10eab, last: 0x10eac }, { first: 0x10efa, last: 0x10eff }, { first: 0x10f46, last: 0x10f50 }, { first: 0x10f82, last: 0x10f85 }, { first: 0x11001, last: 0x11001 }, { first: 0x11038, last: 0x11046 }, { first: 0x11070, last: 0x11070 }, { first: 0x11073, last: 0x11074 }, { first: 0x1107f, last: 0x11081 }, { first: 0x110b3, last: 0x110b6 }, { first: 0x110b9, last: 0x110ba }, { first: 0x110bd, last: 0x110bd }, { first: 0x110c2, last: 0x110cd }, { first: 0x11100, last: 0x11102 }, { first: 0x11127, last: 0x1112b }, { first: 0x1112d, last: 0x11134 }, { first: 0x11173, last: 0x11173 }, { first: 0x11180, last: 0x11181 }, { first: 0x111b6, last: 0x111be }, { first: 0x111c9, last: 0x111cc }, { first: 0x111cf, last: 0x111cf }, { first: 0x1122f, last: 0x11231 }, { first: 0x11234, last: 0x11234 }, { first: 0x11236, last: 0x11237 }, { first: 0x1123e, last: 0x1123e }, { first: 0x11241, last: 0x11241 }, { first: 0x112df, last: 0x112df }, { first: 0x112e3, last: 0x112ea }, { first: 0x11300, last: 0x11301 }, { first: 0x1133b, last: 0x1133c }, { first: 0x11340, last: 0x11340 }, { first: 0x11366, last: 0x11374 }, { first: 0x113bb, last: 0x113c0 }, { first: 0x113ce, last: 0x113ce }, { first: 0x113d0, last: 0x113d0 }, { first: 0x113d2, last: 0x113d2 }, { first: 0x113e1, last: 0x113e2 }, { first: 0x11438, last: 0x1143f }, { first: 0x11442, last: 0x11444 }, { first: 0x11446, last: 0x11446 }, { first: 0x1145e, last: 0x1145e }, { first: 0x114b3, last: 0x114b8 }, { first: 0x114ba, last: 0x114ba }, { first: 0x114bf, last: 0x114c0 }, { first: 0x114c2, last: 0x114c3 }, { first: 0x115b2, last: 0x115b5 }, { first: 0x115bc, last: 0x115bd }, { first: 0x115bf, last: 0x115c0 }, { first: 0x115dc, last: 0x115dd }, { first: 0x11633, last: 0x1163a }, { first: 0x1163d, last: 0x1163d }, { first: 0x1163f, last: 0x11640 }, { first: 0x116ab, last: 0x116ab }, { first: 0x116ad, last: 0x116ad }, { first: 0x116b0, last: 0x116b5 }, { first: 0x116b7, last: 0x116b7 }, { first: 0x1171d, last: 0x1171d }, { first: 0x1171f, last: 0x1171f }, { first: 0x11722, last: 0x11725 }, { first: 0x11727, last: 0x1172b }, { first: 0x1182f, last: 0x11837 }, { first: 0x11839, last: 0x1183a }, { first: 0x1193b, last: 0x1193c }, { first: 0x1193e, last: 0x1193e }, { first: 0x11943, last: 0x11943 }, { first: 0x119d4, last: 0x119db }, { first: 0x119e0, last: 0x119e0 }, { first: 0x11a01, last: 0x11a0a }, { first: 0x11a33, last: 0x11a38 }, { first: 0x11a3b, last: 0x11a3e }, { first: 0x11a47, last: 0x11a47 }, { first: 0x11a51, last: 0x11a56 }, { first: 0x11a59, last: 0x11a5b }, { first: 0x11a8a, last: 0x11a96 }, { first: 0x11a98, last: 0x11a99 }, { first: 0x11b60, last: 0x11b60 }, { first: 0x11b62, last: 0x11b64 }, { first: 0x11b66, last: 0x11b66 }, { first: 0x11c30, last: 0x11c3d }, { first: 0x11c3f, last: 0x11c3f }, { first: 0x11c92, last: 0x11ca7 }, { first: 0x11caa, last: 0x11cb0 }, { first: 0x11cb2, last: 0x11cb3 }, { first: 0x11cb5, last: 0x11cb6 }, { first: 0x11d31, last: 0x11d45 }, { first: 0x11d47, last: 0x11d47 }, { first: 0x11d90, last: 0x11d91 }, { first: 0x11d95, last: 0x11d95 }, { first: 0x11d97, last: 0x11d97 }, { first: 0x11ef3, last: 0x11ef4 }, { first: 0x11f00, last: 0x11f01 }, { first: 0x11f36, last: 0x11f3a }, { first: 0x11f40, last: 0x11f40 }, { first: 0x11f42, last: 0x11f42 }, { first: 0x11f5a, last: 0x11f5a }, { first: 0x13430, last: 0x13440 }, { first: 0x13447, last: 0x13455 }, { first: 0x1611e, last: 0x16129 }, { first: 0x1612d, last: 0x1612f }, { first: 0x16af0, last: 0x16af4 }, { first: 0x16b30, last: 0x16b36 }, { first: 0x16f4f, last: 0x16f4f }, { first: 0x16f8f, last: 0x16f92 }, { first: 0x16fe4, last: 0x16fe4 }, { first: 0x1bc9d, last: 0x1bc9e }, { first: 0x1bca0, last: 0x1bca3 }, { first: 0x1cf00, last: 0x1cf46 }, { first: 0x1d167, last: 0x1d169 }, { first: 0x1d173, last: 0x1d182 }, { first: 0x1d185, last: 0x1d18b }, { first: 0x1d1aa, last: 0x1d1ad }, { first: 0x1d242, last: 0x1d244 }, { first: 0x1da00, last: 0x1da36 }, { first: 0x1da3b, last: 0x1da6c }, { first: 0x1da75, last: 0x1da75 }, { first: 0x1da84, last: 0x1da84 }, { first: 0x1da9b, last: 0x1daaf }, { first: 0x1e000, last: 0x1e02a }, { first: 0x1e08f, last: 0x1e08f }, { first: 0x1e130, last: 0x1e136 }, { first: 0x1e2ae, last: 0x1e2ae }, { first: 0x1e2ec, last: 0x1e2ef }, { first: 0x1e4ec, last: 0x1e4ef }, { first: 0x1e5ee, last: 0x1e5ef }, { first: 0x1e6e3, last: 0x1e6e3 }, { first: 0x1e6e6, last: 0x1e6e6 }, { first: 0x1e6ee, last: 0x1e6ef }, { first: 0x1e6f5, last: 0x1e6f5 }, { first: 0x1e8d0, last: 0x1e8d6 }, { first: 0x1e944, last: 0x1e94a }, { first: 0xe0001, last: 0xe01ef }]);
let ucs_wcwidth$east_asian_fw: mbinterval[] = structArray(mbinterval, 123, [{ first: 0x1100, last: 0x115f }, { first: 0x231a, last: 0x231b }, { first: 0x2329, last: 0x232a }, { first: 0x23e9, last: 0x23ec }, { first: 0x23f0, last: 0x23f0 }, { first: 0x23f3, last: 0x23f3 }, { first: 0x25fd, last: 0x25fe }, { first: 0x2614, last: 0x2615 }, { first: 0x2630, last: 0x2637 }, { first: 0x2648, last: 0x2653 }, { first: 0x267f, last: 0x267f }, { first: 0x268a, last: 0x268f }, { first: 0x2693, last: 0x2693 }, { first: 0x26a1, last: 0x26a1 }, { first: 0x26aa, last: 0x26ab }, { first: 0x26bd, last: 0x26be }, { first: 0x26c4, last: 0x26c5 }, { first: 0x26ce, last: 0x26ce }, { first: 0x26d4, last: 0x26d4 }, { first: 0x26ea, last: 0x26ea }, { first: 0x26f2, last: 0x26f3 }, { first: 0x26f5, last: 0x26f5 }, { first: 0x26fa, last: 0x26fa }, { first: 0x26fd, last: 0x26fd }, { first: 0x2705, last: 0x2705 }, { first: 0x270a, last: 0x270b }, { first: 0x2728, last: 0x2728 }, { first: 0x274c, last: 0x274c }, { first: 0x274e, last: 0x274e }, { first: 0x2753, last: 0x2755 }, { first: 0x2757, last: 0x2757 }, { first: 0x2795, last: 0x2797 }, { first: 0x27b0, last: 0x27b0 }, { first: 0x27bf, last: 0x27bf }, { first: 0x2b1b, last: 0x2b1c }, { first: 0x2b50, last: 0x2b50 }, { first: 0x2b55, last: 0x2b55 }, { first: 0x2e80, last: 0x2e99 }, { first: 0x2e9b, last: 0x2ef3 }, { first: 0x2f00, last: 0x2fd5 }, { first: 0x2ff0, last: 0x303e }, { first: 0x3041, last: 0x3096 }, { first: 0x3099, last: 0x30ff }, { first: 0x3105, last: 0x312f }, { first: 0x3131, last: 0x318e }, { first: 0x3190, last: 0x31e5 }, { first: 0x31ef, last: 0x321e }, { first: 0x3220, last: 0x3247 }, { first: 0x3250, last: 0xa48c }, { first: 0xa490, last: 0xa4c6 }, { first: 0xa960, last: 0xa97c }, { first: 0xac00, last: 0xd7a3 }, { first: 0xf900, last: 0xfaff }, { first: 0xfe10, last: 0xfe19 }, { first: 0xfe30, last: 0xfe52 }, { first: 0xfe54, last: 0xfe66 }, { first: 0xfe68, last: 0xfe6b }, { first: 0xff01, last: 0xff60 }, { first: 0xffe0, last: 0xffe6 }, { first: 0x16fe0, last: 0x16fe4 }, { first: 0x16ff0, last: 0x16ff6 }, { first: 0x17000, last: 0x18cd5 }, { first: 0x18cff, last: 0x18d1e }, { first: 0x18d80, last: 0x18df2 }, { first: 0x1aff0, last: 0x1aff3 }, { first: 0x1aff5, last: 0x1affb }, { first: 0x1affd, last: 0x1affe }, { first: 0x1b000, last: 0x1b122 }, { first: 0x1b132, last: 0x1b132 }, { first: 0x1b150, last: 0x1b152 }, { first: 0x1b155, last: 0x1b155 }, { first: 0x1b164, last: 0x1b167 }, { first: 0x1b170, last: 0x1b2fb }, { first: 0x1d300, last: 0x1d356 }, { first: 0x1d360, last: 0x1d376 }, { first: 0x1f004, last: 0x1f004 }, { first: 0x1f0cf, last: 0x1f0cf }, { first: 0x1f18e, last: 0x1f18e }, { first: 0x1f191, last: 0x1f19a }, { first: 0x1f200, last: 0x1f202 }, { first: 0x1f210, last: 0x1f23b }, { first: 0x1f240, last: 0x1f248 }, { first: 0x1f250, last: 0x1f251 }, { first: 0x1f260, last: 0x1f265 }, { first: 0x1f300, last: 0x1f320 }, { first: 0x1f32d, last: 0x1f335 }, { first: 0x1f337, last: 0x1f37c }, { first: 0x1f37e, last: 0x1f393 }, { first: 0x1f3a0, last: 0x1f3ca }, { first: 0x1f3cf, last: 0x1f3d3 }, { first: 0x1f3e0, last: 0x1f3f0 }, { first: 0x1f3f4, last: 0x1f3f4 }, { first: 0x1f3f8, last: 0x1f43e }, { first: 0x1f440, last: 0x1f440 }, { first: 0x1f442, last: 0x1f4fc }, { first: 0x1f4ff, last: 0x1f53d }, { first: 0x1f54b, last: 0x1f54e }, { first: 0x1f550, last: 0x1f567 }, { first: 0x1f57a, last: 0x1f57a }, { first: 0x1f595, last: 0x1f596 }, { first: 0x1f5a4, last: 0x1f5a4 }, { first: 0x1f5fb, last: 0x1f64f }, { first: 0x1f680, last: 0x1f6c5 }, { first: 0x1f6cc, last: 0x1f6cc }, { first: 0x1f6d0, last: 0x1f6d2 }, { first: 0x1f6d5, last: 0x1f6d8 }, { first: 0x1f6dc, last: 0x1f6df }, { first: 0x1f6eb, last: 0x1f6ec }, { first: 0x1f6f4, last: 0x1f6fc }, { first: 0x1f7e0, last: 0x1f7eb }, { first: 0x1f7f0, last: 0x1f7f0 }, { first: 0x1f90c, last: 0x1f93a }, { first: 0x1f93c, last: 0x1f945 }, { first: 0x1f947, last: 0x1f9ff }, { first: 0x1fa70, last: 0x1fa7c }, { first: 0x1fa80, last: 0x1fa8a }, { first: 0x1fa8e, last: 0x1fac6 }, { first: 0x1fac8, last: 0x1fac8 }, { first: 0x1facd, last: 0x1fadc }, { first: 0x1fadf, last: 0x1faea }, { first: 0x1faef, last: 0x1faf8 }, { first: 0x20000, last: 0x2fffd }, { first: 0x30000, last: 0x3fffd }]);

export function ucs_wcwidth(ucs: pg_wchar): number {
  // test for 8-bit control characters
  if (ucs === 0) {
    return 0;
  }
  if (ucs < 0x20 || ucs >= 0x7f && ucs < 0xa0 || ucs > 0x10ffff) {
    return -1;
  }
  // binary search in table of non-spacing characters
  //
  // XXX: In the official Unicode sources, it is possible for a character to
  // be described as both non-spacing and wide at the same time. As of
  // Unicode 13.0, treating the non-spacing property as the determining
  // factor for display width leads to the correct behavior, so do that
  // search first.
  if (mbbisearch(ucs, firstOf(ucs_wcwidth$nonspacing), 340)) {
    return 0;
  }
  // binary search in table of wide characters
  if (mbbisearch(ucs, firstOf(ucs_wcwidth$east_asian_fw), 122)) {
    return 2;
  }
  return 1;
}

export function pg_utf_dsplen(s: Ptr): number {
  return ucs_wcwidth(utf8_to_unicode(s));
}

/** ISO8859-1 */
export function pg_latin12wchar_with_len(from_in: Ptr, to_in: Arr<pg_wchar>, len: number): number {
  let from$ = memOf(from_in), from = offOf(from_in);
  let to$ = to_in, to = 0;
  let cnt: number = 0;
  while (len > 0 && from$.u8[from] !== 0) {
    to$[to++] = from$.u8[from++];
    len--;
    cnt++;
  }
  to$[to] = 0;
  return cnt;
}

/**
 * Trivial conversion from pg_wchar to single byte encoding. Just ignores
 * high bits.
 * caller should allocate enough space for "to"
 * len: length of from.
 * "from" not necessarily null terminated.
 */
export function pg_wchar2single_with_len(from_in: Arr<pg_wchar>, to_in: Ptr, len: number): number {
  let from$ = from_in, from = 0;
  let to$ = memOf(to_in), to = offOf(to_in);
  let cnt: number = 0;
  while (len > 0 && from$[from] !== 0) {
    to$.u8[to++] = from$[from++] & 0xff;
    len--;
    cnt++;
  }
  to$.u8[to] = 0;
  return cnt;
}

export function pg_latin1_mblen(s: Ptr): number {
  return 1;
}

export function pg_latin1_dsplen(s: Ptr): number {
  return pg_ascii_dsplen(s);
}

/** SJIS */
export function pg_sjis_mblen(s: Ptr): number {
  let len: number = 0;
  if (s.$m.u8[s.$o] >= 0xa1 && s.$m.u8[s.$o] <= 0xdf) {
    len = 1; // 1 byte kana?
  } else if (s.$m.u8[s.$o] & 0x80) {
    len = 2; // kanji?
  } else {
    len = 1; // should be ASCII
  }
  return len;
}

export function pg_sjis_dsplen(s: Ptr): number {
  let len: number = 0;
  if (s.$m.u8[s.$o] >= 0xa1 && s.$m.u8[s.$o] <= 0xdf) {
    len = 1; // 1 byte kana?
  } else if (s.$m.u8[s.$o] & 0x80) {
    len = 2; // kanji?
  } else {
    len = pg_ascii_dsplen(s); // should be ASCII
  }
  return len;
}

/** Big5 */
export function pg_big5_mblen(s: Ptr): number {
  let len: number = 0;
  if (s.$m.u8[s.$o] & 0x80) {
    len = 2; // kanji?
  } else {
    len = 1; // should be ASCII
  }
  return len;
}

export function pg_big5_dsplen(s: Ptr): number {
  let len: number = 0;
  if (s.$m.u8[s.$o] & 0x80) {
    len = 2; // kanji?
  } else {
    len = pg_ascii_dsplen(s); // should be ASCII
  }
  return len;
}

/** GBK */
export function pg_gbk_mblen(s: Ptr): number {
  let len: number = 0;
  if (s.$m.u8[s.$o] & 0x80) {
    len = 2; // kanji?
  } else {
    len = 1; // should be ASCII
  }
  return len;
}

export function pg_gbk_dsplen(s: Ptr): number {
  let len: number = 0;
  if (s.$m.u8[s.$o] & 0x80) {
    len = 2; // kanji?
  } else {
    len = pg_ascii_dsplen(s); // should be ASCII
  }
  return len;
}

/** UHC */
export function pg_uhc_mblen(s: Ptr): number {
  let len: number = 0;
  if (s.$m.u8[s.$o] & 0x80) {
    len = 2; // 2byte?
  } else {
    len = 1; // should be ASCII
  }
  return len;
}

export function pg_uhc_dsplen(s: Ptr): number {
  let len: number = 0;
  if (s.$m.u8[s.$o] & 0x80) {
    len = 2; // 2byte?
  } else {
    len = pg_ascii_dsplen(s); // should be ASCII
  }
  return len;
}

// GB18030
// Added by Bill Huang <bhuang@redhat.com>,<bill_huanghb@ybb.ne.jp>

/**
 * Unlike all other mblen() functions, this also looks at the second byte of
 * the input.  However, if you only pass the first byte of a multi-byte
 * string, and \0 as the second byte, this still works in a predictable way:
 * a 4-byte character will be reported as two 2-byte characters.  That's
 * enough for all current uses, as a client-only encoding.  It works that
 * way, because in any valid 4-byte GB18030-encoded character, the third and
 * fourth byte look like a 2-byte encoded character, when looked at
 * separately.
 */
export function pg_gb18030_mblen(s: Ptr): number {
  let len: number = 0;
  if ((s.$m.u8[s.$o] & 0x80) === 0) {
    len = 1; // ASCII
  } else if (s.$add(1).$u8(0) >= 0x30 && s.$add(1).$u8(0) <= 0x39) {
    len = 4;
  } else {
    len = 2;
  }
  return len;
}

export function pg_gb18030_dsplen(s: Ptr): number {
  let len: number = 0;
  if (s.$m.u8[s.$o] & 0x80) {
    len = 2;
  } else {
    len = pg_ascii_dsplen(s); // ASCII
  }
  return len;
}

/**
 * multibyte sequence validators
 *
 * The verifychar functions accept "s", a pointer to the first byte of a
 * string, and "len", the remaining length of the string.  If there is a
 * validly encoded character beginning at *s, return its length in bytes;
 * else return -1.
 *
 * The verifystr functions also accept "s", a pointer to a string and "len",
 * the length of the string.  They verify the whole string, and return the
 * number of input bytes (<= len) that are valid.  In other words, if the
 * whole string is valid, verifystr returns "len", otherwise it returns the
 * byte offset of the first invalid character.  The verifystr functions must
 * test for and reject zeroes in the input.
 *
 * The verifychar functions can assume that len > 0 and that *s != '\0', but
 * they must test for and reject zeroes in any additional bytes of a
 * multibyte character.  Note that this definition allows the function for a
 * single-byte encoding to be just "return 1".
 */
export function pg_ascii_verifychar(s: Ptr, len: number): number {
  return 1;
}

export function pg_ascii_verifystr(s: Ptr, len: number): number {
  const nullpos: Ptr = memchr(s, 0, len);
  if (nullpos === null) {
    return len;
  } else {
    return nullpos.$o - s.$o | 0;
  }
}

export function pg_eucjp_verifychar(s_in: Ptr, len: number): number {
  let s$ = memOf(s_in), s = offOf(s_in);
  let l: number = 0;
  let c1: number = 0;
  let c2: number = 0;
  c1 = s$.u8[s++];
  switch (c1) {
    case SS2: // JIS X 0201
      l = 2;
      if (l > len) {
        return -1;
      }
      c2 = s$.u8[s++];
      if (c2 < 0xa1 || c2 > 0xdf) {
        return -1;
      }
      break;
    case SS3: // JIS X 0212
      l = 3;
      if (l > len) {
        return -1;
      }
      c2 = s$.u8[s++];
      if (!(c2 >= 0xa1 && c2 <= 0xfe)) {
        return -1;
      }
      c2 = s$.u8[s++];
      if (!(c2 >= 0xa1 && c2 <= 0xfe)) {
        return -1;
      }
      break;
    default:
      if (c1 & 0x80) {
        // JIS X 0208?
        l = 2;
        if (l > len) {
          return -1;
        }
        if (!(c1 >= 0xa1 && c1 <= 0xfe)) {
          return -1;
        }
        c2 = s$.u8[s++];
        if (!(c2 >= 0xa1 && c2 <= 0xfe)) {
          return -1;
        }
      } else {
        // must be ASCII
        l = 1;
      }
      break;
  }
  return l;
}

export function pg_eucjp_verifystr(s_in: Ptr, len: number): number {
  let s$ = memOf(s_in), s = offOf(s_in);
  const start: Ptr = ptrTo(s$, s);
  while (len > 0) {
    let l: number = 0;
    // fast path for ASCII-subset characters
    if ((s$.u8[s] & 0x80) === 0) {
      if (s$.u8[s] === 0 /* \x0 */) {
        break;
      }
      l = 1;
    } else {
      l = pg_eucjp_verifychar(ptrTo(s$, s), len);
      if (l === -1) {
        break;
      }
    }
    s += l;
    len -= l;
  }
  return s - start.$o | 0;
}

export function pg_euckr_verifychar(s_in: Ptr, len: number): number {
  let s$ = memOf(s_in), s = offOf(s_in);
  let l: number = 0;
  let c1: number = 0;
  let c2: number = 0;
  c1 = s$.u8[s++];
  if (c1 & 0x80) {
    l = 2;
    if (l > len) {
      return -1;
    }
    if (!(c1 >= 0xa1 && c1 <= 0xfe)) {
      return -1;
    }
    c2 = s$.u8[s++];
    if (!(c2 >= 0xa1 && c2 <= 0xfe)) {
      return -1;
    }
  } else {
    // must be ASCII
    l = 1;
  }
  return l;
}

export function pg_euckr_verifystr(s_in: Ptr, len: number): number {
  let s$ = memOf(s_in), s = offOf(s_in);
  const start: Ptr = ptrTo(s$, s);
  while (len > 0) {
    let l: number = 0;
    // fast path for ASCII-subset characters
    if ((s$.u8[s] & 0x80) === 0) {
      if (s$.u8[s] === 0 /* \x0 */) {
        break;
      }
      l = 1;
    } else {
      l = pg_euckr_verifychar(ptrTo(s$, s), len);
      if (l === -1) {
        break;
      }
    }
    s += l;
    len -= l;
  }
  return s - start.$o | 0;
}

/** EUC-CN byte sequences are exactly same as EUC-KR */
export function pg_euctw_verifychar(s_in: Ptr, len: number): number {
  let s$ = memOf(s_in), s = offOf(s_in);
  let l: number = 0;
  let c1: number = 0;
  let c2: number = 0;
  c1 = s$.u8[s++];
  switch (c1) {
    case SS2: // CNS 11643 Plane 1-7
      l = 4;
      if (l > len) {
        return -1;
      }
      c2 = s$.u8[s++];
      if (c2 < 0xa1 || c2 > 0xa7) {
        return -1;
      }
      c2 = s$.u8[s++];
      if (!(c2 >= 0xa1 && c2 <= 0xfe)) {
        return -1;
      }
      c2 = s$.u8[s++];
      if (!(c2 >= 0xa1 && c2 <= 0xfe)) {
        return -1;
      }
      break;
    case SS3: // unused
      return -1;
    default:
      if (c1 & 0x80) {
        // CNS 11643 Plane 1
        l = 2;
        if (l > len) {
          return -1;
        }
        // no further range check on c1?
        c2 = s$.u8[s++];
        if (!(c2 >= 0xa1 && c2 <= 0xfe)) {
          return -1;
        }
      } else {
        // must be ASCII
        l = 1;
      }
      break;
  }
  return l;
}

export function pg_euctw_verifystr(s_in: Ptr, len: number): number {
  let s$ = memOf(s_in), s = offOf(s_in);
  const start: Ptr = ptrTo(s$, s);
  while (len > 0) {
    let l: number = 0;
    // fast path for ASCII-subset characters
    if ((s$.u8[s] & 0x80) === 0) {
      if (s$.u8[s] === 0 /* \x0 */) {
        break;
      }
      l = 1;
    } else {
      l = pg_euctw_verifychar(ptrTo(s$, s), len);
      if (l === -1) {
        break;
      }
    }
    s += l;
    len -= l;
  }
  return s - start.$o | 0;
}

export function pg_johab_verifychar(s_in: Ptr, len: number): number {
  let s$ = memOf(s_in), s = offOf(s_in);
  let l: number = 0;
  let mbl: number = 0;
  let c: number = 0;
  l = mbl = pg_johab_mblen(ptrTo(s$, s));
  if (len < l) {
    return -1;
  }
  if ((s$.u8[s] & 0x80) === 0) {
    return mbl;
  }
  while (--l > 0) {
    c = s$.u8[++s];
    if (!(c >= 0xa1 && c <= 0xfe)) {
      return -1;
    }
  }
  return mbl;
}

export function pg_johab_verifystr(s_in: Ptr, len: number): number {
  let s$ = memOf(s_in), s = offOf(s_in);
  const start: Ptr = ptrTo(s$, s);
  while (len > 0) {
    let l: number = 0;
    // fast path for ASCII-subset characters
    if ((s$.u8[s] & 0x80) === 0) {
      if (s$.u8[s] === 0 /* \x0 */) {
        break;
      }
      l = 1;
    } else {
      l = pg_johab_verifychar(ptrTo(s$, s), len);
      if (l === -1) {
        break;
      }
    }
    s += l;
    len -= l;
  }
  return s - start.$o | 0;
}

export function pg_latin1_verifychar(s: Ptr, len: number): number {
  return 1;
}

export function pg_latin1_verifystr(s: Ptr, len: number): number {
  const nullpos: Ptr = memchr(s, 0, len);
  if (nullpos === null) {
    return len;
  } else {
    return nullpos.$o - s.$o | 0;
  }
}

export function pg_sjis_verifychar(s_in: Ptr, len: number): number {
  let s$ = memOf(s_in), s = offOf(s_in);
  let l: number = 0;
  let mbl: number = 0;
  let c1: number = 0;
  let c2: number = 0;
  l = mbl = pg_sjis_mblen(ptrTo(s$, s));
  if (len < l) {
    return -1;
  }
  if (l === 1) {
    // pg_sjis_mblen already verified it
    return mbl;
  }
  c1 = s$.u8[s++];
  c2 = s$.u8[s];
  if (!(c1 >= 0x81 && c1 <= 0x9f || c1 >= 0xe0 && c1 <= 0xfc) || !(c2 >= 0x40 && c2 <= 0x7e || c2 >= 0x80 && c2 <= 0xfc)) {
    return -1;
  }
  return mbl;
}

export function pg_sjis_verifystr(s_in: Ptr, len: number): number {
  let s$ = memOf(s_in), s = offOf(s_in);
  const start: Ptr = ptrTo(s$, s);
  while (len > 0) {
    let l: number = 0;
    // fast path for ASCII-subset characters
    if ((s$.u8[s] & 0x80) === 0) {
      if (s$.u8[s] === 0 /* \x0 */) {
        break;
      }
      l = 1;
    } else {
      l = pg_sjis_verifychar(ptrTo(s$, s), len);
      if (l === -1) {
        break;
      }
    }
    s += l;
    len -= l;
  }
  return s - start.$o | 0;
}

export function pg_big5_verifychar(s_in: Ptr, len: number): number {
  let s$ = memOf(s_in), s = offOf(s_in);
  let l: number = 0;
  let mbl: number = 0;
  l = mbl = pg_big5_mblen(ptrTo(s$, s));
  if (len < l) {
    return -1;
  }
  if (l === 2 && s$.u8[s] === NONUTF8_INVALID_BYTE0 && s$.u8[s + 1] === NONUTF8_INVALID_BYTE1) {
    return -1;
  }
  while (--l > 0) {
    if (s$.u8[++s] === 0 /* \x0 */) {
      return -1;
    }
  }
  return mbl;
}

export function pg_big5_verifystr(s_in: Ptr, len: number): number {
  let s$ = memOf(s_in), s = offOf(s_in);
  const start: Ptr = ptrTo(s$, s);
  while (len > 0) {
    let l: number = 0;
    // fast path for ASCII-subset characters
    if ((s$.u8[s] & 0x80) === 0) {
      if (s$.u8[s] === 0 /* \x0 */) {
        break;
      }
      l = 1;
    } else {
      l = pg_big5_verifychar(ptrTo(s$, s), len);
      if (l === -1) {
        break;
      }
    }
    s += l;
    len -= l;
  }
  return s - start.$o | 0;
}

export function pg_gbk_verifychar(s_in: Ptr, len: number): number {
  let s$ = memOf(s_in), s = offOf(s_in);
  let l: number = 0;
  let mbl: number = 0;
  l = mbl = pg_gbk_mblen(ptrTo(s$, s));
  if (len < l) {
    return -1;
  }
  if (l === 2 && s$.u8[s] === NONUTF8_INVALID_BYTE0 && s$.u8[s + 1] === NONUTF8_INVALID_BYTE1) {
    return -1;
  }
  while (--l > 0) {
    if (s$.u8[++s] === 0 /* \x0 */) {
      return -1;
    }
  }
  return mbl;
}

export function pg_gbk_verifystr(s_in: Ptr, len: number): number {
  let s$ = memOf(s_in), s = offOf(s_in);
  const start: Ptr = ptrTo(s$, s);
  while (len > 0) {
    let l: number = 0;
    // fast path for ASCII-subset characters
    if ((s$.u8[s] & 0x80) === 0) {
      if (s$.u8[s] === 0 /* \x0 */) {
        break;
      }
      l = 1;
    } else {
      l = pg_gbk_verifychar(ptrTo(s$, s), len);
      if (l === -1) {
        break;
      }
    }
    s += l;
    len -= l;
  }
  return s - start.$o | 0;
}

export function pg_uhc_verifychar(s_in: Ptr, len: number): number {
  let s$ = memOf(s_in), s = offOf(s_in);
  let l: number = 0;
  let mbl: number = 0;
  l = mbl = pg_uhc_mblen(ptrTo(s$, s));
  if (len < l) {
    return -1;
  }
  if (l === 2 && s$.u8[s] === NONUTF8_INVALID_BYTE0 && s$.u8[s + 1] === NONUTF8_INVALID_BYTE1) {
    return -1;
  }
  while (--l > 0) {
    if (s$.u8[++s] === 0 /* \x0 */) {
      return -1;
    }
  }
  return mbl;
}

export function pg_uhc_verifystr(s_in: Ptr, len: number): number {
  let s$ = memOf(s_in), s = offOf(s_in);
  const start: Ptr = ptrTo(s$, s);
  while (len > 0) {
    let l: number = 0;
    // fast path for ASCII-subset characters
    if ((s$.u8[s] & 0x80) === 0) {
      if (s$.u8[s] === 0 /* \x0 */) {
        break;
      }
      l = 1;
    } else {
      l = pg_uhc_verifychar(ptrTo(s$, s), len);
      if (l === -1) {
        break;
      }
    }
    s += l;
    len -= l;
  }
  return s - start.$o | 0;
}

export function pg_gb18030_verifychar(s: Ptr, len: number): number {
  let l: number = 0;
  if ((s.$m.u8[s.$o] & 0x80) === 0) {
    l = 1; // ASCII
  } else if (len >= 4 && s.$add(1).$u8(0) >= 0x30 && s.$add(1).$u8(0) <= 0x39) {
    // Should be 4-byte, validate remaining bytes
    if (s.$m.u8[s.$o] >= 0x81 && s.$m.u8[s.$o] <= 0xfe && s.$add(2).$u8(0) >= 0x81 && s.$add(2).$u8(0) <= 0xfe && s.$add(3).$u8(0) >= 0x30 && s.$add(3).$u8(0) <= 0x39) {
      l = 4;
    } else {
      l = -1;
    }
  } else if (len >= 2 && s.$m.u8[s.$o] >= 0x81 && s.$m.u8[s.$o] <= 0xfe) {
    // Should be 2-byte, validate
    if (s.$add(1).$u8(0) >= 0x40 && s.$add(1).$u8(0) <= 0x7e || s.$add(1).$u8(0) >= 0x80 && s.$add(1).$u8(0) <= 0xfe) {
      l = 2;
    } else {
      l = -1;
    }
  } else {
    l = -1;
  }
  return l;
}

export function pg_gb18030_verifystr(s_in: Ptr, len: number): number {
  let s$ = memOf(s_in), s = offOf(s_in);
  const start: Ptr = ptrTo(s$, s);
  while (len > 0) {
    let l: number = 0;
    // fast path for ASCII-subset characters
    if ((s$.u8[s] & 0x80) === 0) {
      if (s$.u8[s] === 0 /* \x0 */) {
        break;
      }
      l = 1;
    } else {
      l = pg_gb18030_verifychar(ptrTo(s$, s), len);
      if (l === -1) {
        break;
      }
    }
    s += l;
    len -= l;
  }
  return s - start.$o | 0;
}

export function pg_utf8_verifychar(s: Ptr, len: number): number {
  let l: number = 0;
  if ((s.$m.u8[s.$o] & 0x80) === 0) {
    if (s.$m.u8[s.$o] === 0 /* \x0 */) {
      return -1;
    }
    return 1;
  } else if ((s.$m.u8[s.$o] & 0xe0) === 0xc0) {
    l = 2;
  } else if ((s.$m.u8[s.$o] & 0xf0) === 0xe0) {
    l = 3;
  } else if ((s.$m.u8[s.$o] & 0xf8) === 0xf0) {
    l = 4;
  } else {
    l = 1;
  }
  if (l > len) {
    return -1;
  }
  if (!pg_utf8_islegal(s, l)) {
    return -1;
  }
  return l;
}

// The fast path of the UTF-8 verifier uses a deterministic finite automaton
// (DFA) for multibyte characters. In a traditional table-driven DFA, the
// input byte and current state are used to compute an index into an array of
// state transitions. Since the address of the next transition is dependent
// on this computation, there is latency in executing the load instruction,
// and the CPU is not kept busy.
//
// Instead, we use a "shift-based" DFA as described by Per Vognsen:
//
// https://gist.github.com/pervognsen/218ea17743e1442e59bb60d29b1aa725
//
// In a shift-based DFA, the input byte is an index into array of integers
// whose bit pattern encodes the state transitions. To compute the next
// state, we simply right-shift the integer by the current state and apply a
// mask. In this scheme, the address of the transition only depends on the
// input byte, so there is better pipelining.
//
// The naming convention for states and transitions was adopted from a UTF-8
// to UTF-16/32 transcoder, whose table is reproduced below:
//
// https://github.com/BobSteagall/utf_utils/blob/6b7a465265de2f5fa6133d653df0c9bdd73bbcf8/src/utf_utils.cpp
//
// ILL  ASC  CR1  CR2  CR3  L2A  L3A  L3B  L3C  L4A  L4B  L4C CLASS / STATE
// err, END, err, err, err, CS1, P3A, CS2, P3B, P4A, CS3, P4B,      | BGN/END
// err, err, err, err, err, err, err, err, err, err, err, err,      | ERR
//                                                                  |
// err, err, END, END, END, err, err, err, err, err, err, err,      | CS1
// err, err, CS1, CS1, CS1, err, err, err, err, err, err, err,      | CS2
// err, err, CS2, CS2, CS2, err, err, err, err, err, err, err,      | CS3
//                                                                  |
// err, err, err, err, CS1, err, err, err, err, err, err, err,      | P3A
// err, err, CS1, CS1, err, err, err, err, err, err, err, err,      | P3B
//                                                                  |
// err, err, err, CS2, CS2, err, err, err, err, err, err, err,      | P4A
// err, err, CS2, err, err, err, err, err, err, err, err, err,      | P4B
//
// In the most straightforward implementation, a shift-based DFA for UTF-8
// requires 64-bit integers to encode the transitions, but with an SMT solver
// it's possible to find state numbers such that the transitions fit within
// 32-bit integers, as Dougall Johnson demonstrated:
//
// https://gist.github.com/dougallj/166e326de6ad4cf2c94be97a204c025f
//
// This packed representation is the reason for the seemingly odd choice of
// state values below.
// Error
// Begin
// Continuation states, expect 1/2/3 continuation bytes
// Partial states, where the first continuation byte has a restricted range
// Lead was E0, check for 3-byte overlong
// Lead was ED, check for surrogate
// Lead was F0, check for 4-byte overlong
// Lead was F4, check for too-large
// Begin and End are the same state
// the encoded state transitions for the lookup table
// ASCII
// 2-byte lead
// 3-byte lead
// 4-byte lead
// continuation byte
// invalid byte
export const Utf8Transition: Arr<number> = new Uint32Array([ILL, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, ASC, CR1, CR1, CR1, CR1, CR1, CR1, CR1, CR1, CR1, CR1, CR1, CR1, CR1, CR1, CR1, CR1, CR2, CR2, CR2, CR2, CR2, CR2, CR2, CR2, CR2, CR2, CR2, CR2, CR2, CR2, CR2, CR2, CR3, CR3, CR3, CR3, CR3, CR3, CR3, CR3, CR3, CR3, CR3, CR3, CR3, CR3, CR3, CR3, CR3, CR3, CR3, CR3, CR3, CR3, CR3, CR3, CR3, CR3, CR3, CR3, CR3, CR3, CR3, CR3, ILL, ILL, L2A, L2A, L2A, L2A, L2A, L2A, L2A, L2A, L2A, L2A, L2A, L2A, L2A, L2A, L2A, L2A, L2A, L2A, L2A, L2A, L2A, L2A, L2A, L2A, L2A, L2A, L2A, L2A, L2A, L2A, L3A, L3B, L3B, L3B, L3B, L3B, L3B, L3B, L3B, L3B, L3B, L3B, L3B, L3C, L3B, L3B, L4A, L4B, L4B, L4B, L4C, ILL, ILL, ILL, ILL, ILL, ILL, ILL, ILL, ILL, ILL, ILL]);

// ASCII

// continuation bytes

// 80..8F

// 90..9F

// A0..BF

// leading bytes

// C0..DF

// E0..EF

/** F0..FF */
export function utf8_advance(s_in: Ptr, state_: Arr<number>, len: number): void {
  let s$ = memOf(s_in), s = offOf(s_in);
  // Note: We deliberately don't check the state's value here.
  while (len > 0) {
    // It's important that the mask value is 31: In most instruction sets,
    // a shift by a 32-bit operand is understood to be a shift by its mod
    // 32, so the compiler should elide the mask operation.
    state_[0] = Utf8Transition[s$.u8[s++]] >>> (state_[0] & 31);
    len--;
  }
  state_[0] = state_[0] & 31;
}

export function pg_utf8_verifystr(s_in: Ptr, len: number): number {
  let s$ = memOf(s_in), s = offOf(s_in);
  const start: Ptr = ptrTo(s$, s);
  const orig_len: number = len;
  const state_ = [BGN];
  // With a stride of two vector widths, gcc will unroll the loop. Even if
  // the compiler can unroll a longer loop, it's not worth it because we
  // must fall back to the byte-wise algorithm if we find any non-ASCII.
  if (len >= STRIDE_LENGTH) {
    while (len >= STRIDE_LENGTH) {
      // If the chunk is all ASCII, we can skip the full UTF-8 check,
      // but we must first check for a non-END state, which means the
      // previous chunk ended in the middle of a multibyte sequence.
      if (state_[0] !== END || !is_valid_ascii(ptrTo(s$, s), STRIDE_LENGTH)) {
        utf8_advance(ptrTo(s$, s), state_, STRIDE_LENGTH);
      }
      s += STRIDE_LENGTH;
      len = len - STRIDE_LENGTH | 0;
    }
    // The error state persists, so we only need to check for it here.
    if (state_[0] === ERR) {
      // Start over from the beginning with the slow path so we can
      // count the valid bytes.
      len = orig_len;
      s$ = memOf(start), s = offOf(start);
    } else if (state_[0] !== END) {
      // The fast path exited in the middle of a multibyte sequence.
      // Walk backwards to find the leading byte so that the slow path
      // can resume checking from there. We must always backtrack at
      // least one byte, since the current byte could be e.g. an ASCII
      // byte after a 2-byte lead, which is invalid.
      do {
        s--;
        len++;
      } while (pg_utf_mblen_private(ptrTo(s$, s)) <= 1);
    }
  }
  // check remaining bytes
  while (len > 0) {
    let l: number = 0;
    // fast path for ASCII-subset characters
    if ((s$.u8[s] & 0x80) === 0) {
      if (s$.u8[s] === 0 /* \x0 */) {
        break;
      }
      l = 1;
    } else {
      l = pg_utf8_verifychar(ptrTo(s$, s), len);
      if (l === -1) {
        break;
      }
    }
    s += l;
    len -= l;
  }
  return s - start.$o | 0;
}

/**
 * Check for validity of a single UTF-8 encoded character
 *
 * This directly implements the rules in RFC3629.  The bizarre-looking
 * restrictions on the second byte are meant to ensure that there isn't
 * more than one encoding of a given Unicode character point; that is,
 * you may not use a longer-than-necessary byte sequence with high order
 * zero bits to represent a character that would fit in fewer bytes.
 * To do otherwise is to create security hazards (eg, create an apparent
 * non-ASCII character that decodes to plain ASCII).
 *
 * length is assumed to have been obtained by pg_utf_mblen(), and the
 * caller must have checked that that many bytes are present in the buffer.
 */
export function pg_utf8_islegal(source: Ptr, length: number): boolean {
  let a: number = 0;
  switch (length) {
    default:
      // reject lengths 5 and 6 for now
      return false;
    case 4:
      a = source.$m.u8[source.$o + 3];
      if (a < 0x80 || a > 0xbf) {
        return false;
      }
    case 3:
      a = source.$m.u8[source.$o + 2];
      if (a < 0x80 || a > 0xbf) {
        return false;
      }
    case 2:
      a = source.$m.u8[source.$o + 1];
      switch (source.$m.u8[source.$o]) {
        case 0xe0:
          if (a < 0xa0 || a > 0xbf) {
            return false;
          }
          break;
        case 0xed:
          if (a < 0x80 || a > 0x9f) {
            return false;
          }
          break;
        case 0xf0:
          if (a < 0x90 || a > 0xbf) {
            return false;
          }
          break;
        case 0xf4:
          if (a < 0x80 || a > 0x8f) {
            return false;
          }
          break;
        default:
          if (a < 0x80 || a > 0xbf) {
            return false;
          }
          break;
      }
    case 1:
      a = source.$m.u8[source.$o];
      if (a >= 0x80 && a < 0xc2) {
        return false;
      }
      if (a > 0xf4) {
        return false;
      }
      break;
  }
  return true;
}

/**
 * Fills the provided buffer with two bytes such that:
 *   pg_encoding_mblen(dst) == 2 && pg_encoding_verifymbstr(dst) == 0
 */
export function pg_encoding_set_invalid(encoding: number, dst: Ptr): void {
  dst.$m.i8[dst.$o] = toInt8(encoding === PG_UTF8 ? 0xc0 : NONUTF8_INVALID_BYTE0);
  dst.$m.i8[dst.$o + 1] = NONUTF8_INVALID_BYTE1;
}

// encoding info table
export const pg_wchar_table: pg_wchar_tbl[] = structArray(pg_wchar_tbl, 42, [{ mb2wchar_with_len: pg_ascii2wchar_with_len, wchar2mb_with_len: pg_wchar2single_with_len, mblen: pg_ascii_mblen, dsplen: pg_ascii_dsplen, mbverifychar: pg_ascii_verifychar, mbverifystr: pg_ascii_verifystr, maxmblen: 1 }, { mb2wchar_with_len: pg_eucjp2wchar_with_len, wchar2mb_with_len: pg_wchar2euc_with_len, mblen: pg_eucjp_mblen, dsplen: pg_eucjp_dsplen, mbverifychar: pg_eucjp_verifychar, mbverifystr: pg_eucjp_verifystr, maxmblen: 3 }, { mb2wchar_with_len: pg_euccn2wchar_with_len, wchar2mb_with_len: pg_wchar2euc_with_len, mblen: pg_euccn_mblen, dsplen: pg_euccn_dsplen, mbverifychar: pg_euckr_verifychar, mbverifystr: pg_euckr_verifystr, maxmblen: 3 }, { mb2wchar_with_len: pg_euckr2wchar_with_len, wchar2mb_with_len: pg_wchar2euc_with_len, mblen: pg_euckr_mblen, dsplen: pg_euckr_dsplen, mbverifychar: pg_euckr_verifychar, mbverifystr: pg_euckr_verifystr, maxmblen: 3 }, { mb2wchar_with_len: pg_euctw2wchar_with_len, wchar2mb_with_len: pg_wchar2euc_with_len, mblen: pg_euctw_mblen, dsplen: pg_euctw_dsplen, mbverifychar: pg_euctw_verifychar, mbverifystr: pg_euctw_verifystr, maxmblen: 4 }, { mb2wchar_with_len: pg_eucjp2wchar_with_len, wchar2mb_with_len: pg_wchar2euc_with_len, mblen: pg_eucjp_mblen, dsplen: pg_eucjp_dsplen, mbverifychar: pg_eucjp_verifychar, mbverifystr: pg_eucjp_verifystr, maxmblen: 3 }, { mb2wchar_with_len: pg_utf2wchar_with_len, wchar2mb_with_len: pg_wchar2utf_with_len, mblen: pg_utf_mblen_private, dsplen: pg_utf_dsplen, mbverifychar: pg_utf8_verifychar, mbverifystr: pg_utf8_verifystr, maxmblen: 4 }, {}, { mb2wchar_with_len: pg_latin12wchar_with_len, wchar2mb_with_len: pg_wchar2single_with_len, mblen: pg_latin1_mblen, dsplen: pg_latin1_dsplen, mbverifychar: pg_latin1_verifychar, mbverifystr: pg_latin1_verifystr, maxmblen: 1 }, { mb2wchar_with_len: pg_latin12wchar_with_len, wchar2mb_with_len: pg_wchar2single_with_len, mblen: pg_latin1_mblen, dsplen: pg_latin1_dsplen, mbverifychar: pg_latin1_verifychar, mbverifystr: pg_latin1_verifystr, maxmblen: 1 }, { mb2wchar_with_len: pg_latin12wchar_with_len, wchar2mb_with_len: pg_wchar2single_with_len, mblen: pg_latin1_mblen, dsplen: pg_latin1_dsplen, mbverifychar: pg_latin1_verifychar, mbverifystr: pg_latin1_verifystr, maxmblen: 1 }, { mb2wchar_with_len: pg_latin12wchar_with_len, wchar2mb_with_len: pg_wchar2single_with_len, mblen: pg_latin1_mblen, dsplen: pg_latin1_dsplen, mbverifychar: pg_latin1_verifychar, mbverifystr: pg_latin1_verifystr, maxmblen: 1 }, { mb2wchar_with_len: pg_latin12wchar_with_len, wchar2mb_with_len: pg_wchar2single_with_len, mblen: pg_latin1_mblen, dsplen: pg_latin1_dsplen, mbverifychar: pg_latin1_verifychar, mbverifystr: pg_latin1_verifystr, maxmblen: 1 }, { mb2wchar_with_len: pg_latin12wchar_with_len, wchar2mb_with_len: pg_wchar2single_with_len, mblen: pg_latin1_mblen, dsplen: pg_latin1_dsplen, mbverifychar: pg_latin1_verifychar, mbverifystr: pg_latin1_verifystr, maxmblen: 1 }, { mb2wchar_with_len: pg_latin12wchar_with_len, wchar2mb_with_len: pg_wchar2single_with_len, mblen: pg_latin1_mblen, dsplen: pg_latin1_dsplen, mbverifychar: pg_latin1_verifychar, mbverifystr: pg_latin1_verifystr, maxmblen: 1 }, { mb2wchar_with_len: pg_latin12wchar_with_len, wchar2mb_with_len: pg_wchar2single_with_len, mblen: pg_latin1_mblen, dsplen: pg_latin1_dsplen, mbverifychar: pg_latin1_verifychar, mbverifystr: pg_latin1_verifystr, maxmblen: 1 }, { mb2wchar_with_len: pg_latin12wchar_with_len, wchar2mb_with_len: pg_wchar2single_with_len, mblen: pg_latin1_mblen, dsplen: pg_latin1_dsplen, mbverifychar: pg_latin1_verifychar, mbverifystr: pg_latin1_verifystr, maxmblen: 1 }, { mb2wchar_with_len: pg_latin12wchar_with_len, wchar2mb_with_len: pg_wchar2single_with_len, mblen: pg_latin1_mblen, dsplen: pg_latin1_dsplen, mbverifychar: pg_latin1_verifychar, mbverifystr: pg_latin1_verifystr, maxmblen: 1 }, { mb2wchar_with_len: pg_latin12wchar_with_len, wchar2mb_with_len: pg_wchar2single_with_len, mblen: pg_latin1_mblen, dsplen: pg_latin1_dsplen, mbverifychar: pg_latin1_verifychar, mbverifystr: pg_latin1_verifystr, maxmblen: 1 }, { mb2wchar_with_len: pg_latin12wchar_with_len, wchar2mb_with_len: pg_wchar2single_with_len, mblen: pg_latin1_mblen, dsplen: pg_latin1_dsplen, mbverifychar: pg_latin1_verifychar, mbverifystr: pg_latin1_verifystr, maxmblen: 1 }, { mb2wchar_with_len: pg_latin12wchar_with_len, wchar2mb_with_len: pg_wchar2single_with_len, mblen: pg_latin1_mblen, dsplen: pg_latin1_dsplen, mbverifychar: pg_latin1_verifychar, mbverifystr: pg_latin1_verifystr, maxmblen: 1 }, { mb2wchar_with_len: pg_latin12wchar_with_len, wchar2mb_with_len: pg_wchar2single_with_len, mblen: pg_latin1_mblen, dsplen: pg_latin1_dsplen, mbverifychar: pg_latin1_verifychar, mbverifystr: pg_latin1_verifystr, maxmblen: 1 }, { mb2wchar_with_len: pg_latin12wchar_with_len, wchar2mb_with_len: pg_wchar2single_with_len, mblen: pg_latin1_mblen, dsplen: pg_latin1_dsplen, mbverifychar: pg_latin1_verifychar, mbverifystr: pg_latin1_verifystr, maxmblen: 1 }, { mb2wchar_with_len: pg_latin12wchar_with_len, wchar2mb_with_len: pg_wchar2single_with_len, mblen: pg_latin1_mblen, dsplen: pg_latin1_dsplen, mbverifychar: pg_latin1_verifychar, mbverifystr: pg_latin1_verifystr, maxmblen: 1 }, { mb2wchar_with_len: pg_latin12wchar_with_len, wchar2mb_with_len: pg_wchar2single_with_len, mblen: pg_latin1_mblen, dsplen: pg_latin1_dsplen, mbverifychar: pg_latin1_verifychar, mbverifystr: pg_latin1_verifystr, maxmblen: 1 }, { mb2wchar_with_len: pg_latin12wchar_with_len, wchar2mb_with_len: pg_wchar2single_with_len, mblen: pg_latin1_mblen, dsplen: pg_latin1_dsplen, mbverifychar: pg_latin1_verifychar, mbverifystr: pg_latin1_verifystr, maxmblen: 1 }, { mb2wchar_with_len: pg_latin12wchar_with_len, wchar2mb_with_len: pg_wchar2single_with_len, mblen: pg_latin1_mblen, dsplen: pg_latin1_dsplen, mbverifychar: pg_latin1_verifychar, mbverifystr: pg_latin1_verifystr, maxmblen: 1 }, { mb2wchar_with_len: pg_latin12wchar_with_len, wchar2mb_with_len: pg_wchar2single_with_len, mblen: pg_latin1_mblen, dsplen: pg_latin1_dsplen, mbverifychar: pg_latin1_verifychar, mbverifystr: pg_latin1_verifystr, maxmblen: 1 }, { mb2wchar_with_len: pg_latin12wchar_with_len, wchar2mb_with_len: pg_wchar2single_with_len, mblen: pg_latin1_mblen, dsplen: pg_latin1_dsplen, mbverifychar: pg_latin1_verifychar, mbverifystr: pg_latin1_verifystr, maxmblen: 1 }, { mb2wchar_with_len: pg_latin12wchar_with_len, wchar2mb_with_len: pg_wchar2single_with_len, mblen: pg_latin1_mblen, dsplen: pg_latin1_dsplen, mbverifychar: pg_latin1_verifychar, mbverifystr: pg_latin1_verifystr, maxmblen: 1 }, { mb2wchar_with_len: pg_latin12wchar_with_len, wchar2mb_with_len: pg_wchar2single_with_len, mblen: pg_latin1_mblen, dsplen: pg_latin1_dsplen, mbverifychar: pg_latin1_verifychar, mbverifystr: pg_latin1_verifystr, maxmblen: 1 }, { mb2wchar_with_len: pg_latin12wchar_with_len, wchar2mb_with_len: pg_wchar2single_with_len, mblen: pg_latin1_mblen, dsplen: pg_latin1_dsplen, mbverifychar: pg_latin1_verifychar, mbverifystr: pg_latin1_verifystr, maxmblen: 1 }, { mb2wchar_with_len: pg_latin12wchar_with_len, wchar2mb_with_len: pg_wchar2single_with_len, mblen: pg_latin1_mblen, dsplen: pg_latin1_dsplen, mbverifychar: pg_latin1_verifychar, mbverifystr: pg_latin1_verifystr, maxmblen: 1 }, { mb2wchar_with_len: pg_latin12wchar_with_len, wchar2mb_with_len: pg_wchar2single_with_len, mblen: pg_latin1_mblen, dsplen: pg_latin1_dsplen, mbverifychar: pg_latin1_verifychar, mbverifystr: pg_latin1_verifystr, maxmblen: 1 }, { mb2wchar_with_len: pg_latin12wchar_with_len, wchar2mb_with_len: pg_wchar2single_with_len, mblen: pg_latin1_mblen, dsplen: pg_latin1_dsplen, mbverifychar: pg_latin1_verifychar, mbverifystr: pg_latin1_verifystr, maxmblen: 1 }, { mb2wchar_with_len: null, wchar2mb_with_len: null, mblen: pg_sjis_mblen, dsplen: pg_sjis_dsplen, mbverifychar: pg_sjis_verifychar, mbverifystr: pg_sjis_verifystr, maxmblen: 2 }, { mb2wchar_with_len: null, wchar2mb_with_len: null, mblen: pg_big5_mblen, dsplen: pg_big5_dsplen, mbverifychar: pg_big5_verifychar, mbverifystr: pg_big5_verifystr, maxmblen: 2 }, { mb2wchar_with_len: null, wchar2mb_with_len: null, mblen: pg_gbk_mblen, dsplen: pg_gbk_dsplen, mbverifychar: pg_gbk_verifychar, mbverifystr: pg_gbk_verifystr, maxmblen: 2 }, { mb2wchar_with_len: null, wchar2mb_with_len: null, mblen: pg_uhc_mblen, dsplen: pg_uhc_dsplen, mbverifychar: pg_uhc_verifychar, mbverifystr: pg_uhc_verifystr, maxmblen: 2 }, { mb2wchar_with_len: null, wchar2mb_with_len: null, mblen: pg_gb18030_mblen, dsplen: pg_gb18030_dsplen, mbverifychar: pg_gb18030_verifychar, mbverifystr: pg_gb18030_verifystr, maxmblen: 4 }, { mb2wchar_with_len: null, wchar2mb_with_len: null, mblen: pg_johab_mblen, dsplen: pg_johab_dsplen, mbverifychar: pg_johab_verifychar, mbverifystr: pg_johab_verifystr, maxmblen: 3 }, { mb2wchar_with_len: null, wchar2mb_with_len: null, mblen: pg_sjis_mblen, dsplen: pg_sjis_dsplen, mbverifychar: pg_sjis_verifychar, mbverifystr: pg_sjis_verifystr, maxmblen: 2 }]);

/**
 * Returns the byte length of a multibyte character.
 *
 * Choose "mblen" functions based on the input string characteristics.
 * pg_encoding_mblen() can be used when ANY of these conditions are met:
 *
 * - The input string is zero-terminated
 *
 * - The input string is known to be valid in the encoding (e.g., string
 *   converted from database encoding)
 *
 * - The encoding is not GB18030 (e.g., when only database encodings are
 *   passed to 'encoding' parameter)
 *
 * encoding==GB18030 requires examining up to two bytes to determine character
 * length.  Therefore, callers satisfying none of those conditions must use
 * pg_encoding_mblen_or_incomplete() instead, as access to mbstr[1] cannot be
 * guaranteed to be within allocation bounds.
 *
 * When dealing with text that is not certainly valid in the specified
 * encoding, the result may exceed the actual remaining string length.
 * Callers that are not prepared to deal with that should use Min(remaining,
 * pg_encoding_mblen_or_incomplete()).  For zero-terminated strings, that and
 * pg_encoding_mblen_bounded() are interchangeable.
 */
export function pg_encoding_mblen(encoding: number, mbstr: Ptr): number {
  return encoding >= 0 && encoding < _PG_LAST_ENCODING_ && encoding !== PG_UNUSED_1 ? pg_wchar_table[encoding].mblen(mbstr) : pg_wchar_table[PG_SQL_ASCII].mblen(mbstr);
}

/**
 * Returns the byte length of a multibyte character (possibly not
 * zero-terminated), or INT_MAX if too few bytes remain to determine a length.
 */
export function pg_encoding_mblen_or_incomplete(encoding: number, mbstr: Ptr, remaining: number): number {
  // Define zero remaining as too few, even for single-byte encodings.
  // pg_gb18030_mblen() reads one or two bytes; single-byte encodings read
  // zero; others read one.
  if (remaining < 1 || encoding === PG_GB18030 && (mbstr.$m.i8[mbstr.$o] & 0xff & 0x80) !== 0 && remaining < 2) {
    return INT_MAX;
  }
  return pg_encoding_mblen(encoding, mbstr);
}

/**
 * Returns the byte length of a multibyte character; but not more than the
 * distance to the terminating zero byte.  For input that might lack a
 * terminating zero, use Min(remaining, pg_encoding_mblen_or_incomplete()).
 */
export function pg_encoding_mblen_bounded(encoding: number, mbstr: Ptr): number {
  return strnlen(mbstr, pg_encoding_mblen(encoding, mbstr)) | 0;
}

/** Returns the display length of a multibyte character. */
export function pg_encoding_dsplen(encoding: number, mbstr: Ptr): number {
  return encoding >= 0 && encoding < _PG_LAST_ENCODING_ && encoding !== PG_UNUSED_1 ? pg_wchar_table[encoding].dsplen(mbstr) : pg_wchar_table[PG_SQL_ASCII].dsplen(mbstr);
}

/**
 * Verify the first multibyte character of the given string.
 * Return its byte length if good, -1 if bad.  (See comments above for
 * full details of the mbverifychar API.)
 */
export function pg_encoding_verifymbchar(encoding: number, mbstr: Ptr, len: number): number {
  return encoding >= 0 && encoding < _PG_LAST_ENCODING_ && encoding !== PG_UNUSED_1 ? pg_wchar_table[encoding].mbverifychar(mbstr, len) : pg_wchar_table[PG_SQL_ASCII].mbverifychar(mbstr, len);
}

/**
 * Verify that a string is valid for the given encoding.
 * Returns the number of input bytes (<= len) that form a valid string.
 * (See comments above for full details of the mbverifystr API.)
 */
export function pg_encoding_verifymbstr(encoding: number, mbstr: Ptr, len: number): number {
  return encoding >= 0 && encoding < _PG_LAST_ENCODING_ && encoding !== PG_UNUSED_1 ? pg_wchar_table[encoding].mbverifystr(mbstr, len) : pg_wchar_table[PG_SQL_ASCII].mbverifystr(mbstr, len);
}

/** fetch maximum length of a given encoding */
export function pg_encoding_max_length(encoding: number): number {
  // Check for the encoding despite the assert, due to some mingw versions
  // otherwise issuing bogus warnings.
  return encoding >= 0 && encoding < _PG_LAST_ENCODING_ && encoding !== PG_UNUSED_1 ? pg_wchar_table[encoding].maxmblen : pg_wchar_table[PG_SQL_ASCII].maxmblen;
}

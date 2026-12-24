// PostgreSQL locale utilities for libc
//
// Portions Copyright (c) 2002-2026, PostgreSQL Global Development Group
//
// src/backend/utils/adt/pg_locale_libc.c
import { text_to_cstring } from './varlena.ts';
import { ReleaseSysCache, SearchSysCache1, SysCacheGetAttrNotNull } from '../cache/syscache.ts';
import { errcode, errdetail, errhint, errmsg } from '../error/elog.ts';
import { MyDatabaseId } from '../init/globals.ts';
import { GetDatabaseEncoding, pg_database_encoding_max_length, pg_verifymbstr } from '../mb/mbutils.ts';
import { pnstrdup } from '../mmgr/mcxt.ts';
import { Anum_pg_collation_collcollate, Anum_pg_collation_collctype, DEFAULT_COLLATION_OID } from '../../../include/catalog/pg_collation_d.ts';
import { Anum_pg_database_datcollate, Anum_pg_database_datctype } from '../../../include/catalog/pg_database_d.ts';
import { COLLOID, DATABASEOID } from '../../../include/catalog/syscache_ids.ts';
import { PG_UTF8 } from '../../../include/mb/pg_wchar.ts';
import { pg_ascii_tolower, pg_ascii_toupper } from '../../../include/port.inline.ts';
import { ENOENT, INT_MAX, LC_COLLATE_MASK, LC_CTYPE_MASK, UCHAR_MAX, _ISalnum, _ISalpha, _ISdigit, _ISgraph, _ISlower, _ISprint, _ISpunct, _ISspace, _ISupper, _ISxdigit } from '../../../include/system.ts';
import { collate_methods, ctype_methods, pg_locale_struct } from '../../../include/utils/pg_locale.ts';
import { pg_strcasecmp, pg_strncasecmp } from '../../../port/pgstrcasecmp.ts';
import { $, Arr, Datum, Mem, Ptr, memOf, memcpy, newBytes, numbers, offOf, ptrTo, samePtr, struct, toInt8, typed } from '../../../runtime/c.ts';
import { DatumGetPointer, ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { errno, set_errno, strcmp, strlen } from '../../../runtime/libc.ts';
import { freelocale, iswalnum_l, iswalpha_l, iswdigit_l, iswgraph_l, iswlower_l, iswprint_l, iswpunct_l, iswspace_l, iswupper_l, iswxdigit_l, libc_collation_version, libc_has_prefix, libc_prefix, libc_strncoll, mbstowcs, newlocale, strcoll_l, strxfrm_l, tolower_l, toupper_l, towlower_l, towupper_l, uselocale, wcstombs } from '../../../runtime/locale.ts';
import { palloc, pfree } from '../../../runtime/memory.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { pg_wchar } from '../../../include/mb/pg_wchar.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { __locale_struct } from '../../../include/system.ts';

export const TEXTBUFLEN = 1024;

/** For error reports. */
const $c = 'pg_locale_libc.c';

// For the libc provider, to provide as much functionality as possible on a
// variety of platforms without going so far as to implement everything from
// scratch, we use several implementation strategies depending on the
// situation:
//
// 1. In C/POSIX collations, we use hard-wired code.  We can't depend on
// the <ctype.h> functions since those will obey LC_CTYPE.  Note that these
// collations don't give a fig about multibyte characters.
//
// 2. When working in UTF8 encoding, we use the <wctype.h> functions.
// This assumes that every platform uses Unicode codepoints directly
// as the wchar_t representation of Unicode.  On some platforms
// wchar_t is only 16 bits wide, so we have to punt for codepoints > 0xFFFF.
//
// 3. In all other encodings, we use the <ctype.h> functions for pg_wchar
// values up to 255, and punt for values above that.  This is 100% correct
// only in single-byte encodings such as LATINn.  However, non-Unicode
// multibyte encodings are mostly Far Eastern character sets for which the
// properties being tested here aren't very relevant for higher code values
// anyway.  The difficulty with using the <wctype.h> functions with
// non-Unicode multibyte encodings is that we can have no certainty that
// the platform's wchar_t representation matches what we do in pg_wchar
// conversions.
//
// As a special case, in the "default" collation, (2) and (3) force ASCII
// letters to follow ASCII upcase/downcase rules, while in a non-default
// collation we just let the library functions do what they will.  The case
// where this matters is treatment of I/i in Turkish, and the behavior is
// meant to match the upper()/lower() SQL functions.
//
// NB: the coding here assumes pg_wchar is an unsigned type.

/**
 * Size of stack buffer to use for string transformations, used to avoid heap
 * allocations in typical cases. This should be large enough that most strings
 * will fit, but small enough that we feel comfortable putting it on the
 * stack.
 */
export function wc_isdigit_libc_sb(wc: pg_wchar, locale: pg_locale_struct): boolean {
  if (wc > UCHAR_MAX) {
    return false;
  }
  return (locale.lt.__ctype_b[wc & 0xff] & _ISdigit) !== 0;
}

export function wc_isalpha_libc_sb(wc: pg_wchar, locale: pg_locale_struct): boolean {
  if (wc > UCHAR_MAX) {
    return false;
  }
  return (locale.lt.__ctype_b[wc & 0xff] & _ISalpha) !== 0;
}

export function wc_isalnum_libc_sb(wc: pg_wchar, locale: pg_locale_struct): boolean {
  if (wc > UCHAR_MAX) {
    return false;
  }
  return (locale.lt.__ctype_b[wc & 0xff] & _ISalnum) !== 0;
}

export function wc_isupper_libc_sb(wc: pg_wchar, locale: pg_locale_struct): boolean {
  if (wc > UCHAR_MAX) {
    return false;
  }
  return (locale.lt.__ctype_b[wc & 0xff] & _ISupper) !== 0;
}

export function wc_islower_libc_sb(wc: pg_wchar, locale: pg_locale_struct): boolean {
  if (wc > UCHAR_MAX) {
    return false;
  }
  return (locale.lt.__ctype_b[wc & 0xff] & _ISlower) !== 0;
}

export function wc_isgraph_libc_sb(wc: pg_wchar, locale: pg_locale_struct): boolean {
  if (wc > UCHAR_MAX) {
    return false;
  }
  return (locale.lt.__ctype_b[wc & 0xff] & _ISgraph) !== 0;
}

export function wc_isprint_libc_sb(wc: pg_wchar, locale: pg_locale_struct): boolean {
  if (wc > UCHAR_MAX) {
    return false;
  }
  return (locale.lt.__ctype_b[wc & 0xff] & _ISprint) !== 0;
}

export function wc_ispunct_libc_sb(wc: pg_wchar, locale: pg_locale_struct): boolean {
  if (wc > UCHAR_MAX) {
    return false;
  }
  return (locale.lt.__ctype_b[wc & 0xff] & _ISpunct) !== 0;
}

export function wc_isspace_libc_sb(wc: pg_wchar, locale: pg_locale_struct): boolean {
  if (wc > UCHAR_MAX) {
    return false;
  }
  return (locale.lt.__ctype_b[wc & 0xff] & _ISspace) !== 0;
}

export function wc_isxdigit_libc_sb(wc: pg_wchar, locale: pg_locale_struct): boolean {
  if (wc > UCHAR_MAX) {
    return false;
  }
  return (locale.lt.__ctype_b[wc & 0xff] & _ISxdigit) !== 0;
}

export function wc_iscased_libc_sb(wc: pg_wchar, locale: pg_locale_struct): boolean {
  if (wc > UCHAR_MAX) {
    return false;
  }
  return (locale.lt.__ctype_b[wc & 0xff] & _ISupper) !== 0 || (locale.lt.__ctype_b[wc & 0xff] & _ISlower) !== 0;
}

export function wc_isdigit_libc_mb(wc: pg_wchar, locale: pg_locale_struct): boolean {
  return iswdigit_l(wc, locale.lt) !== 0;
}

export function wc_isalpha_libc_mb(wc: pg_wchar, locale: pg_locale_struct): boolean {
  return iswalpha_l(wc, locale.lt) !== 0;
}

export function wc_isalnum_libc_mb(wc: pg_wchar, locale: pg_locale_struct): boolean {
  return iswalnum_l(wc, locale.lt) !== 0;
}

export function wc_isupper_libc_mb(wc: pg_wchar, locale: pg_locale_struct): boolean {
  return iswupper_l(wc, locale.lt) !== 0;
}

export function wc_islower_libc_mb(wc: pg_wchar, locale: pg_locale_struct): boolean {
  return iswlower_l(wc, locale.lt) !== 0;
}

export function wc_isgraph_libc_mb(wc: pg_wchar, locale: pg_locale_struct): boolean {
  return iswgraph_l(wc, locale.lt) !== 0;
}

export function wc_isprint_libc_mb(wc: pg_wchar, locale: pg_locale_struct): boolean {
  return iswprint_l(wc, locale.lt) !== 0;
}

export function wc_ispunct_libc_mb(wc: pg_wchar, locale: pg_locale_struct): boolean {
  return iswpunct_l(wc, locale.lt) !== 0;
}

export function wc_isspace_libc_mb(wc: pg_wchar, locale: pg_locale_struct): boolean {
  return iswspace_l(wc, locale.lt) !== 0;
}

export function wc_isxdigit_libc_mb(wc: pg_wchar, locale: pg_locale_struct): boolean {
  return iswxdigit_l(wc, locale.lt) !== 0;
}

export function wc_iscased_libc_other_mb(wc: pg_wchar, locale: pg_locale_struct): boolean {
  // For non-UTF8 multibyte encodings, we conservatively assume that any
  // non-ASCII character could be case-varying.
  if (wc > 127) {
    return true;
  }
  // ASCII: pass directly to isupper_l()/islower_l()
  return (locale.lt.__ctype_b[wc & 0xff] & _ISupper) !== 0 || (locale.lt.__ctype_b[wc & 0xff] & _ISlower) !== 0;
}

export function wc_iscased_libc_utf8(wc: pg_wchar, locale: pg_locale_struct): boolean {
  // If sizeof(wchar_t) < 4 (that is, on Windows), then return false. This
  // is consistent with the behavior of strlower_libc_mb(): the UTF8 string
  // will be decoded into 16-bit wchar_t, so strlower_libc_mb() will never
  // deal with codepoints beyond 0xFFFF. It may deal with surrogate pairs,
  // but those characters map to themselves anyway.
  // For UTF8, pg_wchar is a codepoint and we assume we can pass it directly
  // to iswupper_l()/iswlower_l().  Some C libraries case-map characters
  // that they do not classify as upper or lower, so also check the mapping,
  // which is what ILIKE uses.
  return iswupper_l(wc, locale.lt) !== 0 || iswlower_l(wc, locale.lt) !== 0 || towupper_l(wc, locale.lt) !== wc || towlower_l(wc, locale.lt) !== wc;
}

export function toupper_libc_sb(wc: pg_wchar, locale: pg_locale_struct): pg_wchar {
  // force C behavior for ASCII characters, per comments above
  if (locale.is_default && wc <= 127) {
    return pg_ascii_toupper(wc & 0xff);
  } else if (wc <= UCHAR_MAX) {
    return toupper_l(wc & 0xff, locale.lt) >>> 0;
  } else {
    return wc;
  }
}

export function toupper_libc_mb(wc: pg_wchar, locale: pg_locale_struct): pg_wchar {
  // force C behavior for ASCII characters, per comments above
  if (locale.is_default && wc <= 127) {
    return pg_ascii_toupper(wc & 0xff);
  } else if (true) {
    return towupper_l(wc, locale.lt);
  } else {
    return wc;
  }
}

export function tolower_libc_sb(wc: pg_wchar, locale: pg_locale_struct): pg_wchar {
  // force C behavior for ASCII characters, per comments above
  if (locale.is_default && wc <= 127) {
    return pg_ascii_tolower(wc & 0xff);
  } else if (wc <= UCHAR_MAX) {
    return tolower_l(wc & 0xff, locale.lt) >>> 0;
  } else {
    return wc;
  }
}

export function tolower_libc_mb(wc: pg_wchar, locale: pg_locale_struct): pg_wchar {
  // force C behavior for ASCII characters, per comments above
  if (locale.is_default && wc <= 127) {
    return pg_ascii_tolower(wc & 0xff);
  } else if (true) {
    return towlower_l(wc, locale.lt);
  } else {
    return wc;
  }
}

export const ctype_methods_libc_sb: ctype_methods = struct(ctype_methods, { strlower: strlower_libc_sb, strtitle: strtitle_libc_sb, strupper: strupper_libc_sb, strfold: strlower_libc_sb, wc_isdigit: wc_isdigit_libc_sb, wc_isalpha: wc_isalpha_libc_sb, wc_isalnum: wc_isalnum_libc_sb, wc_isupper: wc_isupper_libc_sb, wc_islower: wc_islower_libc_sb, wc_isgraph: wc_isgraph_libc_sb, wc_isprint: wc_isprint_libc_sb, wc_ispunct: wc_ispunct_libc_sb, wc_isspace: wc_isspace_libc_sb, wc_isxdigit: wc_isxdigit_libc_sb, wc_iscased: wc_iscased_libc_sb, wc_toupper: toupper_libc_sb, wc_tolower: tolower_libc_sb });

// in libc, casefolding is the same as lowercasing
// Non-UTF8 multibyte encodings use multibyte semantics for case mapping, but
// single-byte semantics for pattern matching (except wc_iscased which needs
// to be consistent with case mapping).
export const ctype_methods_libc_other_mb: ctype_methods = struct(ctype_methods, { strlower: strlower_libc_mb, strtitle: strtitle_libc_mb, strupper: strupper_libc_mb, strfold: strlower_libc_mb, wc_isdigit: wc_isdigit_libc_sb, wc_isalpha: wc_isalpha_libc_sb, wc_isalnum: wc_isalnum_libc_sb, wc_isupper: wc_isupper_libc_sb, wc_islower: wc_islower_libc_sb, wc_isgraph: wc_isgraph_libc_sb, wc_isprint: wc_isprint_libc_sb, wc_ispunct: wc_ispunct_libc_sb, wc_isspace: wc_isspace_libc_sb, wc_isxdigit: wc_isxdigit_libc_sb, wc_iscased: wc_iscased_libc_other_mb, wc_toupper: toupper_libc_sb, wc_tolower: tolower_libc_sb });

// in libc, casefolding is the same as lowercasing
export const ctype_methods_libc_utf8: ctype_methods = struct(ctype_methods, { strlower: strlower_libc_mb, strtitle: strtitle_libc_mb, strupper: strupper_libc_mb, strfold: strlower_libc_mb, wc_isdigit: wc_isdigit_libc_mb, wc_isalpha: wc_isalpha_libc_mb, wc_isalnum: wc_isalnum_libc_mb, wc_isupper: wc_isupper_libc_mb, wc_islower: wc_islower_libc_mb, wc_isgraph: wc_isgraph_libc_mb, wc_isprint: wc_isprint_libc_mb, wc_ispunct: wc_ispunct_libc_mb, wc_isspace: wc_isspace_libc_mb, wc_isxdigit: wc_isxdigit_libc_mb, wc_iscased: wc_iscased_libc_utf8, wc_toupper: toupper_libc_mb, wc_tolower: tolower_libc_mb });

/** in libc, casefolding is the same as lowercasing */
export function strnxfrm_prefix_libc(dest: Ptr, destsize: number, src: Ptr, srclen: number, locale: pg_locale_struct): number {
  return libc_prefix(dest, destsize, src, srclen, locale.lt);
}

export function strxfrm_prefix_libc(dest: Ptr, destsize: number, src: Ptr, locale: pg_locale_struct): number {
  return libc_prefix(dest, destsize, src, strlen(src), locale.lt);
}

export const collate_methods_libc: collate_methods = struct(collate_methods, { strncoll: strncoll_libc, strcoll: strcoll_libc, strnxfrm: strnxfrm_libc, strxfrm: strxfrm_libc, strnxfrm_prefix: null, strxfrm_prefix: null, strxfrm_is_safe: false });

// Unfortunately, it seems that strxfrm() for non-C collations is broken
// on many common platforms; testing of multiple versions of glibc reveals
// that, for many locales, strcoll() and strxfrm() do not return
// consistent results. While no other libc other than Cygwin has so far
// been shown to have a problem, we take the conservative course of action
// for right now and disable this categorically.  (Users who are certain
// this isn't a problem on their system can define TRUST_STRXFRM.)
// For locales whose first level can be read as a prefix
export const collate_methods_libc_prefix: collate_methods = struct(collate_methods, { strncoll: strncoll_libc, strcoll: strcoll_libc, strnxfrm: strnxfrm_libc, strxfrm: strxfrm_libc, strnxfrm_prefix: strnxfrm_prefix_libc, strxfrm_prefix: strxfrm_prefix_libc, strxfrm_is_safe: true });

/**
 * Unfortunately, it seems that strxfrm() for non-C collations is broken
 * on many common platforms; testing of multiple versions of glibc reveals
 * that, for many locales, strcoll() and strxfrm() do not return
 * consistent results. While no other libc other than Cygwin has so far
 * been shown to have a problem, we take the conservative course of action
 * for right now and disable this categorically.  (Users who are certain
 * this isn't a problem on their system can define TRUST_STRXFRM.)
 */
export function strlower_libc_sb(dest: Ptr, destsize: number, src: Ptr, srclen: number, locale: pg_locale_struct): number {
  if (srclen + 1 <= destsize) {
    const loc: __locale_struct = locale.lt;
    let p$: Mem = null, p = 0;
    memcpy(dest, src, srclen);
    dest.$m.i8[dest.$o + srclen] = 0 /* \x0 */;
    // Note: we assume that tolower_l() will not be so broken as to need
    // an isupper_l() guard test.  When using the default collation, we
    // apply the traditional Postgres behavior that forces ASCII-style
    // treatment of I/i, but in non-default collations you get exactly
    // what the collation says.
    for (p$ = memOf(dest), p = offOf(dest); p$.i8[p]; ptrTo(p$, p++)) {
      if (locale.is_default) {
        if (p$.i8[p] >= 65 /* 'A' */ && p$.i8[p] <= 90 /* 'Z' */) {
          p$.i8[p] = toInt8(p$.i8[p] + 32);
        } else if ((p$.i8[p] & 0xff & 0x80) !== 0 && (loc.__ctype_b[p$.i8[p] & 0xff] & _ISupper) !== 0) {
          p$.i8[p] = toInt8(tolower_l(p$.i8[p] & 0xff, loc));
        }
      } else {
        p$.i8[p] = toInt8(tolower_l(p$.i8[p] & 0xff, loc));
      }
    }
  }
  return srclen;
}

export function strlower_libc_mb(dest: Ptr, destsize: number, src: Ptr, srclen: number, locale: pg_locale_struct): number {
  const loc: __locale_struct = locale.lt;
  let result_size: number = 0;
  let workspace: Arr<number> = null;
  let result: Ptr = null;
  let curr_char: number = 0;
  let max_size: number = 0;
  // Overflow paranoia
  if (srclen + 1 > Math.trunc(INT_MAX / 4)) {
    throw ereport(21, $c, 553, 'strlower_libc_mb')(errcode(8389), errmsg("out of memory"));
  }
  // Output workspace cannot have more codes than input bytes
  workspace = numbers(Int32Array, srclen + 1);
  char2wchar(workspace, srclen + 1, src, srclen, loc);
  for (curr_char = 0; workspace[curr_char] !== 0; curr_char++) {
    workspace[curr_char] = towlower_l(workspace[curr_char] >>> 0, loc) | 0;
  }
  // Make result large enough; case change might change number of bytes
  max_size = curr_char * pg_database_encoding_max_length();
  result = palloc(max_size + 1);
  result_size = wchar2char(result, workspace, max_size + 1, loc);
  if (destsize >= result_size + 1) {
    memcpy(dest, result, result_size);
    dest.$m.i8[dest.$o + result_size] = 0 /* \x0 */;
  }
  pfree(typed(workspace, "i32"));
  pfree(result);
  return result_size;
}

export function strtitle_libc_sb(dest: Ptr, destsize: number, src: Ptr, srclen: number, locale: pg_locale_struct): number {
  if (srclen + 1 <= destsize) {
    const loc: __locale_struct = locale.lt;
    let wasalnum: number = 0;
    let p$: Mem = null, p = 0;
    memcpy(dest, src, srclen);
    dest.$m.i8[dest.$o + srclen] = 0 /* \x0 */;
    // Note: we assume that toupper_l()/tolower_l() will not be so broken
    // as to need guard tests.  When using the default collation, we apply
    // the traditional Postgres behavior that forces ASCII-style treatment
    // of I/i, but in non-default collations you get exactly what the
    // collation says.
    for (p$ = memOf(dest), p = offOf(dest); p$.i8[p]; ptrTo(p$, p++)) {
      if (locale.is_default) {
        if (wasalnum) {
          if (p$.i8[p] >= 65 /* 'A' */ && p$.i8[p] <= 90 /* 'Z' */) {
            p$.i8[p] = toInt8(p$.i8[p] + 32);
          } else if ((p$.i8[p] & 0xff & 0x80) !== 0 && (loc.__ctype_b[p$.i8[p] & 0xff] & _ISupper) !== 0) {
            p$.i8[p] = toInt8(tolower_l(p$.i8[p] & 0xff, loc));
          }
        } else {
          if (p$.i8[p] >= 97 /* 'a' */ && p$.i8[p] <= 122 /* 'z' */) {
            p$.i8[p] = toInt8(p$.i8[p] - 32);
          } else if ((p$.i8[p] & 0xff & 0x80) !== 0 && (loc.__ctype_b[p$.i8[p] & 0xff] & _ISlower) !== 0) {
            p$.i8[p] = toInt8(toupper_l(p$.i8[p] & 0xff, loc));
          }
        }
      } else {
        if (wasalnum) {
          p$.i8[p] = toInt8(tolower_l(p$.i8[p] & 0xff, loc));
        } else {
          p$.i8[p] = toInt8(toupper_l(p$.i8[p] & 0xff, loc));
        }
      }
      wasalnum = loc.__ctype_b[p$.i8[p] & 0xff] & _ISalnum;
    }
  }
  return srclen;
}

export function strtitle_libc_mb(dest: Ptr, destsize: number, src: Ptr, srclen: number, locale: pg_locale_struct): number {
  const loc: __locale_struct = locale.lt;
  let wasalnum: number = 0;
  let result_size: number = 0;
  let workspace: Arr<number> = null;
  let result: Ptr = null;
  let curr_char: number = 0;
  let max_size: number = 0;
  // Overflow paranoia
  if (srclen + 1 > Math.trunc(INT_MAX / 4)) {
    throw ereport(21, $c, 652, 'strtitle_libc_mb')(errcode(8389), errmsg("out of memory"));
  }
  // Output workspace cannot have more codes than input bytes
  workspace = numbers(Int32Array, srclen + 1);
  char2wchar(workspace, srclen + 1, src, srclen, loc);
  for (curr_char = 0; workspace[curr_char] !== 0; curr_char++) {
    if (wasalnum) {
      workspace[curr_char] = towlower_l(workspace[curr_char] >>> 0, loc) | 0;
    } else {
      workspace[curr_char] = towupper_l(workspace[curr_char] >>> 0, loc) | 0;
    }
    wasalnum = iswalnum_l(workspace[curr_char] >>> 0, loc);
  }
  // Make result large enough; case change might change number of bytes
  max_size = curr_char * pg_database_encoding_max_length();
  result = palloc(max_size + 1);
  result_size = wchar2char(result, workspace, max_size + 1, loc);
  if (destsize >= result_size + 1) {
    memcpy(dest, result, result_size);
    dest.$m.i8[dest.$o + result_size] = 0 /* \x0 */;
  }
  pfree(typed(workspace, "i32"));
  pfree(result);
  return result_size;
}

export function strupper_libc_sb(dest: Ptr, destsize: number, src: Ptr, srclen: number, locale: pg_locale_struct): number {
  if (srclen + 1 <= destsize) {
    const loc: __locale_struct = locale.lt;
    let p$: Mem = null, p = 0;
    memcpy(dest, src, srclen);
    dest.$m.i8[dest.$o + srclen] = 0 /* \x0 */;
    // Note: we assume that toupper_l() will not be so broken as to need
    // an islower_l() guard test.  When using the default collation, we
    // apply the traditional Postgres behavior that forces ASCII-style
    // treatment of I/i, but in non-default collations you get exactly
    // what the collation says.
    for (p$ = memOf(dest), p = offOf(dest); p$.i8[p]; ptrTo(p$, p++)) {
      if (locale.is_default) {
        if (p$.i8[p] >= 97 /* 'a' */ && p$.i8[p] <= 122 /* 'z' */) {
          p$.i8[p] = toInt8(p$.i8[p] - 32);
        } else if ((p$.i8[p] & 0xff & 0x80) !== 0 && (loc.__ctype_b[p$.i8[p] & 0xff] & _ISlower) !== 0) {
          p$.i8[p] = toInt8(toupper_l(p$.i8[p] & 0xff, loc));
        }
      } else {
        p$.i8[p] = toInt8(toupper_l(p$.i8[p] & 0xff, loc));
      }
    }
  }
  return srclen;
}

export function strupper_libc_mb(dest: Ptr, destsize: number, src: Ptr, srclen: number, locale: pg_locale_struct): number {
  const loc: __locale_struct = locale.lt;
  let result_size: number = 0;
  let workspace: Arr<number> = null;
  let result: Ptr = null;
  let curr_char: number = 0;
  let max_size: number = 0;
  // Overflow paranoia
  if (srclen + 1 > Math.trunc(INT_MAX / 4)) {
    throw ereport(21, $c, 739, 'strupper_libc_mb')(errcode(8389), errmsg("out of memory"));
  }
  // Output workspace cannot have more codes than input bytes
  workspace = numbers(Int32Array, srclen + 1);
  char2wchar(workspace, srclen + 1, src, srclen, loc);
  for (curr_char = 0; workspace[curr_char] !== 0; curr_char++) {
    workspace[curr_char] = towupper_l(workspace[curr_char] >>> 0, loc) | 0;
  }
  // Make result large enough; case change might change number of bytes
  max_size = curr_char * pg_database_encoding_max_length();
  result = palloc(max_size + 1);
  result_size = wchar2char(result, workspace, max_size + 1, loc);
  if (destsize >= result_size + 1) {
    memcpy(dest, result, result_size);
    dest.$m.i8[dest.$o + result_size] = 0 /* \x0 */;
  }
  pfree(typed(workspace, "i32"));
  pfree(result);
  return result_size;
}

export function create_pg_locale_libc(collid: Oid, context: MemoryContextData): pg_locale_struct {
  let collate: Ptr = null;
  let ctype: Ptr = null;
  let loc: __locale_struct = null;
  let result: pg_locale_struct = null;
  if (collid === DEFAULT_COLLATION_OID) {
    let tp: HeapTupleData = null;
    let datum: Datum = 0;
    tp = SearchSysCache1(DATABASEOID, ObjectIdGetDatum(MyDatabaseId));
    if (tp === null) {
      throw elog(21, $c, 786, 'create_pg_locale_libc')("cache lookup failed for database %u", MyDatabaseId);
    }
    datum = SysCacheGetAttrNotNull(DATABASEOID, tp, Anum_pg_database_datcollate);
    collate = text_to_cstring(DatumGetPointer(datum));
    datum = SysCacheGetAttrNotNull(DATABASEOID, tp, Anum_pg_database_datctype);
    ctype = text_to_cstring(DatumGetPointer(datum));
    ReleaseSysCache(tp);
  } else {
    let tp: HeapTupleData = null;
    let datum: Datum = 0;
    tp = SearchSysCache1(COLLOID, ObjectIdGetDatum(collid));
    if (tp === null) {
      throw elog(21, $c, 803, 'create_pg_locale_libc')("cache lookup failed for collation %u", collid);
    }
    datum = SysCacheGetAttrNotNull(COLLOID, tp, Anum_pg_collation_collcollate);
    collate = text_to_cstring(DatumGetPointer(datum));
    datum = SysCacheGetAttrNotNull(COLLOID, tp, Anum_pg_collation_collctype);
    ctype = text_to_cstring(DatumGetPointer(datum));
    ReleaseSysCache(tp);
  }
  loc = make_libc_collator(collate, ctype);
  result = new pg_locale_struct();
  result.deterministic = true;
  result.collate_is_c = strcmp(collate, $("C")) === 0 || strcmp(collate, $("POSIX")) === 0;
  result.ctype_is_c = strcmp(ctype, $("C")) === 0 || strcmp(ctype, $("POSIX")) === 0;
  result.lt = loc;
  if (!result.collate_is_c) {
    result.collate = libc_has_prefix(loc) ? collate_methods_libc_prefix : collate_methods_libc;
  }
  if (!result.ctype_is_c) {
    if (GetDatabaseEncoding() === PG_UTF8) {
      result.ctype = ctype_methods_libc_utf8;
    } else if (pg_database_encoding_max_length() > 1) {
      result.ctype = ctype_methods_libc_other_mb;
    } else {
      result.ctype = ctype_methods_libc_sb;
    }
  }
  return result;
}

/**
 * Create a locale_t with the given collation and ctype.
 *
 * The "C" and "POSIX" locales are not actually handled by libc, so return
 * NULL.
 *
 * Ensure that no path leaks a locale_t.
 */
export function make_libc_collator(collate: Ptr, ctype: Ptr): __locale_struct {
  let loc: __locale_struct = null;
  if (strcmp(collate, ctype) === 0) {
    if (strcmp(ctype, $("C")) !== 0 && strcmp(ctype, $("POSIX")) !== 0) {
      // Normal case where they're the same
      set_errno(0);
      loc = newlocale(LC_COLLATE_MASK | LC_CTYPE_MASK, collate, null);
      if (loc === null) {
        report_newlocale_failure(collate);
      }
    }
  } else {
    // We need two newlocale() steps
    let loc1: __locale_struct = null;
    if (strcmp(collate, $("C")) !== 0 && strcmp(collate, $("POSIX")) !== 0) {
      set_errno(0);
      loc1 = newlocale(LC_COLLATE_MASK, collate, null);
      if (loc1 === null) {
        report_newlocale_failure(collate);
      }
    }
    if (strcmp(ctype, $("C")) !== 0 && strcmp(ctype, $("POSIX")) !== 0) {
      set_errno(0);
      loc = newlocale(LC_CTYPE_MASK, ctype, loc1);
      if (loc === null) {
        if (loc1) {
          freelocale(loc1);
        }
        report_newlocale_failure(ctype);
      }
    } else {
      loc = loc1;
    }
  }
  return loc;
}

/**
 * strncoll_libc
 *
 * NUL-terminate arguments and pass to strcoll_l().
 */
export function strncoll_libc(arg1: Ptr, len1: number, arg2: Ptr, len2: number, locale: pg_locale_struct): number {
  return libc_strncoll(arg1, len1, arg2, len2, locale.lt);
}

/** strcoll_libc */
export function strcoll_libc(arg1: Ptr, arg2: Ptr, locale: pg_locale_struct): number {
  return strcoll_l(arg1, arg2, locale.lt);
}

/**
 * strnxfrm_libc
 *
 * NUL-terminate src and pass to strxfrm_l().
 *
 * NB: it's possible for this function to return a different size needed for
 * two calls with the same input string. If destsize is too small to hold the
 * result, strxfrm() may return the upper bound of the size needed rather than
 * the exact size needed.
 */
export function strnxfrm_libc(dest: Ptr, destsize: number, src: Ptr, srclen: number, locale: pg_locale_struct): number {
  const sbuf = newBytes(1024);
  let buf: Ptr = sbuf;
  const bufsize: number = srclen + 1;
  let result: number = 0;
  if (bufsize > TEXTBUFLEN) {
    buf = palloc(bufsize);
  }
  // nul-terminate argument
  memcpy(buf, src, srclen);
  buf.$m.i8[buf.$o + srclen] = 0 /* \x0 */;
  result = strxfrm_l(dest, buf, destsize, locale.lt);
  if (!samePtr(buf, sbuf)) {
    pfree(buf);
  }
  // if dest is defined, it should be nul-terminated
  return result;
}

/**
 * strxfrm_libc
 *
 * NB: it's possible for this function to return a different size needed for
 * two calls with the same input string. If destsize is too small to hold the
 * result, strxfrm() may return the upper bound of the size needed rather than
 * the exact size needed.
 */
export function strxfrm_libc(dest: Ptr, destsize: number, src: Ptr, locale: pg_locale_struct): number {
  return strxfrm_l(dest, src, destsize, locale.lt);
}

export function get_collation_actual_version_libc(collcollate: Ptr): Ptr {
  let collversion: Ptr = null;
  if (pg_strcasecmp($("C"), collcollate) !== 0 && pg_strncasecmp($("C."), collcollate, 2) !== 0 && pg_strcasecmp($("POSIX"), collcollate) !== 0) {
    // Use the glibc version because we don't have anything better.
    collversion = libc_collation_version(collcollate);
  }
  return collversion;
}

// strncoll_libc_win32_utf8
//
// Win32 does not have UTF-8. Convert UTF8 arguments to wide characters and
// invoke wcscoll_l().

// WIN32

/** simple subroutine for reporting errors from newlocale() */
export function report_newlocale_failure(localename: Ptr): void {
  let save_errno: number = 0;
  // Windows doesn't provide any useful error indication from
  // _create_locale(), and BSD-derived platforms don't seem to feel they
  // need to set errno either (even though POSIX is pretty clear that
  // newlocale should do so).  So, if errno hasn't been set, assume ENOENT
  // is what to report.
  if (errno === 0) {
    set_errno(ENOENT);
  }
  // ENOENT means "no such locale", not "no such file", so clarify that
  // errno with an errdetail message.
  save_errno = errno; // auxiliary funcs might change errno
  throw ereport(21, $c, 1193, 'report_newlocale_failure')(errcode(50856066), errmsg("could not create locale \"%s\": %m", localename), save_errno === 2 ? errdetail("The operating system could not find any locale data for the locale name \"%s\".", localename) : 0);
}

/**
 * POSIX doesn't define _l-variants of these functions, but several systems
 * have them.  We provide our own replacements here.
 */
export function mbstowcs_l(dest: Arr<number>, src: Ptr, n: number, loc: __locale_struct): number {
  let result: number = 0;
  const save_locale: __locale_struct = uselocale(loc);
  result = mbstowcs(dest, src, n);
  uselocale(save_locale);
  return result;
}

export function wcstombs_l(dest: Ptr, src: Arr<number>, n: number, loc: __locale_struct): number {
  let result: number = 0;
  const save_locale: __locale_struct = uselocale(loc);
  result = wcstombs(dest, src, n);
  uselocale(save_locale);
  return result;
}

// These functions convert from/to libc's wchar_t, *not* pg_wchar.
// Therefore we keep them here rather than with the mbutils code.

/**
 * wchar2char --- convert wide characters to multibyte format
 *
 * This has the same API as the standard wcstombs_l() function; in particular,
 * tolen is the maximum number of bytes to store at *to, and *from must be
 * zero-terminated.  The output will be zero-terminated iff there is room.
 */
export function wchar2char(to: Ptr, from: Arr<number>, tolen: number, loc: __locale_struct): number {
  let result: number = 0;
  if (tolen === 0) {
    return 0;
  }
  // WIN32
  if (loc === null) {
    // Use wcstombs directly for the default locale
    result = wcstombs(to, from, tolen);
  } else {
    // Use wcstombs_l for nondefault locales
    result = wcstombs_l(to, from, tolen, loc);
  }
  return result;
}

/**
 * char2wchar --- convert multibyte characters to wide characters
 *
 * This has almost the API of mbstowcs_l(), except that *from need not be
 * null-terminated; instead, the number of input bytes is specified as
 * fromlen.  Also, we ereport() rather than returning -1 for invalid
 * input encoding.  tolen is the maximum number of wchar_t's to store at *to.
 * The output will be zero-terminated iff there is room.
 */
export function char2wchar(to: Arr<number>, tolen: number, from: Ptr, fromlen: number, loc: __locale_struct): number {
  let result: number = 0;
  if (tolen === 0) {
    return 0;
  }
  {
    // WIN32
    // mbstowcs requires ending '\0'
    const str: Ptr = pnstrdup(from, fromlen);
    if (loc === null) {
      // Use mbstowcs directly for the default locale
      result = mbstowcs(to, str, tolen);
    } else {
      // Use mbstowcs_l for nondefault locales
      result = mbstowcs_l(to, str, tolen, loc);
    }
    pfree(str);
  }
  if (result === -1) {
    // Invalid multibyte character encountered.  We try to give a useful
    // error message by letting pg_verifymbstr check the string.  But it's
    // possible that the string is OK to us, and not OK to mbstowcs ---
    // this suggests that the LC_CTYPE locale is different from the
    // database encoding.  Give a generic error message if pg_verifymbstr
    // can't find anything wrong.
    pg_verifymbstr(from, fromlen | 0, false); // might not return
    // but if it does ...
    throw ereport(21, $c, 1368, 'char2wchar')(errcode(17301634), errmsg("invalid multibyte character for locale"), errhint("The server's LC_CTYPE locale is probably incompatible with the database encoding."));
  }
  return result;
}

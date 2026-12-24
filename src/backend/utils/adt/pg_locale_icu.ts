// PostgreSQL locale utilities for ICU
//
// Portions Copyright (c) 2002-2026, PostgreSQL Global Development Group
//
// src/backend/utils/adt/pg_locale_icu.c
import { asc_tolower } from './formatting.ts';
import { text_to_cstring } from './varlena.ts';
import { ReleaseSysCache, SearchSysCache1, SysCacheGetAttr, SysCacheGetAttrNotNull } from '../cache/syscache.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { MyDatabaseId } from '../init/globals.ts';
import { GetDatabaseEncoding } from '../mb/mbutils.ts';
import { MemoryContextStrdup, add_size, pstrdup } from '../mmgr/mcxt.ts';
import { get_encoding_name_for_icu, pg_encoding_to_char_private } from '../../../common/encnames.ts';
import { GETSTRUCT } from '../../../include/access/htup_details.inline.ts';
import { FormData_pg_collation } from '../../../include/catalog/pg_collation.ts';
import { Anum_pg_collation_collicurules, Anum_pg_collation_colllocale, DEFAULT_COLLATION_OID } from '../../../include/catalog/pg_collation_d.ts';
import { Anum_pg_database_daticurules, Anum_pg_database_datlocale } from '../../../include/catalog/pg_database_d.ts';
import { COLLOID, DATABASEOID } from '../../../include/catalog/syscache_ids.ts';
import { PG_UTF8 } from '../../../include/mb/pg_wchar.ts';
import { UCOL_ALTERNATE_HANDLING, UCOL_CASE_FIRST, UCOL_CASE_LEVEL, UCOL_DEFAULT, UCOL_FRENCH_COLLATION, UCOL_IDENTICAL, UCOL_LOWER_FIRST, UCOL_NON_IGNORABLE, UCOL_NORMALIZATION_MODE, UCOL_NUMERIC_COLLATION, UCOL_OFF, UCOL_ON, UCOL_PRIMARY, UCOL_QUATERNARY, UCOL_SECONDARY, UCOL_SHIFTED, UCOL_STRENGTH, UCOL_TERTIARY, UCOL_UPPER_FIRST, UCharIterator } from '../../../include/unicode/ucol.ts';
import { UCHAR_CASED, U_FOLD_CASE_DEFAULT, U_FOLD_CASE_EXCLUDE_SPECIAL_I } from '../../../include/unicode/ustring.ts';
import { ULOC_LANG_CAPACITY, U_BUFFER_OVERFLOW_ERROR, U_ICU_VERSION_MAJOR_NUM, U_ILLEGAL_ARGUMENT_ERROR, U_STRING_NOT_TERMINATED_WARNING, U_ZERO_ERROR } from '../../../include/unicode/utypes.ts';
import { collate_methods, ctype_methods, pg_locale_struct } from '../../../include/utils/pg_locale.ts';
import { $, Arr, Datum, Ptr, newBytes, numbers, samePtr, signed64, struct, subArr, typed } from '../../../runtime/c.ts';
import { DatumGetPointer, ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { u_errorName, u_hasBinaryProperty, u_isalnum, u_isalpha, u_isdigit, u_isgraph, u_islower, u_isprint, u_ispunct, u_isspace, u_isupper, u_isxdigit, u_strFoldCase, u_strToLower, u_strToTitle, u_strToUpper, u_strcat, u_strcpy, u_strlen, u_tolower, u_toupper, u_versionToString, ucasemap_open, ucasemap_utf8FoldCase, ucasemap_utf8ToLower, ucasemap_utf8ToTitle, ucasemap_utf8ToUpper, ucnv_fromUChars, ucnv_open, ucnv_toUChars, ucol_close, ucol_getRules, ucol_getSortKey, ucol_getVersion, ucol_nextSortKeyPart, ucol_open, ucol_openRules, ucol_setAttribute, ucol_strcoll, ucol_strcollUTF8, uiter_setString, uiter_setUTF8, uloc_canonicalize, uloc_getLanguage } from '../../../runtime/icu.ts';
import { strchr, strcmp, strlen, strsep } from '../../../runtime/libc.ts';
import { palloc, pfree } from '../../../runtime/memory.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { pg_wchar } from '../../../include/mb/pg_wchar.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { UColAttribute, UColAttributeValue } from '../../../include/unicode/ucol.ts';
import type { UChar, UErrorCode } from '../../../include/unicode/utypes.ts';
import type { UCaseMap, UCollator, UConverter } from '../../../runtime/icu.ts';

export type ICU_Convert_Func = (a0: Arr<UChar>, a1: number, a2: Arr<UChar>, a3: number, a4: Ptr, a5: Arr<UErrorCode>) => number;

/** For error reports. */
const $c = 'pg_locale_icu.c';

// ucol_strcollUTF8() was introduced in ICU 50, but it is buggy before ICU 53.
// (see
// <https://www.postgresql.org/message-id/flat/f1438ec6-22aa-4029-9a3b-26f79d330e72%40manitou-mail.org>)
// Size of stack buffer to use for string transformations, used to avoid heap
// allocations in typical cases. This should be large enough that most strings
// will fit, but small enough that we feel comfortable putting it on the
// stack.
// Converter object for converting between ICU's UChar strings and C strings
// in database encoding.  Since the database encoding doesn't change, we only
// need one of these per session.
export let icu_converter: UConverter = null;
export function set_icu_converter(v: UConverter): UConverter { return (icu_converter = v); }

/**
 * XXX: many of the functions below rely on casts directly from pg_wchar to
 * UChar32, which is correct for the UTF-8 encoding, but not in general.
 */
export function toupper_icu(wc: pg_wchar, locale: pg_locale_struct): pg_wchar {
  return u_toupper(wc | 0) >>> 0;
}

export function tolower_icu(wc: pg_wchar, locale: pg_locale_struct): pg_wchar {
  return u_tolower(wc | 0) >>> 0;
}

export const collate_methods_icu: collate_methods = struct(collate_methods, { strncoll: strncoll_icu, strcoll: strcoll_icu, strnxfrm: strnxfrm_icu, strxfrm: strxfrm_icu, strnxfrm_prefix: strnxfrm_prefix_icu, strxfrm_prefix: strxfrm_prefix_icu, strxfrm_is_safe: true });
export const collate_methods_icu_utf8: collate_methods = struct(collate_methods, { strncoll: strncoll_icu_utf8, strcoll: strcoll_icu_utf8, strnxfrm: strnxfrm_icu, strxfrm: strxfrm_icu, strnxfrm_prefix: strnxfrm_prefix_icu_utf8, strxfrm_prefix: strxfrm_prefix_icu_utf8, strxfrm_is_safe: true });

export function wc_isdigit_icu(wc: pg_wchar, locale: pg_locale_struct): boolean {
  return u_isdigit(wc | 0) !== 0;
}

export function wc_isalpha_icu(wc: pg_wchar, locale: pg_locale_struct): boolean {
  return u_isalpha(wc | 0) !== 0;
}

export function wc_isalnum_icu(wc: pg_wchar, locale: pg_locale_struct): boolean {
  return u_isalnum(wc | 0) !== 0;
}

export function wc_isupper_icu(wc: pg_wchar, locale: pg_locale_struct): boolean {
  return u_isupper(wc | 0) !== 0;
}

export function wc_islower_icu(wc: pg_wchar, locale: pg_locale_struct): boolean {
  return u_islower(wc | 0) !== 0;
}

export function wc_isgraph_icu(wc: pg_wchar, locale: pg_locale_struct): boolean {
  return u_isgraph(wc | 0) !== 0;
}

export function wc_isprint_icu(wc: pg_wchar, locale: pg_locale_struct): boolean {
  return u_isprint(wc | 0) !== 0;
}

export function wc_ispunct_icu(wc: pg_wchar, locale: pg_locale_struct): boolean {
  return u_ispunct(wc | 0) !== 0;
}

export function wc_isspace_icu(wc: pg_wchar, locale: pg_locale_struct): boolean {
  return u_isspace(wc | 0) !== 0;
}

export function wc_isxdigit_icu(wc: pg_wchar, locale: pg_locale_struct): boolean {
  return u_isxdigit(wc | 0) !== 0;
}

export function wc_iscased_icu(wc: pg_wchar, locale: pg_locale_struct): boolean {
  // For non-UTF8 encodings (single or multibyte), pg_wchar may not be a
  // codepoint, so we conservatively assume that any non-ASCII character
  // could be case-varying.
  if (wc > 127) {
    return true;
  }
  return u_hasBinaryProperty(wc | 0, UCHAR_CASED) !== 0;
}

export function wc_iscased_icu_utf8(wc: pg_wchar, locale: pg_locale_struct): boolean {
  return u_hasBinaryProperty(wc | 0, UCHAR_CASED) !== 0;
}

export const ctype_methods_icu: ctype_methods = struct(ctype_methods, { strlower: strlower_icu, strtitle: strtitle_icu, strupper: strupper_icu, strfold: strfold_icu, wc_isdigit: wc_isdigit_icu, wc_isalpha: wc_isalpha_icu, wc_isalnum: wc_isalnum_icu, wc_isupper: wc_isupper_icu, wc_islower: wc_islower_icu, wc_isgraph: wc_isgraph_icu, wc_isprint: wc_isprint_icu, wc_ispunct: wc_ispunct_icu, wc_isspace: wc_isspace_icu, wc_isxdigit: wc_isxdigit_icu, wc_iscased: wc_iscased_icu, wc_toupper: toupper_icu, wc_tolower: tolower_icu });
export const ctype_methods_icu_utf8: ctype_methods = struct(ctype_methods, { strlower: strlower_icu_utf8, strtitle: strtitle_icu_utf8, strupper: strupper_icu_utf8, strfold: strfold_icu_utf8, wc_isdigit: wc_isdigit_icu, wc_isalpha: wc_isalpha_icu, wc_isalnum: wc_isalnum_icu, wc_isupper: wc_isupper_icu, wc_islower: wc_islower_icu, wc_isgraph: wc_isgraph_icu, wc_isprint: wc_isprint_icu, wc_ispunct: wc_ispunct_icu, wc_isspace: wc_isspace_icu, wc_isxdigit: wc_isxdigit_icu, wc_iscased: wc_iscased_icu_utf8, wc_toupper: toupper_icu, wc_tolower: tolower_icu });

export function create_pg_locale_icu(collid: Oid, context: MemoryContextData): pg_locale_struct {
  let deterministic: boolean = false;
  let iculocstr: Ptr = null;
  let icurules: Ptr = null;
  let collator: UCollator = null;
  let result: pg_locale_struct = null;
  if (collid === DEFAULT_COLLATION_OID) {
    let tp: HeapTupleData = null;
    let datum: Datum = 0;
    const isnull = [false];
    tp = SearchSysCache1(DATABASEOID, ObjectIdGetDatum(MyDatabaseId));
    if (tp === null) {
      throw elog(21, $c, 326, 'create_pg_locale_icu')("cache lookup failed for database %u", MyDatabaseId);
    }
    // default database collation is always deterministic
    deterministic = true;
    datum = SysCacheGetAttrNotNull(DATABASEOID, tp, Anum_pg_database_datlocale);
    iculocstr = text_to_cstring(DatumGetPointer(datum));
    datum = SysCacheGetAttr(DATABASEOID, tp, Anum_pg_database_daticurules, isnull);
    if (!isnull[0]) {
      icurules = text_to_cstring(DatumGetPointer(datum));
    }
    ReleaseSysCache(tp);
  } else {
    let collform: FormData_pg_collation = null;
    let tp: HeapTupleData = null;
    let datum: Datum = 0;
    const isnull = [false];
    tp = SearchSysCache1(COLLOID, ObjectIdGetDatum(collid));
    if (tp === null) {
      throw elog(21, $c, 349, 'create_pg_locale_icu')("cache lookup failed for collation %u", collid);
    }
    collform = FormData_pg_collation.of(GETSTRUCT(tp));
    deterministic = collform.collisdeterministic;
    datum = SysCacheGetAttrNotNull(COLLOID, tp, Anum_pg_collation_colllocale);
    iculocstr = text_to_cstring(DatumGetPointer(datum));
    datum = SysCacheGetAttr(COLLOID, tp, Anum_pg_collation_collicurules, isnull);
    if (!isnull[0]) {
      icurules = text_to_cstring(DatumGetPointer(datum));
    }
    ReleaseSysCache(tp);
  }
  collator = make_icu_collator(iculocstr, icurules);
  result = new pg_locale_struct();
  result.icu.locale = MemoryContextStrdup(context, iculocstr);
  result.icu.ucol = collator;
  result.deterministic = deterministic;
  result.collate_is_c = false;
  result.ctype_is_c = false;
  if (GetDatabaseEncoding() === PG_UTF8) {
    result.icu.ucasemap = pg_ucasemap_open(iculocstr);
    result.collate = collate_methods_icu_utf8;
    result.ctype = ctype_methods_icu_utf8;
  } else {
    result.collate = collate_methods_icu;
    result.ctype = ctype_methods_icu;
  }
  return result;
}

/**
 * Check locale string and fix it if necessary. Returns a new palloc'd string.
 *
 * In ICU versions 54 and earlier, "und" is not a recognized spelling of the
 * root locale. If the first component of the locale is "und", replace with
 * "root" before opening.
 */
export function fix_icu_locale_str(loc_str: Ptr): Ptr {
  // Must never open default collator, because it depends on the environment
  // and may change at any time. Should not happen, but check here to catch
  // bugs that might be hard to catch otherwise.
  //
  // NB: the default collator is not the same as the collator for the root
  // locale. The root locale may be specified as the empty string, "und", or
  // "root". The default collator is opened by passing NULL to ucol_open().
  if (loc_str === null) {
    throw elog(21, $c, 416, 'fix_icu_locale_str')("opening default collator is not supported");
  }
  return pstrdup(loc_str);
}

/**
 * Wrapper around ucol_open() to handle API differences for older ICU
 * versions.
 *
 * Ensure that no path leaks a UCollator.
 */
export function pg_ucol_open(loc_str: Ptr): UCollator {
  let collator: UCollator = null;
  const status = [0];
  let fixed_str: Ptr = null;
  fixed_str = fix_icu_locale_str(loc_str);
  status[0] = U_ZERO_ERROR;
  collator = ucol_open(fixed_str, status);
  if ((status[0] | 0) > U_ZERO_ERROR) {
    throw ereport(21, $c, 466, 'pg_ucol_open')(errcode(50856066), errmsg("could not open collator for locale \"%s\": %s", loc_str, u_errorName(status[0])));
  }
  // use original string for error report
  // Pretend the error came from ucol_open(), for consistent error
  // message across ICU versions.
  pfree(fixed_str);
  return collator;
}

/**
 * Wrapper around ucasemap_open() to handle API differences for older ICU
 * versions.
 *
 * Additionally makes sure we get the right options for case folding.
 */
export function pg_ucasemap_open(loc_str: Ptr): UCaseMap {
  const status = [U_ZERO_ERROR];
  let casemap: UCaseMap = null;
  let fixed_str: Ptr = null;
  fixed_str = fix_icu_locale_str(loc_str);
  casemap = ucasemap_open(fixed_str, foldcase_options(fixed_str) >>> 0, status);
  if ((status[0] | 0) > U_ZERO_ERROR) {
    // use original string for error report
    throw ereport(21, $c, 514, 'pg_ucasemap_open')(errcode(50856066), errmsg("could not open casemap for locale \"%s\": %s", loc_str, u_errorName(status[0])));
  }
  pfree(fixed_str);
  return casemap;
}

/**
 * Create a UCollator with the given locale string and rules.
 *
 * Ensure that no path leaks a UCollator.
 */
export function make_icu_collator(iculocstr: Ptr, icurules: Ptr): UCollator {
  if (icurules === null) {
    // simple case without rules
    return pg_ucol_open(iculocstr);
  } else {
    let collator_std_rules: UCollator = null;
    let collator_all_rules: UCollator = null;
    let std_rules: Arr<UChar> = null;
    const my_rules = [null] as Arr<Arr<UChar>>;
    let all_rules: Arr<UChar> = null;
    const length = [0];
    let total: number = 0;
    const status = [0];
    // If rules are specified, we extract the rules of the standard
    // collation, add our own rules, and make a new collator with the
    // combined rules.
    icu_to_uchar(my_rules, icurules, strlen(icurules));
    collator_std_rules = pg_ucol_open(iculocstr);
    std_rules = ucol_getRules(collator_std_rules, length);
    total = u_strlen(std_rules) + u_strlen(my_rules[0]) + 1;
    // avoid leaking collator on OOM
    all_rules = numbers(Uint16Array, total);
    if (all_rules === null) {
      ucol_close(collator_std_rules);
      throw ereport(21, $c, 566, 'make_icu_collator')(errcode(8389), errmsg("out of memory"));
    }
    u_strcpy(all_rules, std_rules);
    u_strcat(all_rules, my_rules[0]);
    ucol_close(collator_std_rules);
    status[0] = U_ZERO_ERROR;
    collator_all_rules = ucol_openRules(all_rules, u_strlen(all_rules), 4294967295, 4294967295, null, status);
    if ((status[0] | 0) > U_ZERO_ERROR) {
      throw ereport(21, $c, 582, 'make_icu_collator')(errcode(50856066), errmsg("could not open collator for locale \"%s\" with rules \"%s\": %s", iculocstr, icurules, u_errorName(status[0])));
    }
    pfree(my_rules[0]);
    pfree(typed(all_rules, "u16"));
    return collator_all_rules;
  }
}

export function strlower_icu(dest: Ptr, destsize: number, src: Ptr, srclen: number, locale: pg_locale_struct): number {
  return icu_convert_case(u_strToLower, dest, destsize, src, srclen, locale);
}

export function strtitle_icu(dest: Ptr, destsize: number, src: Ptr, srclen: number, locale: pg_locale_struct): number {
  return icu_convert_case(u_strToTitle_default_BI, dest, destsize, src, srclen, locale);
}

export function strupper_icu(dest: Ptr, destsize: number, src: Ptr, srclen: number, locale: pg_locale_struct): number {
  return icu_convert_case(u_strToUpper, dest, destsize, src, srclen, locale);
}

export function strfold_icu(dest: Ptr, destsize: number, src: Ptr, srclen: number, locale: pg_locale_struct): number {
  return icu_convert_case(u_strFoldCase_default, dest, destsize, src, srclen, locale);
}

export function strlower_icu_utf8(dest: Ptr, destsize: number, src: Ptr, srclen: number, locale: pg_locale_struct): number {
  const status = [U_ZERO_ERROR];
  let needed: number = 0;
  needed = ucasemap_utf8ToLower(locale.icu.ucasemap, dest, destsize | 0, src, srclen | 0, status);
  if ((status[0] | 0) > U_ZERO_ERROR && (status[0] | 0) !== U_BUFFER_OVERFLOW_ERROR) {
    throw ereport(21, $c, 631, 'strlower_icu_utf8')(errmsg("case conversion failed: %s", u_errorName(status[0])));
  }
  return needed;
}

export function strtitle_icu_utf8(dest: Ptr, destsize: number, src: Ptr, srclen: number, locale: pg_locale_struct): number {
  const status = [U_ZERO_ERROR];
  let needed: number = 0;
  needed = ucasemap_utf8ToTitle(locale.icu.ucasemap, dest, destsize | 0, src, srclen | 0, status);
  if ((status[0] | 0) > U_ZERO_ERROR && (status[0] | 0) !== U_BUFFER_OVERFLOW_ERROR) {
    throw ereport(21, $c, 645, 'strtitle_icu_utf8')(errmsg("case conversion failed: %s", u_errorName(status[0])));
  }
  return needed;
}

export function strupper_icu_utf8(dest: Ptr, destsize: number, src: Ptr, srclen: number, locale: pg_locale_struct): number {
  const status = [U_ZERO_ERROR];
  let needed: number = 0;
  needed = ucasemap_utf8ToUpper(locale.icu.ucasemap, dest, destsize | 0, src, srclen | 0, status);
  if ((status[0] | 0) > U_ZERO_ERROR && (status[0] | 0) !== U_BUFFER_OVERFLOW_ERROR) {
    throw ereport(21, $c, 659, 'strupper_icu_utf8')(errmsg("case conversion failed: %s", u_errorName(status[0])));
  }
  return needed;
}

export function strfold_icu_utf8(dest: Ptr, destsize: number, src: Ptr, srclen: number, locale: pg_locale_struct): number {
  const status = [U_ZERO_ERROR];
  let needed: number = 0;
  needed = ucasemap_utf8FoldCase(locale.icu.ucasemap, dest, destsize | 0, src, srclen | 0, status);
  if ((status[0] | 0) > U_ZERO_ERROR && (status[0] | 0) !== U_BUFFER_OVERFLOW_ERROR) {
    throw ereport(21, $c, 673, 'strfold_icu_utf8')(errmsg("case conversion failed: %s", u_errorName(status[0])));
  }
  return needed;
}

/**
 * strncoll_icu_utf8()
 *
 * Wrapper for ucol_strcollUTF8().
 */
export function strncoll_icu_utf8(arg1: Ptr, len1: number, arg2: Ptr, len2: number, locale: pg_locale_struct): number {
  let result: number = 0;
  const status = [0];
  status[0] = U_ZERO_ERROR;
  result = ucol_strcollUTF8(locale.icu.ucol, arg1, len1 | 0, arg2, len2 | 0, status);
  if ((status[0] | 0) > U_ZERO_ERROR) {
    throw ereport(21, $c, 699, 'strncoll_icu_utf8')(errmsg("collation failed: %s", u_errorName(status[0])));
  }
  return result;
}

export function strcoll_icu_utf8(arg1: Ptr, arg2: Ptr, locale: pg_locale_struct): number {
  let result: number = 0;
  const status = [0];
  status[0] = U_ZERO_ERROR;
  result = ucol_strcollUTF8(locale.icu.ucol, arg1, -1, arg2, -1, status);
  if ((status[0] | 0) > U_ZERO_ERROR) {
    throw ereport(21, $c, 719, 'strcoll_icu_utf8')(errmsg("collation failed: %s", u_errorName(status[0])));
  }
  return result;
}

export function strnxfrm_icu_internal(dest: Ptr, destsize: number, src: Ptr, srclen: number, locale: pg_locale_struct): number {
  const sbuf = numbers(Uint16Array, 512);
  let uchar: Arr<UChar> = sbuf;
  let ulen: number = 0;
  let result_bsize: number = 0;
  init_icu_converter();
  ulen = uchar_length(icu_converter, src, srclen | 0);
  if (ulen >= 512) {
    uchar = numbers(Uint16Array, ulen + 1);
  }
  ulen = uchar_convert(icu_converter, uchar, ulen + 1, src, srclen | 0);
  result_bsize = ucol_getSortKey(locale.icu.ucol, uchar, ulen, dest, destsize | 0);
  // ucol_getSortKey() counts the nul-terminator in the result length, but
  // this function should not.
  result_bsize--;
  if (!samePtr(uchar, sbuf)) {
    pfree(typed(uchar, "u16"));
  }
  // if dest is defined, it should be nul-terminated
  return result_bsize;
}

export function strnxfrm_icu(dest: Ptr, destsize: number, src: Ptr, srclen: number, locale: pg_locale_struct): number {
  return strnxfrm_icu_internal(dest, destsize, src, signed64(srclen), locale);
}

export function strxfrm_icu(dest: Ptr, destsize: number, src: Ptr, locale: pg_locale_struct): number {
  return strnxfrm_icu_internal(dest, destsize, src, -1, locale);
}

export function strnxfrm_prefix_icu_utf8_internal(dest: Ptr, destsize: number, src: Ptr, srclen: number, locale: pg_locale_struct): number {
  let result: number = 0;
  const status = [0];
  const iter = new UCharIterator();
  uiter_setUTF8(iter, src, srclen | 0);
  const state_ = new Uint32Array(2);
  state_[0] = state_[1] = 0; // won't need that again
  status[0] = U_ZERO_ERROR;
  result = ucol_nextSortKeyPart(locale.icu.ucol, iter, state_, dest, destsize | 0, status);
  if ((status[0] | 0) > U_ZERO_ERROR) {
    throw ereport(21, $c, 800, 'strnxfrm_prefix_icu_utf8_internal')(errmsg("sort key generation failed: %s", u_errorName(status[0])));
  }
  return result;
}

export function strnxfrm_prefix_icu_utf8(dest: Ptr, destsize: number, src: Ptr, srclen: number, locale: pg_locale_struct): number {
  return strnxfrm_prefix_icu_utf8_internal(dest, destsize, src, signed64(srclen), locale);
}

export function strxfrm_prefix_icu_utf8(dest: Ptr, destsize: number, src: Ptr, locale: pg_locale_struct): number {
  return strnxfrm_prefix_icu_utf8_internal(dest, destsize, src, -1, locale);
}

export function get_collation_actual_version_icu(collcollate: Ptr): Ptr {
  let collator: UCollator = null;
  collator = pg_ucol_open(collcollate);
  const versioninfo = newBytes(4);
  ucol_getVersion(collator, versioninfo);
  ucol_close(collator);
  const buf = newBytes(20);
  u_versionToString(versioninfo, buf);
  return pstrdup(buf);
}

/**
 * Convert a string in the database encoding into a string of UChars.
 *
 * The source string at buff is of length nbytes
 * (it needn't be nul-terminated)
 *
 * *buff_uchar receives a pointer to the palloc'd result string, and
 * the function's result is the number of UChars generated.
 *
 * The result string is nul-terminated, though most callers rely on the
 * result length instead.
 */
export function icu_to_uchar(buff_uchar: Arr<Arr<UChar>>, buff: Ptr, nbytes: number): number {
  let len_uchar: number = 0;
  init_icu_converter();
  len_uchar = uchar_length(icu_converter, buff, nbytes | 0);
  buff_uchar[0] = numbers(Uint16Array, len_uchar + 1);
  len_uchar = uchar_convert(icu_converter, buff_uchar[0], len_uchar + 1, buff, nbytes | 0);
  return len_uchar;
}

/**
 * Convert a string of UChars into the database encoding.
 *
 * The source string at buff_uchar is of length len_uchar (it needn't be
 * nul-terminated)
 *
 * If the result length is less than destsize, the NUL-terminated result is
 * stored in dest. Otherwise the contents of dest are undefined.
 */
export function icu_from_uchar(dest: Ptr, destsize: number, buff_uchar: Arr<UChar>, len_uchar: number): number {
  const status = [0];
  let len_result: number = 0;
  init_icu_converter();
  status[0] = U_ZERO_ERROR;
  len_result = ucnv_fromUChars(icu_converter, null, 0, buff_uchar, len_uchar, status);
  if ((status[0] | 0) > U_ZERO_ERROR && (status[0] | 0) !== U_BUFFER_OVERFLOW_ERROR) {
    throw ereport(21, $c, 887, 'icu_from_uchar')(errmsg("%s failed: %s", "ucnv_fromUChars", u_errorName(status[0])));
  }
  if (len_result + 1 > destsize) {
    return len_result;
  }
  status[0] = U_ZERO_ERROR;
  len_result = ucnv_fromUChars(icu_converter, dest, len_result + 1, buff_uchar, len_uchar, status);
  if ((status[0] | 0) > U_ZERO_ERROR || (status[0] | 0) === U_STRING_NOT_TERMINATED_WARNING) {
    throw ereport(21, $c, 899, 'icu_from_uchar')(errmsg("%s failed: %s", "ucnv_fromUChars", u_errorName(status[0])));
  }
  return len_result;
}

export function convert_case_uchar(func: (a0: Arr<UChar>, a1: number, a2: Arr<UChar>, a3: number, a4: Ptr, a5: Arr<UErrorCode>) => number, mylocale: pg_locale_struct, buff_dest: Arr<Arr<UChar>>, buff_source: Arr<UChar>, len_source: number): number {
  const status = [0];
  let len_dest: number = 0;
  len_dest = len_source; // try first with same length
  buff_dest[0] = numbers(Uint16Array, len_dest);
  status[0] = U_ZERO_ERROR;
  len_dest = func(buff_dest[0], len_dest, buff_source, len_source, mylocale.icu.locale, status);
  if ((status[0] | 0) === U_BUFFER_OVERFLOW_ERROR) {
    // try again with adjusted length
    pfree(buff_dest[0]);
    buff_dest[0] = numbers(Uint16Array, len_dest);
    status[0] = U_ZERO_ERROR;
    len_dest = func(buff_dest[0], len_dest, buff_source, len_source, mylocale.icu.locale, status);
  }
  if ((status[0] | 0) > U_ZERO_ERROR) {
    throw ereport(21, $c, 928, 'convert_case_uchar')(errmsg("case conversion failed: %s", u_errorName(status[0])));
  }
  return len_dest;
}

export function icu_convert_case(func: (a0: Arr<UChar>, a1: number, a2: Arr<UChar>, a3: number, a4: Ptr, a5: Arr<UErrorCode>) => number, dest: Ptr, destsize: number, src: Ptr, srclen: number, locale: pg_locale_struct): number {
  let len_uchar: number = 0;
  let len_conv: number = 0;
  const buff_uchar = [null] as Arr<Arr<UChar>>;
  const buff_conv = [null] as Arr<Arr<UChar>>;
  let result_len: number = 0;
  len_uchar = icu_to_uchar(buff_uchar, src, srclen);
  len_conv = convert_case_uchar(func, locale, buff_conv, buff_uchar[0], len_uchar);
  result_len = icu_from_uchar(dest, destsize, buff_conv[0], len_conv);
  pfree(buff_uchar[0]);
  pfree(buff_conv[0]);
  return result_len | 0;
}

export function u_strToTitle_default_BI(dest: Arr<UChar>, destCapacity: number, src: Arr<UChar>, srcLength: number, locale: Ptr, pErrorCode: Arr<UErrorCode>): number {
  return u_strToTitle(dest, destCapacity, src, srcLength, null, locale, pErrorCode);
}

export function u_strFoldCase_default(dest: Arr<UChar>, destCapacity: number, src: Arr<UChar>, srcLength: number, locale: Ptr, pErrorCode: Arr<UErrorCode>): number {
  return u_strFoldCase(dest, destCapacity, src, srcLength, foldcase_options(locale) >>> 0, pErrorCode);
}

/**
 * Return the correct u_strFoldCase() options for the given locale.
 *
 * Unlike the ICU APIs for lowercasing, titlecasing, and uppercasing, case
 * folding does not accept a locale. Instead it just supports a single option
 * relevant to Turkic languages 'az' and 'tr'; check for those languages.
 */
export function foldcase_options(locale: Ptr): number {
  let options: number = U_FOLD_CASE_DEFAULT;
  const status = [U_ZERO_ERROR];
  const lang = newBytes(12);
  uloc_getLanguage(locale, lang, ULOC_LANG_CAPACITY, status);
  if ((status[0] | 0) <= U_ZERO_ERROR && (status[0] | 0) !== U_STRING_NOT_TERMINATED_WARNING) {
    // The option name is confusing, but it causes u_strFoldCase to use
    // the 'T' mappings, which are ignored for U_FOLD_CASE_DEFAULT.
    if (strcmp(lang, $("tr")) === 0 || strcmp(lang, $("az")) === 0) {
      options = U_FOLD_CASE_EXCLUDE_SPECIAL_I;
    }
  }
  return options | 0;
}

/**
 * strncoll_icu
 *
 * Convert the arguments from the database encoding to UChar strings, then
 * call ucol_strcoll().
 *
 * When the database encoding is UTF-8, and ICU supports ucol_strcollUTF8(),
 * caller should call that instead.
 */
export function strncoll_icu_internal(arg1: Ptr, len1: number, arg2: Ptr, len2: number, locale: pg_locale_struct): number {
  const sbuf = numbers(Uint16Array, 512);
  let buf: Arr<UChar> = sbuf;
  let ulen1: number = 0;
  let ulen2: number = 0;
  let bufsize: number = 0;
  let uchar1: Arr<UChar> = null;
  let uchar2: Arr<UChar> = null;
  let result: number = 0;
  // if encoding is UTF8, use more efficient strncoll_icu_utf8
  init_icu_converter();
  ulen1 = uchar_length(icu_converter, arg1, len1 | 0);
  ulen2 = uchar_length(icu_converter, arg2, len2 | 0);
  // ulen1+1 or ulen2+1 doesn't risk overflow, but summing them might
  bufsize = add_size(ulen1 + 1, ulen2 + 1);
  if (bufsize > 512) {
    buf = numbers(Uint16Array, bufsize);
  }
  uchar1 = buf;
  uchar2 = subArr(subArr(buf, ulen1), 1);
  ulen1 = uchar_convert(icu_converter, uchar1, ulen1 + 1, arg1, len1 | 0);
  ulen2 = uchar_convert(icu_converter, uchar2, ulen2 + 1, arg2, len2 | 0);
  result = ucol_strcoll(locale.icu.ucol, uchar1, ulen1, uchar2, ulen2);
  if (!samePtr(buf, sbuf)) {
    pfree(typed(buf, "u16"));
  }
  return result;
}

export function strncoll_icu(arg1: Ptr, len1: number, arg2: Ptr, len2: number, locale: pg_locale_struct): number {
  return strncoll_icu_internal(arg1, signed64(len1), arg2, signed64(len2), locale);
}

export function strcoll_icu(arg1: Ptr, arg2: Ptr, locale: pg_locale_struct): number {
  return strncoll_icu_internal(arg1, -1, arg2, -1, locale);
}

export function strnxfrm_prefix_icu_internal(dest: Ptr, destsize: number, src: Ptr, srclen: number, locale: pg_locale_struct): number {
  const sbuf = numbers(Uint16Array, 512);
  let uchar: Arr<UChar> = sbuf;
  const status = [0];
  let ulen: number = 0;
  let result_bsize: number = 0;
  // if encoding is UTF8, use more efficient strnxfrm_prefix_icu_utf8
  init_icu_converter();
  ulen = uchar_length(icu_converter, src, srclen | 0);
  if (ulen >= 512) {
    uchar = numbers(Uint16Array, ulen + 1);
  }
  ulen = uchar_convert(icu_converter, uchar, ulen + 1, src, srclen | 0);
  const iter = new UCharIterator();
  uiter_setString(iter, uchar, ulen);
  const state_ = new Uint32Array(2);
  state_[0] = state_[1] = 0; // won't need that again
  status[0] = U_ZERO_ERROR;
  result_bsize = ucol_nextSortKeyPart(locale.icu.ucol, iter, state_, dest, destsize | 0, status);
  if ((status[0] | 0) > U_ZERO_ERROR) {
    throw ereport(21, $c, 1103, 'strnxfrm_prefix_icu_internal')(errmsg("sort key generation failed: %s", u_errorName(status[0])));
  }
  if (!samePtr(uchar, sbuf)) {
    pfree(typed(uchar, "u16"));
  }
  return result_bsize;
}

export function strnxfrm_prefix_icu(dest: Ptr, destsize: number, src: Ptr, srclen: number, locale: pg_locale_struct): number {
  return strnxfrm_prefix_icu_internal(dest, destsize, src, signed64(srclen), locale);
}

export function strxfrm_prefix_icu(dest: Ptr, destsize: number, src: Ptr, locale: pg_locale_struct): number {
  return strnxfrm_prefix_icu_internal(dest, destsize, src, -1, locale);
}

export function init_icu_converter(): void {
  let icu_encoding_name: Ptr = null;
  const status = [0];
  let conv: UConverter = null;
  if (icu_converter) {
    return; // already done
  }
  icu_encoding_name = get_encoding_name_for_icu(GetDatabaseEncoding());
  if (icu_encoding_name === null) {
    throw ereport(21, $c, 1139, 'init_icu_converter')(errcode(1088), errmsg("encoding \"%s\" not supported by ICU", pg_encoding_to_char_private(GetDatabaseEncoding())));
  }
  status[0] = U_ZERO_ERROR;
  conv = ucnv_open(icu_encoding_name, status);
  if ((status[0] | 0) > U_ZERO_ERROR) {
    throw ereport(21, $c, 1147, 'init_icu_converter')(errmsg("could not open ICU converter for encoding \"%s\": %s", icu_encoding_name, u_errorName(status[0])));
  }
  icu_converter = conv;
}

/**
 * Find length, in UChars, of given string if converted to UChar string.
 *
 * A length of -1 indicates that the input string is NUL-terminated.
 *
 * Note: given the assumption that the input string fits in MaxAllocSize,
 * the result cannot overflow int32_t.  But callers must be careful about
 * multiplying the result by sizeof(UChar).
 */
export function uchar_length(converter: UConverter, str: Ptr, len: number): number {
  const status = [U_ZERO_ERROR];
  let ulen: number = 0;
  ulen = ucnv_toUChars(converter, null, 0, str, len, status);
  if ((status[0] | 0) > U_ZERO_ERROR && (status[0] | 0) !== U_BUFFER_OVERFLOW_ERROR) {
    throw ereport(21, $c, 1171, 'uchar_length')(errmsg("%s failed: %s", "ucnv_toUChars", u_errorName(status[0])));
  }
  return ulen;
}

/**
 * Convert the given source string into a UChar string, stored in dest, and
 * return the length (in UChars).
 *
 * A srclen of -1 indicates that the input string is NUL-terminated.
 */
export function uchar_convert(converter: UConverter, dest: Arr<UChar>, destlen: number, src: Ptr, srclen: number): number {
  const status = [U_ZERO_ERROR];
  let ulen: number = 0;
  ulen = ucnv_toUChars(converter, dest, destlen, src, srclen, status);
  if ((status[0] | 0) > U_ZERO_ERROR) {
    throw ereport(21, $c, 1191, 'uchar_convert')(errmsg("%s failed: %s", "ucnv_toUChars", u_errorName(status[0])));
  }
  return ulen;
}

/**
 * Parse collation attributes from the given locale string and apply them to
 * the open collator.
 *
 * First, the locale string is canonicalized to an ICU format locale ID such
 * as "und@colStrength=primary;colCaseLevel=yes". Then, it parses and applies
 * the key-value arguments.
 *
 * Starting with ICU version 54, the attributes are processed automatically by
 * ucol_open(), so this is only necessary for emulating this behavior on older
 * versions.
 */
export function icu_set_collation_attributes(collator: UCollator, loc: Ptr, status: Arr<UErrorCode>): void {
  let len: number = 0;
  let icu_locale_id: Ptr = null;
  let lower_str: Ptr = null;
  const str = [null] as Arr<Ptr>;
  let token: Ptr = null;
  // The input locale may be a BCP 47 language tag, e.g.
  // "und-u-kc-ks-level1", which expresses the same attributes in a
  // different form. It will be converted to the equivalent ICU format
  // locale ID, e.g. "und@colcaselevel=yes;colstrength=primary", by
  // uloc_canonicalize().
  status[0] = U_ZERO_ERROR;
  len = uloc_canonicalize(loc, null, 0, status);
  icu_locale_id = palloc(len + 1);
  status[0] = U_ZERO_ERROR;
  len = uloc_canonicalize(loc, icu_locale_id, len + 1, status);
  if ((status[0] | 0) > U_ZERO_ERROR || (status[0] | 0) === U_STRING_NOT_TERMINATED_WARNING) {
    return;
  }
  lower_str = asc_tolower(icu_locale_id, strlen(icu_locale_id));
  pfree(icu_locale_id);
  str[0] = strchr(lower_str, 64 /* '@' */);
  if (str[0] === null) {
    return;
  }
  str[0] = str[0].$add(1);
  while (token = strsep(str, $(";"))) {
    const e: Ptr = strchr(token, 61 /* '=' */);
    if (e) {
      let name: Ptr = null;
      let value: Ptr = null;
      let uattr: UColAttribute = 0;
      let uvalue: UColAttributeValue = 0;
      status[0] = U_ZERO_ERROR;
      e.$m.i8[e.$o] = 0 /* \x0 */;
      name = token;
      value = e.$add(1);
      // See attribute name and value lists in ICU i18n/coll.cpp
      if (strcmp(name, $("colstrength")) === 0) {
        uattr = UCOL_STRENGTH;
      } else if (strcmp(name, $("colbackwards")) === 0) {
        uattr = UCOL_FRENCH_COLLATION;
      } else if (strcmp(name, $("colcaselevel")) === 0) {
        uattr = UCOL_CASE_LEVEL;
      } else if (strcmp(name, $("colcasefirst")) === 0) {
        uattr = UCOL_CASE_FIRST;
      } else if (strcmp(name, $("colalternate")) === 0) {
        uattr = UCOL_ALTERNATE_HANDLING;
      } else if (strcmp(name, $("colnormalization")) === 0) {
        uattr = UCOL_NORMALIZATION_MODE;
      } else if (strcmp(name, $("colnumeric")) === 0) {
        uattr = UCOL_NUMERIC_COLLATION;
      } else {
        // ignore if unknown
        continue;
      }
      if (strcmp(value, $("primary")) === 0) {
        uvalue = UCOL_PRIMARY;
      } else if (strcmp(value, $("secondary")) === 0) {
        uvalue = UCOL_SECONDARY;
      } else if (strcmp(value, $("tertiary")) === 0) {
        uvalue = UCOL_TERTIARY;
      } else if (strcmp(value, $("quaternary")) === 0) {
        uvalue = UCOL_QUATERNARY;
      } else if (strcmp(value, $("identical")) === 0) {
        uvalue = UCOL_IDENTICAL;
      } else if (strcmp(value, $("no")) === 0) {
        uvalue = UCOL_OFF;
      } else if (strcmp(value, $("yes")) === 0) {
        uvalue = UCOL_ON;
      } else if (strcmp(value, $("shifted")) === 0) {
        uvalue = UCOL_SHIFTED;
      } else if (strcmp(value, $("non-ignorable")) === 0) {
        uvalue = UCOL_NON_IGNORABLE;
      } else if (strcmp(value, $("lower")) === 0) {
        uvalue = UCOL_LOWER_FIRST;
      } else if (strcmp(value, $("upper")) === 0) {
        uvalue = UCOL_UPPER_FIRST;
      } else {
        status[0] = U_ILLEGAL_ARGUMENT_ERROR;
        break;
      }
      ucol_setAttribute(collator, uattr, uvalue, status);
    }
  }
  pfree(lower_str);
}

// PostgreSQL locale utilities for builtin provider
//
// Portions Copyright (c) 2002-2026, PostgreSQL Global Development Group
//
// src/backend/utils/adt/pg_locale_builtin.c
import { builtin_validate_locale } from './pg_locale.ts';
import { text_to_cstring } from './varlena.ts';
import { ReleaseSysCache, SearchSysCache1, SysCacheGetAttrNotNull } from '../cache/syscache.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { MyDatabaseId } from '../init/globals.ts';
import { GetDatabaseEncoding } from '../mb/mbutils.ts';
import { MemoryContextStrdup } from '../mmgr/mcxt.ts';
import { unicode_lowercase_simple, unicode_strfold, unicode_strlower, unicode_strtitle, unicode_strupper, unicode_uppercase_simple } from '../../../common/unicode_case.ts';
import { pg_u_isalnum, pg_u_isalpha, pg_u_isdigit, pg_u_isgraph, pg_u_islower, pg_u_isprint, pg_u_ispunct, pg_u_isspace, pg_u_isupper, pg_u_isxdigit, pg_u_prop_cased } from '../../../common/unicode_category.ts';
import { pg_utf_mblen_private } from '../../../common/wchar.ts';
import { Anum_pg_collation_colllocale, DEFAULT_COLLATION_OID } from '../../../include/catalog/pg_collation_d.ts';
import { Anum_pg_database_datlocale } from '../../../include/catalog/pg_database_d.ts';
import { COLLOID, DATABASEOID } from '../../../include/catalog/syscache_ids.ts';
import { utf8_to_unicode } from '../../../include/mb/pg_wchar.inline.ts';
import { ctype_methods, pg_locale_struct } from '../../../include/utils/pg_locale.ts';
import { $, Datum, Layout, Ptr, Struct, elemAt, struct } from '../../../runtime/c.ts';
import { DatumGetPointer, ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { strcmp } from '../../../runtime/libc.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { pg_wchar } from '../../../include/mb/pg_wchar.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';

export class WordBoundaryState extends Struct {
  str: Ptr = null;
  len: number = 0;
  offset: number = 0;
  posix: boolean = false;
  init: boolean = false;
  prev_alnum: boolean = false;
  $copy(s: any): void { this.str = s.str; this.len = s.len; this.offset = s.offset; this.posix = s.posix; this.init = s.init; this.prev_alnum = s.prev_alnum; }
  $clear(): void { this.str = null; this.len = 0; this.offset = 0; this.posix = false; this.init = false; this.prev_alnum = false; }
  static at(p: WordBoundaryState, i: number): WordBoundaryState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["str", 0, "ptr", 0], ["len", 8, "un64", 0], ["offset", 16, "un64", 0], ["posix", 24, "bool", 0], ["init", 25, "bool", 0], ["prev_alnum", 26, "bool", 0]];
}

/** For error reports. */
const $c = 'pg_locale_builtin.c';

/** In UTF-8, pg_wchar is guaranteed to be the code point value. */
export function to_char32(wc: pg_wchar): number {
  return wc;
}

export function to_pg_wchar(c32: number): pg_wchar {
  return c32;
}

/**
 * Simple word boundary iterator that draws boundaries each time the result of
 * pg_u_isalnum() changes.
 */
export function initcap_wbnext(state_: any): number {
  const wbstate: WordBoundaryState = state_;
  while (wbstate.offset < wbstate.len) {
    const ulen: number = pg_utf_mblen_private(wbstate.str.$add(wbstate.offset));
    let u: number = 0;
    let curr_alnum: boolean = false;
    const prev_offset: number = wbstate.offset;
    // invalid UTF8
    if (wbstate.offset + ulen > wbstate.len) {
      wbstate.init = true;
      wbstate.offset = wbstate.len;
      return prev_offset;
    }
    u = utf8_to_unicode(wbstate.str.$add(wbstate.offset));
    curr_alnum = pg_u_isalnum(u, wbstate.posix);
    if (!wbstate.init || curr_alnum !== wbstate.prev_alnum) {
      wbstate.init = true;
      wbstate.offset += ulen;
      wbstate.prev_alnum = curr_alnum;
      return prev_offset;
    }
    wbstate.offset += ulen;
  }
  return wbstate.len;
}

export function strlower_builtin(dest: Ptr, destsize: number, src: Ptr, srclen: number, locale: pg_locale_struct): number {
  return unicode_strlower(dest, destsize, src, srclen, locale.builtin.casemap_full);
}

export function strtitle_builtin(dest: Ptr, destsize: number, src: Ptr, srclen: number, locale: pg_locale_struct): number {
  const wbstate = new WordBoundaryState();
  wbstate.str = src;
  wbstate.len = srclen;
  wbstate.posix = !locale.builtin.casemap_full;
  return unicode_strtitle(dest, destsize, src, srclen, locale.builtin.casemap_full, initcap_wbnext, wbstate);
}

export function strupper_builtin(dest: Ptr, destsize: number, src: Ptr, srclen: number, locale: pg_locale_struct): number {
  return unicode_strupper(dest, destsize, src, srclen, locale.builtin.casemap_full);
}

export function strfold_builtin(dest: Ptr, destsize: number, src: Ptr, srclen: number, locale: pg_locale_struct): number {
  return unicode_strfold(dest, destsize, src, srclen, locale.builtin.casemap_full);
}

export function wc_isdigit_builtin(wc: pg_wchar, locale: pg_locale_struct): boolean {
  return pg_u_isdigit(to_char32(wc), !locale.builtin.casemap_full);
}

export function wc_isalpha_builtin(wc: pg_wchar, locale: pg_locale_struct): boolean {
  return pg_u_isalpha(to_char32(wc));
}

export function wc_isalnum_builtin(wc: pg_wchar, locale: pg_locale_struct): boolean {
  return pg_u_isalnum(to_char32(wc), !locale.builtin.casemap_full);
}

export function wc_isupper_builtin(wc: pg_wchar, locale: pg_locale_struct): boolean {
  return pg_u_isupper(to_char32(wc));
}

export function wc_islower_builtin(wc: pg_wchar, locale: pg_locale_struct): boolean {
  return pg_u_islower(to_char32(wc));
}

export function wc_isgraph_builtin(wc: pg_wchar, locale: pg_locale_struct): boolean {
  return pg_u_isgraph(to_char32(wc));
}

export function wc_isprint_builtin(wc: pg_wchar, locale: pg_locale_struct): boolean {
  return pg_u_isprint(to_char32(wc));
}

export function wc_ispunct_builtin(wc: pg_wchar, locale: pg_locale_struct): boolean {
  return pg_u_ispunct(to_char32(wc), !locale.builtin.casemap_full);
}

export function wc_isspace_builtin(wc: pg_wchar, locale: pg_locale_struct): boolean {
  return pg_u_isspace(to_char32(wc));
}

export function wc_isxdigit_builtin(wc: pg_wchar, locale: pg_locale_struct): boolean {
  return pg_u_isxdigit(to_char32(wc), !locale.builtin.casemap_full);
}

export function wc_iscased_builtin(wc: pg_wchar, locale: pg_locale_struct): boolean {
  return pg_u_prop_cased(to_char32(wc));
}

export function wc_toupper_builtin(wc: pg_wchar, locale: pg_locale_struct): pg_wchar {
  return to_pg_wchar(unicode_uppercase_simple(to_char32(wc)));
}

export function wc_tolower_builtin(wc: pg_wchar, locale: pg_locale_struct): pg_wchar {
  return to_pg_wchar(unicode_lowercase_simple(to_char32(wc)));
}

export const ctype_methods_builtin: ctype_methods = struct(ctype_methods, { strlower: strlower_builtin, strtitle: strtitle_builtin, strupper: strupper_builtin, strfold: strfold_builtin, wc_isdigit: wc_isdigit_builtin, wc_isalpha: wc_isalpha_builtin, wc_isalnum: wc_isalnum_builtin, wc_isupper: wc_isupper_builtin, wc_islower: wc_islower_builtin, wc_isgraph: wc_isgraph_builtin, wc_isprint: wc_isprint_builtin, wc_ispunct: wc_ispunct_builtin, wc_isspace: wc_isspace_builtin, wc_isxdigit: wc_isxdigit_builtin, wc_iscased: wc_iscased_builtin, wc_toupper: wc_toupper_builtin, wc_tolower: wc_tolower_builtin });

export function create_pg_locale_builtin(collid: Oid, context: MemoryContextData): pg_locale_struct {
  let locstr: Ptr = null;
  let result: pg_locale_struct = null;
  if (collid === DEFAULT_COLLATION_OID) {
    let tp: HeapTupleData = null;
    let datum: Datum = 0;
    tp = SearchSysCache1(DATABASEOID, ObjectIdGetDatum(MyDatabaseId));
    if (tp === null) {
      throw elog(21, $c, 250, 'create_pg_locale_builtin')("cache lookup failed for database %u", MyDatabaseId);
    }
    datum = SysCacheGetAttrNotNull(DATABASEOID, tp, Anum_pg_database_datlocale);
    locstr = text_to_cstring(DatumGetPointer(datum));
    ReleaseSysCache(tp);
  } else {
    let tp: HeapTupleData = null;
    let datum: Datum = 0;
    tp = SearchSysCache1(COLLOID, ObjectIdGetDatum(collid));
    if (tp === null) {
      throw elog(21, $c, 263, 'create_pg_locale_builtin')("cache lookup failed for collation %u", collid);
    }
    datum = SysCacheGetAttrNotNull(COLLOID, tp, Anum_pg_collation_colllocale);
    locstr = text_to_cstring(DatumGetPointer(datum));
    ReleaseSysCache(tp);
  }
  builtin_validate_locale(GetDatabaseEncoding(), locstr);
  result = new pg_locale_struct();
  result.builtin.locale = MemoryContextStrdup(context, locstr);
  result.builtin.casemap_full = strcmp(locstr, $("PG_UNICODE_FAST")) === 0;
  result.deterministic = true;
  result.collate_is_c = true;
  result.ctype_is_c = strcmp(locstr, $("C")) === 0;
  if (!result.ctype_is_c) {
    result.ctype = ctype_methods_builtin;
  }
  return result;
}

export function get_collation_actual_version_builtin(collcollate: Ptr): Ptr {
  // The supported locales (C, C.UTF-8, and PG_UNICODE_FAST) are all based
  // on memcmp and are not expected to change, but track the version anyway.
  //
  // Note that the character semantics may change for some locales, but the
  // collation version only tracks changes to sort order.
  if (strcmp(collcollate, $("C")) === 0) {
    return $("1");
  } else if (strcmp(collcollate, $("C.UTF-8")) === 0) {
    return $("1");
  } else if (strcmp(collcollate, $("PG_UNICODE_FAST")) === 0) {
    return $("1");
  } else {
    throw ereport(21, $c, 302, 'get_collation_actual_version_builtin')(errcode(151027844), errmsg("invalid locale name \"%s\" for builtin provider", collcollate));
  }
  return null; // keep compiler quiet
}

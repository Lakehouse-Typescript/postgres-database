// chklocale.c
//   Functions for handling locale-related info
//
//
// Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/port/chklocale.c
import { errmsg } from '../backend/utils/error/elog.ts';
import { PG_BIG5, PG_EUC_CN, PG_EUC_JP, PG_EUC_KR, PG_EUC_TW, PG_GB18030, PG_GBK, PG_ISO_8859_5, PG_ISO_8859_6, PG_ISO_8859_7, PG_ISO_8859_8, PG_JOHAB, PG_KOI8R, PG_KOI8U, PG_LATIN1, PG_LATIN10, PG_LATIN2, PG_LATIN3, PG_LATIN4, PG_LATIN5, PG_LATIN6, PG_LATIN7, PG_LATIN8, PG_LATIN9, PG_SHIFT_JIS_2004, PG_SJIS, PG_SQL_ASCII, PG_UHC, PG_UTF8, PG_WIN1250, PG_WIN1251, PG_WIN1252, PG_WIN1253, PG_WIN1254, PG_WIN1255, PG_WIN1256, PG_WIN1257, PG_WIN1258, PG_WIN866, PG_WIN874 } from '../include/mb/pg_wchar.ts';
import { CODESET, LC_CTYPE, LC_CTYPE_MASK } from '../include/system.ts';
import { pg_strcasecmp } from './pgstrcasecmp.ts';
import { $, Layout, Ptr, Struct, elemAt, structArray } from '../runtime/c.ts';
import { ereport } from '../runtime/error.ts';
import { free, strdup } from '../runtime/libc.ts';
import { freelocale, newlocale, nl_langinfo_l, setlocale } from '../runtime/locale.ts';
import type { pg_enc } from '../include/mb/pg_wchar.ts';
import type { __locale_struct } from '../include/system.ts';

/**
 * This table needs to recognize all the CODESET spellings for supported
 * backend encodings, as well as frontend-only encodings where possible
 * (the latter case is currently only needed for initdb to recognize
 * error situations).  On Windows, we rely on entries for codepage
 * numbers (CPnnn).
 *
 * Note that we search the table with pg_strcasecmp(), so variant
 * capitalizations don't need their own entries.
 */
export class encoding_match extends Struct {
  pg_enc_code: pg_enc = 0;
  system_enc_name: Ptr = null;
  $copy(s: any): void { this.pg_enc_code = s.pg_enc_code; this.system_enc_name = s.system_enc_name; }
  $clear(): void { this.pg_enc_code = 0; this.system_enc_name = null; }
  static at(p: encoding_match, i: number): encoding_match { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["pg_enc_code", 0, "e32", 0], ["system_enc_name", 8, "ptr", 0]];
}

/** For error reports. */
const $c = 'chklocale.c';

// This table needs to recognize all the CODESET spellings for supported
// backend encodings, as well as frontend-only encodings where possible
// (the latter case is currently only needed for initdb to recognize
// error situations).  On Windows, we rely on entries for codepage
// numbers (CPnnn).
//
// Note that we search the table with pg_strcasecmp(), so variant
// capitalizations don't need their own entries.
export const encoding_match_list: encoding_match[] = structArray(encoding_match, 111, [{ pg_enc_code: PG_EUC_JP, system_enc_name: $("EUC-JP") }, { pg_enc_code: PG_EUC_JP, system_enc_name: $("eucJP") }, { pg_enc_code: PG_EUC_JP, system_enc_name: $("IBM-eucJP") }, { pg_enc_code: PG_EUC_JP, system_enc_name: $("sdeckanji") }, { pg_enc_code: PG_EUC_JP, system_enc_name: $("CP20932") }, { pg_enc_code: PG_EUC_CN, system_enc_name: $("EUC-CN") }, { pg_enc_code: PG_EUC_CN, system_enc_name: $("eucCN") }, { pg_enc_code: PG_EUC_CN, system_enc_name: $("IBM-eucCN") }, { pg_enc_code: PG_EUC_CN, system_enc_name: $("GB2312") }, { pg_enc_code: PG_EUC_CN, system_enc_name: $("dechanzi") }, { pg_enc_code: PG_EUC_CN, system_enc_name: $("CP20936") }, { pg_enc_code: PG_EUC_KR, system_enc_name: $("EUC-KR") }, { pg_enc_code: PG_EUC_KR, system_enc_name: $("eucKR") }, { pg_enc_code: PG_EUC_KR, system_enc_name: $("IBM-eucKR") }, { pg_enc_code: PG_EUC_KR, system_enc_name: $("deckorean") }, { pg_enc_code: PG_EUC_KR, system_enc_name: $("5601") }, { pg_enc_code: PG_EUC_KR, system_enc_name: $("CP51949") }, { pg_enc_code: PG_EUC_TW, system_enc_name: $("EUC-TW") }, { pg_enc_code: PG_EUC_TW, system_enc_name: $("eucTW") }, { pg_enc_code: PG_EUC_TW, system_enc_name: $("IBM-eucTW") }, { pg_enc_code: PG_EUC_TW, system_enc_name: $("cns11643") }, { pg_enc_code: PG_UTF8, system_enc_name: $("UTF-8") }, { pg_enc_code: PG_UTF8, system_enc_name: $("utf8") }, { pg_enc_code: PG_UTF8, system_enc_name: $("CP65001") }, { pg_enc_code: PG_LATIN1, system_enc_name: $("ISO-8859-1") }, { pg_enc_code: PG_LATIN1, system_enc_name: $("ISO8859-1") }, { pg_enc_code: PG_LATIN1, system_enc_name: $("iso88591") }, { pg_enc_code: PG_LATIN1, system_enc_name: $("CP28591") }, { pg_enc_code: PG_LATIN2, system_enc_name: $("ISO-8859-2") }, { pg_enc_code: PG_LATIN2, system_enc_name: $("ISO8859-2") }, { pg_enc_code: PG_LATIN2, system_enc_name: $("iso88592") }, { pg_enc_code: PG_LATIN2, system_enc_name: $("CP28592") }, { pg_enc_code: PG_LATIN3, system_enc_name: $("ISO-8859-3") }, { pg_enc_code: PG_LATIN3, system_enc_name: $("ISO8859-3") }, { pg_enc_code: PG_LATIN3, system_enc_name: $("iso88593") }, { pg_enc_code: PG_LATIN3, system_enc_name: $("CP28593") }, { pg_enc_code: PG_LATIN4, system_enc_name: $("ISO-8859-4") }, { pg_enc_code: PG_LATIN4, system_enc_name: $("ISO8859-4") }, { pg_enc_code: PG_LATIN4, system_enc_name: $("iso88594") }, { pg_enc_code: PG_LATIN4, system_enc_name: $("CP28594") }, { pg_enc_code: PG_LATIN5, system_enc_name: $("ISO-8859-9") }, { pg_enc_code: PG_LATIN5, system_enc_name: $("ISO8859-9") }, { pg_enc_code: PG_LATIN5, system_enc_name: $("iso88599") }, { pg_enc_code: PG_LATIN5, system_enc_name: $("CP28599") }, { pg_enc_code: PG_LATIN6, system_enc_name: $("ISO-8859-10") }, { pg_enc_code: PG_LATIN6, system_enc_name: $("ISO8859-10") }, { pg_enc_code: PG_LATIN6, system_enc_name: $("iso885910") }, { pg_enc_code: PG_LATIN7, system_enc_name: $("ISO-8859-13") }, { pg_enc_code: PG_LATIN7, system_enc_name: $("ISO8859-13") }, { pg_enc_code: PG_LATIN7, system_enc_name: $("iso885913") }, { pg_enc_code: PG_LATIN8, system_enc_name: $("ISO-8859-14") }, { pg_enc_code: PG_LATIN8, system_enc_name: $("ISO8859-14") }, { pg_enc_code: PG_LATIN8, system_enc_name: $("iso885914") }, { pg_enc_code: PG_LATIN9, system_enc_name: $("ISO-8859-15") }, { pg_enc_code: PG_LATIN9, system_enc_name: $("ISO8859-15") }, { pg_enc_code: PG_LATIN9, system_enc_name: $("iso885915") }, { pg_enc_code: PG_LATIN9, system_enc_name: $("CP28605") }, { pg_enc_code: PG_LATIN10, system_enc_name: $("ISO-8859-16") }, { pg_enc_code: PG_LATIN10, system_enc_name: $("ISO8859-16") }, { pg_enc_code: PG_LATIN10, system_enc_name: $("iso885916") }, { pg_enc_code: PG_KOI8R, system_enc_name: $("KOI8-R") }, { pg_enc_code: PG_KOI8R, system_enc_name: $("CP20866") }, { pg_enc_code: PG_KOI8U, system_enc_name: $("KOI8-U") }, { pg_enc_code: PG_KOI8U, system_enc_name: $("CP21866") }, { pg_enc_code: PG_WIN866, system_enc_name: $("CP866") }, { pg_enc_code: PG_WIN874, system_enc_name: $("CP874") }, { pg_enc_code: PG_WIN1250, system_enc_name: $("CP1250") }, { pg_enc_code: PG_WIN1251, system_enc_name: $("CP1251") }, { pg_enc_code: PG_WIN1251, system_enc_name: $("ansi-1251") }, { pg_enc_code: PG_WIN1252, system_enc_name: $("CP1252") }, { pg_enc_code: PG_WIN1253, system_enc_name: $("CP1253") }, { pg_enc_code: PG_WIN1254, system_enc_name: $("CP1254") }, { pg_enc_code: PG_WIN1255, system_enc_name: $("CP1255") }, { pg_enc_code: PG_WIN1256, system_enc_name: $("CP1256") }, { pg_enc_code: PG_WIN1257, system_enc_name: $("CP1257") }, { pg_enc_code: PG_WIN1258, system_enc_name: $("CP1258") }, { pg_enc_code: PG_ISO_8859_5, system_enc_name: $("ISO-8859-5") }, { pg_enc_code: PG_ISO_8859_5, system_enc_name: $("ISO8859-5") }, { pg_enc_code: PG_ISO_8859_5, system_enc_name: $("iso88595") }, { pg_enc_code: PG_ISO_8859_5, system_enc_name: $("CP28595") }, { pg_enc_code: PG_ISO_8859_6, system_enc_name: $("ISO-8859-6") }, { pg_enc_code: PG_ISO_8859_6, system_enc_name: $("ISO8859-6") }, { pg_enc_code: PG_ISO_8859_6, system_enc_name: $("iso88596") }, { pg_enc_code: PG_ISO_8859_6, system_enc_name: $("CP28596") }, { pg_enc_code: PG_ISO_8859_7, system_enc_name: $("ISO-8859-7") }, { pg_enc_code: PG_ISO_8859_7, system_enc_name: $("ISO8859-7") }, { pg_enc_code: PG_ISO_8859_7, system_enc_name: $("iso88597") }, { pg_enc_code: PG_ISO_8859_7, system_enc_name: $("CP28597") }, { pg_enc_code: PG_ISO_8859_8, system_enc_name: $("ISO-8859-8") }, { pg_enc_code: PG_ISO_8859_8, system_enc_name: $("ISO8859-8") }, { pg_enc_code: PG_ISO_8859_8, system_enc_name: $("iso88598") }, { pg_enc_code: PG_ISO_8859_8, system_enc_name: $("CP28598") }, { pg_enc_code: PG_SJIS, system_enc_name: $("SJIS") }, { pg_enc_code: PG_SJIS, system_enc_name: $("PCK") }, { pg_enc_code: PG_SJIS, system_enc_name: $("CP932") }, { pg_enc_code: PG_SJIS, system_enc_name: $("SHIFT_JIS") }, { pg_enc_code: PG_BIG5, system_enc_name: $("BIG5") }, { pg_enc_code: PG_BIG5, system_enc_name: $("BIG5HKSCS") }, { pg_enc_code: PG_BIG5, system_enc_name: $("Big5-HKSCS") }, { pg_enc_code: PG_BIG5, system_enc_name: $("CP950") }, { pg_enc_code: PG_GBK, system_enc_name: $("GBK") }, { pg_enc_code: PG_GBK, system_enc_name: $("CP936") }, { pg_enc_code: PG_UHC, system_enc_name: $("UHC") }, { pg_enc_code: PG_UHC, system_enc_name: $("CP949") }, { pg_enc_code: PG_JOHAB, system_enc_name: $("JOHAB") }, { pg_enc_code: PG_JOHAB, system_enc_name: $("CP1361") }, { pg_enc_code: PG_GB18030, system_enc_name: $("GB18030") }, { pg_enc_code: PG_GB18030, system_enc_name: $("CP54936") }, { pg_enc_code: PG_SHIFT_JIS_2004, system_enc_name: $("SJIS_2004") }, { pg_enc_code: PG_SQL_ASCII, system_enc_name: $("US-ASCII") }, { pg_enc_code: PG_SQL_ASCII, system_enc_name: null }]);

// No codepage for EUC-TW ?

// end marker

// WIN32

/**
 * Given a setting for LC_CTYPE, return the Postgres ID of the associated
 * encoding, if we can determine it.  Return -1 if we can't determine it.
 *
 * Pass in NULL to get the encoding for the current locale setting.
 * Pass "" to get the encoding selected by the server's environment.
 *
 * If the result is PG_SQL_ASCII, callers should treat it as being compatible
 * with any desired encoding.
 *
 * If running in the backend and write_message is false, this function must
 * cope with the possibility that elog() and palloc() are not yet usable.
 */
export function pg_get_encoding_from_locale(ctype: Ptr, write_message: boolean): number {
  let sys: Ptr = null;
  let i: number = 0;
  let loc: __locale_struct = null;
  // Get the CODESET property, and also LC_CTYPE if not passed in
  if (ctype === null) {
    ctype = setlocale(LC_CTYPE, null);
  }
  // If locale is C or POSIX, we can allow all encodings
  if (pg_strcasecmp(ctype, $("C")) === 0 || pg_strcasecmp(ctype, $("POSIX")) === 0) {
    return PG_SQL_ASCII;
  }
  loc = newlocale(LC_CTYPE_MASK, ctype, null);
  if (loc === null) {
    return -1; // bogus ctype passed in?
  }
  sys = nl_langinfo_l(CODESET, loc);
  if (sys) {
    sys = strdup(sys);
  }
  freelocale(loc);
  if (sys === null) {
    return -1; // out of memory; unlikely
  }
  // Check the table
  for (i = 0; encoding_match_list[i].system_enc_name; i++) {
    if (pg_strcasecmp(sys, encoding_match_list[i].system_enc_name) === 0) {
      free(sys);
      return encoding_match_list[i].pg_enc_code | 0;
    }
  }
  // Special-case kluges for particular platforms go here
  // We print a warning if we got a CODESET string but couldn't recognize
  // it.  This means we need another entry in the table.
  if (write_message) {
    ereport(19, $c, 375, 'pg_get_encoding_from_locale')?.(errmsg("could not determine encoding for locale \"%s\": codeset is \"%s\"", ctype, sys));
  }
  free(sys);
  return -1;
}

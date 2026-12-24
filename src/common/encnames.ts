// encnames.c
//   Encoding names and routines for working with them.
//
// Portions Copyright (c) 2001-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/common/encnames.c
import { PG_BIG5, PG_EUC_CN, PG_EUC_JIS_2004, PG_EUC_JP, PG_EUC_KR, PG_EUC_TW, PG_GB18030, PG_GBK, PG_ISO_8859_5, PG_ISO_8859_6, PG_ISO_8859_7, PG_ISO_8859_8, PG_JOHAB, PG_KOI8R, PG_KOI8U, PG_LATIN1, PG_LATIN10, PG_LATIN2, PG_LATIN3, PG_LATIN4, PG_LATIN5, PG_LATIN6, PG_LATIN7, PG_LATIN8, PG_LATIN9, PG_SHIFT_JIS_2004, PG_SJIS, PG_SQL_ASCII, PG_UHC, PG_UNUSED_1, PG_UTF8, PG_WIN1250, PG_WIN1251, PG_WIN1252, PG_WIN1253, PG_WIN1254, PG_WIN1255, PG_WIN1256, PG_WIN1257, PG_WIN1258, PG_WIN866, PG_WIN874, _PG_LAST_ENCODING_, pg_enc2name } from '../include/mb/pg_wchar.ts';
import { NAMEDATALEN } from '../include/pg_config_manual.ts';
import { _ISalnum } from '../include/system.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, elemAt, firstOf, indexOf, memOf, newBytes, offOf, ptrOrder, ptrTo, shr64, structArray, toInt8 } from '../runtime/c.ts';
import { __ctype_b_loc, strcmp, strlen } from '../runtime/libc.ts';
import type { pg_enc } from '../include/mb/pg_wchar.ts';

/**
 * All encoding names, sorted:     *** A L P H A B E T I C ***
 *
 * All names must be without irrelevant chars, search routines use
 * isalnum() chars only. It means ISO-8859-1, iso_8859-1 and Iso8859_1
 * are always converted to 'iso88591'. All must be lower case.
 *
 * The table doesn't contain 'cs' aliases (like csISOLatin1). It's needed?
 *
 * Karel Zak, Aug 2001
 */
export class pg_encname extends Struct {
  name: Ptr = null;
  encoding: pg_enc = 0;
  $copy(s: any): void { this.name = s.name; this.encoding = s.encoding; }
  $clear(): void { this.name = null; this.encoding = 0; }
  static at(p: pg_encname, i: number): pg_encname { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["name", 0, "ptr", 0], ["encoding", 8, "e32", 0]];
}

// All encoding names, sorted:     *** A L P H A B E T I C ***
//
// All names must be without irrelevant chars, search routines use
// isalnum() chars only. It means ISO-8859-1, iso_8859-1 and Iso8859_1
// are always converted to 'iso88591'. All must be lower case.
//
// The table doesn't contain 'cs' aliases (like csISOLatin1). It's needed?
//
// Karel Zak, Aug 2001
export const pg_encname_tbl: pg_encname[] = structArray(pg_encname, 80, [{ name: $("abc"), encoding: PG_WIN1258 }, { name: $("alt"), encoding: PG_WIN866 }, { name: $("big5"), encoding: PG_BIG5 }, { name: $("euccn"), encoding: PG_EUC_CN }, { name: $("eucjis2004"), encoding: PG_EUC_JIS_2004 }, { name: $("eucjp"), encoding: PG_EUC_JP }, { name: $("euckr"), encoding: PG_EUC_KR }, { name: $("euctw"), encoding: PG_EUC_TW }, { name: $("gb18030"), encoding: PG_GB18030 }, { name: $("gbk"), encoding: PG_GBK }, { name: $("iso88591"), encoding: PG_LATIN1 }, { name: $("iso885910"), encoding: PG_LATIN6 }, { name: $("iso885913"), encoding: PG_LATIN7 }, { name: $("iso885914"), encoding: PG_LATIN8 }, { name: $("iso885915"), encoding: PG_LATIN9 }, { name: $("iso885916"), encoding: PG_LATIN10 }, { name: $("iso88592"), encoding: PG_LATIN2 }, { name: $("iso88593"), encoding: PG_LATIN3 }, { name: $("iso88594"), encoding: PG_LATIN4 }, { name: $("iso88595"), encoding: PG_ISO_8859_5 }, { name: $("iso88596"), encoding: PG_ISO_8859_6 }, { name: $("iso88597"), encoding: PG_ISO_8859_7 }, { name: $("iso88598"), encoding: PG_ISO_8859_8 }, { name: $("iso88599"), encoding: PG_LATIN5 }, { name: $("johab"), encoding: PG_JOHAB }, { name: $("koi8"), encoding: PG_KOI8R }, { name: $("koi8r"), encoding: PG_KOI8R }, { name: $("koi8u"), encoding: PG_KOI8U }, { name: $("latin1"), encoding: PG_LATIN1 }, { name: $("latin10"), encoding: PG_LATIN10 }, { name: $("latin2"), encoding: PG_LATIN2 }, { name: $("latin3"), encoding: PG_LATIN3 }, { name: $("latin4"), encoding: PG_LATIN4 }, { name: $("latin5"), encoding: PG_LATIN5 }, { name: $("latin6"), encoding: PG_LATIN6 }, { name: $("latin7"), encoding: PG_LATIN7 }, { name: $("latin8"), encoding: PG_LATIN8 }, { name: $("latin9"), encoding: PG_LATIN9 }, { name: $("mskanji"), encoding: PG_SJIS }, { name: $("shiftjis"), encoding: PG_SJIS }, { name: $("shiftjis2004"), encoding: PG_SHIFT_JIS_2004 }, { name: $("sjis"), encoding: PG_SJIS }, { name: $("sqlascii"), encoding: PG_SQL_ASCII }, { name: $("tcvn"), encoding: PG_WIN1258 }, { name: $("tcvn5712"), encoding: PG_WIN1258 }, { name: $("uhc"), encoding: PG_UHC }, { name: $("unicode"), encoding: PG_UTF8 }, { name: $("utf8"), encoding: PG_UTF8 }, { name: $("vscii"), encoding: PG_WIN1258 }, { name: $("win"), encoding: PG_WIN1251 }, { name: $("win1250"), encoding: PG_WIN1250 }, { name: $("win1251"), encoding: PG_WIN1251 }, { name: $("win1252"), encoding: PG_WIN1252 }, { name: $("win1253"), encoding: PG_WIN1253 }, { name: $("win1254"), encoding: PG_WIN1254 }, { name: $("win1255"), encoding: PG_WIN1255 }, { name: $("win1256"), encoding: PG_WIN1256 }, { name: $("win1257"), encoding: PG_WIN1257 }, { name: $("win1258"), encoding: PG_WIN1258 }, { name: $("win866"), encoding: PG_WIN866 }, { name: $("win874"), encoding: PG_WIN874 }, { name: $("win932"), encoding: PG_SJIS }, { name: $("win936"), encoding: PG_GBK }, { name: $("win949"), encoding: PG_UHC }, { name: $("win950"), encoding: PG_BIG5 }, { name: $("windows1250"), encoding: PG_WIN1250 }, { name: $("windows1251"), encoding: PG_WIN1251 }, { name: $("windows1252"), encoding: PG_WIN1252 }, { name: $("windows1253"), encoding: PG_WIN1253 }, { name: $("windows1254"), encoding: PG_WIN1254 }, { name: $("windows1255"), encoding: PG_WIN1255 }, { name: $("windows1256"), encoding: PG_WIN1256 }, { name: $("windows1257"), encoding: PG_WIN1257 }, { name: $("windows1258"), encoding: PG_WIN1258 }, { name: $("windows866"), encoding: PG_WIN866 }, { name: $("windows874"), encoding: PG_WIN874 }, { name: $("windows932"), encoding: PG_SJIS }, { name: $("windows936"), encoding: PG_GBK }, { name: $("windows949"), encoding: PG_UHC }, { name: $("windows950"), encoding: PG_BIG5 }]);

// alias for WIN1258
// IBM866
// Big5; Chinese for Taiwan multibyte set
// EUC-CN; Extended Unix Code for simplified
// Chinese
// EUC-JIS-2004; Extended UNIX Code fixed
// Width for Japanese, standard JIS X 0213
// EUC-JP; Extended UNIX Code fixed Width for
// Japanese, standard OSF
// EUC-KR; Extended Unix Code for Korean
// precomposed (Wansung) encoding, standard KS
// X 1001
// EUC-TW; Extended Unix Code for
//
// traditional Chinese
// GB18030;GB18030
// GBK; Chinese Windows CodePage 936
// simplified Chinese
// ISO-8859-1; RFC1345,KXS2
// ISO-8859-10; RFC1345,KXS2
// ISO-8859-13; RFC1345,KXS2
// ISO-8859-14; RFC1345,KXS2
// ISO-8859-15; RFC1345,KXS2
// ISO-8859-16; RFC1345,KXS2
// ISO-8859-2; RFC1345,KXS2
// ISO-8859-3; RFC1345,KXS2
// ISO-8859-4; RFC1345,KXS2
// ISO-8859-5; RFC1345,KXS2
// ISO-8859-6; RFC1345,KXS2
// ISO-8859-7; RFC1345,KXS2
// ISO-8859-8; RFC1345,KXS2
// ISO-8859-9; RFC1345,KXS2
// JOHAB; Korean combining (Johab) encoding,
// standard KS X 1001 annex 3
// _dirty_ alias for KOI8-R (backward
// compatibility)
// KOI8-R; RFC1489
// KOI8-U; RFC2319
// alias for ISO-8859-1
// alias for ISO-8859-16
// alias for ISO-8859-2
// alias for ISO-8859-3
// alias for ISO-8859-4
// alias for ISO-8859-9
// alias for ISO-8859-10
// alias for ISO-8859-13
// alias for ISO-8859-14
// alias for ISO-8859-15
// alias for Shift_JIS
// Shift_JIS; JIS X 0202-1991
// SHIFT-JIS-2004; Shift JIS for Japanese,
// standard JIS X 0213
// alias for Shift_JIS
// alias for WIN1258
// alias for WIN1258
// UHC; Unified Hangul Code, Microsoft Windows
// CodePage 949; superset of EUC-KR covering
// all 11,172 precomposed Hangul syllables
// alias for UTF8
// alias for UTF8
// alias for WIN1258
// _dirty_ alias for windows-1251 (backward
// compatibility)
// alias for Windows-1250
// alias for Windows-1251
// alias for Windows-1252
// alias for Windows-1253
// alias for Windows-1254
// alias for Windows-1255
// alias for Windows-1256
// alias for Windows-1257
// alias for Windows-1258
// IBM866
// alias for Windows-874
// alias for Shift_JIS
// alias for GBK
// alias for UHC
// alias for BIG5
// Windows-1251; Microsoft
// Windows-1251; Microsoft
// Windows-1252; Microsoft
// Windows-1253; Microsoft
// Windows-1254; Microsoft
// Windows-1255; Microsoft
// Windows-1256; Microsoft
// Windows-1257; Microsoft
// Windows-1258; Microsoft
// IBM866
// Windows-874; Microsoft
// alias for Shift_JIS
// alias for GBK
// alias for UHC
// alias for BIG5
// These are "official" encoding names.
export const pg_enc2name_tbl: pg_enc2name[] = structArray(pg_enc2name, 42, [{ name: $("SQL_ASCII"), encoding: PG_SQL_ASCII }, { name: $("EUC_JP"), encoding: PG_EUC_JP }, { name: $("EUC_CN"), encoding: PG_EUC_CN }, { name: $("EUC_KR"), encoding: PG_EUC_KR }, { name: $("EUC_TW"), encoding: PG_EUC_TW }, { name: $("EUC_JIS_2004"), encoding: PG_EUC_JIS_2004 }, { name: $("UTF8"), encoding: PG_UTF8 }, {}, { name: $("LATIN1"), encoding: PG_LATIN1 }, { name: $("LATIN2"), encoding: PG_LATIN2 }, { name: $("LATIN3"), encoding: PG_LATIN3 }, { name: $("LATIN4"), encoding: PG_LATIN4 }, { name: $("LATIN5"), encoding: PG_LATIN5 }, { name: $("LATIN6"), encoding: PG_LATIN6 }, { name: $("LATIN7"), encoding: PG_LATIN7 }, { name: $("LATIN8"), encoding: PG_LATIN8 }, { name: $("LATIN9"), encoding: PG_LATIN9 }, { name: $("LATIN10"), encoding: PG_LATIN10 }, { name: $("WIN1256"), encoding: PG_WIN1256 }, { name: $("WIN1258"), encoding: PG_WIN1258 }, { name: $("WIN866"), encoding: PG_WIN866 }, { name: $("WIN874"), encoding: PG_WIN874 }, { name: $("KOI8R"), encoding: PG_KOI8R }, { name: $("WIN1251"), encoding: PG_WIN1251 }, { name: $("WIN1252"), encoding: PG_WIN1252 }, { name: $("ISO_8859_5"), encoding: PG_ISO_8859_5 }, { name: $("ISO_8859_6"), encoding: PG_ISO_8859_6 }, { name: $("ISO_8859_7"), encoding: PG_ISO_8859_7 }, { name: $("ISO_8859_8"), encoding: PG_ISO_8859_8 }, { name: $("WIN1250"), encoding: PG_WIN1250 }, { name: $("WIN1253"), encoding: PG_WIN1253 }, { name: $("WIN1254"), encoding: PG_WIN1254 }, { name: $("WIN1255"), encoding: PG_WIN1255 }, { name: $("WIN1257"), encoding: PG_WIN1257 }, { name: $("KOI8U"), encoding: PG_KOI8U }, { name: $("SJIS"), encoding: PG_SJIS }, { name: $("BIG5"), encoding: PG_BIG5 }, { name: $("GBK"), encoding: PG_GBK }, { name: $("UHC"), encoding: PG_UHC }, { name: $("GB18030"), encoding: PG_GB18030 }, { name: $("JOHAB"), encoding: PG_JOHAB }, { name: $("SHIFT_JIS_2004"), encoding: PG_SHIFT_JIS_2004 }]);

// These are encoding names for gettext.
export const pg_enc2gettext_tbl: Arr<Ptr> = [$("US-ASCII"), $("EUC-JP"), $("EUC-CN"), $("EUC-KR"), $("EUC-TW"), $("EUC-JP"), $("UTF-8"), null, $("LATIN1"), $("LATIN2"), $("LATIN3"), $("LATIN4"), $("LATIN5"), $("LATIN6"), $("LATIN7"), $("LATIN8"), $("LATIN-9"), $("LATIN10"), $("CP1256"), $("CP1258"), $("CP866"), $("CP874"), $("KOI8-R"), $("CP1251"), $("CP1252"), $("ISO-8859-5"), $("ISO_8859-6"), $("ISO-8859-7"), $("ISO-8859-8"), $("CP1250"), $("CP1253"), $("CP1254"), $("CP1255"), $("CP1257"), $("KOI8-U"), $("SHIFT-JIS"), $("BIG5"), $("GBK"), $("UHC"), $("GB18030"), $("JOHAB"), $("SHIFT_JISX0213")];

// Table of encoding names for ICU (currently covers backend encodings only)
//
// Reference: <https://ssl.icu-project.org/icu-bin/convexp>
//
// NULL entries are not supported by ICU, or their mapping is unclear.
export const pg_enc2icu_tbl: Arr<Ptr> = [null, $("EUC-JP"), $("EUC-CN"), $("EUC-KR"), $("EUC-TW"), null, $("UTF-8"), null, $("ISO-8859-1"), $("ISO-8859-2"), $("ISO-8859-3"), $("ISO-8859-4"), $("ISO-8859-9"), $("ISO-8859-10"), $("ISO-8859-13"), $("ISO-8859-14"), $("ISO-8859-15"), null, $("CP1256"), $("CP1258"), $("CP866"), null, $("KOI8-R"), $("CP1251"), $("CP1252"), $("ISO-8859-5"), $("ISO-8859-6"), $("ISO-8859-7"), $("ISO-8859-8"), $("CP1250"), $("CP1253"), $("CP1254"), $("CP1255"), $("CP1257"), $("KOI8-U")];

/** Is this encoding supported by ICU? */
export function is_encoding_supported_by_icu(encoding: number): boolean {
  if (!(encoding >= 0 && encoding <= PG_KOI8U && encoding !== PG_UNUSED_1)) {
    return false;
  }
  return pg_enc2icu_tbl[encoding] !== null;
}

/** Returns ICU's name for encoding, or NULL if not supported */
export function get_encoding_name_for_icu(encoding: number): Ptr {
  if (!(encoding >= 0 && encoding <= PG_KOI8U && encoding !== PG_UNUSED_1)) {
    return null;
  }
  return pg_enc2icu_tbl[encoding];
}

/** Encoding checks, for error returns -1 else encoding id */
export function pg_valid_client_encoding(name: Ptr): number {
  let enc: number = 0;
  if ((enc = pg_char_to_encoding_private(name)) < 0) {
    return -1;
  }
  if (!(enc >= 0 && enc < _PG_LAST_ENCODING_ && enc !== PG_UNUSED_1)) {
    return -1;
  }
  return enc;
}

export function pg_valid_server_encoding_private(name: Ptr): number {
  let enc: number = 0;
  if ((enc = pg_char_to_encoding_private(name)) < 0) {
    return -1;
  }
  if (!(enc >= 0 && enc <= PG_KOI8U && enc !== PG_UNUSED_1)) {
    return -1;
  }
  return enc;
}

export function pg_valid_server_encoding_id_private(encoding: number): number {
  return +(encoding >= 0 && encoding <= PG_KOI8U && encoding !== PG_UNUSED_1);
}

/**
 * Remove irrelevant chars from encoding name, store at *newkey
 *
 * (Caller's responsibility to provide a large enough buffer)
 */
export function clean_encoding_name(key: Ptr, newkey: Ptr): Ptr {
  let p$: Mem = null, p = 0;
  let np$: Mem = null, np = 0;
  for (p$ = memOf(key), p = offOf(key), np$ = memOf(newkey), np = offOf(newkey); p$.i8[p] !== 0 /* \x0 */; ptrTo(p$, p++)) {
    if (__ctype_b_loc()[0][p$.i8[p] & 0xff] & _ISalnum) {
      if (p$.i8[p] >= 65 /* 'A' */ && p$.i8[p] <= 90 /* 'Z' */) {
        np$.i8[np++] = toInt8(p$.i8[p] + 97 /* 'a' */ - 65 /* 'A' */);
      } else {
        np$.i8[np++] = p$.i8[p];
      }
    }
  }
  np$.i8[np] = 0 /* \x0 */;
  return newkey;
}

/**
 * Search encoding by encoding name
 *
 * Returns encoding ID, or -1 if not recognized
 */
export function pg_char_to_encoding_private(name: Ptr): number {
  const nel: number = 80;
  let base: pg_encname = firstOf(pg_encname_tbl);
  let last: pg_encname = pg_encname.at(pg_encname.at(base, nel), -1);
  let position: pg_encname = null;
  let result: number = 0;
  let key: Ptr = null;
  if (name === null || name.$m.i8[name.$o] === 0 /* \x0 */) {
    return -1;
  }
  if (strlen(name) >= NAMEDATALEN) {
    return -1; // it's certainly not in the table
  }
  const buff = newBytes(64);
  key = clean_encoding_name(name, buff);
  while (ptrOrder(last, base) >= 0) {
    position = pg_encname.at(base, shr64(indexOf(last) - indexOf(base), 1));
    result = key.$m.i8[key.$o] - position.name.$i8(0);
    if (result === 0) {
      result = strcmp(key, position.name);
      if (result === 0) {
        return position.encoding | 0;
      }
    }
    if (result < 0) {
      last = pg_encname.at(position, -1);
    } else {
      base = pg_encname.at(position, 1);
    }
  }
  return -1;
}

export function pg_encoding_to_char_private(encoding: number): Ptr {
  if (encoding >= 0 && encoding < _PG_LAST_ENCODING_ && encoding !== PG_UNUSED_1) {
    const p: pg_enc2name = pg_enc2name_tbl[encoding];
    return p.name;
  }
  return $("");
}

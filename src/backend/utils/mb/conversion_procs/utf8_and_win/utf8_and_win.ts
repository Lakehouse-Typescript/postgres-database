//   WIN <--> UTF8
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/utils/mb/conversion_procs/utf8_and_win/utf8_and_win.c
import { errcode, errmsg } from '../../../error/elog.ts';
import { win1250_from_unicode_tree } from '../../Unicode/utf8_to_win1250.inline.ts';
import { win1251_from_unicode_tree } from '../../Unicode/utf8_to_win1251.inline.ts';
import { win1252_from_unicode_tree } from '../../Unicode/utf8_to_win1252.inline.ts';
import { win1253_from_unicode_tree } from '../../Unicode/utf8_to_win1253.inline.ts';
import { win1254_from_unicode_tree } from '../../Unicode/utf8_to_win1254.inline.ts';
import { win1255_from_unicode_tree } from '../../Unicode/utf8_to_win1255.inline.ts';
import { win1256_from_unicode_tree } from '../../Unicode/utf8_to_win1256.inline.ts';
import { win1257_from_unicode_tree } from '../../Unicode/utf8_to_win1257.inline.ts';
import { win1258_from_unicode_tree } from '../../Unicode/utf8_to_win1258.inline.ts';
import { win866_from_unicode_tree } from '../../Unicode/utf8_to_win866.inline.ts';
import { win874_from_unicode_tree } from '../../Unicode/utf8_to_win874.inline.ts';
import { win1250_to_unicode_tree } from '../../Unicode/win1250_to_utf8.inline.ts';
import { win1251_to_unicode_tree } from '../../Unicode/win1251_to_utf8.inline.ts';
import { win1252_to_unicode_tree } from '../../Unicode/win1252_to_utf8.inline.ts';
import { win1253_to_unicode_tree } from '../../Unicode/win1253_to_utf8.inline.ts';
import { win1254_to_unicode_tree } from '../../Unicode/win1254_to_utf8.inline.ts';
import { win1255_to_unicode_tree } from '../../Unicode/win1255_to_utf8.inline.ts';
import { win1256_to_unicode_tree } from '../../Unicode/win1256_to_utf8.inline.ts';
import { win1257_to_unicode_tree } from '../../Unicode/win1257_to_utf8.inline.ts';
import { win1258_to_unicode_tree } from '../../Unicode/win1258_to_utf8.inline.ts';
import { win866_to_unicode_tree } from '../../Unicode/win866_to_utf8.inline.ts';
import { win874_to_unicode_tree } from '../../Unicode/win874_to_utf8.inline.ts';
import { LocalToUtf, UtfToLocal } from '../../conv.ts';
import { check_encoding_conversion_args } from '../../mbutils.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../../../../include/fmgr.ts';
import { PG_UTF8, PG_WIN1250, PG_WIN1251, PG_WIN1252, PG_WIN1253, PG_WIN1254, PG_WIN1255, PG_WIN1256, PG_WIN1257, PG_WIN1258, PG_WIN866, PG_WIN874 } from '../../../../../include/mb/pg_wchar.ts';
import { $, Datum, Layout, Ptr, Struct, charArray, elemAt, struct, structArray } from '../../../../../runtime/c.ts';
import { DatumGetBool, DatumGetCString, DatumGetInt32, Int32GetDatum } from '../../../../../runtime/datum.ts';
import { ereport } from '../../../../../runtime/error.ts';
import type { FunctionCallInfoBaseData } from '../../../../../include/fmgr.ts';
import type { pg_enc, pg_mb_radix_tree } from '../../../../../include/mb/pg_wchar.ts';

export class pg_conv_map extends Struct {
  encoding: pg_enc = 0;
  /** to UTF8 map name */
  map1: pg_mb_radix_tree = null;
  /** from UTF8 map name */
  map2: pg_mb_radix_tree = null;
  $copy(s: any): void { this.encoding = s.encoding; this.map1 = s.map1; this.map2 = s.map2; }
  $clear(): void { this.encoding = 0; this.map1 = null; this.map2 = null; }
  static at(p: pg_conv_map, i: number): pg_conv_map { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["encoding", 0, "e32", 0], ["map1", 8, "ptr", 0], ["map2", 16, "ptr", 0]];
}

/** For error reports. */
const $c = 'utf8_and_win.c';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: $("utf8_and_win"), version: $("19.0") });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

let pg_finfo_win_to_utf8$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_win_to_utf8(): Pg_finfo_record {
  return pg_finfo_win_to_utf8$my_finfo;
}

let pg_finfo_utf8_to_win$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_utf8_to_win(): Pg_finfo_record {
  return pg_finfo_utf8_to_win$my_finfo;
}

// conv_proc(
//   INTEGER,  -- source encoding id
//   INTEGER,  -- destination encoding id
//   CSTRING,  -- source string (null terminated C string)
//   CSTRING,  -- destination string (null terminated C string)
//   INTEGER,  -- source string length
//   BOOL    -- if true, don't throw an error if conversion fails
// ) returns INTEGER;
//
// Returns the number of bytes successfully converted.
// to UTF8 map name
// from UTF8 map name
export const maps: pg_conv_map[] = structArray(pg_conv_map, 11, [{ encoding: PG_WIN866, map1: win866_to_unicode_tree, map2: win866_from_unicode_tree }, { encoding: PG_WIN874, map1: win874_to_unicode_tree, map2: win874_from_unicode_tree }, { encoding: PG_WIN1250, map1: win1250_to_unicode_tree, map2: win1250_from_unicode_tree }, { encoding: PG_WIN1251, map1: win1251_to_unicode_tree, map2: win1251_from_unicode_tree }, { encoding: PG_WIN1252, map1: win1252_to_unicode_tree, map2: win1252_from_unicode_tree }, { encoding: PG_WIN1253, map1: win1253_to_unicode_tree, map2: win1253_from_unicode_tree }, { encoding: PG_WIN1254, map1: win1254_to_unicode_tree, map2: win1254_from_unicode_tree }, { encoding: PG_WIN1255, map1: win1255_to_unicode_tree, map2: win1255_from_unicode_tree }, { encoding: PG_WIN1256, map1: win1256_to_unicode_tree, map2: win1256_from_unicode_tree }, { encoding: PG_WIN1257, map1: win1257_to_unicode_tree, map2: win1257_from_unicode_tree }, { encoding: PG_WIN1258, map1: win1258_to_unicode_tree, map2: win1258_from_unicode_tree }]);

export function win_to_utf8(fcinfo: FunctionCallInfoBaseData): Datum {
  const encoding: number = DatumGetInt32(fcinfo.args[0].value);
  const src: Ptr = DatumGetCString(fcinfo.args[2].value);
  const dest: Ptr = DatumGetCString(fcinfo.args[3].value);
  const len: number = DatumGetInt32(fcinfo.args[4].value);
  const noError: boolean = DatumGetBool(fcinfo.args[5].value);
  let i: number = 0;
  check_encoding_conversion_args(DatumGetInt32(fcinfo.args[0].value), DatumGetInt32(fcinfo.args[1].value), DatumGetInt32(fcinfo.args[4].value), -1, PG_UTF8);
  for (i = 0; i < 11; i++) {
    if (encoding >>> 0 === maps[i].encoding) {
      let converted: number = 0;
      converted = LocalToUtf(src, len, dest, maps[i].map1, null, 0, null, encoding, noError);
      return Int32GetDatum(converted);
    }
  }
  throw ereport(21, $c, 111, 'win_to_utf8')(errcode(2600), errmsg("unexpected encoding ID %d for WIN character sets", encoding));
  return Int32GetDatum(0);
}

export function utf8_to_win(fcinfo: FunctionCallInfoBaseData): Datum {
  const encoding: number = DatumGetInt32(fcinfo.args[1].value);
  const src: Ptr = DatumGetCString(fcinfo.args[2].value);
  const dest: Ptr = DatumGetCString(fcinfo.args[3].value);
  const len: number = DatumGetInt32(fcinfo.args[4].value);
  const noError: boolean = DatumGetBool(fcinfo.args[5].value);
  let i: number = 0;
  check_encoding_conversion_args(DatumGetInt32(fcinfo.args[0].value), DatumGetInt32(fcinfo.args[1].value), DatumGetInt32(fcinfo.args[4].value), PG_UTF8, -1);
  for (i = 0; i < 11; i++) {
    if (encoding >>> 0 === maps[i].encoding) {
      let converted: number = 0;
      converted = UtfToLocal(src, len, dest, maps[i].map2, null, 0, null, encoding, noError);
      return Int32GetDatum(converted);
    }
  }
  throw ereport(21, $c, 147, 'utf8_to_win')(errcode(2600), errmsg("unexpected encoding ID %d for WIN character sets", encoding));
  return Int32GetDatum(0);
}

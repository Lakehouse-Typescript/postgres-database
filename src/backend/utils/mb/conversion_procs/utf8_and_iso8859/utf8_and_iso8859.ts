//   ISO 8859 2-16 <--> UTF8
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/utils/mb/conversion_procs/utf8_and_iso8859/utf8_and_iso8859.c
import { errcode, errmsg } from '../../../error/elog.ts';
import { iso8859_10_to_unicode_tree } from '../../Unicode/iso8859_10_to_utf8.inline.ts';
import { iso8859_13_to_unicode_tree } from '../../Unicode/iso8859_13_to_utf8.inline.ts';
import { iso8859_14_to_unicode_tree } from '../../Unicode/iso8859_14_to_utf8.inline.ts';
import { iso8859_15_to_unicode_tree } from '../../Unicode/iso8859_15_to_utf8.inline.ts';
import { iso8859_16_to_unicode_tree } from '../../Unicode/iso8859_16_to_utf8.inline.ts';
import { iso8859_2_to_unicode_tree } from '../../Unicode/iso8859_2_to_utf8.inline.ts';
import { iso8859_3_to_unicode_tree } from '../../Unicode/iso8859_3_to_utf8.inline.ts';
import { iso8859_4_to_unicode_tree } from '../../Unicode/iso8859_4_to_utf8.inline.ts';
import { iso8859_5_to_unicode_tree } from '../../Unicode/iso8859_5_to_utf8.inline.ts';
import { iso8859_6_to_unicode_tree } from '../../Unicode/iso8859_6_to_utf8.inline.ts';
import { iso8859_7_to_unicode_tree } from '../../Unicode/iso8859_7_to_utf8.inline.ts';
import { iso8859_8_to_unicode_tree } from '../../Unicode/iso8859_8_to_utf8.inline.ts';
import { iso8859_9_to_unicode_tree } from '../../Unicode/iso8859_9_to_utf8.inline.ts';
import { iso8859_10_from_unicode_tree } from '../../Unicode/utf8_to_iso8859_10.inline.ts';
import { iso8859_13_from_unicode_tree } from '../../Unicode/utf8_to_iso8859_13.inline.ts';
import { iso8859_14_from_unicode_tree } from '../../Unicode/utf8_to_iso8859_14.inline.ts';
import { iso8859_15_from_unicode_tree } from '../../Unicode/utf8_to_iso8859_15.inline.ts';
import { iso8859_16_from_unicode_tree } from '../../Unicode/utf8_to_iso8859_16.inline.ts';
import { iso8859_2_from_unicode_tree } from '../../Unicode/utf8_to_iso8859_2.inline.ts';
import { iso8859_3_from_unicode_tree } from '../../Unicode/utf8_to_iso8859_3.inline.ts';
import { iso8859_4_from_unicode_tree } from '../../Unicode/utf8_to_iso8859_4.inline.ts';
import { iso8859_5_from_unicode_tree } from '../../Unicode/utf8_to_iso8859_5.inline.ts';
import { iso8859_6_from_unicode_tree } from '../../Unicode/utf8_to_iso8859_6.inline.ts';
import { iso8859_7_from_unicode_tree } from '../../Unicode/utf8_to_iso8859_7.inline.ts';
import { iso8859_8_from_unicode_tree } from '../../Unicode/utf8_to_iso8859_8.inline.ts';
import { iso8859_9_from_unicode_tree } from '../../Unicode/utf8_to_iso8859_9.inline.ts';
import { LocalToUtf, UtfToLocal } from '../../conv.ts';
import { check_encoding_conversion_args } from '../../mbutils.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../../../../include/fmgr.ts';
import { PG_ISO_8859_5, PG_ISO_8859_6, PG_ISO_8859_7, PG_ISO_8859_8, PG_LATIN10, PG_LATIN2, PG_LATIN3, PG_LATIN4, PG_LATIN5, PG_LATIN6, PG_LATIN7, PG_LATIN8, PG_LATIN9, PG_UTF8 } from '../../../../../include/mb/pg_wchar.ts';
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
const $c = 'utf8_and_iso8859.c';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: $("utf8_and_iso8859"), version: $("19.0") });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

let pg_finfo_iso8859_to_utf8$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_iso8859_to_utf8(): Pg_finfo_record {
  return pg_finfo_iso8859_to_utf8$my_finfo;
}

let pg_finfo_utf8_to_iso8859$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_utf8_to_iso8859(): Pg_finfo_record {
  return pg_finfo_utf8_to_iso8859$my_finfo;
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
export const maps: pg_conv_map[] = structArray(pg_conv_map, 13, [{ encoding: PG_LATIN2, map1: iso8859_2_to_unicode_tree, map2: iso8859_2_from_unicode_tree }, { encoding: PG_LATIN3, map1: iso8859_3_to_unicode_tree, map2: iso8859_3_from_unicode_tree }, { encoding: PG_LATIN4, map1: iso8859_4_to_unicode_tree, map2: iso8859_4_from_unicode_tree }, { encoding: PG_LATIN5, map1: iso8859_9_to_unicode_tree, map2: iso8859_9_from_unicode_tree }, { encoding: PG_LATIN6, map1: iso8859_10_to_unicode_tree, map2: iso8859_10_from_unicode_tree }, { encoding: PG_LATIN7, map1: iso8859_13_to_unicode_tree, map2: iso8859_13_from_unicode_tree }, { encoding: PG_LATIN8, map1: iso8859_14_to_unicode_tree, map2: iso8859_14_from_unicode_tree }, { encoding: PG_LATIN9, map1: iso8859_15_to_unicode_tree, map2: iso8859_15_from_unicode_tree }, { encoding: PG_LATIN10, map1: iso8859_16_to_unicode_tree, map2: iso8859_16_from_unicode_tree }, { encoding: PG_ISO_8859_5, map1: iso8859_5_to_unicode_tree, map2: iso8859_5_from_unicode_tree }, { encoding: PG_ISO_8859_6, map1: iso8859_6_to_unicode_tree, map2: iso8859_6_from_unicode_tree }, { encoding: PG_ISO_8859_7, map1: iso8859_7_to_unicode_tree, map2: iso8859_7_from_unicode_tree }, { encoding: PG_ISO_8859_8, map1: iso8859_8_to_unicode_tree, map2: iso8859_8_from_unicode_tree }]);

// ISO-8859-2 Latin 2

// ISO-8859-3 Latin 3

// ISO-8859-4 Latin 4

// ISO-8859-9 Latin 5

// ISO-8859-10 Latin 6

// ISO-8859-13 Latin 7

// ISO-8859-14 Latin 8

// ISO-8859-15 Latin 9

// ISO-8859-16 Latin 10

// ISO-8859-5

// ISO-8859-6

// ISO-8859-7

/** ISO-8859-8 */
export function iso8859_to_utf8(fcinfo: FunctionCallInfoBaseData): Datum {
  const encoding: number = DatumGetInt32(fcinfo.args[0].value);
  const src: Ptr = DatumGetCString(fcinfo.args[2].value);
  const dest: Ptr = DatumGetCString(fcinfo.args[3].value);
  const len: number = DatumGetInt32(fcinfo.args[4].value);
  const noError: boolean = DatumGetBool(fcinfo.args[5].value);
  let i: number = 0;
  check_encoding_conversion_args(DatumGetInt32(fcinfo.args[0].value), DatumGetInt32(fcinfo.args[1].value), DatumGetInt32(fcinfo.args[4].value), -1, PG_UTF8);
  for (i = 0; i < 13; i++) {
    if (encoding >>> 0 === maps[i].encoding) {
      let converted: number = 0;
      converted = LocalToUtf(src, len, dest, maps[i].map1, null, 0, null, encoding, noError);
      return Int32GetDatum(converted);
    }
  }
  throw ereport(21, $c, 130, 'iso8859_to_utf8')(errcode(2600), errmsg("unexpected encoding ID %d for ISO 8859 character sets", encoding));
  return Int32GetDatum(0);
}

export function utf8_to_iso8859(fcinfo: FunctionCallInfoBaseData): Datum {
  const encoding: number = DatumGetInt32(fcinfo.args[1].value);
  const src: Ptr = DatumGetCString(fcinfo.args[2].value);
  const dest: Ptr = DatumGetCString(fcinfo.args[3].value);
  const len: number = DatumGetInt32(fcinfo.args[4].value);
  const noError: boolean = DatumGetBool(fcinfo.args[5].value);
  let i: number = 0;
  check_encoding_conversion_args(DatumGetInt32(fcinfo.args[0].value), DatumGetInt32(fcinfo.args[1].value), DatumGetInt32(fcinfo.args[4].value), PG_UTF8, -1);
  for (i = 0; i < 13; i++) {
    if (encoding >>> 0 === maps[i].encoding) {
      let converted: number = 0;
      converted = UtfToLocal(src, len, dest, maps[i].map2, null, 0, null, encoding, noError);
      return Int32GetDatum(converted);
    }
  }
  throw ereport(21, $c, 166, 'utf8_to_iso8859')(errcode(2600), errmsg("unexpected encoding ID %d for ISO 8859 character sets", encoding));
  return Int32GetDatum(0);
}

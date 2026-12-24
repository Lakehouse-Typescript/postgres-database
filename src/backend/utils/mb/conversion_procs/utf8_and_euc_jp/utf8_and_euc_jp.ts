//   EUC_JP <--> UTF8
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/utils/mb/conversion_procs/utf8_and_euc_jp/utf8_and_euc_jp.c
import { euc_jp_to_unicode_tree } from '../../Unicode/euc_jp_to_utf8.inline.ts';
import { euc_jp_from_unicode_tree } from '../../Unicode/utf8_to_euc_jp.inline.ts';
import { LocalToUtf, UtfToLocal } from '../../conv.ts';
import { check_encoding_conversion_args } from '../../mbutils.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../../../../include/fmgr.ts';
import { PG_EUC_JP, PG_UTF8 } from '../../../../../include/mb/pg_wchar.ts';
import { $, Datum, Ptr, charArray, struct } from '../../../../../runtime/c.ts';
import { DatumGetBool, DatumGetCString, DatumGetInt32, Int32GetDatum } from '../../../../../runtime/datum.ts';
import type { FunctionCallInfoBaseData } from '../../../../../include/fmgr.ts';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: $("utf8_and_euc_jp"), version: $("19.0") });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

let pg_finfo_euc_jp_to_utf8$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_euc_jp_to_utf8(): Pg_finfo_record {
  return pg_finfo_euc_jp_to_utf8$my_finfo;
}

let pg_finfo_utf8_to_euc_jp$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_utf8_to_euc_jp(): Pg_finfo_record {
  return pg_finfo_utf8_to_euc_jp$my_finfo;
}

/**
 * conv_proc(
 *   INTEGER,  -- source encoding id
 *   INTEGER,  -- destination encoding id
 *   CSTRING,  -- source string (null terminated C string)
 *   CSTRING,  -- destination string (null terminated C string)
 *   INTEGER,  -- source string length
 *   BOOL    -- if true, don't throw an error if conversion fails
 * ) returns INTEGER;
 *
 * Returns the number of bytes successfully converted.
 */
export function euc_jp_to_utf8(fcinfo: FunctionCallInfoBaseData): Datum {
  const src: Ptr = DatumGetCString(fcinfo.args[2].value);
  const dest: Ptr = DatumGetCString(fcinfo.args[3].value);
  const len: number = DatumGetInt32(fcinfo.args[4].value);
  const noError: boolean = DatumGetBool(fcinfo.args[5].value);
  let converted: number = 0;
  check_encoding_conversion_args(DatumGetInt32(fcinfo.args[0].value), DatumGetInt32(fcinfo.args[1].value), DatumGetInt32(fcinfo.args[4].value), PG_EUC_JP, PG_UTF8);
  converted = LocalToUtf(src, len, dest, euc_jp_to_unicode_tree, null, 0, null, PG_EUC_JP, noError);
  return Int32GetDatum(converted);
}

export function utf8_to_euc_jp(fcinfo: FunctionCallInfoBaseData): Datum {
  const src: Ptr = DatumGetCString(fcinfo.args[2].value);
  const dest: Ptr = DatumGetCString(fcinfo.args[3].value);
  const len: number = DatumGetInt32(fcinfo.args[4].value);
  const noError: boolean = DatumGetBool(fcinfo.args[5].value);
  let converted: number = 0;
  check_encoding_conversion_args(DatumGetInt32(fcinfo.args[0].value), DatumGetInt32(fcinfo.args[1].value), DatumGetInt32(fcinfo.args[4].value), PG_UTF8, PG_EUC_JP);
  converted = UtfToLocal(src, len, dest, euc_jp_from_unicode_tree, null, 0, null, PG_EUC_JP, noError);
  return Int32GetDatum(converted);
}

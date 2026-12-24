//   GB18030 <--> UTF8
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/utils/mb/conversion_procs/utf8_and_gb18030/utf8_and_gb18030.c
import { gb18030_to_unicode_tree } from '../../Unicode/gb18030_to_utf8.inline.ts';
import { gb18030_from_unicode_tree } from '../../Unicode/utf8_to_gb18030.inline.ts';
import { LocalToUtf, UtfToLocal } from '../../conv.ts';
import { check_encoding_conversion_args } from '../../mbutils.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../../../../include/fmgr.ts';
import { PG_GB18030, PG_UTF8 } from '../../../../../include/mb/pg_wchar.ts';
import { $, Datum, Ptr, charArray, struct } from '../../../../../runtime/c.ts';
import { DatumGetBool, DatumGetCString, DatumGetInt32, Int32GetDatum } from '../../../../../runtime/datum.ts';
import type { FunctionCallInfoBaseData } from '../../../../../include/fmgr.ts';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: $("utf8_and_gb18030"), version: $("19.0") });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

let pg_finfo_gb18030_to_utf8$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_gb18030_to_utf8(): Pg_finfo_record {
  return pg_finfo_gb18030_to_utf8$my_finfo;
}

let pg_finfo_utf8_to_gb18030$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_utf8_to_gb18030(): Pg_finfo_record {
  return pg_finfo_utf8_to_gb18030$my_finfo;
}

/**
 * Convert 4-byte GB18030 characters to and from a linear code space
 *
 * The first and third bytes can range from 0x81 to 0xfe (126 values),
 * while the second and fourth bytes can range from 0x30 to 0x39 (10 values).
 */
export function gb_linear(gb: number): number {
  const b0: number = (gb & 0xff000000) >>> 0 >>> 24;
  const b1: number = (gb & 0xff0000) >>> 16;
  const b2: number = (gb & 0xff00) >>> 8;
  const b3: number = gb & 0xff;
  return ((((((((Math.imul(b0, 12600) >>> 0) + (Math.imul(b1, 1260) >>> 0)) >>> 0) + (Math.imul(b2, 10) >>> 0)) >>> 0) + b3) >>> 0) - 1687218) >>> 0;
}

export function gb_unlinear(lin: number): number {
  const r0: number = (0x81 + ((lin / 12600) >>> 0)) >>> 0;
  const r1: number = (0x30 + ((lin / 1260) >>> 0) % 10) >>> 0;
  const r2: number = (0x81 + ((lin / 10) >>> 0) % 126) >>> 0;
  const r3: number = (0x30 + lin % 10) >>> 0;
  return ((((r0 << 24) >>> 0 | (r1 << 16) >>> 0) >>> 0 | (r2 << 8) >>> 0) >>> 0 | r3) >>> 0;
}

/**
 * Convert word-formatted UTF8 to and from Unicode code points
 *
 * Probably this should be somewhere else ...
 */
export function unicode_to_utf8word(c: number): number {
  let word_: number = 0;
  if (c <= 0x7f) {
    word_ = c;
  } else if (c <= 0x7ff) {
    word_ = ((0xc0 | c >>> 6 & 0x1f) >>> 0 << 8) >>> 0;
    word_ = (word_ | (0x80 | c & 0x3f) >>> 0) >>> 0;
  } else if (c <= 0xffff) {
    word_ = ((0xe0 | c >>> 12 & 0xf) >>> 0 << 16) >>> 0;
    word_ = (word_ | ((0x80 | c >>> 6 & 0x3f) >>> 0 << 8) >>> 0) >>> 0;
    word_ = (word_ | (0x80 | c & 0x3f) >>> 0) >>> 0;
  } else {
    word_ = ((0xf0 | c >>> 18 & 0x7) >>> 0 << 24) >>> 0;
    word_ = (word_ | ((0x80 | c >>> 12 & 0x3f) >>> 0 << 16) >>> 0) >>> 0;
    word_ = (word_ | ((0x80 | c >>> 6 & 0x3f) >>> 0 << 8) >>> 0) >>> 0;
    word_ = (word_ | (0x80 | c & 0x3f) >>> 0) >>> 0;
  }
  return word_;
}

export function utf8word_to_unicode(c: number): number {
  let ucs: number = 0;
  if (c <= 0x7f) {
    ucs = c;
  } else if (c <= 0xffff) {
    ucs = ((c >>> 8 & 0x1f) << 6) >>> 0;
    ucs = (ucs | c & 0x3f) >>> 0;
  } else if (c <= 0xffffff) {
    ucs = ((c >>> 16 & 0xf) << 12) >>> 0;
    ucs = (ucs | ((c >>> 8 & 0x3f) << 6) >>> 0) >>> 0;
    ucs = (ucs | c & 0x3f) >>> 0;
  } else {
    ucs = ((c >>> 24 & 0x7) << 18) >>> 0;
    ucs = (ucs | ((c >>> 16 & 0x3f) << 12) >>> 0) >>> 0;
    ucs = (ucs | ((c >>> 8 & 0x3f) << 6) >>> 0) >>> 0;
    ucs = (ucs | c & 0x3f) >>> 0;
  }
  return ucs;
}

/**
 * Perform mapping of GB18030 ranges to UTF8
 *
 * General description, and the range we need to convert for U+10000 and up:
 * https://htmlpreview.github.io/?https://github.com/unicode-org/icu-data/blob/main/charset/source/gb18030/gb18030.html
 *
 * Ranges up to U+FFFF:
 * https://github.com/unicode-org/icu-data/blob/main/charset/source/gb18030/ranges.txt
 *
 * All are ranges of 4-byte GB18030 codes.
 */
export function conv_18030_to_utf8(code: number): number {
  if (code >= 0x8130d330 && code <= 0x8136a531) {
    return unicode_to_utf8word((((gb_linear(code) - gb_linear(0x8130d330)) >>> 0) + 0x452) >>> 0);
  }
  if (code >= 0x8137a839 && code <= 0x8138fd38) {
    return unicode_to_utf8word((((gb_linear(code) - gb_linear(0x8137a839)) >>> 0) + 0x2643) >>> 0);
  }
  if (code >= 0x8230a633 && code <= 0x8230f237) {
    return unicode_to_utf8word((((gb_linear(code) - gb_linear(0x8230a633)) >>> 0) + 0x361b) >>> 0);
  }
  if (code >= 0x8231d438 && code <= 0x8232af32) {
    return unicode_to_utf8word((((gb_linear(code) - gb_linear(0x8231d438)) >>> 0) + 0x3ce1) >>> 0);
  }
  if (code >= 0x8232c937 && code <= 0x8232f837) {
    return unicode_to_utf8word((((gb_linear(code) - gb_linear(0x8232c937)) >>> 0) + 0x4160) >>> 0);
  }
  if (code >= 0x8233a339 && code <= 0x8233c931) {
    return unicode_to_utf8word((((gb_linear(code) - gb_linear(0x8233a339)) >>> 0) + 0x44d7) >>> 0);
  }
  if (code >= 0x8233e838 && code <= 0x82349638) {
    return unicode_to_utf8word((((gb_linear(code) - gb_linear(0x8233e838)) >>> 0) + 0x478e) >>> 0);
  }
  if (code >= 0x8234a131 && code <= 0x8234e733) {
    return unicode_to_utf8word((((gb_linear(code) - gb_linear(0x8234a131)) >>> 0) + 0x49b8) >>> 0);
  }
  if (code >= 0x82358f33 && code <= 0x8336c738) {
    return unicode_to_utf8word((((gb_linear(code) - gb_linear(0x82358f33)) >>> 0) + 0x9fa6) >>> 0);
  }
  if (code >= 0x8336d030 && code <= 0x84308534) {
    return unicode_to_utf8word((((gb_linear(code) - gb_linear(0x8336d030)) >>> 0) + 0xe865) >>> 0);
  }
  if (code >= 0x84309c38 && code <= 0x84318537) {
    return unicode_to_utf8word((((gb_linear(code) - gb_linear(0x84309c38)) >>> 0) + 0xfa2a) >>> 0);
  }
  if (code >= 0x8431a234 && code <= 0x8431a439) {
    return unicode_to_utf8word((((gb_linear(code) - gb_linear(0x8431a234)) >>> 0) + 0xffe6) >>> 0);
  }
  if (code >= 0x90308130 && code <= 0xe3329a35) {
    return unicode_to_utf8word((((gb_linear(code) - gb_linear(0x90308130)) >>> 0) + 0x10000) >>> 0);
  }
  // No mapping exists
  return 0;
}

/** Perform mapping of UTF8 ranges to GB18030 */
export function conv_utf8_to_18030(code: number): number {
  const ucs: number = utf8word_to_unicode(code);
  if (ucs >= 0x452 && ucs <= 0x200f) {
    return gb_unlinear((((ucs - 0x452) >>> 0) + gb_linear(0x8130d330)) >>> 0);
  }
  if (ucs >= 0x2643 && ucs <= 0x2e80) {
    return gb_unlinear((((ucs - 0x2643) >>> 0) + gb_linear(0x8137a839)) >>> 0);
  }
  if (ucs >= 0x361b && ucs <= 0x3917) {
    return gb_unlinear((((ucs - 0x361b) >>> 0) + gb_linear(0x8230a633)) >>> 0);
  }
  if (ucs >= 0x3ce1 && ucs <= 0x4055) {
    return gb_unlinear((((ucs - 0x3ce1) >>> 0) + gb_linear(0x8231d438)) >>> 0);
  }
  if (ucs >= 0x4160 && ucs <= 0x4336) {
    return gb_unlinear((((ucs - 0x4160) >>> 0) + gb_linear(0x8232c937)) >>> 0);
  }
  if (ucs >= 0x44d7 && ucs <= 0x464b) {
    return gb_unlinear((((ucs - 0x44d7) >>> 0) + gb_linear(0x8233a339)) >>> 0);
  }
  if (ucs >= 0x478e && ucs <= 0x4946) {
    return gb_unlinear((((ucs - 0x478e) >>> 0) + gb_linear(0x8233e838)) >>> 0);
  }
  if (ucs >= 0x49b8 && ucs <= 0x4c76) {
    return gb_unlinear((((ucs - 0x49b8) >>> 0) + gb_linear(0x8234a131)) >>> 0);
  }
  if (ucs >= 0x9fa6 && ucs <= 0xd7ff) {
    return gb_unlinear((((ucs - 0x9fa6) >>> 0) + gb_linear(0x82358f33)) >>> 0);
  }
  if (ucs >= 0xe865 && ucs <= 0xf92b) {
    return gb_unlinear((((ucs - 0xe865) >>> 0) + gb_linear(0x8336d030)) >>> 0);
  }
  if (ucs >= 0xfa2a && ucs <= 0xfe2f) {
    return gb_unlinear((((ucs - 0xfa2a) >>> 0) + gb_linear(0x84309c38)) >>> 0);
  }
  if (ucs >= 0xffe6 && ucs <= 0xffff) {
    return gb_unlinear((((ucs - 0xffe6) >>> 0) + gb_linear(0x8431a234)) >>> 0);
  }
  if (ucs >= 0x10000 && ucs <= 0x10ffff) {
    return gb_unlinear((((ucs - 0x10000) >>> 0) + gb_linear(0x90308130)) >>> 0);
  }
  // No mapping exists
  return 0;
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
export function gb18030_to_utf8(fcinfo: FunctionCallInfoBaseData): Datum {
  const src: Ptr = DatumGetCString(fcinfo.args[2].value);
  const dest: Ptr = DatumGetCString(fcinfo.args[3].value);
  const len: number = DatumGetInt32(fcinfo.args[4].value);
  const noError: boolean = DatumGetBool(fcinfo.args[5].value);
  let converted: number = 0;
  check_encoding_conversion_args(DatumGetInt32(fcinfo.args[0].value), DatumGetInt32(fcinfo.args[1].value), DatumGetInt32(fcinfo.args[4].value), PG_GB18030, PG_UTF8);
  converted = LocalToUtf(src, len, dest, gb18030_to_unicode_tree, null, 0, conv_18030_to_utf8, PG_GB18030, noError);
  return Int32GetDatum(converted);
}

export function utf8_to_gb18030(fcinfo: FunctionCallInfoBaseData): Datum {
  const src: Ptr = DatumGetCString(fcinfo.args[2].value);
  const dest: Ptr = DatumGetCString(fcinfo.args[3].value);
  const len: number = DatumGetInt32(fcinfo.args[4].value);
  const noError: boolean = DatumGetBool(fcinfo.args[5].value);
  let converted: number = 0;
  check_encoding_conversion_args(DatumGetInt32(fcinfo.args[0].value), DatumGetInt32(fcinfo.args[1].value), DatumGetInt32(fcinfo.args[4].value), PG_UTF8, PG_GB18030);
  converted = UtfToLocal(src, len, dest, gb18030_from_unicode_tree, null, 0, conv_utf8_to_18030, PG_GB18030, noError);
  return Int32GetDatum(converted);
}

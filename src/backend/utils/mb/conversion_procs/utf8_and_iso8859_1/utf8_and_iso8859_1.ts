//   ISO8859_1 <--> UTF8
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/utils/mb/conversion_procs/utf8_and_iso8859_1/utf8_and_iso8859_1.c
import { check_encoding_conversion_args, report_invalid_encoding, report_untranslatable_char } from '../../mbutils.ts';
import { pg_utf8_islegal, pg_utf_mblen_private } from '../../../../../common/wchar.ts';
import { HIGHBIT } from '../../../../../include/c.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../../../../include/fmgr.ts';
import { PG_LATIN1, PG_UTF8 } from '../../../../../include/mb/pg_wchar.ts';
import { $, Datum, Mem, Ptr, charArray, memOf, offOf, ptrTo, struct } from '../../../../../runtime/c.ts';
import { DatumGetBool, DatumGetCString, DatumGetInt32, Int32GetDatum } from '../../../../../runtime/datum.ts';
import type { FunctionCallInfoBaseData } from '../../../../../include/fmgr.ts';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: $("utf8_and_iso8859_1"), version: $("19.0") });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

let pg_finfo_iso8859_1_to_utf8$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_iso8859_1_to_utf8(): Pg_finfo_record {
  return pg_finfo_iso8859_1_to_utf8$my_finfo;
}

let pg_finfo_utf8_to_iso8859_1$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_utf8_to_iso8859_1(): Pg_finfo_record {
  return pg_finfo_utf8_to_iso8859_1$my_finfo;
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
export function iso8859_1_to_utf8(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  let src$: Mem = memOf($tmp = DatumGetCString(fcinfo.args[2].value)), src = offOf($tmp);
  let dest$: Mem = memOf($tmp = DatumGetCString(fcinfo.args[3].value)), dest = offOf($tmp);
  let len: number = DatumGetInt32(fcinfo.args[4].value);
  const noError: boolean = DatumGetBool(fcinfo.args[5].value);
  const start: Ptr = ptrTo(src$, src);
  let c: number = 0;
  check_encoding_conversion_args(DatumGetInt32(fcinfo.args[0].value), DatumGetInt32(fcinfo.args[1].value), DatumGetInt32(fcinfo.args[4].value), PG_LATIN1, PG_UTF8);
  while (len > 0) {
    c = src$.u8[src];
    if (c === 0) {
      if (noError) {
        break;
      }
      report_invalid_encoding(PG_LATIN1, ptrTo(src$, src), len);
    }
    if ((c & 0xff & 0x80) === 0) {
      dest$.u8[dest++] = c & 0xff;
    } else {
      dest$.u8[dest++] = (c >> 6 | 0xc0) & 0xff;
      dest$.u8[dest++] = (c & 0x3f | HIGHBIT) & 0xff;
    }
    src++;
    len--;
  }
  dest$.u8[dest] = 0 /* \x0 */;
  return Int32GetDatum(src - start.$o | 0);
}

export function utf8_to_iso8859_1(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  let src$: Mem = memOf($tmp = DatumGetCString(fcinfo.args[2].value)), src = offOf($tmp);
  let dest$: Mem = memOf($tmp = DatumGetCString(fcinfo.args[3].value)), dest = offOf($tmp);
  let len: number = DatumGetInt32(fcinfo.args[4].value);
  const noError: boolean = DatumGetBool(fcinfo.args[5].value);
  const start: Ptr = ptrTo(src$, src);
  let c: number = 0;
  let c1: number = 0;
  check_encoding_conversion_args(DatumGetInt32(fcinfo.args[0].value), DatumGetInt32(fcinfo.args[1].value), DatumGetInt32(fcinfo.args[4].value), PG_UTF8, PG_LATIN1);
  while (len > 0) {
    c = src$.u8[src];
    if (c === 0) {
      if (noError) {
        break;
      }
      report_invalid_encoding(PG_UTF8, ptrTo(src$, src), len);
    }
    // fast path for ASCII-subset characters
    if ((c & 0xff & 0x80) === 0) {
      dest$.u8[dest++] = c & 0xff;
      src++;
      len--;
    } else {
      const l: number = pg_utf_mblen_private(ptrTo(src$, src));
      if (l > len || !pg_utf8_islegal(ptrTo(src$, src), l)) {
        if (noError) {
          break;
        }
        report_invalid_encoding(PG_UTF8, ptrTo(src$, src), len);
      }
      if (l !== 2) {
        if (noError) {
          break;
        }
        report_untranslatable_char(PG_UTF8, PG_LATIN1, ptrTo(src$, src), len);
      }
      c1 = (src$.u8[src + 1] & 0x3f) & 0xffff;
      c = ((c & 0x1f) << 6 | c1) & 0xffff;
      if (c >= 0x80 && c <= 0xff) {
        dest$.u8[dest++] = c & 0xff;
        src += 2;
        len -= 2;
      } else {
        if (noError) {
          break;
        }
        report_untranslatable_char(PG_UTF8, PG_LATIN1, ptrTo(src$, src), len);
      }
    }
  }
  dest$.u8[dest] = 0 /* \x0 */;
  return Int32GetDatum(src - start.$o | 0);
}

//   EUC_TW and BIG5
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/utils/mb/conversion_procs/euc_tw_and_big5/euc_tw_and_big5.c
import { BIG5toCNS, CNStoBIG5 } from './big5.ts';
import { check_encoding_conversion_args, report_invalid_encoding, report_untranslatable_char } from '../../mbutils.ts';
import { pg_encoding_verifymbchar } from '../../../../../common/wchar.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../../../../include/fmgr.ts';
import { LC_CNS11643_1, LC_CNS11643_2, LC_CNS11643_3, LC_CNS11643_7, PG_BIG5, PG_EUC_TW, SS2 } from '../../../../../include/mb/pg_wchar.ts';
import { $, Datum, Ptr, byteBox, charArray, memOf, offOf, ptrTo, struct } from '../../../../../runtime/c.ts';
import { DatumGetBool, DatumGetCString, DatumGetInt32, Int32GetDatum } from '../../../../../runtime/datum.ts';
import type { FunctionCallInfoBaseData } from '../../../../../include/fmgr.ts';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: $("euc_tw_and_big5"), version: $("19.0") });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

let pg_finfo_euc_tw_to_big5$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_euc_tw_to_big5(): Pg_finfo_record {
  return pg_finfo_euc_tw_to_big5$my_finfo;
}

let pg_finfo_big5_to_euc_tw$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_big5_to_euc_tw(): Pg_finfo_record {
  return pg_finfo_big5_to_euc_tw$my_finfo;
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
export function euc_tw_to_big5(fcinfo: FunctionCallInfoBaseData): Datum {
  const src: Ptr = DatumGetCString(fcinfo.args[2].value);
  const dest: Ptr = DatumGetCString(fcinfo.args[3].value);
  const len: number = DatumGetInt32(fcinfo.args[4].value);
  const noError: boolean = DatumGetBool(fcinfo.args[5].value);
  let converted: number = 0;
  check_encoding_conversion_args(DatumGetInt32(fcinfo.args[0].value), DatumGetInt32(fcinfo.args[1].value), DatumGetInt32(fcinfo.args[4].value), PG_EUC_TW, PG_BIG5);
  converted = euc_tw2big5(src, dest, len, noError);
  return Int32GetDatum(converted);
}

export function big5_to_euc_tw(fcinfo: FunctionCallInfoBaseData): Datum {
  const src: Ptr = DatumGetCString(fcinfo.args[2].value);
  const dest: Ptr = DatumGetCString(fcinfo.args[3].value);
  const len: number = DatumGetInt32(fcinfo.args[4].value);
  const noError: boolean = DatumGetBool(fcinfo.args[5].value);
  let converted: number = 0;
  check_encoding_conversion_args(DatumGetInt32(fcinfo.args[0].value), DatumGetInt32(fcinfo.args[1].value), DatumGetInt32(fcinfo.args[4].value), PG_BIG5, PG_EUC_TW);
  converted = big52euc_tw(src, dest, len, noError);
  return Int32GetDatum(converted);
}

export function euc_tw2big5(euc_in: Ptr, p_in: Ptr, len: number, noError: boolean): number {
  let euc$ = memOf(euc_in), euc = offOf(euc_in);
  let p$ = memOf(p_in), p = offOf(p_in);
  const start: Ptr = ptrTo(euc$, euc);
  let c1: number = 0;
  let big5buf: number = 0;
  let cnsBuf: number = 0;
  let lc: number = 0;
  let l: number = 0;
  while (len > 0) {
    c1 = euc$.u8[euc];
    if (c1 & 0x80) {
      // Verify and decode the next EUC_TW input character
      l = pg_encoding_verifymbchar(PG_EUC_TW, ptrTo(euc$, euc), len);
      if (l < 0) {
        if (noError) {
          break;
        }
        report_invalid_encoding(PG_EUC_TW, ptrTo(euc$, euc), len);
      }
      if (c1 === SS2) {
        c1 = euc$.u8[euc + 1]; // plane No.
        if (c1 === 0xa1) {
          lc = LC_CNS11643_1;
        } else if (c1 === 0xa2) {
          lc = LC_CNS11643_2;
        } else {
          lc = c1 - 0xa3 + LC_CNS11643_3 & 0xff;
        }
        cnsBuf = (euc$.u8[euc + 2] << 8 | euc$.u8[euc + 3]) & 0xffff;
      } else {
        // CNS11643-1
        lc = LC_CNS11643_1;
        cnsBuf = (c1 << 8 | euc$.u8[euc + 1]) & 0xffff;
      }
      // Write it out in Big5
      big5buf = CNStoBIG5(cnsBuf, lc);
      if (big5buf === 0) {
        if (noError) {
          break;
        }
        report_untranslatable_char(PG_EUC_TW, PG_BIG5, ptrTo(euc$, euc), len);
      }
      p$.u8[p++] = (big5buf >> 8 & 0xff) & 0xff;
      p$.u8[p++] = (big5buf & 0xff) & 0xff;
      euc += l;
      len -= l;
    } else {
      // should be ASCII
      if (c1 === 0) {
        if (noError) {
          break;
        }
        report_invalid_encoding(PG_EUC_TW, ptrTo(euc$, euc), len);
      }
      p$.u8[p++] = c1;
      euc++;
      len--;
    }
  }
  p$.u8[p] = 0 /* \x0 */;
  return euc - start.$o | 0;
}

/** Big5 ---> EUC_TW */
export function big52euc_tw(big5_in: Ptr, p_in: Ptr, len: number, noError: boolean): number {
  let big5$ = memOf(big5_in), big5 = offOf(big5_in);
  let p$ = memOf(p_in), p = offOf(p_in);
  const start: Ptr = ptrTo(big5$, big5);
  let c1: number = 0;
  let big5buf: number = 0;
  let cnsBuf: number = 0;
  const lc = byteBox(0);
  let l: number = 0;
  while (len > 0) {
    // Verify and decode the next Big5 input character
    c1 = big5$.u8[big5];
    if (c1 & 0xff & 0x80) {
      l = pg_encoding_verifymbchar(PG_BIG5, ptrTo(big5$, big5), len);
      if (l < 0) {
        if (noError) {
          break;
        }
        report_invalid_encoding(PG_BIG5, ptrTo(big5$, big5), len);
      }
      big5buf = (c1 << 8 | big5$.u8[big5 + 1]) & 0xffff;
      cnsBuf = BIG5toCNS(big5buf, lc);
      if (lc.$m.u8[lc.$o] === LC_CNS11643_1) {
        p$.u8[p++] = (cnsBuf >> 8 & 0xff) & 0xff;
        p$.u8[p++] = (cnsBuf & 0xff) & 0xff;
      } else if (lc.$m.u8[lc.$o] === LC_CNS11643_2) {
        p$.u8[p++] = SS2;
        p$.u8[p++] = 0xa2;
        p$.u8[p++] = (cnsBuf >> 8 & 0xff) & 0xff;
        p$.u8[p++] = (cnsBuf & 0xff) & 0xff;
      } else if (lc.$m.u8[lc.$o] >= LC_CNS11643_3 && lc.$m.u8[lc.$o] <= LC_CNS11643_7) {
        p$.u8[p++] = SS2;
        p$.u8[p++] = lc.$m.u8[lc.$o] - LC_CNS11643_3 + 0xa3 & 0xff;
        p$.u8[p++] = (cnsBuf >> 8 & 0xff) & 0xff;
        p$.u8[p++] = (cnsBuf & 0xff) & 0xff;
      } else {
        if (noError) {
          break;
        }
        report_untranslatable_char(PG_BIG5, PG_EUC_TW, ptrTo(big5$, big5), len);
      }
      big5 += l;
      len -= l;
    } else {
      // ASCII
      if (c1 === 0) {
        if (noError) {
          break;
        }
        report_invalid_encoding(PG_BIG5, ptrTo(big5$, big5), len);
      }
      p$.u8[p++] = c1 & 0xff;
      big5++;
      len--;
      continue;
    }
  }
  p$.u8[p] = 0 /* \x0 */;
  return big5 - start.$o | 0;
}

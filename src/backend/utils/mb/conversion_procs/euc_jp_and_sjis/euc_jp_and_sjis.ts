//   EUC_JP and SJIS
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/utils/mb/conversion_procs/euc_jp_and_sjis/euc_jp_and_sjis.c
import { Anon_sjis_map_1 } from './sjis.ts';
import { ibmkanji } from './sjis.inline.ts';
import { check_encoding_conversion_args, report_invalid_encoding } from '../../mbutils.ts';
import { pg_encoding_verifymbchar } from '../../../../../common/wchar.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../../../../include/fmgr.ts';
import { PG_EUC_JP, PG_SJIS, SS2, SS3 } from '../../../../../include/mb/pg_wchar.ts';
import { $, Datum, Ptr, charArray, memOf, offOf, ptrTo, struct } from '../../../../../runtime/c.ts';
import { DatumGetBool, DatumGetCString, DatumGetInt32, Int32GetDatum } from '../../../../../runtime/datum.ts';
import type { FunctionCallInfoBaseData } from '../../../../../include/fmgr.ts';

export const PGSJISALTCODE = 33196;
export const PGEUCALTCODE = 41646;

// SJIS alternative code.
// this code is used if a mapping EUC -> SJIS is not defined.

/** conversion table between SJIS UDC (IBM kanji) and EUC_JP */
let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: $("euc_jp_and_sjis"), version: $("19.0") });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

let pg_finfo_euc_jp_to_sjis$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_euc_jp_to_sjis(): Pg_finfo_record {
  return pg_finfo_euc_jp_to_sjis$my_finfo;
}

let pg_finfo_sjis_to_euc_jp$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_sjis_to_euc_jp(): Pg_finfo_record {
  return pg_finfo_sjis_to_euc_jp$my_finfo;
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
export function euc_jp_to_sjis(fcinfo: FunctionCallInfoBaseData): Datum {
  const src: Ptr = DatumGetCString(fcinfo.args[2].value);
  const dest: Ptr = DatumGetCString(fcinfo.args[3].value);
  const len: number = DatumGetInt32(fcinfo.args[4].value);
  const noError: boolean = DatumGetBool(fcinfo.args[5].value);
  let converted: number = 0;
  check_encoding_conversion_args(DatumGetInt32(fcinfo.args[0].value), DatumGetInt32(fcinfo.args[1].value), DatumGetInt32(fcinfo.args[4].value), PG_EUC_JP, PG_SJIS);
  converted = euc_jp2sjis(src, dest, len, noError);
  return Int32GetDatum(converted);
}

export function sjis_to_euc_jp(fcinfo: FunctionCallInfoBaseData): Datum {
  const src: Ptr = DatumGetCString(fcinfo.args[2].value);
  const dest: Ptr = DatumGetCString(fcinfo.args[3].value);
  const len: number = DatumGetInt32(fcinfo.args[4].value);
  const noError: boolean = DatumGetBool(fcinfo.args[5].value);
  let converted: number = 0;
  check_encoding_conversion_args(DatumGetInt32(fcinfo.args[0].value), DatumGetInt32(fcinfo.args[1].value), DatumGetInt32(fcinfo.args[4].value), PG_SJIS, PG_EUC_JP);
  converted = sjis2euc_jp(src, dest, len, noError);
  return Int32GetDatum(converted);
}

/** EUC_JP -> SJIS */
export function euc_jp2sjis(euc_in: Ptr, p_in: Ptr, len: number, noError: boolean): number {
  let euc$ = memOf(euc_in), euc = offOf(euc_in);
  let p$ = memOf(p_in), p = offOf(p_in);
  const start: Ptr = ptrTo(euc$, euc);
  let c1: number = 0;
  let c2: number = 0;
  let k: number = 0;
  let l: number = 0;
  while (len > 0) {
    c1 = euc$.u8[euc];
    if ((c1 & 0xff & 0x80) === 0) {
      // ASCII
      if (c1 === 0) {
        if (noError) {
          break;
        }
        report_invalid_encoding(PG_EUC_JP, ptrTo(euc$, euc), len);
      }
      p$.u8[p++] = c1 & 0xff;
      euc++;
      len--;
      continue;
    }
    l = pg_encoding_verifymbchar(PG_EUC_JP, ptrTo(euc$, euc), len);
    if (l < 0) {
      if (noError) {
        break;
      }
      report_invalid_encoding(PG_EUC_JP, ptrTo(euc$, euc), len);
    }
    if (c1 === SS2) {
      // hankaku kana?
      p$.u8[p++] = euc$.u8[euc + 1];
    } else if (c1 === SS3) {
      // JIS X0212 kanji?
      c1 = euc$.u8[euc + 1];
      c2 = euc$.u8[euc + 2];
      k = c1 << 8 | c2;
      if (k >= 0xf5a1) {
        // UDC2
        c1 -= 0x54;
        p$.u8[p++] = (c1 - 0xa1 >> 1) + (c1 < 0xdf ? 0x81 : 0xc1) + 0x74 & 0xff;
        p$.u8[p++] = c2 - (c1 & 1 ? c2 < 0xe0 ? 0x61 : 0x60 : 2) & 0xff;
      } else {
        let i: number = 0;
        let k2: number = 0;
        // IBM kanji
        for (i = 0; ; i++) {
          k2 = Anon_sjis_map_1.at(ibmkanji, i).euc & 0xffff;
          if (k2 === 0xffff) {
            p$.u8[p++] = PGSJISALTCODE >> 8;
            p$.u8[p++] = PGSJISALTCODE & 0xff;
            break;
          }
          if (k2 === k) {
            k = Anon_sjis_map_1.at(ibmkanji, i).sjis;
            p$.u8[p++] = k >> 8 & 0xff;
            p$.u8[p++] = (k & 0xff) & 0xff;
            break;
          }
        }
      }
    } else {
      // JIS X0208 kanji?
      c2 = euc$.u8[euc + 1];
      k = c1 << 8 | c2 & 0xff;
      if (k >= 0xf5a1) {
        // UDC1
        c1 -= 0x54;
        p$.u8[p++] = (c1 - 0xa1 >> 1) + (c1 < 0xdf ? 0x81 : 0xc1) + 0x6f & 0xff;
      } else {
        p$.u8[p++] = (c1 - 0xa1 >> 1) + (c1 < 0xdf ? 0x81 : 0xc1) & 0xff;
      }
      p$.u8[p++] = c2 - (c1 & 1 ? c2 < 0xe0 ? 0x61 : 0x60 : 2) & 0xff;
    }
    euc += l;
    len -= l;
  }
  p$.u8[p] = 0 /* \x0 */;
  return euc - start.$o | 0;
}

/** SJIS ---> EUC_JP */
export function sjis2euc_jp(sjis_in: Ptr, p_in: Ptr, len: number, noError: boolean): number {
  let sjis$ = memOf(sjis_in), sjis = offOf(sjis_in);
  let p$ = memOf(p_in), p = offOf(p_in);
  const start: Ptr = ptrTo(sjis$, sjis);
  let c1: number = 0;
  let c2: number = 0;
  let i: number = 0;
  let k: number = 0;
  let k2: number = 0;
  let l: number = 0;
  while (len > 0) {
    c1 = sjis$.u8[sjis];
    if ((c1 & 0xff & 0x80) === 0) {
      // ASCII
      if (c1 === 0) {
        if (noError) {
          break;
        }
        report_invalid_encoding(PG_SJIS, ptrTo(sjis$, sjis), len);
      }
      p$.u8[p++] = c1 & 0xff;
      sjis++;
      len--;
      continue;
    }
    l = pg_encoding_verifymbchar(PG_SJIS, ptrTo(sjis$, sjis), len);
    if (l < 0) {
      if (noError) {
        break;
      }
      report_invalid_encoding(PG_SJIS, ptrTo(sjis$, sjis), len);
    }
    if (c1 >= 0xa1 && c1 <= 0xdf) {
      // JIS X0201 (1 byte kana)
      p$.u8[p++] = SS2;
      p$.u8[p++] = c1 & 0xff;
    } else {
      // JIS X0208, X0212, user defined extended characters
      c2 = sjis$.u8[sjis + 1];
      k = (c1 << 8) + c2;
      if (k >= 0xed40 && k < 0xf040) {
        // NEC selection IBM kanji
        for (i = 0; ; i++) {
          k2 = Anon_sjis_map_1.at(ibmkanji, i).nec;
          if (k2 === 0xffff) {
            break;
          }
          if (k2 === k) {
            k = Anon_sjis_map_1.at(ibmkanji, i).sjis;
            c1 = k >> 8 & 0xff;
            c2 = k & 0xff;
          }
        }
      }
      if (k < 0xeb3f) {
        // JIS X0208
        p$.u8[p++] = ((c1 & 0x3f) << 1) + 0x9f + +(c2 > 0x9e) & 0xff;
        p$.u8[p++] = c2 + (c2 > 0x9e ? 2 : 0x60) + +(c2 < 0x80) & 0xff;
      } else if (k >= 0xeb40 && k < 0xf040 || k >= 0xfc4c && k <= 0xfcfc) {
        // NEC selection IBM kanji - Other undecided justice
        p$.u8[p++] = PGEUCALTCODE >> 8;
        p$.u8[p++] = PGEUCALTCODE & 0xff;
      } else if (k >= 0xf040 && k < 0xf540) {
        // UDC1 mapping to X0208 85 ku - 94 ku JIS code 0x7521 -
        // 0x7e7e EUC 0xf5a1 - 0xfefe
        c1 -= 0x6f;
        p$.u8[p++] = ((c1 & 0x3f) << 1) + 0xf3 + +(c2 > 0x9e) & 0xff;
        p$.u8[p++] = c2 + (c2 > 0x9e ? 2 : 0x60) + +(c2 < 0x80) & 0xff;
      } else if (k >= 0xf540 && k < 0xfa40) {
        // UDC2 mapping to X0212 85 ku - 94 ku JIS code 0x7521 -
        // 0x7e7e EUC 0x8ff5a1 - 0x8ffefe
        p$.u8[p++] = SS3;
        c1 -= 0x74;
        p$.u8[p++] = ((c1 & 0x3f) << 1) + 0xf3 + +(c2 > 0x9e) & 0xff;
        p$.u8[p++] = c2 + (c2 > 0x9e ? 2 : 0x60) + +(c2 < 0x80) & 0xff;
      } else if (k >= 0xfa40) {
        // mapping IBM kanji to X0208 and X0212
        for (i = 0; ; i++) {
          k2 = Anon_sjis_map_1.at(ibmkanji, i).sjis;
          if (k2 === 0xffff) {
            break;
          }
          if (k2 === k) {
            k = Anon_sjis_map_1.at(ibmkanji, i).euc;
            if (k >= 0x8f0000) {
              p$.u8[p++] = SS3;
              p$.u8[p++] = (0x80 | (k & 0xff00) >> 8) & 0xff;
              p$.u8[p++] = (0x80 | k & 0xff) & 0xff;
            } else {
              p$.u8[p++] = (0x80 | k >> 8) & 0xff;
              p$.u8[p++] = (0x80 | k & 0xff) & 0xff;
            }
          }
        }
      }
    }
    sjis += l;
    len -= l;
  }
  p$.u8[p] = 0 /* \x0 */;
  return sjis - start.$o | 0;
}

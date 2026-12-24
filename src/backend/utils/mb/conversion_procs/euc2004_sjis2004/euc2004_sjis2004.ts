//   EUC_JIS_2004, SHIFT_JIS_2004
//
// Copyright (c) 2007-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/utils/mb/conversion_procs/euc2004_sjis2004/euc2004_sjis2004.c
import { check_encoding_conversion_args, report_invalid_encoding } from '../../mbutils.ts';
import { pg_encoding_verifymbchar } from '../../../../../common/wchar.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../../../../include/fmgr.ts';
import { PG_EUC_JIS_2004, PG_SHIFT_JIS_2004, SS2, SS3 } from '../../../../../include/mb/pg_wchar.ts';
import { $, Arr, Datum, Ptr, charArray, memOf, offOf, ptrTo, struct } from '../../../../../runtime/c.ts';
import { DatumGetBool, DatumGetCString, DatumGetInt32, Int32GetDatum } from '../../../../../runtime/datum.ts';
import type { FunctionCallInfoBaseData } from '../../../../../include/fmgr.ts';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: $("euc2004_sjis2004"), version: $("19.0") });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

let pg_finfo_euc_jis_2004_to_shift_jis_2004$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_euc_jis_2004_to_shift_jis_2004(): Pg_finfo_record {
  return pg_finfo_euc_jis_2004_to_shift_jis_2004$my_finfo;
}

let pg_finfo_shift_jis_2004_to_euc_jis_2004$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_shift_jis_2004_to_euc_jis_2004(): Pg_finfo_record {
  return pg_finfo_shift_jis_2004_to_euc_jis_2004$my_finfo;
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
export function euc_jis_2004_to_shift_jis_2004(fcinfo: FunctionCallInfoBaseData): Datum {
  const src: Ptr = DatumGetCString(fcinfo.args[2].value);
  const dest: Ptr = DatumGetCString(fcinfo.args[3].value);
  const len: number = DatumGetInt32(fcinfo.args[4].value);
  const noError: boolean = DatumGetBool(fcinfo.args[5].value);
  let converted: number = 0;
  check_encoding_conversion_args(DatumGetInt32(fcinfo.args[0].value), DatumGetInt32(fcinfo.args[1].value), DatumGetInt32(fcinfo.args[4].value), PG_EUC_JIS_2004, PG_SHIFT_JIS_2004);
  converted = euc_jis_20042shift_jis_2004(src, dest, len, noError);
  return Int32GetDatum(converted);
}

export function shift_jis_2004_to_euc_jis_2004(fcinfo: FunctionCallInfoBaseData): Datum {
  const src: Ptr = DatumGetCString(fcinfo.args[2].value);
  const dest: Ptr = DatumGetCString(fcinfo.args[3].value);
  const len: number = DatumGetInt32(fcinfo.args[4].value);
  const noError: boolean = DatumGetBool(fcinfo.args[5].value);
  let converted: number = 0;
  check_encoding_conversion_args(DatumGetInt32(fcinfo.args[0].value), DatumGetInt32(fcinfo.args[1].value), DatumGetInt32(fcinfo.args[4].value), PG_SHIFT_JIS_2004, PG_EUC_JIS_2004);
  converted = shift_jis_20042euc_jis_2004(src, dest, len, noError);
  return Int32GetDatum(converted);
}

/** EUC_JIS_2004 -> SHIFT_JIS_2004 */
export function euc_jis_20042shift_jis_2004(euc_in: Ptr, p_in: Ptr, len: number, noError: boolean): number {
  let euc$ = memOf(euc_in), euc = offOf(euc_in);
  let p$ = memOf(p_in), p = offOf(p_in);
  const start: Ptr = ptrTo(euc$, euc);
  let c1: number = 0;
  let ku: number = 0;
  let ten: number = 0;
  let l: number = 0;
  while (len > 0) {
    c1 = euc$.u8[euc];
    if ((c1 & 0xff & 0x80) === 0) {
      // ASCII
      if (c1 === 0) {
        if (noError) {
          break;
        }
        report_invalid_encoding(PG_EUC_JIS_2004, ptrTo(euc$, euc), len);
      }
      p$.u8[p++] = c1 & 0xff;
      euc++;
      len--;
      continue;
    }
    l = pg_encoding_verifymbchar(PG_EUC_JIS_2004, ptrTo(euc$, euc), len);
    if (l < 0) {
      if (noError) {
        break;
      }
      report_invalid_encoding(PG_EUC_JIS_2004, ptrTo(euc$, euc), len);
    }
    if (c1 === SS2 && l === 2) {
      // JIS X 0201 kana?
      p$.u8[p++] = euc$.u8[euc + 1];
    } else if (c1 === SS3 && l === 3) {
      // JIS X 0213 plane 2?
      ku = euc$.u8[euc + 1] - 0xa0;
      ten = euc$.u8[euc + 2] - 0xa0;
      switch (ku) {
        case 1:
        case 3:
        case 4:
        case 5:
        case 8:
        case 12:
        case 13:
        case 14:
        case 15:
          p$.u8[p++] = (ku + 0x1df >> 1) - (ku >> 3) * 3 & 0xff;
          break;
        default:
          if (ku >= 78 && ku <= 94) {
            p$.u8[p++] = ku + 0x19b >> 1 & 0xff;
          } else {
            if (noError) {
              break;
            }
            report_invalid_encoding(PG_EUC_JIS_2004, ptrTo(euc$, euc), len);
          }
      }
      if (ku % 2) {
        if (ten >= 1 && ten <= 63) {
          p$.u8[p++] = ten + 0x3f & 0xff;
        } else if (ten >= 64 && ten <= 94) {
          p$.u8[p++] = ten + 0x40 & 0xff;
        } else {
          if (noError) {
            break;
          }
          report_invalid_encoding(PG_EUC_JIS_2004, ptrTo(euc$, euc), len);
        }
      } else {
        p$.u8[p++] = ten + 0x9e & 0xff;
      }
    } else if (l === 2) {
      // JIS X 0213 plane 1?
      ku = c1 - 0xa0;
      ten = euc$.u8[euc + 1] - 0xa0;
      if (ku >= 1 && ku <= 62) {
        p$.u8[p++] = ku + 0x101 >> 1 & 0xff;
      } else if (ku >= 63 && ku <= 94) {
        p$.u8[p++] = ku + 0x181 >> 1 & 0xff;
      } else {
        if (noError) {
          break;
        }
        report_invalid_encoding(PG_EUC_JIS_2004, ptrTo(euc$, euc), len);
      }
      if (ku % 2) {
        if (ten >= 1 && ten <= 63) {
          p$.u8[p++] = ten + 0x3f & 0xff;
        } else if (ten >= 64 && ten <= 94) {
          p$.u8[p++] = ten + 0x40 & 0xff;
        } else {
          if (noError) {
            break;
          }
          report_invalid_encoding(PG_EUC_JIS_2004, ptrTo(euc$, euc), len);
        }
      } else {
        p$.u8[p++] = ten + 0x9e & 0xff;
      }
    } else {
      if (noError) {
        break;
      }
      report_invalid_encoding(PG_EUC_JIS_2004, ptrTo(euc$, euc), len);
    }
    euc += l;
    len -= l;
  }
  p$.u8[p] = 0 /* \x0 */;
  return euc - start.$o | 0;
}

/**
 * returns SHIFT_JIS_2004 "ku" code indicated by second byte
 * *ku = 0: "ku" = even
 * *ku = 1: "ku" = odd
 */
export function get_ten(b: number, ku: Arr<number>): number {
  let ten: number = 0;
  if (b >= 0x40 && b <= 0x7e) {
    ten = b - 0x3f;
    ku[0] = 1;
  } else if (b >= 0x80 && b <= 0x9e) {
    ten = b - 0x40;
    ku[0] = 1;
  } else if (b >= 0x9f && b <= 0xfc) {
    ten = b - 0x9e;
    ku[0] = 0;
  } else {
    ten = -1; // error
    ku[0] = 0; // keep compiler quiet
  }
  return ten;
}

/** SHIFT_JIS_2004 ---> EUC_JIS_2004 */
export function shift_jis_20042euc_jis_2004(sjis_in: Ptr, p_in: Ptr, len: number, noError: boolean): number {
  let sjis$ = memOf(sjis_in), sjis = offOf(sjis_in);
  let p$ = memOf(p_in), p = offOf(p_in);
  const start: Ptr = ptrTo(sjis$, sjis);
  let c1: number = 0;
  let ku: number = 0;
  let ten: number = 0;
  const kubun = [0];
  let plane: number = 0;
  let l: number = 0;
  while (len > 0) {
    c1 = sjis$.u8[sjis];
    if ((c1 & 0xff & 0x80) === 0) {
      // ASCII
      if (c1 === 0) {
        if (noError) {
          break;
        }
        report_invalid_encoding(PG_SHIFT_JIS_2004, ptrTo(sjis$, sjis), len);
      }
      p$.u8[p++] = c1 & 0xff;
      sjis++;
      len--;
      continue;
    }
    l = pg_encoding_verifymbchar(PG_SHIFT_JIS_2004, ptrTo(sjis$, sjis), len);
    if (l < 0 || l > len) {
      if (noError) {
        break;
      }
      report_invalid_encoding(PG_SHIFT_JIS_2004, ptrTo(sjis$, sjis), len);
    }
    if (c1 >= 0xa1 && c1 <= 0xdf && l === 1) {
      // JIS X0201 (1 byte kana)
      p$.u8[p++] = SS2;
      p$.u8[p++] = c1 & 0xff;
    } else if (l === 2) {
      const c2: number = sjis$.u8[sjis + 1];
      plane = 1;
      ku = 1;
      ten = 1;
      // JIS X 0213
      if (c1 >= 0x81 && c1 <= 0x9f) {
        // plane 1 1ku-62ku
        ku = (c1 << 1) - 0x100;
        ten = get_ten(c2, kubun);
        if (ten < 0) {
          if (noError) {
            break;
          }
          report_invalid_encoding(PG_SHIFT_JIS_2004, ptrTo(sjis$, sjis), len);
        }
        ku -= kubun[0];
      } else if (c1 >= 0xe0 && c1 <= 0xef) {
        // plane 1 62ku-94ku
        ku = (c1 << 1) - 0x180;
        ten = get_ten(c2, kubun);
        if (ten < 0) {
          if (noError) {
            break;
          }
          report_invalid_encoding(PG_SHIFT_JIS_2004, ptrTo(sjis$, sjis), len);
        }
        ku -= kubun[0];
      } else if (c1 >= 0xf0 && c1 <= 0xf3) {
        // plane 2
        // 1,3,4,5,8,12,13,14,15 ku
        plane = 2;
        ten = get_ten(c2, kubun);
        if (ten < 0) {
          if (noError) {
            break;
          }
          report_invalid_encoding(PG_SHIFT_JIS_2004, ptrTo(sjis$, sjis), len);
        }
        switch (c1) {
          case 0xf0:
            ku = kubun[0] === 0 ? 8 : 1;
            break;
          case 0xf1:
            ku = kubun[0] === 0 ? 4 : 3;
            break;
          case 0xf2:
            ku = kubun[0] === 0 ? 12 : 5;
            break;
          default:
            ku = kubun[0] === 0 ? 14 : 13;
            break;
        }
      } else if (c1 >= 0xf4 && c1 <= 0xfc) {
        // plane 2 78-94ku
        plane = 2;
        ten = get_ten(c2, kubun);
        if (ten < 0) {
          if (noError) {
            break;
          }
          report_invalid_encoding(PG_SHIFT_JIS_2004, ptrTo(sjis$, sjis), len);
        }
        if (c1 === 0xf4 && kubun[0] === 1) {
          ku = 15;
        } else {
          ku = (c1 << 1) - 0x19a - kubun[0];
        }
      } else {
        if (noError) {
          break;
        }
        report_invalid_encoding(PG_SHIFT_JIS_2004, ptrTo(sjis$, sjis), len);
      }
      if (plane === 2) {
        p$.u8[p++] = SS3;
      }
      p$.u8[p++] = ku + 0xa0 & 0xff;
      p$.u8[p++] = ten + 0xa0 & 0xff;
    }
    sjis += l;
    len -= l;
  }
  p$.u8[p] = 0 /* \x0 */;
  return sjis - start.$o | 0;
}

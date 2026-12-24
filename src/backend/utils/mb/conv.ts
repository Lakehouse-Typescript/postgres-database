//   Utility functions for conversion procs.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/utils/mb/conv.c
import { errcode, errmsg } from '../error/elog.ts';
import { report_invalid_encoding, report_untranslatable_char } from './mbutils.ts';
import { pg_encoding_verifymbchar, pg_utf8_islegal, pg_utf_mblen_private } from '../../../common/wchar.ts';
import { HIGHBIT } from '../../../include/c.ts';
import { PG_UNUSED_1, PG_UTF8, _PG_LAST_ENCODING_, pg_local_to_utf_combined, pg_utf_to_local_combined } from '../../../include/mb/pg_wchar.ts';
import { Arr, Ptr, asArr, memOf, offOf, ptrTo, scalarBox, subArr, typed, unpack } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { bsearch } from '../../../runtime/libc.ts';
import type { pg_mb_radix_tree, utf_local_conversion_func } from '../../../include/mb/pg_wchar.ts';

/** For error reports. */
const $c = 'conv.c';

/**
 * local2local: a generic single byte charset encoding
 * conversion between two ASCII-superset encodings.
 *
 * l points to the source string of length len
 * p is the output area (must be large enough!)
 * src_encoding is the PG identifier for the source encoding
 * dest_encoding is the PG identifier for the target encoding
 * tab holds conversion entries for the source charset
 * starting from 128 (0x80). each entry in the table holds the corresponding
 * code point for the target charset, or 0 if there is no equivalent code.
 *
 * Returns the number of input bytes consumed.  If noError is true, this can
 * be less than 'len'.
 */
export function local2local(l_in: Ptr, p_in: Ptr, len: number, src_encoding: number, dest_encoding: number, tab: Ptr, noError: boolean): number {
  let l$ = memOf(l_in), l = offOf(l_in);
  let p$ = memOf(p_in), p = offOf(p_in);
  const start: Ptr = ptrTo(l$, l);
  let c1: number = 0;
  let c2: number = 0;
  while (len > 0) {
    c1 = l$.u8[l];
    if (c1 === 0) {
      if (noError) {
        break;
      }
      report_invalid_encoding(src_encoding, ptrTo(l$, l), len);
    }
    if ((c1 & 0x80) === 0) {
      p$.u8[p++] = c1;
    } else {
      c2 = tab.$m.u8[tab.$o + (c1 - HIGHBIT)];
      if (c2) {
        p$.u8[p++] = c2;
      } else {
        if (noError) {
          break;
        }
        report_untranslatable_char(src_encoding, dest_encoding, ptrTo(l$, l), len);
      }
    }
    l++;
    len--;
  }
  p$.u8[p] = 0 /* \x0 */;
  return l - start.$o | 0;
}

/**
 * comparison routine for bsearch()
 * this routine is intended for combined UTF8 -> local code
 */
export function compare3(p1: any, p2: any): number {
  let s1: number = 0;
  let s2: number = 0;
  let d1: number = 0;
  let d2: number = 0;
  s1 = asArr(p1, "u32")[0];
  s2 = subArr(asArr(p1, "u32"), 1)[0];
  d1 = p2.utf1;
  d2 = p2.utf2;
  return s1 > d1 || s1 === d1 && s2 > d2 ? 1 : s1 === d1 && s2 === d2 ? 0 : -1;
}

/**
 * comparison routine for bsearch()
 * this routine is intended for local code -> combined UTF8
 */
export function compare4(p1: any, p2: any): number {
  let v1: number = 0;
  let v2: number = 0;
  v1 = asArr(p1, "u32")[0];
  v2 = p2.code;
  return v1 > v2 ? 1 : v1 === v2 ? 0 : -1;
}

/** store 32bit character representation into multibyte stream */
export function store_coded_char(dest_in: Ptr, code: number): Ptr {
  let dest$ = memOf(dest_in), dest = offOf(dest_in);
  if ((code & 0xff000000) >>> 0) {
    dest$.u8[dest++] = code >>> 24 & 0xff;
  }
  if (code & 0xff0000) {
    dest$.u8[dest++] = code >>> 16 & 0xff;
  }
  if (code & 0xff00) {
    dest$.u8[dest++] = code >>> 8 & 0xff;
  }
  if (code & 0xff) {
    dest$.u8[dest++] = code & 0xff;
  }
  return ptrTo(dest$, dest);
}

/**
 * Convert a character using a conversion radix tree.
 *
 * 'l' is the length of the input character in bytes, and b1-b4 are
 * the input character's bytes.
 */
export function pg_mb_radix_conv(rt: pg_mb_radix_tree, l: number, b1: number, b2: number, b3: number, b4: number): number {
  if (l === 4) {
    // 4-byte code
    // check code validity
    if (b1 < rt.b4_1_lower || b1 > rt.b4_1_upper || b2 < rt.b4_2_lower || b2 > rt.b4_2_upper || b3 < rt.b4_3_lower || b3 > rt.b4_3_upper || b4 < rt.b4_4_lower || b4 > rt.b4_4_upper) {
      return 0;
    }
    // perform lookup
    if (unpack(rt.chars32)) {
      let idx: number = rt.b4root;
      idx = unpack(rt.chars32)[(((b1 + idx) >>> 0) - rt.b4_1_lower) >>> 0];
      idx = unpack(rt.chars32)[(((b2 + idx) >>> 0) - rt.b4_2_lower) >>> 0];
      idx = unpack(rt.chars32)[(((b3 + idx) >>> 0) - rt.b4_3_lower) >>> 0];
      return unpack(rt.chars32)[(((b4 + idx) >>> 0) - rt.b4_4_lower) >>> 0];
    } else {
      let idx: number = rt.b4root & 0xffff;
      idx = unpack(rt.chars16)[b1 + idx - rt.b4_1_lower];
      idx = unpack(rt.chars16)[b2 + idx - rt.b4_2_lower];
      idx = unpack(rt.chars16)[b3 + idx - rt.b4_3_lower];
      return unpack(rt.chars16)[b4 + idx - rt.b4_4_lower];
    }
  } else if (l === 3) {
    // 3-byte code
    // check code validity
    if (b2 < rt.b3_1_lower || b2 > rt.b3_1_upper || b3 < rt.b3_2_lower || b3 > rt.b3_2_upper || b4 < rt.b3_3_lower || b4 > rt.b3_3_upper) {
      return 0;
    }
    // perform lookup
    if (unpack(rt.chars32)) {
      let idx: number = rt.b3root;
      idx = unpack(rt.chars32)[(((b2 + idx) >>> 0) - rt.b3_1_lower) >>> 0];
      idx = unpack(rt.chars32)[(((b3 + idx) >>> 0) - rt.b3_2_lower) >>> 0];
      return unpack(rt.chars32)[(((b4 + idx) >>> 0) - rt.b3_3_lower) >>> 0];
    } else {
      let idx: number = rt.b3root & 0xffff;
      idx = unpack(rt.chars16)[b2 + idx - rt.b3_1_lower];
      idx = unpack(rt.chars16)[b3 + idx - rt.b3_2_lower];
      return unpack(rt.chars16)[b4 + idx - rt.b3_3_lower];
    }
  } else if (l === 2) {
    // 2-byte code
    // check code validity - first byte
    if (b3 < rt.b2_1_lower || b3 > rt.b2_1_upper || b4 < rt.b2_2_lower || b4 > rt.b2_2_upper) {
      return 0;
    }
    // perform lookup
    if (unpack(rt.chars32)) {
      let idx: number = rt.b2root;
      idx = unpack(rt.chars32)[(((b3 + idx) >>> 0) - rt.b2_1_lower) >>> 0];
      return unpack(rt.chars32)[(((b4 + idx) >>> 0) - rt.b2_2_lower) >>> 0];
    } else {
      let idx: number = rt.b2root & 0xffff;
      idx = unpack(rt.chars16)[b3 + idx - rt.b2_1_lower];
      return unpack(rt.chars16)[b4 + idx - rt.b2_2_lower];
    }
  } else if (l === 1) {
    // 1-byte code
    // check code validity - first byte
    if (b4 < rt.b1_lower || b4 > rt.b1_upper) {
      return 0;
    }
    // perform lookup
    if (unpack(rt.chars32)) {
      return unpack(rt.chars32)[(((b4 + rt.b1root) >>> 0) - rt.b1_lower) >>> 0];
    } else {
      return unpack(rt.chars16)[(((b4 + rt.b1root) >>> 0) - rt.b1_lower) >>> 0];
    }
  }
  return 0; // shouldn't happen
}

/**
 * UTF8 ---> local code
 *
 * utf: input string in UTF8 encoding (need not be null-terminated)
 * len: length of input string (in bytes)
 * iso: pointer to the output area (must be large enough!)
 *     (output string will be null-terminated)
 * map: conversion map for single characters
 * cmap: conversion map for combined characters
 *     (optional, pass NULL if none)
 * cmapsize: number of entries in the conversion map for combined characters
 *     (optional, pass 0 if none)
 * conv_func: algorithmic encoding conversion function
 *     (optional, pass NULL if none)
 * encoding: PG identifier for the local encoding
 *
 * For each character, the cmap (if provided) is consulted first; if no match,
 * the map is consulted next; if still no match, the conv_func (if provided)
 * is applied.  An error is raised if no match is found.
 *
 * See pg_wchar.h for more details about the data structures used here.
 *
 * Returns the number of input bytes consumed.  If noError is true, this can
 * be less than 'len'.
 */
export function UtfToLocal(utf_in: Ptr, len: number, iso_in: Ptr, map: pg_mb_radix_tree, cmap: pg_utf_to_local_combined, cmapsize: number, conv_func: utf_local_conversion_func, encoding: number, noError: boolean): number {
  let $tmp: Ptr;
  let utf$ = memOf(utf_in), utf = offOf(utf_in);
  let iso$ = memOf(iso_in), iso = offOf(iso_in);
  let iutf: number = 0;
  let l: number = 0;
  let cp: pg_utf_to_local_combined = null;
  const start: Ptr = ptrTo(utf$, utf);
  if (!(encoding >= 0 && encoding < _PG_LAST_ENCODING_ && encoding !== PG_UNUSED_1)) {
    throw ereport(21, $c, 282, 'UtfToLocal')(errcode(50856066), errmsg("invalid encoding number: %d", encoding));
  }
  for (; len > 0; len -= l) {
    let b1: number = 0;
    let b2: number = 0;
    let b3: number = 0;
    let b4: number = 0;
    // "break" cases all represent errors
    if (utf$.u8[utf] === 0 /* \x0 */) {
      break;
    }
    l = pg_utf_mblen_private(ptrTo(utf$, utf));
    if (len < l) {
      break;
    }
    if (!pg_utf8_islegal(ptrTo(utf$, utf), l)) {
      break;
    }
    if (l === 1) {
      // ASCII case is easy, assume it's one-to-one conversion
      iso$.u8[iso++] = utf$.u8[utf++];
      continue;
    }
    // collect coded char of length l
    if (l === 2) {
      b3 = utf$.u8[utf++];
      b4 = utf$.u8[utf++];
    } else if (l === 3) {
      b2 = utf$.u8[utf++];
      b3 = utf$.u8[utf++];
      b4 = utf$.u8[utf++];
    } else if (l === 4) {
      b1 = utf$.u8[utf++];
      b2 = utf$.u8[utf++];
      b3 = utf$.u8[utf++];
      b4 = utf$.u8[utf++];
    } else {
      throw elog(21, $c, 332, 'UtfToLocal')("unsupported character length %d", l);
      iutf = 0; // keep compiler quiet
    }
    iutf = (b1 << 24 | b2 << 16 | b3 << 8 | b4) >>> 0;
    // First, try with combined map if possible
    if (cmap !== null && len > l) {
      const utf_save: Ptr = ptrTo(utf$, utf);
      const len_save: number = len;
      const l_save: number = l;
      // collect next character, same as above
      len -= l;
      l = pg_utf_mblen_private(ptrTo(utf$, utf));
      if (len < l) {
        // need more data to decide if this is a combined char
        utf -= l_save;
        break;
      }
      if (!pg_utf8_islegal(ptrTo(utf$, utf), l)) {
        if (!noError) {
          report_invalid_encoding(PG_UTF8, ptrTo(utf$, utf), len);
        }
        utf -= l_save;
        break;
      }
      // We assume ASCII character cannot be in combined map
      if (l > 1) {
        let iutf2: number = 0;
        if (l === 2) {
          iutf2 = utf$.u8[utf++] << 8 >>> 0;
          iutf2 = (iutf2 | utf$.u8[utf++]) >>> 0;
        } else if (l === 3) {
          iutf2 = utf$.u8[utf++] << 16 >>> 0;
          iutf2 = (iutf2 | utf$.u8[utf++] << 8 >>> 0) >>> 0;
          iutf2 = (iutf2 | utf$.u8[utf++]) >>> 0;
        } else if (l === 4) {
          iutf2 = utf$.u8[utf++] << 24 >>> 0;
          iutf2 = (iutf2 | utf$.u8[utf++] << 16 >>> 0) >>> 0;
          iutf2 = (iutf2 | utf$.u8[utf++] << 8 >>> 0) >>> 0;
          iutf2 = (iutf2 | utf$.u8[utf++]) >>> 0;
        } else {
          throw elog(21, $c, 389, 'UtfToLocal')("unsupported character length %d", l);
          iutf2 = 0; // keep compiler quiet
        }
        const cutf = new Uint32Array(2);
        cutf[0] = iutf;
        cutf[1] = iutf2;
        cp = bsearch(typed(cutf, "u32"), cmap, cmapsize, pg_utf_to_local_combined.$size, compare3);
        if (cp) {
          iso$ = memOf($tmp = store_coded_char(ptrTo(iso$, iso), cp.code)), iso = offOf($tmp);
          continue;
        }
      }
      // fail, so back up to reprocess second character next time
      utf$ = memOf(utf_save), utf = offOf(utf_save);
      len = len_save;
      l = l_save;
    }
    // Now check ordinary map
    if (map) {
      const converted: number = pg_mb_radix_conv(map, l, b1, b2, b3, b4);
      if (converted) {
        iso$ = memOf($tmp = store_coded_char(ptrTo(iso$, iso), converted)), iso = offOf($tmp);
        continue;
      }
    }
    // if there's a conversion function, try that
    if (conv_func) {
      const converted: number = conv_func(iutf);
      if (converted) {
        iso$ = memOf($tmp = store_coded_char(ptrTo(iso$, iso), converted)), iso = offOf($tmp);
        continue;
      }
    }
    // failed to translate this character
    utf -= l;
    if (noError) {
      break;
    }
    report_untranslatable_char(PG_UTF8, encoding, ptrTo(utf$, utf), len);
  }
  // if we broke out of loop early, must be invalid input
  if (len > 0 && !noError) {
    report_invalid_encoding(PG_UTF8, ptrTo(utf$, utf), len);
  }
  iso$.u8[iso] = 0 /* \x0 */;
  return utf - start.$o | 0;
}

/**
 * local code ---> UTF8
 *
 * iso: input string in local encoding (need not be null-terminated)
 * len: length of input string (in bytes)
 * utf: pointer to the output area (must be large enough!)
 *     (output string will be null-terminated)
 * map: conversion map for single characters
 * cmap: conversion map for combined characters
 *     (optional, pass NULL if none)
 * cmapsize: number of entries in the conversion map for combined characters
 *     (optional, pass 0 if none)
 * conv_func: algorithmic encoding conversion function
 *     (optional, pass NULL if none)
 * encoding: PG identifier for the local encoding
 *
 * For each character, the map is consulted first; if no match, the cmap
 * (if provided) is consulted next; if still no match, the conv_func
 * (if provided) is applied.  An error is raised if no match is found.
 *
 * See pg_wchar.h for more details about the data structures used here.
 *
 * Returns the number of input bytes consumed.  If noError is true, this can
 * be less than 'len'.
 */
export function LocalToUtf(iso_in: Ptr, len: number, utf_in: Ptr, map: pg_mb_radix_tree, cmap: pg_local_to_utf_combined, cmapsize: number, conv_func: utf_local_conversion_func, encoding: number, noError: boolean): number {
  let $tmp: Ptr;
  let iso$ = memOf(iso_in), iso = offOf(iso_in);
  let utf$ = memOf(utf_in), utf = offOf(utf_in);
  const iiso = scalarBox("u32", 0);
  let l: number = 0;
  let cp: pg_local_to_utf_combined = null;
  const start: Ptr = ptrTo(iso$, iso);
  if (!(encoding >= 0 && encoding < _PG_LAST_ENCODING_ && encoding !== PG_UNUSED_1)) {
    throw ereport(21, $c, 493, 'LocalToUtf')(errcode(50856066), errmsg("invalid encoding number: %d", encoding));
  }
  for (; len > 0; len -= l) {
    let b1: number = 0;
    let b2: number = 0;
    let b3: number = 0;
    let b4: number = 0;
    // "break" cases all represent errors
    if (iso$.u8[iso] === 0 /* \x0 */) {
      break;
    }
    if ((iso$.u8[iso] & 0x80) === 0) {
      // ASCII case is easy, assume it's one-to-one conversion
      utf$.u8[utf++] = iso$.u8[iso++];
      l = 1;
      continue;
    }
    l = pg_encoding_verifymbchar(encoding, ptrTo(iso$, iso), len);
    if (l < 0) {
      break;
    }
    // collect coded char of length l
    if (l === 1) {
      b4 = iso$.u8[iso++];
    } else if (l === 2) {
      b3 = iso$.u8[iso++];
      b4 = iso$.u8[iso++];
    } else if (l === 3) {
      b2 = iso$.u8[iso++];
      b3 = iso$.u8[iso++];
      b4 = iso$.u8[iso++];
    } else if (l === 4) {
      b1 = iso$.u8[iso++];
      b2 = iso$.u8[iso++];
      b3 = iso$.u8[iso++];
      b4 = iso$.u8[iso++];
    } else {
      throw elog(21, $c, 543, 'LocalToUtf')("unsupported character length %d", l);
      iiso[0] = 0; // keep compiler quiet
    }
    iiso[0] = (b1 << 24 | b2 << 16 | b3 << 8 | b4) >>> 0;
    if (map) {
      const converted: number = pg_mb_radix_conv(map, l, b1, b2, b3, b4);
      if (converted) {
        utf$ = memOf($tmp = store_coded_char(ptrTo(utf$, utf), converted)), utf = offOf($tmp);
        continue;
      }
      // If there's a combined character map, try that
      if (cmap) {
        cp = bsearch(typed(iiso, "u32"), cmap, cmapsize, pg_local_to_utf_combined.$size, compare4);
        if (cp) {
          utf$ = memOf($tmp = store_coded_char(ptrTo(utf$, utf), cp.utf1)), utf = offOf($tmp);
          utf$ = memOf($tmp = store_coded_char(ptrTo(utf$, utf), cp.utf2)), utf = offOf($tmp);
          continue;
        }
      }
    }
    // if there's a conversion function, try that
    if (conv_func) {
      const converted: number = conv_func(iiso[0]);
      if (converted) {
        utf$ = memOf($tmp = store_coded_char(ptrTo(utf$, utf), converted)), utf = offOf($tmp);
        continue;
      }
    }
    // failed to translate this character
    iso -= l;
    if (noError) {
      break;
    }
    report_untranslatable_char(encoding, PG_UTF8, ptrTo(iso$, iso), len);
  }
  // if we broke out of loop early, must be invalid input
  if (len > 0 && !noError) {
    report_invalid_encoding(encoding, ptrTo(iso$, iso), len);
  }
  utf$.u8[utf] = 0 /* \x0 */;
  return iso - start.$o | 0;
}

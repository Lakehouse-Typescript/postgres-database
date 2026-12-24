// unicode_case.c
//   Unicode case mapping and case conversion.
//
// Portions Copyright (c) 2017-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/common/unicode_case.c
import { pg_u_prop_case_ignorable, pg_u_prop_cased } from './unicode_category.ts';
import { CaseFold, CaseLower, CaseTitle, CaseUpper, MAX_CASE_EXPANSION, PG_U_FINAL_SIGMA } from '../include/common/unicode_case_table.ts';
import { case_index, case_map_fold, case_map_lower, case_map_special, case_map_title, case_map_upper, special_case } from '../include/common/unicode_case_table.inline.ts';
import { unicode_to_utf8, unicode_utf8len, utf8_to_unicode } from '../include/mb/pg_wchar.inline.ts';
import { Arr, Ptr, memcpy } from '../runtime/c.ts';
import { asciiCase } from '../runtime/libc.ts';
import type { WordBoundaryNext } from '../include/common/unicode_case.ts';
import type { CaseKind } from '../include/common/unicode_case_table.ts';

export type CaseMapResult = number;
export const CASEMAP_SELF: number = 0;
export const CASEMAP_SIMPLE: number = 1;
export const CASEMAP_SPECIAL: number = 2;

// Map for each case kind.
export const casekind_map: Arr<Arr<number>> = [case_map_lower, case_map_title, case_map_upper, case_map_fold];

export function unicode_lowercase_simple(code: number): number {
  const cp: number = find_case_map(code, case_map_lower);
  return cp !== 0 ? cp : code;
}

export function unicode_titlecase_simple(code: number): number {
  const cp: number = find_case_map(code, case_map_title);
  return cp !== 0 ? cp : code;
}

export function unicode_uppercase_simple(code: number): number {
  const cp: number = find_case_map(code, case_map_upper);
  return cp !== 0 ? cp : code;
}

export function unicode_casefold_simple(code: number): number {
  const cp: number = find_case_map(code, case_map_fold);
  return cp !== 0 ? cp : code;
}

/**
 * unicode_strlower()
 *
 * Convert src to lowercase, and return the result length (not including
 * terminating NUL).
 *
 * String src must be encoded in UTF-8.
 *
 * Result string is stored in dst, truncating if larger than dstsize. If
 * dstsize is greater than the result length, dst will be NUL-terminated;
 * otherwise not.
 *
 * If dstsize is zero, dst may be NULL. This is useful for calculating the
 * required buffer size before allocating.
 *
 * If full is true, use special case mappings if available and if the
 * conditions are satisfied.
 */
export function unicode_strlower(dst: Ptr, dstsize: number, src: Ptr, srclen: number, full: boolean): number {
  return convert_case(dst, dstsize, src, srclen, CaseLower, full, null, null);
}

/**
 * unicode_strtitle()
 *
 * Convert src to titlecase, and return the result length (not including
 * terminating NUL).
 *
 * String src must be encoded in UTF-8.
 *
 * Result string is stored in dst, truncating if larger than dstsize. If
 * dstsize is greater than the result length, dst will be NUL-terminated;
 * otherwise not.
 *
 * If dstsize is zero, dst may be NULL. This is useful for calculating the
 * required buffer size before allocating.
 *
 * If full is true, use special case mappings if available and if the
 * conditions are satisfied. Otherwise, use only simple mappings and use
 * uppercase instead of titlecase.
 *
 * Titlecasing requires knowledge about word boundaries, which is provided by
 * the callback wbnext. A word boundary is the offset of the start of a word
 * or the offset of the character immediately following a word.
 *
 * The caller is expected to initialize and free the callback state
 * wbstate. The callback should first return offset 0 for the first boundary;
 * then the offset of each subsequent word boundary; then the total length of
 * the string to indicate the final boundary.
 */
export function unicode_strtitle(dst: Ptr, dstsize: number, src: Ptr, srclen: number, full: boolean, wbnext: WordBoundaryNext, wbstate: any): number {
  return convert_case(dst, dstsize, src, srclen, CaseTitle, full, wbnext, wbstate);
}

/**
 * unicode_strupper()
 *
 * Convert src to uppercase, and return the result length (not including
 * terminating NUL).
 *
 * String src must be encoded in UTF-8.
 *
 * Result string is stored in dst, truncating if larger than dstsize. If
 * dstsize is greater than the result length, dst will be NUL-terminated;
 * otherwise not.
 *
 * If dstsize is zero, dst may be NULL. This is useful for calculating the
 * required buffer size before allocating.
 *
 * If full is true, use special case mappings if available and if the
 * conditions are satisfied.
 */
export function unicode_strupper(dst: Ptr, dstsize: number, src: Ptr, srclen: number, full: boolean): number {
  return convert_case(dst, dstsize, src, srclen, CaseUpper, full, null, null);
}

/**
 * unicode_strfold()
 *
 * Case fold src, and return the result length (not including terminating
 * NUL).
 *
 * String src must be encoded in UTF-8.
 *
 * Result string is stored in dst, truncating if larger than dstsize. If
 * dstsize is greater than the result length, dst will be NUL-terminated;
 * otherwise not.
 *
 * If dstsize is zero, dst may be NULL. This is useful for calculating the
 * required buffer size before allocating.
 */
export function unicode_strfold(dst: Ptr, dstsize: number, src: Ptr, srclen: number, full: boolean): number {
  return convert_case(dst, dstsize, src, srclen, CaseFold, full, null, null);
}

/** local version of pg_utf_mblen() to be inlinable */
export function utf8_mblen(s: Ptr): number {
  if ((s.$m.u8[s.$o] & 0x80) === 0) {
    return 1;
  } else if ((s.$m.u8[s.$o] & 0xe0) === 0xc0) {
    return 2;
  } else if ((s.$m.u8[s.$o] & 0xf0) === 0xe0) {
    return 3;
  } else if ((s.$m.u8[s.$o] & 0xf8) === 0xf0) {
    return 4;
  } else {
    return -1;
  }
}

/**
 * Implement Unicode Default Case Conversion algorithm.
 *
 * If str_casekind is CaseLower or CaseUpper, map each character in the string
 * for which a mapping is available.
 *
 * If str_casekind is CaseTitle, maps characters found on a word boundary to
 * titlecase (or uppercase if full is false) and other characters to
 * lowercase. NB: does not currently implement the Unicode behavior in which
 * the word boundary is adjusted to the next Cased character. That behavior
 * could be implemented as an option, but it doesn't match the default
 * behavior of ICU, nor does it match the documented behavior of INITCAP().
 *
 * If full is true, use special mappings for relevant characters, which can
 * map a single codepoint to multiple codepoints, or depend on conditions.
 */
export function convert_case(dst: Ptr, dstsize: number, src: Ptr, srclen: number, str_casekind: CaseKind, full: boolean, wbnext: WordBoundaryNext, wbstate: any): number {
  // character CaseKind varies while titlecasing
  let chr_casekind: CaseKind = str_casekind;
  let srcoff: number = 0;
  let result_len: number = 0;
  let boundary: number = 0;
  if (str_casekind !== CaseTitle && srclen < dstsize && asciiCase(dst, src, srclen, str_casekind === CaseUpper ? 97 : 65)) {
    return srclen;
  }
  if (str_casekind === CaseTitle) {
    boundary = wbnext(wbstate); // start of text is always a boundary
  }
  while (srcoff < srclen) {
    const u1len: number = utf8_mblen(src.$add(srcoff));
    let u1: number = 0;
    const simple = [0];
    const special = [null] as Arr<Arr<number>>;
    let casemap_result: number = 0;
    // invalid UTF8
    if (u1len < 0 || srcoff + u1len > srclen) {
      break;
    }
    u1 = utf8_to_unicode(src.$add(srcoff));
    if (str_casekind === CaseTitle) {
      if (srcoff === boundary) {
        chr_casekind = (full ? CaseTitle : CaseUpper) >>> 0;
        boundary = wbnext(wbstate);
      } else {
        chr_casekind = CaseLower;
      }
    }
    casemap_result = casemap(u1, chr_casekind, full, src, srclen, srcoff, simple, special);
    switch (casemap_result) {
      case CASEMAP_SELF:
        // no mapping; copy bytes from src
        if (result_len + u1len <= dstsize) {
          memcpy(dst.$add(result_len), src.$add(srcoff), u1len);
        }
        result_len += u1len;
        break;
      case CASEMAP_SIMPLE:
        {
          // replace with single character
          const u2: number = simple[0];
          const u2len: number = unicode_utf8len(u2) >>> 0;
          if (result_len + u2len <= dstsize) {
            unicode_to_utf8(u2, dst.$add(result_len));
          }
          result_len += u2len;
        }
        break;
      case CASEMAP_SPECIAL:
        // replace with up to MAX_CASE_EXPANSION characters
        for (let i: number = 0; i < MAX_CASE_EXPANSION && special[0][i] !== 0; i++) {
          const u2: number = special[0][i];
          const u2len: number = unicode_utf8len(u2);
          if (result_len + u2len <= dstsize) {
            unicode_to_utf8(u2, dst.$add(result_len));
          }
          result_len += u2len;
        }
        break;
    }
    srcoff += u1len;
  }
  if (result_len < dstsize) {
    dst.$m.i8[dst.$o + result_len] = 0 /* \x0 */;
  }
  return result_len;
}

/**
 * Check that the condition matches Final_Sigma, described in Unicode Table
 * 3-17. The character at the given offset must be directly preceded by a
 * Cased character, and must not be directly followed by a Cased character.
 *
 * Case_Ignorable characters are ignored. Neither beginning of string nor end
 * of string are considered Cased characters. NB: some characters may be both
 * Cased and Case_Ignorable, in which case they are ignored.
 */
export function check_final_sigma(str: Ptr, len: number, offset: number): boolean {
  let preceded_by_cased: boolean = false;
  let followed_by_cased: boolean = false;
  let curr: number = 0;
  let ulen: number = 0;
  // iterate backwards looking for preceding character
  for (let i: number = offset; i > 0; ) {
    // skip backwards through continuation bytes
    i--;
    if ((str.$m.u8[str.$o + i] & 0xc0) === 0x80) {
      continue;
    }
    // now at leading byte of previous sequence
    ulen = utf8_mblen(str.$add(i));
    // invalid UTF8
    if (ulen < 0 || i + ulen > len) {
      return false;
    }
    curr = utf8_to_unicode(str.$add(i));
    if (!pg_u_prop_case_ignorable(curr)) {
      preceded_by_cased = pg_u_prop_cased(curr);
      break;
    }
  }
  ulen = utf8_mblen(str.$add(offset));
  // iterate forward looking for following character
  for (let i: number = offset + ulen; i < len; ) {
    ulen = utf8_mblen(str.$add(i));
    // invalid UTF8
    if (ulen < 0 || i + ulen > len) {
      return false;
    }
    curr = utf8_to_unicode(str.$add(i));
    if (!pg_u_prop_case_ignorable(curr)) {
      followed_by_cased = pg_u_prop_cased(curr);
      break;
    }
    i += ulen;
  }
  return preceded_by_cased && !followed_by_cased;
}

/**
 * Unicode allows for special casing to be applied only under certain
 * circumstances. The only currently-supported condition is Final_Sigma.
 */
export function check_special_conditions(conditions: number, str: Ptr, len: number, offset: number): boolean {
  if (conditions === 0) {
    return true;
  } else if (conditions === PG_U_FINAL_SIGMA) {
    return check_final_sigma(str, len, offset);
  }
  // no other conditions supported
  return false;
}

/**
 * Map the given character to the requested case.
 *
 * If full is true, and a special case mapping is found and the conditions are
 * met, 'special' is set to the mapping result (which is an array of up to
 * MAX_CASE_EXPANSION characters) and CASEMAP_SPECIAL is returned.
 *
 * Otherwise, search for a simple mapping, and if found, set 'simple' to the
 * result and return CASEMAP_SIMPLE.
 *
 * If no mapping is found, return CASEMAP_SELF, and the caller should copy the
 * character without modification.
 */
export function casemap(u1: number, casekind: CaseKind, full: boolean, src: Ptr, srclen: number, srcoff: number, simple: Arr<number>, special: Arr<Arr<number>>): number {
  let idx: number = 0;
  // Fast path for codepoints < 0x80
  if (u1 < 0x80) {
    // The first elements in all tables are reserved as 0 (as NULL). The
    // data starts at index 1, not 0.
    simple[0] = casekind_map[casekind][(u1 + 1) >>> 0];
    return CASEMAP_SIMPLE;
  }
  idx = case_index(u1);
  if (idx === 0) {
    return CASEMAP_SELF;
  }
  if (full && case_map_special.$m.u8[case_map_special.$o + idx] !== 0 && check_special_conditions(special_case[case_map_special.$m.u8[case_map_special.$o + idx]].conditions, src, srclen, srcoff)) {
    special[0] = special_case[case_map_special.$m.u8[case_map_special.$o + idx]].map[casekind];
    return CASEMAP_SPECIAL;
  }
  simple[0] = casekind_map[casekind][idx];
  return CASEMAP_SIMPLE;
}

/**
 * Find entry in simple case map.
 * If the entry does not exist, 0 will be returned.
 */
export function find_case_map(ucs: number, map: Arr<number>): number {
  // Fast path for codepoints < 0x80
  if (ucs < 0x80) {
    // The first elements in all tables are reserved as 0 (as NULL).
    return map[(ucs + 1) >>> 0];
  }
  return map[case_index(ucs)];
}

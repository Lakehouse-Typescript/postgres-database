import { Arr, Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';

export const MAX_CONVERSION_GROWTH = 4;
export const MAX_CONVERSION_INPUT_LENGTH = 16;
export const MAX_UNICODE_EQUIVALENT_STRING = 16;
export const MAX_MULTIBYTE_CHAR_LEN = 4;
export const SS2 = 142;
export const SS3 = 143;
export const LC_CNS11643_4 = 247;
export const LC_CNS11643_1 = 149;
export const LC_CNS11643_3 = 246;
export const LC_CNS11643_2 = 150;
export const LC_CNS11643_7 = 250;

/**
 * PostgreSQL encoding identifiers
 *
 * WARNING: If you add some encoding don't forget to update
 *     the pg_enc2name_tbl[] array (in src/common/encnames.c),
 *     the pg_enc2gettext_tbl[] array (in src/common/encnames.c) and
 *     the pg_wchar_table[] array (in src/common/wchar.c) and to check
 *     PG_ENCODING_BE_LAST macro.
 *
 * PG_SQL_ASCII is default encoding and must be = 0.
 *
 * XXX  We must avoid renumbering any backend encoding until libpq's major
 * version number is increased beyond 5; it turns out that the backend
 * encoding IDs are effectively part of libpq's ABI as far as 8.2 initdb and
 * psql are concerned.
 */

export const PG_SQL_ASCII: number = 0;
export const PG_EUC_JP: number = 1;
export const PG_EUC_CN: number = 2;
export const PG_EUC_KR: number = 3;
export const PG_EUC_TW: number = 4;
export const PG_EUC_JIS_2004: number = 5;
export const PG_UTF8: number = 6;
export const PG_UNUSED_1: number = 7;
export const PG_LATIN1: number = 8;
export const PG_LATIN2: number = 9;
export const PG_LATIN3: number = 10;
export const PG_LATIN4: number = 11;
export const PG_LATIN5: number = 12;
export const PG_LATIN6: number = 13;
export const PG_LATIN7: number = 14;
export const PG_LATIN8: number = 15;
export const PG_LATIN9: number = 16;
export const PG_LATIN10: number = 17;
export const PG_WIN1256: number = 18;
export const PG_WIN1258: number = 19;
export const PG_WIN866: number = 20;
export const PG_WIN874: number = 21;
export const PG_KOI8R: number = 22;
export const PG_WIN1251: number = 23;
export const PG_WIN1252: number = 24;
export const PG_ISO_8859_5: number = 25;
export const PG_ISO_8859_6: number = 26;
export const PG_ISO_8859_7: number = 27;
export const PG_ISO_8859_8: number = 28;
export const PG_WIN1250: number = 29;
export const PG_WIN1253: number = 30;
export const PG_WIN1254: number = 31;
export const PG_WIN1255: number = 32;
export const PG_WIN1257: number = 33;
export const PG_KOI8U: number = 34;
export const PG_SJIS: number = 35;
export const PG_BIG5: number = 36;
export const PG_GBK: number = 37;
export const PG_UHC: number = 38;
export const PG_GB18030: number = 39;
export const PG_JOHAB: number = 40;
export const PG_SHIFT_JIS_2004: number = 41;
export const _PG_LAST_ENCODING_: number = 42;
export type pg_wchar = number;
export type pg_enc = number;
export type mbcharacter_incrementer = (a0: Ptr, a1: number) => boolean;
export type utf_local_conversion_func = (a0: number) => number;
export type mb2wchar_with_len_converter = (a0: Ptr, a1: Arr<pg_wchar>, a2: number) => number;
export type wchar2mb_with_len_converter = (a0: Arr<pg_wchar>, a1: Ptr, a2: number) => number;
export type mblen_converter = (a0: Ptr) => number;
export type mbdisplaylen_converter = (a0: Ptr) => number;
export type mbchar_verifier = (a0: Ptr, a1: number) => number;
export type mbstr_verifier = (a0: Ptr, a1: number) => number;

/**
 * Table for mapping an encoding number to official encoding name and
 * possibly other subsidiary data.  Be careful to check encoding number
 * before accessing a table entry!
 *
 * if (PG_VALID_ENCODING(encoding))
 *   pg_enc2name_tbl[ encoding ];
 */
export class pg_enc2name extends Struct {
  name: Ptr = null;
  encoding: pg_enc = 0;
  $copy(s: any): void { this.name = s.name; this.encoding = s.encoding; }
  $clear(): void { this.name = null; this.encoding = 0; }
  static at(p: pg_enc2name, i: number): pg_enc2name { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["name", 0, "ptr", 0], ["encoding", 8, "e32", 0]];
}

export class pg_wchar_tbl extends Struct {
  mb2wchar_with_len: mb2wchar_with_len_converter = null;
  wchar2mb_with_len: wchar2mb_with_len_converter = null;
  /** get byte length of a char */
  mblen: mblen_converter = null;
  /** get display width of a char */
  dsplen: mbdisplaylen_converter = null;
  /** verify multibyte character */
  mbverifychar: mbchar_verifier = null;
  /** verify multibyte string */
  mbverifystr: mbstr_verifier = null;
  /** max bytes for a char in this encoding */
  maxmblen: number = 0;
  $copy(s: any): void { this.mb2wchar_with_len = s.mb2wchar_with_len; this.wchar2mb_with_len = s.wchar2mb_with_len; this.mblen = s.mblen; this.dsplen = s.dsplen; this.mbverifychar = s.mbverifychar; this.mbverifystr = s.mbverifystr; this.maxmblen = s.maxmblen; }
  $clear(): void { this.mb2wchar_with_len = null; this.wchar2mb_with_len = null; this.mblen = null; this.dsplen = null; this.mbverifychar = null; this.mbverifystr = null; this.maxmblen = 0; }
  static at(p: pg_wchar_tbl, i: number): pg_wchar_tbl { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["mb2wchar_with_len", 0, "ptr", 0], ["wchar2mb_with_len", 8, "ptr", 0], ["mblen", 16, "ptr", 0], ["dsplen", 24, "ptr", 0], ["mbverifychar", 32, "ptr", 0], ["mbverifystr", 40, "ptr", 0], ["maxmblen", 48, "i32", 0]];
}

/**
 * Radix tree for character conversion.
 *
 * Logically, this is actually four different radix trees, for 1-byte,
 * 2-byte, 3-byte and 4-byte inputs. The 1-byte tree is a simple lookup
 * table from source to target code. The 2-byte tree consists of two levels:
 * one lookup table for the first byte, where the value in the lookup table
 * points to a lookup table for the second byte. And so on.
 *
 * Physically, all the trees are stored in one big array, in 'chars16' or
 * 'chars32', depending on the maximum value that needs to be represented. For
 * each level in each tree, we also store lower and upper bound of allowed
 * values - values outside those bounds are considered invalid, and are left
 * out of the tables.
 *
 * In the intermediate levels of the trees, the values stored are offsets
 * into the chars[16|32] array.
 *
 * In the beginning of the chars[16|32] array, there is always a number of
 * zeros, so that you safely follow an index from an intermediate table
 * without explicitly checking for a zero. Following a zero any number of
 * times will always bring you to the dummy, all-zeros table in the
 * beginning. This helps to shave some cycles when looking up values.
 */
export class pg_mb_radix_tree extends Struct {
  chars16: Arr<number> = null;
  chars32: Arr<number> = null;
  /** offset of table in the chars[16|32] array */
  b1root: number = 0;
  /** min allowed value for a single byte input */
  b1_lower: number = 0;
  /** max allowed value for a single byte input */
  b1_upper: number = 0;
  /** offset of 1st byte's table */
  b2root: number = 0;
  /** min/max allowed value for 1st input byte */
  b2_1_lower: number = 0;
  b2_1_upper: number = 0;
  /** min/max allowed value for 2nd input byte */
  b2_2_lower: number = 0;
  b2_2_upper: number = 0;
  /** offset of 1st byte's table */
  b3root: number = 0;
  /** min/max allowed value for 1st input byte */
  b3_1_lower: number = 0;
  b3_1_upper: number = 0;
  /** min/max allowed value for 2nd input byte */
  b3_2_lower: number = 0;
  b3_2_upper: number = 0;
  /** min/max allowed value for 3rd input byte */
  b3_3_lower: number = 0;
  b3_3_upper: number = 0;
  /** offset of 1st byte's table */
  b4root: number = 0;
  /** min/max allowed value for 1st input byte */
  b4_1_lower: number = 0;
  b4_1_upper: number = 0;
  /** min/max allowed value for 2nd input byte */
  b4_2_lower: number = 0;
  b4_2_upper: number = 0;
  /** min/max allowed value for 3rd input byte */
  b4_3_lower: number = 0;
  b4_3_upper: number = 0;
  /** min/max allowed value for 4th input byte */
  b4_4_lower: number = 0;
  b4_4_upper: number = 0;
  $copy(s: any): void { this.chars16 = s.chars16; this.chars32 = s.chars32; this.b1root = s.b1root; this.b1_lower = s.b1_lower; this.b1_upper = s.b1_upper; this.b2root = s.b2root; this.b2_1_lower = s.b2_1_lower; this.b2_1_upper = s.b2_1_upper; this.b2_2_lower = s.b2_2_lower; this.b2_2_upper = s.b2_2_upper; this.b3root = s.b3root; this.b3_1_lower = s.b3_1_lower; this.b3_1_upper = s.b3_1_upper; this.b3_2_lower = s.b3_2_lower; this.b3_2_upper = s.b3_2_upper; this.b3_3_lower = s.b3_3_lower; this.b3_3_upper = s.b3_3_upper; this.b4root = s.b4root; this.b4_1_lower = s.b4_1_lower; this.b4_1_upper = s.b4_1_upper; this.b4_2_lower = s.b4_2_lower; this.b4_2_upper = s.b4_2_upper; this.b4_3_lower = s.b4_3_lower; this.b4_3_upper = s.b4_3_upper; this.b4_4_lower = s.b4_4_lower; this.b4_4_upper = s.b4_4_upper; }
  $clear(): void { this.chars16 = null; this.chars32 = null; this.b1root = 0; this.b1_lower = 0; this.b1_upper = 0; this.b2root = 0; this.b2_1_lower = 0; this.b2_1_upper = 0; this.b2_2_lower = 0; this.b2_2_upper = 0; this.b3root = 0; this.b3_1_lower = 0; this.b3_1_upper = 0; this.b3_2_lower = 0; this.b3_2_upper = 0; this.b3_3_lower = 0; this.b3_3_upper = 0; this.b4root = 0; this.b4_1_lower = 0; this.b4_1_upper = 0; this.b4_2_lower = 0; this.b4_2_upper = 0; this.b4_3_lower = 0; this.b4_3_upper = 0; this.b4_4_lower = 0; this.b4_4_upper = 0; }
  static at(p: pg_mb_radix_tree, i: number): pg_mb_radix_tree { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["chars16", 0, "ptr", 0], ["chars32", 8, "ptr", 0], ["b1root", 16, "u32", 0], ["b1_lower", 20, "u8", 0], ["b1_upper", 21, "u8", 0], ["b2root", 24, "u32", 0], ["b2_1_lower", 28, "u8", 0], ["b2_1_upper", 29, "u8", 0], ["b2_2_lower", 30, "u8", 0], ["b2_2_upper", 31, "u8", 0], ["b3root", 32, "u32", 0], ["b3_1_lower", 36, "u8", 0], ["b3_1_upper", 37, "u8", 0], ["b3_2_lower", 38, "u8", 0], ["b3_2_upper", 39, "u8", 0], ["b3_3_lower", 40, "u8", 0], ["b3_3_upper", 41, "u8", 0], ["b4root", 44, "u32", 0], ["b4_1_lower", 48, "u8", 0], ["b4_1_upper", 49, "u8", 0], ["b4_2_lower", 50, "u8", 0], ["b4_2_upper", 51, "u8", 0], ["b4_3_lower", 52, "u8", 0], ["b4_3_upper", 53, "u8", 0], ["b4_4_lower", 54, "u8", 0], ["b4_4_upper", 55, "u8", 0]];
}

/** UTF-8 to local code conversion map (for combined characters) */
export class pg_utf_to_local_combined extends Struct {
  /** UTF-8 code 1 */
  utf1: number = 0;
  /** UTF-8 code 2 */
  utf2: number = 0;
  /** local code */
  code: number = 0;
  $copy(s: any): void { this.utf1 = s.utf1; this.utf2 = s.utf2; this.code = s.code; }
  $clear(): void { this.utf1 = 0; this.utf2 = 0; this.code = 0; }
  static at(p: pg_utf_to_local_combined, i: number): pg_utf_to_local_combined { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 12;
  static $layout: Layout = [["utf1", 0, "u32", 0], ["utf2", 4, "u32", 0], ["code", 8, "u32", 0]];
}

/** local code to UTF-8 conversion map (for combined characters) */
export class pg_local_to_utf_combined extends Struct {
  /** local code */
  code: number = 0;
  /** UTF-8 code 1 */
  utf1: number = 0;
  /** UTF-8 code 2 */
  utf2: number = 0;
  $copy(s: any): void { this.code = s.code; this.utf1 = s.utf1; this.utf2 = s.utf2; }
  $clear(): void { this.code = 0; this.utf1 = 0; this.utf2 = 0; }
  static at(p: pg_local_to_utf_combined, i: number): pg_local_to_utf_combined { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 12;
  static $layout: Layout = [["code", 0, "u32", 0], ["utf1", 4, "u32", 0], ["utf2", 8, "u32", 0]];
}

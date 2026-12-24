// unicode_category.c
//   Determine general category and character properties of Unicode
//   characters. Encoding must be UTF8, where we assume that the char32_t
//   representation is a code point.
//
// Portions Copyright (c) 2017-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/common/unicode_category.c
import { PG_U_CLOSE_PUNCTUATION, PG_U_CONNECTOR_PUNCTUATION, PG_U_CONTROL, PG_U_CURRENCY_SYMBOL, PG_U_DASH_PUNCTUATION, PG_U_DECIMAL_NUMBER, PG_U_ENCLOSING_MARK, PG_U_FINAL_PUNCTUATION, PG_U_FORMAT, PG_U_INITIAL_PUNCTUATION, PG_U_LETTER_NUMBER, PG_U_LINE_SEPARATOR, PG_U_LOWERCASE_LETTER, PG_U_MATH_SYMBOL, PG_U_MODIFIER_LETTER, PG_U_MODIFIER_SYMBOL, PG_U_NONSPACING_MARK, PG_U_OPEN_PUNCTUATION, PG_U_OTHER_LETTER, PG_U_OTHER_NUMBER, PG_U_OTHER_PUNCTUATION, PG_U_OTHER_SYMBOL, PG_U_PARAGRAPH_SEPARATOR, PG_U_PRIVATE_USE, PG_U_SPACE_SEPARATOR, PG_U_SPACING_MARK, PG_U_SURROGATE, PG_U_TITLECASE_LETTER, PG_U_UNASSIGNED, PG_U_UPPERCASE_LETTER } from '../include/common/unicode_category.ts';
import { PG_U_PROP_ALPHABETIC, PG_U_PROP_CASED, PG_U_PROP_CASE_IGNORABLE, PG_U_PROP_HEX_DIGIT, PG_U_PROP_JOIN_CONTROL, PG_U_PROP_LOWERCASE, PG_U_PROP_UPPERCASE, PG_U_PROP_WHITE_SPACE, pg_category_range, pg_unicode_range } from '../include/common/unicode_category_table.ts';
import { unicode_alphabetic, unicode_case_ignorable, unicode_categories, unicode_hex_digit, unicode_join_control, unicode_lowercase, unicode_opt_ascii, unicode_uppercase, unicode_white_space } from '../include/common/unicode_category_table.inline.ts';
import { $, Ptr } from '../runtime/c.ts';
import type { pg_unicode_category } from '../include/common/unicode_category.ts';

export const PG_U_LT_MASK = 8;
export const PG_U_M_MASK = 448;
export const PG_U_ND_MASK = 512;
export const PG_U_PC_MASK = 4194304;
export const PG_U_CHARACTER_TAB = 9;
export const PG_U_CC_MASK = 32768;
export const PG_U_CS_MASK = 262144;
export const PG_U_CN_MASK = 1;
export const PG_U_P_MASK = 821559296;
export const PG_U_S_MASK = 251658240;

// Create bitmasks from pg_unicode_category values for efficient comparison of
// multiple categories. For instance, PG_U_MN_MASK is a bitmask representing
// the general category Mn; and PG_U_M_MASK represents general categories Mn,
// Me, and Mc.
//
// The number of Unicode General Categories should never grow, so a 32-bit
// mask is fine.

/** Unicode general category for the given codepoint. */
export function unicode_category(code: number): pg_unicode_category {
  let min: number = 0;
  let mid: number = 0;
  let max: number = 3408;
  if (code < 0x80) {
    return unicode_opt_ascii[code].category;
  }
  while (max >= min) {
    mid = Math.trunc((min + max) / 2);
    if (code > pg_category_range.at(unicode_categories, mid).last) {
      min = mid + 1;
    } else if (code < pg_category_range.at(unicode_categories, mid).first) {
      max = mid - 1;
    } else {
      return pg_category_range.at(unicode_categories, mid).category;
    }
  }
  return PG_U_UNASSIGNED;
}

export function pg_u_prop_alphabetic(code: number): boolean {
  if (code < 0x80) {
    return (unicode_opt_ascii[code].properties & PG_U_PROP_ALPHABETIC) !== 0;
  }
  return range_search(unicode_alphabetic, 1202, code);
}

export function pg_u_prop_lowercase(code: number): boolean {
  if (code < 0x80) {
    return (unicode_opt_ascii[code].properties & PG_U_PROP_LOWERCASE) !== 0;
  }
  return range_search(unicode_lowercase, 692, code);
}

export function pg_u_prop_uppercase(code: number): boolean {
  if (code < 0x80) {
    return (unicode_opt_ascii[code].properties & PG_U_PROP_UPPERCASE) !== 0;
  }
  return range_search(unicode_uppercase, 660, code);
}

export function pg_u_prop_cased(code: number): boolean {
  let category_mask: number = 0;
  if (code < 0x80) {
    return (unicode_opt_ascii[code].properties & PG_U_PROP_CASED) !== 0;
  }
  category_mask = 1 << unicode_category(code) >>> 0;
  return (category_mask & PG_U_LT_MASK) !== 0 || pg_u_prop_lowercase(code) || pg_u_prop_uppercase(code);
}

export function pg_u_prop_case_ignorable(code: number): boolean {
  if (code < 0x80) {
    return (unicode_opt_ascii[code].properties & PG_U_PROP_CASE_IGNORABLE) !== 0;
  }
  return range_search(unicode_case_ignorable, 518, code);
}

export function pg_u_prop_white_space(code: number): boolean {
  if (code < 0x80) {
    return (unicode_opt_ascii[code].properties & PG_U_PROP_WHITE_SPACE) !== 0;
  }
  return range_search(unicode_white_space, 11, code);
}

export function pg_u_prop_hex_digit(code: number): boolean {
  if (code < 0x80) {
    return (unicode_opt_ascii[code].properties & PG_U_PROP_HEX_DIGIT) !== 0;
  }
  return range_search(unicode_hex_digit, 6, code);
}

export function pg_u_prop_join_control(code: number): boolean {
  if (code < 0x80) {
    return (unicode_opt_ascii[code].properties & PG_U_PROP_JOIN_CONTROL) !== 0;
  }
  return range_search(unicode_join_control, 1, code);
}

/**
 * The following functions implement the Compatibility Properties described
 * at: http://www.unicode.org/reports/tr18/#Compatibility_Properties
 *
 * If 'posix' is true, implements the "POSIX Compatible" variant, otherwise
 * the "Standard" variant.
 */
export function pg_u_isdigit(code: number, posix: boolean): boolean {
  if (posix) {
    return 48 /* '0' */ <= code && code <= 57 /* '9' */;
  } else {
    return unicode_category(code) === PG_U_DECIMAL_NUMBER;
  }
}

export function pg_u_isalpha(code: number): boolean {
  return pg_u_prop_alphabetic(code);
}

export function pg_u_isalnum(code: number, posix: boolean): boolean {
  return pg_u_isalpha(code) || pg_u_isdigit(code, posix);
}

export function pg_u_isword(code: number): boolean {
  const category_mask: number = 1 << unicode_category(code) >>> 0;
  return (category_mask & ((PG_U_M_MASK | PG_U_ND_MASK) >>> 0 | PG_U_PC_MASK) >>> 0) !== 0 || pg_u_isalpha(code) || pg_u_prop_join_control(code);
}

export function pg_u_isupper(code: number): boolean {
  return pg_u_prop_uppercase(code);
}

export function pg_u_islower(code: number): boolean {
  return pg_u_prop_lowercase(code);
}

export function pg_u_isblank(code: number): boolean {
  return code === PG_U_CHARACTER_TAB || unicode_category(code) === PG_U_SPACE_SEPARATOR;
}

export function pg_u_iscntrl(code: number): boolean {
  return unicode_category(code) === PG_U_CONTROL;
}

export function pg_u_isgraph(code: number): boolean {
  const category_mask: number = 1 << unicode_category(code) >>> 0;
  if ((category_mask & ((PG_U_CC_MASK | PG_U_CS_MASK) >>> 0 | PG_U_CN_MASK) >>> 0) !== 0 || pg_u_isspace(code)) {
    return false;
  }
  return true;
}

export function pg_u_isprint(code: number): boolean {
  const category: pg_unicode_category = unicode_category(code);
  if (category === PG_U_CONTROL) {
    return false;
  }
  return pg_u_isgraph(code) || pg_u_isblank(code);
}

export function pg_u_ispunct(code: number, posix: boolean): boolean {
  let category_mask: number = 0;
  if (posix) {
    if (pg_u_isalpha(code)) {
      return false;
    }
    category_mask = 1 << unicode_category(code) >>> 0;
    return (category_mask & (PG_U_P_MASK | PG_U_S_MASK) >>> 0) !== 0;
  } else {
    category_mask = 1 << unicode_category(code) >>> 0;
    return (category_mask & PG_U_P_MASK) !== 0;
  }
}

export function pg_u_isspace(code: number): boolean {
  return pg_u_prop_white_space(code);
}

export function pg_u_isxdigit(code: number, posix: boolean): boolean {
  if (posix) {
    return 48 /* '0' */ <= code && code <= 57 /* '9' */ || 65 /* 'A' */ <= code && code <= 70 /* 'F' */ || 97 /* 'a' */ <= code && code <= 102 /* 'f' */;
  } else {
    return unicode_category(code) === PG_U_DECIMAL_NUMBER || pg_u_prop_hex_digit(code);
  }
}

/** Description of Unicode general category. */
export function unicode_category_string(category: pg_unicode_category): Ptr {
  switch (category) {
    case PG_U_UNASSIGNED:
      return $("Unassigned");
    case PG_U_UPPERCASE_LETTER:
      return $("Uppercase_Letter");
    case PG_U_LOWERCASE_LETTER:
      return $("Lowercase_Letter");
    case PG_U_TITLECASE_LETTER:
      return $("Titlecase_Letter");
    case PG_U_MODIFIER_LETTER:
      return $("Modifier_Letter");
    case PG_U_OTHER_LETTER:
      return $("Other_Letter");
    case PG_U_NONSPACING_MARK:
      return $("Nonspacing_Mark");
    case PG_U_ENCLOSING_MARK:
      return $("Enclosing_Mark");
    case PG_U_SPACING_MARK:
      return $("Spacing_Mark");
    case PG_U_DECIMAL_NUMBER:
      return $("Decimal_Number");
    case PG_U_LETTER_NUMBER:
      return $("Letter_Number");
    case PG_U_OTHER_NUMBER:
      return $("Other_Number");
    case PG_U_SPACE_SEPARATOR:
      return $("Space_Separator");
    case PG_U_LINE_SEPARATOR:
      return $("Line_Separator");
    case PG_U_PARAGRAPH_SEPARATOR:
      return $("Paragraph_Separator");
    case PG_U_CONTROL:
      return $("Control");
    case PG_U_FORMAT:
      return $("Format");
    case PG_U_PRIVATE_USE:
      return $("Private_Use");
    case PG_U_SURROGATE:
      return $("Surrogate");
    case PG_U_DASH_PUNCTUATION:
      return $("Dash_Punctuation");
    case PG_U_OPEN_PUNCTUATION:
      return $("Open_Punctuation");
    case PG_U_CLOSE_PUNCTUATION:
      return $("Close_Punctuation");
    case PG_U_CONNECTOR_PUNCTUATION:
      return $("Connector_Punctuation");
    case PG_U_OTHER_PUNCTUATION:
      return $("Other_Punctuation");
    case PG_U_MATH_SYMBOL:
      return $("Math_Symbol");
    case PG_U_CURRENCY_SYMBOL:
      return $("Currency_Symbol");
    case PG_U_MODIFIER_SYMBOL:
      return $("Modifier_Symbol");
    case PG_U_OTHER_SYMBOL:
      return $("Other_Symbol");
    case PG_U_INITIAL_PUNCTUATION:
      return $("Initial_Punctuation");
    case PG_U_FINAL_PUNCTUATION:
      return $("Final_Punctuation");
  }
  return $("Unrecognized"); // keep compiler quiet
}

/** Short code for Unicode general category. */
export function unicode_category_abbrev(category: pg_unicode_category): Ptr {
  switch (category) {
    case PG_U_UNASSIGNED:
      return $("Cn");
    case PG_U_UPPERCASE_LETTER:
      return $("Lu");
    case PG_U_LOWERCASE_LETTER:
      return $("Ll");
    case PG_U_TITLECASE_LETTER:
      return $("Lt");
    case PG_U_MODIFIER_LETTER:
      return $("Lm");
    case PG_U_OTHER_LETTER:
      return $("Lo");
    case PG_U_NONSPACING_MARK:
      return $("Mn");
    case PG_U_ENCLOSING_MARK:
      return $("Me");
    case PG_U_SPACING_MARK:
      return $("Mc");
    case PG_U_DECIMAL_NUMBER:
      return $("Nd");
    case PG_U_LETTER_NUMBER:
      return $("Nl");
    case PG_U_OTHER_NUMBER:
      return $("No");
    case PG_U_SPACE_SEPARATOR:
      return $("Zs");
    case PG_U_LINE_SEPARATOR:
      return $("Zl");
    case PG_U_PARAGRAPH_SEPARATOR:
      return $("Zp");
    case PG_U_CONTROL:
      return $("Cc");
    case PG_U_FORMAT:
      return $("Cf");
    case PG_U_PRIVATE_USE:
      return $("Co");
    case PG_U_SURROGATE:
      return $("Cs");
    case PG_U_DASH_PUNCTUATION:
      return $("Pd");
    case PG_U_OPEN_PUNCTUATION:
      return $("Ps");
    case PG_U_CLOSE_PUNCTUATION:
      return $("Pe");
    case PG_U_CONNECTOR_PUNCTUATION:
      return $("Pc");
    case PG_U_OTHER_PUNCTUATION:
      return $("Po");
    case PG_U_MATH_SYMBOL:
      return $("Sm");
    case PG_U_CURRENCY_SYMBOL:
      return $("Sc");
    case PG_U_MODIFIER_SYMBOL:
      return $("Sk");
    case PG_U_OTHER_SYMBOL:
      return $("So");
    case PG_U_INITIAL_PUNCTUATION:
      return $("Pi");
    case PG_U_FINAL_PUNCTUATION:
      return $("Pf");
  }
  return $("??"); // keep compiler quiet
}

/**
 * Binary search to test if given codepoint exists in one of the ranges in the
 * given table.
 */
export function range_search(tbl: pg_unicode_range, size: number, code: number): boolean {
  let min: number = 0;
  let mid: number = 0;
  let max: number = size - 1 | 0;
  while (max >= min) {
    mid = Math.trunc((min + max) / 2);
    if (code > pg_unicode_range.at(tbl, mid).last) {
      min = mid + 1;
    } else if (code < pg_unicode_range.at(tbl, mid).first) {
      max = mid - 1;
    } else {
      return true;
    }
  }
  return false;
}

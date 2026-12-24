// pg_localeconv_r.c
//    Thread-safe implementations of localeconv()
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//    src/port/pg_localeconv_r.c
import { ENOENT, ENOMEM, LC_ALL_MASK, LC_NUMERIC, __CURRENCY_SYMBOL, __DECIMAL_POINT, __FRAC_DIGITS, __GROUPING, __INT_CURR_SYMBOL, __INT_FRAC_DIGITS, __MON_DECIMAL_POINT, __MON_GROUPING, __MON_THOUSANDS_SEP, __NEGATIVE_SIGN, __N_CS_PRECEDES, __N_SEP_BY_SPACE, __N_SIGN_POSN, __POSITIVE_SIGN, __P_CS_PRECEDES, __P_SEP_BY_SPACE, __P_SIGN_POSN, __THOUSANDS_SEP } from '../include/system.ts';
import { Arr, Layout, Ptr, Struct, arrAt, elemAt, fieldRef, rawOf, structArray } from '../runtime/c.ts';
import { free, set_errno, strdup } from '../runtime/libc.ts';
import { freelocale, newlocale, nl_langinfo_l } from '../runtime/locale.ts';
import type { __locale_struct, lconv } from '../include/system.ts';

export class lconv_member_info extends Struct {
  is_string: boolean = false;
  category: number = 0;
  offset: number = 0;
  item: number = 0;
  $copy(s: any): void { this.is_string = s.is_string; this.category = s.category; this.offset = s.offset; this.item = s.item; }
  $clear(): void { this.is_string = false; this.category = 0; this.offset = 0; this.item = 0; }
  static at(p: lconv_member_info, i: number): lconv_member_info { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["is_string", 0, "bool", 0], ["category", 4, "i32", 0], ["offset", 8, "un64", 0], ["item", 16, "i32", 0]];
}

// One of glibc's extended langinfo items detected.  Assume that the full set
// is present, which means we can use nl_langinfo_l() instead of localeconv().
// Some macros to declare the lconv members compactly.
// The work of populating lconv objects is driven by this table.  Since we
// tolerate non-matching encodings in LC_NUMERIC and LC_MONETARY, we have to
// call the underlying OS routine multiple times, with the correct locales.
// The first column of this table says which locale category applies to each struct
// member.  The second column is the name of the struct member.  The third
// column is the name of the nl_item, if translating from nl_langinfo_l() (it's
// always the member name, in upper case).
export const table: lconv_member_info[] = structArray(lconv_member_info, 18, [{ is_string: true, category: 1, offset: 0 /* decimal_point */, item: __DECIMAL_POINT }, { is_string: true, category: 1, offset: 8 /* thousands_sep */, item: __THOUSANDS_SEP }, { is_string: true, category: 1, offset: 16 /* grouping */, item: __GROUPING }, { is_string: true, category: 4, offset: 24 /* int_curr_symbol */, item: __INT_CURR_SYMBOL }, { is_string: true, category: 4, offset: 32 /* currency_symbol */, item: __CURRENCY_SYMBOL }, { is_string: true, category: 4, offset: 40 /* mon_decimal_point */, item: __MON_DECIMAL_POINT }, { is_string: true, category: 4, offset: 48 /* mon_thousands_sep */, item: __MON_THOUSANDS_SEP }, { is_string: true, category: 4, offset: 56 /* mon_grouping */, item: __MON_GROUPING }, { is_string: true, category: 4, offset: 64 /* positive_sign */, item: __POSITIVE_SIGN }, { is_string: true, category: 4, offset: 72 /* negative_sign */, item: __NEGATIVE_SIGN }, { is_string: false, category: 4, offset: 80 /* int_frac_digits */, item: __INT_FRAC_DIGITS }, { is_string: false, category: 4, offset: 81 /* frac_digits */, item: __FRAC_DIGITS }, { is_string: false, category: 4, offset: 82 /* p_cs_precedes */, item: __P_CS_PRECEDES }, { is_string: false, category: 4, offset: 83 /* p_sep_by_space */, item: __P_SEP_BY_SPACE }, { is_string: false, category: 4, offset: 84 /* n_cs_precedes */, item: __N_CS_PRECEDES }, { is_string: false, category: 4, offset: 85 /* n_sep_by_space */, item: __N_SEP_BY_SPACE }, { is_string: false, category: 4, offset: 86 /* p_sign_posn */, item: __P_SIGN_POSN }, { is_string: false, category: 4, offset: 87 /* n_sign_posn */, item: __N_SIGN_POSN }]);

// String fields.

/** Character fields. */
export function lconv_string_member(lconv_: lconv, i: number): Arr<Ptr> {
  return fieldRef(lconv_, (lconv_.constructor as any).$layout.find((f: any) => f[1] === table[i].offset)[0], "ptr");
}

export function lconv_char_member(lconv_: lconv, i: number): Ptr {
  return fieldRef(lconv_, (lconv_.constructor as any).$layout.find((f: any) => f[1] === table[i].offset)[0], "i8");
}

/**
 * Free the members of a struct lconv populated by pg_localeconv_r().  The
 * struct itself is in storage provided by the caller of pg_localeconv_r().
 */
export function pg_localeconv_free(lconv_: lconv): void {
  for (let i: number = 0; i < 18; ++i) {
    if (table[i].is_string) {
      free(lconv_string_member(lconv_, i)[0]);
    }
  }
}

/** Fill in struct lconv members using the equivalent nl_langinfo_l() items. */
export function pg_localeconv_from_langinfo(dst: lconv, monetary_locale: __locale_struct, numeric_locale: __locale_struct): number {
  for (let i: number = 0; i < 18; ++i) {
    let locale: __locale_struct = null;
    locale = table[i].category === LC_NUMERIC ? numeric_locale : monetary_locale;
    if (table[i].is_string) {
      let string: Ptr = null;
      string = nl_langinfo_l(table[i].item, locale);
      if ((string = strdup(string)) === null) {
        pg_localeconv_free(dst);
        set_errno(ENOMEM);
        return -1;
      }
      lconv_string_member(dst, i)[0] = string;
    } else {
      lconv_char_member(dst, i).$put(0, nl_langinfo_l(table[i].item, locale).$i8(0));
    }
  }
  return 0;
}

// not TRANSLATE_FROM_LANGINFO

// not TRANSLATE_FROM_LANGINFO

/**
 * A thread-safe routine to get a copy of the lconv struct for a given
 * LC_NUMERIC and LC_MONETARY.  Different approaches are used on different
 * OSes, because the standard interface is so multi-threading unfriendly.
 *
 * 1.  On Windows, there is no uselocale(), but there is a way to put
 * setlocale() into a thread-local mode temporarily.  Its localeconv() is
 * documented as returning a pointer to thread-local storage, so we don't have
 * to worry about concurrent callers.
 *
 * 2.  On Glibc, as an extension, all the information required to populate
 * struct lconv is also available via nl_langpath_l(), which is thread-safe.
 *
 * 3.  On macOS and *BSD, there is localeconv_l(), so we can create a temporary
 * locale_t to pass in, and the result is a pointer to storage associated with
 * the locale_t so we control its lifetime and we don't have to worry about
 * concurrent calls clobbering it.
 *
 * 4.  Otherwise, we wrap plain old localeconv() in uselocale() to avoid
 * touching the global locale, but the output buffer is allowed by the standard
 * to be overwritten by concurrent calls to localeconv().  We protect against
 * _this_ function doing that with a Big Lock, but there isn't much we can do
 * about code outside our tree that might call localeconv(), given such a poor
 * interface.
 *
 * The POSIX standard explicitly says that it is undefined what happens if
 * LC_MONETARY or LC_NUMERIC imply an encoding (codeset) different from that
 * implied by LC_CTYPE.  In practice, all Unix-ish platforms seem to believe
 * that localeconv() should return strings that are encoded in the codeset
 * implied by the LC_MONETARY or LC_NUMERIC locale name.  On Windows, LC_CTYPE
 * has to match to get sane results.
 *
 * To get predictable results on all platforms, we'll call the underlying
 * routines with LC_ALL set to the appropriate locale for each set of members,
 * and merge the results.  Three members of the resulting object are therefore
 * guaranteed to be encoded with LC_NUMERIC's codeset: "decimal_point",
 * "thousands_sep" and "grouping".  All other members are encoded with
 * LC_MONETARY's codeset.
 *
 * Returns 0 on success.  Returns non-zero on failure, and sets errno.  On
 * success, the caller is responsible for calling pg_localeconv_free() on the
 * output struct to free the string members it contains.
 */
export function pg_localeconv_r(lc_monetary: Ptr, lc_numeric: Ptr, output: lconv): number {
  // !WIN32
  let monetary_locale: __locale_struct = null;
  let numeric_locale: __locale_struct = null;
  let result: number = 0;
  // All variations on Unix require locale_t objects for LC_MONETARY and
  // LC_NUMERIC.  We'll set all locale categories, so that we can don't have
  // to worry about POSIX's undefined behavior if LC_CTYPE's encoding
  // doesn't match.
  set_errno(ENOENT);
  monetary_locale = newlocale(LC_ALL_MASK, lc_monetary, null);
  if (monetary_locale === null) {
    return -1;
  }
  numeric_locale = newlocale(LC_ALL_MASK, lc_numeric, null);
  if (numeric_locale === null) {
    freelocale(monetary_locale);
    return -1;
  }
  output.$zero();
  // Copy from non-standard nl_langinfo_l() extended items.
  result = pg_localeconv_from_langinfo(output, monetary_locale, numeric_locale);
  freelocale(monetary_locale);
  freelocale(numeric_locale);
  return result;
  // !WIN32
}

import { Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';
import type { pg_wchar } from '../mb/pg_wchar.ts';
import type { __locale_struct } from '../system.ts';
import type { UCaseMap, UCollator } from '../../runtime/icu.ts';

/** Collation behavior: string ordering. */
export class collate_methods extends Struct {
  strncoll: (a0: Ptr, a1: number, a2: Ptr, a3: number, a4: pg_locale_struct) => number = null;
  strcoll: (a0: Ptr, a1: Ptr, a2: pg_locale_struct) => number = null;
  strnxfrm: (a0: Ptr, a1: number, a2: Ptr, a3: number, a4: pg_locale_struct) => number = null;
  strxfrm: (a0: Ptr, a1: number, a2: Ptr, a3: pg_locale_struct) => number = null;
  strnxfrm_prefix: (a0: Ptr, a1: number, a2: Ptr, a3: number, a4: pg_locale_struct) => number = null;
  strxfrm_prefix: (a0: Ptr, a1: number, a2: Ptr, a3: pg_locale_struct) => number = null;
  strxfrm_is_safe: boolean = false;
  $copy(s: any): void { this.strncoll = s.strncoll; this.strcoll = s.strcoll; this.strnxfrm = s.strnxfrm; this.strxfrm = s.strxfrm; this.strnxfrm_prefix = s.strnxfrm_prefix; this.strxfrm_prefix = s.strxfrm_prefix; this.strxfrm_is_safe = s.strxfrm_is_safe; }
  $clear(): void { this.strncoll = null; this.strcoll = null; this.strnxfrm = null; this.strxfrm = null; this.strnxfrm_prefix = null; this.strxfrm_prefix = null; this.strxfrm_is_safe = false; }
  static at(p: collate_methods, i: number): collate_methods { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["strncoll", 0, "ptr", 0], ["strcoll", 8, "ptr", 0], ["strnxfrm", 16, "ptr", 0], ["strxfrm", 24, "ptr", 0], ["strnxfrm_prefix", 32, "ptr", 0], ["strxfrm_prefix", 40, "ptr", 0], ["strxfrm_is_safe", 48, "bool", 0]];
}

/** Character behavior: casing semantics and pattern matching. */
export class ctype_methods extends Struct {
  strlower: (a0: Ptr, a1: number, a2: Ptr, a3: number, a4: pg_locale_struct) => number = null;
  strtitle: (a0: Ptr, a1: number, a2: Ptr, a3: number, a4: pg_locale_struct) => number = null;
  strupper: (a0: Ptr, a1: number, a2: Ptr, a3: number, a4: pg_locale_struct) => number = null;
  strfold: (a0: Ptr, a1: number, a2: Ptr, a3: number, a4: pg_locale_struct) => number = null;
  wc_isdigit: (a0: pg_wchar, a1: pg_locale_struct) => boolean = null;
  wc_isalpha: (a0: pg_wchar, a1: pg_locale_struct) => boolean = null;
  wc_isalnum: (a0: pg_wchar, a1: pg_locale_struct) => boolean = null;
  wc_isupper: (a0: pg_wchar, a1: pg_locale_struct) => boolean = null;
  wc_islower: (a0: pg_wchar, a1: pg_locale_struct) => boolean = null;
  wc_isgraph: (a0: pg_wchar, a1: pg_locale_struct) => boolean = null;
  wc_isprint: (a0: pg_wchar, a1: pg_locale_struct) => boolean = null;
  wc_ispunct: (a0: pg_wchar, a1: pg_locale_struct) => boolean = null;
  wc_isspace: (a0: pg_wchar, a1: pg_locale_struct) => boolean = null;
  wc_isxdigit: (a0: pg_wchar, a1: pg_locale_struct) => boolean = null;
  wc_iscased: (a0: pg_wchar, a1: pg_locale_struct) => boolean = null;
  wc_toupper: (a0: pg_wchar, a1: pg_locale_struct) => pg_wchar = null;
  wc_tolower: (a0: pg_wchar, a1: pg_locale_struct) => pg_wchar = null;
  $copy(s: any): void { this.strlower = s.strlower; this.strtitle = s.strtitle; this.strupper = s.strupper; this.strfold = s.strfold; this.wc_isdigit = s.wc_isdigit; this.wc_isalpha = s.wc_isalpha; this.wc_isalnum = s.wc_isalnum; this.wc_isupper = s.wc_isupper; this.wc_islower = s.wc_islower; this.wc_isgraph = s.wc_isgraph; this.wc_isprint = s.wc_isprint; this.wc_ispunct = s.wc_ispunct; this.wc_isspace = s.wc_isspace; this.wc_isxdigit = s.wc_isxdigit; this.wc_iscased = s.wc_iscased; this.wc_toupper = s.wc_toupper; this.wc_tolower = s.wc_tolower; }
  $clear(): void { this.strlower = null; this.strtitle = null; this.strupper = null; this.strfold = null; this.wc_isdigit = null; this.wc_isalpha = null; this.wc_isalnum = null; this.wc_isupper = null; this.wc_islower = null; this.wc_isgraph = null; this.wc_isprint = null; this.wc_ispunct = null; this.wc_isspace = null; this.wc_isxdigit = null; this.wc_iscased = null; this.wc_toupper = null; this.wc_tolower = null; }
  static at(p: ctype_methods, i: number): ctype_methods { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 136;
  static $layout: Layout = [["strlower", 0, "ptr", 0], ["strtitle", 8, "ptr", 0], ["strupper", 16, "ptr", 0], ["strfold", 24, "ptr", 0], ["wc_isdigit", 32, "ptr", 0], ["wc_isalpha", 40, "ptr", 0], ["wc_isalnum", 48, "ptr", 0], ["wc_isupper", 56, "ptr", 0], ["wc_islower", 64, "ptr", 0], ["wc_isgraph", 72, "ptr", 0], ["wc_isprint", 80, "ptr", 0], ["wc_ispunct", 88, "ptr", 0], ["wc_isspace", 96, "ptr", 0], ["wc_isxdigit", 104, "ptr", 0], ["wc_iscased", 112, "ptr", 0], ["wc_toupper", 120, "ptr", 0], ["wc_tolower", 128, "ptr", 0]];
}

/**
 * We use a discriminated union to hold either a locale_t or an ICU collator.
 * pg_locale_t is occasionally checked for truth, so make it a pointer.
 *
 * Also, hold two flags: whether the collation's LC_COLLATE or LC_CTYPE is C
 * (or POSIX), so we can optimize a few code paths in various places.  For the
 * built-in C and POSIX collations, we can know that without even doing a
 * cache lookup, but we want to support aliases for C/POSIX too.  For the
 * "default" collation, there are separate static cache variables, since
 * consulting the pg_collation catalog doesn't tell us what we need.
 *
 * Note that some code, such as wchar2char(), relies on the flags not
 * reporting false negatives (that is, saying it's not C when it is).
 */
export class pg_locale_struct extends Struct {
  deterministic: boolean = false;
  collate_is_c: boolean = false;
  ctype_is_c: boolean = false;
  is_default: boolean = false;
  /** NULL if collate_is_c */
  collate: collate_methods = null;
  /** NULL if ctype_is_c */
  ctype: ctype_methods = null;
  $builtin: pg_locale_struct_u6_builtin = undefined;
  get builtin(): pg_locale_struct_u6_builtin { return (this.$builtin ??= new pg_locale_struct_u6_builtin()); }
  set builtin(v: pg_locale_struct_u6_builtin) { this.builtin.$set(v); }
  lt: __locale_struct = null;
  $icu: pg_locale_struct_u6_icu = undefined;
  get icu(): pg_locale_struct_u6_icu { return (this.$icu ??= new pg_locale_struct_u6_icu()); }
  set icu(v: pg_locale_struct_u6_icu) { this.icu.$set(v); }
  $copy(s: any): void { this.deterministic = s.deterministic; this.collate_is_c = s.collate_is_c; this.ctype_is_c = s.ctype_is_c; this.is_default = s.is_default; this.collate = s.collate; this.ctype = s.ctype; if (s.$builtin !== undefined) this.builtin.$set(s.$builtin); this.lt = s.lt; if (s.$icu !== undefined) this.icu.$set(s.$icu); }
  $clear(): void { this.deterministic = false; this.collate_is_c = false; this.ctype_is_c = false; this.is_default = false; this.collate = null; this.ctype = null; this.$builtin = undefined; this.lt = null; this.$icu = undefined; }
  static at(p: pg_locale_struct, i: number): pg_locale_struct { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["deterministic", 0, "bool", 0], ["collate_is_c", 1, "bool", 0], ["ctype_is_c", 2, "bool", 0], ["is_default", 3, "bool", 0], ["collate", 8, "ptr", 0], ["ctype", 16, "ptr", 0], ["builtin", 24, "lazy", 0], ["lt", 24, "ptr", 0], ["icu", 24, "lazy", 0]];
}

export class pg_locale_struct_u6 extends Struct {
  $builtin: pg_locale_struct_u6_builtin = undefined;
  get builtin(): pg_locale_struct_u6_builtin { return (this.$builtin ??= new pg_locale_struct_u6_builtin()); }
  set builtin(v: pg_locale_struct_u6_builtin) { this.builtin.$set(v); }
  lt: __locale_struct = null;
  $icu: pg_locale_struct_u6_icu = undefined;
  get icu(): pg_locale_struct_u6_icu { return (this.$icu ??= new pg_locale_struct_u6_icu()); }
  set icu(v: pg_locale_struct_u6_icu) { this.icu.$set(v); }
  $copy(s: any): void { if (s.$builtin !== undefined) this.builtin.$set(s.$builtin); this.lt = s.lt; if (s.$icu !== undefined) this.icu.$set(s.$icu); }
  $clear(): void { this.$builtin = undefined; this.lt = null; this.$icu = undefined; }
  static at(p: pg_locale_struct_u6, i: number): pg_locale_struct_u6 { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["builtin", 0, "lazy", 0], ["lt", 0, "ptr", 0], ["icu", 0, "lazy", 0]];
}

export class pg_locale_struct_u6_builtin extends Struct {
  locale: Ptr = null;
  casemap_full: boolean = false;
  $copy(s: any): void { this.locale = s.locale; this.casemap_full = s.casemap_full; }
  $clear(): void { this.locale = null; this.casemap_full = false; }
  static at(p: pg_locale_struct_u6_builtin, i: number): pg_locale_struct_u6_builtin { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["locale", 0, "ptr", 0], ["casemap_full", 8, "bool", 0]];
}

export class pg_locale_struct_u6_icu extends Struct {
  locale: Ptr = null;
  ucol: UCollator = null;
  ucasemap: UCaseMap = null;
  $copy(s: any): void { this.locale = s.locale; this.ucol = s.ucol; this.ucasemap = s.ucasemap; }
  $clear(): void { this.locale = null; this.ucol = null; this.ucasemap = null; }
  static at(p: pg_locale_struct_u6_icu, i: number): pg_locale_struct_u6_icu { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["locale", 0, "ptr", 0], ["ucol", 8, "ptr", 0], ["ucasemap", 16, "ptr", 0]];
}

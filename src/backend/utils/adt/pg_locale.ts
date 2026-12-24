// PostgreSQL locale utilities
//
// Portions Copyright (c) 2002-2026, PostgreSQL Global Development Group
//
// src/backend/utils/adt/pg_locale.c
import { create_pg_locale_builtin, get_collation_actual_version_builtin } from './pg_locale_builtin.ts';
import { create_pg_locale_icu, get_collation_actual_version_icu, pg_ucol_open } from './pg_locale_icu.ts';
import { create_pg_locale_libc, get_collation_actual_version_libc, report_newlocale_failure } from './pg_locale_libc.ts';
import { quote_qualified_identifier } from './ruleutils.ts';
import { text_to_cstring } from './varlena.ts';
import { get_namespace_name } from '../cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache1, SysCacheGetAttr, SysCacheGetAttrNotNull } from '../cache/syscache.ts';
import { errcode, errdetail, errhint, errmsg } from '../error/elog.ts';
import { IsBinaryUpgrade, MyDatabaseId } from '../init/globals.ts';
import { GetDatabaseEncoding, SetMessageEncoding, pg_any_to_server } from '../mb/mbutils.ts';
import { MemoryContextStrdup, TopMemoryContext, pstrdup } from '../mmgr/mcxt.ts';
import { pg_encoding_to_char_private } from '../../../common/encnames.ts';
import { pg_is_ascii } from '../../../common/string.ts';
import { GETSTRUCT } from '../../../include/access/htup_details.inline.ts';
import { FormData_pg_collation } from '../../../include/catalog/pg_collation.ts';
import { Anum_pg_collation_collcollate, Anum_pg_collation_colllocale, Anum_pg_collation_collversion, COLLPROVIDER_BUILTIN, COLLPROVIDER_ICU, COLLPROVIDER_LIBC, C_COLLATION_OID, DEFAULT_COLLATION_OID } from '../../../include/catalog/pg_collation_d.ts';
import { FormData_pg_database } from '../../../include/catalog/pg_database.ts';
import { COLLOID, DATABASEOID } from '../../../include/catalog/syscache_ids.ts';
import { murmurhash32 } from '../../../include/common/hashfn.inline.ts';
import { collation_cache_hash } from '../../../include/lib/generated_types.ts';
import { PG_SQL_ASCII, PG_UTF8 } from '../../../include/mb/pg_wchar.ts';
import { pg_ascii_tolower, pg_ascii_toupper } from '../../../include/port.inline.ts';
import { pg_nextpower2_64 } from '../../../include/port/pg_bitutils.inline.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { ENOENT, LC_ALL_MASK, LC_COLLATE, LC_CTYPE, LC_MESSAGES, LC_MONETARY, LC_NUMERIC, LC_TIME, lconv, tm_ } from '../../../include/system.ts';
import { ULOC_LANG_CAPACITY, U_BUFFER_OVERFLOW_ERROR, U_STRING_NOT_TERMINATED_WARNING, U_ZERO_ERROR } from '../../../include/unicode/utypes.ts';
import { WARNING } from '../../../include/utils/elog.ts';
import { PGC_S_DEFAULT } from '../../../include/utils/guc.ts';
import { MaxAllocSize } from '../../../include/utils/memutils.ts';
import { MCXT_ALLOC_HUGE, MCXT_ALLOC_ZERO } from '../../../include/utils/palloc.ts';
import { pg_locale_struct } from '../../../include/utils/pg_locale.ts';
import { PG_ISALNUM, PG_ISALPHA, PG_ISDIGIT, PG_ISGRAPH, PG_ISLOWER, PG_ISPRINT, PG_ISPUNCT, PG_ISSPACE, PG_ISUPPER } from '../../../include/utils/pg_locale_c.ts';
import { pg_char_properties } from '../../../include/utils/pg_locale_c.inline.ts';
import { AssertCouldGetRelation } from '../../../include/utils/relcache.inline.ts';
import { pg_get_encoding_from_locale } from '../../../port/chklocale.ts';
import { pg_localeconv_free, pg_localeconv_r } from '../../../port/pg_localeconv_r.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, allocObjs, elemAt, memOf, memcmp, memcpy, newArray, newBytes, offOf, ptrTo, samePtr, struct, subArr, toInt8 } from '../../../runtime/c.ts';
import { DatumGetPointer, ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { catchError, elog, ereport, rethrow, tryEnd, tryStart } from '../../../runtime/error.ts';
import { u_errorName, ucol_close, uloc_countAvailable, uloc_getAvailable, uloc_getLanguage, uloc_toLanguageTag } from '../../../runtime/icu.ts';
import { free, set_errno, strcmp, strdup, strlcpy, strlen } from '../../../runtime/libc.ts';
import { freelocale, newlocale, setlocale, strftime_l } from '../../../runtime/locale.ts';
import { AllocSetContextCreateInternal, MemoryContextAllocExtended, palloc, pfree, repalloc } from '../../../runtime/memory.ts';
import { gmtime_r, setenv, time } from '../../../runtime/sys.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { pg_wchar } from '../../../include/mb/pg_wchar.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { __locale_struct } from '../../../include/system.ts';
import type { UErrorCode } from '../../../include/unicode/utypes.ts';
import type { GucSource } from '../../../include/utils/guc.ts';
import type { UCollator } from '../../../runtime/icu.ts';

export const MAX_L10N_DATA = 80;
export const SH_MAX_SIZE = 4294967296;
export const SH_MAX_FILLFACTOR = 0.98;
export const SH_FILLFACTOR = 0.9;
export const SH_STATUS_EMPTY = 0;
export const SH_STATUS_IN_USE = 1;
export const SH_GROW_MIN_FILLFACTOR = 0.1;

export class collation_cache_entry extends Struct {
  /** hash key: pg_collation OID */
  collid: Oid = 0;
  /** locale_t struct, or 0 if not valid */
  locale: pg_locale_struct = null;
  hash: number = 0;
  status: number = 0;
  $copy(s: any): void { this.collid = s.collid; this.locale = s.locale; this.hash = s.hash; this.status = s.status; }
  $clear(): void { this.collid = 0; this.locale = null; this.hash = 0; this.status = 0; }
  static at(p: collation_cache_entry, i: number): collation_cache_entry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["collid", 0, "u32", 0], ["locale", 8, "ptr", 0], ["hash", 16, "u32", 0], ["status", 20, "i8", 0]];
}

/** For error reports. */
const $c = 'pg_locale.c';

export function collation_cache_compute_size(newsize: bigint): bigint {
  let size: bigint = 0n;
  size = newsize > 2n ? newsize : 2n;
  size = pg_nextpower2_64(size);
  if (BigInt.asUintN(64, 24n * size) >= 9223372036854775807n) {
    throw elog(21, 'simplehash.h', 332, 'collation_cache_compute_size')("hash table too large");
  }
  return size;
}

export function collation_cache_update_parameters(tb: collation_cache_hash, newsize: bigint): void {
  const size: bigint = collation_cache_compute_size(newsize);
  tb.size = size;
  tb.sizemask = Number(BigInt.asUintN(32, BigInt.asUintN(64, size - 1n)));
  if (tb.size === 4294967296n) {
    tb.grow_threshold = Math.trunc(Number(tb.size) * SH_MAX_FILLFACTOR) >>> 0;
  } else {
    tb.grow_threshold = Math.trunc(Number(tb.size) * SH_FILLFACTOR) >>> 0;
  }
}

export function collation_cache_initial_bucket(tb: collation_cache_hash, hash: number): number {
  return (hash & tb.sizemask) >>> 0;
}

export function collation_cache_next(tb: collation_cache_hash, curelem: number, startelem: number): number {
  curelem = ((curelem + 1) >>> 0 & tb.sizemask) >>> 0;
  return curelem;
}

export function collation_cache_prev(tb: collation_cache_hash, curelem: number, startelem: number): number {
  curelem = ((curelem - 1) >>> 0 & tb.sizemask) >>> 0;
  return curelem;
}

export function collation_cache_distance(tb: collation_cache_hash, optimal: number, bucket: number): number {
  if (optimal <= bucket) {
    return (bucket - optimal) >>> 0;
  } else {
    return Number(BigInt.asUintN(32, BigInt.asUintN(64, BigInt.asUintN(64, tb.size + BigInt(bucket)) - BigInt(optimal))));
  }
}

export function collation_cache_entry_hash(tb: collation_cache_hash, entry: collation_cache_entry): number {
  return entry.hash;
}

export function collation_cache_allocate(type: collation_cache_hash, size: number): any {
  return MemoryContextAllocExtended(type.ctx, size, MCXT_ALLOC_HUGE | MCXT_ALLOC_ZERO);
}

export function collation_cache_free(type: collation_cache_hash, pointer: any): void {
  pfree(pointer);
}

export function collation_cache_create(ctx: MemoryContextData, nelements: number, private_data: any): collation_cache_hash {
  let tb: collation_cache_hash = null;
  let size: bigint = 0n;
  tb = new collation_cache_hash();
  tb.ctx = ctx;
  tb.private_data = private_data;
  size = BigInt(Math.trunc(4294967296 < nelements / 0.9 ? 4294967296 : nelements / 0.9));
  size = collation_cache_compute_size(size);
  tb.data = allocObjs(collation_cache_entry, Number(size));
  collation_cache_update_parameters(tb, size);
  return tb;
}

export function collation_cache_grow(tb: collation_cache_hash, newsize: bigint): void {
  const oldsize: bigint = tb.size;
  const olddata: collation_cache_entry = tb.data;
  let newdata: collation_cache_entry = null;
  let i: number = 0;
  let startelem: number = 0;
  let copyelem: number = 0;
  newsize = collation_cache_compute_size(newsize);
  tb.data = allocObjs(collation_cache_entry, Number(newsize));
  collation_cache_update_parameters(tb, newsize);
  newdata = tb.data;
  for (i = 0; BigInt(i) < oldsize; i++) {
    const oldentry: collation_cache_entry = collation_cache_entry.at(olddata, i);
    let hash: number = 0;
    let optimal: number = 0;
    if (oldentry.status !== SH_STATUS_IN_USE) {
      startelem = i;
      break;
    }
    hash = collation_cache_entry_hash(tb, oldentry);
    optimal = collation_cache_initial_bucket(tb, hash);
    if (optimal === i) {
      startelem = i;
      break;
    }
  }
  copyelem = startelem;
  for (i = 0; BigInt(i) < oldsize; i++) {
    const oldentry: collation_cache_entry = collation_cache_entry.at(olddata, copyelem);
    if (oldentry.status === SH_STATUS_IN_USE) {
      let hash: number = 0;
      let startelem2: number = 0;
      let curelem: number = 0;
      let newentry: collation_cache_entry = null;
      hash = collation_cache_entry_hash(tb, oldentry);
      startelem2 = collation_cache_initial_bucket(tb, hash);
      curelem = startelem2;
      while (true) {
        newentry = collation_cache_entry.at(newdata, curelem);
        if (newentry.status === SH_STATUS_EMPTY) {
          break;
        }
        curelem = collation_cache_next(tb, curelem, startelem2);
      }
      newentry.$set(oldentry);
    }
    copyelem = (copyelem + 1) >>> 0;
    if (BigInt(copyelem) >= oldsize) {
      copyelem = 0;
    }
  }
  collation_cache_free(tb, olddata);
}

export function collation_cache_insert_hash_internal(tb: collation_cache_hash, key: Oid, hash: number, found: Arr<boolean>): collation_cache_entry {
  let startelem: number = 0;
  let curelem: number = 0;
  let data: collation_cache_entry = null;
  let insertdist: number = 0;
  restart$again: for (;;) {
    insertdist = 0;
    if (tb.members >= tb.grow_threshold) {
      if (tb.size === 4294967296n) {
        throw elog(21, 'simplehash.h', 635, 'collation_cache_insert_hash_internal')("hash table size exceeded");
      }
      collation_cache_grow(tb, BigInt.asUintN(64, tb.size * 2n));
    }
    data = tb.data;
    startelem = collation_cache_initial_bucket(tb, hash);
    curelem = startelem;
    while (true) {
      let curdist: number = 0;
      let curhash: number = 0;
      let curoptimal: number = 0;
      const entry: collation_cache_entry = collation_cache_entry.at(data, curelem);
      if (entry.status === SH_STATUS_EMPTY) {
        tb.members = (tb.members + 1) >>> 0;
        entry.collid = key;
        entry.hash = hash;
        entry.status = SH_STATUS_IN_USE;
        found[0] = false;
        return entry;
      }
      if (hash === entry.hash && entry.collid === key) {
        found[0] = true;
        return entry;
      }
      curhash = collation_cache_entry_hash(tb, entry);
      curoptimal = collation_cache_initial_bucket(tb, curhash);
      curdist = collation_cache_distance(tb, curoptimal, curelem);
      if (insertdist > curdist) {
        let lastentry: collation_cache_entry = entry;
        let emptyelem: number = curelem;
        let moveelem: number = 0;
        let emptydist: number = 0;
        while (true) {
          let emptyentry: collation_cache_entry = null;
          emptyelem = collation_cache_next(tb, emptyelem, startelem);
          emptyentry = collation_cache_entry.at(data, emptyelem);
          if (emptyentry.status === SH_STATUS_EMPTY) {
            lastentry = emptyentry;
            break;
          }
          if (++emptydist > 150 && tb.members / Number(tb.size) >= SH_GROW_MIN_FILLFACTOR) {
            tb.grow_threshold = 0;
            continue restart$again;
          }
        }
        moveelem = emptyelem;
        while (moveelem !== curelem) {
          let moveentry: collation_cache_entry = null;
          moveelem = collation_cache_prev(tb, moveelem, startelem);
          moveentry = collation_cache_entry.at(data, moveelem);
          lastentry.$set(moveentry);
          lastentry = moveentry;
        }
        tb.members = (tb.members + 1) >>> 0;
        entry.collid = key;
        entry.hash = hash;
        entry.status = SH_STATUS_IN_USE;
        found[0] = false;
        return entry;
      }
      curelem = collation_cache_next(tb, curelem, startelem);
      insertdist = (insertdist + 1) >>> 0;
      if (insertdist > 25 && tb.members / Number(tb.size) >= SH_GROW_MIN_FILLFACTOR) {
        tb.grow_threshold = 0;
        continue restart$again;
      }
    }
    break;
  }
}

export function collation_cache_insert(tb: collation_cache_hash, key: Oid, found: Arr<boolean>): collation_cache_entry {
  const hash: number = murmurhash32(key);
  return collation_cache_insert_hash_internal(tb, key, hash, found);
}

// Here is how the locale stuff is handled: LC_COLLATE and LC_CTYPE
// are fixed at CREATE DATABASE time, stored in pg_database, and cannot
// be changed. Thus, the effects of strcoll(), strxfrm(), isupper(),
// toupper(), etc. are always in the same fixed locale.
//
// LC_MESSAGES is settable at run time and will take effect
// immediately.
//
// The other categories, LC_MONETARY, LC_NUMERIC, and LC_TIME are
// permanently set to "C", and then we use temporary locale_t
// objects when we need to look up locale data based on the GUCs
// of the same name.  Information is cached when the GUCs change.
// The cached information is only used by the formatting functions
// (to_char, etc.) and the money type.  For the user, this should all be
// transparent.
// Error triggered for locale-sensitive subroutines
// This should be large enough that most strings will fit, but small enough
// that we feel comfortable putting it on the stack
// pg_locale_builtin.c
// pg_locale_icu.c
// pg_locale_libc.c
// GUC settings
export let locale_messages: Ptr = null;
export function set_locale_messages(v: Ptr): Ptr { return (locale_messages = v); }

export let locale_monetary: Ptr = null;
export function set_locale_monetary(v: Ptr): Ptr { return (locale_monetary = v); }

export let locale_numeric: Ptr = null;
export function set_locale_numeric(v: Ptr): Ptr { return (locale_numeric = v); }

export let locale_time: Ptr = null;
export function set_locale_time(v: Ptr): Ptr { return (locale_time = v); }

export let icu_validation_level: number = WARNING;
export function set_icu_validation_level(v: number): number { return (icu_validation_level = v); }

// lc_time localization cache.
//
// We use only the first 7 or 12 entries of these arrays.  The last array
// element is left as NULL for the convenience of outside code that wants
// to sequentially scan these arrays.
export const localized_abbrev_days: Arr<Ptr> = newArray(8, null);
export const localized_full_days: Arr<Ptr> = newArray(8, null);
export const localized_abbrev_months: Arr<Ptr> = newArray(13, null);
export const localized_full_months: Arr<Ptr> = newArray(13, null);

export let default_locale: pg_locale_struct = null;
export function set_default_locale(v: pg_locale_struct): pg_locale_struct { return (default_locale = v); }

// indicates whether locale information cache is valid
export let CurrentLocaleConvValid: boolean = false;
export function set_CurrentLocaleConvValid(v: boolean): boolean { return (CurrentLocaleConvValid = v); }

export let CurrentLCTimeValid: boolean = false;
export function set_CurrentLCTimeValid(v: boolean): boolean { return (CurrentLCTimeValid = v); }

export const c_locale: pg_locale_struct = struct(pg_locale_struct, { deterministic: true, collate_is_c: true, ctype_is_c: true });

// Cache for collation-related knowledge
// hash key: pg_collation OID
// locale_t struct, or 0 if not valid
// needed for simplehash
export let CollationCacheContext: MemoryContextData = null;
export function set_CollationCacheContext(v: MemoryContextData): MemoryContextData { return (CollationCacheContext = v); }

export let CollationCache: collation_cache_hash = null;
export function set_CollationCache(v: collation_cache_hash): collation_cache_hash { return (CollationCache = v); }

// The collation cache is often accessed repeatedly for the same collation, so
// remember the last one used.
export let last_collation_cache_oid: Oid = InvalidOid;
export function set_last_collation_cache_oid(v: Oid): Oid { return (last_collation_cache_oid = v); }

export let last_collation_cache_locale: pg_locale_struct = null;
export function set_last_collation_cache_locale(v: pg_locale_struct): pg_locale_struct { return (last_collation_cache_locale = v); }

/**
 * pg_perm_setlocale
 *
 * This wraps the libc function setlocale(), with two additions.  First, when
 * changing LC_CTYPE, update gettext's encoding for the current message
 * domain.  GNU gettext automatically tracks LC_CTYPE on most platforms, but
 * not on Windows.  Second, if the operation is successful, the corresponding
 * LC_XXX environment variable is set to match.  By setting the environment
 * variable, we ensure that any subsequent use of setlocale(..., "") will
 * preserve the settings made through this routine.  Of course, LC_ALL must
 * also be unset to fully ensure that, but that has to be done elsewhere after
 * all the individual LC_XXX variables have been set correctly.  (Thank you
 * Perl for making this kluge necessary.)
 */
let pg_perm_setlocale$save_lc_ctype: Ptr = newBytes(128);

export function pg_perm_setlocale(category: number, locale: Ptr): Ptr {
  let result: Ptr = null;
  let envvar: Ptr = null;
  result = setlocale(category, locale);
  // WIN32
  if (result === null) {
    return result; // fall out immediately on failure
  }
  // Use the right encoding in translated messages.  Under ENABLE_NLS, let
  // pg_bind_textdomain_codeset() figure it out.  Under !ENABLE_NLS, message
  // format strings are ASCII, but database-encoding strings may enter the
  // message via %s.  This makes the overall message encoding equal to the
  // database encoding.
  if (category === LC_CTYPE) {
    // copy setlocale() return value before callee invokes it again
    strlcpy(pg_perm_setlocale$save_lc_ctype, result, 128);
    result = pg_perm_setlocale$save_lc_ctype;
    SetMessageEncoding(GetDatabaseEncoding());
  }
  switch (category) {
    case LC_COLLATE:
      envvar = $("LC_COLLATE");
      break;
    case LC_CTYPE:
      envvar = $("LC_CTYPE");
      break;
    case LC_MESSAGES:
      envvar = $("LC_MESSAGES");
      // WIN32
      break;
    // LC_MESSAGES
    case LC_MONETARY:
      envvar = $("LC_MONETARY");
      break;
    case LC_NUMERIC:
      envvar = $("LC_NUMERIC");
      break;
    case LC_TIME:
      envvar = $("LC_TIME");
      break;
    default:
      throw elog(22, $c, 253, 'pg_perm_setlocale')("unrecognized LC category: %d", category);
      return null; // keep compiler quiet
  }
  if (setenv(envvar, result, 1) !== 0) {
    return null;
  }
  return result;
}

/**
 * Is the locale name valid for the locale category?
 *
 * If successful, and canonname isn't NULL, a palloc'd copy of the locale's
 * canonical name is stored there.  This is especially useful for figuring out
 * what locale name "" means (ie, the server environment value).  (Actually,
 * it seems that on most implementations that's the only thing it's good for;
 * we could wish that setlocale gave back a canonically spelled version of
 * the locale name, but typically it doesn't.)
 */
export function check_locale(category: number, locale: Ptr, canonname: Arr<Ptr>): boolean {
  let save: Ptr = null;
  let res: Ptr = null;
  // Don't let Windows' non-ASCII locale names in.
  if (!pg_is_ascii(locale)) {
    ereport(19, $c, 283, 'check_locale')?.(errcode(50856066), errmsg("locale name \"%s\" contains non-ASCII characters", locale));
    return false;
  }
  if (canonname) {
    canonname[0] = null; // in case of failure
  }
  save = setlocale(category, null);
  if (save === null) {
    return false; // won't happen, we hope
  }
  // save may be pointing at a modifiable scratch variable, see above.
  save = pstrdup(save);
  // set the locale with setlocale, to see if it accepts it.
  res = setlocale(category, locale);
  // save canonical name if requested.
  if (res !== null && canonname !== null) {
    canonname[0] = pstrdup(res);
  }
  // restore old value.
  if (setlocale(category, save) === null) {
    elog(19, $c, 309, 'check_locale')?.("failed to restore old locale \"%s\"", save);
  }
  pfree(save);
  // Don't let Windows' non-ASCII locale names out.
  if (canonname !== null && canonname[0] !== null && !pg_is_ascii(canonname[0])) {
    ereport(19, $c, 315, 'check_locale')?.(errcode(50856066), errmsg("locale name \"%s\" contains non-ASCII characters", canonname[0]));
    pfree(canonname[0]);
    canonname[0] = null;
    return false;
  }
  return res !== null;
}

/**
 * GUC check/assign hooks
 *
 * For most locale categories, the assign hook doesn't actually set the locale
 * permanently, just reset flags so that the next use will cache the
 * appropriate values.  (See explanation at the top of this file.)
 *
 * Note: we accept value = "" as selecting the postmaster's environment
 * value, whatever it was (so long as the environment setting is legal).
 * This will have been locked down by an earlier call to pg_perm_setlocale.
 */
export function check_locale_monetary(newval: Arr<Ptr>, extra: Arr<any>, source: GucSource): boolean {
  return check_locale(LC_MONETARY, newval[0], null);
}

export function assign_locale_monetary(newval: Ptr, extra: any): void {
  CurrentLocaleConvValid = false;
}

export function check_locale_numeric(newval: Arr<Ptr>, extra: Arr<any>, source: GucSource): boolean {
  return check_locale(LC_NUMERIC, newval[0], null);
}

export function assign_locale_numeric(newval: Ptr, extra: any): void {
  CurrentLocaleConvValid = false;
}

export function check_locale_time(newval: Arr<Ptr>, extra: Arr<any>, source: GucSource): boolean {
  return check_locale(LC_TIME, newval[0], null);
}

export function assign_locale_time(newval: Ptr, extra: any): void {
  CurrentLCTimeValid = false;
}

/**
 * We allow LC_MESSAGES to actually be set globally.
 *
 * Note: we normally disallow value = "" because it wouldn't have consistent
 * semantics (it'd effectively just use the previous value).  However, this
 * is the value passed for PGC_S_DEFAULT, so don't complain in that case,
 * not even if the attempted setting fails due to invalid environment value.
 * The idea there is just to accept the environment setting *if possible*
 * during startup, until we can read the proper value from postgresql.conf.
 */
export function check_locale_messages(newval: Arr<Ptr>, extra: Arr<any>, source: GucSource): boolean {
  if (newval[0].$i8(0) === 0 /* \x0 */) {
    if (source === PGC_S_DEFAULT) {
      return true;
    } else {
      return false;
    }
  }
  // LC_MESSAGES category does not exist everywhere, but accept it anyway
  //
  // On Windows, we can't even check the value, so accept blindly
  return check_locale(LC_MESSAGES, newval[0], null);
}

export function assign_locale_messages(newval: Ptr, extra: any): void {
  // LC_MESSAGES category does not exist everywhere, but accept it anyway.
  // We ignore failure, as per comment above.
  pg_perm_setlocale(LC_MESSAGES, newval);
}

/**
 * Frees the malloced content of a struct lconv.  (But not the struct
 * itself.)  It's important that this not throw elog(ERROR).
 */
export function free_struct_lconv(s: lconv): void {
  free(s.decimal_point);
  free(s.thousands_sep);
  free(s.grouping);
  free(s.int_curr_symbol);
  free(s.currency_symbol);
  free(s.mon_decimal_point);
  free(s.mon_thousands_sep);
  free(s.mon_grouping);
  free(s.positive_sign);
  free(s.negative_sign);
}

/**
 * Check that all fields of a struct lconv (or at least, the ones we care
 * about) are non-NULL.  The field list must match free_struct_lconv().
 */
export function struct_lconv_is_valid(s: lconv): boolean {
  if (s.decimal_point === null) {
    return false;
  }
  if (s.thousands_sep === null) {
    return false;
  }
  if (s.grouping === null) {
    return false;
  }
  if (s.int_curr_symbol === null) {
    return false;
  }
  if (s.currency_symbol === null) {
    return false;
  }
  if (s.mon_decimal_point === null) {
    return false;
  }
  if (s.mon_thousands_sep === null) {
    return false;
  }
  if (s.mon_grouping === null) {
    return false;
  }
  if (s.positive_sign === null) {
    return false;
  }
  if (s.negative_sign === null) {
    return false;
  }
  return true;
}

/**
 * Convert the strdup'd string at *str from the specified encoding to the
 * database encoding.
 */
export function db_encoding_convert(encoding: number, str: Arr<Ptr>): void {
  let pstr: Ptr = null;
  let mstr: Ptr = null;
  // convert the string to the database encoding
  pstr = pg_any_to_server(str[0], strlen(str[0]) | 0, encoding);
  if (samePtr(pstr, str[0])) {
    return; // no conversion happened
  }
  // need it malloc'd not palloc'd
  mstr = strdup(pstr);
  if (mstr === null) {
    throw ereport(21, $c, 489, 'db_encoding_convert')(errcode(8389), errmsg("out of memory"));
  }
  // replace old string
  free(str[0]);
  str[0] = mstr;
  pfree(pstr);
}

/**
 * Return the POSIX lconv struct (contains number/money formatting
 * information) with locale information for all categories.
 */
let PGLC_localeconv$CurrentLocaleConv: lconv = new lconv();
let PGLC_localeconv$CurrentLocaleConvAllocated: boolean = false;

export function PGLC_localeconv(): lconv {
  let extlconv: lconv = null;
  // Did we do it already?
  if (CurrentLocaleConvValid) {
    return PGLC_localeconv$CurrentLocaleConv;
  }
  // Free any already-allocated storage
  if (PGLC_localeconv$CurrentLocaleConvAllocated) {
    free_struct_lconv(PGLC_localeconv$CurrentLocaleConv);
    PGLC_localeconv$CurrentLocaleConvAllocated = false;
  }
  const tmp = new lconv();
  // Use thread-safe method of obtaining a copy of lconv from the operating
  // system.
  if (pg_localeconv_r(locale_monetary, locale_numeric, tmp) !== 0) {
    throw elog(21, $c, 532, 'PGLC_localeconv')("could not get lconv for LC_MONETARY = \"%s\", LC_NUMERIC = \"%s\": %m", locale_monetary, locale_numeric);
  }
  // Must copy data now so we can re-encode it.
  extlconv = tmp;
  const worklconv = new lconv();
  worklconv.decimal_point = strdup(extlconv.decimal_point);
  worklconv.thousands_sep = strdup(extlconv.thousands_sep);
  worklconv.grouping = strdup(extlconv.grouping);
  worklconv.int_curr_symbol = strdup(extlconv.int_curr_symbol);
  worklconv.currency_symbol = strdup(extlconv.currency_symbol);
  worklconv.mon_decimal_point = strdup(extlconv.mon_decimal_point);
  worklconv.mon_thousands_sep = strdup(extlconv.mon_thousands_sep);
  worklconv.mon_grouping = strdup(extlconv.mon_grouping);
  worklconv.positive_sign = strdup(extlconv.positive_sign);
  worklconv.negative_sign = strdup(extlconv.negative_sign);
  // Copy scalar fields as well
  worklconv.int_frac_digits = extlconv.int_frac_digits;
  worklconv.frac_digits = extlconv.frac_digits;
  worklconv.p_cs_precedes = extlconv.p_cs_precedes;
  worklconv.p_sep_by_space = extlconv.p_sep_by_space;
  worklconv.n_cs_precedes = extlconv.n_cs_precedes;
  worklconv.n_sep_by_space = extlconv.n_sep_by_space;
  worklconv.p_sign_posn = extlconv.p_sign_posn;
  worklconv.n_sign_posn = extlconv.n_sign_posn;
  // Free the contents of the object populated by pg_localeconv_r().
  pg_localeconv_free(tmp);
  // If any of the preceding strdup calls failed, complain now.
  if (!struct_lconv_is_valid(worklconv)) {
    throw ereport(21, $c, 563, 'PGLC_localeconv')(errcode(8389), errmsg("out of memory"));
  }
  const $ctx1 = tryStart();
  try {
    {
      let encoding: number = 0;
      // Now we must perform encoding conversion from whatever's associated
      // with the locales into the database encoding.  If we can't identify
      // the encoding implied by LC_NUMERIC or LC_MONETARY (ie we get -1),
      // use PG_SQL_ASCII, which will result in just validating that the
      // strings are OK in the database encoding.
      encoding = pg_get_encoding_from_locale(locale_numeric, true);
      if (encoding < 0) {
        encoding = PG_SQL_ASCII;
      }
      db_encoding_convert(encoding, worklconv.decimal_point$);
      db_encoding_convert(encoding, worklconv.thousands_sep$);
      // grouping is not text and does not require conversion
      encoding = pg_get_encoding_from_locale(locale_monetary, true);
      if (encoding < 0) {
        encoding = PG_SQL_ASCII;
      }
      db_encoding_convert(encoding, worklconv.int_curr_symbol$);
      db_encoding_convert(encoding, worklconv.currency_symbol$);
      db_encoding_convert(encoding, worklconv.mon_decimal_point$);
      db_encoding_convert(encoding, worklconv.mon_thousands_sep$);
      // mon_grouping is not text and does not require conversion
      db_encoding_convert(encoding, worklconv.positive_sign$);
      db_encoding_convert(encoding, worklconv.negative_sign$);
    }
  } catch ($e) {
    catchError($e, $ctx1);
    {
      free_struct_lconv(worklconv);
      throw rethrow();
    }
  }
  tryEnd($ctx1);
  // Everything is good, so save the results.
  PGLC_localeconv$CurrentLocaleConv.$set(worklconv);
  PGLC_localeconv$CurrentLocaleConvAllocated = true;
  CurrentLocaleConvValid = true;
  return PGLC_localeconv$CurrentLocaleConv;
}

// WIN32

/**
 * Subroutine for cache_locale_time().
 * Convert the given string from encoding "encoding" to the database
 * encoding, and store the result at *dst, replacing any previous value.
 */
export function cache_single_string(dst: Arr<Ptr>, src: Ptr, encoding: number): void {
  let ptr: Ptr = null;
  let olddst: Ptr = null;
  // Convert the string to the database encoding, or validate it's OK
  ptr = pg_any_to_server(src, strlen(src) | 0, encoding);
  // Store the string in long-lived storage, replacing any previous value
  olddst = dst[0];
  dst[0] = MemoryContextStrdup(TopMemoryContext, ptr);
  if (olddst) {
    pfree(olddst);
  }
  // Might as well clean up any palloc'd conversion result, too
  if (!samePtr(ptr, src)) {
    pfree(ptr);
  }
}

/** Update the lc_time localization cache variables if needed. */
export function cache_locale_time(): void {
  let bufptr$: Mem = null, bufptr = 0;
  const timenow = [0];
  let timeinfo: tm_ = null;
  let strftimefail: boolean = false;
  let encoding: number = 0;
  let i: number = 0;
  let locale: __locale_struct = null;
  // did we do this already?
  if (CurrentLCTimeValid) {
    return;
  }
  elog(12, $c, 718, 'cache_locale_time')?.("cache_locale_time() executed; locale: \"%s\"", locale_time);
  set_errno(ENOENT);
  locale = newlocale(LC_ALL_MASK, locale_time, null);
  if (locale === null) {
    report_newlocale_failure(locale_time);
  }
  // We use times close to current time as data for strftime().
  timenow[0] = time(null);
  const timeinfobuf = new tm_();
  timeinfo = gmtime_r(timenow, timeinfobuf);
  const buf = newBytes(3040);
  // Store the strftime results in MAX_L10N_DATA-sized portions of buf[]
  bufptr$ = memOf(buf), bufptr = offOf(buf);
  // MAX_L10N_DATA is sufficient buffer space for every known locale, and
  // POSIX defines no strftime() errors.  (Buffer space exhaustion is not an
  // error.)  An implementation might report errors (e.g. ENOMEM) by
  // returning 0 (or, less plausibly, a negative value) and setting errno.
  // Report errno just in case the implementation did that, but clear it in
  // advance of the calls so we don't emit a stale, unrelated errno.
  set_errno(0);
  // localized days
  for (i = 0; i < 7; i++) {
    timeinfo.tm_wday = i;
    if (strftime_l(ptrTo(bufptr$, bufptr), MAX_L10N_DATA, $("%a"), timeinfo, locale) <= 0) {
      strftimefail = true;
    }
    bufptr += MAX_L10N_DATA;
    if (strftime_l(ptrTo(bufptr$, bufptr), MAX_L10N_DATA, $("%A"), timeinfo, locale) <= 0) {
      strftimefail = true;
    }
    bufptr += MAX_L10N_DATA;
  }
  // localized months
  for (i = 0; i < 12; i++) {
    timeinfo.tm_mon = i;
    timeinfo.tm_mday = 1; // make sure we don't have invalid date
    if (strftime_l(ptrTo(bufptr$, bufptr), MAX_L10N_DATA, $("%b"), timeinfo, locale) <= 0) {
      strftimefail = true;
    }
    bufptr += MAX_L10N_DATA;
    if (strftime_l(ptrTo(bufptr$, bufptr), MAX_L10N_DATA, $("%B"), timeinfo, locale) <= 0) {
      strftimefail = true;
    }
    bufptr += MAX_L10N_DATA;
  }
  freelocale(locale);
  // At this point we've done our best to clean up, and can throw errors, or
  // call functions that might throw errors, with a clean conscience.
  if (strftimefail) {
    throw elog(21, $c, 784, 'cache_locale_time')("strftime_l() failed");
  }
  // As in PGLC_localeconv(), we must convert strftime()'s output from the
  // encoding implied by LC_TIME to the database encoding.  If we can't
  // identify the LC_TIME encoding, just perform encoding validation.
  encoding = pg_get_encoding_from_locale(locale_time, true);
  if (encoding < 0) {
    encoding = PG_SQL_ASCII;
  }
  // WIN32
  bufptr$ = memOf(buf), bufptr = offOf(buf);
  // localized days
  for (i = 0; i < 7; i++) {
    cache_single_string(subArr(localized_abbrev_days, i), ptrTo(bufptr$, bufptr), encoding);
    bufptr += MAX_L10N_DATA;
    cache_single_string(subArr(localized_full_days, i), ptrTo(bufptr$, bufptr), encoding);
    bufptr += MAX_L10N_DATA;
  }
  localized_abbrev_days[7] = null;
  localized_full_days[7] = null;
  // localized months
  for (i = 0; i < 12; i++) {
    cache_single_string(subArr(localized_abbrev_months, i), ptrTo(bufptr$, bufptr), encoding);
    bufptr += MAX_L10N_DATA;
    cache_single_string(subArr(localized_full_months, i), ptrTo(bufptr$, bufptr), encoding);
    bufptr += MAX_L10N_DATA;
  }
  localized_abbrev_months[12] = null;
  localized_full_months[12] = null;
  CurrentLCTimeValid = true;
}

// WIN32 && LC_MESSAGES

/** Create a new pg_locale_t struct for the given collation oid. */
export function create_pg_locale(collid: Oid, context: MemoryContextData): pg_locale_struct {
  let tp: HeapTupleData = null;
  let collform: FormData_pg_collation = null;
  let result: pg_locale_struct = null;
  let datum: Datum = 0;
  const isnull = [false];
  tp = SearchSysCache1(COLLOID, ObjectIdGetDatum(collid));
  if (tp === null) {
    throw elog(21, $c, 1059, 'create_pg_locale')("cache lookup failed for collation %u", collid);
  }
  collform = FormData_pg_collation.of(GETSTRUCT(tp));
  if (collform.collprovider === COLLPROVIDER_BUILTIN) {
    result = create_pg_locale_builtin(collid, context);
  } else if (collform.collprovider === COLLPROVIDER_ICU) {
    result = create_pg_locale_icu(collid, context);
  } else if (collform.collprovider === COLLPROVIDER_LIBC) {
    result = create_pg_locale_libc(collid, context);
  } else {
    // shouldn't happen
    throw elog(21, $c, 1070, 'create_pg_locale')("unsupported collprovider for %s: %c", "create_pg_locale", collform.collprovider);
  }
  result.is_default = false;
  datum = SysCacheGetAttr(COLLOID, tp, Anum_pg_collation_collversion, isnull);
  if (!isnull[0]) {
    let actual_versionstr: Ptr = null;
    let collversionstr: Ptr = null;
    collversionstr = text_to_cstring(DatumGetPointer(datum));
    if (collform.collprovider === COLLPROVIDER_LIBC) {
      datum = SysCacheGetAttrNotNull(COLLOID, tp, Anum_pg_collation_collcollate);
    } else {
      datum = SysCacheGetAttrNotNull(COLLOID, tp, Anum_pg_collation_colllocale);
    }
    actual_versionstr = get_collation_actual_version(collform.collprovider, text_to_cstring(DatumGetPointer(datum)));
    if (actual_versionstr === null) {
      // This could happen when specifying a version in CREATE COLLATION
      // but the provider does not support versioning, or manually
      // creating a mess in the catalogs.
      throw ereport(21, $c, 1103, 'create_pg_locale')(errmsg("collation \"%s\" has no actual version, but a version was recorded", collform.collname.data));
    }
    if (strcmp(actual_versionstr, collversionstr) !== 0) {
      ereport(19, $c, 1109, 'create_pg_locale')?.(errmsg("collation \"%s\" has version mismatch", collform.collname.data), errdetail("The collation in the database was created using version %s, but the operating system provides version %s.", collversionstr, actual_versionstr), errhint("Rebuild all objects affected by this collation and run ALTER COLLATION %s REFRESH VERSION, or build PostgreSQL with the right library version.", quote_qualified_identifier(get_namespace_name(collform.collnamespace), collform.collname.data)));
    }
  }
  ReleaseSysCache(tp);
  return result;
}

/** Initialize default_locale with database locale settings. */
export function init_database_collation(): void {
  let tup: HeapTupleData = null;
  let dbform: FormData_pg_database = null;
  let result: pg_locale_struct = null;
  // Fetch our pg_database row normally, via syscache
  tup = SearchSysCache1(DATABASEOID, ObjectIdGetDatum(MyDatabaseId));
  if (tup === null) {
    throw elog(21, $c, 1142, 'init_database_collation')("cache lookup failed for database %u", MyDatabaseId);
  }
  dbform = FormData_pg_database.of(GETSTRUCT(tup));
  if (dbform.datlocprovider === COLLPROVIDER_BUILTIN) {
    result = create_pg_locale_builtin(DEFAULT_COLLATION_OID, TopMemoryContext);
  } else if (dbform.datlocprovider === COLLPROVIDER_ICU) {
    result = create_pg_locale_icu(DEFAULT_COLLATION_OID, TopMemoryContext);
  } else if (dbform.datlocprovider === COLLPROVIDER_LIBC) {
    result = create_pg_locale_libc(DEFAULT_COLLATION_OID, TopMemoryContext);
  } else {
    // shouldn't happen
    throw elog(21, $c, 1156, 'init_database_collation')("unsupported collprovider for %s: %c", "init_database_collation", dbform.datlocprovider);
  }
  result.is_default = true;
  ReleaseSysCache(tup);
  default_locale = result;
}

/** Get database default locale. */
export function pg_database_locale(): pg_locale_struct {
  return pg_newlocale_from_collation(DEFAULT_COLLATION_OID);
}

/**
 * Create a pg_locale_t from a collation OID.  Results are cached for the
 * lifetime of the backend.  Thus, do not free the result with freelocale().
 *
 * For simplicity, we always generate COLLATE + CTYPE even though we
 * might only need one of them.  Since this is called only once per session,
 * it shouldn't cost much.
 */
export function pg_newlocale_from_collation(collid: Oid): pg_locale_struct {
  let cache_entry: collation_cache_entry = null;
  const found = [false];
  if (collid === DEFAULT_COLLATION_OID) {
    // should not happen: init_database_collation() not yet run
    if (default_locale === null) {
      throw elog(21, $c, 1198, 'pg_newlocale_from_collation')("default locale not initialized");
    }
    return default_locale;
  }
  // Some callers expect C_COLLATION_OID to succeed even without catalog
  // access.
  if (collid === C_COLLATION_OID) {
    return c_locale;
  }
  if (collid === 0) {
    throw elog(21, $c, 1211, 'pg_newlocale_from_collation')("cache lookup failed for collation %u", collid);
  }
  AssertCouldGetRelation();
  if (last_collation_cache_oid === collid) {
    return last_collation_cache_locale;
  }
  if (CollationCache === null) {
    CollationCacheContext = AllocSetContextCreateInternal(TopMemoryContext, $("collation cache"), 0, 8192, 8388608);
    CollationCache = collation_cache_create(CollationCacheContext, 16, null);
  }
  cache_entry = collation_cache_insert(CollationCache, collid, found);
  if (!found[0]) {
    // Make sure cache entry is marked invalid, in case we fail before
    // setting things.
    cache_entry.locale = null;
  }
  if (cache_entry.locale === null) {
    cache_entry.locale = create_pg_locale(collid, CollationCacheContext);
  }
  last_collation_cache_oid = collid;
  last_collation_cache_locale = cache_entry.locale;
  return cache_entry.locale;
}

/**
 * Get provider-specific collation version string for the given collation from
 * the operating system/library.
 */
export function get_collation_actual_version(collprovider: number, collcollate: Ptr): Ptr {
  let collversion: Ptr = null;
  if (collprovider === COLLPROVIDER_BUILTIN) {
    collversion = get_collation_actual_version_builtin(collcollate);
  } else if (collprovider === COLLPROVIDER_ICU) {
    collversion = get_collation_actual_version_icu(collcollate);
  } else if (collprovider === COLLPROVIDER_LIBC) {
    collversion = get_collation_actual_version_libc(collcollate);
  }
  return collversion;
}

/** lowercasing/casefolding in C locale */
export function strlower_c(dst: Ptr, dstsize: number, src: Ptr, srclen: number): number {
  let i: number = 0;
  for (i = 0; i < srclen && i < dstsize; i++) {
    dst.$m.i8[dst.$o + i] = toInt8(pg_ascii_tolower(src.$m.i8[src.$o + i] & 0xff));
  }
  if (i < dstsize) {
    dst.$m.i8[dst.$o + i] = 0 /* \x0 */;
  }
  return srclen;
}

/** titlecasing in C locale */
export function strtitle_c(dst: Ptr, dstsize: number, src: Ptr, srclen: number): number {
  let wasalnum: boolean = false;
  let i: number = 0;
  for (i = 0; i < srclen && i < dstsize; i++) {
    const c: number = src.$m.i8[src.$o + i];
    if (wasalnum) {
      dst.$m.i8[dst.$o + i] = toInt8(pg_ascii_tolower(c & 0xff));
    } else {
      dst.$m.i8[dst.$o + i] = toInt8(pg_ascii_toupper(c & 0xff));
    }
    wasalnum = c >= 48 /* '0' */ && c <= 57 /* '9' */ || c >= 65 /* 'A' */ && c <= 90 /* 'Z' */ || c >= 97 /* 'a' */ && c <= 122 /* 'z' */;
  }
  if (i < dstsize) {
    dst.$m.i8[dst.$o + i] = 0 /* \x0 */;
  }
  return srclen;
}

/** uppercasing in C locale */
export function strupper_c(dst: Ptr, dstsize: number, src: Ptr, srclen: number): number {
  let i: number = 0;
  for (i = 0; i < srclen && i < dstsize; i++) {
    dst.$m.i8[dst.$o + i] = toInt8(pg_ascii_toupper(src.$m.i8[src.$o + i] & 0xff));
  }
  if (i < dstsize) {
    dst.$m.i8[dst.$o + i] = 0 /* \x0 */;
  }
  return srclen;
}

/**
 * pg_strlower()
 *
 * Convert src to lowercase, and return the result length (not including
 * terminating NUL).
 *
 * Lowercasing is intended for human-readable display.  If the goal is to
 * convert to a canonical caseless form, see pg_strfold().
 *
 * src must be in the database encoding with no embedded NULs.  If dstsize is
 * zero, dst may be NULL, which is useful for calculating the required buffer
 * size before allocating.
 *
 * If the result length is less than dstsize, the NUL-terminated result is
 * stored in dst.  Otherwise, the contents of dst are undefined, and the
 * caller should use the return value to resize the buffer and retry.
 */
export function pg_strlower(dst: Ptr, dstsize: number, src: Ptr, srclen: number, locale: pg_locale_struct): number {
  if (locale.ctype === null) {
    return strlower_c(dst, dstsize, src, srclen);
  } else {
    return locale.ctype.strlower(dst, dstsize, src, srclen, locale);
  }
}

/**
 * pg_strtitle()
 *
 * Convert src to titlecase, and return the result length (not including
 * terminating NUL).
 *
 * Titlecasing is intended for human-readable display.  A titlecase string has
 * the initial letter of each word uppercased (or changed to a special
 * titlecase form, if available), and all other characters lowercased.  Used
 * to implement the SQL INITCAP() function.
 *
 * src must be in the database encoding with no embedded NULs.  If dstsize is
 * zero, dst may be NULL, which is useful for calculating the required buffer
 * size before allocating.
 *
 * If the result length is less than dstsize, the NUL-terminated result is
 * stored in dst.  Otherwise, the contents of dst are undefined, and the
 * caller should use the return value to resize the buffer and retry.
 */
export function pg_strtitle(dst: Ptr, dstsize: number, src: Ptr, srclen: number, locale: pg_locale_struct): number {
  if (locale.ctype === null) {
    return strtitle_c(dst, dstsize, src, srclen);
  } else {
    return locale.ctype.strtitle(dst, dstsize, src, srclen, locale);
  }
}

/**
 * pg_strupper()
 *
 * Convert src to uppercase, and return the result length (not including
 * terminating NUL).
 *
 * Uppercasing is intended for human-readable display.  If the goal is to
 * convert to a canonical caseless form, see pg_strfold().
 *
 * src must be in the database encoding with no embedded NULs.  If dstsize is
 * zero, dst may be NULL, which is useful for calculating the required buffer
 * size before allocating.
 *
 * If the result length is less than dstsize, the NUL-terminated result is
 * stored in dst.  Otherwise, the contents of dst are undefined, and the
 * caller should use the return value to resize the buffer and retry.
 */
export function pg_strupper(dst: Ptr, dstsize: number, src: Ptr, srclen: number, locale: pg_locale_struct): number {
  if (locale.ctype === null) {
    return strupper_c(dst, dstsize, src, srclen);
  } else {
    return locale.ctype.strupper(dst, dstsize, src, srclen, locale);
  }
}

/**
 * pg_strfold()
 *
 * Casefold src, and return the result length (not including terminating
 * NUL).
 *
 * Casefolding produces a canonical string such that, iff the casefolded
 * strings are equal, the original strings are a case-insensitive match (the
 * strength of this guarantee depends on normalization, provider and locale).
 * In practice the result is similar to lowercasing, but the purpose is
 * different: lowercasing is for human-readable display; whereas casefolding
 * is meant to canonicalize complex mappings reliably without regard for
 * display.  Unicode guarantees that casefolding is stable across versions if
 * the original string consists only of assigned code points.
 *
 * src must be in the database encoding with no embedded NULs.  If dstsize is
 * zero, dst may be NULL, which is useful for calculating the required buffer
 * size before allocating.
 *
 * If the result length is less than dstsize, the NUL-terminated result is
 * stored in dst.  Otherwise, the contents of dst are undefined, and the
 * caller should use the return value to resize the buffer and retry.
 */
export function pg_strfold(dst: Ptr, dstsize: number, src: Ptr, srclen: number, locale: pg_locale_struct): number {
  // in the C locale, casefolding is the same as lowercasing
  if (locale.ctype === null) {
    return strlower_c(dst, dstsize, src, srclen);
  } else {
    return locale.ctype.strfold(dst, dstsize, src, srclen, locale);
  }
}

/**
 * pg_strcoll
 *
 * Like pg_strncoll for NUL-terminated input strings.
 */
export function pg_strcoll(arg1: Ptr, arg2: Ptr, locale: pg_locale_struct): number {
  if (locale.collate === null) {
    return strcmp(arg1, arg2);
  } else {
    return locale.collate.strcoll(arg1, arg2, locale);
  }
}

/**
 * pg_strncoll
 *
 * Compare strings according to the given locale.
 *
 * Strings must be encoded in the database encoding with no embedded NULs.
 *
 * The caller is responsible for breaking ties if the collation is
 * deterministic; this maintains consistency with pg_strnxfrm(), which cannot
 * easily account for deterministic collations.
 */
export function pg_strncoll(arg1: Ptr, len1: number, arg2: Ptr, len2: number, locale: pg_locale_struct): number {
  if (locale.collate === null) {
    let result: number = memcmp(arg1, arg2, len1 < len2 ? len1 : len2);
    if (result === 0 && len1 !== len2) {
      result = len1 < len2 ? -1 : 1;
    }
    return result;
  } else {
    return locale.collate.strncoll(arg1, len1, arg2, len2, locale);
  }
}

/**
 * Return true if the locale supports pg_strxfrm() and pg_strnxfrm();
 * otherwise false.
 */
export function pg_strxfrm_enabled(locale: pg_locale_struct): boolean {
  if (locale.collate === null) {
    return true;
  }
  // locale->collate->strnxfrm is still a required method, even if it may
  // have the wrong behavior, because the planner uses it for estimates in
  // some cases.
  return locale.collate.strxfrm_is_safe;
}

/**
 * pg_strxfrm
 *
 * Like pg_strnxfrm for a NUL-terminated input string.
 */
export function pg_strxfrm(dest: Ptr, src: Ptr, destsize: number, locale: pg_locale_struct): number {
  if (locale.collate === null) {
    return pg_strnxfrm(dest, destsize, src, strlen(src), locale);
  } else {
    return locale.collate.strxfrm(dest, destsize, src, locale);
  }
}

/**
 * pg_strnxfrm
 *
 * Transforms 'src' to a nul-terminated string stored in 'dest' such that
 * ordinary strcmp() on transformed strings is equivalent to pg_strcoll() on
 * untransformed strings.
 *
 * String must be encoded in the database encoding with no embedded NULs.  If
 * 'destsize' is zero, 'dest' may be NULL.
 *
 * Not all providers support pg_strnxfrm() safely. The caller should check
 * pg_strxfrm_enabled() first, otherwise this function may return wrong
 * results or an error.
 *
 * Returns the number of bytes needed (NB: or more; see comments above
 * strnxfrm_libc()) to store the transformed string, excluding the terminating
 * nul byte. If the value returned is 'destsize' or greater, the resulting
 * contents of 'dest' are undefined, and the caller should use the return
 * value to resize the buffer.
 */
export function pg_strnxfrm(dest: Ptr, destsize: number, src: Ptr, srclen: number, locale: pg_locale_struct): number {
  if (locale.collate === null) {
    if (destsize > srclen) {
      memcpy(dest, src, srclen);
      dest.$m.i8[dest.$o + srclen] = 0 /* \x0 */;
    }
    return srclen;
  }
  return locale.collate.strnxfrm(dest, destsize, src, srclen, locale);
}

/**
 * Return true if the locale supports pg_strxfrm_prefix() and
 * pg_strnxfrm_prefix(); otherwise false.
 */
export function pg_strxfrm_prefix_enabled(locale: pg_locale_struct): boolean {
  if (locale.collate === null) {
    return true;
  } else {
    return locale.collate.strnxfrm_prefix !== null;
  }
}

/**
 * pg_strxfrm_prefix
 *
 * Like pg_strnxfrm_prefix for a NUL-terminated input string.
 */
export function pg_strxfrm_prefix(dest: Ptr, src: Ptr, destsize: number, locale: pg_locale_struct): number {
  if (locale.collate === null) {
    return pg_strnxfrm_prefix(dest, destsize, src, strlen(src), locale);
  } else {
    return locale.collate.strxfrm_prefix(dest, destsize, src, locale);
  }
}

/**
 * pg_strnxfrm_prefix
 *
 * Transforms 'src' to a byte sequence stored in 'dest' such that ordinary
 * memcmp() on the byte sequence is equivalent to pg_strncoll() on
 * untransformed strings. The result is not nul-terminated.
 *
 * String must be encoded in the database encoding with no embedded NULs. If
 * destsize is zero, dest may be NULL.
 *
 * Not all providers support pg_strnxfrm_prefix() safely. The caller must
 * check pg_strxfrm_prefix_enabled() first.
 *
 * If destsize is not large enough to hold the resulting byte sequence, stores
 * only the first destsize bytes in 'dest'. Returns the number of bytes
 * actually copied to 'dest'.
 */
export function pg_strnxfrm_prefix(dest: Ptr, destsize: number, src: Ptr, srclen: number, locale: pg_locale_struct): number {
  if (locale.collate === null) {
    const len: number = srclen < destsize ? srclen : destsize;
    if (destsize > 0) {
      memcpy(dest, src, len);
    }
    return len;
  } else {
    return locale.collate.strnxfrm_prefix(dest, destsize, src, srclen, locale);
  }
}

/**
 * pg_iswdigit(), pg_iswalpha(), etc.
 *
 * Character semantics for pattern-matching.  Uses pg_wchar, which is an
 * encoding-dependent value, which may or may not be equivalent to a code
 * point.
 *
 * For case-mapping an entire string, use pg_strlower(), etc., instead.
 * String based functions can handle one-to-many and context-sensitive
 * mappings.
 */
export function pg_iswdigit(wc: pg_wchar, locale: pg_locale_struct): boolean {
  if (locale.ctype === null) {
    return wc <= 127 && (pg_char_properties.$m.u8[pg_char_properties.$o + wc] & PG_ISDIGIT) !== 0;
  } else {
    return locale.ctype.wc_isdigit(wc, locale);
  }
}

export function pg_iswalpha(wc: pg_wchar, locale: pg_locale_struct): boolean {
  if (locale.ctype === null) {
    return wc <= 127 && (pg_char_properties.$m.u8[pg_char_properties.$o + wc] & PG_ISALPHA) !== 0;
  } else {
    return locale.ctype.wc_isalpha(wc, locale);
  }
}

export function pg_iswalnum(wc: pg_wchar, locale: pg_locale_struct): boolean {
  if (locale.ctype === null) {
    return wc <= 127 && (pg_char_properties.$m.u8[pg_char_properties.$o + wc] & PG_ISALNUM) !== 0;
  } else {
    return locale.ctype.wc_isalnum(wc, locale);
  }
}

export function pg_iswupper(wc: pg_wchar, locale: pg_locale_struct): boolean {
  if (locale.ctype === null) {
    return wc <= 127 && (pg_char_properties.$m.u8[pg_char_properties.$o + wc] & PG_ISUPPER) !== 0;
  } else {
    return locale.ctype.wc_isupper(wc, locale);
  }
}

export function pg_iswlower(wc: pg_wchar, locale: pg_locale_struct): boolean {
  if (locale.ctype === null) {
    return wc <= 127 && (pg_char_properties.$m.u8[pg_char_properties.$o + wc] & PG_ISLOWER) !== 0;
  } else {
    return locale.ctype.wc_islower(wc, locale);
  }
}

export function pg_iswgraph(wc: pg_wchar, locale: pg_locale_struct): boolean {
  if (locale.ctype === null) {
    return wc <= 127 && (pg_char_properties.$m.u8[pg_char_properties.$o + wc] & PG_ISGRAPH) !== 0;
  } else {
    return locale.ctype.wc_isgraph(wc, locale);
  }
}

export function pg_iswprint(wc: pg_wchar, locale: pg_locale_struct): boolean {
  if (locale.ctype === null) {
    return wc <= 127 && (pg_char_properties.$m.u8[pg_char_properties.$o + wc] & PG_ISPRINT) !== 0;
  } else {
    return locale.ctype.wc_isprint(wc, locale);
  }
}

export function pg_iswpunct(wc: pg_wchar, locale: pg_locale_struct): boolean {
  if (locale.ctype === null) {
    return wc <= 127 && (pg_char_properties.$m.u8[pg_char_properties.$o + wc] & PG_ISPUNCT) !== 0;
  } else {
    return locale.ctype.wc_ispunct(wc, locale);
  }
}

export function pg_iswspace(wc: pg_wchar, locale: pg_locale_struct): boolean {
  if (locale.ctype === null) {
    return wc <= 127 && (pg_char_properties.$m.u8[pg_char_properties.$o + wc] & PG_ISSPACE) !== 0;
  } else {
    return locale.ctype.wc_isspace(wc, locale);
  }
}

export function pg_iswxdigit(wc: pg_wchar, locale: pg_locale_struct): boolean {
  if (locale.ctype === null) {
    return wc <= 127 && ((pg_char_properties.$m.u8[pg_char_properties.$o + wc] & PG_ISDIGIT) !== 0 || (wc >= 65 /* 'A' */ && wc <= 70 /* 'F' */ || wc >= 97 /* 'a' */ && wc <= 102 /* 'f' */));
  } else {
    return locale.ctype.wc_isxdigit(wc, locale);
  }
}

/**
 * Is the character potentially case-varying? Used by ILIKE to extract a
 * prefix suitable for an index search. Safe to return true if the character
 * can't be easily classified.
 */
export function pg_iswcased(wc: pg_wchar, locale: pg_locale_struct): boolean {
  // for the C locale, Cased and Alpha are equivalent
  if (locale.ctype === null) {
    return wc <= 127 && (pg_char_properties.$m.u8[pg_char_properties.$o + wc] & PG_ISALPHA) !== 0;
  } else {
    return locale.ctype.wc_iscased(wc, locale);
  }
}

export function pg_towupper(wc: pg_wchar, locale: pg_locale_struct): pg_wchar {
  if (locale.ctype === null) {
    if (wc <= 127) {
      return pg_ascii_toupper(wc & 0xff);
    }
    return wc;
  } else {
    return locale.ctype.wc_toupper(wc, locale);
  }
}

export function pg_towlower(wc: pg_wchar, locale: pg_locale_struct): pg_wchar {
  if (locale.ctype === null) {
    if (wc <= 127) {
      return pg_ascii_tolower(wc & 0xff);
    }
    return wc;
  } else {
    return locale.ctype.wc_tolower(wc, locale);
  }
}

/** version of Unicode used by ICU */
export function pg_icu_unicode_version(): Ptr {
  return $("16.0");
}

/**
 * Return required encoding ID for the given locale, or -1 if any encoding is
 * valid for the locale.
 */
export function builtin_locale_encoding(locale: Ptr): number {
  if (strcmp(locale, $("C")) === 0) {
    return -1;
  } else if (strcmp(locale, $("C.UTF-8")) === 0) {
    return PG_UTF8;
  } else if (strcmp(locale, $("PG_UNICODE_FAST")) === 0) {
    return PG_UTF8;
  }
  throw ereport(21, $c, 1790, 'builtin_locale_encoding')(errcode(151027844), errmsg("invalid locale name \"%s\" for builtin provider", locale));
  return 0; // keep compiler quiet
}

/**
 * Validate the locale and encoding combination, and return the canonical form
 * of the locale name.
 */
export function builtin_validate_locale(encoding: number, locale: Ptr): Ptr {
  let canonical_name: Ptr = null;
  let required_encoding: number = 0;
  if (strcmp(locale, $("C")) === 0) {
    canonical_name = $("C");
  } else if (strcmp(locale, $("C.UTF-8")) === 0 || strcmp(locale, $("C.UTF8")) === 0) {
    canonical_name = $("C.UTF-8");
  } else if (strcmp(locale, $("PG_UNICODE_FAST")) === 0) {
    canonical_name = $("PG_UNICODE_FAST");
  }
  if (canonical_name === null) {
    throw ereport(21, $c, 1817, 'builtin_validate_locale')(errcode(151027844), errmsg("invalid locale name \"%s\" for builtin provider", locale));
  }
  required_encoding = builtin_locale_encoding(canonical_name);
  if (required_encoding >= 0 && encoding !== required_encoding) {
    throw ereport(21, $c, 1824, 'builtin_validate_locale')(errcode(151027844), errmsg("encoding \"%s\" does not match locale \"%s\"", pg_encoding_to_char_private(encoding), locale));
  }
  return canonical_name;
}

/**
 * Return the BCP47 language tag representation of the requested locale.
 *
 * This function should be called before passing the string to ucol_open(),
 * because conversion to a language tag also performs "level 2
 * canonicalization". In addition to producing a consistent format, level 2
 * canonicalization is able to more accurately interpret different input
 * locale string formats, such as POSIX and .NET IDs.
 */
export function icu_language_tag(loc_str: Ptr, elevel: number): Ptr {
  const status = [0];
  let langtag: Ptr = null;
  let buflen: number = 32; // arbitrary starting buffer size
  const strict: boolean = true;
  // A BCP47 language tag doesn't have a clearly-defined upper limit (cf.
  // RFC5646 section 4.4). Additionally, in older ICU versions,
  // uloc_toLanguageTag() doesn't always return the ultimate length on the
  // first call, necessitating a loop.
  langtag = palloc(buflen);
  while (true) {
    status[0] = U_ZERO_ERROR;
    uloc_toLanguageTag(loc_str, langtag, buflen | 0, +strict, status);
    // try again if the buffer is not large enough
    if (((status[0] | 0) === U_BUFFER_OVERFLOW_ERROR || (status[0] | 0) === U_STRING_NOT_TERMINATED_WARNING) && buflen < MaxAllocSize) {
      buflen = buflen * 2 < 0x3fffffff ? buflen * 2 : 0x3fffffff;
      langtag = repalloc(langtag, buflen);
      continue;
    }
    break;
  }
  if ((status[0] | 0) > U_ZERO_ERROR) {
    pfree(langtag);
    if (elevel > 0) {
      ereport(elevel, $c, 1882, 'icu_language_tag')?.(errcode(50856066), errmsg("could not convert locale name \"%s\" to language tag: %s", loc_str, u_errorName(status[0])));
    }
    return null;
  }
  return langtag;
  // not USE_ICU
  // not USE_ICU
}

/** Perform best-effort check that the locale is a valid one. */
export function icu_validate_locale(loc_str: Ptr): void {
  let collator: UCollator = null;
  const status = [0];
  let found: boolean = false;
  let elevel: number = icu_validation_level;
  // no validation
  if (elevel < 0) {
    return;
  }
  // downgrade to WARNING during pg_upgrade
  if (IsBinaryUpgrade && elevel > WARNING) {
    elevel = WARNING;
  }
  // validate that we can extract the language
  status[0] = U_ZERO_ERROR;
  const lang = newBytes(12);
  uloc_getLanguage(loc_str, lang, ULOC_LANG_CAPACITY, status);
  if ((status[0] | 0) > U_ZERO_ERROR || (status[0] | 0) === U_STRING_NOT_TERMINATED_WARNING) {
    ereport(elevel, $c, 1924, 'icu_validate_locale')?.(errcode(50856066), errmsg("could not get language from ICU locale \"%s\": %s", loc_str, u_errorName(status[0])), errhint("To disable ICU locale validation, set the parameter \"%s\" to \"%s\".", "icu_validation_level", "disabled"));
    return;
  }
  // check for special language name
  if (strcmp(lang, $("")) === 0 || strcmp(lang, $("root")) === 0 || strcmp(lang, $("und")) === 0) {
    found = true;
  }
  // search for matching language within ICU
  for (let i: number = 0; !found && i < uloc_countAvailable(); i++) {
    const otherloc: Ptr = uloc_getAvailable(i);
    status[0] = U_ZERO_ERROR;
    const otherlang = newBytes(12);
    uloc_getLanguage(otherloc, otherlang, ULOC_LANG_CAPACITY, status);
    if ((status[0] | 0) > U_ZERO_ERROR || (status[0] | 0) === U_STRING_NOT_TERMINATED_WARNING) {
      continue;
    }
    if (strcmp(lang, otherlang) === 0) {
      found = true;
    }
  }
  if (!found) {
    ereport(elevel, $c, 1954, 'icu_validate_locale')?.(errcode(50856066), errmsg("ICU locale \"%s\" has unknown language \"%s\"", loc_str, lang), errhint("To disable ICU locale validation, set the parameter \"%s\" to \"%s\".", "icu_validation_level", "disabled"));
  }
  // check that it can be opened
  collator = pg_ucol_open(loc_str);
  ucol_close(collator);
  // not USE_ICU
  // not USE_ICU
}

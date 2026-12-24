// pgtz.c
//   Timezone Library Integration Functions
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/timezone/pgtz.c
import { AllocateDir, FreeDir, ReadDir, ReadDirExtended } from '../backend/storage/file/fd.ts';
import { errcode_for_file_access, errmsg, errmsg_internal } from '../backend/utils/error/elog.ts';
import { my_exec_path } from '../backend/utils/init/globals.ts';
import { pstrdup } from '../backend/utils/mmgr/mcxt.ts';
import { get_dirent_type } from '../common/file_utils.ts';
import { PG_BINARY } from '../include/c.ts';
import { PGFILETYPE_DIR } from '../include/common/file_utils.ts';
import { SECS_PER_HOUR, SECS_PER_MINUTE } from '../include/datatype/timestamp.ts';
import { MAXPGPATH } from '../include/pg_config_manual.ts';
import { TZ_STRLEN_MAX } from '../include/pgtime.ts';
import { pg_tz, state } from '../include/pgtz.ts';
import { O_RDONLY } from '../include/system.ts';
import { ERROR, LOG } from '../include/utils/elog.ts';
import { HASHCTL, HASH_ELEM, HASH_ENTER, HASH_FIND, HASH_STRINGS } from '../include/utils/hsearch.ts';
import { get_share_path } from '../port/path.ts';
import { pg_strncasecmp, pg_toupper } from '../port/pgstrcasecmp.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, elemAt, memOf, newArray, newBytes, offOf, ptrTo, setArr, toInt8, zeroArr } from '../runtime/c.ts';
import { elog, ereport } from '../runtime/error.ts';
import { hash_create, hash_search } from '../runtime/hash.ts';
import { open } from '../runtime/io.ts';
import { strchr, strcmp, strcpy, strlcpy, strlen } from '../runtime/libc.ts';
import { pfree } from '../runtime/memory.ts';
import { pg_snprintf } from '../runtime/printf.ts';
import { pg_tz_acceptable, tzload, tzparse } from './localtime.ts';
import type { DIR, dirent } from '../include/system.ts';
import type { HTAB } from '../runtime/hash.ts';

export const MAX_TZDIR_DEPTH = 10;

/**
 * We keep loaded timezones in a hashtable so we don't have to
 * load and parse the TZ definition file every time one is selected.
 * Because we want timezone names to be found case-insensitively,
 * the hash key is the uppercased name of the zone.
 */
export class pg_tz_cache extends Struct {
  tznameupper: Ptr = newBytes(256);
  tz: pg_tz = new pg_tz();
  $copy(s: any): void { setArr(this.tznameupper, s.tznameupper, 256); this.tz.$set(s.tz); }
  $clear(): void { zeroArr(this.tznameupper, "mem", 256, null); this.tz.$zero(); }
  static at(p: pg_tz_cache, i: number): pg_tz_cache { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 26000;
  static $layout: Layout = [["tznameupper", 0, "mem[]", 256], ["tz", 256, "obj", 0, () => pg_tz]];
}

export class pg_tzenum extends Struct {
  baselen: number = 0;
  depth: number = 0;
  dirdesc: Arr<DIR> = newArray(10, null);
  dirname: Arr<Ptr> = newArray(10, null);
  tz: pg_tz = new pg_tz();
  $copy(s: any): void { this.baselen = s.baselen; this.depth = s.depth; setArr(this.dirdesc, s.dirdesc, 10); setArr(this.dirname, s.dirname, 10); this.tz.$set(s.tz); }
  $clear(): void { this.baselen = 0; this.depth = 0; zeroArr(this.dirdesc, "ptr", 10, null); zeroArr(this.dirname, "ptr", 10, null); this.tz.$zero(); }
  static at(p: pg_tzenum, i: number): pg_tzenum { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 25912;
  static $layout: Layout = [["baselen", 0, "i32", 0], ["depth", 4, "i32", 0], ["dirdesc", 8, "ptr[]", 10], ["dirname", 88, "ptr[]", 10], ["tz", 168, "obj", 0, () => pg_tz]];
}

/** For error reports. */
const $c = 'pgtz.c';

// Current session timezone (controlled by TimeZone GUC)
export let session_timezone: pg_tz = null;
export function set_session_timezone(v: pg_tz): pg_tz { return (session_timezone = v); }

// Current log timezone (controlled by log_timezone GUC)
export let log_timezone: pg_tz = null;
export function set_log_timezone(v: pg_tz): pg_tz { return (log_timezone = v); }

/** Return full pathname of timezone data directory */
let pg_TZDIR$done_tzdir: boolean = false;
let pg_TZDIR$tzdir: Ptr = newBytes(1024);

export function pg_TZDIR(): Ptr {
  // normal case: timezone stuff is under our share dir
  if (pg_TZDIR$done_tzdir) {
    return pg_TZDIR$tzdir;
  }
  get_share_path(my_exec_path, pg_TZDIR$tzdir);
  strlcpy(pg_TZDIR$tzdir.$add(strlen(pg_TZDIR$tzdir)), $("/timezone"), MAXPGPATH - strlen(pg_TZDIR$tzdir));
  pg_TZDIR$done_tzdir = true;
  return pg_TZDIR$tzdir;
}

/**
 * Given a timezone name, open() the timezone data file.  Return the
 * file descriptor if successful, -1 if not.
 *
 * The input name is searched for case-insensitively (we assume that the
 * timezone database does not contain case-equivalent names).
 *
 * If "canonname" is not NULL, then on success the canonical spelling of the
 * given name is stored there (the buffer must be > TZ_STRLEN_MAX bytes!).
 */
export function pg_open_tzfile(name: Ptr, canonname: Ptr): number {
  let fname: Ptr = null;
  let fullnamelen: number = 0;
  let orignamelen: number = 0;
  const fullname = newBytes(1024);
  // Initialize fullname with base name of tzdata directory
  strlcpy(fullname, pg_TZDIR(), 1024);
  orignamelen = fullnamelen = strlen(fullname) | 0;
  if (fullnamelen + 1 + strlen(name) >= MAXPGPATH) {
    return -1; // not gonna fit
  }
  // If the caller doesn't need the canonical spelling, first just try to
  // open the name as-is.  This can be expected to succeed if the given name
  // is already case-correct, or if the filesystem is case-insensitive; and
  // we don't need to distinguish those situations if we aren't tasked with
  // reporting the canonical spelling.
  if (canonname === null) {
    let result: number = 0;
    fullname.$m.i8[fullname.$o + fullnamelen] = 47 /* \x2f */;
    // test above ensured this will fit:
    strcpy(fullname.$add(fullnamelen + 1), name);
    result = open(fullname, O_RDONLY | PG_BINARY, 0);
    if (result >= 0) {
      return result;
    }
    // If that didn't work, fall through to do it the hard way
    fullname.$m.i8[fullname.$o + fullnamelen] = 0 /* \x0 */;
  }
  // Loop to split the given name into directory levels; for each level,
  // search using scan_directory_ci().
  fname = name;
  for (;;) {
    let slashptr: Ptr = null;
    let fnamelen: number = 0;
    slashptr = strchr(fname, 47 /* \x2f */);
    if (slashptr) {
      fnamelen = slashptr.$o - fname.$o | 0;
    } else {
      fnamelen = strlen(fname) | 0;
    }
    if (!scan_directory_ci(fullname, fname, fnamelen, fullname.$add(fullnamelen + 1), MAXPGPATH - fullnamelen - 1)) {
      return -1;
    }
    fullname.$m.i8[fullname.$o + fullnamelen++] = 47 /* \x2f */;
    fullnamelen = fullnamelen + strlen(fullname.$add(fullnamelen)) | 0;
    if (slashptr) {
      fname = slashptr.$add(1);
    } else {
      break;
    }
  }
  if (canonname) {
    strlcpy(canonname, fullname.$add(orignamelen + 1), TZ_STRLEN_MAX + 1);
  }
  return open(fullname, O_RDONLY | PG_BINARY, 0);
}

/**
 * Scan specified directory for a case-insensitive match to fname
 * (of length fnamelen --- fname may not be null terminated!).  If found,
 * copy the actual filename into canonname and return true.
 */
export function scan_directory_ci(dirname: Ptr, fname: Ptr, fnamelen: number, canonname: Ptr, canonnamelen: number): boolean {
  let found: boolean = false;
  let dirdesc: DIR = null;
  let direntry: dirent = null;
  dirdesc = AllocateDir(dirname);
  while ((direntry = ReadDirExtended(dirdesc, dirname, LOG)) !== null) {
    // Ignore . and .., plus any other "hidden" files.  This is a security
    // measure to prevent access to files outside the timezone directory.
    if (direntry.d_name.$i8(0) === 46 /* '.' */) {
      continue;
    }
    if (strlen(direntry.d_name) === fnamelen && pg_strncasecmp(direntry.d_name, fname, fnamelen) === 0) {
      // Found our match
      strlcpy(canonname, direntry.d_name, canonnamelen);
      found = true;
      break;
    }
  }
  FreeDir(dirdesc);
  return found;
}

// We keep loaded timezones in a hashtable so we don't have to
// load and parse the TZ definition file every time one is selected.
// Because we want timezone names to be found case-insensitively,
// the hash key is the uppercased name of the zone.
// tznameupper contains the all-upper-case name of the timezone
export let timezone_cache: HTAB = null;
export function set_timezone_cache(v: HTAB): HTAB { return (timezone_cache = v); }

export function init_timezone_hashtable(): boolean {
  const hash_ctl = new HASHCTL();
  hash_ctl.keysize = TZ_STRLEN_MAX + 1;
  hash_ctl.entrysize = pg_tz_cache.$size, hash_ctl.$entry = pg_tz_cache;
  timezone_cache = hash_create($("Timezones"), 4n, hash_ctl, HASH_ELEM | HASH_STRINGS);
  if (timezone_cache === null) {
    return false;
  }
  return true;
}

/**
 * Load a timezone from file or from cache.
 * Does not verify that the timezone is acceptable!
 *
 * "GMT" is always interpreted as the tzparse() definition, without attempting
 * to load a definition from the filesystem.  This has a number of benefits:
 * 1. It's guaranteed to succeed, so we don't have the failure mode wherein
 * the bootstrap default timezone setting doesn't work (as could happen if
 * the OS attempts to supply a leap-second-aware version of "GMT").
 * 2. Because we aren't accessing the filesystem, we can safely initialize
 * the "GMT" zone definition before my_exec_path is known.
 * 3. It's quick enough that we don't waste much time when the bootstrap
 * default timezone setting is later overridden from postgresql.conf.
 */
export function pg_tzset(tzname_in: Ptr): pg_tz {
  let tzname$ = memOf(tzname_in), tzname = offOf(tzname_in);
  let tzp: pg_tz_cache = null;
  let p$: Mem = null, p = 0;
  if (strlen(ptrTo(tzname$, tzname)) > TZ_STRLEN_MAX) {
    return null; // not going to fit
  }
  if (timezone_cache === null) {
    if (!init_timezone_hashtable()) {
      return null;
    }
  }
  const uppername = newBytes(256);
  // Upcase the given name to perform a case-insensitive hashtable search.
  // (We could alternatively downcase it, but we prefer upcase so that we
  // can get consistently upcased results from tzparse() in case the name is
  // a POSIX-style timezone spec.)
  p$ = memOf(uppername), p = offOf(uppername);
  while (tzname$.i8[tzname]) {
    p$.i8[p++] = toInt8(pg_toupper(tzname$.i8[tzname++] & 0xff));
  }
  p$.i8[p] = 0 /* \x0 */;
  tzp = hash_search(timezone_cache, uppername, HASH_FIND, null);
  if (tzp) {
    // Timezone found in cache, nothing more to do
    return tzp.tz;
  }
  const canonname = newBytes(256);
  const tzstate = new state();
  // "GMT" is always sent to tzparse(), as per discussion above.
  if (strcmp(uppername, $("GMT")) === 0) {
    if (!tzparse(uppername, tzstate, true)) {
      // This really, really should not happen ...
      throw elog(21, $c, 278, 'pg_tzset')("could not initialize GMT time zone");
    }
    // Use uppercase name as canonical
    strcpy(canonname, uppername);
  } else if (tzload(uppername, canonname, tzstate, true) !== 0) {
    if (uppername.$m.i8[uppername.$o] === 58 /* ':' */ || !tzparse(uppername, tzstate, false)) {
      // Unknown timezone. Fail our call instead of loading GMT!
      return null;
    }
    // For POSIX timezone specs, use uppercase name as canonical
    strcpy(canonname, uppername);
  }
  // Save timezone in the cache
  tzp = hash_search(timezone_cache, uppername, HASH_ENTER, null);
  // hash_search already copied uppername into the hash key
  strcpy(tzp.tz.TZname, canonname);
  tzp.tz.state.$set(tzstate);
  return tzp.tz;
}

/**
 * Load a fixed-GMT-offset timezone.
 * This is used for SQL-spec SET TIME ZONE INTERVAL 'foo' cases.
 * It's otherwise equivalent to pg_tzset().
 *
 * The GMT offset is specified in seconds, positive values meaning west of
 * Greenwich (ie, POSIX not ISO sign convention).  However, we use ISO
 * sign convention in the displayable abbreviation for the zone.
 *
 * Caution: this can fail (return NULL) if the specified offset is outside
 * the range allowed by the zic library.
 */
export function pg_tzset_offset(gmtoffset: number): pg_tz {
  let absoffset: number = gmtoffset < 0 ? -gmtoffset : gmtoffset;
  const offsetstr = newBytes(64);
  pg_snprintf(offsetstr, 64, "%02ld", Math.trunc(absoffset / SECS_PER_HOUR));
  absoffset = absoffset % SECS_PER_HOUR;
  if (absoffset !== 0) {
    pg_snprintf(offsetstr.$add(strlen(offsetstr)), 64 - strlen(offsetstr), ":%02ld", Math.trunc(absoffset / SECS_PER_MINUTE));
    absoffset = absoffset % SECS_PER_MINUTE;
    if (absoffset !== 0) {
      pg_snprintf(offsetstr.$add(strlen(offsetstr)), 64 - strlen(offsetstr), ":%02ld", absoffset);
    }
  }
  const tzname = newBytes(128);
  if (gmtoffset > 0) {
    pg_snprintf(tzname, 128, "<-%s>+%s", offsetstr, offsetstr);
  } else {
    pg_snprintf(tzname, 128, "<+%s>-%s", offsetstr, offsetstr);
  }
  return pg_tzset(tzname);
}

/**
 * Initialize timezone library
 *
 * This is called before GUC variable initialization begins.  Its purpose
 * is to ensure that log_timezone has a valid value before any logging GUC
 * variables could become set to values that require elog.c to provide
 * timestamps (e.g., log_line_prefix).  We may as well initialize
 * session_timezone to something valid, too.
 */
export function pg_timezone_initialize(): void {
  // We may not yet know where PGSHAREDIR is (in particular this is true in
  // an EXEC_BACKEND subprocess).  So use "GMT", which pg_tzset forces to be
  // interpreted without reference to the filesystem.  This corresponds to
  // the bootstrap default for these variables in guc_parameters.dat,
  // although in principle it could be different.
  session_timezone = pg_tzset($("GMT"));
  log_timezone = session_timezone;
}

// Functions to enumerate available timezones
//
// Note that pg_tzenumerate_next() will return a pointer into the pg_tzenum
// structure, so the data is only valid up to the next call.
//
// All data is allocated using palloc in the current context.

/** typedef pg_tzenum is declared in pgtime.h */
export function pg_tzenumerate_start(): pg_tzenum {
  const ret: pg_tzenum = new pg_tzenum();
  const startdir: Ptr = pstrdup(pg_TZDIR());
  ret.baselen = strlen(startdir) + 1 | 0;
  ret.depth = 0;
  ret.dirname[0] = startdir;
  ret.dirdesc[0] = AllocateDir(startdir);
  if (ret.dirdesc[0] === null) {
    throw ereport(21, $c, 407, 'pg_tzenumerate_start')(errcode_for_file_access(), errmsg("could not open directory \"%s\": %m", startdir));
  }
  return ret;
}

export function pg_tzenumerate_end(dir: pg_tzenum): void {
  while (dir.depth >= 0) {
    FreeDir(dir.dirdesc[dir.depth]);
    pfree(dir.dirname[dir.depth]);
    dir.depth--;
  }
  pfree(dir);
}

export function pg_tzenumerate_next(dir: pg_tzenum): pg_tz {
  while (dir.depth >= 0) {
    let direntry: dirent = null;
    direntry = ReadDir(dir.dirdesc[dir.depth], dir.dirname[dir.depth]);
    if (direntry === null) {
      // End of this directory
      FreeDir(dir.dirdesc[dir.depth]);
      pfree(dir.dirname[dir.depth]);
      dir.depth--;
      continue;
    }
    if (direntry.d_name.$i8(0) === 46 /* '.' */) {
      continue;
    }
    const fullname = newBytes(2048);
    pg_snprintf(fullname, 2048, "%s/%s", dir.dirname[dir.depth], direntry.d_name);
    if (get_dirent_type(fullname, direntry, true, ERROR) === PGFILETYPE_DIR) {
      // Step into the subdirectory
      if (dir.depth >= MAX_TZDIR_DEPTH - 1) {
        throw ereport(21, $c, 454, 'pg_tzenumerate_next')(errmsg_internal("timezone directory stack overflow"));
      }
      dir.depth++;
      dir.dirname[dir.depth] = pstrdup(fullname);
      dir.dirdesc[dir.depth] = AllocateDir(fullname);
      if (dir.dirdesc[dir.depth] === null) {
        throw ereport(21, $c, 460, 'pg_tzenumerate_next')(errcode_for_file_access(), errmsg("could not open directory \"%s\": %m", fullname));
      }
      // Start over reading in the new directory
      continue;
    }
    // Load this timezone using tzload() not pg_tzset(), so we don't fill
    // the cache.  Also, don't ask for the canonical spelling: we already
    // know it, and pg_open_tzfile's way of finding it out is pretty
    // inefficient.
    if (tzload(fullname.$add(dir.baselen), null, dir.tz.state, true) !== 0) {
      // Zone could not be loaded, ignore it
      continue;
    }
    if (!pg_tz_acceptable(dir.tz)) {
      // Ignore leap-second zones
      continue;
    }
    // OK, return the canonical zone name spelling.
    strlcpy(dir.tz.TZname, fullname.$add(dir.baselen), 256);
    // Timezone loaded OK.
    return dir.tz;
  }
  // Nothing more found
  return null;
}

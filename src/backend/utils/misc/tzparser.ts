// tzparser.c
//   Functions for parsing timezone offset files
//
// Note: this code is invoked from the check_hook for the GUC variable
// timezone_abbreviations.  Therefore, it should report problems using
// GUC_check_errmsg() and related functions, and try to avoid throwing
// elog(ERROR).  This is not completely bulletproof at present --- in
// particular out-of-memory will throw an error.  Could probably fix with
// PG_TRY if necessary.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/utils/misc/tzparser.c
import { AllocateDir, AllocateFile, FreeDir, FreeFile } from '../../storage/file/fd.ts';
import { ConvertTimeZoneAbbrevs } from '../adt/datetime.ts';
import { format_elog_string, pre_format_elog_string } from '../error/elog.ts';
import { my_exec_path } from '../init/globals.ts';
import { set_GUC_check_errdetail_string, set_GUC_check_errhint_string, set_GUC_check_errmsg_string } from './guc.ts';
import { CurrentMemoryContext, MemoryContextDelete, pstrdup } from '../mmgr/mcxt.ts';
import { SECS_PER_HOUR } from '../../../include/datatype/timestamp.ts';
import { ENOENT, _ISalpha, _ISdigit, _ISspace } from '../../../include/system.ts';
import { TOKMAXLEN } from '../../../include/utils/datetime.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { tzEntry } from '../../../include/utils/tzparser.ts';
import { get_share_path } from '../../../port/path.ts';
import { pg_strcasecmp, pg_strncasecmp, pg_tolower } from '../../../port/pgstrcasecmp.ts';
import { $, Arr, Mem, Ptr, allocObjs, copyAs, memOf, newBytes, offOf, ptrTo, reallocOf, samePtr } from '../../../runtime/c.ts';
import { __ctype_b_loc, errno, set_errno, strcmp, strlen, strtok_r, strtol } from '../../../runtime/libc.ts';
import { AllocSetContextCreateInternal } from '../../../runtime/memory.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import { feof, ferror, fgets } from '../../../runtime/stdio.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { DIR } from '../../../include/system.ts';
import type { TimeZoneAbbrevTable } from '../../../include/utils/datetime.ts';
import type { FILE } from '../../../runtime/stdio.ts';

/**
 * Apply additional validation checks to a tzEntry
 *
 * Returns true if OK, else false
 */
export function validateTzEntry(tzentry: tzEntry): boolean {
  let $tmp: Ptr;
  let p$: Mem = null, p = 0;
  // Check restrictions imposed by datetktbl storage format (see datetime.c)
  if (strlen(tzentry.abbrev) > TOKMAXLEN) {
    pre_format_elog_string(errno, null), set_GUC_check_errmsg_string(format_elog_string("time zone abbreviation \"%s\" is too long (maximum %d characters) in time zone file \"%s\", line %d", tzentry.abbrev, TOKMAXLEN, tzentry.filename, tzentry.lineno));
    return false;
  }
  // Sanity-check the offset: shouldn't exceed 14 hours
  if (tzentry.offset > 14 * SECS_PER_HOUR || tzentry.offset < -14 * SECS_PER_HOUR) {
    pre_format_elog_string(errno, null), set_GUC_check_errmsg_string(format_elog_string("time zone offset %d is out of range in time zone file \"%s\", line %d", tzentry.offset, tzentry.filename, tzentry.lineno));
    return false;
  }
  // Convert abbrev to lowercase (must match datetime.c's conversion)
  for (p$ = memOf($tmp = tzentry.abbrev), p = offOf($tmp); p$.u8[p]; ptrTo(p$, p++)) {
    p$.u8[p] = pg_tolower(p$.u8[p]);
  }
  return true;
}

/**
 * Attempt to parse the line as a timezone abbrev spec
 *
 * Valid formats are:
 * name  zone
 * name  offset  dst
 *
 * Returns true if OK, else false; data is stored in *tzentry
 */
export function splitTzLine(filename: Ptr, lineno: number, line: Ptr, tzentry: tzEntry): boolean {
  const brkl = [null] as Arr<Ptr>;
  let abbrev: Ptr = null;
  let offset: Ptr = null;
  const offset_endptr = [null] as Arr<Ptr>;
  let remain: Ptr = null;
  let is_dst: Ptr = null;
  tzentry.lineno = lineno;
  tzentry.filename = filename;
  abbrev = strtok_r(line, $(" \t\n\r"), brkl);
  if (abbrev === null) {
    pre_format_elog_string(errno, null), set_GUC_check_errmsg_string(format_elog_string("missing time zone abbreviation in time zone file \"%s\", line %d", filename, lineno));
    return false;
  }
  tzentry.abbrev = pstrdup(abbrev);
  offset = strtok_r(null, $(" \t\n\r"), brkl);
  if (offset === null) {
    pre_format_elog_string(errno, null), set_GUC_check_errmsg_string(format_elog_string("missing time zone offset in time zone file \"%s\", line %d", filename, lineno));
    return false;
  }
  // We assume zone names don't begin with a digit or sign
  if ((__ctype_b_loc()[0][offset.$m.i8[offset.$o] & 0xff] & _ISdigit) !== 0 || offset.$m.i8[offset.$o] === 43 /* '+' */ || offset.$m.i8[offset.$o] === 45 /* '-' */) {
    tzentry.zone = null;
    tzentry.offset = strtol(offset, offset_endptr, 10) | 0;
    if (samePtr(offset_endptr[0], offset) || offset_endptr[0].$i8(0) !== 0 /* \x0 */) {
      pre_format_elog_string(errno, null), set_GUC_check_errmsg_string(format_elog_string("invalid number for time zone offset in time zone file \"%s\", line %d", filename, lineno));
      return false;
    }
    is_dst = strtok_r(null, $(" \t\n\r"), brkl);
    if (is_dst !== null && pg_strcasecmp(is_dst, $("D")) === 0) {
      tzentry.is_dst = true;
      remain = strtok_r(null, $(" \t\n\r"), brkl);
    } else {
      // there was no 'D' dst specifier
      tzentry.is_dst = false;
      remain = is_dst;
    }
  } else {
    // Assume entry is a zone name.  We do not try to validate it by
    // looking up the zone, because that would force loading of a lot of
    // zones that probably will never be used in the current session.
    tzentry.zone = pstrdup(offset);
    tzentry.offset = 0 * SECS_PER_HOUR;
    tzentry.is_dst = false;
    remain = strtok_r(null, $(" \t\n\r"), brkl);
  }
  if (remain === null) { // no more non-whitespace chars
    return true;
  }
  if (remain.$m.i8[remain.$o] !== 35 /* '#' */) {
    // must be a comment
    pre_format_elog_string(errno, null), set_GUC_check_errmsg_string(format_elog_string("invalid syntax in time zone file \"%s\", line %d", filename, lineno));
    return false;
  }
  return true;
}

/**
 * Insert entry into sorted array
 *
 * *base: base address of array (changeable if must enlarge array)
 * *arraysize: allocated length of array (changeable if must enlarge array)
 * n: current number of valid elements in array
 * entry: new data to insert
 * override: true if OK to override
 *
 * Returns the new array length (new value for n), or -1 if error
 */
export function addToArray(base: Arr<tzEntry>, arraysize: Arr<number>, n: number, entry: tzEntry, override: boolean): number {
  let arrayptr: tzEntry = null;
  let low: number = 0;
  let high: number = 0;
  // Search the array for a duplicate; as a useful side effect, the array is
  // maintained in sorted order.  We use strcmp() to ensure we match the
  // sort order datetime.c expects.
  arrayptr = base[0];
  low = 0;
  high = n - 1;
  while (low <= high) {
    const mid: number = low + high >> 1;
    const midptr: tzEntry = tzEntry.at(arrayptr, mid);
    let cmp: number = 0;
    cmp = strcmp(entry.abbrev, midptr.abbrev);
    if (cmp < 0) {
      high = mid - 1;
    } else if (cmp > 0) {
      low = mid + 1;
    } else {
      // Found a duplicate entry; complain unless it's the same.
      if (midptr.zone === null && entry.zone === null && midptr.offset === entry.offset && midptr.is_dst === entry.is_dst || midptr.zone !== null && entry.zone !== null && strcmp(midptr.zone, entry.zone) === 0) {
        // return unchanged array
        return n;
      }
      if (override) {
        // same abbrev but something is different, override
        midptr.zone = entry.zone;
        midptr.offset = entry.offset;
        midptr.is_dst = entry.is_dst;
        return n;
      }
      // same abbrev but something is different, complain
      pre_format_elog_string(errno, null), set_GUC_check_errmsg_string(format_elog_string("time zone abbreviation \"%s\" is multiply defined", entry.abbrev));
      pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("Entry in time zone file \"%s\", line %d, conflicts with entry in file \"%s\", line %d.", midptr.filename, midptr.lineno, entry.filename, entry.lineno));
      return -1;
    }
  }
  // No match, insert at position "low".
  if (n >= arraysize[0]) {
    arraysize[0] = arraysize[0] * 2;
    base[0] = reallocOf(base[0], tzEntry, arraysize[0] * tzEntry.$size);
  }
  arrayptr = tzEntry.at(base[0], low);
  copyAs(tzEntry.at(arrayptr, 1), "obj", arrayptr, "obj", (n - low) * tzEntry.$size);
  arrayptr.$set(entry);
  return n + 1;
}

/**
 * Parse a single timezone abbrev file --- can recurse to handle @INCLUDE
 *
 * filename: user-specified file name (does not include path)
 * depth: current recursion depth
 * *base: array for results (changeable if must enlarge array)
 * *arraysize: allocated length of array (changeable if must enlarge array)
 * n: current number of valid elements in array
 *
 * Returns the new array length (new value for n), or -1 if error
 */
export function ParseTzFile(filename: Ptr, depth: number, base: Arr<tzEntry>, arraysize: Arr<number>, n: number): number {
  let tzFile: FILE = null;
  let line$: Mem = null, line = 0;
  let lineno: number = 0;
  let override: boolean = false;
  let p$: Mem = null, p = 0;
  // We enforce that the filename is all alpha characters.  This may be
  // overly restrictive, but we don't want to allow access to anything
  // outside the timezonesets directory, so for instance '/' *must* be
  // rejected.
  for (p$ = memOf(filename), p = offOf(filename); p$.i8[p]; ptrTo(p$, p++)) {
    if ((__ctype_b_loc()[0][p$.i8[p] & 0xff] & _ISalpha) === 0) {
      // at level 0, just use guc.c's regular "invalid value" message
      if (depth > 0) {
        pre_format_elog_string(errno, null), set_GUC_check_errmsg_string(format_elog_string("invalid time zone file name \"%s\"", filename));
      }
      return -1;
    }
  }
  // The maximal recursion depth is a pretty arbitrary setting. It is hard
  // to imagine that someone needs more than 3 levels so stick with this
  // conservative setting until someone complains.
  if (depth > 3) {
    pre_format_elog_string(errno, null), set_GUC_check_errmsg_string(format_elog_string("time zone file recursion limit exceeded in file \"%s\"", filename));
    return -1;
  }
  const share_path = newBytes(1024);
  get_share_path(my_exec_path, share_path);
  const file_path = newBytes(1024);
  pg_snprintf(file_path, 1024, "%s/timezonesets/%s", share_path, filename);
  tzFile = AllocateFile(file_path, $("r"));
  if (tzFile === null) {
    // Check to see if the problem is not the filename but the directory.
    // This is worth troubling over because if the installation share/
    // directory is missing or unreadable, this is likely to be the first
    // place we notice a problem during postmaster startup.
    const save_errno: number = errno;
    let tzdir: DIR = null;
    pg_snprintf(file_path, 1024, "%s/timezonesets", share_path);
    tzdir = AllocateDir(file_path);
    if (tzdir === null) {
      pre_format_elog_string(errno, null), set_GUC_check_errmsg_string(format_elog_string("could not open directory \"%s\": %m", file_path));
      pre_format_elog_string(errno, null), set_GUC_check_errhint_string(format_elog_string("This may indicate an incomplete PostgreSQL installation, or that the file \"%s\" has been moved away from its proper location.", my_exec_path));
      return -1;
    }
    FreeDir(tzdir);
    set_errno(save_errno);
    // otherwise, if file doesn't exist and it's level 0, guc.c's
    // complaint is enough
    if (errno !== ENOENT || depth > 0) {
      pre_format_elog_string(errno, null), set_GUC_check_errmsg_string(format_elog_string("could not read time zone file \"%s\": %m", filename));
    }
    return -1;
  }
  const tzentry = new tzEntry();
  const tzbuf = newBytes(1024);
  while (feof(tzFile) === 0) {
    lineno++;
    if (fgets(tzbuf, 1024, tzFile) === null) {
      if (ferror(tzFile)) {
        pre_format_elog_string(errno, null), set_GUC_check_errmsg_string(format_elog_string("could not read time zone file \"%s\": %m", filename));
        n = -1;
        break;
      }
      // else we're at EOF after all
      break;
    }
    if (strlen(tzbuf) === 1023) {
      // the line is too long for tzbuf
      pre_format_elog_string(errno, null), set_GUC_check_errmsg_string(format_elog_string("line is too long in time zone file \"%s\", line %d", filename, lineno));
      n = -1;
      break;
    }
    // skip over whitespace
    line$ = memOf(tzbuf), line = offOf(tzbuf);
    while (line$.i8[line] !== 0 && (__ctype_b_loc()[0][line$.i8[line] & 0xff] & _ISspace) !== 0) {
      line++;
    }
    if (line$.i8[line] === 0 /* \x0 */) {
      // empty line
      continue;
    }
    if (line$.i8[line] === 35 /* '#' */) {
      // comment line
      continue;
    }
    if (pg_strncasecmp(ptrTo(line$, line), $("@INCLUDE"), strlen($("@INCLUDE"))) === 0) {
      // pstrdup so we can use filename in result data structure
      let includeFile: Ptr = pstrdup(ptrTo(line$, line + strlen($("@INCLUDE"))));
      const brki = [null] as Arr<Ptr>;
      includeFile = strtok_r(includeFile, $(" \t\n\r"), brki);
      if (includeFile === null || includeFile.$m.i8[includeFile.$o] === 0) {
        pre_format_elog_string(errno, null), set_GUC_check_errmsg_string(format_elog_string("@INCLUDE without file name in time zone file \"%s\", line %d", filename, lineno));
        n = -1;
        break;
      }
      n = ParseTzFile(includeFile, depth + 1, base, arraysize, n);
      if (n < 0) {
        break;
      }
      continue;
    }
    if (pg_strncasecmp(ptrTo(line$, line), $("@OVERRIDE"), strlen($("@OVERRIDE"))) === 0) {
      override = true;
      continue;
    }
    if (!splitTzLine(filename, lineno, ptrTo(line$, line), tzentry)) {
      n = -1;
      break;
    }
    if (!validateTzEntry(tzentry)) {
      n = -1;
      break;
    }
    n = addToArray(base, arraysize, n, tzentry, override);
    if (n < 0) {
      break;
    }
  }
  FreeFile(tzFile);
  return n;
}

/**
 * load_tzoffsets --- read and parse the specified timezone offset file
 *
 * On success, return a filled-in TimeZoneAbbrevTable, which must have been
 * guc_malloc'd not palloc'd.  On failure, return NULL, using GUC_check_errmsg
 * and friends to give details of the problem.
 */
export function load_tzoffsets(filename: Ptr): TimeZoneAbbrevTable {
  let result: TimeZoneAbbrevTable = null;
  let tmpContext: MemoryContextData = null;
  let oldContext: MemoryContextData = null;
  const array = [null] as Arr<tzEntry>;
  const arraysize = [0];
  let n: number = 0;
  // Create a temp memory context to work in.  This makes it easy to clean
  // up afterwards.
  tmpContext = AllocSetContextCreateInternal(CurrentMemoryContext, $("TZParserMemory"), 0, 1024, 8192);
  oldContext = MemoryContextSwitchTo(tmpContext);
  // Initialize array at a reasonable size
  arraysize[0] = 128;
  array[0] = allocObjs(tzEntry, arraysize[0]);
  // Parse the file(s)
  n = ParseTzFile(filename, 0, array, arraysize, 0);
  // If no errors so far, let datetime.c allocate memory & convert format
  if (n >= 0) {
    result = ConvertTimeZoneAbbrevs(array[0], n);
    if (result === null) {
      pre_format_elog_string(errno, null), set_GUC_check_errmsg_string(format_elog_string("out of memory"));
    }
  }
  // Clean up
  MemoryContextSwitchTo(oldContext);
  MemoryContextDelete(tmpContext);
  return result;
}

// path.c
//   portable path handling routines
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/port/path.c
import { errcode, errmsg } from '../backend/utils/error/elog.ts';
import { PG_SQL_ASCII } from '../include/mb/pg_wchar.ts';
import { MAXPGPATH } from '../include/pg_config_manual.ts';
import { ERANGE, passwd } from '../include/system.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, elemAt, memOf, memmove, newBytes, offOf, ptrTo, samePtr } from '../runtime/c.ts';
import { elog, ereport } from '../runtime/error.ts';
import { getcwd } from '../runtime/io.ts';
import { errno, free, malloc, set_errno, strcmp, strdup, strlcpy, strlen, strncmp } from '../runtime/libc.ts';
import { pg_snprintf, pg_sprintf } from '../runtime/printf.ts';
import { abort } from '../runtime/process.ts';
import { pg_fprintf, stderr } from '../runtime/stdio.ts';
import { getenv, geteuid, getpwuid_r } from '../runtime/sys.ts';

/** State-machine states for canonicalize_path */

export const ABSOLUTE_PATH_INIT: number = 0;
export const ABSOLUTE_WITH_N_DEPTH: number = 1;
export const RELATIVE_PATH_INIT: number = 2;
export const RELATIVE_WITH_N_DEPTH: number = 3;
export const RELATIVE_WITH_PARENT_REF: number = 4;

export type canonicalize_state = number;

/** For error reports. */
const $c = 'path.c';

// skip_drive
//
// On Windows, a path may begin with "C:" or "//network/".  Advance over
// this and point to the effective start of the path.

/**
 * has_drive_prefix
 *
 * Return true if the given pathname has a drive prefix.
 */
export function has_drive_prefix(path: Ptr): boolean {
  return false;
}

/**
 * first_dir_separator
 *
 * Find the location of the first directory separator, return
 * NULL if not found.
 */
export function first_dir_separator(filename: Ptr): Ptr {
  let p$: Mem = null, p = 0;
  for (p$ = memOf(filename), p = offOf(filename); p$.i8[p]; ptrTo(p$, p++)) {
    if (p$.i8[p] === 47 /* \x2f */) {
      return ptrTo(p$, p);
    }
  }
  return null;
}

/**
 * first_path_var_separator
 *
 * Find the location of the first path separator (i.e. ':' on
 * Unix, ';' on Windows), return NULL if not found.
 */
export function first_path_var_separator(pathlist: Ptr): Ptr {
  let p$: Mem = null, p = 0;
  // skip_drive is not needed
  for (p$ = memOf(pathlist), p = offOf(pathlist); p$.i8[p]; ptrTo(p$, p++)) {
    if (p$.i8[p] === 58 /* ':' */) {
      return ptrTo(p$, p);
    }
  }
  return null;
}

/**
 * last_dir_separator
 *
 * Find the location of the last directory separator, return
 * NULL if not found.
 */
export function last_dir_separator(filename: Ptr): Ptr {
  let p$: Mem = null, p = 0;
  let ret: Ptr = null;
  for (p$ = memOf(filename), p = offOf(filename); p$.i8[p]; ptrTo(p$, p++)) {
    if (p$.i8[p] === 47 /* \x2f */) {
      ret = ptrTo(p$, p);
    }
  }
  return ret;
}

// WIN32

/**
 * make_native_path - on WIN32, change '/' to '\' in the path
 *
 * This reverses the '\'-to-'/' transformation of debackslash_path.
 * We need not worry about encodings here, since '/' does not appear
 * as a byte of a multibyte character in any supported encoding.
 *
 * This is required because WIN32 COPY is an internal CMD.EXE
 * command and doesn't process forward slashes in the same way
 * as external commands.  Quoting the first argument to COPY
 * does not convert forward to backward slashes, but COPY does
 * properly process quoted forward slashes in the second argument.
 *
 * COPY works with quoted forward slashes in the first argument
 * only if the current directory is the same as the directory
 * of the first argument.
 */
export function make_native_path(filename: Ptr): void {

}

/**
 * This function cleans up the paths for use with either cmd.exe or Msys
 * on Windows. We need them to use filenames without spaces, for which a
 * short filename is the safest equivalent, eg:
 *   C:/Progra~1/
 *
 * Presently, this is only used on paths that we can assume are in a
 * server-safe encoding, so there's no need for an encoding-aware variant.
 */
export function cleanup_path(path: Ptr): void {

}

/**
 * join_path_components - join two path components, inserting a slash
 *
 * We omit the slash if either given component is empty.
 *
 * ret_path is the output area (must be of size MAXPGPATH)
 *
 * ret_path can be the same as head, but not the same as tail.
 */
export function join_path_components(ret_path: Ptr, head: Ptr, tail: Ptr): void {
  if (!samePtr(ret_path, head)) {
    strlcpy(ret_path, head, MAXPGPATH);
  }
  // We used to try to simplify some cases involving "." and "..", but now
  // we just leave that to be done by canonicalize_path() later.
  if (tail.$m.i8[tail.$o]) {
    // only separate with slash if head wasn't empty
    pg_snprintf(ret_path.$add(strlen(ret_path)), MAXPGPATH - strlen(ret_path), "%s%s", head.$m.i8[head.$o] !== 0 /* \x0 */ ? $("/") : $(""), tail);
  }
}

// State-machine states for canonicalize_path

// Just past the leading '/' (and Windows
// drive name if any) of an absolute path

// We collected 'pathdepth' directories in an
// absolute path

// At start of a relative path

// We collected 'pathdepth' directories in a
// relative path

// Relative path containing only double-dots

/**
 * canonicalize_path()
 *
 * Clean up path by:
 *   o  make Win32 path use Unix slashes
 *   o  remove trailing quote on Win32
 *   o  remove trailing slash
 *   o  remove duplicate (adjacent) separators
 *   o  remove '.' (unless path reduces to only '.')
 *   o  process '..' ourselves, removing it if possible
 * Modifies path in-place.
 *
 * This comes in two variants: encoding-aware and not.  The non-aware version
 * is only safe to use on strings that are in a server-safe encoding.
 */
export function canonicalize_path(path: Ptr): void {
  // All server-safe encodings are alike here, so just use PG_SQL_ASCII
  canonicalize_path_enc(path, PG_SQL_ASCII);
}

export function canonicalize_path_enc(path: Ptr, encoding: number): void {
  let $tmp: Ptr;
  let p$: Mem = null, p = 0;
  let to_p$: Mem = null, to_p = 0;
  let spath: Ptr = null;
  let parsed$: Mem = null, parsed = 0;
  let unparse: Ptr = null;
  let was_sep: boolean = false;
  let state_: number = 0;
  let pathdepth: number = 0; // counts collected regular directory names
  // Removing the trailing slash on a path means we never get ugly double
  // trailing slashes. Also, Win32 can't stat() a directory with a trailing
  // slash. Don't remove a leading slash, though.
  trim_trailing_separator(path);
  // Remove duplicate adjacent separators
  p$ = memOf(path), p = offOf(path);
  to_p$ = p$, to_p = p;
  for (; p$.i8[p]; p++, to_p++) {
    // Handle many adjacent slashes, like "/a///b"
    while (p$.i8[p] === 47 /* \x2f */ && was_sep) {
      p++;
    }
    if (to_p !== p) {
      to_p$.i8[to_p] = p$.i8[p];
    }
    was_sep = p$.i8[p] === 47 /* \x2f */;
  }
  to_p$.i8[to_p] = 0 /* \x0 */;
  // Remove any uses of "." and process ".." ourselves
  //
  // Note that "/../.." should reduce to just "/", while "../.." has to be
  // kept as-is.  Also note that we want a Windows drive spec to be visible
  // to trim_directory(), but it's not part of the logic that's looking at
  // the name components; hence distinction between path and spath.
  //
  // This loop overwrites the path in-place.  This is safe since we'll never
  // make the path longer.  "unparse" points to where we are reading the
  // path, "parse" to where we are writing.
  spath = path;
  if (spath.$m.i8[spath.$o] === 0 /* \x0 */) {
    return; // empty path is returned as-is
  }
  if (spath.$m.i8[spath.$o] === 47 /* \x2f */) {
    state_ = ABSOLUTE_PATH_INIT;
    // Skip the leading slash for absolute path
    parsed$ = memOf($tmp = unparse = spath.$add(1)), parsed = offOf($tmp);
  } else {
    state_ = RELATIVE_PATH_INIT;
    parsed$ = memOf($tmp = unparse = spath), parsed = offOf($tmp);
  }
  while (unparse.$m.i8[unparse.$o] !== 0 /* \x0 */) {
    let unparse_next$: Mem = null, unparse_next = 0;
    let is_double_dot: boolean = false;
    // Split off this dir name, and set unparse_next to the next one
    unparse_next$ = memOf(unparse), unparse_next = offOf(unparse);
    while (unparse_next$.i8[unparse_next] !== 0 && unparse_next$.i8[unparse_next] !== 47 /* \x2f */) {
      unparse_next++;
    }
    if (unparse_next$.i8[unparse_next] !== 0 /* \x0 */) {
      unparse_next$.i8[unparse_next++] = 0 /* \x0 */;
    }
    // Identify type of this dir name
    if (strcmp(unparse, $(".")) === 0) {
      // We can ignore "." components in all cases
      unparse = ptrTo(unparse_next$, unparse_next);
      continue;
    }
    if (strcmp(unparse, $("..")) === 0) {
      is_double_dot = true;
    } else {
      // adjacent separators were eliminated above
      is_double_dot = false;
    }
    switch (state_) {
      case ABSOLUTE_PATH_INIT:
        // We can ignore ".." immediately after /
        if (!is_double_dot) {
          // Append first dir name (we already have leading slash)
          parsed$ = memOf($tmp = append_subdir_to_path(ptrTo(parsed$, parsed), unparse)), parsed = offOf($tmp);
          state_ = ABSOLUTE_WITH_N_DEPTH;
          pathdepth++;
        }
        break;
      case ABSOLUTE_WITH_N_DEPTH:
        if (is_double_dot) {
          // Remove last parsed dir
          // (trim_directory won't remove the leading slash)
          parsed$.i8[parsed] = 0 /* \x0 */;
          parsed$ = memOf($tmp = trim_directory(path)), parsed = offOf($tmp);
          if (--pathdepth === 0) {
            state_ = ABSOLUTE_PATH_INIT;
          }
        } else {
          // Append normal dir
          parsed$.i8[parsed++] = 47 /* \x2f */;
          parsed$ = memOf($tmp = append_subdir_to_path(ptrTo(parsed$, parsed), unparse)), parsed = offOf($tmp);
          pathdepth++;
        }
        break;
      case RELATIVE_PATH_INIT:
        if (is_double_dot) {
          // Append irreducible double-dot (..)
          parsed$ = memOf($tmp = append_subdir_to_path(ptrTo(parsed$, parsed), unparse)), parsed = offOf($tmp);
          state_ = RELATIVE_WITH_PARENT_REF;
        } else {
          // Append normal dir
          parsed$ = memOf($tmp = append_subdir_to_path(ptrTo(parsed$, parsed), unparse)), parsed = offOf($tmp);
          state_ = RELATIVE_WITH_N_DEPTH;
          pathdepth++;
        }
        break;
      case RELATIVE_WITH_N_DEPTH:
        if (is_double_dot) {
          // Remove last parsed dir
          parsed$.i8[parsed] = 0 /* \x0 */;
          parsed$ = memOf($tmp = trim_directory(path)), parsed = offOf($tmp);
          if (--pathdepth === 0) {
            // If the output path is now empty, we're back to the
            // INIT state.  However, we could have processed a
            // path like "../dir/.." and now be down to "..", in
            // which case enter the correct state for that.
            if (samePtr(ptrTo(parsed$, parsed), spath)) {
              state_ = RELATIVE_PATH_INIT;
            } else {
              state_ = RELATIVE_WITH_PARENT_REF;
            }
          }
        } else {
          // Append normal dir
          parsed$.i8[parsed++] = 47 /* \x2f */;
          parsed$ = memOf($tmp = append_subdir_to_path(ptrTo(parsed$, parsed), unparse)), parsed = offOf($tmp);
          pathdepth++;
        }
        break;
      case RELATIVE_WITH_PARENT_REF:
        if (is_double_dot) {
          // Append next irreducible double-dot (..)
          parsed$.i8[parsed++] = 47 /* \x2f */;
          parsed$ = memOf($tmp = append_subdir_to_path(ptrTo(parsed$, parsed), unparse)), parsed = offOf($tmp);
        } else {
          // Append normal dir
          parsed$.i8[parsed++] = 47 /* \x2f */;
          parsed$ = memOf($tmp = append_subdir_to_path(ptrTo(parsed$, parsed), unparse)), parsed = offOf($tmp);
          // We can now start counting normal dirs.  But if later
          // double-dots make us remove this dir again, we'd better
          // revert to RELATIVE_WITH_PARENT_REF not INIT state.
          state_ = RELATIVE_WITH_N_DEPTH;
          pathdepth = 1;
        }
        break;
    }
    unparse = ptrTo(unparse_next$, unparse_next);
  }
  // If our output path is empty at this point, insert ".".  We don't want
  // to do this any earlier because it'd result in an extra dot in corner
  // cases such as "../dir/..".  Since we rejected the wholly-empty-path
  // case above, there is certainly room.
  if (samePtr(ptrTo(parsed$, parsed), spath)) {
    parsed$.i8[parsed++] = 46 /* '.' */;
  }
  // And finally, ensure the output path is nul-terminated.
  parsed$.i8[parsed] = 0 /* \x0 */;
}

/**
 * Detect whether a path contains any parent-directory references ("..")
 *
 * The input *must* have been put through canonicalize_path previously.
 */
export function path_contains_parent_reference(path: Ptr): boolean {
  // Once canonicalized, an absolute path cannot contain any ".." at all,
  // while a relative path could contain ".."(s) only at the start.  So it
  // is sufficient to check the start of the path, after skipping any
  // Windows drive/network specifier.
  path = path; // C: shouldn't affect our conclusion
  if (path.$m.i8[path.$o] === 46 /* '.' */ && path.$m.i8[path.$o + 1] === 46 /* '.' */ && (path.$m.i8[path.$o + 2] === 0 /* \x0 */ || path.$m.i8[path.$o + 2] === 47 /* \x2f */)) {
    return true;
  }
  return false;
}

/**
 * Detect whether a path is only in or below the current working directory.
 *
 * The input *must* have been put through canonicalize_path previously.
 *
 * An absolute path that matches the current working directory should
 * return false (we only want relative to the cwd).
 */
export function path_is_relative_and_below_cwd(path: Ptr): boolean {
  if (path.$m.i8[path.$o] === 47 /* \x2f */) {
    return false;
  // don't allow anything above the cwd
  } else if (path_contains_parent_reference(path)) {
    return false;
  } else {
    return true;
  }
}

/**
 * Detect whether a path is safe for use during archive extraction.
 *
 * This applies canonicalize_path(), then it checks that the path does
 * not contain any parent directory references.
 */
export function path_is_safe_for_extraction(path: Ptr): boolean {
  const buf = newBytes(1024);
  strlcpy(buf, path, 1024);
  canonicalize_path(buf);
  return path_is_relative_and_below_cwd(buf);
}

/**
 * Detect whether path1 is a prefix of path2 (including equality).
 *
 * This is pretty trivial, but it seems better to export a function than
 * to export IS_DIR_SEP.
 */
export function path_is_prefix_of_path(path1: Ptr, path2: Ptr): boolean {
  const path1_len: number = strlen(path1) | 0;
  if (strncmp(path1, path2, path1_len) === 0 && (path2.$m.i8[path2.$o + path1_len] === 47 /* \x2f */ || path2.$m.i8[path2.$o + path1_len] === 0 /* \x0 */)) {
    return true;
  }
  return false;
}

/**
 * Extracts the actual name of the program as called -
 * stripped of .exe suffix if any
 */
export function get_progname(argv0: Ptr): Ptr {
  let $tmp: Ptr;
  let nodir_name$: Mem = null, nodir_name = 0;
  let progname: Ptr = null;
  nodir_name$ = memOf($tmp = last_dir_separator(argv0)), nodir_name = offOf($tmp);
  if (nodir_name$ !== null) {
    nodir_name++;
  } else {
    nodir_name$ = memOf(argv0), nodir_name = offOf(argv0);
  }
  // Make a copy in case argv[0] is modified by ps_status. Leaks memory, but
  // called only once.
  progname = strdup(ptrTo(nodir_name$, nodir_name));
  if (progname === null) {
    pg_fprintf(stderr, "%s: out of memory\n", ptrTo(nodir_name$, nodir_name));
    abort(); // This could exit the postmaster
  }
  return progname;
}

/**
 * dir_strcmp: strcmp except any two DIR_SEP characters are considered equal,
 * and we honor filesystem case insensitivity if known
 */
export function dir_strcmp(s1_in: Ptr, s2_in: Ptr): number {
  let s1$ = memOf(s1_in), s1 = offOf(s1_in);
  let s2$ = memOf(s2_in), s2 = offOf(s2_in);
  while (s1$.i8[s1] !== 0 && s2$.i8[s2] !== 0) {
    if (s1$.i8[s1] !== s2$.i8[s2] && !(s1$.i8[s1] === 47 /* \x2f */ && s2$.i8[s2] === 47 /* \x2f */)) {
      return s1$.i8[s1] - s2$.i8[s2];
    }
    s1++, s2++;
  }
  if (s1$.i8[s1]) {
    return 1; // s1 longer
  }
  if (s2$.i8[s2]) {
    return -1; // s2 longer
  }
  return 0;
}

/**
 * make_relative_path - make a path relative to the actual binary location
 *
 * This function exists to support relocation of installation trees.
 *
 * ret_path is the output area (must be of size MAXPGPATH)
 * target_path is the compiled-in path to the directory we want to find
 * bin_path is the compiled-in path to the directory of executables
 * my_exec_path is the actual location of my executable
 *
 * We determine the common prefix of target_path and bin_path, then compare
 * the remainder of bin_path to the last directory component(s) of
 * my_exec_path.  If they match, build the result as the part of my_exec_path
 * preceding the match, joined to the remainder of target_path.  If no match,
 * return target_path as-is.
 *
 * For example:
 *   target_path  = '/usr/local/share/postgresql'
 *   bin_path   = '/usr/local/bin'
 *   my_exec_path = '/opt/pgsql/bin/postgres'
 * Given these inputs, the common prefix is '/usr/local/', the tail of
 * bin_path is 'bin' which does match the last directory component of
 * my_exec_path, so we would return '/opt/pgsql/share/postgresql'
 */
export function make_relative_path(ret_path: Ptr, target_path: Ptr, bin_path: Ptr, my_exec_path: Ptr): void {
  let prefix_len: number = 0;
  let tail_start: number = 0;
  let tail_len: number = 0;
  let i: number = 0;
  no_match: {
    // Determine the common prefix --- note we require it to end on a
    // directory separator, consider eg '/usr/lib' and '/usr/libexec'.
    prefix_len = 0;
    for (i = 0; target_path.$m.i8[target_path.$o + i] !== 0 && bin_path.$m.i8[bin_path.$o + i] !== 0; i++) {
      if (target_path.$m.i8[target_path.$o + i] === 47 /* \x2f */ && bin_path.$m.i8[bin_path.$o + i] === 47 /* \x2f */) {
        prefix_len = i + 1;
      } else if (target_path.$m.i8[target_path.$o + i] !== bin_path.$m.i8[bin_path.$o + i]) {
        break;
      }
    }
    if (prefix_len === 0) {
      break no_match;
    }
    // no common prefix?
    tail_len = strlen(bin_path) - prefix_len | 0;
    // Set up my_exec_path without the actual executable name, and
    // canonicalize to simplify comparison to bin_path.
    strlcpy(ret_path, my_exec_path, MAXPGPATH);
    trim_directory(ret_path); // remove my executable name
    canonicalize_path(ret_path);
    // Tail match?
    tail_start = (strlen(ret_path) | 0) - tail_len;
    if (tail_start > 0 && ret_path.$m.i8[ret_path.$o + (tail_start - 1)] === 47 /* \x2f */ && dir_strcmp(ret_path.$add(tail_start), bin_path.$add(prefix_len)) === 0) {
      ret_path.$m.i8[ret_path.$o + tail_start] = 0 /* \x0 */;
      trim_trailing_separator(ret_path);
      join_path_components(ret_path, ret_path, target_path.$add(prefix_len));
      canonicalize_path(ret_path);
      return;
    }
  }
  strlcpy(ret_path, target_path, MAXPGPATH);
  canonicalize_path(ret_path);
}

/**
 * make_absolute_path
 *
 * If the given pathname isn't already absolute, make it so, interpreting
 * it relative to the current working directory.
 *
 * Also canonicalizes the path.  The result is always a malloc'd copy.
 *
 * In backend, failure cases result in ereport(ERROR); in frontend,
 * we write a complaint on stderr and return NULL.
 *
 * Note: interpretation of relative-path arguments during postmaster startup
 * should happen before doing ChangeToDataDir(), else the user will probably
 * not like the results.
 */
export function make_absolute_path(path: Ptr): Ptr {
  let new_: Ptr = null;
  // Returning null for null input is convenient for some callers
  if (path === null) {
    return null;
  }
  if (path.$m.i8[path.$o] !== 47 /* \x2f */) {
    let buf: Ptr = null;
    let buflen: number = 0;
    buflen = MAXPGPATH;
    for (;;) {
      buf = malloc(buflen);
      if (buf === null) {
        throw ereport(21, $c, 844, 'make_absolute_path')(errcode(8389), errmsg("out of memory"));
      }
      if (getcwd(buf, buflen)) {
        break;
      } else if (errno === ERANGE) {
        free(buf);
        buflen *= 2;
        continue;
      } else {
        const save_errno: number = errno;
        free(buf);
        set_errno(save_errno);
        throw elog(21, $c, 868, 'make_absolute_path')("could not get current working directory: %m");
      }
    }
    new_ = malloc(strlen(buf) + strlen(path) + 2);
    if (new_ === null) {
      free(buf);
      throw ereport(21, $c, 881, 'make_absolute_path')(errcode(8389), errmsg("out of memory"));
    }
    pg_sprintf(new_, "%s/%s", buf, path);
    free(buf);
  } else {
    new_ = strdup(path);
    if (new_ === null) {
      throw ereport(21, $c, 898, 'make_absolute_path')(errcode(8389), errmsg("out of memory"));
    }
  }
  // Make sure punctuation is canonical, too
  canonicalize_path(new_);
  return new_;
}

/** get_share_path */
export function get_share_path(my_exec_path: Ptr, ret_path: Ptr): void {
  make_relative_path(ret_path, $("/usr/local/pgsql/share/postgresql"), $("/usr/local/pgsql/bin"), my_exec_path);
}

/** get_etc_path */
export function get_etc_path(my_exec_path: Ptr, ret_path: Ptr): void {
  make_relative_path(ret_path, $("/usr/local/pgsql/etc/postgresql"), $("/usr/local/pgsql/bin"), my_exec_path);
}

/** get_include_path */
export function get_include_path(my_exec_path: Ptr, ret_path: Ptr): void {
  make_relative_path(ret_path, $("/usr/local/pgsql/include"), $("/usr/local/pgsql/bin"), my_exec_path);
}

/** get_pkginclude_path */
export function get_pkginclude_path(my_exec_path: Ptr, ret_path: Ptr): void {
  make_relative_path(ret_path, $("/usr/local/pgsql/include/postgresql"), $("/usr/local/pgsql/bin"), my_exec_path);
}

/** get_includeserver_path */
export function get_includeserver_path(my_exec_path: Ptr, ret_path: Ptr): void {
  make_relative_path(ret_path, $("/usr/local/pgsql/include/postgresql/server"), $("/usr/local/pgsql/bin"), my_exec_path);
}

/** get_lib_path */
export function get_lib_path(my_exec_path: Ptr, ret_path: Ptr): void {
  make_relative_path(ret_path, $("/usr/local/pgsql/lib"), $("/usr/local/pgsql/bin"), my_exec_path);
}

/** get_pkglib_path */
export function get_pkglib_path(my_exec_path: Ptr, ret_path: Ptr): void {
  make_relative_path(ret_path, $("/usr/local/pgsql/lib/postgresql"), $("/usr/local/pgsql/bin"), my_exec_path);
}

/** get_locale_path */
export function get_locale_path(my_exec_path: Ptr, ret_path: Ptr): void {
  make_relative_path(ret_path, $("/usr/local/pgsql/share/locale"), $("/usr/local/pgsql/bin"), my_exec_path);
}

/** get_doc_path */
export function get_doc_path(my_exec_path: Ptr, ret_path: Ptr): void {
  make_relative_path(ret_path, $("/usr/local/pgsql/share/doc//postgresql"), $("/usr/local/pgsql/bin"), my_exec_path);
}

/** get_html_path */
export function get_html_path(my_exec_path: Ptr, ret_path: Ptr): void {
  make_relative_path(ret_path, $("/usr/local/pgsql/share/doc//postgresql"), $("/usr/local/pgsql/bin"), my_exec_path);
}

/** get_man_path */
export function get_man_path(my_exec_path: Ptr, ret_path: Ptr): void {
  make_relative_path(ret_path, $("/usr/local/pgsql/share/man"), $("/usr/local/pgsql/bin"), my_exec_path);
}

/**
 * get_home_path
 *
 * On Unix, this actually returns the user's home directory.  On Windows
 * it returns the PostgreSQL-specific application data folder.
 */
export function get_home_path(ret_path: Ptr): boolean {
  // We first consult $HOME.  If that's unset, try to get the info from
  // <pwd.h>.
  let home: Ptr = null;
  home = getenv($("HOME"));
  if (home !== null && home.$m.i8[home.$o] !== 0) {
    strlcpy(ret_path, home, MAXPGPATH);
    return true;
  } else {
    const pw = [null] as Arr<passwd>;
    let rc: number = 0;
    const buf = newBytes(1024);
    const pwbuf = new passwd();
    rc = getpwuid_r(geteuid(), pwbuf, buf, 1024, pw);
    if (rc !== 0 || pw[0] === null) {
      return false;
    }
    strlcpy(ret_path, pw[0].pw_dir, MAXPGPATH);
    return true;
  }
}

/**
 * get_parent_directory
 *
 * Modify the given string in-place to name the parent directory of the
 * named file.
 *
 * If the input is just a file name with no directory part, the result is
 * an empty string, not ".".  This is appropriate when the next step is
 * join_path_components(), but might need special handling otherwise.
 *
 * Caution: this will not produce desirable results if the string ends
 * with "..".  For most callers this is not a problem since the string
 * is already known to name a regular file.  If in doubt, apply
 * canonicalize_path() first.
 */
export function get_parent_directory(path: Ptr): void {
  trim_directory(path);
}

/**
 * trim_directory
 *
 * Trim trailing directory from path, that is, remove any trailing slashes,
 * the last pathname component, and the slash just ahead of it --- but never
 * remove a leading slash.
 *
 * For the convenience of canonicalize_path, the path's new end location
 * is returned.
 */
export function trim_directory(path: Ptr): Ptr {
  let $tmp: Ptr;
  let p$: Mem = null, p = 0;
  path = path;
  if (path.$m.i8[path.$o] === 0 /* \x0 */) {
    return path;
  }
  // back up over trailing slash(es)
  for (p$ = memOf($tmp = path.$add(strlen(path) + -1)), p = offOf($tmp); p$.i8[p] === 47 /* \x2f */ && p > path.$o; ptrTo(p$, p--)) {
  }
  // back up over directory name
  for (; p$.i8[p] !== 47 /* \x2f */ && p > path.$o; ptrTo(p$, p--)) {
  }
  // if multiple slashes before directory name, remove 'em all
  for (; p > path.$o && p$.i8[p - 1] === 47 /* \x2f */; ptrTo(p$, p--)) {
  }
  // don't erase a leading slash
  if (samePtr(ptrTo(p$, p), path) && p$.i8[p] === 47 /* \x2f */) {
    p++;
  }
  p$.i8[p] = 0 /* \x0 */;
  return ptrTo(p$, p);
}

/**
 * trim_trailing_separator
 *
 * trim off trailing slashes, but not a leading slash
 */
export function trim_trailing_separator(path: Ptr): void {
  let $tmp: Ptr;
  let p$: Mem = null, p = 0;
  path = path;
  p$ = memOf($tmp = path.$add(strlen(path))), p = offOf($tmp);
  if (p > path.$o) {
    for (ptrTo(p$, p--); p > path.$o && p$.i8[p] === 47 /* \x2f */; ptrTo(p$, p--)) {
      p$.i8[p] = 0 /* \x0 */;
    }
  }
}

/**
 * append_subdir_to_path
 *
 * Append the currently-considered subdirectory name to the output
 * path in canonicalize_path.  Return the new end location of the
 * output path.
 *
 * Since canonicalize_path updates the path in-place, we must use
 * memmove not memcpy, and we don't yet terminate the path with '\0'.
 */
export function append_subdir_to_path(path: Ptr, subdir: Ptr): Ptr {
  const len: number = strlen(subdir);
  // No need to copy data if path and subdir are the same.
  if (!samePtr(path, subdir)) {
    memmove(path, subdir, len);
  }
  return path.$add(len);
}

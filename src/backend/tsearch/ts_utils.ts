// ts_utils.c
//   various support functions
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/tsearch/ts_utils.c
import { tsearch_readline, tsearch_readline_begin, tsearch_readline_end } from './ts_locale.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { my_exec_path } from '../utils/init/globals.ts';
import { pg_mblen_cstr } from '../utils/mb/mbutils.ts';
import { DEFAULT_COLLATION_OID } from '../../include/catalog/pg_collation_d.ts';
import { MAXPGPATH } from '../../include/pg_config_manual.ts';
import { _ISspace } from '../../include/system.ts';
import { tsearch_readline_state } from '../../include/tsearch/ts_locale.ts';
import { get_share_path } from '../../port/path.ts';
import { $, Arr, Mem, Ptr, memOf, newArray, newBytes, offOf, ptrTo, reallocArr, samePtr } from '../../runtime/c.ts';
import { ereport } from '../../runtime/error.ts';
import { __ctype_b_loc, bsearch, strcmp, strlen, strspn } from '../../runtime/libc.ts';
import { palloc, pfree } from '../../runtime/memory.ts';
import { pg_snprintf } from '../../runtime/printf.ts';
import { pg_qsort, pg_qsort_strcmp } from '../../runtime/sort.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { StopList } from '../../include/tsearch/ts_public.ts';

/** For error reports. */
const $c = 'ts_utils.c';

/**
 * Given the base name and extension of a tsearch config file, return
 * its full path name.  The base name is assumed to be user-supplied,
 * and is checked to prevent pathname attacks.  The extension is assumed
 * to be safe.
 *
 * The result is a palloc'd string.
 */
export function get_tsearch_config_filename(basename: Ptr, extension: Ptr): Ptr {
  let result: Ptr = null;
  // We limit the basename to contain a-z, 0-9, and underscores.  This may
  // be overly restrictive, but we don't want to allow access to anything
  // outside the tsearch_data directory, so for instance '/' *must* be
  // rejected, and on some platforms '\' and ':' are risky as well. Allowing
  // uppercase might result in incompatible behavior between case-sensitive
  // and case-insensitive filesystems, and non-ASCII characters create other
  // interesting risks, so on the whole a tight policy seems best.
  if (strspn(basename, $("abcdefghijklmnopqrstuvwxyz0123456789_")) !== strlen(basename)) {
    throw ereport(21, $c, 50, 'get_tsearch_config_filename')(errcode(50856066), errmsg("invalid text search configuration file name \"%s\"", basename));
  }
  const sharepath = newBytes(1024);
  get_share_path(my_exec_path, sharepath);
  result = palloc(MAXPGPATH);
  pg_snprintf(result, MAXPGPATH, "%s/tsearch_data/%s.%s", sharepath, basename, extension);
  return result;
}

/**
 * Reads a stop-word file. Each word is run through 'wordop'
 * function, if given.  wordop may either modify the input in-place,
 * or palloc a new version.
 */
export function readstoplist(fname: Ptr, s: StopList, wordop: (a0: Ptr, a1: number, a2: Oid) => Ptr): void {
  let stop: Arr<Ptr> = null;
  s.len = 0;
  if (fname !== null && fname.$m.i8[fname.$o] !== 0) {
    const filename: Ptr = get_tsearch_config_filename(fname, $("stop"));
    let line: Ptr = null;
    let reallen: number = 0;
    const trst = new tsearch_readline_state();
    if (!tsearch_readline_begin(trst, filename)) {
      throw ereport(21, $c, 82, 'readstoplist')(errcode(22), errmsg("could not open stop-word file \"%s\": %m", filename));
    }
    while ((line = tsearch_readline(trst)) !== null) {
      let pbuf$: Mem = memOf(line), pbuf = offOf(line);
      // Trim trailing space
      while (pbuf$.i8[pbuf] !== 0 && (__ctype_b_loc()[0][pbuf$.i8[pbuf] & 0xff] & _ISspace) === 0) {
        pbuf += pg_mblen_cstr(ptrTo(pbuf$, pbuf));
      }
      pbuf$.i8[pbuf] = 0 /* \x0 */;
      // Skip empty lines
      if (line.$m.i8[line.$o] === 0 /* \x0 */) {
        pfree(line);
        continue;
      }
      if (s.len >= reallen) {
        if (reallen === 0) {
          reallen = 64;
          stop = newArray(reallen, null);
        } else {
          reallen = reallen * 2;
          stop = reallocArr(stop, "ptr", 8 * reallen);
        }
      }
      if (wordop) {
        stop[s.len] = wordop(line, strlen(line), DEFAULT_COLLATION_OID);
        if (!samePtr(stop[s.len], line)) {
          pfree(line);
        }
      } else {
        stop[s.len] = line;
      }
      s.len++;
    }
    tsearch_readline_end(trst);
    pfree(filename);
  }
  s.stop = stop;
  // Sort to allow binary searching
  if (s.stop !== null && s.len > 0) {
    pg_qsort(s.stop, s.len, 8, pg_qsort_strcmp);
  }
}

export function searchstoplist(s: StopList, key_in: Ptr): boolean {
  const stop = s.stop;
  for (let low = 0, high = stop === null ? 0 : s.len; low < high; ) {
    const middle = low + high >>> 1, res = strcmp(key_in, stop[middle]);
    if (res === 0) {
      return true;
    }
    if (res < 0) {
      high = middle;
    } else {
      low = middle + 1;
    }
  }
  return false;
}

// ts_locale.c
//   locale compatibility layer for tsearch
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/tsearch/ts_locale.c
import { AllocateFile, FreeFile } from '../storage/file/fd.ts';
import { pg_database_locale, pg_iswalnum, pg_iswalpha } from '../utils/adt/pg_locale.ts';
import { errcontext_msg, error_context_stack, set_error_context_stack } from '../utils/error/elog.ts';
import { pg_any_to_server, pg_mb2wchar_with_len, pg_mblen_cstr, pg_mblen_unbounded } from '../utils/mb/mbutils.ts';
import { pstrdup } from '../utils/mmgr/mcxt.ts';
import { pg_get_line_buf } from '../../common/pg_get_line.ts';
import { initStringInfo } from '../../common/stringinfo.ts';
import { PG_UTF8 } from '../../include/mb/pg_wchar.ts';
import { $, Arr, Ptr, samePtr } from '../../runtime/c.ts';
import { pfree } from '../../runtime/memory.ts';
import type { pg_wchar } from '../../include/mb/pg_wchar.ts';
import type { tsearch_readline_state } from '../../include/tsearch/ts_locale.ts';

// space for a single character plus a trailing NUL

// \
// /* mblen shall be that of the first character

// pass single character, or NUL if empty

// \
// \
// /* ptr shall point to a NUL-terminated string

// \
// /* ptr shall point to a string with pre-validated encoding

/**
 * \
 * historical name for _unbounded
 */
export function t_isalnum_with_len(ptr: Ptr, mblen: number): number {
  let wlen: number = 0;
  const wstr = new Uint32Array(2);
  wlen = pg_mb2wchar_with_len(ptr, wstr, mblen);
  return +pg_iswalnum(wstr[0], pg_database_locale());
}

export function t_isalnum_cstr(ptr: Ptr): number {
  return t_isalnum_with_len(ptr, pg_mblen_cstr(ptr));
}

export function t_isalnum_unbounded(ptr: Ptr): number {
  return t_isalnum_with_len(ptr, pg_mblen_unbounded(ptr));
}

export function t_isalnum(ptr: Ptr): number {
  return t_isalnum_unbounded(ptr);
}

export function t_isalpha_with_len(ptr: Ptr, mblen: number): number {
  let wlen: number = 0;
  const wstr = new Uint32Array(2);
  wlen = pg_mb2wchar_with_len(ptr, wstr, mblen);
  return +pg_iswalpha(wstr[0], pg_database_locale());
}

export function t_isalpha_cstr(ptr: Ptr): number {
  return t_isalpha_with_len(ptr, pg_mblen_cstr(ptr));
}

export function t_isalpha_unbounded(ptr: Ptr): number {
  return t_isalpha_with_len(ptr, pg_mblen_unbounded(ptr));
}

export function t_isalpha(ptr: Ptr): number {
  return t_isalpha_unbounded(ptr);
}

/**
 * Set up to read a file using tsearch_readline().  This facility is
 * better than just reading the file directly because it provides error
 * context pointing to the specific line where a problem is detected.
 *
 * Expected usage is:
 *
 *   tsearch_readline_state trst;
 *
 *   if (!tsearch_readline_begin(&trst, filename))
 *     ereport(ERROR,
 *         (errcode(ERRCODE_CONFIG_FILE_ERROR),
 *          errmsg("could not open stop-word file \"%s\": %m",
 *             filename)));
 *   while ((line = tsearch_readline(&trst)) != NULL)
 *     process line;
 *   tsearch_readline_end(&trst);
 *
 * Note that the caller supplies the ereport() for file open failure;
 * this is so that a custom message can be provided.  The filename string
 * passed to tsearch_readline_begin() must remain valid through
 * tsearch_readline_end().
 */
export function tsearch_readline_begin(stp: tsearch_readline_state, filename: Ptr): boolean {
  if ((stp.fp = AllocateFile(filename, $("r"))) === null) {
    return false;
  }
  stp.filename = filename;
  stp.lineno = 0;
  initStringInfo(stp.buf);
  stp.curline = null;
  // Setup error traceback support for ereport()
  stp.cb.callback = tsearch_readline_callback;
  stp.cb.arg = stp;
  stp.cb.previous = error_context_stack;
  set_error_context_stack(stp.cb);
  return true;
}

/**
 * Read the next line from a tsearch data file (expected to be in UTF-8), and
 * convert it to database encoding if needed. The returned string is palloc'd.
 * NULL return means EOF.
 */
export function tsearch_readline(stp: tsearch_readline_state): Ptr {
  let recoded: Ptr = null;
  // Advance line number to use in error reports
  stp.lineno++;
  // Clear curline, it's no longer relevant
  if (stp.curline) {
    if (!samePtr(stp.curline, stp.buf.data)) {
      pfree(stp.curline);
    }
    stp.curline = null;
  }
  // Collect next line, if there is one
  if (!pg_get_line_buf(stp.fp, stp.buf)) {
    return null;
  }
  // Validate the input as UTF-8, then convert to DB encoding if needed
  recoded = pg_any_to_server(stp.buf.data, stp.buf.len, PG_UTF8);
  // Save the correctly-encoded string for possible error reports
  stp.curline = recoded; // might be equal to buf.data
  // We always return a freshly pstrdup'd string.  This is clearly necessary
  // if pg_any_to_server() returned buf.data, and we need a second copy even
  // if encoding conversion did occur.  The caller is entitled to pfree the
  // returned string at any time, which would leave curline pointing to
  // recycled storage, causing problems if an error occurs after that point.
  // (It's preferable to return the result of pstrdup instead of the output
  // of pg_any_to_server, because the conversion result tends to be
  // over-allocated.  Since callers might save the result string directly
  // into a long-lived dictionary structure, we don't want it to be a larger
  // palloc chunk than necessary.  We'll reclaim the conversion result on
  // the next call.)
  return pstrdup(recoded);
}

/** Close down after reading a file with tsearch_readline() */
export function tsearch_readline_end(stp: tsearch_readline_state): void {
  // Suppress use of curline in any error reported below
  if (stp.curline) {
    if (!samePtr(stp.curline, stp.buf.data)) {
      pfree(stp.curline);
    }
    stp.curline = null;
  }
  // Release other resources
  pfree(stp.buf.data);
  FreeFile(stp.fp);
  // Pop the error context stack
  set_error_context_stack(stp.cb.previous);
}

/**
 * Error context callback for errors occurring while reading a tsearch
 * configuration file.
 */
export function tsearch_readline_callback(arg: any): void {
  const stp: tsearch_readline_state = arg;
  // We can't include the text of the config line for errors that occur
  // during tsearch_readline() itself.  The major cause of such errors is
  // encoding violations, and we daren't try to print error messages
  // containing badly-encoded data.
  if (stp.curline) {
    errcontext_msg("line %d of configuration file \"%s\": \"%s\"", stp.lineno, stp.filename, stp.curline);
  } else {
    errcontext_msg("line %d of configuration file \"%s\"", stp.lineno, stp.filename);
  }
}

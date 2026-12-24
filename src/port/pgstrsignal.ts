// pgstrsignal.c
//   Identify a Unix signal number
//
// On platforms compliant with modern POSIX, this just wraps strsignal(3).
// Elsewhere, we do the best we can.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/port/pgstrsignal.c
import { $, Ptr } from '../runtime/c.ts';
import { strsignal } from '../runtime/libc.ts';

/**
 * pg_strsignal
 *
 * Return a string identifying the given Unix signal number.
 *
 * The result is declared "const char *" because callers should not
 * modify the string.  Note, however, that POSIX does not promise that
 * the string will remain valid across later calls to strsignal().
 *
 * This version guarantees to return a non-NULL pointer, although
 * some platforms' versions of strsignal() reputedly do not.
 *
 * Note that the fallback cases just return constant strings such as
 * "unrecognized signal".  Project style is for callers to print the
 * numeric signal value along with the result of this function, so
 * there's no need to work harder than that.
 */
export function pg_strsignal(signum: number): Ptr {
  let result: Ptr = null;
  // If we have strsignal(3), use that --- but check its result for NULL.
  result = strsignal(signum);
  if (result === null) {
    result = $("unrecognized signal");
  }
  return result;
}

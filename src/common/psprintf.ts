// psprintf.c
//   sprintf into an allocated-on-demand buffer
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/common/psprintf.c
import { errcode, errmsg } from '../backend/utils/error/elog.ts';
import { Ptr, VaList } from '../runtime/c.ts';
import { elog, ereport } from '../runtime/error.ts';
import { errno, set_errno } from '../runtime/libc.ts';
import { palloc, pfree } from '../runtime/memory.ts';
import { pg_vsnprintf } from '../runtime/printf.ts';

/** For error reports. */
const $c = 'psprintf.c';

/**
 * psprintf
 *
 * Format text data under the control of fmt (an sprintf-style format string)
 * and return it in an allocated-on-demand buffer.  The buffer is allocated
 * with palloc in the backend, or malloc in frontend builds.  Caller is
 * responsible to free the buffer when no longer needed, if appropriate.
 *
 * Errors are not returned to the caller, but are reported via elog(ERROR)
 * in the backend, or printf-to-stderr-and-exit() in frontend builds.
 * One should therefore think twice about using this in libpq.
 */
export function psprintf(fmt: Ptr | string, ...$args: any[]): Ptr {
  const save_errno: number = errno;
  let len: number = 128; // initial assumption about buffer size
  for (;;) {
    let result: Ptr = null;
    let args: VaList = null;
    let newlen: number = 0;
    // Allocate result buffer.  Note that in frontend this maps to malloc
    // with exit-on-error.
    result = palloc(len);
    // Try to format the data.
    set_errno(save_errno);
    args = new VaList($args);
    newlen = pvsnprintf(result, len, fmt, args);
    void 0;
    if (newlen < len) {
      return result; // success
    }
    // Release buffer and loop around to try again with larger len.
    pfree(result);
    len = newlen;
  }
}

/**
 * pvsnprintf
 *
 * Attempt to format text data under the control of fmt (an sprintf-style
 * format string) and insert it into buf (which has length len).
 *
 * If successful, return the number of bytes emitted, not counting the
 * trailing zero byte.  This will always be strictly less than len.
 *
 * If there's not enough space in buf, return an estimate of the buffer size
 * needed to succeed (this *must* be more than the given len, else callers
 * might loop infinitely).
 *
 * Other error cases do not return, but exit via elog(ERROR) or exit().
 * Hence, this shouldn't be used inside libpq.
 *
 * Caution: callers must be sure to preserve their entry-time errno
 * when looping, in case the fmt contains "%m".
 *
 * Note that the semantics of the return value are not exactly C99's.
 * First, we don't promise that the estimated buffer size is exactly right;
 * callers must be prepared to loop multiple times to get the right size.
 * (Given a C99-compliant vsnprintf, that won't happen, but it is rumored
 * that some implementations don't always return the same value ...)
 * Second, we return the recommended buffer size, not one less than that;
 * this lets overflow concerns be handled here rather than in the callers.
 */
export function pvsnprintf(buf: Ptr, len: number, fmt: Ptr | string, args: VaList): number {
  let nprinted: number = 0;
  nprinted = pg_vsnprintf(buf, len, fmt, args);
  // We assume failure means the fmt is bogus, hence hard failure is OK
  if (nprinted < 0) {
    throw elog(21, $c, 113, 'pvsnprintf')("vsnprintf failed: %m with format string \"%s\"", fmt);
  }
  if (nprinted < len) {
    // Success.  Note nprinted does not include trailing null.
    return nprinted;
  }
  // We assume a C99-compliant vsnprintf, so believe its estimate of the
  // required space, and add one for the trailing null.  (If it's wrong, the
  // logic will still work, but we may loop multiple times.)
  //
  // Choke if the required space would exceed MaxAllocSize.  Note we use
  // this palloc-oriented overflow limit even when in frontend.
  if (nprinted > 1073741822) {
    throw ereport(21, $c, 138, 'pvsnprintf')(errcode(261), errmsg("out of memory"));
  }
  return nprinted + 1;
}

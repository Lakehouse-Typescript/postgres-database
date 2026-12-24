// pqexpbuffer.c
//
// PQExpBuffer provides an indefinitely-extensible string data type.
// It can be used to buffer either ordinary C strings (null-terminated text)
// or arbitrary binary data.  All storage is allocated with malloc().
//
// This module is essentially the same as the backend's StringInfo data type,
// but it is intended for use in frontend libpq and client applications.
// Thus, it does not rely on palloc() nor elog(), nor psprintf.c which
// will exit() on error.
//
// It does rely on vsnprintf(); if configure finds that libc doesn't provide
// a usable vsnprintf(), then a copy of our own implementation of it will
// be linked into libpq.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// src/interfaces/libpq/pqexpbuffer.c
import { INITIAL_EXPBUFFER_SIZE, PQExpBufferData } from '../../include/interfaces/libpq/pqexpbuffer.ts';
import { INT_MAX } from '../../include/system.ts';
import { Layout, Ptr, Struct, VaList, charArray, elemAt, memcpy, samePtr } from '../../runtime/c.ts';
import { errno, free, malloc, realloc, set_errno, strlen } from '../../runtime/libc.ts';
import { pg_vsnprintf } from '../../runtime/printf.ts';

// All "broken" PQExpBuffers point to this string.
export const oom_buffer: Ptr = charArray("", 1);

// Need a char * for unconstify() compatibility
export let oom_buffer_ptr: Ptr = oom_buffer;
export function set_oom_buffer_ptr(v: Ptr): Ptr { return (oom_buffer_ptr = v); }

/**
 * markPQExpBufferBroken
 *
 * Put a PQExpBuffer in "broken" state if it isn't already.
 */
export function markPQExpBufferBroken(str: PQExpBufferData): void {
  if (!samePtr(str.data, oom_buffer)) {
    free(str.data);
  }
  // Casting away const here is a bit ugly, but it seems preferable to not
  // marking oom_buffer const.  We want to do that to encourage the compiler
  // to put oom_buffer in read-only storage, so that anyone who tries to
  // scribble on a broken PQExpBuffer will get a failure.
  str.data = oom_buffer_ptr;
  str.len = 0;
  str.maxlen = 0;
}

/**
 * createPQExpBuffer
 *
 * Create an empty 'PQExpBufferData' & return a pointer to it.
 */
export function createPQExpBuffer(): PQExpBufferData {
  let res: PQExpBufferData = null;
  res = new PQExpBufferData();
  if (res !== null) {
    initPQExpBuffer(res);
  }
  return res;
}

/**
 * initPQExpBuffer
 *
 * Initialize a PQExpBufferData struct (with previously undefined contents)
 * to describe an empty string.
 */
export function initPQExpBuffer(str: PQExpBufferData): void {
  str.data = malloc(INITIAL_EXPBUFFER_SIZE);
  if (str.data === null) {
    str.data = oom_buffer_ptr; // see comment above
    str.maxlen = 0;
    str.len = 0;
  } else {
    str.maxlen = INITIAL_EXPBUFFER_SIZE;
    str.len = 0;
    str.data.$put(0, 0 /* \x0 */);
  }
}

/**
 * destroyPQExpBuffer(str);
 *
 *   free()s both the data buffer and the PQExpBufferData.
 *   This is the inverse of createPQExpBuffer().
 */
export function destroyPQExpBuffer(str: PQExpBufferData): void {
  if (str) {
    termPQExpBuffer(str);
    free(str);
  }
}

/**
 * termPQExpBuffer(str)
 *   free()s the data buffer but not the PQExpBufferData itself.
 *   This is the inverse of initPQExpBuffer().
 */
export function termPQExpBuffer(str: PQExpBufferData): void {
  if (!samePtr(str.data, oom_buffer)) {
    free(str.data);
  }
  // just for luck, make the buffer validly empty.
  str.data = oom_buffer_ptr; // see comment above
  str.maxlen = 0;
  str.len = 0;
}

/**
 * resetPQExpBuffer
 *   Reset a PQExpBuffer to empty
 *
 * Note: if possible, a "broken" PQExpBuffer is returned to normal.
 */
export function resetPQExpBuffer(str: PQExpBufferData): void {
  if (str) {
    if (!samePtr(str.data, oom_buffer)) {
      str.len = 0;
      str.data.$put(0, 0 /* \x0 */);
    } else {
      // try to reinitialize to valid state
      initPQExpBuffer(str);
    }
  }
}

/**
 * enlargePQExpBuffer
 * Make sure there is enough space for 'needed' more bytes in the buffer
 * ('needed' does not include the terminating null).
 *
 * Returns 1 if OK, 0 if failed to enlarge buffer.  (In the latter case
 * the buffer is left in "broken" state.)
 */
export function enlargePQExpBuffer(str: PQExpBufferData, needed: number): number {
  let newlen: number = 0;
  let newdata: Ptr = null;
  if (str === null || str.maxlen === 0) {
    return 0; // already failed
  }
  // Guard against ridiculous "needed" values, which can occur if we're fed
  // bogus data.  Without this, we can get an overflow or infinite loop in
  // the following.
  if (needed >= INT_MAX - str.len) {
    markPQExpBufferBroken(str);
    return 0;
  }
  needed += str.len + 1; // total space required now
  // Because of the above test, we now have needed <= INT_MAX
  if (needed <= str.maxlen) {
    return 1; // got enough space already
  }
  // We don't want to allocate just a little more space with each append;
  // for efficiency, double the buffer size each time it overflows.
  // Actually, we might need to more than double it if 'needed' is big...
  newlen = str.maxlen > 0 ? 2 * str.maxlen : 64;
  while (needed > newlen) {
    newlen = 2 * newlen;
  }
  // Clamp to INT_MAX in case we went past it.  Note we are assuming here
  // that INT_MAX <= UINT_MAX/2, else the above loop could overflow.  We
  // will still have newlen >= needed.
  if (newlen > INT_MAX) {
    newlen = INT_MAX;
  }
  newdata = realloc(str.data, newlen);
  if (newdata !== null) {
    str.data = newdata;
    str.maxlen = newlen;
    return 1;
  }
  markPQExpBufferBroken(str);
  return 0;
}

/**
 * printfPQExpBuffer
 * Format text data under the control of fmt (an sprintf-like format string)
 * and insert it into str.  More space is allocated to str if necessary.
 * This is a convenience routine that does the same thing as
 * resetPQExpBuffer() followed by appendPQExpBuffer().
 */
export function printfPQExpBuffer(str: PQExpBufferData, fmt: Ptr | string, ...$args: any[]): void {
  const save_errno: number = errno;
  let args: VaList = null;
  let done: boolean = false;
  resetPQExpBuffer(str);
  if (str === null || str.maxlen === 0) {
    return; // already failed
  }
  // Loop in case we have to retry after enlarging the buffer.
  do {
    set_errno(save_errno);
    args = new VaList($args);
    done = appendPQExpBufferVA(str, fmt, args);
    void 0;
  } while (!done);
}

/**
 * appendPQExpBuffer
 *
 * Format text data under the control of fmt (an sprintf-like format string)
 * and append it to whatever is already in str.  More space is allocated
 * to str if necessary.  This is sort of like a combination of sprintf and
 * strcat.
 */
export function appendPQExpBuffer(str: PQExpBufferData, fmt: Ptr | string, ...$args: any[]): void {
  const save_errno: number = errno;
  let args: VaList = null;
  let done: boolean = false;
  if (str === null || str.maxlen === 0) {
    return; // already failed
  }
  // Loop in case we have to retry after enlarging the buffer.
  do {
    set_errno(save_errno);
    args = new VaList($args);
    done = appendPQExpBufferVA(str, fmt, args);
    void 0;
  } while (!done);
}

/**
 * appendPQExpBufferVA
 * Shared guts of printfPQExpBuffer/appendPQExpBuffer.
 * Attempt to format data and append it to str.  Returns true if done
 * (either successful or hard failure), false if need to retry.
 *
 * Caution: callers must be sure to preserve their entry-time errno
 * when looping, in case the fmt contains "%m".
 */
export function appendPQExpBufferVA(str: PQExpBufferData, fmt: Ptr | string, args: VaList): boolean {
  let avail: number = 0;
  let needed: number = 0;
  let nprinted: number = 0;
  // Try to format the given string into the available space; but if there's
  // hardly any space, don't bother trying, just enlarge the buffer first.
  if (str.maxlen > str.len + 16) {
    avail = str.maxlen - str.len;
    nprinted = pg_vsnprintf(str.data.$add(str.len), avail, fmt, args);
    // If vsnprintf reports an error, fail (we assume this means there's
    // something wrong with the format string).
    if (nprinted < 0) {
      markPQExpBufferBroken(str);
      return true;
    }
    if (nprinted < avail) {
      // Success.  Note nprinted does not include trailing null.
      str.len += nprinted;
      return true;
    }
    // We assume a C99-compliant vsnprintf, so believe its estimate of the
    // required space, and add one for the trailing null.  (If it's wrong,
    // the logic will still work, but we may loop multiple times.)
    //
    // Choke if the required space would exceed INT_MAX, since str->maxlen
    // can't represent more than that.
    if (nprinted > 2147483646) {
      markPQExpBufferBroken(str);
      return true;
    }
    needed = nprinted + 1;
  } else {
    // We have to guess at how much to enlarge, since we're skipping the
    // formatting work.  Fortunately, because of enlargePQExpBuffer's
    // preference for power-of-2 sizes, this number isn't very sensitive;
    // the net effect is that we'll double the buffer size before trying
    // to run vsnprintf, which seems sensible.
    needed = 32;
  }
  // Increase the buffer size and try again.
  if (enlargePQExpBuffer(str, needed) === 0) {
    return true; // oops, out of memory
  }
  return false;
}

/**
 * appendPQExpBufferStr
 * Append the given string to a PQExpBuffer, allocating more space
 * if necessary.
 */
export function appendPQExpBufferStr(str: PQExpBufferData, data: Ptr): void {
  appendBinaryPQExpBuffer(str, data, strlen(data));
}

/**
 * appendPQExpBufferChar
 * Append a single byte to str.
 * Like appendPQExpBuffer(str, "%c", ch) but much faster.
 */
export function appendPQExpBufferChar(str: PQExpBufferData, ch: number): void {
  // Make more room if needed
  if (enlargePQExpBuffer(str, 1) === 0) {
    return;
  }
  // OK, append the character
  str.data.$put(str.len, ch);
  str.len++;
  str.data.$put(str.len, 0 /* \x0 */);
}

/**
 * appendBinaryPQExpBuffer
 *
 * Append arbitrary binary data to a PQExpBuffer, allocating more space
 * if necessary.
 */
export function appendBinaryPQExpBuffer(str: PQExpBufferData, data: Ptr, datalen: number): void {
  // Make more room if needed
  if (enlargePQExpBuffer(str, datalen) === 0) {
    return;
  }
  // OK, append the data
  memcpy(str.data.$add(str.len), data, datalen);
  str.len += datalen;
  // Keep a trailing null in place, even though it's probably useless for
  // binary data...
  str.data.$put(str.len, 0 /* \x0 */);
}

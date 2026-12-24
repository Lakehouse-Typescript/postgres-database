// stringinfo.c
//
// StringInfo provides an extensible string data type (currently limited to a
// length of 1GB).  It can be used to buffer either ordinary C strings
// (null-terminated text) or arbitrary binary data.  All storage is allocated
// with palloc() (falling back to malloc in frontend code).
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//   src/common/stringinfo.c
import { errcode, errdetail, errmsg } from '../backend/utils/error/elog.ts';
import { pvsnprintf } from './psprintf.ts';
import { STRINGINFO_DEFAULT_SIZE, StringInfoData } from '../include/lib/stringinfo.ts';
import { MaxAllocSize } from '../include/utils/memutils.ts';
import { Ptr, VaList, copyAs, copyText, memset } from '../runtime/c.ts';
import { elog, ereport } from '../runtime/error.ts';
import { errno, set_errno, strlen } from '../runtime/libc.ts';
import { palloc, pfree, repalloc } from '../runtime/memory.ts';

/** For error reports. */
const $c = 'stringinfo.c';

/**
 * initStringInfoInternal
 *
 * Initialize a StringInfoData struct (with previously undefined contents)
 * to describe an empty string.
 * The initial memory allocation size is specified by 'initsize'.
 * The valid range for 'initsize' is 1 to MaxAllocSize.
 */
export function initStringInfoInternal(str: StringInfoData, initsize: number): void {
  str.data = palloc(initsize);
  str.maxlen = initsize;
  resetStringInfo(str);
}

/**
 * makeStringInfoInternal(int initsize)
 *
 * Create an empty 'StringInfoData' & return a pointer to it.
 * The initial memory allocation size is specified by 'initsize'.
 * The valid range for 'initsize' is 1 to MaxAllocSize.
 */
export function makeStringInfoInternal(initsize: number): StringInfoData {
  const res: StringInfoData = new StringInfoData();
  initStringInfoInternal(res, initsize);
  return res;
}

/**
 * makeStringInfo
 *
 * Create an empty 'StringInfoData' & return a pointer to it.
 */
export function makeStringInfo(): StringInfoData {
  return makeStringInfoInternal(STRINGINFO_DEFAULT_SIZE);
}

/**
 * makeStringInfoExt(int initsize)
 *
 * Create an empty 'StringInfoData' & return a pointer to it.
 * The initial memory allocation size is specified by 'initsize'.
 * The valid range for 'initsize' is 1 to MaxAllocSize.
 */
export function makeStringInfoExt(initsize: number): StringInfoData {
  return makeStringInfoInternal(initsize);
}

/**
 * initStringInfo
 *
 * Initialize a StringInfoData struct (with previously undefined contents)
 * to describe an empty string.
 */
export function initStringInfo(str: StringInfoData): void {
  initStringInfoInternal(str, STRINGINFO_DEFAULT_SIZE);
}

/**
 * initStringInfoExt
 *
 * Initialize a StringInfoData struct (with previously undefined contents)
 * to describe an empty string.
 * The initial memory allocation size is specified by 'initsize'.
 * The valid range for 'initsize' is 1 to MaxAllocSize.
 */
export function initStringInfoExt(str: StringInfoData, initsize: number): void {
  initStringInfoInternal(str, initsize);
}

/**
 * resetStringInfo
 *
 * Reset the StringInfo: the data buffer remains valid, but its
 * previous content, if any, is cleared.
 *
 * Read-only StringInfos as initialized by initReadOnlyStringInfo cannot be
 * reset.
 */
export function resetStringInfo(str: StringInfoData): void {
  // don't allow resets of read-only StringInfos
  str.data.$put(0, 0 /* \x0 */);
  str.len = 0;
  str.cursor = 0;
}

/**
 * appendStringInfo
 *
 * Format text data under the control of fmt (an sprintf-style format string)
 * and append it to whatever is already in str.  More space is allocated
 * to str if necessary.  This is sort of like a combination of sprintf and
 * strcat.
 */
export function appendStringInfo(str: StringInfoData, fmt: Ptr | string, ...$args: any[]): void {
  const save_errno: number = errno;
  for (;;) {
    let args: VaList = null;
    let needed: number = 0;
    // Try to format the data.
    set_errno(save_errno);
    args = new VaList($args);
    needed = appendStringInfoVA(str, fmt, args);
    void 0;
    if (needed === 0) {
      break;
    }
    // success
    // Increase the buffer size and try again.
    enlargeStringInfo(str, needed);
  }
}

/**
 * appendStringInfoVA
 *
 * Attempt to format text data under the control of fmt (an sprintf-style
 * format string) and append it to whatever is already in str.  If successful
 * return zero; if not (because there's not enough space), return an estimate
 * of the space needed, without modifying str.  Typically the caller should
 * pass the return value to enlargeStringInfo() before trying again; see
 * appendStringInfo for standard usage pattern.
 *
 * Caution: callers must be sure to preserve their entry-time errno
 * when looping, in case the fmt contains "%m".
 *
 * XXX This API is ugly, but there seems no alternative given the C spec's
 * restrictions on what can portably be done with va_list arguments: you have
 * to redo va_start before you can rescan the argument list, and we can't do
 * that from here.
 */
export function appendStringInfoVA(str: StringInfoData, fmt: Ptr | string, args: VaList): number {
  let avail: number = 0;
  let nprinted: number = 0;
  // If there's hardly any space, don't bother trying, just fail to make the
  // caller enlarge the buffer first.  We have to guess at how much to
  // enlarge, since we're skipping the formatting work.
  avail = str.maxlen - str.len;
  if (avail < 16) {
    return 32;
  }
  nprinted = pvsnprintf(str.data.$add(str.len), avail, fmt, args);
  if (nprinted < avail) {
    // Success.  Note nprinted does not include trailing null.
    str.len += nprinted | 0;
    return 0;
  }
  // Restore the trailing null so that str is unmodified.
  str.data.$put(str.len, 0 /* \x0 */);
  // Return pvsnprintf's estimate of the space needed.  (Although this is
  // given as a size_t, we know it will fit in int because it's not more
  // than MaxAllocSize.)
  return nprinted | 0;
}

/**
 * appendStringInfoString
 *
 * Append a null-terminated string to str.
 * Like appendStringInfo(str, "%s", s) but faster.
 */
export function appendStringInfoString(str: StringInfoData, s: Ptr): void {
  appendBinaryStringInfo(str, s, strlen(s) | 0);
}

/**
 * appendStringInfoChar
 *
 * Append a single byte to str.
 * Like appendStringInfo(str, "%c", ch) but much faster.
 */
export function appendStringInfoChar(str: StringInfoData, ch: number): void {
  // Make more room if needed
  if (str.len + 1 >= str.maxlen) {
    enlargeStringInfo(str, 1);
  }
  // OK, append the character
  str.data.$put(str.len, ch);
  str.len++;
  str.data.$put(str.len, 0 /* \x0 */);
}

/**
 * appendStringInfoSpaces
 *
 * Append the specified number of spaces to a buffer.
 */
export function appendStringInfoSpaces(str: StringInfoData, count: number): void {
  if (count > 0) {
    // Make more room if needed
    enlargeStringInfo(str, count);
    // OK, append the spaces
    memset(str.data.$add(str.len), 32 /* ' ' */, count);
    str.len += count;
    str.data.$put(str.len, 0 /* \x0 */);
  }
}

/**
 * appendBinaryStringInfo
 *
 * Append arbitrary binary data to a StringInfo, allocating more space
 * if necessary. Ensures that a trailing null byte is present.
 */
export function appendBinaryStringInfo(str: StringInfoData, data: any, datalen: number): void {
  // Make more room if needed
  enlargeStringInfo(str, datalen);
  const d = str.data;
  if (data instanceof Ptr) {
    copyText(d.$add(str.len), data, datalen);
  } else {
    copyAs(d.$add(str.len), "mem", data, "any", datalen);
  }
  str.len += datalen;
  // Keep a trailing null in place, even though it's probably useless for
  // binary data.  (Some callers are dealing with text but call this because
  // their input isn't null-terminated.)
  d.$put(str.len, 0);
}

/**
 * appendBinaryStringInfoNT
 *
 * Append arbitrary binary data to a StringInfo, allocating more space
 * if necessary. Does not ensure a trailing null-byte exists.
 */
export function appendBinaryStringInfoNT(str: StringInfoData, data: any, datalen: number): void {
  // Make more room if needed
  enlargeStringInfo(str, datalen);
  const d = str.data;
  if (data instanceof Ptr) {
    copyText(d.$add(str.len), data, datalen);
  } else {
    copyAs(d.$add(str.len), "mem", data, "any", datalen);
  }
  str.len += datalen;
}

/**
 * enlargeStringInfo
 *
 * Make sure there is enough space for 'needed' more bytes
 * ('needed' does not include the terminating null).
 *
 * External callers usually need not concern themselves with this, since
 * all stringinfo.c routines do it automatically.  However, if a caller
 * knows that a StringInfo will eventually become X bytes large, it
 * can save some palloc overhead by enlarging the buffer before starting
 * to store data in it.
 *
 * NB: In the backend, because we use repalloc() to enlarge the buffer, the
 * string buffer will remain allocated in the same memory context that was
 * current when initStringInfo was called, even if another context is now
 * current.  This is the desired and indeed critical behavior!
 */
export function enlargeStringInfo(str: StringInfoData, needed: number): void {
  let newlen: number = 0;
  // validate this is not a read-only StringInfo
  // Guard against out-of-range "needed" values.  Without this, we can get
  // an overflow or infinite loop in the following.
  if (needed < 0) {
    // should not happen
    throw elog(21, $c, 351, 'enlargeStringInfo')("invalid string enlargement request size: %d", needed);
  }
  if (needed >= MaxAllocSize - str.len) {
    throw ereport(21, $c, 360, 'enlargeStringInfo')(errcode(261), errmsg("string buffer exceeds maximum allowed length (%zu bytes)", 0x3fffffff), errdetail("Cannot enlarge string buffer containing %d bytes by %d more bytes.", str.len, needed));
  }
  needed += str.len + 1; // total space required now
  // Because of the above test, we now have needed <= MaxAllocSize
  if (needed <= str.maxlen) {
    return; // got enough space already
  }
  // We don't want to allocate just a little more space with each append;
  // for efficiency, double the buffer size each time it overflows.
  // Actually, we might need to more than double it if 'needed' is big...
  newlen = 2 * str.maxlen;
  while (needed > newlen) {
    newlen = 2 * newlen;
  }
  // Clamp to MaxAllocSize in case we went past it.  Note we are assuming
  // here that MaxAllocSize <= INT_MAX/2, else the above loop could
  // overflow.  We will still have newlen >= needed.
  if (newlen > MaxAllocSize) {
    newlen = MaxAllocSize;
  }
  str.data = repalloc(str.data, newlen);
  str.maxlen = newlen;
}

/**
 * destroyStringInfo
 *
 * Frees a StringInfo and its buffer (opposite of makeStringInfo()).
 * This must only be called on palloc'd StringInfos.
 */
export function destroyStringInfo(str: StringInfoData): void {
  // don't allow destroys of read-only StringInfos
  pfree(str.data);
  pfree(str);
}

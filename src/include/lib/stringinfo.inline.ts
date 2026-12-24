import { Ptr } from '../../runtime/c.ts';
import type { StringInfoData } from './stringinfo.ts';

/**
 * initReadOnlyStringInfo
 * Initialize a StringInfoData struct from an existing string without copying
 * the string.  The caller is responsible for ensuring the given string
 * remains valid as long as the StringInfoData does.  Calls to this are used
 * in performance critical locations where allocating a new buffer and copying
 * would be too costly.  Read-only StringInfoData's may not be appended to
 * using any of the appendStringInfo functions or reset with
 * resetStringInfo().
 *
 * 'data' does not need to point directly to a palloc'd chunk of memory and may
 * omit the NUL termination character at data[len].
 */
export function initReadOnlyStringInfo(str: StringInfoData, data: Ptr, len: number): void {
  str.data = data;
  str.len = len;
  str.maxlen = 0;
  str.cursor = 0;
}

/**
 * initStringInfoFromString
 * Initialize a StringInfoData struct from an existing string without copying
 * the string.  'data' must be a valid palloc'd chunk of memory that can have
 * repalloc() called should more space be required during a call to any of the
 * appendStringInfo functions.
 *
 * 'data' must be NUL terminated at 'len' bytes.
 */
export function initStringInfoFromString(str: StringInfoData, data: Ptr, len: number): void {
  str.data = data;
  str.len = len;
  str.maxlen = len + 1;
  str.cursor = 0;
}

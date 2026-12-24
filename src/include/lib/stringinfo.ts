import { Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';

export const STRINGINFO_DEFAULT_SIZE = 1024;

/**
 * StringInfoData holds information about an extensible string.
 *   data  is the current buffer for the string.
 *   len    is the current string length.  Except in the case of read-only
 *       strings described below, there is guaranteed to be a
 *       terminating '\0' at data[len].
 *   maxlen  is the allocated size in bytes of 'data', i.e. the maximum
 *       string size (including the terminating '\0' char) that we can
 *       currently store in 'data' without having to reallocate
 *       more space.  We must always have maxlen > len, except
 *       in the read-only case described below.
 *   cursor  is initialized to zero by makeStringInfo, initStringInfo,
 *       initReadOnlyStringInfo and initStringInfoFromString but is not
 *       otherwise touched by the stringinfo.c routines.  Some routines
 *       use it to scan through a StringInfo.
 *
 * As a special case, a StringInfoData can be initialized with a read-only
 * string buffer.  In this case "data" does not necessarily point at a
 * palloc'd chunk, and management of the buffer storage is the caller's
 * responsibility.  maxlen is set to zero to indicate that this is the case.
 * Read-only StringInfoDatas cannot be appended to or reset.
 * Also, it is caller's option whether a read-only string buffer has a
 * terminating '\0' or not.  This depends on the intended usage.
 */
export class StringInfoData extends Struct {
  data: Ptr = null;
  len: number = 0;
  maxlen: number = 0;
  cursor: number = 0;
  $copy(s: any): void { this.data = s.data; this.len = s.len; this.maxlen = s.maxlen; this.cursor = s.cursor; }
  $clear(): void { this.data = null; this.len = 0; this.maxlen = 0; this.cursor = 0; }
  static at(p: StringInfoData, i: number): StringInfoData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["data", 0, "ptr", 0], ["len", 8, "i32", 0], ["maxlen", 12, "i32", 0], ["cursor", 16, "i32", 0]];
}

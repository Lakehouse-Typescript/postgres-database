import { Layout, Ptr, Struct, elemAt } from '../../../runtime/c.ts';

export const INITIAL_EXPBUFFER_SIZE = 256;

/**
 * PQExpBufferData holds information about an extensible string.
 *   data  is the current buffer for the string (allocated with malloc).
 *   len    is the current string length.  There is guaranteed to be
 *       a terminating '\0' at data[len], although this is not very
 *       useful when the string holds binary data rather than text.
 *   maxlen  is the allocated size in bytes of 'data', i.e. the maximum
 *       string size (including the terminating '\0' char) that we can
 *       currently store in 'data' without having to reallocate
 *       more space.  We must always have maxlen > len.
 *
 * An exception occurs if we failed to allocate enough memory for the string
 * buffer.  In that case data points to a statically allocated empty string,
 * and len = maxlen = 0.
 */
export class PQExpBufferData extends Struct {
  data: Ptr = null;
  len: number = 0;
  maxlen: number = 0;
  $copy(s: any): void { this.data = s.data; this.len = s.len; this.maxlen = s.maxlen; }
  $clear(): void { this.data = null; this.len = 0; this.maxlen = 0; }
  static at(p: PQExpBufferData, i: number): PQExpBufferData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["data", 0, "ptr", 0], ["len", 8, "un64", 0], ["maxlen", 16, "un64", 0]];
}

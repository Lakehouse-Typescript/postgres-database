import { pg_mblen_cstr } from '../../backend/utils/mb/mbutils.ts';
import { copyAs, toBytes } from '../../runtime/c.ts';

/** Copy multibyte character of known byte length, return byte length. */
export function ts_copychar_with_len(dest: any, src: any, length: number): number {
  copyAs(dest, "any", src, "any", length);
  return length;
}

/** Copy multibyte character from null-terminated string,  return byte length. */
export function ts_copychar_cstr(dest: any, src: any): number {
  return ts_copychar_with_len(dest, src, pg_mblen_cstr(toBytes(src)));
}

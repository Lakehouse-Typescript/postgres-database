import { vector8_broadcast, vector8_is_highbit_set, vector8_load, vector8_or } from '../port/simd.inline.ts';
import { Ptr, memOf, offOf, ptrTo } from '../../runtime/c.ts';

/**
 * Verify a chunk of bytes for valid ASCII.
 *
 * Returns false if the input contains any zero bytes or bytes with the
 * high-bit set. Input len must be a multiple of the chunk size (8 or 16).
 */
export function is_valid_ascii(s_in: Ptr, len: number): boolean {
  const u = s_in.$m.u8;
  for (let o = s_in.$o, end = o + len; o < end; o++) {
    if (u[o] === 0 || u[o] > 127) {
      return false;
    }
  }
  return true;
}

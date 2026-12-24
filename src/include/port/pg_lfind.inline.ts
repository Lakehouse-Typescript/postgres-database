import { vector8_has, vector8_has_le, vector8_load } from './simd.inline.ts';
import { Arr, Ptr, alignDown } from '../../runtime/c.ts';

/**
 * pg_lfind8
 *
 * Return true if there is an element in 'base' that equals 'key', otherwise
 * return false.
 */
export function pg_lfind8(key: number, base: Ptr, nelem: number): boolean {
  const u = base.$m.u8;
  for (let o = base.$o, end = o + nelem; o < end; o++) {
    if (u[o] === key) {
      return true;
    }
  }
  return false;
}

/**
 * pg_lfind8_le
 *
 * Return true if there is an element in 'base' that is less than or equal to
 * 'key', otherwise return false.
 */
export function pg_lfind8_le(key: number, base: Ptr, nelem: number): boolean {
  const u = base.$m.u8;
  for (let o = base.$o, end = o + nelem; o < end; o++) {
    if (u[o] <= key) {
      return true;
    }
  }
  return false;
}

/**
 * pg_lfind32_one_by_one_helper
 *
 * Searches the array of integers one-by-one.  The caller is responsible for
 * ensuring that there are at least "nelem" integers in the array.
 */
export function pg_lfind32_one_by_one_helper(key: number, base: Arr<number>, nelem: number): boolean {
  for (let i: number = 0; i < nelem; i++) {
    if (key === base[i]) {
      return true;
    }
  }
  return false;
}

/**
 * pg_lfind32
 *
 * Return true if there is an element in 'base' that equals 'key', otherwise
 * return false.
 */
export function pg_lfind32(key: number, base: Arr<number>, nelem: number): boolean {
  return pg_lfind32_one_by_one_helper(key, base, nelem);
}

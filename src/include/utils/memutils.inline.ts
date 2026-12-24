import { Mem, Ptr, addrOf, alignDown, alignPtr, alignPtrDown, arrAt, memOf, offOf, ptrTo, readUn64, samePtr, toBytes } from '../../runtime/c.ts';

/**
 * pg_memory_is_all_zeros
 *
 * Test if a memory region starting at "ptr" and of size "len" is full of
 * zeroes.
 *
 * The test is divided into multiple cases for safety reason and multiple
 * phases for efficiency.
 *
 * Case 1: len < sizeof(size_t) bytes, then byte-by-byte comparison.
 * Case 2: len < (sizeof(size_t) * 8 - 1) bytes:
 *       - Phase 1: byte-by-byte comparison, until the pointer is aligned.
 *       - Phase 2: size_t comparisons, with aligned pointers, up to the last
 *                  location possible.
 *       - Phase 3: byte-by-byte comparison, until the end location.
 * Case 3: len >= (sizeof(size_t) * 8) bytes, same as case 2 except that an
 *         additional phase is placed between Phase 1 and Phase 2, with
 *         (8 * sizeof(size_t)) comparisons using bitwise OR to encourage
 *         compilers to use SIMD instructions if available, up to the last
 *         aligned location possible.
 *
 * Case 1 and Case 2 are mandatory to ensure that we won't read beyond the
 * memory area.  This is portable for 32-bit and 64-bit architectures.
 *
 * Caller must ensure that "ptr" is not NULL.
 */
export function pg_memory_is_all_zeros(ptr: any, len: number): boolean {
  let $tmp: Ptr;
  let p$: Mem = memOf($tmp = toBytes(ptr)), p = offOf($tmp);
  const end: Ptr = ptrTo(p$, p + len);
  const aligned_end: Ptr = alignPtrDown(end, 8);
  if (len < 8) {
    while (p < end.$o) {
      if (p$.u8[p++] !== 0) {
        return false;
      }
    }
    return true;
  }
  if (len < 64) {
    while ((addrOf(ptrTo(p$, p)) & 7) !== 0) {
      if (samePtr(ptrTo(p$, p), end)) {
        return true;
      }
      if (p$.u8[p++] !== 0) {
        return false;
      }
    }
    for (; p < aligned_end.$o; ptrTo(p$, p += 8)) {
      if (readUn64(ptrTo(p$, p)) !== 0) {
        return false;
      }
    }
    while (p < end.$o) {
      if (p$.u8[p++] !== 0) {
        return false;
      }
    }
    return true;
  }
  while ((addrOf(ptrTo(p$, p)) & 7) !== 0) {
    if (samePtr(ptrTo(p$, p), end)) {
      return true;
    }
    if (p$.u8[p++] !== 0) {
      return false;
    }
  }
  for (; p < aligned_end.$add(-56).$o; ptrTo(p$, p += 64)) {
    if (+(readUn64(ptrTo(p$, p)) !== 0) | +(arrAt(ptrTo(p$, p), "un64")[1] !== 0) | +(arrAt(ptrTo(p$, p), "un64")[2] !== 0) | +(arrAt(ptrTo(p$, p), "un64")[3] !== 0) | +(arrAt(ptrTo(p$, p), "un64")[4] !== 0) | +(arrAt(ptrTo(p$, p), "un64")[5] !== 0) | +(arrAt(ptrTo(p$, p), "un64")[6] !== 0) | +(arrAt(ptrTo(p$, p), "un64")[7] !== 0)) {
      return false;
    }
  }
  for (; p < aligned_end.$o; ptrTo(p$, p += 8)) {
    if (readUn64(ptrTo(p$, p)) !== 0) {
      return false;
    }
  }
  while (p < end.$o) {
    if (p$.u8[p++] !== 0) {
      return false;
    }
  }
  return true;
}

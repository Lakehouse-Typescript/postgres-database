import { alignDown } from '../runtime/c.ts';

/**
 * Compute the number of padding bytes required for an entry in a tar
 * archive. We must pad out to a multiple of TAR_BLOCK_SIZE. Since that's
 * a power of 2, we can use TYPEALIGN().
 */
export function tarPaddingBytesRequired(len: number): number {
  return alignDown(len + 511, 512) - len;
}

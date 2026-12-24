

export const MEMORY_CONTEXT_METHODID_MASK = 15;

/**
 * MemoryContextMethodID
 *   A unique identifier for each MemoryContext implementation which
 *   indicates the index into the mcxt_methods[] array. See mcxt.c.
 *
 * For robust error detection, ensure that MemoryContextMethodID has a value
 * for each possible bit-pattern of MEMORY_CONTEXT_METHODID_MASK, and make
 * dummy entries for unused IDs in the mcxt_methods[] array.  We also try
 * to avoid using bit-patterns as valid IDs if they are likely to occur in
 * garbage data, or if they could falsely match on chunks that are really from
 * malloc not palloc.  (We can't tell that for most malloc implementations,
 * but it happens that glibc stores flag bits in the same place where we put
 * the MemoryContextMethodID, so the possible values are predictable for it.)
 */

export const MCTX_0_RESERVED_UNUSEDMEM_ID: number = 0;
export const MCTX_1_RESERVED_GLIBC_ID: number = 1;
export const MCTX_2_RESERVED_GLIBC_ID: number = 2;
export const MCTX_ASET_ID: number = 3;
export const MCTX_GENERATION_ID: number = 4;
export const MCTX_SLAB_ID: number = 5;
export const MCTX_ALIGNED_REDIRECT_ID: number = 6;
export const MCTX_BUMP_ID: number = 7;
export const MCTX_8_UNUSED_ID: number = 8;
export const MCTX_9_UNUSED_ID: number = 9;
export const MCTX_10_UNUSED_ID: number = 10;
export const MCTX_11_UNUSED_ID: number = 11;
export const MCTX_12_UNUSED_ID: number = 12;
export const MCTX_13_UNUSED_ID: number = 13;
export const MCTX_14_UNUSED_ID: number = 14;
export const MCTX_15_RESERVED_WIPEDMEM_ID: number = 15;
export type MemoryContextMethodID = number;

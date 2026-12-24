// itemptr.c
//   POSTGRES disk item pointer code.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/storage/page/itemptr.c
import { PG_UINT16_MAX } from '../../../include/c.ts';
import { InvalidBlockNumber } from '../../../include/storage/block.ts';
import { ItemPointerGetBlockNumber, ItemPointerGetBlockNumberNoCheck, ItemPointerGetOffsetNumber, ItemPointerGetOffsetNumberNoCheck, ItemPointerSet } from '../../../include/storage/itemptr.inline.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { ItemPointerData } from '../../../include/storage/itemptr.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';

// We really want ItemPointerData to be exactly 6 bytes.

/**
 * ItemPointerEquals
 * Returns true if both item pointers point to the same item,
 *  otherwise returns false.
 *
 * Note:
 * Asserts that the disk item pointers are both valid!
 */
export function ItemPointerEquals(pointer1: ItemPointerData, pointer2: ItemPointerData): boolean {
  if (ItemPointerGetBlockNumber(pointer1) === ItemPointerGetBlockNumber(pointer2) && ItemPointerGetOffsetNumber(pointer1) === ItemPointerGetOffsetNumber(pointer2)) {
    return true;
  } else {
    return false;
  }
}

/**
 * ItemPointerCompare
 *   Generic btree-style comparison for item pointers.
 */
export function ItemPointerCompare(arg1: ItemPointerData, arg2: ItemPointerData): number {
  // Use ItemPointerGet{Offset,Block}NumberNoCheck to avoid asserting
  // ip_posid != 0, which may not be true for a user-supplied TID.
  const b1: BlockNumber = ItemPointerGetBlockNumberNoCheck(arg1);
  const b2: BlockNumber = ItemPointerGetBlockNumberNoCheck(arg2);
  if (b1 < b2) {
    return -1;
  } else if (b1 > b2) {
    return 1;
  } else if (ItemPointerGetOffsetNumberNoCheck(arg1) < ItemPointerGetOffsetNumberNoCheck(arg2)) {
    return -1;
  } else if (ItemPointerGetOffsetNumberNoCheck(arg1) > ItemPointerGetOffsetNumberNoCheck(arg2)) {
    return 1;
  } else {
    return 0;
  }
}

/**
 * ItemPointerInc
 *   Increment 'pointer' by 1 only paying attention to the ItemPointer's
 *   type's range limits and not MaxOffsetNumber and FirstOffsetNumber.
 *   This may result in 'pointer' becoming !OffsetNumberIsValid.
 *
 * If the pointer is already the maximum possible values permitted by the
 * range of the ItemPointer's types, then do nothing.
 */
export function ItemPointerInc(pointer: ItemPointerData): void {
  let blk: BlockNumber = ItemPointerGetBlockNumberNoCheck(pointer);
  let off: OffsetNumber = ItemPointerGetOffsetNumberNoCheck(pointer);
  if (off === PG_UINT16_MAX) {
    if (blk !== InvalidBlockNumber) {
      off = 0;
      blk = (blk + 1) >>> 0;
    }
  } else {
    off++;
  }
  ItemPointerSet(pointer, blk, off);
}

/**
 * ItemPointerDec
 *   Decrement 'pointer' by 1 only paying attention to the ItemPointer's
 *   type's range limits and not MaxOffsetNumber and FirstOffsetNumber.
 *   This may result in 'pointer' becoming !OffsetNumberIsValid.
 *
 * If the pointer is already the minimum possible values permitted by the
 * range of the ItemPointer's types, then do nothing.  This does rely on
 * FirstOffsetNumber being 1 rather than 0.
 */
export function ItemPointerDec(pointer: ItemPointerData): void {
  let blk: BlockNumber = ItemPointerGetBlockNumberNoCheck(pointer);
  let off: OffsetNumber = ItemPointerGetOffsetNumberNoCheck(pointer);
  if (off === 0) {
    if (blk !== 0) {
      off = PG_UINT16_MAX;
      blk = (blk - 1) >>> 0;
    }
  } else {
    off = off - 1;
  }
  ItemPointerSet(pointer, blk, off);
}

import { InvalidBlockNumber } from './block.ts';
import { BlockIdGetBlockNumber, BlockIdSet } from './block.inline.ts';
import { ItemPointerData, MovedPartitionsBlockNumber, MovedPartitionsOffsetNumber } from './itemptr.ts';
import { InvalidOffsetNumber } from './off.ts';
import { Datum, setPlain } from '../../runtime/c.ts';
import { DatumGetPointer } from '../../runtime/datum.ts';
import type { BlockNumber } from './block.ts';
import type { OffsetNumber } from './off.ts';

/**
 * ItemPointerIsValid
 *   True iff the disk item pointer is not NULL.
 */
export function ItemPointerIsValid(pointer: ItemPointerData): boolean {
  return pointer !== null && pointer.ip_posid !== 0;
}

/**
 * ItemPointerGetBlockNumberNoCheck
 *   Returns the block number of a disk item pointer.
 */
export function ItemPointerGetBlockNumberNoCheck(pointer: ItemPointerData): BlockNumber {
  return BlockIdGetBlockNumber(pointer);
}

/**
 * ItemPointerGetBlockNumber
 *   As above, but verifies that the item pointer looks valid.
 */
export function ItemPointerGetBlockNumber(pointer: ItemPointerData): BlockNumber {
  return ItemPointerGetBlockNumberNoCheck(pointer);
}

/**
 * ItemPointerGetOffsetNumberNoCheck
 *   Returns the offset number of a disk item pointer.
 */
export function ItemPointerGetOffsetNumberNoCheck(pointer: ItemPointerData): OffsetNumber {
  return pointer.ip_posid;
}

/**
 * ItemPointerGetOffsetNumber
 *   As above, but verifies that the item pointer looks valid.
 */
export function ItemPointerGetOffsetNumber(pointer: ItemPointerData): OffsetNumber {
  return ItemPointerGetOffsetNumberNoCheck(pointer);
}

/**
 * ItemPointerSet
 *   Sets a disk item pointer to the specified block and offset.
 */
export function ItemPointerSet(pointer: ItemPointerData, blockNumber: BlockNumber, offNum: OffsetNumber): void {
  BlockIdSet(pointer, blockNumber);
  pointer.ip_posid = offNum;
}

/**
 * ItemPointerSetBlockNumber
 *   Sets a disk item pointer to the specified block.
 */
export function ItemPointerSetBlockNumber(pointer: ItemPointerData, blockNumber: BlockNumber): void {
  BlockIdSet(pointer, blockNumber);
}

/**
 * ItemPointerSetOffsetNumber
 *   Sets a disk item pointer to the specified offset.
 */
export function ItemPointerSetOffsetNumber(pointer: ItemPointerData, offsetNumber: OffsetNumber): void {
  pointer.ip_posid = offsetNumber;
}

/**
 * ItemPointerCopy
 *   Copies the contents of one disk item pointer to another.
 *
 * Should there ever be padding in an ItemPointer this would need to be handled
 * differently as it's used as hash key.
 */
export function ItemPointerCopy(fromPointer: ItemPointerData, toPointer: ItemPointerData): void {
  setPlain(toPointer, fromPointer, 6);
}

/**
 * ItemPointerSetInvalid
 *   Sets a disk item pointer to be invalid.
 */
export function ItemPointerSetInvalid(pointer: ItemPointerData): void {
  BlockIdSet(pointer, InvalidBlockNumber);
  pointer.ip_posid = InvalidOffsetNumber;
}

/**
 * ItemPointerIndicatesMovedPartitions
 *   True iff the block number indicates the tuple has moved to another
 *   partition.
 */
export function ItemPointerIndicatesMovedPartitions(pointer: ItemPointerData): boolean {
  return ItemPointerGetOffsetNumber(pointer) === MovedPartitionsOffsetNumber && ItemPointerGetBlockNumberNoCheck(pointer) === MovedPartitionsBlockNumber;
}

/**
 * ItemPointerSetMovedPartitions
 *   Indicate that the item referenced by the itempointer has moved into a
 *   different partition.
 */
export function ItemPointerSetMovedPartitions(pointer: ItemPointerData): void {
  ItemPointerSet(pointer, MovedPartitionsBlockNumber, MovedPartitionsOffsetNumber);
}

export function DatumGetItemPointer(X: Datum): ItemPointerData {
  return ItemPointerData.of(DatumGetPointer(X));
}

export function ItemPointerGetDatum(X: ItemPointerData): Datum {
  return X ?? 0;
}

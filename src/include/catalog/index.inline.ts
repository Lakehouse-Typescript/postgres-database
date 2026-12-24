import { ItemPointerGetBlockNumber, ItemPointerGetOffsetNumber, ItemPointerSet } from '../storage/itemptr.inline.ts';
import type { BlockNumber } from '../storage/block.ts';
import type { ItemPointerData } from '../storage/itemptr.ts';
import type { OffsetNumber } from '../storage/off.ts';

/**
 * itemptr_encode - Encode ItemPointer as int64/int8
 *
 * This representation must produce values encoded as int64 that sort in the
 * same order as their corresponding original TID values would (using the
 * default int8 opclass to produce a result equivalent to the default TID
 * opclass).
 *
 * As noted in validate_index(), this can be significantly faster.
 */
export function itemptr_encode(itemptr: ItemPointerData): bigint {
  const block: BlockNumber = ItemPointerGetBlockNumber(itemptr);
  const offset: OffsetNumber = ItemPointerGetOffsetNumber(itemptr);
  let encoded: bigint = 0n;
  encoded = BigInt.asIntN(64, BigInt.asUintN(64, BigInt(block) << 16n) | BigInt(offset));
  return encoded;
}

/** itemptr_decode - Decode int64/int8 representation back to ItemPointer */
export function itemptr_decode(itemptr: ItemPointerData, encoded: bigint): void {
  const block: BlockNumber = Number(BigInt.asUintN(32, encoded >> 16n));
  const offset: OffsetNumber = Number(BigInt.asUintN(16, encoded & 65535n));
  ItemPointerSet(itemptr, block, offset);
}

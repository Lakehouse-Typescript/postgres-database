import { InvalidBlockNumber } from './block.ts';
import type { BlockIdData, BlockNumber } from './block.ts';

/**
 * BlockNumberIsValid
 *   True iff blockNumber is valid.
 */
export function BlockNumberIsValid(blockNumber: BlockNumber): boolean {
  return blockNumber !== InvalidBlockNumber;
}

/**
 * BlockIdSet
 *   Sets a block identifier to the specified value.
 */
export function BlockIdSet(blockId: BlockIdData, blockNumber: BlockNumber): void {
  blockId.bi_hi = blockNumber >>> 16 & 0xffff;
  blockId.bi_lo = (blockNumber & 0xffff) & 0xffff;
}

/**
 * BlockIdGetBlockNumber
 *   Retrieve the block number from a block identifier.
 */
export function BlockIdGetBlockNumber(blockId: BlockIdData): BlockNumber {
  return ((blockId.bi_hi << 16) >>> 0 | blockId.bi_lo) >>> 0;
}

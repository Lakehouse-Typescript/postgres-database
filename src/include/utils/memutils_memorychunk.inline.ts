import { MEMORYCHUNK_BLOCKOFFSET_BASEBIT, MEMORYCHUNK_EXTERNAL_BASEBIT, MEMORYCHUNK_MAGIC, MEMORYCHUNK_VALUE_BASEBIT } from './memutils_memorychunk.ts';
import { rawOf, toBytes } from '../../runtime/c.ts';
import type { MemoryContextMethodID } from './memutils_internal.ts';
import type { MemoryChunk } from './memutils_memorychunk.ts';

/**
 * MemoryChunkSetHdrMask
 *   Store the given 'block', 'chunk_size' and 'methodid' in the given
 *   MemoryChunk.
 *
 * The number of bytes between 'block' and 'chunk' must be <=
 * MEMORYCHUNK_MAX_BLOCKOFFSET.
 * 'value' must be <= MEMORYCHUNK_MAX_VALUE.
 * Both 'chunk' and 'block' must be MAXALIGNed pointers.
 */
export function MemoryChunkSetHdrMask(chunk: MemoryChunk, block: any, value: number, methodid: MemoryContextMethodID): void {
  const blockoffset: number = rawOf(chunk).$o - toBytes(block).$o;
  chunk.hdrmask = BigInt.asUintN(64, BigInt(blockoffset) << 34n) | BigInt.asUintN(64, BigInt(value) << 5n) | BigInt(methodid);
}

/**
 * MemoryChunkSetHdrMaskExternal
 *   Set 'chunk' as an externally managed chunk.  Here we only record the
 *   MemoryContextMethodID and set the external chunk bit.
 */
export function MemoryChunkSetHdrMaskExternal(chunk: MemoryChunk, methodid: MemoryContextMethodID): void {
  chunk.hdrmask = MEMORYCHUNK_MAGIC | BigInt.asUintN(64, 1n << 4n) | BigInt(methodid);
}

/**
 * MemoryChunkIsExternal
 *   Return true if 'chunk' is marked as external.
 */
export function MemoryChunkIsExternal(chunk: MemoryChunk): boolean {
  return (chunk.hdrmask & 16n) !== 0n;
}

/**
 * MemoryChunkGetValue
 *   For non-external chunks, returns the value field as it was set in
 *   MemoryChunkSetHdrMask.
 */
export function MemoryChunkGetValue(chunk: MemoryChunk): number {
  return Number(chunk.hdrmask >> 5n & 1073741823n);
}

/**
 * MemoryChunkGetBlock
 *   For non-external chunks, returns the pointer to the block as was set
 *   in MemoryChunkSetHdrMask.
 */
export function MemoryChunkGetBlock(chunk: MemoryChunk): any {
  return rawOf(chunk).$add(-Number(chunk.hdrmask >> 34n & 1073741822n));
}

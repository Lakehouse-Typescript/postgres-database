import { Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { ReadStream } from '../../backend/storage/aio/read_stream.ts';
import type { BlockNumber } from './block.ts';

export const READ_STREAM_MAINTENANCE = 1;
export const READ_STREAM_FULL = 4;
export const READ_STREAM_USE_BATCHING = 8;
export const READ_STREAM_SEQUENTIAL = 2;
export const READ_STREAM_DEFAULT = 0;
export type ReadStreamBlockNumberCB = (a0: ReadStream, a1: any, a2: any) => BlockNumber;

/** for block_range_read_stream_cb */
export class BlockRangeReadStreamPrivate extends Struct {
  current_blocknum: BlockNumber = 0;
  last_exclusive: BlockNumber = 0;
  $copy(s: any): void { this.current_blocknum = s.current_blocknum; this.last_exclusive = s.last_exclusive; }
  $clear(): void { this.current_blocknum = 0; this.last_exclusive = 0; }
  static at(p: BlockRangeReadStreamPrivate, i: number): BlockRangeReadStreamPrivate { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["current_blocknum", 0, "u32", 0], ["last_exclusive", 4, "u32", 0]];
}

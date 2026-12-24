import { Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { BufferAccessStrategyData } from '../../backend/storage/buffer/freelist.ts';
import type { BlockNumber } from '../storage/block.ts';
import type { Buffer } from '../storage/buf.ts';

/**
 * state for bulk inserts --- private to heapam.c and hio.c
 *
 * If current_buf isn't InvalidBuffer, then we are holding an extra pin
 * on that buffer.
 *
 * "typedef struct BulkInsertStateData *BulkInsertState" is in heapam.h
 */
export class BulkInsertStateData extends Struct {
  /** our BULKWRITE strategy object */
  strategy: BufferAccessStrategyData = null;
  /** current insertion target page */
  current_buf: Buffer = 0;
  next_free: BlockNumber = 0;
  last_free: BlockNumber = 0;
  already_extended_by: number = 0;
  $copy(s: any): void { this.strategy = s.strategy; this.current_buf = s.current_buf; this.next_free = s.next_free; this.last_free = s.last_free; this.already_extended_by = s.already_extended_by; }
  $clear(): void { this.strategy = null; this.current_buf = 0; this.next_free = 0; this.last_free = 0; this.already_extended_by = 0; }
  static at(p: BulkInsertStateData, i: number): BulkInsertStateData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["strategy", 0, "ptr", 0], ["current_buf", 8, "i32", 0], ["next_free", 12, "u32", 0], ["last_free", 16, "u32", 0], ["already_extended_by", 20, "u32", 0]];
}

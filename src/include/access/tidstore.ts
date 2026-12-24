import { Mem, Ptr, View, allocator, asView, getPtr, reserve, reserved, setPtr } from '../../runtime/c.ts';
import type { BlockNumber } from '../storage/block.ts';

/**
 * Result struct for TidStoreIterateNext.  This is copyable, but should be
 * treated as opaque.  Call TidStoreGetBlockOffsets() to obtain the offsets.
 */
export class TidStoreIterResult extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get blkno(): BlockNumber { return this.$m.getU32(this.$o); }
  set blkno(v: BlockNumber) { this.$m.setU32(this.$o, v); }
  get internal_page(): any { return getPtr(this.$m, this.$o + 8, null) as any; }
  set internal_page(v: any) { setPtr(this.$m, this.$o + 8, v); }
  static of(p: any): TidStoreIterResult { return p === null || p.constructor === TidStoreIterResult ? p : p.$m !== undefined ? new TidStoreIterResult(p.$m, p.$o) : asView(TidStoreIterResult, p); }
  static at(p: Ptr, i: number): TidStoreIterResult { return new TidStoreIterResult(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): TidStoreIterResult { return new TidStoreIterResult(p.$m, p.$o + n); }
  static alloc(n: number = 16): TidStoreIterResult { const o = reserve(n); return new TidStoreIterResult(reserved, o); }
  static palloc(n: number = 16): TidStoreIterResult { const o = allocator.take(allocator.current(), n); return new TidStoreIterResult(reserved, o); }
  static $size = 16;
}

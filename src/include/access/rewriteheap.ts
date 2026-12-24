import { ItemPointerData } from '../storage/itemptr.ts';
import { RelFileLocator } from '../storage/relfilelocator.ts';
import { Mem, Ptr, allocator, asView, bare, reserve, reserved } from '../../runtime/c.ts';

/** On-Disk data format for an individual logical rewrite mapping. */
export class LogicalRewriteMappingData extends bare(RelFileLocator) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get new_locator(): RelFileLocator { return new RelFileLocator(this.$m, this.$o + 12); }
  set new_locator(v: RelFileLocator) { this.new_locator.$set(v); }
  get old_tid(): ItemPointerData { return new ItemPointerData(this.$m, this.$o + 24); }
  set old_tid(v: ItemPointerData) { this.old_tid.$set(v); }
  get new_tid(): ItemPointerData { return new ItemPointerData(this.$m, this.$o + 30); }
  set new_tid(v: ItemPointerData) { this.new_tid.$set(v); }
  static of(p: any): LogicalRewriteMappingData { return p === null || p.constructor === LogicalRewriteMappingData ? p : p.$m !== undefined ? new LogicalRewriteMappingData(p.$m, p.$o) : asView(LogicalRewriteMappingData, p); }
  static at(p: Ptr, i: number): LogicalRewriteMappingData { return new LogicalRewriteMappingData(p.$m, p.$o + i * 36); }
  static from(p: Ptr, n: number): LogicalRewriteMappingData { return new LogicalRewriteMappingData(p.$m, p.$o + n); }
  static alloc(n: number = 36): LogicalRewriteMappingData { const o = reserve(n); return new LogicalRewriteMappingData(reserved, o); }
  static palloc(n: number = 36): LogicalRewriteMappingData { const o = allocator.take(allocator.current(), n); return new LogicalRewriteMappingData(reserved, o); }
  static $size = 36;
}

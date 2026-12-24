import { Layout, Mem, Ptr, Struct, View, allocator, asView, elemAt, getPtr, reserve, reserved, setPtr } from '../../runtime/c.ts';
import type { TBMPrivateIterator, TBMSharedIterator } from '../../backend/nodes/tidbitmap.ts';
import type { BlockNumber } from '../storage/block.ts';

export const TBM_MAX_TUPLES_PER_PAGE = 291;

/**
 * Callers with both private and shared implementations can use this unified
 * API.
 */
export class TBMIterator extends Struct {
  shared: boolean = false;
  i: TBMIterator_i = new TBMIterator_i();
  $copy(s: any): void { this.shared = s.shared; this.i.$set(s.i); }
  $clear(): void { this.shared = false; this.i.$zero(); }
  static at(p: TBMIterator, i: number): TBMIterator { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["shared", 0, "bool", 0], ["i", 8, "obj", 0, () => TBMIterator_i]];
}

export class TBMIterator_i extends Struct {
  private_iterator: TBMPrivateIterator = null;
  shared_iterator: TBMSharedIterator = null;
  $copy(s: any): void { this.private_iterator = s.private_iterator; this.shared_iterator = s.shared_iterator; }
  $clear(): void { this.private_iterator = null; this.shared_iterator = null; }
  static at(p: TBMIterator_i, i: number): TBMIterator_i { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["private_iterator", 0, "ptr", 0], ["shared_iterator", 0, "ptr", 0]];
}

/** Result structure for tbm_iterate */
export class TBMIterateResult extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** block number containing tuples */
  get blockno(): BlockNumber { return this.$m.getU32(this.$o); }
  set blockno(v: BlockNumber) { this.$m.setU32(this.$o, v); }
  get lossy(): boolean { return this.$m.getBool(this.$o + 4); }
  set lossy(v: boolean) { this.$m.setBool(this.$o + 4, v); }
  get recheck(): boolean { return this.$m.getBool(this.$o + 5); }
  set recheck(v: boolean) { this.$m.setBool(this.$o + 5, v); }
  get internal_page(): any { return getPtr(this.$m, this.$o + 8, null) as any; }
  set internal_page(v: any) { setPtr(this.$m, this.$o + 8, v); }
  static of(p: any): TBMIterateResult { return p === null || p.constructor === TBMIterateResult ? p : p.$m !== undefined ? new TBMIterateResult(p.$m, p.$o) : asView(TBMIterateResult, p); }
  static at(p: Ptr, i: number): TBMIterateResult { return new TBMIterateResult(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): TBMIterateResult { return new TBMIterateResult(p.$m, p.$o + n); }
  static alloc(n: number = 16): TBMIterateResult { const o = reserve(n); return new TBMIterateResult(reserved, o); }
  static palloc(n: number = 16): TBMIterateResult { const o = allocator.take(allocator.current(), n); return new TBMIterateResult(reserved, o); }
  static $size = 16;
}

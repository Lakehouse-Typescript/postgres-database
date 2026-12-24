import { Layout, Mem, Ptr, Struct, View, allocator, asView, elemAt, reserve, reserved } from '../../runtime/c.ts';
import type { BlockNumber } from '../storage/block.ts';

export const BRIN_DEFAULT_PAGES_PER_RANGE = 128;

/** Storage type for BRIN's reloptions */
export class BrinOptions extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** varlena header (do not touch directly!) */
  get vl_len_(): number { return this.$m.getI32(this.$o); }
  set vl_len_(v: number) { this.$m.setI32(this.$o, v); }
  get pagesPerRange(): BlockNumber { return this.$m.getU32(this.$o + 4); }
  set pagesPerRange(v: BlockNumber) { this.$m.setU32(this.$o + 4, v); }
  get autosummarize(): boolean { return this.$m.getBool(this.$o + 8); }
  set autosummarize(v: boolean) { this.$m.setBool(this.$o + 8, v); }
  static of(p: any): BrinOptions { return p === null || p.constructor === BrinOptions ? p : p.$m !== undefined ? new BrinOptions(p.$m, p.$o) : asView(BrinOptions, p); }
  static at(p: Ptr, i: number): BrinOptions { return new BrinOptions(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): BrinOptions { return new BrinOptions(p.$m, p.$o + n); }
  static alloc(n: number = 12): BrinOptions { const o = reserve(n); return new BrinOptions(reserved, o); }
  static palloc(n: number = 12): BrinOptions { const o = allocator.take(allocator.current(), n); return new BrinOptions(reserved, o); }
  static $size = 12;
}

/** BrinStatsData represents stats data for planner use */
export class BrinStatsData extends Struct {
  pagesPerRange: BlockNumber = 0;
  revmapNumPages: BlockNumber = 0;
  $copy(s: any): void { this.pagesPerRange = s.pagesPerRange; this.revmapNumPages = s.revmapNumPages; }
  $clear(): void { this.pagesPerRange = 0; this.revmapNumPages = 0; }
  static at(p: BrinStatsData, i: number): BrinStatsData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["pagesPerRange", 0, "u32", 0], ["revmapNumPages", 4, "u32", 0]];
}

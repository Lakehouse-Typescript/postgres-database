import { Layout, Mem, Ptr, Struct, View, allocator, asView, elemAt, reserve, reserved } from '../../runtime/c.ts';

export type qc_hash_func = (a0: any) => number;

/**
 * Normalization quick check entry for codepoint.  We use a bit field
 * here to save space.
 */
export class pg_unicode_normprops extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get codepoint(): number { return (this.$m.getU32(this.$o) >>> 0) & 2097151; }
  set codepoint(v: number) { this.$m.setU32(this.$o, (this.$m.getU32(this.$o) & 4292870144) | ((v & 2097151) << 0)); }
  /** really UnicodeNormalizationQC */
  get quickcheck(): number { return (this.$m.getU32(this.$o) << 7) >> 28; }
  set quickcheck(v: number) { this.$m.setU32(this.$o, (this.$m.getU32(this.$o) & 4263510015) | ((v & 15) << 21)); }
  static of(p: any): pg_unicode_normprops { return p === null || p.constructor === pg_unicode_normprops ? p : p.$m !== undefined ? new pg_unicode_normprops(p.$m, p.$o) : asView(pg_unicode_normprops, p); }
  static at(p: Ptr, i: number): pg_unicode_normprops { return new pg_unicode_normprops(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): pg_unicode_normprops { return new pg_unicode_normprops(p.$m, p.$o + n); }
  static alloc(n: number = 4): pg_unicode_normprops { const o = reserve(n); return new pg_unicode_normprops(reserved, o); }
  static palloc(n: number = 4): pg_unicode_normprops { const o = allocator.take(allocator.current(), n); return new pg_unicode_normprops(reserved, o); }
  static $size = 4;
}

/** Information for quick check lookup with perfect hash function */
export class pg_unicode_norminfo extends Struct {
  normprops: pg_unicode_normprops = null;
  hash: qc_hash_func = null;
  num_normprops: number = 0;
  $copy(s: any): void { this.normprops = s.normprops; this.hash = s.hash; this.num_normprops = s.num_normprops; }
  $clear(): void { this.normprops = null; this.hash = null; this.num_normprops = 0; }
  static at(p: pg_unicode_norminfo, i: number): pg_unicode_norminfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["normprops", 0, "ptr", 0], ["hash", 8, "ptr", 0], ["num_normprops", 16, "i32", 0]];
}

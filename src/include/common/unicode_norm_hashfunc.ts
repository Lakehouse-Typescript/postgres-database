import { Arr, Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { pg_unicode_decomposition } from './unicode_norm_table.ts';

export type cp_hash_func = (a0: any) => number;

/** Information for lookups with perfect hash functions */
export class pg_unicode_decompinfo extends Struct {
  decomps: pg_unicode_decomposition = null;
  hash: cp_hash_func = null;
  num_decomps: number = 0;
  $copy(s: any): void { this.decomps = s.decomps; this.hash = s.hash; this.num_decomps = s.num_decomps; }
  $clear(): void { this.decomps = null; this.hash = null; this.num_decomps = 0; }
  static at(p: pg_unicode_decompinfo, i: number): pg_unicode_decompinfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["decomps", 0, "ptr", 0], ["hash", 8, "ptr", 0], ["num_decomps", 16, "i32", 0]];
}

export class pg_unicode_recompinfo extends Struct {
  inverse_lookup: Arr<number> = null;
  hash: cp_hash_func = null;
  num_recomps: number = 0;
  $copy(s: any): void { this.inverse_lookup = s.inverse_lookup; this.hash = s.hash; this.num_recomps = s.num_recomps; }
  $clear(): void { this.inverse_lookup = null; this.hash = null; this.num_recomps = 0; }
  static at(p: pg_unicode_recompinfo, i: number): pg_unicode_recompinfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["inverse_lookup", 0, "ptr", 0], ["hash", 8, "ptr", 0], ["num_recomps", 16, "i32", 0]];
}

import { Layout, Struct, elemAt } from '../../runtime/c.ts';

/**
 * PGLZ_Strategy -
 *
 *   Some values that control the compression algorithm.
 *
 *   min_input_size    Minimum input data size to consider compression.
 *
 *   max_input_size    Maximum input data size to consider compression.
 *
 *   min_comp_rate    Minimum compression rate (0-99%) to require.
 *             Regardless of min_comp_rate, the output must be
 *             smaller than the input, else we don't store
 *             compressed.
 *
 *   first_success_by  Abandon compression if we find no compressible
 *             data within the first this-many bytes.
 *
 *   match_size_good    The initial GOOD match size when starting history
 *             lookup. When looking up the history to find a
 *             match that could be expressed as a tag, the
 *             algorithm does not always walk back entirely.
 *             A good match fast is usually better than the
 *             best possible one very late. For each iteration
 *             in the lookup, this value is lowered so the
 *             longer the lookup takes, the smaller matches
 *             are considered good.
 *
 *   match_size_drop    The percentage by which match_size_good is lowered
 *             after each history check. Allowed values are
 *             0 (no change until end) to 100 (only check
 *             latest history entry at all).
 */
export class PGLZ_Strategy extends Struct {
  min_input_size: number = 0;
  max_input_size: number = 0;
  min_comp_rate: number = 0;
  first_success_by: number = 0;
  match_size_good: number = 0;
  match_size_drop: number = 0;
  $copy(s: any): void { this.min_input_size = s.min_input_size; this.max_input_size = s.max_input_size; this.min_comp_rate = s.min_comp_rate; this.first_success_by = s.first_success_by; this.match_size_good = s.match_size_good; this.match_size_drop = s.match_size_drop; }
  $clear(): void { this.min_input_size = 0; this.max_input_size = 0; this.min_comp_rate = 0; this.first_success_by = 0; this.match_size_good = 0; this.match_size_drop = 0; }
  static at(p: PGLZ_Strategy, i: number): PGLZ_Strategy { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["min_input_size", 0, "i32", 0], ["max_input_size", 4, "i32", 0], ["min_comp_rate", 8, "i32", 0], ["first_success_by", 12, "i32", 0], ["match_size_good", 16, "i32", 0], ["match_size_drop", 20, "i32", 0]];
}

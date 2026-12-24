import { pg_prng_state } from '../common/pg_prng.ts';
import { Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { BlockNumber } from '../storage/block.ts';

/** Data structure for Algorithm S from Knuth 3.4.2 */
export class BlockSamplerData extends Struct {
  /** number of blocks, known in advance */
  N: BlockNumber = 0;
  /** desired sample size */
  n: number = 0;
  /** current block number */
  t: BlockNumber = 0;
  /** blocks selected so far */
  m: number = 0;
  /** random generator state */
  randstate: pg_prng_state = new pg_prng_state();
  $copy(s: any): void { this.N = s.N; this.n = s.n; this.t = s.t; this.m = s.m; this.randstate.$set(s.randstate); }
  $clear(): void { this.N = 0; this.n = 0; this.t = 0; this.m = 0; this.randstate.$zero(); }
  static at(p: BlockSamplerData, i: number): BlockSamplerData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["N", 0, "u32", 0], ["n", 4, "i32", 0], ["t", 8, "u32", 0], ["m", 12, "i32", 0], ["randstate", 16, "obj", 0, () => pg_prng_state]];
}

export class ReservoirStateData extends Struct {
  W: number = 0;
  /** random generator state */
  randstate: pg_prng_state = new pg_prng_state();
  $copy(s: any): void { this.W = s.W; this.randstate.$set(s.randstate); }
  $clear(): void { this.W = 0; this.randstate.$zero(); }
  static at(p: ReservoirStateData, i: number): ReservoirStateData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["W", 0, "f64", 0], ["randstate", 8, "obj", 0, () => pg_prng_state]];
}

import { Layout, Struct, elemAt } from '../../runtime/c.ts';

/**
 * State vector for PRNG generation.  Callers should treat this as an
 * opaque typedef, but we expose its definition to allow it to be
 * embedded in other structs.
 */
export class pg_prng_state extends Struct {
  s0: bigint = 0n;
  s1: bigint = 0n;
  $copy(s: any): void { this.s0 = s.s0; this.s1 = s.s1; }
  $clear(): void { this.s0 = 0n; this.s1 = 0n; }
  static at(p: pg_prng_state, i: number): pg_prng_state { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["s0", 0, "u64", 0], ["s1", 8, "u64", 0]];
}

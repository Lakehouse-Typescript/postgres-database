import { pg_prng_state } from '../common/pg_prng.ts';
import { Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { List } from '../nodes/pg_list.ts';

export const DEFAULT_GEQO_EFFORT = 5;
export const MIN_GEQO_EFFORT = 1;
export const MAX_GEQO_EFFORT = 10;
export const DEFAULT_GEQO_SELECTION_BIAS = 2;
export const MIN_GEQO_SELECTION_BIAS = 1.5;
export const MAX_GEQO_SELECTION_BIAS = 2;

/** Private state for a GEQO run --- accessible via GetGeqoPrivateData */
export class GeqoPrivateData extends Struct {
  /** the base relations we are joining */
  initial_rels: List = null;
  /** PRNG state */
  random_state: pg_prng_state = new pg_prng_state();
  $copy(s: any): void { this.initial_rels = s.initial_rels; this.random_state.$set(s.random_state); }
  $clear(): void { this.initial_rels = null; this.random_state.$zero(); }
  static at(p: GeqoPrivateData, i: number): GeqoPrivateData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["initial_rels", 0, "ptr", 0], ["random_state", 8, "obj", 0, () => pg_prng_state]];
}

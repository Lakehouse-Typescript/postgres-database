import { Arr, Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { Cost } from '../nodes/nodes.ts';

export type Gene = number;

/**
 * Fitness of a candidate join order.
 *
 * A tour for which no valid plan could be constructed is represented by
 * disabled_nodes = INT_MAX and cost = DBL_MAX.
 */
export class Fitness extends Struct {
  disabled_nodes: number = 0;
  cost: Cost = 0;
  $copy(s: any): void { this.disabled_nodes = s.disabled_nodes; this.cost = s.cost; }
  $clear(): void { this.disabled_nodes = 0; this.cost = 0; }
  static at(p: Fitness, i: number): Fitness { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["disabled_nodes", 0, "i32", 0], ["cost", 8, "f64", 0]];
}

export class Chromosome extends Struct {
  string: Arr<Gene> = null;
  worth: Fitness = new Fitness();
  $copy(s: any): void { this.string = s.string; this.worth.$set(s.worth); }
  $clear(): void { this.string = null; this.worth.$zero(); }
  static at(p: Chromosome, i: number): Chromosome { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["string", 0, "ptr", 0], ["worth", 8, "obj", 0, () => Fitness]];
}

export class Pool extends Struct {
  data: Chromosome = null;
  size: number = 0;
  string_length: number = 0;
  $copy(s: any): void { this.data = s.data; this.size = s.size; this.string_length = s.string_length; }
  $clear(): void { this.data = null; this.size = 0; this.string_length = 0; }
  static at(p: Pool, i: number): Pool { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["data", 0, "ptr", 0], ["size", 8, "i32", 0], ["string_length", 12, "i32", 0]];
}

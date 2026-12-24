import { Arr, Datum, Layout, Struct, elemAt } from '../../runtime/c.ts';

export type binaryheap_comparator = (a0: Datum, a1: Datum, a2: any) => number;

/**
 * binaryheap
 *
 *   bh_size      how many nodes are currently in "nodes"
 *   bh_space    how many nodes can be stored in "nodes"
 *   bh_has_heap_property  no unordered operations since last heap build
 *   bh_compare    comparison function to define the heap property
 *   bh_arg      user data for comparison function
 *   bh_nodes    variable-length array of "space" nodes
 */
export class binaryheap extends Struct {
  bh_size: number = 0;
  bh_space: number = 0;
  /** debugging cross-check */
  bh_has_heap_property: boolean = false;
  bh_compare: binaryheap_comparator = null;
  bh_arg: any = null;
  bh_nodes: Arr<Datum> = null;
  $copy(s: any): void { this.bh_size = s.bh_size; this.bh_space = s.bh_space; this.bh_has_heap_property = s.bh_has_heap_property; this.bh_compare = s.bh_compare; this.bh_arg = s.bh_arg; }
  $clear(): void { this.bh_size = 0; this.bh_space = 0; this.bh_has_heap_property = false; this.bh_compare = null; this.bh_arg = null; }
  static at(p: binaryheap, i: number): binaryheap { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["bh_size", 0, "i32", 0], ["bh_space", 4, "i32", 0], ["bh_has_heap_property", 8, "bool", 0], ["bh_compare", 16, "ptr", 0], ["bh_arg", 24, "ptr", 0], ["bh_nodes", 32, "datum[]", -1]];
}

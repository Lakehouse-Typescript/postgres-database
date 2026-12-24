import { Arr, Layout, Struct, elemAt, setArr, zeroArr } from '../../runtime/c.ts';
import type { Gene } from './geqo_gene.ts';

export class Edge extends Struct {
  /** list of edges */
  edge_list: Arr<Gene> = new Int32Array(4);
  total_edges: number = 0;
  unused_edges: number = 0;
  $copy(s: any): void { setArr(this.edge_list, s.edge_list, 4); this.total_edges = s.total_edges; this.unused_edges = s.unused_edges; }
  $clear(): void { zeroArr(this.edge_list, "i32", 4, null); this.total_edges = 0; this.unused_edges = 0; }
  static at(p: Edge, i: number): Edge { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["edge_list", 0, "i32[]", 4], ["total_edges", 16, "i32", 0], ["unused_edges", 20, "i32", 0]];
}

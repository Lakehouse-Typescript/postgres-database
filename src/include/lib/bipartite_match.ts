import { Arr, Layout, Struct, elemAt } from '../../runtime/c.ts';

/**
 * Given a bipartite graph consisting of nodes U numbered 1..nU, nodes V
 * numbered 1..nV, and an adjacency map of undirected edges in the form
 * adjacency[u] = [k, v1, v2, v3, ... vk], we wish to find a "maximum
 * cardinality matching", which is defined as follows: a matching is a subset
 * of the original edges such that no node has more than one edge, and a
 * matching has maximum cardinality if there exists no other matching with a
 * greater number of edges.
 *
 * This matching has various applications in graph theory, but the motivating
 * example here is Dilworth's theorem: a partially-ordered set can be divided
 * into the minimum number of chains (i.e. subsets X where x1 < x2 < x3 ...) by
 * a bipartite graph construction. This gives us a polynomial-time solution to
 * the problem of planning a collection of grouping sets with the provably
 * minimal number of sort operations.
 */
export class BipartiteMatchState extends Struct {
  /** size of U */
  u_size: number = 0;
  /** size of V */
  v_size: number = 0;
  /** adjacency[u] = [k, v1,v2,v3,...,vk] */
  adjacency: Arr<Arr<number>> = null;
  /** number of edges in matching */
  matching: number = 0;
  /** pair_uv[u] -> v */
  pair_uv: Arr<number> = null;
  /** pair_vu[v] -> u */
  pair_vu: Arr<number> = null;
  /** distance[u] */
  distance: Arr<number> = null;
  /** queue storage for breadth search */
  queue: Arr<number> = null;
  $copy(s: any): void { this.u_size = s.u_size; this.v_size = s.v_size; this.adjacency = s.adjacency; this.matching = s.matching; this.pair_uv = s.pair_uv; this.pair_vu = s.pair_vu; this.distance = s.distance; this.queue = s.queue; }
  $clear(): void { this.u_size = 0; this.v_size = 0; this.adjacency = null; this.matching = 0; this.pair_uv = null; this.pair_vu = null; this.distance = null; this.queue = null; }
  static at(p: BipartiteMatchState, i: number): BipartiteMatchState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["u_size", 0, "i32", 0], ["v_size", 4, "i32", 0], ["adjacency", 8, "ptr", 0], ["matching", 16, "i32", 0], ["pair_uv", 24, "ptr", 0], ["pair_vu", 32, "ptr", 0], ["distance", 40, "ptr", 0], ["queue", 48, "ptr", 0]];
}

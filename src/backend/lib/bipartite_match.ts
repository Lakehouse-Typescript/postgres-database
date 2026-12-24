// bipartite_match.c
//   Hopcroft-Karp maximum cardinality algorithm for bipartite graphs
//
// This implementation is based on pseudocode found at:
//
// https://en.wikipedia.org/w/index.php?title=Hopcroft%E2%80%93Karp_algorithm&oldid=593898016
//
// Copyright (c) 2015-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/lib/bipartite_match.c
import { BipartiteMatchState } from '../../include/lib/bipartite_match.ts';
import { SHRT_MAX } from '../../include/system.ts';
import { Arr, numbers, toInt16, typed } from '../../runtime/c.ts';
import { elog } from '../../runtime/error.ts';
import { pfree } from '../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import { check_stack_depth } from '../../runtime/sys.ts';

export const HK_INFINITY = 32767;

/** For error reports. */
const $c = 'bipartite_match.c';

// The distances computed in hk_breadth_search can easily be seen to never
// exceed u_size.  Since we restrict u_size to be less than SHRT_MAX, we
// can therefore use SHRT_MAX as the "infinity" distance needed as a marker.

/**
 * Given the size of U and V, where each is indexed 1..size, and an adjacency
 * list, perform the matching and return the resulting state.
 */
export function BipartiteMatch(u_size: number, v_size: number, adjacency: Arr<Arr<number>>): BipartiteMatchState {
  const state_: BipartiteMatchState = new BipartiteMatchState();
  if (u_size < 0 || u_size >= SHRT_MAX || v_size < 0 || v_size >= SHRT_MAX) {
    throw elog(21, $c, 45, 'BipartiteMatch')("invalid set size for BipartiteMatch");
  }
  state_.u_size = u_size;
  state_.v_size = v_size;
  state_.adjacency = adjacency;
  state_.matching = 0;
  state_.pair_uv = numbers(Int16Array, u_size + 1);
  state_.pair_vu = numbers(Int16Array, v_size + 1);
  state_.distance = numbers(Int16Array, u_size + 1);
  state_.queue = numbers(Int16Array, u_size + 2);
  while (hk_breadth_search(state_)) {
    let u: number = 0;
    for (u = 1; u <= u_size; u++) {
      if (state_.pair_uv[u] === 0) {
        if (hk_depth_search(state_, u)) {
          state_.matching++;
        }
      }
    }
    CHECK_FOR_INTERRUPTS(); // just in case
  }
  return state_;
}

/**
 * Free a state returned by BipartiteMatch, except for the original adjacency
 * list, which is owned by the caller. This only frees memory, so it's optional.
 */
export function BipartiteMatchFree(state_: BipartiteMatchState): void {
  // adjacency matrix is treated as owned by the caller
  pfree(typed(state_.pair_uv, "i16"));
  pfree(typed(state_.pair_vu, "i16"));
  pfree(typed(state_.distance, "i16"));
  pfree(typed(state_.queue, "i16"));
  pfree(state_);
}

/**
 * Perform the breadth-first search step of H-K matching.
 * Returns true if successful.
 */
export function hk_breadth_search(state_: BipartiteMatchState): boolean {
  const usize: number = state_.u_size;
  const queue: Arr<number> = state_.queue;
  const distance: Arr<number> = state_.distance;
  let qhead: number = 0; // we never enqueue any node more than once
  let qtail: number = 0; // so don't have to worry about wrapping
  let u: number = 0;
  distance[0] = HK_INFINITY;
  for (u = 1; u <= usize; u++) {
    if (state_.pair_uv[u] === 0) {
      distance[u] = 0;
      queue[qhead++] = toInt16(u);
    } else {
      distance[u] = HK_INFINITY;
    }
  }
  while (qtail < qhead) {
    u = queue[qtail++];
    if (distance[u] < distance[0]) {
      const u_adj: Arr<number> = state_.adjacency[u];
      let i: number = u_adj ? u_adj[0] : 0;
      for (; i > 0; i--) {
        const u_next: number = state_.pair_vu[u_adj[i]];
        if (distance[u_next] === HK_INFINITY) {
          distance[u_next] = toInt16(1 + distance[u]);
          queue[qhead++] = toInt16(u_next);
        }
      }
    }
  }
  return distance[0] !== HK_INFINITY;
}

/**
 * Perform the depth-first search step of H-K matching.
 * Returns true if successful.
 */
export function hk_depth_search(state_: BipartiteMatchState, u: number): boolean {
  const distance: Arr<number> = state_.distance;
  const pair_uv: Arr<number> = state_.pair_uv;
  const pair_vu: Arr<number> = state_.pair_vu;
  const u_adj: Arr<number> = state_.adjacency[u];
  let i: number = u_adj ? u_adj[0] : 0;
  let nextdist: number = 0;
  if (u === 0) {
    return true;
  }
  if (distance[u] === HK_INFINITY) {
    return false;
  }
  nextdist = toInt16(distance[u] + 1);
  check_stack_depth();
  for (; i > 0; i--) {
    const v: number = u_adj[i];
    if (distance[pair_vu[v]] === nextdist) {
      if (hk_depth_search(state_, pair_vu[v])) {
        pair_vu[v] = toInt16(u);
        pair_uv[u] = toInt16(v);
        return true;
      }
    }
  }
  distance[u] = HK_INFINITY;
  return false;
}

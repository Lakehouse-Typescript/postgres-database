// binaryheap.c
//   A simple binary heap implementation
//
// Portions Copyright (c) 2012-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/common/binaryheap.c
import { binaryheap } from '../include/lib/binaryheap.ts';
import { Datum, allocSome } from '../runtime/c.ts';
import { elog } from '../runtime/error.ts';
import { pfree } from '../runtime/memory.ts';
import type { binaryheap_comparator } from '../include/lib/binaryheap.ts';

/** For error reports. */
const $c = 'binaryheap.c';

/**
 * binaryheap_allocate
 *
 * Returns a pointer to a newly-allocated heap that has the capacity to
 * store the given number of nodes, with the heap property defined by
 * the given comparator function, which will be invoked with the additional
 * argument specified by 'arg'.
 */
export function binaryheap_allocate(capacity: number, compare: binaryheap_comparator, arg: any): binaryheap {
  let sz: number = 0;
  let heap: binaryheap = null;
  sz = 32 /* bh_nodes */ + 8 * capacity | 0;
  heap = allocSome(binaryheap, sz);
  heap.bh_space = capacity;
  heap.bh_compare = compare;
  heap.bh_arg = arg;
  heap.bh_size = 0;
  heap.bh_has_heap_property = true;
  return heap;
}

/**
 * binaryheap_reset
 *
 * Resets the heap to an empty state, losing its data content but not the
 * parameters passed at allocation.
 */
export function binaryheap_reset(heap: binaryheap): void {
  heap.bh_size = 0;
  heap.bh_has_heap_property = true;
}

/**
 * binaryheap_free
 *
 * Releases memory used by the given binaryheap.
 */
export function binaryheap_free(heap: binaryheap): void {
  pfree(heap);
}

/**
 * These utility functions return the offset of the left child, right
 * child, and parent of the node at the given index, respectively.
 *
 * The heap is represented as an array of nodes, with the root node
 * stored at index 0. The left child of node i is at index 2*i+1, and
 * the right child at 2*i+2. The parent of node i is at index (i-1)/2.
 */
export function left_offset(i: number): number {
  return 2 * i + 1;
}

export function right_offset(i: number): number {
  return 2 * i + 2;
}

export function parent_offset(i: number): number {
  return Math.trunc((i - 1) / 2);
}

/**
 * binaryheap_add_unordered
 *
 * Adds the given datum to the end of the heap's list of nodes in O(1) without
 * preserving the heap property. This is a convenience to add elements quickly
 * to a new heap. To obtain a valid heap, one must call binaryheap_build()
 * afterwards.
 */
export function binaryheap_add_unordered(heap: binaryheap, d: Datum): void {
  if (heap.bh_size >= heap.bh_space) {
    throw elog(21, $c, 121, 'binaryheap_add_unordered')("out of binary heap slots");
  }
  heap.bh_has_heap_property = false;
  heap.bh_nodes[heap.bh_size] = d;
  heap.bh_size++;
}

/**
 * binaryheap_build
 *
 * Assembles a valid heap in O(n) from the nodes added by
 * binaryheap_add_unordered(). Not needed otherwise.
 */
export function binaryheap_build(heap: binaryheap): void {
  let i: number = 0;
  for (i = parent_offset(heap.bh_size - 1); i >= 0; i--) {
    sift_down(heap, i);
  }
  heap.bh_has_heap_property = true;
}

/**
 * binaryheap_add
 *
 * Adds the given datum to the heap in O(log n) time, while preserving
 * the heap property.
 */
export function binaryheap_add(heap: binaryheap, d: Datum): void {
  if (heap.bh_size >= heap.bh_space) {
    throw elog(21, $c, 159, 'binaryheap_add')("out of binary heap slots");
  }
  heap.bh_nodes[heap.bh_size] = d;
  heap.bh_size++;
  sift_up(heap, heap.bh_size - 1);
}

/**
 * binaryheap_first
 *
 * Returns a pointer to the first (root, topmost) node in the heap
 * without modifying the heap. The caller must ensure that this
 * routine is not used on an empty heap. Always O(1).
 */
export function binaryheap_first(heap: binaryheap): Datum {
  return heap.bh_nodes[0];
}

/**
 * binaryheap_remove_first
 *
 * Removes the first (root, topmost) node in the heap and returns a
 * pointer to it after rebalancing the heap. The caller must ensure
 * that this routine is not used on an empty heap. O(log n) worst
 * case.
 */
export function binaryheap_remove_first(heap: binaryheap): Datum {
  let result: Datum = 0;
  // extract the root node, which will be the result
  result = heap.bh_nodes[0];
  // easy if heap contains one element
  if (heap.bh_size === 1) {
    heap.bh_size--;
    return result;
  }
  // Remove the last node, placing it in the vacated root entry, and sift
  // the new root node down to its correct position.
  heap.bh_nodes[0] = heap.bh_nodes[--heap.bh_size];
  sift_down(heap, 0);
  return result;
}

/**
 * binaryheap_remove_node
 *
 * Removes the nth (zero based) node from the heap.  The caller must ensure
 * that there are at least (n + 1) nodes in the heap.  O(log n) worst case.
 */
export function binaryheap_remove_node(heap: binaryheap, n: number): void {
  let cmp: number = 0;
  // compare last node to the one that is being removed
  cmp = heap.bh_compare(heap.bh_nodes[--heap.bh_size], heap.bh_nodes[n], heap.bh_arg);
  // remove the last node, placing it in the vacated entry
  heap.bh_nodes[n] = heap.bh_nodes[heap.bh_size];
  // sift as needed to preserve the heap property
  if (cmp > 0) {
    sift_up(heap, n);
  } else if (cmp < 0) {
    sift_down(heap, n);
  }
}

/**
 * binaryheap_replace_first
 *
 * Replace the topmost element of a non-empty heap, preserving the heap
 * property.  O(1) in the best case, or O(log n) if it must fall back to
 * sifting the new node down.
 */
export function binaryheap_replace_first(heap: binaryheap, d: Datum): void {
  heap.bh_nodes[0] = d;
  if (heap.bh_size > 1) {
    sift_down(heap, 0);
  }
}

/**
 * Sift a node up to the highest position it can hold according to the
 * comparator.
 */
export function sift_up(heap: binaryheap, node_off: number): void {
  const node_val: Datum = heap.bh_nodes[node_off];
  // Within the loop, the node_off'th array entry is a "hole" that
  // notionally holds node_val, but we don't actually store node_val there
  // till the end, saving some unnecessary data copying steps.
  while (node_off !== 0) {
    let cmp: number = 0;
    let parent_off: number = 0;
    let parent_val: Datum = 0;
    // If this node is smaller than its parent, the heap condition is
    // satisfied, and we're done.
    parent_off = parent_offset(node_off);
    parent_val = heap.bh_nodes[parent_off];
    cmp = heap.bh_compare(node_val, parent_val, heap.bh_arg);
    if (cmp <= 0) {
      break;
    }
    // Otherwise, swap the parent value with the hole, and go on to check
    // the node's new parent.
    heap.bh_nodes[node_off] = parent_val;
    node_off = parent_off;
  }
  // Re-fill the hole
  heap.bh_nodes[node_off] = node_val;
}

/**
 * Sift a node down from its current position to satisfy the heap
 * property.
 */
export function sift_down(heap: binaryheap, node_off: number): void {
  const node_val: Datum = heap.bh_nodes[node_off];
  // Within the loop, the node_off'th array entry is a "hole" that
  // notionally holds node_val, but we don't actually store node_val there
  // till the end, saving some unnecessary data copying steps.
  while (true) {
    const left_off: number = left_offset(node_off);
    const right_off: number = right_offset(node_off);
    let swap_off: number = left_off;
    // Is the right child larger than the left child?
    if (right_off < heap.bh_size && heap.bh_compare(heap.bh_nodes[left_off], heap.bh_nodes[right_off], heap.bh_arg) < 0) {
      swap_off = right_off;
    }
    // If no children or parent is >= the larger child, heap condition is
    // satisfied, and we're done.
    if (left_off >= heap.bh_size || heap.bh_compare(node_val, heap.bh_nodes[swap_off], heap.bh_arg) >= 0) {
      break;
    }
    // Otherwise, swap the hole with the child that violates the heap
    // property; then go on to check its children.
    heap.bh_nodes[node_off] = heap.bh_nodes[swap_off];
    node_off = swap_off;
  }
  // Re-fill the hole
  heap.bh_nodes[node_off] = node_val;
}

// pairingheap.c
//   A Pairing Heap implementation
//
// A pairing heap is a data structure that's useful for implementing
// priority queues. It is simple to implement, and provides amortized O(1)
// insert and find-min operations, and amortized O(log n) delete-min.
//
// The pairing heap was first described in this paper:
//
// Michael L. Fredman, Robert Sedgewick, Daniel D. Sleator, and Robert E.
//  Tarjan. 1986.
// The pairing heap: a new form of self-adjusting heap.
// Algorithmica 1, 1 (January 1986), pages 111-129. DOI: 10.1007/BF01840439
//
// Portions Copyright (c) 2012-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/lib/pairingheap.c
import { pairingheap } from '../../include/lib/pairingheap.ts';
import { Arr, samePtr } from '../../runtime/c.ts';
import { pfree } from '../../runtime/memory.ts';
import type { pairingheap_comparator, pairingheap_node } from '../../include/lib/pairingheap.ts';

/**
 * pairingheap_allocate
 *
 * Returns a pointer to a newly-allocated heap, with the heap property defined
 * by the given comparator function, which will be invoked with the additional
 * argument specified by 'arg'.
 */
export function pairingheap_allocate(compare: pairingheap_comparator, arg: any): pairingheap {
  let heap: pairingheap = null;
  heap = new pairingheap();
  pairingheap_initialize(heap, compare, arg);
  return heap;
}

/**
 * pairingheap_initialize
 *
 * Same as pairingheap_allocate(), but initializes the pairing heap in-place
 * rather than allocating a new chunk of memory.  Useful to store the pairing
 * heap in a shared memory.
 */
export function pairingheap_initialize(heap: pairingheap, compare: pairingheap_comparator, arg: any): void {
  heap.ph_compare = compare;
  heap.ph_arg = arg;
  heap.ph_root = null;
}

/**
 * pairingheap_free
 *
 * Releases memory used by the given pairingheap.
 *
 * Note: The nodes in the heap are not freed!
 */
export function pairingheap_free(heap: pairingheap): void {
  pfree(heap);
}

/**
 * A helper function to merge two subheaps into one.
 *
 * The subheap with smaller value is put as a child of the other one (assuming
 * a max-heap).
 *
 * The next_sibling and prev_or_parent pointers of the input nodes are
 * ignored. On return, the returned node's next_sibling and prev_or_parent
 * pointers are garbage.
 */
export function merge(heap: pairingheap, a: pairingheap_node, b: pairingheap_node): pairingheap_node {
  if (a === null) {
    return b;
  }
  if (b === null) {
    return a;
  }
  // swap 'a' and 'b' so that 'a' is the one with larger value
  if (heap.ph_compare(a, b, heap.ph_arg) < 0) {
    let tmp: pairingheap_node = null;
    tmp = a;
    a = b;
    b = tmp;
  }
  // and put 'b' as a child of 'a'
  if (a.first_child) {
    a.first_child.prev_or_parent = b;
  }
  b.prev_or_parent = a;
  b.next_sibling = a.first_child;
  a.first_child = b;
  return a;
}

/**
 * pairingheap_add
 *
 * Adds the given node to the heap in O(1) time.
 */
export function pairingheap_add(heap: pairingheap, node: pairingheap_node): void {
  node.first_child = null;
  // Link the new node as a new tree
  heap.ph_root = merge(heap, heap.ph_root, node);
  heap.ph_root.prev_or_parent = null;
  heap.ph_root.next_sibling = null;
}

/**
 * pairingheap_first
 *
 * Returns a pointer to the first (root, topmost) node in the heap without
 * modifying the heap. The caller must ensure that this routine is not used on
 * an empty heap. Always O(1).
 */
export function pairingheap_first(heap: pairingheap): pairingheap_node {
  return heap.ph_root;
}

/**
 * pairingheap_remove_first
 *
 * Removes the first (root, topmost) node in the heap and returns a pointer to
 * it after rebalancing the heap. The caller must ensure that this routine is
 * not used on an empty heap. O(log n) amortized.
 */
export function pairingheap_remove_first(heap: pairingheap): pairingheap_node {
  let result: pairingheap_node = null;
  let children: pairingheap_node = null;
  // Remove the root, and form a new heap of its children.
  result = heap.ph_root;
  children = result.first_child;
  heap.ph_root = merge_children(heap, children);
  if (heap.ph_root) {
    heap.ph_root.prev_or_parent = null;
    heap.ph_root.next_sibling = null;
  }
  return result;
}

/** Remove 'node' from the heap. O(log n) amortized. */
export function pairingheap_remove(heap: pairingheap, node: pairingheap_node): void {
  let children: pairingheap_node = null;
  let replacement: pairingheap_node = null;
  let next_sibling: pairingheap_node = null;
  let prev_ptr: Arr<pairingheap_node> = null;
  // If the removed node happens to be the root node, do it with
  // pairingheap_remove_first().
  if (samePtr(node, heap.ph_root)) {
    pairingheap_remove_first(heap);
    return;
  }
  // Before we modify anything, remember the removed node's first_child and
  // next_sibling pointers.
  children = node.first_child;
  next_sibling = node.next_sibling;
  // Also find the pointer to the removed node in its previous sibling, or
  // if this is the first child of its parent, in its parent.
  if (samePtr(node.prev_or_parent.first_child, node)) {
    prev_ptr = node.prev_or_parent.first_child$;
  } else {
    prev_ptr = node.prev_or_parent.next_sibling$;
  }
  // If this node has children, make a new subheap of the children and link
  // the subheap in place of the removed node. Otherwise just unlink this
  // node.
  if (children) {
    replacement = merge_children(heap, children);
    replacement.prev_or_parent = node.prev_or_parent;
    replacement.next_sibling = node.next_sibling;
    prev_ptr[0] = replacement;
    if (next_sibling) {
      next_sibling.prev_or_parent = replacement;
    }
  } else {
    prev_ptr[0] = next_sibling;
    if (next_sibling) {
      next_sibling.prev_or_parent = node.prev_or_parent;
    }
  }
}

/**
 * Merge a list of subheaps into a single heap.
 *
 * This implements the basic two-pass merging strategy, first forming pairs
 * from left to right, and then merging the pairs.
 */
export function merge_children(heap: pairingheap, children: pairingheap_node): pairingheap_node {
  let curr: pairingheap_node = null;
  let next: pairingheap_node = null;
  let pairs: pairingheap_node = null;
  let newroot: pairingheap_node = null;
  if (children === null || children.next_sibling === null) {
    return children;
  }
  // Walk the subheaps from left to right, merging in pairs
  next = children;
  pairs = null;
  for (;;) {
    curr = next;
    if (curr === null) {
      break;
    }
    if (curr.next_sibling === null) {
      // last odd node at the end of list
      curr.next_sibling = pairs;
      pairs = curr;
      break;
    }
    next = curr.next_sibling.next_sibling;
    // merge this and the next subheap, and add to 'pairs' list.
    curr = merge(heap, curr, curr.next_sibling);
    curr.next_sibling = pairs;
    pairs = curr;
  }
  // Merge all the pairs together to form a single heap.
  newroot = pairs;
  next = pairs.next_sibling;
  while (next) {
    curr = next;
    next = curr.next_sibling;
    newroot = merge(heap, newroot, curr);
  }
  return newroot;
}

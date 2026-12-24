import { rawOf, samePtr } from '../../runtime/c.ts';
import type { dclist_head, dlist_head, dlist_node, slist_head, slist_mutable_iter, slist_node } from './ilist.ts';

/**
 * Initialize a doubly linked list.
 * Previous state will be thrown away without any cleanup.
 */
export function dlist_init(head: dlist_head): void {
  head.next = head.prev = head;
}

/**
 * Initialize a doubly linked list element.
 *
 * This is only needed when dlist_node_is_detached() may be needed.
 */
export function dlist_node_init(node: dlist_node): void {
  node.next = node.prev = null;
}

/**
 * Is the list empty?
 *
 * An empty list has either its first 'next' pointer set to NULL, or to itself.
 */
export function dlist_is_empty(head: dlist_head): boolean {
  return head.next === null || samePtr(head.next, head);
}

/** Insert a node at the beginning of the list. */
export function dlist_push_head(head: dlist_head, node: dlist_node): void {
  if (head.next === null) {
    dlist_init(head);
  }
  node.next = head.next;
  node.prev = head;
  node.next.prev = node;
  head.next = node;
}

/** Insert a node at the end of the list. */
export function dlist_push_tail(head: dlist_head, node: dlist_node): void {
  if (head.next === null) {
    dlist_init(head);
  }
  node.next = head;
  node.prev = head.prev;
  node.prev.next = node;
  head.prev = node;
}

/** Insert a node after another *in the same list* */
export function dlist_insert_after(after: dlist_node, node: dlist_node): void {
  node.prev = after;
  node.next = after.next;
  after.next = node;
  node.next.prev = node;
}

/** Insert a node before another *in the same list* */
export function dlist_insert_before(before: dlist_node, node: dlist_node): void {
  node.prev = before.prev;
  node.next = before;
  before.prev = node;
  node.prev.next = node;
}

/** Delete 'node' from its list (it must be in one). */
export function dlist_delete(node: dlist_node): void {
  node.prev.next = node.next;
  node.next.prev = node.prev;
}

/**
 * Like dlist_delete(), but also sets next/prev to NULL to signal not being in
 * a list.
 */
export function dlist_delete_thoroughly(node: dlist_node): void {
  node.prev.next = node.next;
  node.next.prev = node.prev;
  node.next = null;
  node.prev = null;
}

/**
 * Same as dlist_delete, but performs checks in ILIST_DEBUG builds to ensure
 * that 'node' belongs to 'head'.
 */
export function dlist_delete_from(head: dlist_head, node: dlist_node): void {
  dlist_delete(node);
}

/**
 * Like dlist_delete_from, but also sets next/prev to NULL to signal not
 * being in a list.
 */
export function dlist_delete_from_thoroughly(head: dlist_head, node: dlist_node): void {
  dlist_delete_thoroughly(node);
}

/** Remove and return the first node from a list (there must be one). */
export function dlist_pop_head_node(head: dlist_head): dlist_node {
  let node: dlist_node = null;
  node = head.next;
  dlist_delete(node);
  return node;
}

/**
 * Move element from its current position in the list to the head position in
 * the same list.
 *
 * Undefined behaviour if 'node' is not already part of the list.
 */
export function dlist_move_head(head: dlist_head, node: dlist_node): void {
  if (samePtr(head.next, node)) {
    return;
  }
  dlist_delete(node);
  dlist_push_head(head, node);
}

/**
 * Move element from its current position in the list to the tail position in
 * the same list.
 *
 * Undefined behaviour if 'node' is not already part of the list.
 */
export function dlist_move_tail(head: dlist_head, node: dlist_node): void {
  if (samePtr(head.prev, node)) {
    return;
  }
  dlist_delete(node);
  dlist_push_tail(head, node);
}

/**
 * Check whether 'node' has a following node.
 * Caution: unreliable if 'node' is not in the list.
 */
export function dlist_has_next(head: dlist_head, node: dlist_node): boolean {
  return !samePtr(node.next, head);
}

/**
 * Check whether 'node' has a preceding node.
 * Caution: unreliable if 'node' is not in the list.
 */
export function dlist_has_prev(head: dlist_head, node: dlist_node): boolean {
  return !samePtr(node.prev, head);
}

/**
 * Check if node is detached. A node is only detached if it either has been
 * initialized with dlist_node_init(), or deleted with
 * dlist_delete_thoroughly() / dlist_delete_from_thoroughly() /
 * dclist_delete_from_thoroughly().
 */
export function dlist_node_is_detached(node: dlist_node): boolean {
  return node.next === null;
}

/** Return the next node in the list (there must be one). */
export function dlist_next_node(head: dlist_head, node: dlist_node): dlist_node {
  return node.next;
}

/** Return previous node in the list (there must be one). */
export function dlist_prev_node(head: dlist_head, node: dlist_node): dlist_node {
  return node.prev;
}

/** internal support function to get address of head element's struct */
export function dlist_head_element_off(head: dlist_head, off: number): any {
  return off === 0 ? head.next : rawOf(head.next).$add(-off);
}

/** Return the first node in the list (there must be one). */
export function dlist_head_node(head: dlist_head): dlist_node {
  return dlist_head_element_off(head, 0);
}

/** internal support function to get address of tail element's struct */
export function dlist_tail_element_off(head: dlist_head, off: number): any {
  return off === 0 ? head.prev : rawOf(head.prev).$add(-off);
}

/** Return the last node in the list (there must be one). */
export function dlist_tail_node(head: dlist_head): dlist_node {
  return dlist_tail_element_off(head, 0);
}

/**
 * dclist_init
 *   Initialize a doubly linked count list.
 *
 * Previous state will be thrown away without any cleanup.
 */
export function dclist_init(head: dclist_head): void {
  dlist_init(head);
  head.count = 0;
}

/**
 * dclist_is_empty
 *   Returns true if the list is empty, otherwise false.
 */
export function dclist_is_empty(head: dclist_head): boolean {
  return head.count === 0;
}

/**
 * dclist_push_head
 *   Insert a node at the beginning of the list.
 */
export function dclist_push_head(head: dclist_head, node: dlist_node): void {
  if (head.next === null) {
    dclist_init(head);
  }
  dlist_push_head(head, node);
  head.count = (head.count + 1) >>> 0;
}

/**
 * dclist_push_tail
 *   Insert a node at the end of the list.
 */
export function dclist_push_tail(head: dclist_head, node: dlist_node): void {
  if (head.next === null) {
    dclist_init(head);
  }
  dlist_push_tail(head, node);
  head.count = (head.count + 1) >>> 0;
}

/**
 * dclist_insert_before
 *   Insert a node before another *in the same list*
 *
 * Caution: 'before' must be a member of 'head'.
 */
export function dclist_insert_before(head: dclist_head, before: dlist_node, node: dlist_node): void {
  dlist_insert_before(before, node);
  head.count = (head.count + 1) >>> 0;
}

/**
 * dclist_delete_from
 *   Deletes 'node' from 'head'.
 *
 * Caution: 'node' must be a member of 'head'.
 */
export function dclist_delete_from(head: dclist_head, node: dlist_node): void {
  dlist_delete_from(head, node);
  head.count = (head.count - 1) >>> 0;
}

/**
 * Like dclist_delete_from(), but also sets next/prev to NULL to signal not
 * being in a list.
 */
export function dclist_delete_from_thoroughly(head: dclist_head, node: dlist_node): void {
  dlist_delete_from_thoroughly(head, node);
  head.count = (head.count - 1) >>> 0;
}

/**
 * dclist_pop_head_node
 *   Remove and return the first node from a list (there must be one).
 */
export function dclist_pop_head_node(head: dclist_head): dlist_node {
  let node: dlist_node = null;
  node = dlist_pop_head_node(head);
  head.count = (head.count - 1) >>> 0;
  return node;
}

/**
 * dclist_move_head
 *   Move 'node' from its current position in the list to the head position
 *   in 'head'.
 *
 * Caution: 'node' must be a member of 'head'.
 */
export function dclist_move_head(head: dclist_head, node: dlist_node): void {
  dlist_move_head(head, node);
}

/** Return the last node in the list (there must be one). */
export function dclist_tail_node(head: dclist_head): dlist_node {
  return dlist_tail_element_off(head, 0);
}

/**
 * dclist_count
 *   Returns the stored number of entries in 'head'
 */
export function dclist_count(head: dclist_head): number {
  return head.count;
}

/**
 * Initialize a singly linked list.
 * Previous state will be thrown away without any cleanup.
 */
export function slist_init(head: slist_head): void {
  head.next = null;
}

/** Is the list empty? */
export function slist_is_empty(head: slist_head): boolean {
  return head.next === null;
}

/** Insert a node at the beginning of the list. */
export function slist_push_head(head: slist_head, node: slist_node): void {
  node.next = head.next;
  head.next = node;
}

/** Remove and return the first node from a list (there must be one). */
export function slist_pop_head_node(head: slist_head): slist_node {
  let node: slist_node = null;
  node = head.next;
  head.next = node.next;
  return node;
}

/**
 * Delete the list element the iterator currently points to.
 *
 * Caution: this modifies iter->cur, so don't use that again in the current
 * loop iteration.
 */
export function slist_delete_current(iter: slist_mutable_iter): void {
  iter.prev.next = iter.next;
  iter.cur = iter.prev;
}

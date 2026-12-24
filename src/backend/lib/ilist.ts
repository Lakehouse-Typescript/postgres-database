// ilist.c
//   support for integrated/inline doubly- and singly- linked lists
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/lib/ilist.c
//
// NOTES
//   This file only contains functions that are too big to be considered
//   for inlining.  See ilist.h for most of the goodies.
import { samePtr } from '../../runtime/c.ts';
import type { slist_head, slist_node } from '../../include/lib/ilist.ts';

/**
 * Delete 'node' from list.
 *
 * It is not allowed to delete a 'node' which is not in the list 'head'
 *
 * Caution: this is O(n); consider using slist_delete_current() instead.
 */
export function slist_delete(head: slist_head, node: slist_node): void {
  let last: slist_node = head;
  let cur: slist_node = null;
  const found: boolean = false;
  while ((cur = last.next) !== null) {
    if (samePtr(cur, node)) {
      last.next = cur.next;
      break;
    }
    last = cur;
  }
}

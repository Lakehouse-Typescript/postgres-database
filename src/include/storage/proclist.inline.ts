import { ProcGlobal } from '../../backend/storage/lmgr/proc.ts';
import { PGPROC } from './proc.ts';
import { proclist_node } from './proclist_types.ts';
import { Ptr } from '../../runtime/c.ts';
import type { proclist_head } from './proclist_types.ts';

/** Initialize a proclist. */
export function proclist_init(list: proclist_head): void {
  list.head = list.tail = -1;
}

/** Is the list empty? */
export function proclist_is_empty(list: proclist_head): boolean {
  return list.head === -1;
}

/**
 * Get a pointer to a proclist_node inside a given PGPROC, given a procno and
 * the proclist_node field's offset within struct PGPROC.
 */
export function proclist_node_get(procno: number, node_offset: number): proclist_node {
  const entry: Ptr = PGPROC.at(ProcGlobal.allProcs, procno);
  return proclist_node.from(entry, node_offset);
}

/** Insert a process at the beginning of a list. */
export function proclist_push_head_offset(list: proclist_head, procno: number, node_offset: number): void {
  const node: proclist_node = proclist_node_get(procno, node_offset);
  if (list.head === -1) {
    node.next = node.prev = -1;
    list.head = list.tail = procno;
  } else {
    node.next = list.head;
    proclist_node_get(node.next, node_offset).prev = procno;
    node.prev = -1;
    list.head = procno;
  }
}

/** Insert a process at the end of a list. */
export function proclist_push_tail_offset(list: proclist_head, procno: number, node_offset: number): void {
  const node: proclist_node = proclist_node_get(procno, node_offset);
  if (list.tail === -1) {
    node.next = node.prev = -1;
    list.head = list.tail = procno;
  } else {
    node.prev = list.tail;
    proclist_node_get(node.prev, node_offset).next = procno;
    node.next = -1;
    list.tail = procno;
  }
}

/** Delete a process from a list --- it must be in the list! */
export function proclist_delete_offset(list: proclist_head, procno: number, node_offset: number): void {
  const node: proclist_node = proclist_node_get(procno, node_offset);
  if (node.prev === -1) {
    list.head = node.next;
  } else {
    proclist_node_get(node.prev, node_offset).next = node.next;
  }
  if (node.next === -1) {
    list.tail = node.prev;
  } else {
    proclist_node_get(node.next, node_offset).prev = node.prev;
  }
  node.next = node.prev = 0;
}

/**
 * Check if a process is currently in a list.  It must be known that the
 * process is not in any _other_ proclist that uses the same proclist_node,
 * so that the only possibilities are that it is in this list or none.
 */
export function proclist_contains_offset(list: proclist_head, procno: number, node_offset: number): boolean {
  const node: proclist_node = proclist_node_get(procno, node_offset);
  if (node.prev === 0 && node.next === 0) {
    return false;
  }
  return true;
}

/** Remove and return the first process from a list (there must be one). */
export function proclist_pop_head_node_offset(list: proclist_head, node_offset: number): PGPROC {
  let proc: PGPROC = null;
  proc = PGPROC.at(ProcGlobal.allProcs, list.head);
  proclist_delete_offset(list, list.head, node_offset);
  return proc;
}

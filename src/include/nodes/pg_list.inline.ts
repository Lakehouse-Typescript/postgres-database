import { ListCell } from './pg_list.ts';
import { indexOf, ptrOrder } from '../../runtime/c.ts';
import type { ForBothCellState, ForEachState, List } from './pg_list.ts';
import type { Oid } from '../postgres_ext.ts';

/** Fetch address of list's first cell; NULL if empty list */
export function list_head(l: List): ListCell {
  return l ? l.elements : null;
}

/** Fetch address of list's second cell, if it has one, else NULL */
export function list_second_cell(l: List): ListCell {
  if (l !== null && l.length >= 2) {
    return ListCell.at(l.elements, 1);
  } else {
    return null;
  }
}

/** Fetch list's length */
export function list_length(l: List): number {
  return l ? l.length : 0;
}

export function list_make_ptr_cell(v: any): ListCell {
  const c = new ListCell();
  c.ptr_value = v;
  return c;
}

export function list_make_int_cell(v: number): ListCell {
  const c = new ListCell();
  c.int_value = v;
  return c;
}

export function list_make_oid_cell(v: Oid): ListCell {
  const c = new ListCell();
  c.oid_value = v;
  return c;
}

/**
 * Locate the n'th cell (counting from 0) of the list.
 * It is an assertion failure if there is no such cell.
 */
export function list_nth_cell(list: List, n: number): ListCell {
  return ListCell.at(list.elements, n);
}

/** Return the last cell in a non-NIL List. */
export function list_last_cell(list: List): ListCell {
  return ListCell.at(list.elements, list.length - 1);
}

/**
 * Return the pointer value contained in the n'th element of the
 * specified list. (List elements begin at 0.)
 */
export function list_nth(list: List, n: number): any {
  return list_nth_cell(list, n).ptr_value;
}

/**
 * Return the integer value contained in the n'th element of the
 * specified list.
 */
export function list_nth_int(list: List, n: number): number {
  return list_nth_cell(list, n).int_value;
}

/**
 * Return the OID value contained in the n'th element of the specified
 * list.
 */
export function list_nth_oid(list: List, n: number): Oid {
  return list_nth_cell(list, n).oid_value;
}

/** Get the given ListCell's index (from 0) in the given List. */
export function list_cell_number(l: List, c: ListCell): number {
  return indexOf(c) - indexOf(l.elements) | 0;
}

/** Get the address of the next cell after "c" within list "l", or NULL if none. */
export function lnext(l: List, c: ListCell): ListCell {
  c = ListCell.at(c, 1);
  if (ptrOrder(c, ListCell.at(l.elements, l.length)) < 0) {
    return c;
  } else {
    return null;
  }
}

export function for_each_from_setup(lst: List, N: number): ForEachState {
  const r = { l: lst, i: N } as ForEachState;
  return r;
}

export function for_each_cell_setup(lst: List, initcell: ListCell): ForEachState {
  const r = { l: lst, i: initcell ? list_cell_number(lst, initcell) : list_length(lst) } as ForEachState;
  return r;
}

export function for_both_cell_setup(list1: List, initcell1: ListCell, list2: List, initcell2: ListCell): ForBothCellState {
  const r = { l1: list1, l2: list2, i1: initcell1 ? list_cell_number(list1, initcell1) : list_length(list1), i2: initcell2 ? list_cell_number(list2, initcell2) : list_length(list2) } as ForBothCellState;
  return r;
}

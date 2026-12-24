// list.c
//   implementation for PostgreSQL generic list package
//
// See comments in pg_list.h.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/nodes/list.c
import { copyObjectImpl } from './copyfuncs.ts';
import { equal } from './equalfuncs.ts';
import { pg_cmp_s32, pg_cmp_u32 } from '../../include/common/int.inline.ts';
import { T_IntList, T_List, T_OidList, T_XidList } from '../../include/nodes/nodes.ts';
import { List, ListCell } from '../../include/nodes/pg_list.ts';
import { list_last_cell, list_length, list_make_int_cell, list_make_oid_cell, list_make_ptr_cell, list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { pg_nextpower2_32 } from '../../include/port/pg_bitutils.inline.ts';
import { allocArray, allocObjs, allocOf, copyAs, firstOf, indexOf, reallocOf, samePtr } from '../../runtime/c.ts';
import { GetMemoryChunkContext, pfree } from '../../runtime/memory.ts';
import { pg_qsort } from '../../runtime/sort.ts';
import type { TransactionId } from '../../include/c.ts';
import type { NodeTag } from '../../include/nodes/nodes.ts';
import type { ForEachState, list_sort_comparator } from '../../include/nodes/pg_list.ts';
import type { Oid } from '../../include/postgres_ext.ts';

export const LIST_HEADER_OVERHEAD = 3;

export type qsort_comparator = (a0: any, a1: any) => number;

// The previous List implementation, since it used a separate palloc chunk
// for each cons cell, had the property that adding or deleting list cells
// did not move the storage of other existing cells in the list.  Quite a
// bit of existing code depended on that, by retaining ListCell pointers
// across such operations on a list.  There is no such guarantee in this
// implementation, so instead we have debugging support that is meant to
// help flush out now-broken assumptions.  Defining DEBUG_LIST_MEMORY_USAGE
// while building this file causes the List operations to forcibly move
// all cells in a list whenever a cell is added or deleted.  In combination
// with MEMORY_CONTEXT_CHECKING and/or Valgrind, this can usually expose
// broken code.  It's a bit expensive though, as there's many more palloc
// cycles and a lot more data-copying than in a default build.
//
// By default, we enable this when building for Valgrind.

// Overhead for the fixed part of a List header, measured in ListCells

// Macros to simplify writing assertions about the type of a list; a
// NIL list is considered to be an empty list of any type.

// USE_ASSERT_CHECKING

/**
 * Return a freshly allocated List with room for at least min_size cells.
 *
 * Since empty non-NIL lists are invalid, new_list() sets the initial length
 * to min_size, effectively marking that number of cells as valid; the caller
 * is responsible for filling in their data.
 */
export function new_list(type: NodeTag, min_size: number): List {
  const list = new List(), cells = allocArray(ListCell, min_size);
  list.type = type;
  list.length = min_size;
  list.max_length = min_size;
  list.initial_elements = cells;
  list.elements = cells[0];
  return list;
}

/**
 * Enlarge an existing non-NIL List to have room for at least min_size cells.
 *
 * This does *not* update list->length, as some callers would find that
 * inconvenient.  (list->length had better be the correct number of existing
 * valid cells, though.)
 */
export function enlarge_list(list: List, min_size: number): void {
  const cells: any[] = (list.elements as any).$arr;
  while (cells.length < min_size) {
    const cell: any = new ListCell();
    cell.$arr = cells;
    cell.$idx = cells.length;
    cells.push(cell);
  }
  list.max_length = cells.length;
}

/**
 * Convenience functions to construct short Lists from given values.
 * (These are normally invoked via the list_makeN macros.)
 */
export function list_make1_impl(t: NodeTag, datum1: ListCell): List {
  const list: List = new_list(t, 1);
  list.elements.$set(datum1);
  return list;
}

export function list_make2_impl(t: NodeTag, datum1: ListCell, datum2: ListCell): List {
  const list: List = new_list(t, 2);
  list.elements.$set(datum1);
  ListCell.at(list.elements, 1).$set(datum2);
  return list;
}

export function list_make3_impl(t: NodeTag, datum1: ListCell, datum2: ListCell, datum3: ListCell): List {
  const list: List = new_list(t, 3);
  list.elements.$set(datum1);
  ListCell.at(list.elements, 1).$set(datum2);
  ListCell.at(list.elements, 2).$set(datum3);
  return list;
}

export function list_make4_impl(t: NodeTag, datum1: ListCell, datum2: ListCell, datum3: ListCell, datum4: ListCell): List {
  const list: List = new_list(t, 4);
  list.elements.$set(datum1);
  ListCell.at(list.elements, 1).$set(datum2);
  ListCell.at(list.elements, 2).$set(datum3);
  ListCell.at(list.elements, 3).$set(datum4);
  return list;
}

export function list_make5_impl(t: NodeTag, datum1: ListCell, datum2: ListCell, datum3: ListCell, datum4: ListCell, datum5: ListCell): List {
  const list: List = new_list(t, 5);
  list.elements.$set(datum1);
  ListCell.at(list.elements, 1).$set(datum2);
  ListCell.at(list.elements, 2).$set(datum3);
  ListCell.at(list.elements, 3).$set(datum4);
  ListCell.at(list.elements, 4).$set(datum5);
  return list;
}

/**
 * Make room for a new head cell in the given (non-NIL) list.
 *
 * The data in the new head cell is undefined; the caller should be
 * sure to fill it in
 */
export function new_head_cell(list: List): void {
  // Enlarge array if necessary
  if (list.length >= list.max_length) {
    enlarge_list(list, list.length + 1);
  }
  // Now shove the existing data over
  copyAs(ListCell.at(list.elements, 1), "obj", list.elements, "obj", list.length * ListCell.$size);
  list.length++;
}

/**
 * Make room for a new tail cell in the given (non-NIL) list.
 *
 * The data in the new tail cell is undefined; the caller should be
 * sure to fill it in
 */
export function new_tail_cell(list: List): void {
  // Enlarge array if necessary
  if (list.length >= list.max_length) {
    enlarge_list(list, list.length + 1);
  }
  list.length++;
}

/**
 * Append a pointer to the list. A pointer to the modified list is
 * returned. Note that this function may or may not destructively
 * modify the list; callers should always use this function's return
 * value, rather than continuing to use the pointer passed as the
 * first argument.
 */
export function lappend(list: List, datum: any): List {
  if (list === null) {
    list = new_list(T_List, 1);
  } else {
    new_tail_cell(list);
  }
  list_last_cell(list).ptr_value = datum;
  return list;
}

/** Append an integer to the specified list. See lappend() */
export function lappend_int(list: List, datum: number): List {
  if (list === null) {
    list = new_list(T_IntList, 1);
  } else {
    new_tail_cell(list);
  }
  list_last_cell(list).int_value = datum;
  return list;
}

/** Append an OID to the specified list. See lappend() */
export function lappend_oid(list: List, datum: Oid): List {
  if (list === null) {
    list = new_list(T_OidList, 1);
  } else {
    new_tail_cell(list);
  }
  list_last_cell(list).oid_value = datum;
  return list;
}

/** Append a TransactionId to the specified list. See lappend() */
export function lappend_xid(list: List, datum: TransactionId): List {
  if (list === null) {
    list = new_list(T_XidList, 1);
  } else {
    new_tail_cell(list);
  }
  list_last_cell(list).xid_value = datum;
  return list;
}

/**
 * Make room for a new cell at position 'pos' (measured from 0).
 * The data in the cell is left undefined, and must be filled in by the
 * caller. 'list' is assumed to be non-NIL, and 'pos' must be a valid
 * list position, ie, 0 <= pos <= list's length.
 * Returns address of the new cell.
 */
export function insert_new_cell(list: List, pos: number): ListCell {
  // Enlarge array if necessary
  if (list.length >= list.max_length) {
    enlarge_list(list, list.length + 1);
  }
  // Now shove the existing data over
  if (pos < list.length) {
    copyAs(ListCell.at(list.elements, pos + 1), "obj", ListCell.at(list.elements, pos), "obj", (list.length - pos) * ListCell.$size);
  }
  list.length++;
  return ListCell.at(list.elements, pos);
}

/**
 * Insert the given datum at position 'pos' (measured from 0) in the list.
 * 'pos' must be valid, ie, 0 <= pos <= list's length.
 *
 * Note that this takes time proportional to the distance to the end of the
 * list, since the following entries must be moved.
 */
export function list_insert_nth(list: List, pos: number, datum: any): List {
  if (list === null) {
    return list_make1_impl(T_List, list_make_ptr_cell(datum));
  }
  insert_new_cell(list, pos).ptr_value = datum;
  return list;
}

export function list_insert_nth_int(list: List, pos: number, datum: number): List {
  if (list === null) {
    return list_make1_impl(T_IntList, list_make_int_cell(datum));
  }
  insert_new_cell(list, pos).int_value = datum;
  return list;
}

export function list_insert_nth_oid(list: List, pos: number, datum: Oid): List {
  if (list === null) {
    return list_make1_impl(T_OidList, list_make_oid_cell(datum));
  }
  insert_new_cell(list, pos).oid_value = datum;
  return list;
}

/**
 * Prepend a new element to the list. A pointer to the modified list
 * is returned. Note that this function may or may not destructively
 * modify the list; callers should always use this function's return
 * value, rather than continuing to use the pointer passed as the
 * second argument.
 *
 * Note that this takes time proportional to the length of the list,
 * since the existing entries must be moved.
 *
 * Caution: before Postgres 8.0, the original List was unmodified and
 * could be considered to retain its separate identity.  This is no longer
 * the case.
 */
export function lcons(datum: any, list: List): List {
  if (list === null) {
    list = new_list(T_List, 1);
  } else {
    new_head_cell(list);
  }
  list_nth_cell(list, 0).ptr_value = datum;
  return list;
}

/** Prepend an integer to the list. See lcons() */
export function lcons_int(datum: number, list: List): List {
  if (list === null) {
    list = new_list(T_IntList, 1);
  } else {
    new_head_cell(list);
  }
  list_nth_cell(list, 0).int_value = datum;
  return list;
}

/** Prepend an OID to the list. See lcons() */
export function lcons_oid(datum: Oid, list: List): List {
  if (list === null) {
    list = new_list(T_OidList, 1);
  } else {
    new_head_cell(list);
  }
  list_nth_cell(list, 0).oid_value = datum;
  return list;
}

/**
 * Concatenate list2 to the end of list1, and return list1.
 *
 * This is equivalent to lappend'ing each element of list2, in order, to list1.
 * list1 is destructively changed, list2 is not.  (However, in the case of
 * pointer lists, list1 and list2 will point to the same structures.)
 *
 * Callers should be sure to use the return value as the new pointer to the
 * concatenated list: the 'list1' input pointer may or may not be the same
 * as the returned pointer.
 *
 * Note that this takes at least time proportional to the length of list2.
 * It'd typically be the case that we have to enlarge list1's storage,
 * probably adding time proportional to the length of list1.
 */
export function list_concat(list1: List, list2: List): List {
  let new_len: number = 0;
  if (list1 === null) {
    return list_copy(list2);
  }
  if (list2 === null) {
    return list1;
  }
  new_len = list1.length + list2.length;
  // Enlarge array if necessary
  if (new_len > list1.max_length) {
    enlarge_list(list1, new_len);
  }
  // Even if list1 == list2, using memcpy should be safe here
  copyAs(ListCell.at(list1.elements, list1.length), "obj", list2.elements, "obj", list2.length * ListCell.$size);
  list1.length = new_len;
  return list1;
}

/**
 * Form a new list by concatenating the elements of list1 and list2.
 *
 * Neither input list is modified.  (However, if they are pointer lists,
 * the output list will point to the same structures.)
 *
 * This is equivalent to, but more efficient than,
 * list_concat(list_copy(list1), list2).
 * Note that some pre-v13 code might list_copy list2 as well, but that's
 * pointless now.
 */
export function list_concat_copy(list1: List, list2: List): List {
  let result: List = null;
  let new_len: number = 0;
  if (list1 === null) {
    return list_copy(list2);
  }
  if (list2 === null) {
    return list_copy(list1);
  }
  new_len = list1.length + list2.length;
  result = new_list(list1.type, new_len);
  copyAs(result.elements, "obj", list1.elements, "obj", list1.length * ListCell.$size);
  copyAs(ListCell.at(result.elements, list1.length), "obj", list2.elements, "obj", list2.length * ListCell.$size);
  return result;
}

/**
 * Truncate 'list' to contain no more than 'new_size' elements. This
 * modifies the list in-place! Despite this, callers should use the
 * pointer returned by this function to refer to the newly truncated
 * list -- it may or may not be the same as the pointer that was
 * passed.
 *
 * Note that any cells removed by list_truncate() are NOT pfree'd.
 */
export function list_truncate(list: List, new_size: number): List {
  if (new_size <= 0) {
    return null; // truncate to zero length
  }
  // If asked to effectively extend the list, do nothing
  if (new_size < list_length(list)) {
    list.length = new_size;
  }
  // Note: unlike the individual-list-cell deletion functions, we don't move
  // the list cells to new storage, even in DEBUG_LIST_MEMORY_USAGE mode.
  // This is because none of them can move in this operation, so just like
  // in the old cons-cell-based implementation, this function doesn't
  // invalidate any pointers to cells of the list.  This is also the reason
  // for not wiping the memory of the deleted cells: the old code didn't
  // free them either.  Perhaps later we'll tighten this up.
  return list;
}

/**
 * Return true iff 'datum' is a member of the list. Equality is
 * determined via equal(), so callers should ensure that they pass a
 * Node as 'datum'.
 *
 * This does a simple linear search --- avoid using it on long lists.
 */
export function list_member(list: List, datum: any): boolean {
  let cell: ListCell = null;
  for (let cell__state = { l: list, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    if (equal(cell.ptr_value, datum)) {
      return true;
    }
  }
  return false;
}

/**
 * Return true iff 'datum' is a member of the list. Equality is
 * determined by using simple pointer comparison.
 */
export function list_member_ptr(list: List, datum: any): boolean {
  let cell: ListCell = null;
  for (let cell__state = { l: list, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    if (samePtr(cell.ptr_value, datum)) {
      return true;
    }
  }
  return false;
}

/** Return true iff the integer 'datum' is a member of the list. */
export function list_member_int(list: List, datum: number): boolean {
  let cell: ListCell = null;
  for (let cell__state = { l: list, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    if (cell.int_value === datum) {
      return true;
    }
  }
  return false;
}

/** Return true iff the OID 'datum' is a member of the list. */
export function list_member_oid(list: List, datum: Oid): boolean {
  let cell: ListCell = null;
  for (let cell__state = { l: list, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    if (cell.oid_value === datum) {
      return true;
    }
  }
  return false;
}

/** Return true iff the TransactionId 'datum' is a member of the list. */
export function list_member_xid(list: List, datum: TransactionId): boolean {
  let cell: ListCell = null;
  for (let cell__state = { l: list, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    if (cell.xid_value === datum) {
      return true;
    }
  }
  return false;
}

/**
 * Delete the n'th cell (counting from 0) in list.
 *
 * The List is pfree'd if this was the last member.
 *
 * Note that this takes time proportional to the distance to the end of the
 * list, since the following entries must be moved.
 */
export function list_delete_nth_cell(list: List, n: number): List {
  // If we're about to delete the last node from the list, free the whole
  // list instead and return NIL, which is the only valid representation of
  // a zero-length list.
  if (list.length === 1) {
    list_free(list);
    return null;
  }
  // Otherwise, we normally just collapse out the removed element.  But for
  // debugging purposes, move the whole list contents someplace else.
  //
  // (Note that we *must* keep the contents in the same memory context.)
  copyAs(ListCell.at(list.elements, n), "obj", ListCell.at(list.elements, n + 1), "obj", (list.length - 1 - n) * ListCell.$size);
  list.length--;
  return list;
}

/**
 * Delete 'cell' from 'list'.
 *
 * The List is pfree'd if this was the last member.  However, we do not
 * touch any data the cell might've been pointing to.
 *
 * Note that this takes time proportional to the distance to the end of the
 * list, since the following entries must be moved.
 */
export function list_delete_cell(list: List, cell: ListCell): List {
  return list_delete_nth_cell(list, indexOf(cell) - indexOf(list.elements) | 0);
}

/**
 * Delete the first cell in list that matches datum, if any.
 * Equality is determined via equal().
 *
 * This does a simple linear search --- avoid using it on long lists.
 */
export function list_delete(list: List, datum: any): List {
  let cell: ListCell = null;
  for (let cell__state = { l: list, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    if (equal(cell.ptr_value, datum)) {
      return list_delete_cell(list, cell);
    }
  }
  // Didn't find a match: return the list unmodified
  return list;
}

/** As above, but use simple pointer equality */
export function list_delete_ptr(list: List, datum: any): List {
  let cell: ListCell = null;
  for (let cell__state = { l: list, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    if (samePtr(cell.ptr_value, datum)) {
      return list_delete_cell(list, cell);
    }
  }
  // Didn't find a match: return the list unmodified
  return list;
}

/** As above, but for integers */
export function list_delete_int(list: List, datum: number): List {
  let cell: ListCell = null;
  for (let cell__state = { l: list, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    if (cell.int_value === datum) {
      return list_delete_cell(list, cell);
    }
  }
  // Didn't find a match: return the list unmodified
  return list;
}

/** As above, but for OIDs */
export function list_delete_oid(list: List, datum: Oid): List {
  let cell: ListCell = null;
  for (let cell__state = { l: list, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    if (cell.oid_value === datum) {
      return list_delete_cell(list, cell);
    }
  }
  // Didn't find a match: return the list unmodified
  return list;
}

/**
 * Delete the first element of the list.
 *
 * This is useful to replace the Lisp-y code "list = lnext(list);" in cases
 * where the intent is to alter the list rather than just traverse it.
 * Beware that the list is modified, whereas the Lisp-y coding leaves
 * the original list head intact in case there's another pointer to it.
 *
 * Note that this takes time proportional to the length of the list,
 * since the remaining entries must be moved.  Consider reversing the
 * list order so that you can use list_delete_last() instead.  However,
 * if that causes you to replace lappend() with lcons(), you haven't
 * improved matters.  (In short, you can make an efficient stack from
 * a List, but not an efficient FIFO queue.)
 */
export function list_delete_first(list: List): List {
  if (list === null) {
    return null; // would an error be better?
  }
  return list_delete_nth_cell(list, 0);
}

/** Delete the last element of the list. */
export function list_delete_last(list: List): List {
  if (list === null) {
    return null; // would an error be better?
  }
  // list_truncate won't free list if it goes to empty, but this should
  if (list_length(list) <= 1) {
    list_free(list);
    return null;
  }
  return list_truncate(list, list_length(list) - 1);
}

/**
 * Delete the first N cells of the list.
 *
 * The List is pfree'd if the request causes all cells to be deleted.
 *
 * Note that this takes time proportional to the distance to the end of the
 * list, since the following entries must be moved.
 */
export function list_delete_first_n(list: List, n: number): List {
  // No-op request?
  if (n <= 0) {
    return list;
  }
  // Delete whole list?
  if (n >= list_length(list)) {
    list_free(list);
    return null;
  }
  // Otherwise, we normally just collapse out the removed elements.  But for
  // debugging purposes, move the whole list contents someplace else.
  //
  // (Note that we *must* keep the contents in the same memory context.)
  copyAs(list.elements, "obj", ListCell.at(list.elements, n), "obj", (list.length - n) * ListCell.$size);
  list.length -= n;
  return list;
}

/**
 * Generate the union of two lists. This is calculated by copying
 * list1 via list_copy(), then adding to it all the members of list2
 * that aren't already in list1.
 *
 * Whether an element is already a member of the list is determined
 * via equal().
 *
 * The returned list is newly-allocated, although the content of the
 * cells is the same (i.e. any pointed-to objects are not copied).
 *
 * NB: this function will NOT remove any duplicates that are present
 * in list1 (so it only performs a "union" if list1 is known unique to
 * start with).  Also, if you are about to write "x = list_union(x, y)"
 * you probably want to use list_concat_unique() instead to avoid wasting
 * the storage of the old x list.
 *
 * Note that this takes time proportional to the product of the list
 * lengths, so beware of using it on long lists.  (We could probably
 * improve that, but really you should be using some other data structure
 * if this'd be a performance bottleneck.)
 */
export function list_union(list1: List, list2: List): List {
  let result: List = null;
  let cell: ListCell = null;
  result = list_copy(list1);
  for (let cell__state = { l: list2, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    if (!list_member(result, cell.ptr_value)) {
      result = lappend(result, cell.ptr_value);
    }
  }
  return result;
}

/**
 * This variant of list_union() determines duplicates via simple
 * pointer comparison.
 */
export function list_union_ptr(list1: List, list2: List): List {
  let result: List = null;
  let cell: ListCell = null;
  result = list_copy(list1);
  for (let cell__state = { l: list2, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    if (!list_member_ptr(result, cell.ptr_value)) {
      result = lappend(result, cell.ptr_value);
    }
  }
  return result;
}

/** This variant of list_union() operates upon lists of integers. */
export function list_union_int(list1: List, list2: List): List {
  let result: List = null;
  let cell: ListCell = null;
  result = list_copy(list1);
  for (let cell__state = { l: list2, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    if (!list_member_int(result, cell.int_value)) {
      result = lappend_int(result, cell.int_value);
    }
  }
  return result;
}

/** This variant of list_union() operates upon lists of OIDs. */
export function list_union_oid(list1: List, list2: List): List {
  let result: List = null;
  let cell: ListCell = null;
  result = list_copy(list1);
  for (let cell__state = { l: list2, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    if (!list_member_oid(result, cell.oid_value)) {
      result = lappend_oid(result, cell.oid_value);
    }
  }
  return result;
}

/**
 * Return a list that contains all the cells that are in both list1 and
 * list2.  The returned list is freshly allocated via palloc(), but the
 * cells themselves point to the same objects as the cells of the
 * input lists.
 *
 * Duplicate entries in list1 will not be suppressed, so it's only a true
 * "intersection" if list1 is known unique beforehand.
 *
 * This variant works on lists of pointers, and determines list
 * membership via equal().  Note that the list1 member will be pointed
 * to in the result.
 *
 * Note that this takes time proportional to the product of the list
 * lengths, so beware of using it on long lists.  (We could probably
 * improve that, but really you should be using some other data structure
 * if this'd be a performance bottleneck.)
 */
export function list_intersection(list1: List, list2: List): List {
  let result: List = null;
  let cell: ListCell = null;
  if (list1 === null || list2 === null) {
    return null;
  }
  result = null;
  for (let cell__state = { l: list1, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    if (list_member(list2, cell.ptr_value)) {
      result = lappend(result, cell.ptr_value);
    }
  }
  return result;
}

/** As list_intersection but operates on lists of integers. */
export function list_intersection_int(list1: List, list2: List): List {
  let result: List = null;
  let cell: ListCell = null;
  if (list1 === null || list2 === null) {
    return null;
  }
  result = null;
  for (let cell__state = { l: list1, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    if (list_member_int(list2, cell.int_value)) {
      result = lappend_int(result, cell.int_value);
    }
  }
  return result;
}

/**
 * Return a list that contains all the cells in list1 that are not in
 * list2. The returned list is freshly allocated via palloc(), but the
 * cells themselves point to the same objects as the cells of the
 * input lists.
 *
 * This variant works on lists of pointers, and determines list
 * membership via equal()
 *
 * Note that this takes time proportional to the product of the list
 * lengths, so beware of using it on long lists.  (We could probably
 * improve that, but really you should be using some other data structure
 * if this'd be a performance bottleneck.)
 */
export function list_difference(list1: List, list2: List): List {
  let cell: ListCell = null;
  let result: List = null;
  if (list2 === null) {
    return list_copy(list1);
  }
  for (let cell__state = { l: list1, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    if (!list_member(list2, cell.ptr_value)) {
      result = lappend(result, cell.ptr_value);
    }
  }
  return result;
}

/**
 * This variant of list_difference() determines list membership via
 * simple pointer equality.
 */
export function list_difference_ptr(list1: List, list2: List): List {
  let cell: ListCell = null;
  let result: List = null;
  if (list2 === null) {
    return list_copy(list1);
  }
  for (let cell__state = { l: list1, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    if (!list_member_ptr(list2, cell.ptr_value)) {
      result = lappend(result, cell.ptr_value);
    }
  }
  return result;
}

/** This variant of list_difference() operates upon lists of integers. */
export function list_difference_int(list1: List, list2: List): List {
  let cell: ListCell = null;
  let result: List = null;
  if (list2 === null) {
    return list_copy(list1);
  }
  for (let cell__state = { l: list1, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    if (!list_member_int(list2, cell.int_value)) {
      result = lappend_int(result, cell.int_value);
    }
  }
  return result;
}

/** This variant of list_difference() operates upon lists of OIDs. */
export function list_difference_oid(list1: List, list2: List): List {
  let cell: ListCell = null;
  let result: List = null;
  if (list2 === null) {
    return list_copy(list1);
  }
  for (let cell__state = { l: list1, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    if (!list_member_oid(list2, cell.oid_value)) {
      result = lappend_oid(result, cell.oid_value);
    }
  }
  return result;
}

/**
 * Append datum to list, but only if it isn't already in the list.
 *
 * Whether an element is already a member of the list is determined
 * via equal().
 *
 * This does a simple linear search --- avoid using it on long lists.
 */
export function list_append_unique(list: List, datum: any): List {
  if (list_member(list, datum)) {
    return list;
  } else {
    return lappend(list, datum);
  }
}

/**
 * This variant of list_append_unique() determines list membership via
 * simple pointer equality.
 */
export function list_append_unique_ptr(list: List, datum: any): List {
  if (list_member_ptr(list, datum)) {
    return list;
  } else {
    return lappend(list, datum);
  }
}

/** This variant of list_append_unique() operates upon lists of integers. */
export function list_append_unique_int(list: List, datum: number): List {
  if (list_member_int(list, datum)) {
    return list;
  } else {
    return lappend_int(list, datum);
  }
}

/** This variant of list_append_unique() operates upon lists of OIDs. */
export function list_append_unique_oid(list: List, datum: Oid): List {
  if (list_member_oid(list, datum)) {
    return list;
  } else {
    return lappend_oid(list, datum);
  }
}

/**
 * Append to list1 each member of list2 that isn't already in list1.
 *
 * Whether an element is already a member of the list is determined
 * via equal().
 *
 * This is almost the same functionality as list_union(), but list1 is
 * modified in-place rather than being copied. However, callers of this
 * function may have strict ordering expectations -- i.e. that the relative
 * order of those list2 elements that are not duplicates is preserved.
 *
 * Note that this takes time proportional to the product of the list
 * lengths, so beware of using it on long lists.  (We could probably
 * improve that, but really you should be using some other data structure
 * if this'd be a performance bottleneck.)
 */
export function list_concat_unique(list1: List, list2: List): List {
  let cell: ListCell = null;
  for (let cell__state = { l: list2, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    if (!list_member(list1, cell.ptr_value)) {
      list1 = lappend(list1, cell.ptr_value);
    }
  }
  return list1;
}

/**
 * This variant of list_concat_unique() determines list membership via
 * simple pointer equality.
 */
export function list_concat_unique_ptr(list1: List, list2: List): List {
  let cell: ListCell = null;
  for (let cell__state = { l: list2, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    if (!list_member_ptr(list1, cell.ptr_value)) {
      list1 = lappend(list1, cell.ptr_value);
    }
  }
  return list1;
}

/** This variant of list_concat_unique() operates upon lists of integers. */
export function list_concat_unique_int(list1: List, list2: List): List {
  let cell: ListCell = null;
  for (let cell__state = { l: list2, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    if (!list_member_int(list1, cell.int_value)) {
      list1 = lappend_int(list1, cell.int_value);
    }
  }
  return list1;
}

/** This variant of list_concat_unique() operates upon lists of OIDs. */
export function list_concat_unique_oid(list1: List, list2: List): List {
  let cell: ListCell = null;
  for (let cell__state = { l: list2, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    if (!list_member_oid(list1, cell.oid_value)) {
      list1 = lappend_oid(list1, cell.oid_value);
    }
  }
  return list1;
}

/**
 * Remove adjacent duplicates in a list of OIDs.
 *
 * It is caller's responsibility to have sorted the list to bring duplicates
 * together, perhaps via list_sort(list, list_oid_cmp).
 *
 * Note that this takes time proportional to the length of the list.
 */
export function list_deduplicate_oid(list: List): void {
  let len: number = 0;
  len = list_length(list);
  if (len > 1) {
    const elements: ListCell = list.elements;
    let i: number = 0;
    for (let j: number = 1; j < len; j++) {
      if (ListCell.at(elements, i).oid_value !== ListCell.at(elements, j).oid_value) {
        ListCell.at(elements, ++i).oid_value = ListCell.at(elements, j).oid_value;
      }
    }
    list.length = i + 1;
  }
}

/** Free all storage in a list, and optionally the pointed-to elements */
export function list_free_private(list: List, deep: boolean): void {
  if (list === null) {
    return; // nothing to do
  }
  if (deep) {
    for (let i: number = 0; i < list.length; i++) {
      pfree(ListCell.at(list.elements, i).ptr_value);
    }
  }
  if (list.elements !== firstOf(list.initial_elements)) {
    pfree(list.elements);
  }
  pfree(list);
}

/**
 * Free all the cells of the list, as well as the list itself. Any
 * objects that are pointed-to by the cells of the list are NOT
 * free'd.
 *
 * On return, the argument to this function has been freed, so the
 * caller would be wise to set it to NIL for safety's sake.
 */
export function list_free(list: List): void {
  list_free_private(list, false);
}

/**
 * Free all the cells of the list, the list itself, and all the
 * objects pointed-to by the cells of the list (each element in the
 * list must contain a pointer to a palloc()'d region of memory!)
 *
 * On return, the argument to this function has been freed, so the
 * caller would be wise to set it to NIL for safety's sake.
 */
export function list_free_deep(list: List): void {
  // A "deep" free operation only makes sense on a list of pointers.
  list_free_private(list, true);
}

/** Return a shallow copy of the specified list. */
export function list_copy(oldlist: List): List {
  if (oldlist === null) {
    return null;
  }
  const newlist = new_list(oldlist.type, oldlist.length), from = oldlist.elements, to = newlist.elements;
  for (let i = 0; i < newlist.length; i++) {
    ListCell.at(to, i).$v = ListCell.at(from, i).$v;
  }
  return newlist;
}

/**
 * Return a shallow copy of the specified list containing only the first 'len'
 * elements.  If oldlist is shorter than 'len' then we copy the entire list.
 */
export function list_copy_head(oldlist: List, len: number): List {
  let newlist: List = null;
  if (oldlist === null || len <= 0) {
    return null;
  }
  len = oldlist.length < len ? oldlist.length : len;
  newlist = new_list(oldlist.type, len);
  copyAs(newlist.elements, "obj", oldlist.elements, "obj", len * ListCell.$size);
  return newlist;
}

/** Return a shallow copy of the specified list, without the first N elements. */
export function list_copy_tail(oldlist: List, nskip: number): List {
  let newlist: List = null;
  if (nskip < 0) {
    nskip = 0; // would it be better to elog?
  }
  if (oldlist === null || nskip >= oldlist.length) {
    return null;
  }
  newlist = new_list(oldlist.type, oldlist.length - nskip);
  copyAs(newlist.elements, "obj", ListCell.at(oldlist.elements, nskip), "obj", newlist.length * ListCell.$size);
  return newlist;
}

/**
 * Return a deep copy of the specified list.
 *
 * The list elements are copied via copyObject(), so that this function's
 * idea of a "deep" copy is considerably deeper than what list_free_deep()
 * means by the same word.
 */
export function list_copy_deep(oldlist: List): List {
  let newlist: List = null;
  if (oldlist === null) {
    return null;
  }
  // This is only sensible for pointer Lists
  newlist = new_list(oldlist.type, oldlist.length);
  for (let i: number = 0; i < newlist.length; i++) {
    ListCell.at(newlist.elements, i).ptr_value = copyObjectImpl(ListCell.at(oldlist.elements, i).ptr_value);
  }
  return newlist;
}

/**
 * Sort a list according to the specified comparator function.
 *
 * The list is sorted in-place.
 *
 * The comparator function is declared to receive arguments of type
 * const ListCell *; this allows it to use lfirst() and variants
 * without casting its arguments.  Otherwise it behaves the same as
 * the comparator function for standard qsort().
 *
 * Like qsort(), this provides no guarantees about sort stability
 * for equal keys.
 *
 * This is based on qsort(), so it likewise has O(N log N) runtime.
 */
export function list_sort(list: List, cmp: list_sort_comparator): void {
  let len: number = 0;
  // Nothing to do if there's less than two elements
  len = list_length(list);
  if (len > 1) {
    pg_qsort(list.elements, len, ListCell.$size, cmp as any);
  }
}

/** list_sort comparator for sorting a list into ascending int order. */
export function list_int_cmp(p1: ListCell, p2: ListCell): number {
  const v1: number = p1.int_value;
  const v2: number = p2.int_value;
  return pg_cmp_s32(v1, v2);
}

/** list_sort comparator for sorting a list into ascending OID order. */
export function list_oid_cmp(p1: ListCell, p2: ListCell): number {
  const v1: Oid = p1.oid_value;
  const v2: Oid = p2.oid_value;
  return pg_cmp_u32(v1, v2);
}

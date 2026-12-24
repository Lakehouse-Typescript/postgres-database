// multibitmapset.c
//   Lists of Bitmapsets
//
// A multibitmapset is useful in situations where members of a set can
// be identified by two small integers; for example, varno and varattno
// of a group of Vars within a query.  The implementation is a List of
// Bitmapsets, so that the empty set can be represented by NIL.  (But,
// as with Bitmapsets, that's not the only allowed representation.)
// The zero-based index of a List element is the first identifying value,
// and the (also zero-based) index of a bit within that Bitmapset is
// the second identifying value.  There is no expectation that the
// Bitmapsets should all be the same size.
//
// The available operations on multibitmapsets are intended to parallel
// those on bitmapsets, for example union and intersection.  So far only
// a small fraction of that has been built out; we'll add more as needed.
//
//
// Copyright (c) 2022-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/nodes/multibitmapset.c
import { bms_add_member, bms_add_members, bms_int_members, bms_is_member, bms_overlap } from './bitmapset.ts';
import { lappend, list_truncate } from './list.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_nth, list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { elog } from '../../runtime/error.ts';
import type { Bitmapset } from '../../include/nodes/bitmapset.ts';
import type { ForBothState, List } from '../../include/nodes/pg_list.ts';

/** For error reports. */
const $c = 'multibitmapset.c';

/**
 * mbms_add_member
 *   Add a new member to a multibitmapset.
 *
 * The new member is identified by "listidx", the zero-based index of the
 * List element it should go into, and "bitidx", which specifies the bit
 * number to be set therein.
 *
 * This is like bms_add_member, but for multibitmapsets.
 */
export function mbms_add_member(a: List, listidx: number, bitidx: number): List {
  let bms: Bitmapset = null;
  let lc: ListCell = null;
  if (listidx < 0 || bitidx < 0) {
    throw elog(21, $c, 50, 'mbms_add_member')("negative multibitmapset member index not allowed");
  }
  // Add empty elements as needed
  while (list_length(a) <= listidx) {
    a = lappend(a, null);
  }
  // Update the target element
  lc = list_nth_cell(a, listidx);
  bms = lc.ptr_value;
  bms = bms_add_member(bms, bitidx);
  lc.ptr_value = bms;
  return a;
}

/**
 * mbms_add_members
 *   Add all members of set b to set a.
 *
 * This is a UNION operation, but the left input is modified in-place.
 *
 * This is like bms_add_members, but for multibitmapsets.
 */
export function mbms_add_members(a: List, b: List): List {
  let lca: ListCell = null;
  let lcb: ListCell = null;
  // Add empty elements to a, as needed
  while (list_length(a) < list_length(b)) {
    a = lappend(a, null);
  }
  // forboth will stop at the end of the shorter list, which is fine
  for (let lca__state = { l1: a, l2: b, i: 0 } as ForBothState; (lca = lca__state.l1 !== null && lca__state.i < lca__state.l1.length ? ListCell.at(lca__state.l1.elements, lca__state.i) : null, lcb = lca__state.l2 !== null && lca__state.i < lca__state.l2.length ? ListCell.at(lca__state.l2.elements, lca__state.i) : null, lca !== null && lcb !== null); lca__state.i++) {
    let bmsa: Bitmapset = lca.ptr_value;
    const bmsb: Bitmapset = lcb.ptr_value;
    bmsa = bms_add_members(bmsa, bmsb);
    lca.ptr_value = bmsa;
  }
  return a;
}

/**
 * mbms_int_members
 *   Reduce set a to its intersection with set b.
 *
 * This is an INTERSECT operation, but the left input is modified in-place.
 *
 * This is like bms_int_members, but for multibitmapsets.
 */
export function mbms_int_members(a: List, b: List): List {
  let lca: ListCell = null;
  let lcb: ListCell = null;
  // Remove any elements of a that are no longer of use
  a = list_truncate(a, list_length(b));
  // forboth will stop at the end of the shorter list, which is fine
  for (let lca__state = { l1: a, l2: b, i: 0 } as ForBothState; (lca = lca__state.l1 !== null && lca__state.i < lca__state.l1.length ? ListCell.at(lca__state.l1.elements, lca__state.i) : null, lcb = lca__state.l2 !== null && lca__state.i < lca__state.l2.length ? ListCell.at(lca__state.l2.elements, lca__state.i) : null, lca !== null && lcb !== null); lca__state.i++) {
    let bmsa: Bitmapset = lca.ptr_value;
    const bmsb: Bitmapset = lcb.ptr_value;
    bmsa = bms_int_members(bmsa, bmsb);
    lca.ptr_value = bmsa;
  }
  return a;
}

/**
 * mbms_is_member
 *   Is listidx/bitidx a member of A?
 *
 * This is like bms_is_member, but for multibitmapsets.
 */
export function mbms_is_member(listidx: number, bitidx: number, a: List): boolean {
  let bms: Bitmapset = null;
  // XXX better to just return false for negative indexes?
  if (listidx < 0 || bitidx < 0) {
    throw elog(21, $c, 132, 'mbms_is_member')("negative multibitmapset member index not allowed");
  }
  if (listidx >= list_length(a)) {
    return false;
  }
  bms = list_nth(a, listidx);
  return bms_is_member(bitidx, bms);
}

/**
 * mbms_overlap_sets
 *   Identify the bitmapsets having common members in a and b.
 *
 * The result is a bitmapset of the list indexes of bitmapsets that overlap.
 */
export function mbms_overlap_sets(a: List, b: List): Bitmapset {
  let result: Bitmapset = null;
  let lca: ListCell = null;
  let lcb: ListCell = null;
  // forboth will stop at the end of the shorter list, which is fine
  for (let lca__state = { l1: a, l2: b, i: 0 } as ForBothState; (lca = lca__state.l1 !== null && lca__state.i < lca__state.l1.length ? ListCell.at(lca__state.l1.elements, lca__state.i) : null, lcb = lca__state.l2 !== null && lca__state.i < lca__state.l2.length ? ListCell.at(lca__state.l2.elements, lca__state.i) : null, lca !== null && lcb !== null); lca__state.i++) {
    const bmsa: Bitmapset = lca.ptr_value;
    const bmsb: Bitmapset = lcb.ptr_value;
    if (bms_overlap(bmsa, bmsb)) {
      result = bms_add_member(result, lca__state.i);
    }
  }
  return result;
}

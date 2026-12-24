// test_bitmapset.c
//   Test the Bitmapset data structure.
//
// This module tests the Bitmapset implementation in PostgreSQL, covering
// all public API functions.
//
// Copyright (c) 2025-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/test/modules/test_bitmapset/test_bitmapset.c
import { bitmap_hash, bitmap_match, bms_add_member, bms_add_members, bms_add_range, bms_compare, bms_copy, bms_del_member, bms_del_members, bms_difference, bms_equal, bms_free, bms_get_singleton_member, bms_hash_value, bms_int_members, bms_intersect, bms_is_member, bms_is_subset, bms_join, bms_make_singleton, bms_member_index, bms_membership, bms_next_member, bms_nonempty_difference, bms_num_members, bms_overlap, bms_overlap_list, bms_prev_member, bms_replace_members, bms_singleton_member, bms_subset_compare, bms_union } from '../../backend/nodes/bitmapset.ts';
import { lappend_int, list_free } from '../../backend/nodes/list.ts';
import { nodeToString } from '../../backend/nodes/outfuncs.ts';
import { stringToNode } from '../../backend/nodes/read.ts';
import { deconstruct_array } from '../../backend/utils/adt/arrayfuncs.ts';
import { GetCurrentTimestamp } from '../../backend/utils/adt/timestamp.ts';
import { cstring_to_text, text_to_cstring } from '../../backend/utils/adt/varlena.ts';
import { pg_detoast_datum, pg_detoast_datum_packed } from '../../backend/utils/fmgr/fmgr.ts';
import { pg_prng_seed, pg_prng_uint32 } from '../../common/pg_prng.ts';
import { INT4OID } from '../../include/catalog/pg_type_d.ts';
import { pg_prng_state } from '../../include/common/pg_prng.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { ArrayType } from '../../include/utils/array.ts';
import { Arr, Datum, charArray, numbers, struct, typed } from '../../runtime/c.ts';
import { BoolGetDatum, DatumGetInt32, DatumGetInt64, DatumGetPointer, Int32GetDatum } from '../../runtime/datum.ts';
import { elog } from '../../runtime/error.ts';
import { pfree } from '../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { BMS_Comparison, BMS_Membership, Bitmapset } from '../../include/nodes/bitmapset.ts';
import type { List } from '../../include/nodes/pg_list.ts';

/** For error reports. */
const $c = 'test_bitmapset.c';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: null });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

/** Bitmapset API functions in order of appearance in bitmapset.c */
let pg_finfo_test_bms_make_singleton$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_bms_make_singleton(): Pg_finfo_record {
  return pg_finfo_test_bms_make_singleton$my_finfo;
}

let pg_finfo_test_bms_add_member$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_bms_add_member(): Pg_finfo_record {
  return pg_finfo_test_bms_add_member$my_finfo;
}

let pg_finfo_test_bms_del_member$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_bms_del_member(): Pg_finfo_record {
  return pg_finfo_test_bms_del_member$my_finfo;
}

let pg_finfo_test_bms_is_member$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_bms_is_member(): Pg_finfo_record {
  return pg_finfo_test_bms_is_member$my_finfo;
}

let pg_finfo_test_bms_num_members$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_bms_num_members(): Pg_finfo_record {
  return pg_finfo_test_bms_num_members$my_finfo;
}

let pg_finfo_test_bms_copy$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_bms_copy(): Pg_finfo_record {
  return pg_finfo_test_bms_copy$my_finfo;
}

let pg_finfo_test_bms_equal$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_bms_equal(): Pg_finfo_record {
  return pg_finfo_test_bms_equal$my_finfo;
}

let pg_finfo_test_bms_compare$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_bms_compare(): Pg_finfo_record {
  return pg_finfo_test_bms_compare$my_finfo;
}

let pg_finfo_test_bms_is_subset$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_bms_is_subset(): Pg_finfo_record {
  return pg_finfo_test_bms_is_subset$my_finfo;
}

let pg_finfo_test_bms_subset_compare$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_bms_subset_compare(): Pg_finfo_record {
  return pg_finfo_test_bms_subset_compare$my_finfo;
}

let pg_finfo_test_bms_union$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_bms_union(): Pg_finfo_record {
  return pg_finfo_test_bms_union$my_finfo;
}

let pg_finfo_test_bms_intersect$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_bms_intersect(): Pg_finfo_record {
  return pg_finfo_test_bms_intersect$my_finfo;
}

let pg_finfo_test_bms_difference$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_bms_difference(): Pg_finfo_record {
  return pg_finfo_test_bms_difference$my_finfo;
}

let pg_finfo_test_bms_is_empty$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_bms_is_empty(): Pg_finfo_record {
  return pg_finfo_test_bms_is_empty$my_finfo;
}

let pg_finfo_test_bms_membership$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_bms_membership(): Pg_finfo_record {
  return pg_finfo_test_bms_membership$my_finfo;
}

let pg_finfo_test_bms_singleton_member$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_bms_singleton_member(): Pg_finfo_record {
  return pg_finfo_test_bms_singleton_member$my_finfo;
}

let pg_finfo_test_bms_get_singleton_member$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_bms_get_singleton_member(): Pg_finfo_record {
  return pg_finfo_test_bms_get_singleton_member$my_finfo;
}

let pg_finfo_test_bms_next_member$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_bms_next_member(): Pg_finfo_record {
  return pg_finfo_test_bms_next_member$my_finfo;
}

let pg_finfo_test_bms_prev_member$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_bms_prev_member(): Pg_finfo_record {
  return pg_finfo_test_bms_prev_member$my_finfo;
}

let pg_finfo_test_bms_hash_value$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_bms_hash_value(): Pg_finfo_record {
  return pg_finfo_test_bms_hash_value$my_finfo;
}

let pg_finfo_test_bms_overlap$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_bms_overlap(): Pg_finfo_record {
  return pg_finfo_test_bms_overlap$my_finfo;
}

let pg_finfo_test_bms_overlap_list$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_bms_overlap_list(): Pg_finfo_record {
  return pg_finfo_test_bms_overlap_list$my_finfo;
}

let pg_finfo_test_bms_nonempty_difference$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_bms_nonempty_difference(): Pg_finfo_record {
  return pg_finfo_test_bms_nonempty_difference$my_finfo;
}

let pg_finfo_test_bms_member_index$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_bms_member_index(): Pg_finfo_record {
  return pg_finfo_test_bms_member_index$my_finfo;
}

let pg_finfo_test_bms_add_range$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_bms_add_range(): Pg_finfo_record {
  return pg_finfo_test_bms_add_range$my_finfo;
}

let pg_finfo_test_bms_add_members$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_bms_add_members(): Pg_finfo_record {
  return pg_finfo_test_bms_add_members$my_finfo;
}

let pg_finfo_test_bms_int_members$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_bms_int_members(): Pg_finfo_record {
  return pg_finfo_test_bms_int_members$my_finfo;
}

let pg_finfo_test_bms_del_members$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_bms_del_members(): Pg_finfo_record {
  return pg_finfo_test_bms_del_members$my_finfo;
}

let pg_finfo_test_bms_replace_members$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_bms_replace_members(): Pg_finfo_record {
  return pg_finfo_test_bms_replace_members$my_finfo;
}

let pg_finfo_test_bms_join$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_bms_join(): Pg_finfo_record {
  return pg_finfo_test_bms_join$my_finfo;
}

let pg_finfo_test_bitmap_hash$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_bitmap_hash(): Pg_finfo_record {
  return pg_finfo_test_bitmap_hash$my_finfo;
}

let pg_finfo_test_bitmap_match$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_bitmap_match(): Pg_finfo_record {
  return pg_finfo_test_bitmap_match$my_finfo;
}

/** Test utility functions */
let pg_finfo_test_random_operations$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_random_operations(): Pg_finfo_record {
  return pg_finfo_test_random_operations$my_finfo;
}

// Convenient macros to test results

// Encode/Decode to/from TEXT and Bitmapset

// Helper macro to fetch text parameters as Bitmapsets. SQL-NULL means empty
// set.

// Helper macro to handle converting sets back to text, returning the
// resulting text representation of the set.

/**
 * Individual test functions for each bitmapset API function
 *
 * Primarily, we aim to keep these as close to simple wrapper functions as
 * possible in order to publish the functions of bitmapset.c to the SQL layer
 * with as little interference as possible.  We opt to return SQL NULL in
 * cases where the input given to the SQL function isn't valid to pass to the
 * underlying bitmapset.c function.  For example we cannot do much useful
 * testing if someone calls test_bms_make_singleton(NULL) since
 * bms_make_singleton() expects an integer argument.
 *
 * For function arguments which are to be converted to Bitmapsets, we accept
 * SQL NULL as a valid argument to mean an empty set.  Optionally callers may
 * pass '(b)'.
 *
 * For the test functions which return a Bitmapset, these are converted back
 * to text with result generated by nodeToString().
 */
export function test_bms_add_member(fcinfo: FunctionCallInfoBaseData): Datum {
  let bms: Bitmapset = null;
  let member: number = 0;
  if (fcinfo.args[1].isnull) {
    fcinfo.isnull = true; // invalid input
    return 0;
  }
  bms = fcinfo.args[0].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value))));
  member = DatumGetInt32(fcinfo.args[1].value);
  bms = bms_add_member(bms, member);
  return cstring_to_text(nodeToString(bms)) ?? 0;
}

export function test_bms_add_members(fcinfo: FunctionCallInfoBaseData): Datum {
  let bms1: Bitmapset = fcinfo.args[0].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value))));
  const bms2: Bitmapset = fcinfo.args[1].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value))));
  // left input is recycled
  bms1 = bms_add_members(bms1, bms2);
  return cstring_to_text(nodeToString(bms1)) ?? 0;
}

export function test_bms_del_member(fcinfo: FunctionCallInfoBaseData): Datum {
  let bms: Bitmapset = null;
  let member: number = 0;
  if (fcinfo.args[1].isnull) {
    fcinfo.isnull = true; // invalid input
    return 0;
  }
  bms = fcinfo.args[0].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value))));
  member = DatumGetInt32(fcinfo.args[1].value);
  bms = bms_del_member(bms, member);
  return cstring_to_text(nodeToString(bms)) ?? 0;
}

export function test_bms_is_member(fcinfo: FunctionCallInfoBaseData): Datum {
  let bms: Bitmapset = null;
  let member: number = 0;
  let result: boolean = false;
  if (fcinfo.args[1].isnull) {
    fcinfo.isnull = true; // invalid input
    return 0;
  }
  bms = fcinfo.args[0].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value))));
  member = DatumGetInt32(fcinfo.args[1].value);
  result = bms_is_member(member, bms);
  return BoolGetDatum(result);
}

export function test_bms_num_members(fcinfo: FunctionCallInfoBaseData): Datum {
  const bms: Bitmapset = fcinfo.args[0].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value))));
  let result: number = 0;
  result = bms_num_members(bms);
  return Int32GetDatum(result);
}

export function test_bms_make_singleton(fcinfo: FunctionCallInfoBaseData): Datum {
  let bms: Bitmapset = null;
  let member: number = 0;
  member = DatumGetInt32(fcinfo.args[0].value);
  bms = bms_make_singleton(member);
  return cstring_to_text(nodeToString(bms)) ?? 0;
}

export function test_bms_copy(fcinfo: FunctionCallInfoBaseData): Datum {
  const bms: Bitmapset = fcinfo.args[0].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value))));
  let copy_bms: Bitmapset = null;
  copy_bms = bms_copy(bms);
  return cstring_to_text(nodeToString(copy_bms)) ?? 0;
}

export function test_bms_equal(fcinfo: FunctionCallInfoBaseData): Datum {
  const bms1: Bitmapset = fcinfo.args[0].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value))));
  const bms2: Bitmapset = fcinfo.args[1].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value))));
  let result: boolean = false;
  result = bms_equal(bms1, bms2);
  return BoolGetDatum(result);
}

export function test_bms_union(fcinfo: FunctionCallInfoBaseData): Datum {
  const bms1: Bitmapset = fcinfo.args[0].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value))));
  const bms2: Bitmapset = fcinfo.args[1].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value))));
  let result_bms: Bitmapset = null;
  result_bms = bms_union(bms1, bms2);
  return cstring_to_text(nodeToString(result_bms)) ?? 0;
}

export function test_bms_membership(fcinfo: FunctionCallInfoBaseData): Datum {
  const bms: Bitmapset = fcinfo.args[0].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value))));
  let result: BMS_Membership = 0;
  result = bms_membership(bms);
  return Int32GetDatum(result | 0);
}

export function test_bms_next_member(fcinfo: FunctionCallInfoBaseData): Datum {
  let bms: Bitmapset = null;
  let prevmember: number = 0;
  let result: number = 0;
  if (fcinfo.args[1].isnull) {
    fcinfo.isnull = true; // invalid input
    return 0;
  }
  bms = fcinfo.args[0].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value))));
  prevmember = DatumGetInt32(fcinfo.args[1].value);
  result = bms_next_member(bms, prevmember);
  return Int32GetDatum(result);
}

export function test_bms_intersect(fcinfo: FunctionCallInfoBaseData): Datum {
  const bms1: Bitmapset = fcinfo.args[0].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value))));
  const bms2: Bitmapset = fcinfo.args[1].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value))));
  let result_bms: Bitmapset = null;
  result_bms = bms_intersect(bms1, bms2);
  return cstring_to_text(nodeToString(result_bms)) ?? 0;
}

export function test_bms_difference(fcinfo: FunctionCallInfoBaseData): Datum {
  const bms1: Bitmapset = fcinfo.args[0].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value))));
  const bms2: Bitmapset = fcinfo.args[1].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value))));
  let result_bms: Bitmapset = null;
  result_bms = bms_difference(bms1, bms2);
  return cstring_to_text(nodeToString(result_bms)) ?? 0;
}

export function test_bms_compare(fcinfo: FunctionCallInfoBaseData): Datum {
  const bms1: Bitmapset = fcinfo.args[0].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value))));
  const bms2: Bitmapset = fcinfo.args[1].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value))));
  let result: number = 0;
  result = bms_compare(bms1, bms2);
  return Int32GetDatum(result);
}

export function test_bms_is_empty(fcinfo: FunctionCallInfoBaseData): Datum {
  const bms: Bitmapset = fcinfo.args[0].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value))));
  let result: boolean = false;
  result = bms === null;
  return BoolGetDatum(result);
}

export function test_bms_is_subset(fcinfo: FunctionCallInfoBaseData): Datum {
  const bms1: Bitmapset = fcinfo.args[0].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value))));
  const bms2: Bitmapset = fcinfo.args[1].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value))));
  let result: boolean = false;
  result = bms_is_subset(bms1, bms2);
  return BoolGetDatum(result);
}

export function test_bms_subset_compare(fcinfo: FunctionCallInfoBaseData): Datum {
  const bms1: Bitmapset = fcinfo.args[0].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value))));
  const bms2: Bitmapset = fcinfo.args[1].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value))));
  let result: BMS_Comparison = 0;
  result = bms_subset_compare(bms1, bms2);
  return Int32GetDatum(result | 0);
}

export function test_bms_singleton_member(fcinfo: FunctionCallInfoBaseData): Datum {
  const bms: Bitmapset = fcinfo.args[0].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value))));
  let result: number = 0;
  result = bms_singleton_member(bms);
  return Int32GetDatum(result);
}

export function test_bms_get_singleton_member(fcinfo: FunctionCallInfoBaseData): Datum {
  const bms: Bitmapset = fcinfo.args[0].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value))));
  const member = [0];
  // Keep this simple.  Return -1 when we detect the set is not a singleton
  // set, otherwise return the singleton member.
  if (!bms_get_singleton_member(bms, member)) {
    member[0] = -1;
  }
  return Int32GetDatum(member[0]);
}

export function test_bms_prev_member(fcinfo: FunctionCallInfoBaseData): Datum {
  let bms: Bitmapset = null;
  let prevmember: number = 0;
  let result: number = 0;
  if (fcinfo.args[1].isnull) {
    fcinfo.isnull = true; // invalid input
    return 0;
  }
  bms = fcinfo.args[0].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value))));
  prevmember = DatumGetInt32(fcinfo.args[1].value);
  result = bms_prev_member(bms, prevmember);
  return Int32GetDatum(result);
}

export function test_bms_overlap(fcinfo: FunctionCallInfoBaseData): Datum {
  const bms1: Bitmapset = fcinfo.args[0].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value))));
  const bms2: Bitmapset = fcinfo.args[1].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value))));
  let result: boolean = false;
  result = bms_overlap(bms1, bms2);
  return BoolGetDatum(result);
}

export function test_bms_overlap_list(fcinfo: FunctionCallInfoBaseData): Datum {
  let bms: Bitmapset = null;
  let array: ArrayType = null;
  let int_list: List = null;
  let result: boolean = false;
  const elem_datums = [null] as Arr<Arr<Datum>>;
  const elem_nulls = [null] as Arr<Arr<boolean>>;
  const elem_count = [0];
  let i: number = 0;
  bms = fcinfo.args[0].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value))));
  if (!fcinfo.args[1].isnull) {
    array = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[1].value)));
    deconstruct_array(array, INT4OID, 4, true, 105 /* 'i' */, elem_datums, elem_nulls, elem_count);
    for (i = 0; i < elem_count[0]; i++) {
      if (!elem_nulls[0][i]) {
        const member: number = DatumGetInt32(elem_datums[0][i]);
        int_list = lappend_int(int_list, member);
      }
    }
  }
  result = bms_overlap_list(bms, int_list);
  list_free(int_list);
  if (elem_datums[0]) {
    pfree(elem_datums[0]);
  }
  if (elem_nulls[0]) {
    pfree(elem_nulls[0]);
  }
  return BoolGetDatum(result);
}

export function test_bms_nonempty_difference(fcinfo: FunctionCallInfoBaseData): Datum {
  const bms1: Bitmapset = fcinfo.args[0].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value))));
  const bms2: Bitmapset = fcinfo.args[1].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value))));
  let result: boolean = false;
  result = bms_nonempty_difference(bms1, bms2);
  return BoolGetDatum(result);
}

export function test_bms_member_index(fcinfo: FunctionCallInfoBaseData): Datum {
  let bms: Bitmapset = null;
  let member: number = 0;
  let result: number = 0;
  if (fcinfo.args[1].isnull) {
    fcinfo.isnull = true; // invalid input
    return 0;
  }
  bms = fcinfo.args[0].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value))));
  member = DatumGetInt32(fcinfo.args[1].value);
  result = bms_member_index(bms, member);
  return Int32GetDatum(result);
}

export function test_bms_add_range(fcinfo: FunctionCallInfoBaseData): Datum {
  let bms: Bitmapset = null;
  let lower: number = 0;
  let upper: number = 0;
  if (fcinfo.args[1].isnull || fcinfo.args[2].isnull) {
    fcinfo.isnull = true; // invalid input
    return 0;
  }
  bms = fcinfo.args[0].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value))));
  lower = DatumGetInt32(fcinfo.args[1].value);
  upper = DatumGetInt32(fcinfo.args[2].value);
  bms = bms_add_range(bms, lower, upper);
  return cstring_to_text(nodeToString(bms)) ?? 0;
}

export function test_bms_int_members(fcinfo: FunctionCallInfoBaseData): Datum {
  let bms1: Bitmapset = fcinfo.args[0].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value))));
  const bms2: Bitmapset = fcinfo.args[1].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value))));
  // left input gets recycled
  bms1 = bms_int_members(bms1, bms2);
  return cstring_to_text(nodeToString(bms1)) ?? 0;
}

export function test_bms_del_members(fcinfo: FunctionCallInfoBaseData): Datum {
  let bms1: Bitmapset = fcinfo.args[0].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value))));
  const bms2: Bitmapset = fcinfo.args[1].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value))));
  // left input gets recycled
  bms1 = bms_del_members(bms1, bms2);
  return cstring_to_text(nodeToString(bms1)) ?? 0;
}

export function test_bms_replace_members(fcinfo: FunctionCallInfoBaseData): Datum {
  let bms1: Bitmapset = fcinfo.args[0].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value))));
  const bms2: Bitmapset = fcinfo.args[1].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value))));
  // left input gets recycled
  bms1 = bms_replace_members(bms1, bms2);
  return cstring_to_text(nodeToString(bms1)) ?? 0;
}

export function test_bms_join(fcinfo: FunctionCallInfoBaseData): Datum {
  const bms1: Bitmapset = fcinfo.args[0].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value))));
  const bms2: Bitmapset = fcinfo.args[1].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value))));
  let result_bms: Bitmapset = null;
  // either input can be recycled
  result_bms = bms_join(bms1, bms2);
  return cstring_to_text(nodeToString(result_bms)) ?? 0;
}

export function test_bms_hash_value(fcinfo: FunctionCallInfoBaseData): Datum {
  const bms: Bitmapset = fcinfo.args[0].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value))));
  let hash_result: number = 0;
  hash_result = bms_hash_value(bms);
  return Int32GetDatum(hash_result | 0);
}

export function test_bitmap_hash(fcinfo: FunctionCallInfoBaseData): Datum {
  const bms = [fcinfo.args[0].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value))))];
  let hash_result: number = 0;
  // Call bitmap_hash
  hash_result = bitmap_hash(bms, 8);
  return Int32GetDatum(hash_result | 0);
}

export function test_bitmap_match(fcinfo: FunctionCallInfoBaseData): Datum {
  const bms1 = [fcinfo.args[0].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value))))];
  const bms2 = [fcinfo.args[1].isnull ? null : stringToNode(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value))))];
  let match_result: number = 0;
  // Call bitmap_match with addresses of the Bitmapset pointers
  match_result = bitmap_match(bms1, bms2, 8);
  return Int32GetDatum(match_result);
}

/**
 * Contrary to all the other functions which are one-one mappings with the
 * equivalent C functions, this stresses Bitmapsets in a random fashion for
 * various operations.
 *
 * Arguments:
 *  arg1: optional random seed.  NULL autoselects the seed.
 *  arg2: defines the number of times each operation is done.
 *  arg3: the minimum bitmapset member number to use in the random set.
 *  arg4: the maximum bitmapset member number to use in the random set.
 *
 * The return value is the number of times all operations have been executed.
 */
export function test_random_operations(fcinfo: FunctionCallInfoBaseData): Datum {
  let bms1: Bitmapset = null;
  let bms2: Bitmapset = null;
  let bms: Bitmapset = null;
  let result: Bitmapset = null;
  let seed: bigint = BigInt.asUintN(64, GetCurrentTimestamp());
  let num_ops: number = 0;
  let min_value: number = 0;
  let max_value: number = 0;
  let member: number = 0;
  let range: number = 0;
  let members: Arr<number> = null;
  let num_members: number = 0;
  let total_ops: number = 0;
  if (!fcinfo.args[0].isnull) {
    seed = BigInt.asUintN(64, DatumGetInt64(fcinfo.args[0].value));
  }
  if (fcinfo.args[1].isnull || DatumGetInt32(fcinfo.args[1].value) <= 0) {
    throw elog(21, $c, 618, 'test_random_operations')("invalid number of operations");
  }
  if (fcinfo.args[2].isnull || DatumGetInt32(fcinfo.args[2].value) < 0) {
    throw elog(21, $c, 620, 'test_random_operations')("invalid minimum value");
  }
  if (fcinfo.args[3].isnull || DatumGetInt32(fcinfo.args[3].value) < 0) {
    throw elog(21, $c, 622, 'test_random_operations')("invalid maximum value");
  }
  num_ops = DatumGetInt32(fcinfo.args[1].value);
  min_value = DatumGetInt32(fcinfo.args[2].value);
  max_value = DatumGetInt32(fcinfo.args[3].value);
  if (max_value < min_value) {
    throw elog(21, $c, 629, 'test_random_operations')("maximum value must be greater than or equal to minimum value");
  }
  const state_ = new pg_prng_state();
  pg_prng_seed(state_, seed);
  range = ((((max_value >>> 0) - (min_value >>> 0)) >>> 0) + 1) >>> 0;
  // There can be up to "num_ops" members added.  This is very unlikely,
  // still possible if all the operations hit the "0" case during phase 4
  // where multiple operation types are mixed together.
  members = numbers(Int32Array, num_ops);
  // Phase 1: Random insertions in first set
  for (let i: number = 0; i < Math.trunc(num_ops / 2); i++) {
    CHECK_FOR_INTERRUPTS();
    member = ((min_value >>> 0) + pg_prng_uint32(state_) % range) >>> 0 | 0;
    if (!bms_is_member(member, bms1)) {
      members[num_members++] = member;
    }
    bms1 = bms_add_member(bms1, member);
  }
  // Phase 2: Random insertions in second set
  for (let i: number = 0; i < Math.trunc(num_ops / 4); i++) {
    CHECK_FOR_INTERRUPTS();
    member = ((min_value >>> 0) + pg_prng_uint32(state_) % range) >>> 0 | 0;
    if (!bms_is_member(member, bms2)) {
      members[num_members++] = member;
    }
    bms2 = bms_add_member(bms2, member);
  }
  // Test union
  result = bms_union(bms1, bms2);
  if (result === null) {
    throw elog(21, $c, 667, 'test_random_operations')("%s was unexpectedly true in file \"%s\" line %u", "result", "src/test/contrib/test_bitmapset.c", 667);
  }
  // Verify union contains all members from first and second sets
  for (let i: number = 0; i < num_members; i++) {
    CHECK_FOR_INTERRUPTS();
    if (!bms_is_member(members[i], result)) {
      throw elog(21, $c, 675, 'test_random_operations')("union missing member %d, seed %lu", members[i], seed);
    }
  }
  bms_free(result);
  // Test intersection, checking that all the members in the result are from
  // both the first and second sets.
  result = bms_intersect(bms1, bms2);
  if (result !== null) {
    member = -1;
    while ((member = bms_next_member(result, member)) >= 0) {
      CHECK_FOR_INTERRUPTS();
      if (!bms_is_member(member, bms1) || !bms_is_member(member, bms2)) {
        throw elog(21, $c, 694, 'test_random_operations')("intersection contains invalid member %d, seed %lu", member, seed);
      }
    }
    bms_free(result);
  }
  // Phase 3: Test range operations
  result = null;
  for (let i: number = 0; i < num_ops; i++) {
    const lower: number = pg_prng_uint32(state_) % 100 | 0;
    const upper: number = ((lower >>> 0) + pg_prng_uint32(state_) % 20) >>> 0 | 0;
    CHECK_FOR_INTERRUPTS();
    result = bms_add_range(result, lower, upper);
  }
  if (result !== null) {
    if (!(bms_num_members(result) > 0)) {
      throw elog(21, $c, 713, 'test_random_operations')("%s was unexpectedly false in file \"%s\" line %u", "bms_num_members(result) > 0", "src/test/contrib/test_bitmapset.c", 713);
    }
    bms_free(result);
  }
  bms_free(bms1);
  bms_free(bms2);
  // Phase 4: mix of operations on a single set, cross-checking a bitmap
  // with a secondary state, "members".
  num_members = 0;
  for (let op: number = 0; op < num_ops; op++) {
    CHECK_FOR_INTERRUPTS();
    switch (pg_prng_uint32(state_) % 3) {
      case 0: // add
        member = ((min_value >>> 0) + pg_prng_uint32(state_) % range) >>> 0 | 0;
        if (!bms_is_member(member, bms)) {
          members[num_members++] = member;
        }
        bms = bms_add_member(bms, member);
        break;
      case 1: // delete
        if (num_members > 0) {
          const pos: number = pg_prng_uint32(state_) % (num_members >>> 0) | 0;
          member = members[pos];
          if (!bms_is_member(member, bms)) {
            throw elog(21, $c, 745, 'test_random_operations')("expected %d to be a valid member, seed %lu", member, seed);
          }
          bms = bms_del_member(bms, member);
          // Move the final array member at the position of the
          // member just deleted, reducing the array size by one.
          members[pos] = members[--num_members];
        }
        break;
      case 2: // test membership
        // Verify that bitmap contains all members
        for (let i: number = 0; i < num_members; i++) {
          if (!bms_is_member(members[i], bms)) {
            throw elog(21, $c, 762, 'test_random_operations')("missing member %d, seed %lu", members[i], seed);
          }
        }
        break;
    }
    total_ops++;
  }
  bms_free(bms);
  pfree(typed(members, "i32"));
  return Int32GetDatum(total_ops);
}

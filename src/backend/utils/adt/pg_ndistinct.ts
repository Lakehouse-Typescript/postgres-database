// pg_ndistinct.c
//   pg_ndistinct data type support.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/utils/adt/pg_ndistinct.c
import { lappend, lappend_int, list_free, list_free_deep } from '../../nodes/list.ts';
import { statext_ndistinct_deserialize, statext_ndistinct_serialize } from '../../statistics/mvdistinct.ts';
import { byteasend } from './bytea.ts';
import { pg_strtoint16_safe, pg_strtoint32_safe } from './numutils.ts';
import { errcode, errdetail, errmsg } from '../error/elog.ts';
import { pg_detoast_datum_packed } from '../fmgr/fmgr.ts';
import { freeJsonLexContext, makeJsonLexContextCstringLen, pg_parse_json } from '../../../common/jsonapi.ts';
import { appendStringInfo, appendStringInfoChar, appendStringInfoString, initStringInfo } from '../../../common/stringinfo.ts';
import { JSON_SEM_ACTION_FAILED, JSON_SUCCESS, JsonSemAction } from '../../../include/common/jsonapi.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { PG_UTF8 } from '../../../include/mb/pg_wchar.ts';
import { ErrorSaveContext } from '../../../include/nodes/miscnodes.ts';
import { T_ErrorSaveContext } from '../../../include/nodes/nodes.ts';
import { list_last_cell, list_length, list_nth, list_nth_int } from '../../../include/nodes/pg_list.inline.ts';
import { MVNDistinct, MVNDistinctItem, STATS_MAX_DIMENSIONS, STATS_NDISTINCT_MAGIC, STATS_NDISTINCT_TYPE_BASIC } from '../../../include/statistics/statistics.ts';
import { $, Datum, Layout, Ptr, Struct, allocOf, elemAt, numbers, toInt16 } from '../../../runtime/c.ts';
import { CStringGetDatum, DatumGetCString, DatumGetPointer } from '../../../runtime/datum.ts';
import { elog, ereport, errsave } from '../../../runtime/error.ts';
import { strcmp, strlen } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import type { AttrNumber } from '../../../include/access/attnum.ts';
import type { JsonLexContext, JsonParseErrorType, JsonTokenType } from '../../../include/common/jsonapi.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { List } from '../../../include/nodes/pg_list.ts';

/** Parsing state data */

export const NDIST_EXPECT_START: number = 0;
export const NDIST_EXPECT_ITEM: number = 1;
export const NDIST_EXPECT_KEY: number = 2;
export const NDIST_EXPECT_ATTNUM_LIST: number = 3;
export const NDIST_EXPECT_ATTNUM: number = 4;
export const NDIST_EXPECT_NDISTINCT: number = 5;
export const NDIST_EXPECT_COMPLETE: number = 6;

export type NDistinctSemanticState = number;

export class NDistinctParseState extends Struct {
  str: Ptr = null;
  state: number = 0;
  /** Accumulated complete MVNDistinctItems */
  distinct_items: List = null;
  escontext: Node = null;
  /** Item has "attributes" key */
  found_attributes: boolean = false;
  /** Item has "ndistinct" key */
  found_ndistinct: boolean = false;
  /** Accumulated attribute numbers */
  attnum_list: List = null;
  ndistinct: number = 0;
  $copy(s: any): void { this.str = s.str; this.state = s.state; this.distinct_items = s.distinct_items; this.escontext = s.escontext; this.found_attributes = s.found_attributes; this.found_ndistinct = s.found_ndistinct; this.attnum_list = s.attnum_list; this.ndistinct = s.ndistinct; }
  $clear(): void { this.str = null; this.state = 0; this.distinct_items = null; this.escontext = null; this.found_attributes = false; this.found_ndistinct = false; this.attnum_list = null; this.ndistinct = 0; }
  static at(p: NDistinctParseState, i: number): NDistinctParseState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["str", 0, "ptr", 0], ["state", 8, "e32", 0], ["distinct_items", 16, "ptr", 0], ["escontext", 24, "ptr", 0], ["found_attributes", 32, "bool", 0], ["found_ndistinct", 33, "bool", 0], ["attnum_list", 40, "ptr", 0], ["ndistinct", 48, "i32", 0]];
}

/** For error reports. */
const $c = 'pg_ndistinct.c';

// Parsing state data

// Accumulated complete MVNDistinctItems

// Item has "attributes" key

// Item has "ndistinct" key

// Accumulated attribute numbers

/**
 * Invoked at the start of each MVNDistinctItem.
 *
 * The entire JSON document should be one array of MVNDistinctItem objects.
 * If we are anywhere else in the document, it is an error.
 */
export function ndistinct_object_start(state_: any): JsonParseErrorType {
  const parse: NDistinctParseState = state_;
  switch (parse.state) {
    case NDIST_EXPECT_ITEM:
      // Now we expect to see attributes/ndistinct keys
      parse.state = NDIST_EXPECT_KEY;
      return JSON_SUCCESS;
    case NDIST_EXPECT_START:
      // pg_ndistinct must begin with a '['
      errsave(parse.escontext, $c, 73, 'ndistinct_object_start')?.(errcode(33685634), errmsg("malformed pg_ndistinct: \"%s\"", parse.str), errdetail("Initial element must be an array."));
      break;
    case NDIST_EXPECT_KEY:
      // In an object, expecting key
      errsave(parse.escontext, $c, 81, 'ndistinct_object_start')?.(errcode(33685634), errmsg("malformed pg_ndistinct: \"%s\"", parse.str), errdetail("A key was expected."));
      break;
    case NDIST_EXPECT_ATTNUM_LIST:
      // Just followed an "attributes" key
      errsave(parse.escontext, $c, 89, 'ndistinct_object_start')?.(errcode(33685634), errmsg("malformed pg_ndistinct: \"%s\"", parse.str), errdetail("Value of \"%s\" must be an array of attribute numbers.", "attributes"));
      break;
    case NDIST_EXPECT_ATTNUM:
      // In an attribute number list, expect only scalar integers
      errsave(parse.escontext, $c, 98, 'ndistinct_object_start')?.(errcode(33685634), errmsg("malformed pg_ndistinct: \"%s\"", parse.str), errdetail("Attribute lists can only contain attribute numbers."));
      break;
    case NDIST_EXPECT_NDISTINCT:
      // Just followed an "ndistinct" key
      errsave(parse.escontext, $c, 106, 'ndistinct_object_start')?.(errcode(33685634), errmsg("malformed pg_ndistinct: \"%s\"", parse.str), errdetail("Value of \"%s\" must be an integer.", "ndistinct"));
      break;
    default:
      throw elog(21, $c, 114, 'ndistinct_object_start')("object start of \"%s\" found in unexpected parse state: %d.", "pg_ndistinct", parse.state | 0);
      break;
  }
  return JSON_SEM_ACTION_FAILED;
}

/**
 * Invoked at the end of an object.
 *
 * Check to ensure that it was a complete MVNDistinctItem
 */
export function ndistinct_object_end(state_: any): JsonParseErrorType {
  const parse: NDistinctParseState = state_;
  let natts: number = 0;
  let item: MVNDistinctItem = null;
  if (parse.state !== NDIST_EXPECT_KEY) {
    throw elog(21, $c, 138, 'ndistinct_object_end')("object end of \"%s\" found in unexpected parse state: %d.", "pg_ndistinct", parse.state | 0);
  }
  if (!parse.found_attributes) {
    errsave(parse.escontext, $c, 144, 'ndistinct_object_end')?.(errcode(33685634), errmsg("malformed pg_ndistinct: \"%s\"", parse.str), errdetail("Item must contain \"%s\" key.", "attributes"));
    return JSON_SEM_ACTION_FAILED;
  }
  if (!parse.found_ndistinct) {
    errsave(parse.escontext, $c, 154, 'ndistinct_object_end')?.(errcode(33685634), errmsg("malformed pg_ndistinct: \"%s\"", parse.str), errdetail("Item must contain \"%s\" key.", "ndistinct"));
    return JSON_SEM_ACTION_FAILED;
  }
  // We need at least two attribute numbers for a ndistinct item, anything
  // less is malformed.
  natts = list_length(parse.attnum_list);
  if (natts < 2 || natts > STATS_MAX_DIMENSIONS) {
    errsave(parse.escontext, $c, 169, 'ndistinct_object_end')?.(errcode(33685634), errmsg("malformed pg_ndistinct: \"%s\"", parse.str), errdetail("The \"%s\" key must contain an array of at least %d and no more than %d attributes.", "attributes", 2, 8));
    return JSON_SEM_ACTION_FAILED;
  }
  // Create the MVNDistinctItem
  item = new MVNDistinctItem();
  item.nattributes = natts;
  item.attributes = numbers(Int16Array, natts);
  item.ndistinct = parse.ndistinct;
  for (let i: number = 0; i < natts; i++) {
    item.attributes[i] = toInt16(list_nth_int(parse.attnum_list, i));
  }
  parse.distinct_items = lappend(parse.distinct_items, item);
  // reset item state vars
  list_free(parse.attnum_list);
  parse.attnum_list = null;
  parse.ndistinct = 0;
  parse.found_attributes = false;
  parse.found_ndistinct = false;
  // Now we are looking for the next MVNDistinctItem
  parse.state = NDIST_EXPECT_ITEM;
  return JSON_SUCCESS;
}

/**
 * Invoked at the start of an array.
 *
 * ndistinct input format has two types of arrays, the outer MVNDistinctItem
 * array and the attribute number array within each MVNDistinctItem.
 */
export function ndistinct_array_start(state_: any): JsonParseErrorType {
  const parse: NDistinctParseState = state_;
  switch (parse.state) {
    case NDIST_EXPECT_ATTNUM_LIST:
      parse.state = NDIST_EXPECT_ATTNUM;
      break;
    case NDIST_EXPECT_START:
      parse.state = NDIST_EXPECT_ITEM;
      break;
    default:
      errsave(parse.escontext, $c, 223, 'ndistinct_array_start')?.(errcode(33685634), errmsg("malformed pg_ndistinct: \"%s\"", parse.str), errdetail("Array has been found at an unexpected location."));
      return JSON_SEM_ACTION_FAILED;
  }
  return JSON_SUCCESS;
}

/**
 * Invoked at the end of an array.
 *
 * Arrays can never be empty.
 */
export function ndistinct_array_end(state_: any): JsonParseErrorType {
  const parse: NDistinctParseState = state_;
  switch (parse.state) {
    case NDIST_EXPECT_ATTNUM:
      if (list_length(parse.attnum_list) > 0) {
        // The attribute number list is complete, look for more
        // MVNDistinctItem keys.
        parse.state = NDIST_EXPECT_KEY;
        return JSON_SUCCESS;
      }
      errsave(parse.escontext, $c, 257, 'ndistinct_array_end')?.(errcode(33685634), errmsg("malformed pg_ndistinct: \"%s\"", parse.str), errdetail("The \"%s\" key must be a non-empty array.", "attributes"));
      break;
    case NDIST_EXPECT_ITEM:
      if (list_length(parse.distinct_items) > 0) {
        // Item list is complete, we are done.
        parse.state = NDIST_EXPECT_COMPLETE;
        return JSON_SUCCESS;
      }
      errsave(parse.escontext, $c, 272, 'ndistinct_array_end')?.(errcode(33685634), errmsg("malformed pg_ndistinct: \"%s\"", parse.str), errdetail("Item array cannot be empty."));
      break;
    default:
      // This can only happen if a case was missed in
      // ndistinct_array_start().
      throw elog(21, $c, 284, 'ndistinct_array_end')("array end of \"%s\" found in unexpected parse state: %d.", "pg_ndistinct", parse.state | 0);
      break;
  }
  return JSON_SEM_ACTION_FAILED;
}

/**
 * Invoked at the start of a key/value field.
 *
 * The valid keys for the MVNDistinctItem object are:
 *   - attributes
 *   - ndistinct
 */
export function ndistinct_object_field_start(state_: any, fname: Ptr, isnull: boolean): JsonParseErrorType {
  const parse: NDistinctParseState = state_;
  if (strcmp(fname, $("attributes")) === 0) {
    if (parse.found_attributes) {
      errsave(parse.escontext, $c, 309, 'ndistinct_object_field_start')?.(errcode(33685634), errmsg("malformed pg_ndistinct: \"%s\"", parse.str), errdetail("Multiple \"%s\" keys are not allowed.", "attributes"));
      return JSON_SEM_ACTION_FAILED;
    }
    parse.found_attributes = true;
    parse.state = NDIST_EXPECT_ATTNUM_LIST;
    return JSON_SUCCESS;
  }
  if (strcmp(fname, $("ndistinct")) === 0) {
    if (parse.found_ndistinct) {
      errsave(parse.escontext, $c, 325, 'ndistinct_object_field_start')?.(errcode(33685634), errmsg("malformed pg_ndistinct: \"%s\"", parse.str), errdetail("Multiple \"%s\" keys are not allowed.", "ndistinct"));
      return JSON_SEM_ACTION_FAILED;
    }
    parse.found_ndistinct = true;
    parse.state = NDIST_EXPECT_NDISTINCT;
    return JSON_SUCCESS;
  }
  errsave(parse.escontext, $c, 337, 'ndistinct_object_field_start')?.(errcode(33685634), errmsg("malformed pg_ndistinct: \"%s\"", parse.str), errdetail("Only allowed keys are \"%s\" and \"%s\".", "attributes", "ndistinct"));
  return JSON_SEM_ACTION_FAILED;
}

/**
 * Invoked at the start of an array element.
 *
 * The overall structure of the datatype is an array, but there are also
 * arrays as the value of every attributes key.
 */
export function ndistinct_array_element_start(state_: any, isnull: boolean): JsonParseErrorType {
  const parse: NDistinctParseState = state_;
  switch (parse.state) {
    case NDIST_EXPECT_ATTNUM:
      if (!isnull) {
        return JSON_SUCCESS;
      }
      errsave(parse.escontext, $c, 363, 'ndistinct_array_element_start')?.(errcode(33685634), errmsg("malformed pg_ndistinct: \"%s\"", parse.str), errdetail("Attribute number array cannot be null."));
      break;
    case NDIST_EXPECT_ITEM:
      if (!isnull) {
        return JSON_SUCCESS;
      }
      errsave(parse.escontext, $c, 373, 'ndistinct_array_element_start')?.(errcode(33685634), errmsg("malformed pg_ndistinct: \"%s\"", parse.str), errdetail("Item list elements cannot be null."));
      break;
    default:
      throw elog(21, $c, 381, 'ndistinct_array_element_start')("array element start of \"%s\" found in unexpected parse state: %d.", "pg_ndistinct", parse.state | 0);
      break;
  }
  return JSON_SEM_ACTION_FAILED;
}

/**
 * Test for valid subsequent attribute number.
 *
 * If the previous value is positive, then current value must either be
 * greater than the previous value, or negative.
 *
 * If the previous value is negative, then the value must be less than
 * the previous value.
 *
 * Duplicate values are obviously not allowed, but that is already covered
 * by the rules listed above.
 */
export function valid_subsequent_attnum(prev: AttrNumber, cur: AttrNumber): boolean {
  if (prev > 0) {
    return cur > prev || cur < 0;
  }
  return cur < prev;
}

/**
 * Handle scalar events from the ndistinct input parser.
 *
 * Override integer parse error messages and replace them with errors
 * specific to the context.
 */
export function ndistinct_scalar(state_: any, token: Ptr, tokentype: JsonTokenType): JsonParseErrorType {
  const parse: NDistinctParseState = state_;
  let attnum: AttrNumber = 0;
  const escontext = new ErrorSaveContext();
  escontext.type = T_ErrorSaveContext;
  switch (parse.state) {
    case NDIST_EXPECT_ATTNUM:
      attnum = pg_strtoint16_safe(token, escontext as any as Node);
      if (escontext.error_occurred) {
        errsave(parse.escontext, $c, 433, 'ndistinct_scalar')?.(errcode(33685634), errmsg("malformed pg_ndistinct: \"%s\"", parse.str), errdetail("Key \"%s\" has an incorrect value.", "attributes"));
        return JSON_SEM_ACTION_FAILED;
      }
      // The attribute number cannot be zero a negative number beyond
      // the number of the possible expressions.
      if (attnum === 0 || attnum < 0 - STATS_MAX_DIMENSIONS) {
        errsave(parse.escontext, $c, 446, 'ndistinct_scalar')?.(errcode(33685634), errmsg("malformed pg_ndistinct: \"%s\"", parse.str), errdetail("Invalid \"%s\" element has been found: %d.", "attributes", attnum));
        return JSON_SEM_ACTION_FAILED;
      }
      if (list_length(parse.attnum_list) > 0) {
        const prev: AttrNumber = toInt16(list_last_cell(parse.attnum_list).int_value);
        if (!valid_subsequent_attnum(prev, attnum)) {
          errsave(parse.escontext, $c, 460, 'ndistinct_scalar')?.(errcode(33685634), errmsg("malformed pg_ndistinct: \"%s\"", parse.str), errdetail("Invalid \"%s\" element has been found: %d cannot follow %d.", "attributes", attnum, prev));
          return JSON_SEM_ACTION_FAILED;
        }
      }
      parse.attnum_list = lappend_int(parse.attnum_list, attnum);
      return JSON_SUCCESS;
    case NDIST_EXPECT_NDISTINCT:
      // While the structure dictates that ndistinct is a double
      // precision floating point, it has always been an integer in the
      // output generated.  Therefore, we parse it as an integer here.
      parse.ndistinct = pg_strtoint32_safe(token, escontext as any as Node);
      if (!escontext.error_occurred) {
        parse.state = NDIST_EXPECT_KEY;
        return JSON_SUCCESS;
      }
      errsave(parse.escontext, $c, 487, 'ndistinct_scalar')?.(errcode(33685634), errmsg("malformed pg_ndistinct: \"%s\"", parse.str), errdetail("Key \"%s\" has an incorrect value.", "ndistinct"));
      break;
    default:
      errsave(parse.escontext, $c, 495, 'ndistinct_scalar')?.(errcode(33685634), errmsg("malformed pg_ndistinct: \"%s\"", parse.str), errdetail("Unexpected scalar has been found."));
      break;
  }
  return JSON_SEM_ACTION_FAILED;
}

/**
 * Compare the attribute arrays of two MVNDistinctItem values,
 * looking for duplicate sets. Return true if a duplicate set is found.
 *
 * The arrays are required to be in canonical order (all positive numbers
 * in ascending order first, followed by all negative numbers in descending
 * order) so it's safe to compare the attrnums in order, stopping at the
 * first difference.
 */
export function item_attributes_eq(a: MVNDistinctItem, b: MVNDistinctItem): boolean {
  if (a.nattributes !== b.nattributes) {
    return false;
  }
  for (let i: number = 0; i < a.nattributes; i++) {
    if (a.attributes[i] !== b.attributes[i]) {
      return false;
    }
  }
  return true;
}

/**
 * Ensure that an attribute number appears as one of the attribute numbers
 * in a MVNDistinctItem.
 */
export function item_has_attnum(item: MVNDistinctItem, attnum: AttrNumber): boolean {
  for (let i: number = 0; i < item.nattributes; i++) {
    if (attnum === item.attributes[i]) {
      return true;
    }
  }
  return false;
}

/**
 * Ensure that the attributes in MVNDistinctItem A are a subset of the
 * reference MVNDistinctItem B.
 */
export function item_is_attnum_subset(item: MVNDistinctItem, refitem: MVNDistinctItem): boolean {
  for (let i: number = 0; i < item.nattributes; i++) {
    if (!item_has_attnum(refitem, item.attributes[i])) {
      return false;
    }
  }
  return true;
}

/**
 * Generate a string representing an array of attribute numbers.
 *
 * Freeing the allocated string is the responsibility of the caller.
 */
export function item_attnum_list(item: MVNDistinctItem): Ptr {
  const str = new StringInfoData();
  initStringInfo(str);
  appendStringInfo(str, "%d", item.attributes[0]);
  for (let i: number = 1; i < item.nattributes; i++) {
    appendStringInfo(str, ", %d", item.attributes[i]);
  }
  return str.data;
}

/**
 * Attempt to build and serialize the MVNDistinct object.
 *
 * This can only be executed after the completion of the JSON parsing.
 *
 * In the event of an error, set the error context and return NULL.
 */
export function build_mvndistinct(parse: NDistinctParseState, str: Ptr): Ptr {
  let ndistinct: MVNDistinct = null;
  const nitems: number = list_length(parse.distinct_items);
  let bytes: Ptr = null;
  let item_most_attrs: number = 0;
  let item_most_attrs_idx: number = 0;
  switch (parse.state) {
    case NDIST_EXPECT_COMPLETE:
      // Parsing has ended correctly and we should have a list of items.
      // If we don't, something has been done wrong in one of the
      // earlier parsing steps.
      if (nitems === 0) {
        throw elog(21, $c, 606, 'build_mvndistinct')("cannot have empty item list after parsing success.");
      }
      break;
    case NDIST_EXPECT_START:
      // blank
      errsave(parse.escontext, $c, 612, 'build_mvndistinct')?.(errcode(33685634), errmsg("malformed pg_ndistinct: \"%s\"", str), errdetail("Value cannot be empty."));
      return null;
    default:
      // Unexpected end-state.
      errsave(parse.escontext, $c, 620, 'build_mvndistinct')?.(errcode(33685634), errmsg("malformed pg_ndistinct: \"%s\"", str), errdetail("Unexpected end state has been found: %d.", parse.state));
      return null;
  }
  ndistinct = allocOf(MVNDistinct, 16 /* items */ + nitems * MVNDistinctItem.$size);
  ndistinct.magic = STATS_NDISTINCT_MAGIC;
  ndistinct.type = STATS_NDISTINCT_TYPE_BASIC;
  ndistinct.nitems = nitems >>> 0;
  for (let i: number = 0; i < nitems; i++) {
    const item: MVNDistinctItem = list_nth(parse.distinct_items, i);
    // Ensure that this item does not duplicate the attributes of any
    // pre-existing item.
    for (let j: number = 0; j < i; j++) {
      if (item_attributes_eq(item, ndistinct.items[j])) {
        const s: Ptr = item_attnum_list(item);
        errsave(parse.escontext, $c, 648, 'build_mvndistinct')?.(errcode(33685634), errmsg("malformed pg_ndistinct: \"%s\"", str), errdetail("Duplicated \"%s\" array has been found: [%s].", "attributes", s));
        pfree(s);
        return null;
      }
    }
    ndistinct.items[i].ndistinct = item.ndistinct;
    ndistinct.items[i].nattributes = item.nattributes;
    // This transfers free-ing responsibility from the distinct_items list
    // to the ndistinct object.
    ndistinct.items[i].attributes = item.attributes;
    // Keep track of the first longest attribute list. All other attribute
    // lists must be a subset of this list.
    if (item.nattributes > item_most_attrs) {
      item_most_attrs = item.nattributes;
      item_most_attrs_idx = i;
    }
  }
  // Verify that all the sets of attribute numbers are a proper subset of
  // the longest set recorded.  This acts as an extra sanity check based on
  // the input given.  Note that this still needs to be cross-checked with
  // the extended statistics objects this would be assigned to, but it
  // provides one extra layer of protection.
  for (let i: number = 0; i < nitems; i++) {
    if (i === item_most_attrs_idx) {
      continue;
    }
    if (!item_is_attnum_subset(ndistinct.items[i], ndistinct.items[item_most_attrs_idx])) {
      const item: MVNDistinctItem = ndistinct.items[i];
      const refitem: MVNDistinctItem = ndistinct.items[item_most_attrs_idx];
      const item_list: Ptr = item_attnum_list(item);
      const refitem_list: Ptr = item_attnum_list(refitem);
      errsave(parse.escontext, $c, 698, 'build_mvndistinct')?.(errcode(33685634), errmsg("malformed pg_ndistinct: \"%s\"", str), errdetail("\"%s\" array [%s] must be a subset of array [%s].", "attributes", item_list, refitem_list));
      pfree(item_list);
      pfree(refitem_list);
      return null;
    }
  }
  bytes = statext_ndistinct_serialize(ndistinct);
  // Free the attribute lists, before the ndistinct itself.
  for (let i: number = 0; i < nitems; i++) {
    pfree(ndistinct.items[i].attributes);
  }
  pfree(ndistinct);
  return bytes;
}

/**
 * pg_ndistinct_in
 *   input routine for type pg_ndistinct.
 */
export function pg_ndistinct_in(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: Ptr = DatumGetCString(fcinfo.args[0].value);
  let result: JsonParseErrorType = 0;
  let lex: JsonLexContext = null;
  let bytes: Ptr = null;
  const parse_state = new NDistinctParseState();
  // initialize semantic state
  parse_state.str = str;
  parse_state.state = NDIST_EXPECT_START;
  parse_state.distinct_items = null;
  parse_state.escontext = fcinfo.context;
  parse_state.found_attributes = false;
  parse_state.found_ndistinct = false;
  parse_state.attnum_list = null;
  parse_state.ndistinct = 0;
  const sem_action = new JsonSemAction();
  // set callbacks
  sem_action.semstate = parse_state;
  sem_action.object_start = ndistinct_object_start;
  sem_action.object_end = ndistinct_object_end;
  sem_action.array_start = ndistinct_array_start;
  sem_action.array_end = ndistinct_array_end;
  sem_action.object_field_start = ndistinct_object_field_start;
  sem_action.object_field_end = null;
  sem_action.array_element_start = ndistinct_array_element_start;
  sem_action.array_element_end = null;
  sem_action.scalar = ndistinct_scalar;
  lex = makeJsonLexContextCstringLen(null, str, strlen(str), PG_UTF8, true);
  result = pg_parse_json(lex, sem_action);
  freeJsonLexContext(lex);
  if (result === JSON_SUCCESS) {
    bytes = build_mvndistinct(parse_state, str);
  }
  list_free(parse_state.attnum_list);
  list_free_deep(parse_state.distinct_items);
  if (bytes) {
    return bytes ?? 0;
  }
  // If escontext already set, just use that. Anything else is a generic
  // JSON parse error.
  if (!(parse_state.escontext !== null && parse_state.escontext.type === T_ErrorSaveContext && (parse_state.escontext as any as ErrorSaveContext).error_occurred)) {
    errsave(parse_state.escontext, $c, 777, 'pg_ndistinct_in')?.(errcode(33685634), errmsg("malformed pg_ndistinct: \"%s\"", str), errdetail("Input data must be valid JSON."));
  }
  fcinfo.isnull = true;
  return 0;
}

/**
 * pg_ndistinct_out
 *   output routine for type pg_ndistinct
 *
 * Produces a human-readable representation of the value.
 */
export function pg_ndistinct_out(fcinfo: FunctionCallInfoBaseData): Datum {
  const data: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const ndist: MVNDistinct = statext_ndistinct_deserialize(data);
  let i: number = 0;
  const str = new StringInfoData();
  initStringInfo(str);
  appendStringInfoChar(str, 91 /* '[' */);
  for (i = 0; i >>> 0 < ndist.nitems; i++) {
    const item = ndist.items[i].$clone();
    if (i > 0) {
      appendStringInfoString(str, $(", "));
    }
    if (item.nattributes <= 0) {
      throw elog(21, $c, 810, 'pg_ndistinct_out')("invalid zero-length attribute array in MVNDistinct");
    }
    appendStringInfo(str, "{\"attributes\": [%d", item.attributes[0]);
    for (let j: number = 1; j < item.nattributes; j++) {
      appendStringInfo(str, ", %d", item.attributes[j]);
    }
    appendStringInfo(str, "], \"ndistinct\": %d}", Math.trunc(item.ndistinct));
  }
  appendStringInfoChar(str, 93 /* ']' */);
  return CStringGetDatum(str.data);
}

/**
 * pg_ndistinct_recv
 *   binary input routine for type pg_ndistinct
 */
export function pg_ndistinct_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 834, 'pg_ndistinct_recv')(errcode(1088), errmsg("cannot accept a value of type %s", "pg_ndistinct"));
  return 0; // keep compiler quiet
}

/**
 * pg_ndistinct_send
 *   binary output routine for type pg_ndistinct
 *
 * n-distinct is serialized into a bytea value, so let's send that.
 */
export function pg_ndistinct_send(fcinfo: FunctionCallInfoBaseData): Datum {
  return byteasend(fcinfo);
}

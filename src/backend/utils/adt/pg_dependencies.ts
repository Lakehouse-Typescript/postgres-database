// pg_dependencies.c
//   pg_dependencies data type support.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/utils/adt/pg_dependencies.c
import { lappend, lappend_int, list_free, list_free_deep } from '../../nodes/list.ts';
import { statext_dependencies_deserialize, statext_dependencies_serialize } from '../../statistics/dependencies.ts';
import { byteasend } from './bytea.ts';
import { float8in_internal } from './float.ts';
import { pg_strtoint16_safe } from './numutils.ts';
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
import { MVDependencies, MVDependency, STATS_DEPS_MAGIC, STATS_DEPS_TYPE_BASIC, STATS_MAX_DIMENSIONS } from '../../../include/statistics/statistics.ts';
import { $, Datum, Layout, Ptr, Struct, allocOf, elemAt, toInt16 } from '../../../runtime/c.ts';
import { CStringGetDatum, DatumGetCString, DatumGetPointer } from '../../../runtime/datum.ts';
import { elog, ereport, errsave } from '../../../runtime/error.ts';
import { strcmp, strlen } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import type { AttrNumber } from '../../../include/access/attnum.ts';
import type { JsonLexContext, JsonParseErrorType, JsonTokenType } from '../../../include/common/jsonapi.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { List } from '../../../include/nodes/pg_list.ts';

export const DEPS_EXPECT_START: number = 0;
export const DEPS_EXPECT_ITEM: number = 1;
export const DEPS_EXPECT_KEY: number = 2;
export const DEPS_EXPECT_ATTNUM_LIST: number = 3;
export const DEPS_EXPECT_ATTNUM: number = 4;
export const DEPS_EXPECT_DEPENDENCY: number = 5;
export const DEPS_EXPECT_DEGREE: number = 6;
export const DEPS_PARSE_COMPLETE: number = 7;

export type DependenciesSemanticState = number;

export class DependenciesParseState extends Struct {
  str: Ptr = null;
  state: number = 0;
  dependency_list: List = null;
  escontext: Node = null;
  /** Item has an attributes key */
  found_attributes: boolean = false;
  /** Item has an dependency key */
  found_dependency: boolean = false;
  /** Item has degree key */
  found_degree: boolean = false;
  /** Accumulated attribute numbers */
  attnum_list: List = null;
  dependency: AttrNumber = 0;
  degree: number = 0;
  $copy(s: any): void { this.str = s.str; this.state = s.state; this.dependency_list = s.dependency_list; this.escontext = s.escontext; this.found_attributes = s.found_attributes; this.found_dependency = s.found_dependency; this.found_degree = s.found_degree; this.attnum_list = s.attnum_list; this.dependency = s.dependency; this.degree = s.degree; }
  $clear(): void { this.str = null; this.state = 0; this.dependency_list = null; this.escontext = null; this.found_attributes = false; this.found_dependency = false; this.found_degree = false; this.attnum_list = null; this.dependency = 0; this.degree = 0; }
  static at(p: DependenciesParseState, i: number): DependenciesParseState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["str", 0, "ptr", 0], ["state", 8, "e32", 0], ["dependency_list", 16, "ptr", 0], ["escontext", 24, "ptr", 0], ["found_attributes", 32, "bool", 0], ["found_dependency", 33, "bool", 0], ["found_degree", 34, "bool", 0], ["attnum_list", 40, "ptr", 0], ["dependency", 48, "i16", 0], ["degree", 56, "f64", 0]];
}

/** For error reports. */
const $c = 'pg_dependencies.c';

// Item has an attributes key

// Item has an dependency key

// Item has degree key

// Accumulated attribute numbers

/**
 * Invoked at the start of each MVDependency object.
 *
 * The entire JSON document should be one array of MVDependency objects.
 *
 * If we are anywhere else in the document, it's an error.
 */
export function dependencies_object_start(state_: any): JsonParseErrorType {
  const parse: DependenciesParseState = state_;
  switch (parse.state) {
    case DEPS_EXPECT_ITEM:
      // Now we expect to see attributes/dependency/degree keys
      parse.state = DEPS_EXPECT_KEY;
      return JSON_SUCCESS;
    case DEPS_EXPECT_START:
      // pg_dependencies must begin with a '['
      errsave(parse.escontext, $c, 77, 'dependencies_object_start')?.(errcode(33685634), errmsg("malformed pg_dependencies: \"%s\"", parse.str), errdetail("Initial element must be an array."));
      break;
    case DEPS_EXPECT_KEY:
      // In an object, expecting key
      errsave(parse.escontext, $c, 85, 'dependencies_object_start')?.(errcode(33685634), errmsg("malformed pg_dependencies: \"%s\"", parse.str), errdetail("A key was expected."));
      break;
    case DEPS_EXPECT_ATTNUM_LIST:
      // Just followed an "attributes": key
      errsave(parse.escontext, $c, 93, 'dependencies_object_start')?.(errcode(33685634), errmsg("malformed pg_dependencies: \"%s\"", parse.str), errdetail("Value of \"%s\" must be an array of attribute numbers.", "attributes"));
      break;
    case DEPS_EXPECT_ATTNUM:
      // In an attribute number list, expect only scalar integers
      errsave(parse.escontext, $c, 102, 'dependencies_object_start')?.(errcode(33685634), errmsg("malformed pg_dependencies: \"%s\"", parse.str), errdetail("Attribute lists can only contain attribute numbers."));
      break;
    case DEPS_EXPECT_DEPENDENCY:
      // Just followed a "dependency" key
      errsave(parse.escontext, $c, 110, 'dependencies_object_start')?.(errcode(33685634), errmsg("malformed pg_dependencies: \"%s\"", parse.str), errdetail("Value of \"%s\" must be an integer.", "dependency"));
      break;
    case DEPS_EXPECT_DEGREE:
      // Just followed a "degree" key
      errsave(parse.escontext, $c, 119, 'dependencies_object_start')?.(errcode(33685634), errmsg("malformed pg_dependencies: \"%s\"", parse.str), errdetail("Value of \"%s\" must be an integer.", "degree"));
      break;
    default:
      throw elog(21, $c, 127, 'dependencies_object_start')("object start of \"%s\" found in unexpected parse state: %d.", "pg_dependencies", parse.state | 0);
      break;
  }
  return JSON_SEM_ACTION_FAILED;
}

/**
 * Invoked at the end of an object.
 *
 * Handle the end of an MVDependency object's JSON representation.
 */
export function dependencies_object_end(state_: any): JsonParseErrorType {
  const parse: DependenciesParseState = state_;
  let dep: MVDependency = null;
  let natts: number = 0;
  if (parse.state !== DEPS_EXPECT_KEY) {
    throw elog(21, $c, 151, 'dependencies_object_end')("object end of \"%s\" found in unexpected parse state: %d.", "pg_dependencies", parse.state | 0);
  }
  if (!parse.found_attributes) {
    errsave(parse.escontext, $c, 157, 'dependencies_object_end')?.(errcode(33685634), errmsg("malformed pg_dependencies: \"%s\"", parse.str), errdetail("Item must contain \"%s\" key.", "attributes"));
    return JSON_SEM_ACTION_FAILED;
  }
  if (!parse.found_dependency) {
    errsave(parse.escontext, $c, 167, 'dependencies_object_end')?.(errcode(33685634), errmsg("malformed pg_dependencies: \"%s\"", parse.str), errdetail("Item must contain \"%s\" key.", "dependency"));
    return JSON_SEM_ACTION_FAILED;
  }
  if (!parse.found_degree) {
    errsave(parse.escontext, $c, 177, 'dependencies_object_end')?.(errcode(33685634), errmsg("malformed pg_dependencies: \"%s\"", parse.str), errdetail("Item must contain \"%s\" key.", "degree"));
    return JSON_SEM_ACTION_FAILED;
  }
  // We need at least one attribute number in a dependencies item, anything
  // less is malformed.
  natts = list_length(parse.attnum_list);
  if (natts < 1 || natts > STATS_MAX_DIMENSIONS - 1) {
    errsave(parse.escontext, $c, 192, 'dependencies_object_end')?.(errcode(33685634), errmsg("malformed pg_dependencies: \"%s\"", parse.str), errdetail("The \"%s\" key must contain an array of at least %d and no more than %d elements.", "attributes", 1, 7));
    return JSON_SEM_ACTION_FAILED;
  }
  // Allocate enough space for the dependency, the attribute numbers in the
  // list and the final attribute number for the dependency.
  dep = allocOf(MVDependency, 10 /* attributes */ + (natts + 1) * 2);
  dep.nattributes = toInt16(natts + 1);
  dep.attributes[natts] = parse.dependency;
  dep.degree = parse.degree;
  // Assign attribute numbers to the attributes array, comparing each one
  // against the dependency attribute to ensure that there are no matches.
  for (let i: number = 0; i < natts; i++) {
    dep.attributes[i] = toInt16(list_nth_int(parse.attnum_list, i));
    if (dep.attributes[i] === parse.dependency) {
      errsave(parse.escontext, $c, 220, 'dependencies_object_end')?.(errcode(33685634), errmsg("malformed pg_dependencies: \"%s\"", parse.str), errdetail("Item \"%s\" with value %d has been found in the \"%s\" list.", "dependency", parse.dependency, "attributes"));
      return JSON_SEM_ACTION_FAILED;
    }
  }
  parse.dependency_list = lappend(parse.dependency_list, dep);
  // Reset dependency item state variables to look for the next
  // MVDependency.
  list_free(parse.attnum_list);
  parse.attnum_list = null;
  parse.dependency = 0;
  parse.degree = 0;
  parse.found_attributes = false;
  parse.found_dependency = false;
  parse.found_degree = false;
  parse.state = DEPS_EXPECT_ITEM;
  return JSON_SUCCESS;
}

/**
 * Invoked at the start of an array.
 *
 * Dependency input format does not have arrays, so any array elements
 * encountered are an error.
 */
export function dependencies_array_start(state_: any): JsonParseErrorType {
  const parse: DependenciesParseState = state_;
  switch (parse.state) {
    case DEPS_EXPECT_ATTNUM_LIST:
      parse.state = DEPS_EXPECT_ATTNUM;
      break;
    case DEPS_EXPECT_START:
      parse.state = DEPS_EXPECT_ITEM;
      break;
    default:
      errsave(parse.escontext, $c, 268, 'dependencies_array_start')?.(errcode(33685634), errmsg("malformed pg_dependencies: \"%s\"", parse.str), errdetail("Array has been found at an unexpected location."));
      return JSON_SEM_ACTION_FAILED;
  }
  return JSON_SUCCESS;
}

/**
 * Invoked at the end of an array.
 *
 * Either the end of an attribute number list or the whole object.
 */
export function dependencies_array_end(state_: any): JsonParseErrorType {
  const parse: DependenciesParseState = state_;
  switch (parse.state) {
    case DEPS_EXPECT_ATTNUM:
      if (list_length(parse.attnum_list) > 0) {
        parse.state = DEPS_EXPECT_KEY;
        return JSON_SUCCESS;
      }
      errsave(parse.escontext, $c, 297, 'dependencies_array_end')?.(errcode(33685634), errmsg("malformed pg_dependencies: \"%s\"", parse.str), errdetail("The \"%s\" key must be a non-empty array.", "attributes"));
      break;
    case DEPS_EXPECT_ITEM:
      if (list_length(parse.dependency_list) > 0) {
        parse.state = DEPS_PARSE_COMPLETE;
        return JSON_SUCCESS;
      }
      errsave(parse.escontext, $c, 311, 'dependencies_array_end')?.(errcode(33685634), errmsg("malformed pg_dependencies: \"%s\"", parse.str), errdetail("Item array cannot be empty."));
      break;
    default:
      // This can only happen if a case was missed in
      // dependencies_array_start().
      throw elog(21, $c, 323, 'dependencies_array_end')("array end of \"%s\" found in unexpected parse state: %d.", "pg_dependencies", parse.state | 0);
      break;
  }
  return JSON_SEM_ACTION_FAILED;
}

/**
 * Invoked at the start of a key/value field.
 *
 * The valid keys for the MVDependency object are:
 *   - attributes
 *   - dependency
 *   - degree
 */
export function dependencies_object_field_start(state_: any, fname: Ptr, isnull: boolean): JsonParseErrorType {
  const parse: DependenciesParseState = state_;
  if (strcmp(fname, $("attributes")) === 0) {
    if (parse.found_attributes) {
      errsave(parse.escontext, $c, 348, 'dependencies_object_field_start')?.(errcode(33685634), errmsg("malformed pg_dependencies: \"%s\"", parse.str), errdetail("Multiple \"%s\" keys are not allowed.", "attributes"));
      return JSON_SEM_ACTION_FAILED;
    }
    parse.found_attributes = true;
    parse.state = DEPS_EXPECT_ATTNUM_LIST;
    return JSON_SUCCESS;
  }
  if (strcmp(fname, $("dependency")) === 0) {
    if (parse.found_dependency) {
      errsave(parse.escontext, $c, 365, 'dependencies_object_field_start')?.(errcode(33685634), errmsg("malformed pg_dependencies: \"%s\"", parse.str), errdetail("Multiple \"%s\" keys are not allowed.", "dependency"));
      return JSON_SEM_ACTION_FAILED;
    }
    parse.found_dependency = true;
    parse.state = DEPS_EXPECT_DEPENDENCY;
    return JSON_SUCCESS;
  }
  if (strcmp(fname, $("degree")) === 0) {
    if (parse.found_degree) {
      errsave(parse.escontext, $c, 382, 'dependencies_object_field_start')?.(errcode(33685634), errmsg("malformed pg_dependencies: \"%s\"", parse.str), errdetail("Multiple \"%s\" keys are not allowed.", "degree"));
      return JSON_SEM_ACTION_FAILED;
    }
    parse.found_degree = true;
    parse.state = DEPS_EXPECT_DEGREE;
    return JSON_SUCCESS;
  }
  errsave(parse.escontext, $c, 395, 'dependencies_object_field_start')?.(errcode(33685634), errmsg("malformed pg_dependencies: \"%s\"", parse.str), errdetail("Only allowed keys are \"%s\", \"%s\", and \"%s\".", "attributes", "dependency", "degree"));
  return JSON_SEM_ACTION_FAILED;
}

/**
 * Invoked at the start of an array element.
 *
 * pg_dependencies input format does not have arrays, so any array elements
 * encountered are an error.
 */
export function dependencies_array_element_start(state_: any, isnull: boolean): JsonParseErrorType {
  const parse: DependenciesParseState = state_;
  switch (parse.state) {
    case DEPS_EXPECT_ATTNUM:
      if (!isnull) {
        return JSON_SUCCESS;
      }
      errsave(parse.escontext, $c, 422, 'dependencies_array_element_start')?.(errcode(33685634), errmsg("malformed pg_dependencies: \"%s\"", parse.str), errdetail("Attribute number array cannot be null."));
      break;
    case DEPS_EXPECT_ITEM:
      if (!isnull) {
        return JSON_SUCCESS;
      }
      errsave(parse.escontext, $c, 432, 'dependencies_array_element_start')?.(errcode(33685634), errmsg("malformed pg_dependencies: \"%s\"", parse.str), errdetail("Item list elements cannot be null."));
      break;
    default:
      throw elog(21, $c, 439, 'dependencies_array_element_start')("array element start of \"%s\" found in unexpected parse state: %d.", "pg_dependencies", parse.state | 0);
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
 * Duplicate values are not allowed; that is already covered by the rules
 * described above.
 */
export function valid_subsequent_attnum(prev: AttrNumber, cur: AttrNumber): boolean {
  if (prev > 0) {
    return cur > prev || cur < 0;
  }
  return cur < prev;
}

/**
 * Handle scalar events from the dependencies input parser.
 *
 * There is only one case where we will encounter a scalar, and that is the
 * dependency degree for the previous object key.
 */
export function dependencies_scalar(state_: any, token: Ptr, tokentype: JsonTokenType): JsonParseErrorType {
  const parse: DependenciesParseState = state_;
  let attnum: AttrNumber = 0;
  const escontext = new ErrorSaveContext();
  escontext.type = T_ErrorSaveContext;
  switch (parse.state) {
    case DEPS_EXPECT_ATTNUM:
      attnum = pg_strtoint16_safe(token, escontext as any as Node);
      if (escontext.error_occurred) {
        errsave(parse.escontext, $c, 491, 'dependencies_scalar')?.(errcode(33685634), errmsg("malformed pg_dependencies: \"%s\"", parse.str), errdetail("Key \"%s\" has an incorrect value.", "attributes"));
        return JSON_SEM_ACTION_FAILED;
      }
      // An attribute number cannot be zero or a negative number beyond
      // the number of the possible expressions.
      if (attnum === 0 || attnum < 0 - STATS_MAX_DIMENSIONS) {
        errsave(parse.escontext, $c, 504, 'dependencies_scalar')?.(errcode(33685634), errmsg("malformed pg_dependencies: \"%s\"", parse.str), errdetail("Invalid \"%s\" element has been found: %d.", "attributes", attnum));
        return JSON_SEM_ACTION_FAILED;
      }
      if (parse.attnum_list !== null) {
        const prev: AttrNumber = toInt16(list_last_cell(parse.attnum_list).int_value);
        if (!valid_subsequent_attnum(prev, attnum)) {
          errsave(parse.escontext, $c, 518, 'dependencies_scalar')?.(errcode(33685634), errmsg("malformed pg_dependencies: \"%s\"", parse.str), errdetail("Invalid \"%s\" element has been found: %d cannot follow %d.", "attributes", attnum, prev));
          return JSON_SEM_ACTION_FAILED;
        }
      }
      parse.attnum_list = lappend_int(parse.attnum_list, attnum);
      return JSON_SUCCESS;
    case DEPS_EXPECT_DEPENDENCY:
      parse.dependency = pg_strtoint16_safe(token, escontext as any as Node);
      if (escontext.error_occurred) {
        errsave(parse.escontext, $c, 536, 'dependencies_scalar')?.(errcode(33685634), errmsg("malformed pg_dependencies: \"%s\"", parse.str), errdetail("Key \"%s\" has an incorrect value.", "dependency"));
        return JSON_SEM_ACTION_FAILED;
      }
      // The dependency attribute number cannot be zero or a negative
      // number beyond the number of the possible expressions.
      if (parse.dependency === 0 || parse.dependency < 0 - STATS_MAX_DIMENSIONS) {
        errsave(parse.escontext, $c, 549, 'dependencies_scalar')?.(errcode(33685634), errmsg("malformed pg_dependencies: \"%s\"", parse.str), errdetail("Key \"%s\" has an incorrect value: %d.", "dependency", parse.dependency));
        return JSON_SEM_ACTION_FAILED;
      }
      parse.state = DEPS_EXPECT_KEY;
      return JSON_SUCCESS;
    case DEPS_EXPECT_DEGREE:
      parse.degree = float8in_internal(token, null, $("double"), token, escontext as any as Node);
      if (escontext.error_occurred) {
        errsave(parse.escontext, $c, 566, 'dependencies_scalar')?.(errcode(33685634), errmsg("malformed pg_dependencies: \"%s\"", parse.str), errdetail("Key \"%s\" has an incorrect value.", "degree"));
        return JSON_SEM_ACTION_FAILED;
      }
      parse.state = DEPS_EXPECT_KEY;
      return JSON_SUCCESS;
    default:
      errsave(parse.escontext, $c, 577, 'dependencies_scalar')?.(errcode(33685634), errmsg("malformed pg_dependencies: \"%s\"", parse.str), errdetail("Unexpected scalar has been found."));
      break;
  }
  return JSON_SEM_ACTION_FAILED;
}

/**
 * Compare the attribute arrays of two MVDependency values,
 * looking for duplicated sets.
 */
export function dep_attributes_eq(a: MVDependency, b: MVDependency): boolean {
  let i: number = 0;
  if (a.nattributes !== b.nattributes) {
    return false;
  }
  for (i = 0; i < a.nattributes; i++) {
    if (a.attributes[i] !== b.attributes[i]) {
      return false;
    }
  }
  return true;
}

/**
 * Generate a string representing an array of attribute numbers.
 * Internally, the dependency attribute is the last element, so we
 * leave that off.
 *
 * Freeing the allocated string is the responsibility of the caller.
 */
export function dep_attnum_list(item: MVDependency): Ptr {
  const str = new StringInfoData();
  initStringInfo(str);
  appendStringInfo(str, "%d", item.attributes[0]);
  for (let i: number = 1; i < item.nattributes - 1; i++) {
    appendStringInfo(str, ", %d", item.attributes[i]);
  }
  return str.data;
}

/** Return the dependency, which is the last attribute element. */
export function dep_attnum_dependency(item: MVDependency): AttrNumber {
  return item.attributes[item.nattributes - 1];
}

/**
 * Attempt to build and serialize the MVDependencies object.
 *
 * This can only be executed after the completion of the JSON parsing.
 *
 * In the event of an error, set the error context and return NULL.
 */
export function build_mvdependencies(parse: DependenciesParseState, str: Ptr): Ptr {
  const ndeps: number = list_length(parse.dependency_list);
  let mvdeps: MVDependencies = null;
  let bytes: Ptr = null;
  switch (parse.state) {
    case DEPS_PARSE_COMPLETE:
      // Parse ended in the expected place.  We should have a list of
      // items, but if we do not there is an issue with one of the
      // earlier parse steps.
      if (ndeps === 0) {
        throw elog(21, $c, 664, 'build_mvdependencies')("pg_dependencies parsing claims success with an empty item list.");
      }
      break;
    case DEPS_EXPECT_START:
      // blank
      errsave(parse.escontext, $c, 670, 'build_mvdependencies')?.(errcode(33685634), errmsg("malformed pg_dependencies: \"%s\"", str), errdetail("Value cannot be empty."));
      return null;
    default:
      // Unexpected end-state.
      errsave(parse.escontext, $c, 678, 'build_mvdependencies')?.(errcode(33685634), errmsg("malformed pg_dependencies: \"%s\"", str), errdetail("Unexpected end state has been found: %d.", parse.state));
      return null;
  }
  mvdeps = allocOf(MVDependencies, 16 /* deps */ + ndeps * 8);
  mvdeps.magic = STATS_DEPS_MAGIC;
  mvdeps.type = STATS_DEPS_TYPE_BASIC;
  mvdeps.ndeps = ndeps >>> 0;
  for (let i: number = 0; i < ndeps; i++) {
    // Use the MVDependency objects in the dependency_list.
    //
    // Because we free the dependency_list after parsing is done, we
    // cannot free it here.
    mvdeps.deps[i] = list_nth(parse.dependency_list, i);
    // Ensure that this item does not duplicate the attributes of any
    // pre-existing item.
    for (let j: number = 0; j < i; j++) {
      if (dep_attributes_eq(mvdeps.deps[i], mvdeps.deps[j])) {
        const dep: MVDependency = mvdeps.deps[i];
        const attnum_list: Ptr = dep_attnum_list(dep);
        const attnum_dep: AttrNumber = dep_attnum_dependency(dep);
        errsave(parse.escontext, $c, 713, 'build_mvdependencies')?.(errcode(33685634), errmsg("malformed pg_dependencies: \"%s\"", str), errdetail("Duplicated \"%s\" array has been found: [%s] for key \"%s\" and value %d.", "attributes", attnum_list, "dependency", attnum_dep));
        pfree(mvdeps);
        return null;
      }
    }
  }
  bytes = statext_dependencies_serialize(mvdeps);
  // No need to free the individual MVDependency objects, because they are
  // still in the dependency_list, and will be freed with that.
  pfree(mvdeps);
  return bytes;
}

/**
 * pg_dependencies_in    - input routine for type pg_dependencies.
 *
 * This format is valid JSON, with the expected format:
 *    [{"attributes": [1,2], "dependency": -1, "degree": 1.0000},
 *     {"attributes": [1,-1], "dependency": 2, "degree": 0.0000},
 *     {"attributes": [2,-1], "dependency": 1, "degree": 1.0000}]
 */
export function pg_dependencies_in(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: Ptr = DatumGetCString(fcinfo.args[0].value);
  let bytes: Ptr = null;
  let result: JsonParseErrorType = 0;
  let lex: JsonLexContext = null;
  const parse_state = new DependenciesParseState();
  // initialize the semantic state
  parse_state.str = str;
  parse_state.state = DEPS_EXPECT_START;
  parse_state.dependency_list = null;
  parse_state.attnum_list = null;
  parse_state.dependency = 0;
  parse_state.degree = 0;
  parse_state.found_attributes = false;
  parse_state.found_dependency = false;
  parse_state.found_degree = false;
  parse_state.escontext = fcinfo.context;
  const sem_action = new JsonSemAction();
  // set callbacks
  sem_action.semstate = parse_state;
  sem_action.object_start = dependencies_object_start;
  sem_action.object_end = dependencies_object_end;
  sem_action.array_start = dependencies_array_start;
  sem_action.array_end = dependencies_array_end;
  sem_action.array_element_start = dependencies_array_element_start;
  sem_action.array_element_end = null;
  sem_action.object_field_start = dependencies_object_field_start;
  sem_action.object_field_end = null;
  sem_action.scalar = dependencies_scalar;
  lex = makeJsonLexContextCstringLen(null, str, strlen(str), PG_UTF8, true);
  result = pg_parse_json(lex, sem_action);
  freeJsonLexContext(lex);
  if (result === JSON_SUCCESS) {
    bytes = build_mvdependencies(parse_state, str);
  }
  list_free_deep(parse_state.dependency_list);
  list_free(parse_state.attnum_list);
  if (bytes) {
    return bytes ?? 0;
  }
  // If escontext already set, just use that. Anything else is a generic
  // JSON parse error.
  if (!(parse_state.escontext !== null && parse_state.escontext.type === T_ErrorSaveContext && (parse_state.escontext as any as ErrorSaveContext).error_occurred)) {
    errsave(parse_state.escontext, $c, 800, 'pg_dependencies_in')?.(errcode(33685634), errmsg("malformed pg_dependencies: \"%s\"", str), errdetail("Input data must be valid JSON."));
  }
  fcinfo.isnull = true;
  return 0;
}

/** pg_dependencies_out    - output routine for type pg_dependencies. */
export function pg_dependencies_out(fcinfo: FunctionCallInfoBaseData): Datum {
  const data: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const dependencies: MVDependencies = statext_dependencies_deserialize(data);
  const str = new StringInfoData();
  initStringInfo(str);
  appendStringInfoChar(str, 91 /* '[' */);
  for (let i: number = 0; i >>> 0 < dependencies.ndeps; i++) {
    const dependency: MVDependency = dependencies.deps[i];
    if (i > 0) {
      appendStringInfoString(str, $(", "));
    }
    if (dependency.nattributes <= 1) {
      throw elog(21, $c, 830, 'pg_dependencies_out')("invalid zero-length nattributes array in MVDependencies");
    }
    appendStringInfo(str, "{\"attributes\": [%d", dependency.attributes[0]);
    for (let j: number = 1; j < dependency.nattributes - 1; j++) {
      appendStringInfo(str, ", %d", dependency.attributes[j]);
    }
    appendStringInfo(str, "], \"dependency\": %d, \"degree\": %f}", dependency.attributes[dependency.nattributes - 1], dependency.degree);
  }
  appendStringInfoChar(str, 93 /* ']' */);
  return CStringGetDatum(str.data);
}

/** pg_dependencies_recv    - binary input routine for type pg_dependencies. */
export function pg_dependencies_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 855, 'pg_dependencies_recv')(errcode(1088), errmsg("cannot accept a value of type %s", "pg_dependencies"));
  return 0; // keep compiler quiet
}

/**
 * pg_dependencies_send    - binary output routine for type pg_dependencies.
 *
 * Functional dependencies are serialized in a bytea value (although the type
 * is named differently), so let's just send that.
 */
export function pg_dependencies_send(fcinfo: FunctionCallInfoBaseData): Datum {
  return byteasend(fcinfo);
}

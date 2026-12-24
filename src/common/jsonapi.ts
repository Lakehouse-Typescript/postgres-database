// jsonapi.c
//   JSON parser and lexer interfaces
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/common/jsonapi.c
import { GetDatabaseEncodingName, pg_unicode_to_server_noerror } from '../backend/utils/mb/mbutils.ts';
import { pstrdup } from '../backend/utils/mmgr/mcxt.ts';
import { psprintf } from './psprintf.ts';
import { appendBinaryStringInfo, appendStringInfo, appendStringInfoChar, appendStringInfoString, destroyStringInfo, initStringInfo, makeStringInfo, resetStringInfo } from './stringinfo.ts';
import { pg_encoding_mblen_or_incomplete } from './wchar.ts';
import { JSONLEX_CTX_OWNS_TOKENS, JSONLEX_FREE_STRUCT, JSONLEX_FREE_STRVAL, JSON_ESCAPING_INVALID, JSON_ESCAPING_REQUIRED, JSON_EXPECTED_ARRAY_FIRST, JSON_EXPECTED_ARRAY_NEXT, JSON_EXPECTED_COLON, JSON_EXPECTED_END, JSON_EXPECTED_JSON, JSON_EXPECTED_MORE, JSON_EXPECTED_OBJECT_FIRST, JSON_EXPECTED_OBJECT_NEXT, JSON_EXPECTED_STRING, JSON_INCOMPLETE, JSON_INVALID_LEXER_TYPE, JSON_INVALID_TOKEN, JSON_NESTING_TOO_DEEP, JSON_OUT_OF_MEMORY, JSON_SEM_ACTION_FAILED, JSON_SUCCESS, JSON_TOKEN_ARRAY_END, JSON_TOKEN_ARRAY_START, JSON_TOKEN_COLON, JSON_TOKEN_COMMA, JSON_TOKEN_END, JSON_TOKEN_FALSE, JSON_TOKEN_NULL, JSON_TOKEN_NUMBER, JSON_TOKEN_OBJECT_END, JSON_TOKEN_OBJECT_START, JSON_TOKEN_STRING, JSON_TOKEN_TRUE, JSON_UNICODE_CODE_POINT_ZERO, JSON_UNICODE_ESCAPE_FORMAT, JSON_UNICODE_HIGH_ESCAPE, JSON_UNICODE_HIGH_SURROGATE, JSON_UNICODE_LOW_SURROGATE, JSON_UNICODE_UNTRANSLATABLE, JsonLexContext, JsonSemAction } from '../include/common/jsonapi.ts';
import { StringInfoData } from '../include/lib/stringinfo.ts';
import { is_utf16_surrogate_first, is_utf16_surrogate_second, surrogate_pair_to_codepoint } from '../include/mb/pg_wchar.inline.ts';
import { pg_lfind8, pg_lfind8_le } from '../include/port/pg_lfind.inline.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, asArr, assignAs, byteArray, copyText, elemAt, memOf, memcmp, memcpy, newBytes, offOf, ptrTo, reallocArr, samePtr, struct, structArray, typed } from '../runtime/c.ts';
import { strchr } from '../runtime/libc.ts';
import { palloc, pfree, repalloc } from '../runtime/memory.ts';
import { check_stack_depth } from '../runtime/sys.ts';
import type { JsonParseErrorType, JsonTokenType, json_aelem_action, json_ofield_action, json_scalar_action, json_struct_action } from '../include/common/jsonapi.ts';

export const JS_STACK_CHUNK_SIZE = 64;
export const JS_MAX_PROD_LEN = 10;
export const JSON_TD_MAX_STACK = 6400;

/**
 * The context of the parser is maintained by the recursive descent
 * mechanism, but is passed explicitly to the error reporting routine
 * for better diagnostics.
 */

export const JSON_PARSE_VALUE: number = 0;
export const JSON_PARSE_STRING: number = 1;
export const JSON_PARSE_ARRAY_START: number = 2;
export const JSON_PARSE_ARRAY_NEXT: number = 3;
export const JSON_PARSE_OBJECT_START: number = 4;
export const JSON_PARSE_OBJECT_LABEL: number = 5;
export const JSON_PARSE_OBJECT_NEXT: number = 6;
export const JSON_PARSE_OBJECT_COMMA: number = 7;
export const JSON_PARSE_END: number = 8;

export type JsonNonTerminal = number;
export const JSON_NT_JSON: number = 32;
export const JSON_NT_ARRAY_ELEMENTS: number = 33;
export const JSON_NT_MORE_ARRAY_ELEMENTS: number = 34;
export const JSON_NT_KEY_PAIRS: number = 35;
export const JSON_NT_MORE_KEY_PAIRS: number = 36;

export type JsonParserSem = number;
export const JSON_SEM_OSTART: number = 64;
export const JSON_SEM_OEND: number = 65;
export const JSON_SEM_ASTART: number = 66;
export const JSON_SEM_AEND: number = 67;
export const JSON_SEM_OFIELD_INIT: number = 68;
export const JSON_SEM_OFIELD_START: number = 69;
export const JSON_SEM_OFIELD_END: number = 70;
export const JSON_SEM_AELEM_START: number = 71;
export const JSON_SEM_AELEM_END: number = 72;
export const JSON_SEM_SCALAR_INIT: number = 73;
export const JSON_SEM_SCALAR_CALL: number = 74;

export type JsonParseContext = number;

/**
 * struct containing the 3 stacks used in non-recursive parsing,
 * and the token and value for scalars that need to be preserved
 * across calls.
 *
 * typedef appears in jsonapi.h
 */
export class JsonParserStack extends Struct {
  stack_size: number = 0;
  prediction: Ptr = null;
  pred_index: number = 0;
  fnames: Arr<Ptr> = null;
  fnull: Arr<boolean> = null;
  scalar_tok: JsonTokenType = 0;
  scalar_val: Ptr = null;
  $copy(s: any): void { this.stack_size = s.stack_size; this.prediction = s.prediction; this.pred_index = s.pred_index; this.fnames = s.fnames; this.fnull = s.fnull; this.scalar_tok = s.scalar_tok; this.scalar_val = s.scalar_val; }
  $clear(): void { this.stack_size = 0; this.prediction = null; this.pred_index = 0; this.fnames = null; this.fnull = null; this.scalar_tok = 0; this.scalar_val = null; }
  static at(p: JsonParserStack, i: number): JsonParserStack { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["stack_size", 0, "i32", 0], ["prediction", 8, "ptr", 0], ["pred_index", 16, "un64", 0], ["fnames", 24, "ptr", 0], ["fnull", 32, "ptr", 0], ["scalar_tok", 40, "e32", 0], ["scalar_val", 48, "ptr", 0]];
}

/**
 * struct containing state used when there is a possible partial token at the
 * end of a json chunk when we are doing incremental parsing.
 *
 * typedef appears in jsonapi.h
 */
export class JsonIncrementalState extends Struct {
  started: boolean = false;
  is_last_chunk: boolean = false;
  partial_completed: boolean = false;
  partial_token: StringInfoData = new StringInfoData();
  $copy(s: any): void { this.started = s.started; this.is_last_chunk = s.is_last_chunk; this.partial_completed = s.partial_completed; this.partial_token.$set(s.partial_token); }
  $clear(): void { this.started = false; this.is_last_chunk = false; this.partial_completed = false; this.partial_token.$zero(); }
  static at(p: JsonIncrementalState, i: number): JsonIncrementalState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["started", 0, "bool", 0], ["is_last_chunk", 1, "bool", 0], ["partial_completed", 2, "bool", 0], ["partial_token", 8, "obj", 0, () => StringInfoData]];
}

export class td_entry extends Struct {
  len: number = 0;
  prod: Ptr = null;
  $copy(s: any): void { this.len = s.len; this.prod = s.prod; }
  $clear(): void { this.len = 0; this.prod = null; }
  static at(p: td_entry, i: number): td_entry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["len", 0, "un64", 0], ["prod", 8, "ptr", 0]];
}

// By default, we will use palloc/pfree along with StringInfo.  In libpq,
// use malloc and PQExpBuffer, and return JSON_OUT_OF_MEMORY on out-of-memory.
// !JSONAPI_USE_PQEXPBUFFER
// Backend pfree() doesn't handle NULL pointers like the frontend's does; smooth
// that over to reduce mental gymnastics. Avoid multiple evaluation of the macro
// argument to avoid future hair-pulling.
// JSONAPI_USE_PQEXPBUFFER
// The context of the parser is maintained by the recursive descent
// mechanism, but is passed explicitly to the error reporting routine
// for better diagnostics.
// contexts of JSON parser
// expecting a value
// expecting a string (for a field name)
// saw '[', expecting value or ']'
// saw array element, expecting ',' or ']'
// saw '{', expecting label or '}'
// saw object label, expecting ':'
// saw object value, expecting ',' or '}'
// saw object ',', expecting next label
// saw the end of a document, expect nothing
// Setup for table-driven parser.
// These enums need to be separate from the JsonTokenType and from each other
// so we can have all of them on the prediction stack, which consists of
// tokens, non-terminals, and semantic action markers.
// struct containing the 3 stacks used in non-recursive parsing,
// and the token and value for scalars that need to be preserved
// across calls.
//
// typedef appears in jsonapi.h
// these two are indexed by lex_level
// struct containing state used when there is a possible partial token at the
// end of a json chunk when we are doing incremental parsing.
//
// typedef appears in jsonapi.h
// constants and macros used in the nonrecursive parser
// for indexing the table
// classify items we get off the stack
// These productions are stored in reverse order right to left so that when
// they are pushed on the stack what we expect next is at the top of the stack.
export const JSON_PROD_EPSILON: Ptr = byteArray([0], 1); // epsilon - an empty production

// JSON -> string
export const JSON_PROD_SCALAR_STRING: Ptr = byteArray([JSON_SEM_SCALAR_CALL, JSON_TOKEN_STRING, JSON_SEM_SCALAR_INIT, 0], 4);

// JSON -> number
export const JSON_PROD_SCALAR_NUMBER: Ptr = byteArray([JSON_SEM_SCALAR_CALL, JSON_TOKEN_NUMBER, JSON_SEM_SCALAR_INIT, 0], 4);

// JSON -> 'true'
export const JSON_PROD_SCALAR_TRUE: Ptr = byteArray([JSON_SEM_SCALAR_CALL, JSON_TOKEN_TRUE, JSON_SEM_SCALAR_INIT, 0], 4);

// JSON -> 'false'
export const JSON_PROD_SCALAR_FALSE: Ptr = byteArray([JSON_SEM_SCALAR_CALL, JSON_TOKEN_FALSE, JSON_SEM_SCALAR_INIT, 0], 4);

// JSON -> 'null'
export const JSON_PROD_SCALAR_NULL: Ptr = byteArray([JSON_SEM_SCALAR_CALL, JSON_TOKEN_NULL, JSON_SEM_SCALAR_INIT, 0], 4);

// JSON -> '{' KEY_PAIRS '}'
export const JSON_PROD_OBJECT: Ptr = byteArray([JSON_SEM_OEND, JSON_TOKEN_OBJECT_END, JSON_NT_KEY_PAIRS, JSON_TOKEN_OBJECT_START, JSON_SEM_OSTART, 0], 6);

// JSON -> '[' ARRAY_ELEMENTS ']'
export const JSON_PROD_ARRAY: Ptr = byteArray([JSON_SEM_AEND, JSON_TOKEN_ARRAY_END, JSON_NT_ARRAY_ELEMENTS, JSON_TOKEN_ARRAY_START, JSON_SEM_ASTART, 0], 6);

// ARRAY_ELEMENTS -> JSON MORE_ARRAY_ELEMENTS
export const JSON_PROD_ARRAY_ELEMENTS: Ptr = byteArray([JSON_NT_MORE_ARRAY_ELEMENTS, JSON_SEM_AELEM_END, JSON_NT_JSON, JSON_SEM_AELEM_START, 0], 5);

// MORE_ARRAY_ELEMENTS -> ',' JSON MORE_ARRAY_ELEMENTS
export const JSON_PROD_MORE_ARRAY_ELEMENTS: Ptr = byteArray([JSON_NT_MORE_ARRAY_ELEMENTS, JSON_SEM_AELEM_END, JSON_NT_JSON, JSON_SEM_AELEM_START, JSON_TOKEN_COMMA, 0], 6);

// KEY_PAIRS -> string ':' JSON MORE_KEY_PAIRS
export const JSON_PROD_KEY_PAIRS: Ptr = byteArray([JSON_NT_MORE_KEY_PAIRS, JSON_SEM_OFIELD_END, JSON_NT_JSON, JSON_SEM_OFIELD_START, JSON_TOKEN_COLON, JSON_TOKEN_STRING, JSON_SEM_OFIELD_INIT, 0], 8);

// MORE_KEY_PAIRS -> ',' string ':'  JSON MORE_KEY_PAIRS
export const JSON_PROD_MORE_KEY_PAIRS: Ptr = byteArray([JSON_NT_MORE_KEY_PAIRS, JSON_SEM_OFIELD_END, JSON_NT_JSON, JSON_SEM_OFIELD_START, JSON_TOKEN_COLON, JSON_TOKEN_STRING, JSON_SEM_OFIELD_INIT, JSON_TOKEN_COMMA, 0], 9);

// Note: there are also epsilon productions for ARRAY_ELEMENTS,
// MORE_ARRAY_ELEMENTS, KEY_PAIRS and MORE_KEY_PAIRS
// They are all the same as none require any semantic actions.
// Table connecting the productions with their director sets of
// terminal symbols.
// Any combination not specified here represents an error.
export const td_parser_table: Arr<td_entry[]> = [structArray(td_entry, 13, [{}, { len: 3, prod: JSON_PROD_SCALAR_STRING }, { len: 3, prod: JSON_PROD_SCALAR_NUMBER }, { len: 5, prod: JSON_PROD_OBJECT }, {}, { len: 5, prod: JSON_PROD_ARRAY }, {}, {}, {}, { len: 3, prod: JSON_PROD_SCALAR_TRUE }, { len: 3, prod: JSON_PROD_SCALAR_FALSE }, { len: 3, prod: JSON_PROD_SCALAR_NULL }]), structArray(td_entry, 13, [{}, { len: 4, prod: JSON_PROD_ARRAY_ELEMENTS }, { len: 4, prod: JSON_PROD_ARRAY_ELEMENTS }, { len: 4, prod: JSON_PROD_ARRAY_ELEMENTS }, {}, { len: 4, prod: JSON_PROD_ARRAY_ELEMENTS }, { len: 0, prod: JSON_PROD_EPSILON }, {}, {}, { len: 4, prod: JSON_PROD_ARRAY_ELEMENTS }, { len: 4, prod: JSON_PROD_ARRAY_ELEMENTS }, { len: 4, prod: JSON_PROD_ARRAY_ELEMENTS }]), structArray(td_entry, 13, [{}, {}, {}, {}, {}, {}, { len: 0, prod: JSON_PROD_EPSILON }, { len: 5, prod: JSON_PROD_MORE_ARRAY_ELEMENTS }]), structArray(td_entry, 13, [{}, { len: 7, prod: JSON_PROD_KEY_PAIRS }, {}, {}, { len: 0, prod: JSON_PROD_EPSILON }]), structArray(td_entry, 13, [{}, {}, {}, {}, { len: 0, prod: JSON_PROD_EPSILON }, {}, {}, { len: 8, prod: JSON_PROD_MORE_KEY_PAIRS }])];

// JSON
// ARRAY_ELEMENTS
// MORE_ARRAY_ELEMENTS
// KEY_PAIRS
// MORE_KEY_PAIRS
/* the GOAL production. Not stored in the table, but will be the initial contents of the prediction stack */
export const JSON_PROD_GOAL: Ptr = byteArray([JSON_TOKEN_END, JSON_NT_JSON, 0], 3);

// the null action object used for pure validation
export const nullSemAction: JsonSemAction = struct(JsonSemAction, { semstate: null, object_start: null, object_end: null, array_start: null, array_end: null, object_field_start: null, object_field_end: null, array_element_start: null, array_element_end: null, scalar: null });

// sentinels used for out-of-memory conditions
export const failed_oom: JsonLexContext = new JsonLexContext();
export const failed_inc_oom: JsonIncrementalState = new JsonIncrementalState();

// Parser support routines

/**
 * lex_peek
 *
 * what is the current look_ahead token?
 */
export function lex_peek(lex: JsonLexContext): JsonTokenType {
  return lex.token_type;
}

/**
 * lex_expect
 *
 * move the lexer to the next token if the current look_ahead token matches
 * the parameter token. Otherwise, report an error.
 */
export function lex_expect(ctx: number, lex: JsonLexContext, token: JsonTokenType): JsonParseErrorType {
  if (lex_peek(lex) === token) {
    return json_lex(lex);
  } else {
    return report_parse_error(ctx, lex);
  }
}

// chars to consider as part of an alphanumeric token

/**
 * Utility function to check if a string is a valid JSON number.
 *
 * str is of length len, and need not be null-terminated.
 */
export function IsValidJsonNumber(str: Ptr, len: number): boolean {
  const numeric_error = [false];
  const total_len = [0];
  if (len <= 0) {
    return false;
  }
  const dummy_lex = new JsonLexContext();
  // json_lex_number expects a leading  '-' to have been eaten already.
  //
  // having to cast away the constness of str is ugly, but there's not much
  // easy alternative.
  if (str.$m.i8[str.$o] === 45 /* '-' */) {
    dummy_lex.input = str.$add(1);
    dummy_lex.input_length = len - 1;
  } else {
    dummy_lex.input = str;
    dummy_lex.input_length = len;
  }
  dummy_lex.token_start = dummy_lex.input;
  json_lex_number(dummy_lex, dummy_lex.input, numeric_error, total_len);
  return !numeric_error[0] && total_len[0] === dummy_lex.input_length;
}

/**
 * makeJsonLexContextCstringLen
 *   Initialize the given JsonLexContext object, or create one
 *
 * If a valid 'lex' pointer is given, it is initialized.  This can
 * be used for stack-allocated structs, saving overhead.  If NULL is
 * given, a new struct is allocated.
 *
 * If need_escapes is true, ->strval stores the unescaped lexemes.
 * Unescaping is expensive, so only request it when necessary.
 *
 * If need_escapes is true or lex was given as NULL, then caller is
 * responsible for freeing the returned struct, either by calling
 * freeJsonLexContext() or (in backend environment) via memory context
 * cleanup.
 *
 * In shlib code, any out-of-memory failures will be deferred to time
 * of use; this function is guaranteed to return a valid JsonLexContext.
 */
export function makeJsonLexContextCstringLen(lex: JsonLexContext, json: Ptr, len: number, encoding: number, need_escapes: boolean): JsonLexContext {
  if (lex === null) {
    lex = new JsonLexContext();
    if (lex === null) {
      return failed_oom;
    }
    lex.flags = (lex.flags | JSONLEX_FREE_STRUCT) >>> 0;
  } else {
    lex.$zero();
  }
  lex.errormsg = null;
  lex.input = lex.token_terminator = lex.line_start = json;
  lex.line_number = 1;
  lex.input_length = len;
  lex.input_encoding = encoding;
  lex.need_escapes = need_escapes;
  if (need_escapes) {
    // This call can fail in shlib code. We defer error handling to time
    // of use (json_lex_string()) since we might not need to parse any
    // strings anyway.
    lex.strval = makeStringInfo();
    lex.flags = (lex.flags | JSONLEX_FREE_STRVAL) >>> 0;
  }
  return lex;
}

// Allocates the internal bookkeeping structures for incremental parsing. This
// can only fail in-band with shlib code.

// more than we need

/**
 * hard coded for now - this is a REALLY high
 * number
 */
export function allocate_incremental_state(lex: JsonLexContext): boolean {
  let pstack: any = null;
  let prediction: any = null;
  let fnames: any = null;
  let fnull: any = null;
  lex.inc_state = new JsonIncrementalState();
  pstack = new JsonParserStack();
  prediction = palloc(640);
  fnames = palloc(512);
  fnull = palloc(64);
  initStringInfo(lex.inc_state.partial_token);
  lex.pstack = pstack;
  lex.pstack.stack_size = JS_STACK_CHUNK_SIZE;
  lex.pstack.prediction = prediction;
  lex.pstack.fnames = fnames;
  lex.pstack.fnull = asArr(fnull, "bool");
  // fnames between 0 and lex_level must always be defined so that
  // freeJsonLexContext() can handle them safely. inc/dec_lex_level() handle
  // the rest.
  lex.pstack.fnames[0] = null;
  lex.incremental = true;
  return true;
}

/**
 * makeJsonLexContextIncremental
 *
 * Similar to above but set up for use in incremental parsing. That means we
 * need explicit stacks for predictions, field names and null indicators, but
 * we don't need the input, that will be handed in bit by bit to the
 * parse routine. We also need an accumulator for partial tokens in case
 * the boundary between chunks happens to fall in the middle of a token.
 *
 * In shlib code, any out-of-memory failures will be deferred to time of use;
 * this function is guaranteed to return a valid JsonLexContext.
 */
export function makeJsonLexContextIncremental(lex: JsonLexContext, encoding: number, need_escapes: boolean): JsonLexContext {
  if (lex === null) {
    lex = new JsonLexContext();
    if (lex === null) {
      return failed_oom;
    }
    lex.flags = (lex.flags | JSONLEX_FREE_STRUCT) >>> 0;
  } else {
    lex.$zero();
  }
  lex.line_number = 1;
  lex.input_encoding = encoding;
  if (!allocate_incremental_state(lex)) {
    if (lex.flags & JSONLEX_FREE_STRUCT) {
      {
        const __v: any = lex;
        if (__v) {
          pfree(__v);
        }
      }
      return failed_oom;
    }
    // lex->inc_state tracks the OOM failure; we can return here.
    return lex;
  }
  lex.need_escapes = need_escapes;
  if (need_escapes) {
    // This call can fail in shlib code. We defer error handling to time
    // of use (json_lex_string()) since we might not need to parse any
    // strings anyway.
    lex.strval = makeStringInfo();
    lex.flags = (lex.flags | JSONLEX_FREE_STRVAL) >>> 0;
  }
  return lex;
}

export function setJsonLexContextOwnsTokens(lex: JsonLexContext, owned_by_context: boolean): void {
  if (lex.incremental && lex.inc_state.started) {
    // Switching this flag after parsing has already started is a
    // programming error.
    return;
  }
  if (owned_by_context) {
    lex.flags = (lex.flags | JSONLEX_CTX_OWNS_TOKENS) >>> 0;
  } else {
    lex.flags = (lex.flags & 4294967291) >>> 0;
  }
}

export function inc_lex_level(lex: JsonLexContext): boolean {
  if (lex.incremental && lex.lex_level + 1 >= lex.pstack.stack_size) {
    let new_stack_size: number = 0;
    let new_prediction: Ptr = null;
    let new_fnames: Arr<Ptr> = null;
    let new_fnull: Arr<boolean> = null;
    new_stack_size = lex.pstack.stack_size + JS_STACK_CHUNK_SIZE;
    new_prediction = repalloc(lex.pstack.prediction, new_stack_size * JS_MAX_PROD_LEN);
    lex.pstack.prediction = new_prediction;
    new_fnames = reallocArr(lex.pstack.fnames, "ptr", new_stack_size * 8);
    lex.pstack.fnames = new_fnames;
    new_fnull = reallocArr(lex.pstack.fnull, "bool", new_stack_size * 1);
    lex.pstack.fnull = new_fnull;
    lex.pstack.stack_size = new_stack_size | 0;
  }
  lex.lex_level += 1;
  if (lex.incremental) {
    // Ensure freeJsonLexContext() remains safe even if no fname is
    // assigned at this level.
    lex.pstack.fnames[lex.lex_level] = null;
  }
  return true;
}

export function dec_lex_level(lex: JsonLexContext): void {
  set_fname(lex, null); // free the current level's fname, if needed
  lex.lex_level -= 1;
}

export function push_prediction(pstack: JsonParserStack, entry: td_entry): void {
  memcpy(pstack.prediction.$add(pstack.pred_index), entry.prod, entry.len);
  pstack.pred_index += entry.len;
}

export function pop_prediction(pstack: JsonParserStack): number {
  return pstack.prediction.$i8(--pstack.pred_index);
}

export function next_prediction(pstack: JsonParserStack): number {
  return pstack.prediction.$i8(pstack.pred_index - 1);
}

export function have_prediction(pstack: JsonParserStack): boolean {
  return pstack.pred_index > 0;
}

export function set_fname(lex: JsonLexContext, fname: Ptr): void {
  if (lex.flags & JSONLEX_CTX_OWNS_TOKENS) {
    // Don't leak prior fnames. If one hasn't been assigned yet,
    // inc_lex_level ensured that it's NULL (and therefore safe to free).
    {
      const __v: any = lex.pstack.fnames[lex.lex_level];
      if (__v) {
        pfree(__v);
      }
    }
  }
  lex.pstack.fnames[lex.lex_level] = fname;
}

export function get_fname(lex: JsonLexContext): Ptr {
  return lex.pstack.fnames[lex.lex_level];
}

export function set_fnull(lex: JsonLexContext, fnull: boolean): void {
  lex.pstack.fnull[lex.lex_level] = fnull;
}

export function get_fnull(lex: JsonLexContext): boolean {
  return lex.pstack.fnull[lex.lex_level];
}

/**
 * Free memory in a JsonLexContext.
 *
 * There's no need for this if a *lex pointer was given when the object was
 * made, need_escapes was false, and json_errdetail() was not called; or if (in
 * backend environment) a memory context delete/reset is imminent.
 */
let freeJsonLexContext$empty: JsonLexContext = struct(JsonLexContext, { input: null });

export function freeJsonLexContext(lex: JsonLexContext): void {
  if (lex === null || lex === failed_oom) {
    return;
  }
  if (lex.flags & JSONLEX_FREE_STRVAL) {
    destroyStringInfo(lex.strval);
  }
  if (lex.errormsg) {
    destroyStringInfo(lex.errormsg);
  }
  if (lex.incremental) {
    pfree(lex.inc_state.partial_token.data);
    {
      const __v: any = lex.inc_state;
      if (__v) {
        pfree(__v);
      }
    }
    {
      const __v: any = lex.pstack.prediction;
      if (__v) {
        pfree(__v);
      }
    }
    if (lex.flags & JSONLEX_CTX_OWNS_TOKENS) {
      let i: number = 0;
      // Clean up any tokens that were left behind.
      for (i = 0; i <= lex.lex_level; i++) {
        {
          const __v: any = lex.pstack.fnames[i];
          if (__v) {
            pfree(__v);
          }
        }
      }
    }
    {
      const __v: any = lex.pstack.fnames;
      if (__v) {
        pfree(__v);
      }
    }
    {
      const __v: any = typed(lex.pstack.fnull, "bool");
      if (__v) {
        pfree(__v);
      }
    }
    {
      const __v: any = lex.pstack.scalar_val;
      if (__v) {
        pfree(__v);
      }
    }
    {
      const __v: any = lex.pstack;
      if (__v) {
        pfree(__v);
      }
    }
  }
  if (lex.flags & JSONLEX_FREE_STRUCT) {
    {
      const __v: any = lex;
      if (__v) {
        pfree(__v);
      }
    }
  } else {
    assignAs(JsonLexContext, lex, freeJsonLexContext$empty);
  }
}

/**
 * pg_parse_json
 *
 * Publicly visible entry point for the JSON parser.
 *
 * lex is a lexing context, set up for the json to be processed by calling
 * makeJsonLexContext(). sem is a structure of function pointers to semantic
 * action routines to be called at appropriate spots during parsing, and a
 * pointer to a state object to be passed to those routines.
 *
 * If FORCE_JSON_PSTACK is defined then the routine will call the non-recursive
 * JSON parser. This is a useful way to validate that it's doing the right
 * thing at least for non-incremental cases. If this is on we expect to see
 * regression diffs relating to error messages about stack depth, but no
 * other differences.
 */
export function pg_parse_json(lex: JsonLexContext, sem: JsonSemAction): JsonParseErrorType {
  let tok: JsonTokenType = 0;
  let result: JsonParseErrorType = 0;
  if (lex === failed_oom) {
    return JSON_OUT_OF_MEMORY;
  }
  if (lex.incremental) {
    return JSON_INVALID_LEXER_TYPE;
  }
  // get the initial token
  result = json_lex(lex);
  if (result !== JSON_SUCCESS) {
    return result;
  }
  tok = lex_peek(lex);
  // parse by recursive descent
  switch (tok) {
    case JSON_TOKEN_OBJECT_START:
      result = parse_object(lex, sem);
      break;
    case JSON_TOKEN_ARRAY_START:
      result = parse_array(lex, sem);
      break;
    default:
      result = parse_scalar(lex, sem); // json can be a bare scalar
  }
  if (result === JSON_SUCCESS) {
    result = lex_expect(JSON_PARSE_END, lex, JSON_TOKEN_END);
  }
  return result;
}

/**
 * json_count_array_elements
 *
 * Returns number of array elements in lex context at start of array token
 * until end of array token at same nesting level.
 *
 * Designed to be called from array_start routines.
 */
export function json_count_array_elements(lex: JsonLexContext, elements: Arr<number>): JsonParseErrorType {
  let count: number = 0;
  let result: JsonParseErrorType = 0;
  if (lex === failed_oom) {
    return JSON_OUT_OF_MEMORY;
  }
  const copylex = new JsonLexContext();
  // It's safe to do this with a shallow copy because the lexical routines
  // don't scribble on the input. They do scribble on the other pointers
  // etc, so doing this with a copy makes that safe.
  copylex.$set(lex);
  copylex.need_escapes = false; // not interested in values here
  copylex.lex_level++;
  count = 0;
  result = lex_expect(JSON_PARSE_ARRAY_START, copylex, JSON_TOKEN_ARRAY_START);
  if (result !== JSON_SUCCESS) {
    return result;
  }
  if (lex_peek(copylex) !== JSON_TOKEN_ARRAY_END) {
    while (true) {
      count++;
      result = parse_array_element(copylex, nullSemAction);
      if (result !== JSON_SUCCESS) {
        return result;
      }
      if (copylex.token_type !== JSON_TOKEN_COMMA) {
        break;
      }
      result = json_lex(copylex);
      if (result !== JSON_SUCCESS) {
        return result;
      }
    }
  }
  result = lex_expect(JSON_PARSE_ARRAY_NEXT, copylex, JSON_TOKEN_ARRAY_END);
  if (result !== JSON_SUCCESS) {
    return result;
  }
  elements[0] = count;
  return JSON_SUCCESS;
}

/**
 * pg_parse_json_incremental
 *
 * Routine for incremental parsing of json. This uses the non-recursive top
 * down method of the Dragon Book Algorithm 4.3. It's somewhat slower than
 * the Recursive Descent pattern used above, so we only use it for incremental
 * parsing of JSON.
 *
 * The lexing context needs to be set up by a call to
 * makeJsonLexContextIncremental(). sem is a structure of function pointers
 * to semantic action routines, which should function exactly as those used
 * in the recursive descent parser.
 *
 * This routine can be called repeatedly with chunks of JSON. On the final
 * chunk is_last must be set to true. len is the length of the json chunk,
 * which does not need to be null terminated.
 */
export function pg_parse_json_incremental(lex: JsonLexContext, sem: JsonSemAction, json: Ptr, len: number, is_last: boolean): JsonParseErrorType {
  let tok: JsonTokenType = 0;
  let result: JsonParseErrorType = 0;
  let ctx: number = JSON_PARSE_VALUE;
  const pstack: JsonParserStack = lex.pstack;
  if (lex === failed_oom || lex.inc_state === failed_inc_oom) {
    return JSON_OUT_OF_MEMORY;
  }
  if (!lex.incremental) {
    return JSON_INVALID_LEXER_TYPE;
  }
  lex.input = lex.token_terminator = lex.line_start = json;
  lex.input_length = len;
  lex.inc_state.is_last_chunk = is_last;
  lex.inc_state.started = true;
  // get the initial token
  result = json_lex(lex);
  if (result !== JSON_SUCCESS) {
    return result;
  }
  tok = lex_peek(lex);
  // use prediction stack for incremental parsing
  if (!have_prediction(pstack)) {
    const goal = new td_entry();
    goal.len = 2;
    goal.prod = JSON_PROD_GOAL;
    push_prediction(pstack, goal.$clone());
  }
  while (have_prediction(pstack)) {
    const top: number = pop_prediction(pstack);
    // these first two branches are the guts of the Table Driven method
    if (top >>> 0 === tok) {
      // tok can only be a terminal symbol, so top must be too. the
      // token matches the top of the stack, so get the next token.
      if (tok < JSON_TOKEN_END) {
        result = json_lex(lex);
        if (result !== JSON_SUCCESS) {
          return result;
        }
        tok = lex_peek(lex);
      }
    } else {
      let entry = new td_entry();
      if ((top & 0x20) !== 0 && entry.$set(td_parser_table[top - JSON_NT_JSON][tok]).prod !== null) {
        // the token is in the director set for a production of the
        // non-terminal at the top of the stack, so push the reversed RHS
        // of the production onto the stack.
        push_prediction(pstack, entry.$clone());
      } else if (top & 0x40) {
        // top is a semantic action marker, so take action accordingly.
        // It's important to have these markers in the prediction stack
        // before any token they might need so we don't advance the token
        // prematurely. Note in a couple of cases we need to do something
        // both before and after the token.
        switch (top) {
          case JSON_SEM_OSTART:
            {
              const ostart: json_struct_action = sem.object_start;
              if (lex.lex_level >= JSON_TD_MAX_STACK) {
                return JSON_NESTING_TOO_DEEP;
              }
              if (ostart !== null) {
                result = ostart(sem.semstate);
                if (result !== JSON_SUCCESS) {
                  return result;
                }
              }
              if (!inc_lex_level(lex)) {
                return JSON_OUT_OF_MEMORY;
              }
            }
            break;
          case JSON_SEM_OEND:
            {
              const oend: json_struct_action = sem.object_end;
              dec_lex_level(lex);
              if (oend !== null) {
                result = oend(sem.semstate);
                if (result !== JSON_SUCCESS) {
                  return result;
                }
              }
            }
            break;
          case JSON_SEM_ASTART:
            {
              const astart: json_struct_action = sem.array_start;
              if (lex.lex_level >= JSON_TD_MAX_STACK) {
                return JSON_NESTING_TOO_DEEP;
              }
              if (astart !== null) {
                result = astart(sem.semstate);
                if (result !== JSON_SUCCESS) {
                  return result;
                }
              }
              if (!inc_lex_level(lex)) {
                return JSON_OUT_OF_MEMORY;
              }
            }
            break;
          case JSON_SEM_AEND:
            {
              const aend: json_struct_action = sem.array_end;
              dec_lex_level(lex);
              if (aend !== null) {
                result = aend(sem.semstate);
                if (result !== JSON_SUCCESS) {
                  return result;
                }
              }
            }
            break;
          case JSON_SEM_OFIELD_INIT:
            {
              // all we do here is save out the field name. We have
              // to wait to get past the ':' to see if the next
              // value is null so we can call the semantic routine
              let fname: Ptr = null;
              const ostart: json_ofield_action = sem.object_field_start;
              const oend: json_ofield_action = sem.object_field_end;
              if ((ostart !== null || oend !== null) && lex.need_escapes) {
                fname = pstrdup(lex.strval.data);
                if (fname === null) {
                  return JSON_OUT_OF_MEMORY;
                }
              }
              set_fname(lex, fname);
            }
            break;
          case JSON_SEM_OFIELD_START:
            {
              // the current token should be the first token of the
              // value
              const isnull: boolean = tok === JSON_TOKEN_NULL;
              const ostart: json_ofield_action = sem.object_field_start;
              set_fnull(lex, isnull);
              if (ostart !== null) {
                const fname: Ptr = get_fname(lex);
                result = ostart(sem.semstate, fname, isnull);
                if (result !== JSON_SUCCESS) {
                  return result;
                }
              }
            }
            break;
          case JSON_SEM_OFIELD_END:
            {
              const oend: json_ofield_action = sem.object_field_end;
              if (oend !== null) {
                const fname: Ptr = get_fname(lex);
                const isnull: boolean = get_fnull(lex);
                result = oend(sem.semstate, fname, isnull);
                if (result !== JSON_SUCCESS) {
                  return result;
                }
              }
            }
            break;
          case JSON_SEM_AELEM_START:
            {
              const astart: json_aelem_action = sem.array_element_start;
              const isnull: boolean = tok === JSON_TOKEN_NULL;
              set_fnull(lex, isnull);
              if (astart !== null) {
                result = astart(sem.semstate, isnull);
                if (result !== JSON_SUCCESS) {
                  return result;
                }
              }
            }
            break;
          case JSON_SEM_AELEM_END:
            {
              const aend: json_aelem_action = sem.array_element_end;
              if (aend !== null) {
                const isnull: boolean = get_fnull(lex);
                result = aend(sem.semstate, isnull);
                if (result !== JSON_SUCCESS) {
                  return result;
                }
              }
            }
            break;
          case JSON_SEM_SCALAR_INIT:
            {
              const sfunc: json_scalar_action = sem.scalar;
              pstack.scalar_val = null;
              if (sfunc !== null) {
                // extract the de-escaped string value, or the raw
                // lexeme
                // XXX copied from RD parser but looks like a
                // buglet
                if (tok === JSON_TOKEN_STRING) {
                  if (lex.need_escapes) {
                    pstack.scalar_val = pstrdup(lex.strval.data);
                    if (pstack.scalar_val === null) {
                      return JSON_OUT_OF_MEMORY;
                    }
                  }
                } else {
                  const tlen: number = lex.token_terminator.$o - lex.token_start.$o;
                  pstack.scalar_val = palloc(tlen + 1);
                  if (pstack.scalar_val === null) {
                    return JSON_OUT_OF_MEMORY;
                  }
                  memcpy(pstack.scalar_val, lex.token_start, tlen);
                  pstack.scalar_val.$put(tlen, 0 /* \x0 */);
                }
                pstack.scalar_tok = tok;
              }
            }
            break;
          case JSON_SEM_SCALAR_CALL:
            {
              // We'd like to be able to get rid of this business of
              // two bits of scalar action, but we can't. It breaks
              // certain semantic actions which expect that when
              // called the lexer has consumed the item. See for
              // example get_scalar() in jsonfuncs.c.
              const sfunc: json_scalar_action = sem.scalar;
              if (sfunc !== null) {
                result = sfunc(sem.semstate, pstack.scalar_val, pstack.scalar_tok);
                // Either ownership of the token passed to the
                // callback, or we need to free it now. Either
                // way, clear our pointer to it so it doesn't get
                // freed in the future.
                if (lex.flags & JSONLEX_CTX_OWNS_TOKENS) {
                  {
                    const __v: any = pstack.scalar_val;
                    if (__v) {
                      pfree(__v);
                    }
                  }
                }
                pstack.scalar_val = null;
                if (result !== JSON_SUCCESS) {
                  return result;
                }
              }
            }
            break;
          default:
            // should not happen
            break;
        }
      } else {
        // The token didn't match the stack top if it's a terminal nor a
        // production for the stack top if it's a non-terminal.
        //
        // Various cases here are Asserted to be not possible, as the
        // token would not appear at the top of the prediction stack
        // unless the lookahead matched.
        switch (top) {
          case JSON_TOKEN_STRING:
            if (next_prediction(pstack) === JSON_TOKEN_COLON) {
              ctx = JSON_PARSE_STRING;
            } else {
              ctx = JSON_PARSE_VALUE;
            }
            break;
          case JSON_TOKEN_NUMBER:
          case JSON_TOKEN_TRUE:
          case JSON_TOKEN_FALSE:
          case JSON_TOKEN_NULL:
          case JSON_TOKEN_ARRAY_START:
          case JSON_TOKEN_OBJECT_START:
            ctx = JSON_PARSE_VALUE;
            break;
          case JSON_TOKEN_ARRAY_END:
            ctx = JSON_PARSE_ARRAY_NEXT;
            break;
          case JSON_TOKEN_OBJECT_END:
            ctx = JSON_PARSE_OBJECT_NEXT;
            break;
          case JSON_TOKEN_COMMA:
            if (next_prediction(pstack) === JSON_TOKEN_STRING) {
              ctx = JSON_PARSE_OBJECT_NEXT;
            } else {
              ctx = JSON_PARSE_ARRAY_NEXT;
            }
            break;
          case JSON_TOKEN_COLON:
            ctx = JSON_PARSE_OBJECT_LABEL;
            break;
          case JSON_TOKEN_END:
            ctx = JSON_PARSE_END;
            break;
          case JSON_NT_MORE_ARRAY_ELEMENTS:
            ctx = JSON_PARSE_ARRAY_NEXT;
            break;
          case JSON_NT_ARRAY_ELEMENTS:
            ctx = JSON_PARSE_ARRAY_START;
            break;
          case JSON_NT_MORE_KEY_PAIRS:
            ctx = JSON_PARSE_OBJECT_NEXT;
            break;
          case JSON_NT_KEY_PAIRS:
            ctx = JSON_PARSE_OBJECT_START;
            break;
          default:
            ctx = JSON_PARSE_VALUE;
        }
        return report_parse_error(ctx, lex);
      }
    }
  }
  return JSON_SUCCESS;
}

/**
 * Recursive Descent parse routines. There is one for each structural
 * element in a json document:
 *   - scalar (string, number, true, false, null)
 *   - array  ( [ ] )
 *   - array element
 *   - object ( { } )
 *   - object field
 */
export function parse_scalar(lex: JsonLexContext, sem: JsonSemAction): JsonParseErrorType {
  let val: Ptr = null;
  const sfunc: json_scalar_action = sem.scalar;
  const tok: JsonTokenType = lex_peek(lex);
  let result: JsonParseErrorType = 0;
  // a scalar must be a string, a number, true, false, or null
  if (tok !== JSON_TOKEN_STRING && tok !== JSON_TOKEN_NUMBER && tok !== JSON_TOKEN_TRUE && tok !== JSON_TOKEN_FALSE && tok !== JSON_TOKEN_NULL) {
    return report_parse_error(JSON_PARSE_VALUE, lex);
  }
  // if no semantic function, just consume the token
  if (sfunc === null) {
    return json_lex(lex);
  }
  // extract the de-escaped string value, or the raw lexeme
  if (lex_peek(lex) === JSON_TOKEN_STRING) {
    if (lex.need_escapes) {
      val = pstrdup(lex.strval.data);
      if (val === null) {
        return JSON_OUT_OF_MEMORY;
      }
    }
  } else {
    const len: number = lex.token_terminator.$o - lex.token_start.$o | 0;
    val = palloc(len + 1);
    if (val === null) {
      return JSON_OUT_OF_MEMORY;
    }
    copyText(val, lex.token_start, len);
    val.$m.i8[val.$o + len] = 0 /* \x0 */;
  }
  // consume the token
  result = json_lex(lex);
  if (result !== JSON_SUCCESS) {
    {
      const __v: any = val;
      if (__v) {
        pfree(__v);
      }
    }
    return result;
  }
  // invoke the callback, which may take ownership of val. For string
  // values, val is NULL if need_escapes is false.
  result = sfunc(sem.semstate, val, tok);
  if (lex.flags & JSONLEX_CTX_OWNS_TOKENS) {
    {
      const __v: any = val;
      if (__v) {
        pfree(__v);
      }
    }
  }
  return result;
}

export function parse_object_field(lex: JsonLexContext, sem: JsonSemAction): JsonParseErrorType {
  let fname: Ptr = null;
  let ostart: json_ofield_action = null;
  let oend: json_ofield_action = null;
  let isnull: boolean = false;
  let tok: JsonTokenType = 0;
  let result: JsonParseErrorType = 0;
  ofield_cleanup: {
    // An object field is "fieldname" : value where value can be a scalar,
    // object or array.  Note: in user-facing docs and error messages, we
    // generally call a field name a "key".
    fname = null;
    ostart = sem.object_field_start;
    oend = sem.object_field_end;
    if (lex_peek(lex) !== JSON_TOKEN_STRING) {
      return report_parse_error(JSON_PARSE_STRING, lex);
    }
    if ((ostart !== null || oend !== null) && lex.need_escapes) {
      // fname is NULL if need_escapes is false
      fname = pstrdup(lex.strval.data);
      if (fname === null) {
        return JSON_OUT_OF_MEMORY;
      }
    }
    result = json_lex(lex);
    if (result !== JSON_SUCCESS) {
      {
        const __v: any = fname;
        if (__v) {
          pfree(__v);
        }
      }
      return result;
    }
    result = lex_expect(JSON_PARSE_OBJECT_LABEL, lex, JSON_TOKEN_COLON);
    if (result !== JSON_SUCCESS) {
      {
        const __v: any = fname;
        if (__v) {
          pfree(__v);
        }
      }
      return result;
    }
    tok = lex_peek(lex);
    isnull = tok === JSON_TOKEN_NULL;
    if (ostart !== null) {
      result = ostart(sem.semstate, fname, isnull);
      if (result !== JSON_SUCCESS) {
        break ofield_cleanup;
      }
    }
    switch (tok) {
      case JSON_TOKEN_OBJECT_START:
        result = parse_object(lex, sem);
        break;
      case JSON_TOKEN_ARRAY_START:
        result = parse_array(lex, sem);
        break;
      default:
        result = parse_scalar(lex, sem);
    }
    if (result !== JSON_SUCCESS) {
      break ofield_cleanup;
    }
    if (oend !== null) {
      result = oend(sem.semstate, fname, isnull);
      if (result !== JSON_SUCCESS) {
        break ofield_cleanup;
      }
    }
  }
  if (lex.flags & JSONLEX_CTX_OWNS_TOKENS) {
    {
      const __v: any = fname;
      if (__v) {
        pfree(__v);
      }
    }
  }
  return result;
}

export function parse_object(lex: JsonLexContext, sem: JsonSemAction): JsonParseErrorType {
  // an object is a possibly empty sequence of object fields, separated by
  // commas and surrounded by curly braces.
  const ostart: json_struct_action = sem.object_start;
  const oend: json_struct_action = sem.object_end;
  let tok: JsonTokenType = 0;
  let result: JsonParseErrorType = 0;
  // TODO: clients need some way to put a bound on stack growth. Parse level
  // limits maybe?
  check_stack_depth();
  if (ostart !== null) {
    result = ostart(sem.semstate);
    if (result !== JSON_SUCCESS) {
      return result;
    }
  }
  // Data inside an object is at a higher nesting level than the object
  // itself. Note that we increment this after we call the semantic routine
  // for the object start and restore it before we call the routine for the
  // object end.
  lex.lex_level++;
  result = json_lex(lex);
  if (result !== JSON_SUCCESS) {
    return result;
  }
  tok = lex_peek(lex);
  switch (tok) {
    case JSON_TOKEN_STRING:
      result = parse_object_field(lex, sem);
      while (result === JSON_SUCCESS && lex_peek(lex) === JSON_TOKEN_COMMA) {
        result = json_lex(lex);
        if (result !== JSON_SUCCESS) {
          break;
        }
        result = parse_object_field(lex, sem);
      }
      break;
    case JSON_TOKEN_OBJECT_END:
      break;
    default:
      // case of an invalid initial token inside the object
      result = report_parse_error(JSON_PARSE_OBJECT_START, lex);
  }
  if (result !== JSON_SUCCESS) {
    return result;
  }
  result = lex_expect(JSON_PARSE_OBJECT_NEXT, lex, JSON_TOKEN_OBJECT_END);
  if (result !== JSON_SUCCESS) {
    return result;
  }
  lex.lex_level--;
  if (oend !== null) {
    result = oend(sem.semstate);
    if (result !== JSON_SUCCESS) {
      return result;
    }
  }
  return JSON_SUCCESS;
}

export function parse_array_element(lex: JsonLexContext, sem: JsonSemAction): JsonParseErrorType {
  const astart: json_aelem_action = sem.array_element_start;
  const aend: json_aelem_action = sem.array_element_end;
  const tok: JsonTokenType = lex_peek(lex);
  let result: JsonParseErrorType = 0;
  let isnull: boolean = false;
  isnull = tok === JSON_TOKEN_NULL;
  if (astart !== null) {
    result = astart(sem.semstate, isnull);
    if (result !== JSON_SUCCESS) {
      return result;
    }
  }
  // an array element is any object, array or scalar
  switch (tok) {
    case JSON_TOKEN_OBJECT_START:
      result = parse_object(lex, sem);
      break;
    case JSON_TOKEN_ARRAY_START:
      result = parse_array(lex, sem);
      break;
    default:
      result = parse_scalar(lex, sem);
  }
  if (result !== JSON_SUCCESS) {
    return result;
  }
  if (aend !== null) {
    result = aend(sem.semstate, isnull);
    if (result !== JSON_SUCCESS) {
      return result;
    }
  }
  return JSON_SUCCESS;
}

export function parse_array(lex: JsonLexContext, sem: JsonSemAction): JsonParseErrorType {
  // an array is a possibly empty sequence of array elements, separated by
  // commas and surrounded by square brackets.
  const astart: json_struct_action = sem.array_start;
  const aend: json_struct_action = sem.array_end;
  let result: JsonParseErrorType = 0;
  check_stack_depth();
  if (astart !== null) {
    result = astart(sem.semstate);
    if (result !== JSON_SUCCESS) {
      return result;
    }
  }
  // Data inside an array is at a higher nesting level than the array
  // itself. Note that we increment this after we call the semantic routine
  // for the array start and restore it before we call the routine for the
  // array end.
  lex.lex_level++;
  result = lex_expect(JSON_PARSE_ARRAY_START, lex, JSON_TOKEN_ARRAY_START);
  if (result === JSON_SUCCESS && lex_peek(lex) !== JSON_TOKEN_ARRAY_END) {
    result = parse_array_element(lex, sem);
    while (result === JSON_SUCCESS && lex_peek(lex) === JSON_TOKEN_COMMA) {
      result = json_lex(lex);
      if (result !== JSON_SUCCESS) {
        break;
      }
      result = parse_array_element(lex, sem);
    }
  }
  if (result !== JSON_SUCCESS) {
    return result;
  }
  result = lex_expect(JSON_PARSE_ARRAY_NEXT, lex, JSON_TOKEN_ARRAY_END);
  if (result !== JSON_SUCCESS) {
    return result;
  }
  lex.lex_level--;
  if (aend !== null) {
    result = aend(sem.semstate);
    if (result !== JSON_SUCCESS) {
      return result;
    }
  }
  return JSON_SUCCESS;
}

/**
 * Lex one token from the input stream.
 *
 * When doing incremental parsing, we can reach the end of the input string
 * without having (or knowing we have) a complete token. If it's not the
 * final chunk of input, the partial token is then saved to the lex
 * structure's ptok StringInfo. On subsequent calls input is appended to this
 * buffer until we have something that we think is a complete token,
 * which is then lexed using a recursive call to json_lex. Processing then
 * continues as normal on subsequent calls.
 *
 * Note than when doing incremental processing, the lex.prev_token_terminator
 * should not be relied on. It could point into a previous input chunk or
 * worse.
 */
export function json_lex(lex: JsonLexContext): JsonParseErrorType {
  if (!lex.incremental && lex !== failed_oom && lex.inc_state !== failed_inc_oom) {
    const from = lex.token_terminator, m = from.$m, u = m.u8, end = lex.input.$o + lex.input_length;
    let s = from.$o, c = 0, lines = 0, line = 0, token = 0;
    while (s < end && ((c = u[s]) === 32 || c === 9 || c === 10 || c === 13)) {
      s++;
      if (c === 10) {
        lines++;
        line = s;
      }
    }
    if (s < end) {
      switch (c) {
        case 123: token = JSON_TOKEN_OBJECT_START; break;
        case 125: token = JSON_TOKEN_OBJECT_END; break;
        case 91: token = JSON_TOKEN_ARRAY_START; break;
        case 93: token = JSON_TOKEN_ARRAY_END; break;
        case 44: token = JSON_TOKEN_COMMA; break;
        case 58: token = JSON_TOKEN_COLON; break;
        case 34: token = JSON_TOKEN_STRING; break;
        case 48: case 49: case 50: case 51: case 52: case 53: case 54: case 55: case 56: case 57: token = JSON_TOKEN_NUMBER; break;
      }
    }
    if (token !== 0) {
      if (lines > 0) {
        lex.line_number += lines;
        lex.line_start = new Ptr(m, line);
      }
      const start = lex.token_start = new Ptr(m, s);
      if (token === JSON_TOKEN_STRING || token === JSON_TOKEN_NUMBER) {
        const result = token === JSON_TOKEN_STRING ? json_lex_string(lex) : json_lex_number(lex, start, null, null);
        if (result !== JSON_SUCCESS) {
          return result;
        }
      } else {
        lex.prev_token_terminator = from;
        lex.token_terminator = new Ptr(m, s + 1);
      }
      lex.token_type = token;
      return JSON_SUCCESS;
    }
  }
  let $tmp: Ptr;
  let s$: Mem = null, s = 0;
  const end: Ptr = lex.input.$add(lex.input_length);
  let result: JsonParseErrorType = 0;
  if (lex === failed_oom || lex.inc_state === failed_inc_oom) {
    return JSON_OUT_OF_MEMORY;
  }
  if (lex.incremental) {
    if (lex.inc_state.partial_completed) {
      // We just lexed a completed partial token on the last call, so
      // reset everything
      resetStringInfo(lex.inc_state.partial_token);
      lex.token_terminator = lex.input;
      lex.inc_state.partial_completed = false;
    }
  }
  s$ = memOf($tmp = lex.token_terminator), s = offOf($tmp);
  if (lex.incremental && lex.inc_state.partial_token.len !== 0) {
    // We have a partial token. Extend it and if completed lex it by a
    // recursive call
    const ptok: StringInfoData = lex.inc_state.partial_token;
    let added: number = 0;
    let tok_done: boolean = false;
    let partial_result: JsonParseErrorType = 0;
    if (ptok.data.$i8(0) === 34 /* '"' */) {
      // It's a string. Accumulate characters until we reach an
      // unescaped '"'.
      let escapes: number = 0;
      for (let i: number = ptok.len - 1; i > 0; i--) {
        // count the trailing backslashes on the partial token
        if (ptok.data.$i8(i) === 92 /* '\' */) {
          escapes++;
        } else {
          break;
        }
      }
      for (let i: number = 0; i < lex.input_length; i++) {
        const c: number = lex.input.$i8(i);
        ptok.len + 1 >= ptok.maxlen ? appendStringInfoChar(ptok, c) : (ptok.data.$put(ptok.len, c), ptok.data.$put(++ptok.len, 0 /* \x0 */));
        added++;
        if (c === 34 /* '"' */ && escapes % 2 === 0) {
          tok_done = true;
          break;
        }
        if (c === 92 /* '\' */) {
          escapes++;
        } else {
          escapes = 0;
        }
      }
    } else {
      // not a string
      const c: number = ptok.data.$i8(0);
      if (c === 45 /* '-' */ || c >= 48 /* '0' */ && c <= 57 /* '9' */) {
        // Accumulate numeric continuations, respecting JSON number
        // grammar: -? int [frac] [exp]
        //
        // We must track what parts of the number we've already seen
        // so we don't over-consume.  '.' is valid only once and not
        // after 'e'/'E'; 'e'/'E' is valid only once; '+'/'-' are
        // valid only immediately after 'e'/'E'.
        let numend: boolean = false;
        let seen_dot: boolean = false;
        let seen_exp: boolean = false;
        let prev: number = 0;
        // Scan existing partial token for state
        for (let j: number = 0; j < ptok.len; j++) {
          const pc: number = ptok.data.$i8(j);
          if (pc === 46 /* '.' */) {
            seen_dot = true;
          } else if (pc === 101 /* 'e' */ || pc === 69 /* 'E' */) {
            seen_exp = true;
          }
        }
        prev = ptok.data.$i8(ptok.len - 1);
        for (let i: number = 0; i < lex.input_length && !numend; i++) {
          const cc: number = lex.input.$i8(i);
          switch (cc) {
            case 43 /* '+' */:
            case 45 /* '-' */:
              if (prev !== 101 /* 'e' */ && prev !== 69 /* 'E' */) {
                numend = true;
                break;
              }
              ptok.len + 1 >= ptok.maxlen ? appendStringInfoChar(ptok, cc) : (ptok.data.$put(ptok.len, cc), ptok.data.$put(++ptok.len, 0 /* \x0 */));
              added++;
              break;
            case 46 /* '.' */:
              if (seen_dot || seen_exp) {
                numend = true;
                break;
              }
              seen_dot = true;
              ptok.len + 1 >= ptok.maxlen ? appendStringInfoChar(ptok, cc) : (ptok.data.$put(ptok.len, cc), ptok.data.$put(++ptok.len, 0 /* \x0 */));
              added++;
              break;
            case 101 /* 'e' */:
            case 69 /* 'E' */:
              if (seen_exp) {
                numend = true;
                break;
              }
              seen_exp = true;
              ptok.len + 1 >= ptok.maxlen ? appendStringInfoChar(ptok, cc) : (ptok.data.$put(ptok.len, cc), ptok.data.$put(++ptok.len, 0 /* \x0 */));
              added++;
              break;
            case 48 /* '0' */:
            case 49 /* '1' */:
            case 50 /* '2' */:
            case 51 /* '3' */:
            case 52 /* '4' */:
            case 53 /* '5' */:
            case 54 /* '6' */:
            case 55 /* '7' */:
            case 56 /* '8' */:
            case 57 /* '9' */:
              ptok.len + 1 >= ptok.maxlen ? appendStringInfoChar(ptok, cc) : (ptok.data.$put(ptok.len, cc), ptok.data.$put(++ptok.len, 0 /* \x0 */));
              added++;
              break;
            default:
              numend = true;
          }
          if (!numend) {
            prev = cc;
          }
        }
      }
      // Add any remaining alphanumeric chars. This takes care of the
      // {null, false, true} literals as well as any trailing
      // alphanumeric junk on non-string tokens.
      for (let i: number = added; i < lex.input_length; i++) {
        const cc: number = lex.input.$i8(i);
        if (cc >= 97 /* 'a' */ && cc <= 122 /* 'z' */ || cc >= 65 /* 'A' */ && cc <= 90 /* 'Z' */ || cc >= 48 /* '0' */ && cc <= 57 /* '9' */ || cc === 95 /* '_' */ || (cc & 0xff & 0x80) !== 0) {
          ptok.len + 1 >= ptok.maxlen ? appendStringInfoChar(ptok, cc) : (ptok.data.$put(ptok.len, cc), ptok.data.$put(++ptok.len, 0 /* \x0 */));
          added++;
        } else {
          tok_done = true;
          break;
        }
      }
      if (added === lex.input_length && lex.inc_state.is_last_chunk) {
        tok_done = true;
      }
    }
    if (!tok_done) {
      // We should have consumed the whole chunk in this case.
      if (!lex.inc_state.is_last_chunk) {
        return JSON_INCOMPLETE;
      }
      // json_errdetail() needs access to the accumulated token.
      lex.token_start = ptok.data;
      lex.token_terminator = ptok.data.$add(ptok.len);
      return JSON_INVALID_TOKEN;
    }
    // Everything up to lex->input[added] has been added to the partial
    // token, so move the input past it.
    lex.input = lex.input.$add(added);
    lex.input_length -= added;
    const dummy_lex = new JsonLexContext();
    dummy_lex.input = dummy_lex.token_terminator = dummy_lex.line_start = ptok.data;
    dummy_lex.line_number = lex.line_number;
    dummy_lex.input_length = ptok.len;
    dummy_lex.input_encoding = lex.input_encoding;
    dummy_lex.incremental = false;
    dummy_lex.need_escapes = lex.need_escapes;
    dummy_lex.strval = lex.strval;
    partial_result = json_lex(dummy_lex);
    // We either have a complete token or an error. In either case we need
    // to point to the partial token data for the semantic or error
    // routines. If it's not an error we'll readjust on the next call to
    // json_lex.
    lex.token_type = dummy_lex.token_type;
    lex.line_number = dummy_lex.line_number;
    // We know the prev_token_terminator must be back in some previous
    // piece of input, so we just make it NULL.
    lex.prev_token_terminator = null;
    // Normally token_start would be ptok->data, but it could be later,
    // see json_lex_string's handling of invalid escapes.
    lex.token_start = dummy_lex.token_start;
    lex.token_terminator = dummy_lex.token_terminator;
    if (partial_result === JSON_SUCCESS) {
      // make sure we've used all the input
      if (lex.token_terminator.$o - lex.token_start.$o !== ptok.len) {
        return JSON_INVALID_TOKEN;
      }
      lex.inc_state.partial_completed = true;
    }
    return partial_result;
    // end of partial token processing
  }
  // Skip leading whitespace.
  while (s < end.$o && (s$.i8[s] === 32 /* ' ' */ || s$.i8[s] === 9 /* \x9 */ || s$.i8[s] === 10 /* \xa */ || s$.i8[s] === 13 /* \xd */)) {
    if (s$.i8[s++] === 10 /* \xa */) {
      ++lex.line_number;
      lex.line_start = ptrTo(s$, s);
    }
  }
  lex.token_start = ptrTo(s$, s);
  // Determine token type.
  if (s >= end.$o) {
    lex.token_start = null;
    lex.prev_token_terminator = lex.token_terminator;
    lex.token_terminator = ptrTo(s$, s);
    lex.token_type = JSON_TOKEN_END;
  } else {
    switch (s$.i8[s]) {
      // Single-character token, some kind of punctuation mark.
      case 123 /* '{' */:
        lex.prev_token_terminator = lex.token_terminator;
        lex.token_terminator = ptrTo(s$, s + 1);
        lex.token_type = JSON_TOKEN_OBJECT_START;
        break;
      case 125 /* '}' */:
        lex.prev_token_terminator = lex.token_terminator;
        lex.token_terminator = ptrTo(s$, s + 1);
        lex.token_type = JSON_TOKEN_OBJECT_END;
        break;
      case 91 /* '[' */:
        lex.prev_token_terminator = lex.token_terminator;
        lex.token_terminator = ptrTo(s$, s + 1);
        lex.token_type = JSON_TOKEN_ARRAY_START;
        break;
      case 93 /* ']' */:
        lex.prev_token_terminator = lex.token_terminator;
        lex.token_terminator = ptrTo(s$, s + 1);
        lex.token_type = JSON_TOKEN_ARRAY_END;
        break;
      case 44 /* ',' */:
        lex.prev_token_terminator = lex.token_terminator;
        lex.token_terminator = ptrTo(s$, s + 1);
        lex.token_type = JSON_TOKEN_COMMA;
        break;
      case 58 /* ':' */:
        lex.prev_token_terminator = lex.token_terminator;
        lex.token_terminator = ptrTo(s$, s + 1);
        lex.token_type = JSON_TOKEN_COLON;
        break;
      case 34 /* '"' */:
        // string
        result = json_lex_string(lex);
        if (result !== JSON_SUCCESS) {
          return result;
        }
        lex.token_type = JSON_TOKEN_STRING;
        break;
      case 45 /* '-' */:
        // Negative number.
        result = json_lex_number(lex, ptrTo(s$, s + 1), null, null);
        if (result !== JSON_SUCCESS) {
          return result;
        }
        lex.token_type = JSON_TOKEN_NUMBER;
        break;
      case 48 /* '0' */:
      case 49 /* '1' */:
      case 50 /* '2' */:
      case 51 /* '3' */:
      case 52 /* '4' */:
      case 53 /* '5' */:
      case 54 /* '6' */:
      case 55 /* '7' */:
      case 56 /* '8' */:
      case 57 /* '9' */:
        // Positive number.
        result = json_lex_number(lex, ptrTo(s$, s), null, null);
        if (result !== JSON_SUCCESS) {
          return result;
        }
        lex.token_type = JSON_TOKEN_NUMBER;
        break;
      default:
        {
          let p$: Mem = null, p = 0;
          // We're not dealing with a string, number, legal
          // punctuation mark, or end of string.  The only legal
          // tokens we might find here are true, false, and null,
          // but for error reporting purposes we scan until we see a
          // non-alphanumeric character.  That way, we can report
          // the whole word as an unexpected token, rather than just
          // some unintuitive prefix thereof.
          for (p$ = s$, p = s; p < end.$o && (p$.i8[p] >= 97 /* 'a' */ && p$.i8[p] <= 122 /* 'z' */ || p$.i8[p] >= 65 /* 'A' */ && p$.i8[p] <= 90 /* 'Z' */ || p$.i8[p] >= 48 /* '0' */ && p$.i8[p] <= 57 /* '9' */ || p$.i8[p] === 95 /* '_' */ || (p$.i8[p] & 0xff & 0x80) !== 0); ptrTo(p$, p++)) {
          }
          // skip
          // We got some sort of unexpected punctuation or an
          // otherwise unexpected character, so just complain about
          // that one character.
          if (p === s) {
            lex.prev_token_terminator = lex.token_terminator;
            lex.token_terminator = ptrTo(s$, s + 1);
            return JSON_INVALID_TOKEN;
          }
          if (lex.incremental && !lex.inc_state.is_last_chunk && samePtr(ptrTo(p$, p), lex.input.$add(lex.input_length))) {
            appendBinaryStringInfo(lex.inc_state.partial_token, ptrTo(s$, s), end.$o - s | 0);
            return JSON_INCOMPLETE;
          }
          // We've got a real alphanumeric token here.  If it
          // happens to be true, false, or null, all is well.  If
          // not, error out.
          lex.prev_token_terminator = lex.token_terminator;
          lex.token_terminator = ptrTo(p$, p);
          if (p - s === 4) {
            if (memcmp(ptrTo(s$, s), $("true"), 4) === 0) {
              lex.token_type = JSON_TOKEN_TRUE;
            } else if (memcmp(ptrTo(s$, s), $("null"), 4) === 0) {
              lex.token_type = JSON_TOKEN_NULL;
            } else {
              return JSON_INVALID_TOKEN;
            }
          } else if (p - s === 5 && memcmp(ptrTo(s$, s), $("false"), 5) === 0) {
            lex.token_type = JSON_TOKEN_FALSE;
          } else {
            return JSON_INVALID_TOKEN;
          }
        }
    }
    // end of switch
  }
  if (lex.incremental && lex.token_type === JSON_TOKEN_END && !lex.inc_state.is_last_chunk) {
    return JSON_INCOMPLETE;
  } else {
    return JSON_SUCCESS;
  }
}

/**
 * The next token in the input stream is known to be a string; lex it.
 *
 * If lex->strval isn't NULL, fill it with the decoded string.
 * Set lex->token_terminator to the end of the decoded input, and in
 * success cases, transfer its previous value to lex->prev_token_terminator.
 * Return JSON_SUCCESS or an error code.
 *
 * Note: be careful that all error exits advance lex->token_terminator
 * to the point after the character we detected the error on.
 */
export function json_lex_string(lex: JsonLexContext): JsonParseErrorType {
  let $tmp: Ptr;
  let s$: Mem = null, s = 0;
  const end: Ptr = lex.input.$add(lex.input_length);
  let hi_surrogate: number = -1;
  // Convenience macros for error exits
  if (lex.need_escapes) {
    resetStringInfo(lex.strval);
  }
  s$ = memOf($tmp = lex.token_start), s = offOf($tmp);
  for (;;) {
    s++;
    // Premature end of the string.
    if (s >= end.$o) {
      if (lex.incremental && !lex.inc_state.is_last_chunk) {
        appendBinaryStringInfo(lex.inc_state.partial_token, lex.token_start, end.$o - lex.token_start.$o | 0);
        return JSON_INCOMPLETE;
      }
      lex.token_terminator = ptrTo(s$, s);
      return JSON_INVALID_TOKEN;
    } else if (s$.i8[s] === 34 /* '"' */) {
      break;
    } else if (s$.i8[s] === 92 /* '\' */) {
      // OK, we have an escape character.
      s++;
      if (s >= end.$o) {
        if (lex.incremental && !lex.inc_state.is_last_chunk) {
          appendBinaryStringInfo(lex.inc_state.partial_token, lex.token_start, end.$o - lex.token_start.$o | 0);
          return JSON_INCOMPLETE;
        }
        lex.token_terminator = ptrTo(s$, s);
        return JSON_INVALID_TOKEN;
      } else if (s$.i8[s] === 117 /* 'u' */) {
        let i: number = 0;
        let ch: number = 0;
        for (i = 1; i <= 4; i++) {
          s++;
          if (s >= end.$o) {
            if (lex.incremental && !lex.inc_state.is_last_chunk) {
              appendBinaryStringInfo(lex.inc_state.partial_token, lex.token_start, end.$o - lex.token_start.$o | 0);
              return JSON_INCOMPLETE;
            }
            lex.token_terminator = ptrTo(s$, s);
            return JSON_INVALID_TOKEN;
          } else if (s$.i8[s] >= 48 /* '0' */ && s$.i8[s] <= 57 /* '9' */) {
            ch = ch * 16 + (s$.i8[s] - 48 /* '0' */);
          } else if (s$.i8[s] >= 97 /* 'a' */ && s$.i8[s] <= 102 /* 'f' */) {
            ch = ch * 16 + (s$.i8[s] - 97 /* 'a' */) + 10;
          } else if (s$.i8[s] >= 65 /* 'A' */ && s$.i8[s] <= 70 /* 'F' */) {
            ch = ch * 16 + (s$.i8[s] - 65 /* 'A' */) + 10;
          } else {
            {
              const remaining: number = end.$o - s;
              let charlen: number = 0;
              charlen = pg_encoding_mblen_or_incomplete(lex.input_encoding, ptrTo(s$, s), remaining);
              lex.token_terminator = charlen <= remaining ? ptrTo(s$, s + charlen) : end;
              return JSON_UNICODE_ESCAPE_FORMAT;
            }
          }
        }
        if (lex.need_escapes) {
          // Combine surrogate pairs.
          if (is_utf16_surrogate_first(ch >>> 0)) {
            if (hi_surrogate !== -1) {
              {
                const remaining: number = end.$o - s;
                let charlen: number = 0;
                charlen = pg_encoding_mblen_or_incomplete(lex.input_encoding, ptrTo(s$, s), remaining);
                lex.token_terminator = charlen <= remaining ? ptrTo(s$, s + charlen) : end;
                return JSON_UNICODE_HIGH_SURROGATE;
              }
            }
            hi_surrogate = ch;
            continue;
          } else if (is_utf16_surrogate_second(ch >>> 0)) {
            if (hi_surrogate === -1) {
              {
                const remaining: number = end.$o - s;
                let charlen: number = 0;
                charlen = pg_encoding_mblen_or_incomplete(lex.input_encoding, ptrTo(s$, s), remaining);
                lex.token_terminator = charlen <= remaining ? ptrTo(s$, s + charlen) : end;
                return JSON_UNICODE_LOW_SURROGATE;
              }
            }
            ch = surrogate_pair_to_codepoint(hi_surrogate & 0xffff, ch & 0xffff) | 0;
            hi_surrogate = -1;
          }
          if (hi_surrogate !== -1) {
            {
              const remaining: number = end.$o - s;
              let charlen: number = 0;
              charlen = pg_encoding_mblen_or_incomplete(lex.input_encoding, ptrTo(s$, s), remaining);
              lex.token_terminator = charlen <= remaining ? ptrTo(s$, s + charlen) : end;
              return JSON_UNICODE_LOW_SURROGATE;
            }
          }
          // Reject invalid cases.  We can't have a value above
          // 0xFFFF here (since we only accepted 4 hex digits
          // above), so no need to test for out-of-range chars.
          if (ch === 0) {
            // We can't allow this, since our TEXT type doesn't
            {
              const remaining: number = end.$o - s;
              let charlen: number = 0;
              charlen = pg_encoding_mblen_or_incomplete(lex.input_encoding, ptrTo(s$, s), remaining);
              lex.token_terminator = charlen <= remaining ? ptrTo(s$, s + charlen) : end;
              return JSON_UNICODE_CODE_POINT_ZERO;
            }
          }
          {
            // Add the represented character to lex->strval.  In the
            // backend, we can let pg_unicode_to_server_noerror()
            // handle any required character set conversion; in
            // frontend, we can only deal with trivial conversions.
            const cbuf = newBytes(17);
            if (!pg_unicode_to_server_noerror(ch >>> 0, cbuf)) {
              {
                const remaining: number = end.$o - s;
                let charlen: number = 0;
                charlen = pg_encoding_mblen_or_incomplete(lex.input_encoding, ptrTo(s$, s), remaining);
                lex.token_terminator = charlen <= remaining ? ptrTo(s$, s + charlen) : end;
                return JSON_UNICODE_UNTRANSLATABLE;
              }
            }
            appendStringInfoString(lex.strval, cbuf);
          }
          // FRONTEND
        }
      } else if (lex.need_escapes) {
        if (hi_surrogate !== -1) {
          {
            const remaining: number = end.$o - s;
            let charlen: number = 0;
            charlen = pg_encoding_mblen_or_incomplete(lex.input_encoding, ptrTo(s$, s), remaining);
            lex.token_terminator = charlen <= remaining ? ptrTo(s$, s + charlen) : end;
            return JSON_UNICODE_LOW_SURROGATE;
          }
        }
        switch (s$.i8[s]) {
          case 34 /* '"' */:
          case 92 /* '\' */:
          case 47 /* \x2f */:
            appendStringInfoChar(lex.strval, s$.i8[s]);
            break;
          case 98 /* 'b' */:
            appendStringInfoChar(lex.strval, 8 /* \x8 */);
            break;
          case 102 /* 'f' */:
            appendStringInfoChar(lex.strval, 12 /* \xc */);
            break;
          case 110 /* 'n' */:
            appendStringInfoChar(lex.strval, 10 /* \xa */);
            break;
          case 114 /* 'r' */:
            appendStringInfoChar(lex.strval, 13 /* \xd */);
            break;
          case 116 /* 't' */:
            appendStringInfoChar(lex.strval, 9 /* \x9 */);
            break;
          default:
            // Not a valid string escape, so signal error.  We
            // adjust token_start so that just the escape sequence
            // is reported, not the whole string.
            lex.token_start = ptrTo(s$, s);
            {
              const remaining: number = end.$o - s;
              let charlen: number = 0;
              charlen = pg_encoding_mblen_or_incomplete(lex.input_encoding, ptrTo(s$, s), remaining);
              lex.token_terminator = charlen <= remaining ? ptrTo(s$, s + charlen) : end;
              return JSON_ESCAPING_INVALID;
            }
        }
      } else if (strchr($("\"\\/bfnrt"), s$.i8[s]) === null) {
        // Simpler processing if we're not bothered about de-escaping
        //
        // It's very tempting to remove the strchr() call here and
        // replace it with a switch statement, but testing so far has
        // shown it's not a performance win.
        lex.token_start = ptrTo(s$, s);
        {
          const remaining: number = end.$o - s;
          let charlen: number = 0;
          charlen = pg_encoding_mblen_or_incomplete(lex.input_encoding, ptrTo(s$, s), remaining);
          lex.token_terminator = charlen <= remaining ? ptrTo(s$, s + charlen) : end;
          return JSON_ESCAPING_INVALID;
        }
      }
    } else {
      let p$: Mem = s$, p = s;
      if (hi_surrogate !== -1) {
        {
          const remaining: number = end.$o - s;
          let charlen: number = 0;
          charlen = pg_encoding_mblen_or_incomplete(lex.input_encoding, ptrTo(s$, s), remaining);
          lex.token_terminator = charlen <= remaining ? ptrTo(s$, s + charlen) : end;
          return JSON_UNICODE_LOW_SURROGATE;
        }
      }
      // Skip to the first byte that requires special handling, so we
      // can batch calls to jsonapi_appendBinaryStringInfo.
      for (let c = 0; p < end.$o && (c = p$.u8[p]) > 31 && c !== 92 && c !== 34; p++) {}
      for (; p < end.$o; ptrTo(p$, p++)) {
        if (p$.i8[p] === 92 /* '\' */ || p$.i8[p] === 34 /* '"' */) {
          break;
        } else if ((p$.i8[p] & 0xff) <= 31) {
          // Per RFC4627, these characters MUST be escaped.
          // Since *p isn't printable, exclude it from the context
          // string
          lex.token_terminator = ptrTo(p$, p);
          return JSON_ESCAPING_REQUIRED;
        }
      }
      if (lex.need_escapes) {
        appendBinaryStringInfo(lex.strval, ptrTo(s$, s), p - s | 0);
      }
      // s will be incremented at the top of the loop, so set it to just
      // behind our lookahead position
      s$ = p$, s = p - 1;
    }
  }
  if (hi_surrogate !== -1) {
    lex.token_terminator = ptrTo(s$, s + 1);
    return JSON_UNICODE_LOW_SURROGATE;
  }
  // Hooray, we found the end of the string!
  lex.prev_token_terminator = lex.token_terminator;
  lex.token_terminator = ptrTo(s$, s + 1);
  return JSON_SUCCESS;
}

/**
 * The next token in the input stream is known to be a number; lex it.
 *
 * In JSON, a number consists of four parts:
 *
 * (1) An optional minus sign ('-').
 *
 * (2) Either a single '0', or a string of one or more digits that does not
 *    begin with a '0'.
 *
 * (3) An optional decimal part, consisting of a period ('.') followed by
 *    one or more digits.  (Note: While this part can be omitted
 *    completely, it's not OK to have only the decimal point without
 *    any digits afterwards.)
 *
 * (4) An optional exponent part, consisting of 'e' or 'E', optionally
 *    followed by '+' or '-', followed by one or more digits.  (Note:
 *    As with the decimal part, if 'e' or 'E' is present, it must be
 *    followed by at least one digit.)
 *
 * The 's' argument to this function points to the ostensible beginning
 * of part 2 - i.e. the character after any optional minus sign, or the
 * first character of the string if there is none.
 *
 * If num_err is not NULL, we return an error flag to *num_err rather than
 * raising an error for a badly-formed number.  Also, if total_len is not NULL
 * the distance from lex->input to the token end+1 is returned to *total_len.
 */
export function json_lex_number(lex: JsonLexContext, s_in: Ptr, num_err: Arr<boolean>, total_len: Arr<number>): JsonParseErrorType {
  let s$ = memOf(s_in), s = offOf(s_in);
  let error: boolean = false;
  let len: number = s - lex.input.$o | 0;
  // Part (1): leading sign indicator.
  // Caller already did this for us; so do nothing.
  // Part (2): parse main digit string.
  if (len < lex.input_length && s$.i8[s] === 48 /* '0' */) {
    s++;
    len++;
  } else if (len < lex.input_length && s$.i8[s] >= 49 /* '1' */ && s$.i8[s] <= 57 /* '9' */) {
    do {
      s++;
      len++;
    } while (len < lex.input_length && s$.i8[s] >= 48 /* '0' */ && s$.i8[s] <= 57 /* '9' */);
  } else {
    error = true;
  }
  // Part (3): parse optional decimal portion.
  if (len < lex.input_length && s$.i8[s] === 46 /* '.' */) {
    s++;
    len++;
    if (len === lex.input_length || s$.i8[s] < 48 /* '0' */ || s$.i8[s] > 57 /* '9' */) {
      error = true;
    } else {
      do {
        s++;
        len++;
      } while (len < lex.input_length && s$.i8[s] >= 48 /* '0' */ && s$.i8[s] <= 57 /* '9' */);
    }
  }
  // Part (4): parse optional exponent.
  if (len < lex.input_length && (s$.i8[s] === 101 /* 'e' */ || s$.i8[s] === 69 /* 'E' */)) {
    s++;
    len++;
    if (len < lex.input_length && (s$.i8[s] === 43 /* '+' */ || s$.i8[s] === 45 /* '-' */)) {
      s++;
      len++;
    }
    if (len === lex.input_length || s$.i8[s] < 48 /* '0' */ || s$.i8[s] > 57 /* '9' */) {
      error = true;
    } else {
      do {
        s++;
        len++;
      } while (len < lex.input_length && s$.i8[s] >= 48 /* '0' */ && s$.i8[s] <= 57 /* '9' */);
    }
  }
  // Check for trailing garbage.  As in json_lex(), any alphanumeric stuff
  // here should be considered part of the token for error-reporting
  // purposes.
  for (; len < lex.input_length && (s$.i8[s] >= 97 /* 'a' */ && s$.i8[s] <= 122 /* 'z' */ || s$.i8[s] >= 65 /* 'A' */ && s$.i8[s] <= 90 /* 'Z' */ || s$.i8[s] >= 48 /* '0' */ && s$.i8[s] <= 57 /* '9' */ || s$.i8[s] === 95 /* '_' */ || (s$.i8[s] & 0xff & 0x80) !== 0); s++, len++) {
    error = true;
  }
  if (total_len !== null) {
    total_len[0] = len;
  }
  if (lex.incremental && !lex.inc_state.is_last_chunk && len >= lex.input_length) {
    appendBinaryStringInfo(lex.inc_state.partial_token, lex.token_start, s - lex.token_start.$o | 0);
    if (num_err !== null) {
      num_err[0] = error;
    }
    return JSON_INCOMPLETE;
  } else if (num_err !== null) {
    // let the caller handle any error
    num_err[0] = error;
  } else {
    // return token endpoint
    lex.prev_token_terminator = lex.token_terminator;
    lex.token_terminator = ptrTo(s$, s);
    // handle error if any
    if (error) {
      return JSON_INVALID_TOKEN;
    }
  }
  return JSON_SUCCESS;
}

/**
 * Report a parse error.
 *
 * lex->token_start and lex->token_terminator must identify the current token.
 */
export function report_parse_error(ctx: number, lex: JsonLexContext): JsonParseErrorType {
  // Handle case where the input ended prematurely.
  if (lex.token_start === null || lex.token_type === JSON_TOKEN_END) {
    return JSON_EXPECTED_MORE;
  }
  // Otherwise choose the error type based on the parsing context.
  switch (ctx) {
    case JSON_PARSE_END:
      return JSON_EXPECTED_END;
    case JSON_PARSE_VALUE:
      return JSON_EXPECTED_JSON;
    case JSON_PARSE_STRING:
      return JSON_EXPECTED_STRING;
    case JSON_PARSE_ARRAY_START:
      return JSON_EXPECTED_ARRAY_FIRST;
    case JSON_PARSE_ARRAY_NEXT:
      return JSON_EXPECTED_ARRAY_NEXT;
    case JSON_PARSE_OBJECT_START:
      return JSON_EXPECTED_OBJECT_FIRST;
    case JSON_PARSE_OBJECT_LABEL:
      return JSON_EXPECTED_COLON;
    case JSON_PARSE_OBJECT_NEXT:
      return JSON_EXPECTED_OBJECT_NEXT;
    case JSON_PARSE_OBJECT_COMMA:
      return JSON_EXPECTED_STRING;
  }
  // We don't use a default: case, so that the compiler will warn about
  // unhandled enum values.
  return JSON_SUCCESS; // silence stupider compilers
}

/**
 * Construct an (already translated) detail message for a JSON error.
 *
 * The returned pointer should not be freed, the allocation is either static
 * or owned by the JsonLexContext.
 */
export function json_errdetail(error: JsonParseErrorType, lex: JsonLexContext): Ptr {
  if (error === JSON_OUT_OF_MEMORY || lex === failed_oom) {
    // Short circuit. Allocating anything for this case is unhelpful.
    return $("out of memory");
  }
  if (lex.errormsg) {
    resetStringInfo(lex.errormsg);
  } else {
    lex.errormsg = makeStringInfo();
  }
  // A helper for error messages that should print the current token. The
  // format must contain exactly one %.*s specifier.
  switch (error) {
    case JSON_INCOMPLETE:
    case JSON_SUCCESS:
      // fall through to the error code after switch
      break;
    case JSON_INVALID_LEXER_TYPE:
      if (lex.incremental) {
        return $("Recursive descent parser cannot use incremental lexer.");
      } else {
        return $("Incremental parser requires incremental lexer.");
      }
    case JSON_NESTING_TOO_DEEP:
      return $("JSON nested too deep, maximum permitted depth is 6400.");
    case JSON_ESCAPING_INVALID:
      appendStringInfo(lex.errormsg, "Escape sequence \"\\%.*s\" is invalid.", lex.token_terminator.$o - lex.token_start.$o | 0, lex.token_start);
      break;
    case JSON_ESCAPING_REQUIRED:
      appendStringInfo(lex.errormsg, "Character with value 0x%02x must be escaped.", lex.token_terminator.$i8(0) & 0xff);
      break;
    case JSON_EXPECTED_END:
      appendStringInfo(lex.errormsg, "Expected end of input, but found \"%.*s\".", lex.token_terminator.$o - lex.token_start.$o | 0, lex.token_start);
      break;
    case JSON_EXPECTED_ARRAY_FIRST:
      appendStringInfo(lex.errormsg, "Expected array element or \"]\", but found \"%.*s\".", lex.token_terminator.$o - lex.token_start.$o | 0, lex.token_start);
      break;
    case JSON_EXPECTED_ARRAY_NEXT:
      appendStringInfo(lex.errormsg, "Expected \",\" or \"]\", but found \"%.*s\".", lex.token_terminator.$o - lex.token_start.$o | 0, lex.token_start);
      break;
    case JSON_EXPECTED_COLON:
      appendStringInfo(lex.errormsg, "Expected \":\", but found \"%.*s\".", lex.token_terminator.$o - lex.token_start.$o | 0, lex.token_start);
      break;
    case JSON_EXPECTED_JSON:
      appendStringInfo(lex.errormsg, "Expected JSON value, but found \"%.*s\".", lex.token_terminator.$o - lex.token_start.$o | 0, lex.token_start);
      break;
    case JSON_EXPECTED_MORE:
      return $("The input string ended unexpectedly.");
    case JSON_EXPECTED_OBJECT_FIRST:
      appendStringInfo(lex.errormsg, "Expected string or \"}\", but found \"%.*s\".", lex.token_terminator.$o - lex.token_start.$o | 0, lex.token_start);
      break;
    case JSON_EXPECTED_OBJECT_NEXT:
      appendStringInfo(lex.errormsg, "Expected \",\" or \"}\", but found \"%.*s\".", lex.token_terminator.$o - lex.token_start.$o | 0, lex.token_start);
      break;
    case JSON_EXPECTED_STRING:
      appendStringInfo(lex.errormsg, "Expected string, but found \"%.*s\".", lex.token_terminator.$o - lex.token_start.$o | 0, lex.token_start);
      break;
    case JSON_INVALID_TOKEN:
      appendStringInfo(lex.errormsg, "Token \"%.*s\" is invalid.", lex.token_terminator.$o - lex.token_start.$o | 0, lex.token_start);
      break;
    case JSON_OUT_OF_MEMORY:
      // should have been handled above; use the error path
      break;
    case JSON_UNICODE_CODE_POINT_ZERO:
      return $("\\u0000 cannot be converted to text.");
    case JSON_UNICODE_ESCAPE_FORMAT:
      return $("\"\\u\" must be followed by four hexadecimal digits.");
    case JSON_UNICODE_HIGH_ESCAPE:
      // note: this case is only reachable in frontend not backend
      return $("Unicode escape values cannot be used for code point values above 007F when the encoding is not UTF8.");
    case JSON_UNICODE_UNTRANSLATABLE:
      // Note: this case is only reachable in backend and not frontend.
      // #ifdef it away so the frontend doesn't try to link against
      // backend functionality.
      return psprintf("Unicode escape value could not be translated to the server's encoding %s.", GetDatabaseEncodingName());
    case JSON_UNICODE_HIGH_SURROGATE:
      return $("Unicode high surrogate must not follow a high surrogate.");
    case JSON_UNICODE_LOW_SURROGATE:
      return $("Unicode low surrogate must follow a high surrogate.");
    case JSON_SEM_ACTION_FAILED:
      // fall through to the error code after switch
      break;
  }
  // Note that lex->errormsg can be NULL in shlib code.
  if (lex.errormsg !== null && lex.errormsg.len === 0) {
    // We don't use a default: case, so that the compiler will warn about
    // unhandled enum values.  But this needs to be here anyway to cover
    // the possibility of an incorrect input.
    appendStringInfo(lex.errormsg, "unexpected json parse error type: %d", error | 0);
  }
  return lex.errormsg.data;
}

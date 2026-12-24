import { Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';
import type { JsonIncrementalState, JsonParserStack } from '../../common/jsonapi.ts';
import type { StringInfoData } from '../lib/stringinfo.ts';

export const JSONLEX_FREE_STRUCT = 1;
export const JSONLEX_FREE_STRVAL = 2;
export const JSONLEX_CTX_OWNS_TOKENS = 4;
export const JSON_TOKEN_INVALID: number = 0;
export const JSON_TOKEN_STRING: number = 1;
export const JSON_TOKEN_NUMBER: number = 2;
export const JSON_TOKEN_OBJECT_START: number = 3;
export const JSON_TOKEN_OBJECT_END: number = 4;
export const JSON_TOKEN_ARRAY_START: number = 5;
export const JSON_TOKEN_ARRAY_END: number = 6;
export const JSON_TOKEN_COMMA: number = 7;
export const JSON_TOKEN_COLON: number = 8;
export const JSON_TOKEN_TRUE: number = 9;
export const JSON_TOKEN_FALSE: number = 10;
export const JSON_TOKEN_NULL: number = 11;
export const JSON_TOKEN_END: number = 12;
export const JSON_SUCCESS: number = 0;
export const JSON_INCOMPLETE: number = 1;
export const JSON_INVALID_LEXER_TYPE: number = 2;
export const JSON_NESTING_TOO_DEEP: number = 3;
export const JSON_ESCAPING_INVALID: number = 4;
export const JSON_ESCAPING_REQUIRED: number = 5;
export const JSON_EXPECTED_ARRAY_FIRST: number = 6;
export const JSON_EXPECTED_ARRAY_NEXT: number = 7;
export const JSON_EXPECTED_COLON: number = 8;
export const JSON_EXPECTED_END: number = 9;
export const JSON_EXPECTED_JSON: number = 10;
export const JSON_EXPECTED_MORE: number = 11;
export const JSON_EXPECTED_OBJECT_FIRST: number = 12;
export const JSON_EXPECTED_OBJECT_NEXT: number = 13;
export const JSON_EXPECTED_STRING: number = 14;
export const JSON_INVALID_TOKEN: number = 15;
export const JSON_OUT_OF_MEMORY: number = 16;
export const JSON_UNICODE_CODE_POINT_ZERO: number = 17;
export const JSON_UNICODE_ESCAPE_FORMAT: number = 18;
export const JSON_UNICODE_HIGH_ESCAPE: number = 19;
export const JSON_UNICODE_UNTRANSLATABLE: number = 20;
export const JSON_UNICODE_HIGH_SURROGATE: number = 21;
export const JSON_UNICODE_LOW_SURROGATE: number = 22;
export const JSON_SEM_ACTION_FAILED: number = 23;
export type JsonTokenType = number;
export type JsonParseErrorType = number;
export type json_struct_action = (a0: any) => JsonParseErrorType;
export type json_ofield_action = (a0: any, a1: Ptr, a2: boolean) => JsonParseErrorType;
export type json_aelem_action = (a0: any, a1: boolean) => JsonParseErrorType;
export type json_scalar_action = (a0: any, a1: Ptr, a2: JsonTokenType) => JsonParseErrorType;

export class JsonLexContext extends Struct {
  input: Ptr = null;
  input_length: number = 0;
  input_encoding: number = 0;
  token_start: Ptr = null;
  token_terminator: Ptr = null;
  prev_token_terminator: Ptr = null;
  incremental: boolean = false;
  token_type: JsonTokenType = 0;
  lex_level: number = 0;
  flags: number = 0;
  /** line number, starting from 1 */
  line_number: number = 0;
  /** where that line starts within input */
  line_start: Ptr = null;
  pstack: JsonParserStack = null;
  inc_state: JsonIncrementalState = null;
  need_escapes: boolean = false;
  /** only used if need_escapes == true */
  strval: StringInfoData = null;
  errormsg: StringInfoData = null;
  $copy(s: any): void { this.input = s.input; this.input_length = s.input_length; this.input_encoding = s.input_encoding; this.token_start = s.token_start; this.token_terminator = s.token_terminator; this.prev_token_terminator = s.prev_token_terminator; this.incremental = s.incremental; this.token_type = s.token_type; this.lex_level = s.lex_level; this.flags = s.flags; this.line_number = s.line_number; this.line_start = s.line_start; this.pstack = s.pstack; this.inc_state = s.inc_state; this.need_escapes = s.need_escapes; this.strval = s.strval; this.errormsg = s.errormsg; }
  $clear(): void { this.input = null; this.input_length = 0; this.input_encoding = 0; this.token_start = null; this.token_terminator = null; this.prev_token_terminator = null; this.incremental = false; this.token_type = 0; this.lex_level = 0; this.flags = 0; this.line_number = 0; this.line_start = null; this.pstack = null; this.inc_state = null; this.need_escapes = false; this.strval = null; this.errormsg = null; }
  static at(p: JsonLexContext, i: number): JsonLexContext { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 120;
  static $layout: Layout = [["input", 0, "ptr", 0], ["input_length", 8, "un64", 0], ["input_encoding", 16, "i32", 0], ["token_start", 24, "ptr", 0], ["token_terminator", 32, "ptr", 0], ["prev_token_terminator", 40, "ptr", 0], ["incremental", 48, "bool", 0], ["token_type", 52, "e32", 0], ["lex_level", 56, "i32", 0], ["flags", 60, "u32", 0], ["line_number", 64, "i32", 0], ["line_start", 72, "ptr", 0], ["pstack", 80, "ptr", 0], ["inc_state", 88, "ptr", 0], ["need_escapes", 96, "bool", 0], ["strval", 104, "ptr", 0], ["errormsg", 112, "ptr", 0]];
}

/**
 * Semantic Action structure for use in parsing json.
 *
 * Any of these actions can be NULL, in which case nothing is done at that
 * point, Likewise, semstate can be NULL. Using an all-NULL structure amounts
 * to doing a pure parse with no side-effects, and is therefore exactly
 * what the json input routines do.
 *
 * By default, the 'fname' and 'token' strings passed to these actions are
 * palloc'd.  They are not free'd or used further by the parser, so the action
 * function is free to do what it wishes with them. This behavior may be
 * modified by setJsonLexContextOwnsTokens().
 *
 * All action functions return JsonParseErrorType.  If the result isn't
 * JSON_SUCCESS, the parse is abandoned and that error code is returned.
 * If it is JSON_SEM_ACTION_FAILED, the action function is responsible
 * for having reported the error in some appropriate way.
 */
export class JsonSemAction extends Struct {
  semstate: any = null;
  object_start: json_struct_action = null;
  object_end: json_struct_action = null;
  array_start: json_struct_action = null;
  array_end: json_struct_action = null;
  object_field_start: json_ofield_action = null;
  object_field_end: json_ofield_action = null;
  array_element_start: json_aelem_action = null;
  array_element_end: json_aelem_action = null;
  scalar: json_scalar_action = null;
  $copy(s: any): void { this.semstate = s.semstate; this.object_start = s.object_start; this.object_end = s.object_end; this.array_start = s.array_start; this.array_end = s.array_end; this.object_field_start = s.object_field_start; this.object_field_end = s.object_field_end; this.array_element_start = s.array_element_start; this.array_element_end = s.array_element_end; this.scalar = s.scalar; }
  $clear(): void { this.semstate = null; this.object_start = null; this.object_end = null; this.array_start = null; this.array_end = null; this.object_field_start = null; this.object_field_end = null; this.array_element_start = null; this.array_element_end = null; this.scalar = null; }
  static at(p: JsonSemAction, i: number): JsonSemAction { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 80;
  static $layout: Layout = [["semstate", 0, "ptr", 0], ["object_start", 8, "ptr", 0], ["object_end", 16, "ptr", 0], ["array_start", 24, "ptr", 0], ["array_end", 32, "ptr", 0], ["object_field_start", 40, "ptr", 0], ["object_field_end", 48, "ptr", 0], ["array_element_start", 56, "ptr", 0], ["array_element_end", 64, "ptr", 0], ["scalar", 72, "ptr", 0]];
}

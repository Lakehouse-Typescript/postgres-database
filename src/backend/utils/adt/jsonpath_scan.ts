import { jsonpath_yyparse } from './jsonpath_gram.ts';
import { JsonPathString } from './jsonpath_internal.ts';
import { errcode, errdetail, errmsg, errmsg_internal } from '../error/elog.ts';
import { pg_unicode_to_server, pg_unicode_to_server_noerror } from '../mb/mbutils.ts';
import { is_utf16_surrogate_first, is_utf16_surrogate_second, surrogate_pair_to_codepoint } from '../../../include/mb/pg_wchar.inline.ts';
import { T_ErrorSaveContext } from '../../../include/nodes/nodes.ts';
import { EINVAL, ENOMEM } from '../../../include/system.ts';
import { ABS_P, AND_P, ANY_P, BIGINT_P, BOOLEAN_P, CEILING_P, DATETIME_P, DATE_P, DECIMAL_P, DOUBLE_P, EQUAL_P, EXISTS_P, FALSE_P, FLAG_P, FLOOR_P, GREATEREQUAL_P, GREATER_P, IDENT_P, INTEGER_P, INT_P, IS_P, KEYVALUE_P, LAST_P, LAX_P, LESSEQUAL_P, LESS_P, LIKE_REGEX_P, NOTEQUAL_P, NOT_P, NULL_P, NUMBER_P, NUMERIC_P, OR_P, SIZE_P, STARTS_P, STRICT_P, STRINGFUNC_P, STRING_P, STR_BTRIM_P, STR_INITCAP_P, STR_LOWER_P, STR_LTRIM_P, STR_REPLACE_P, STR_RTRIM_P, STR_SPLIT_PART_P, STR_UPPER_P, TIMESTAMP_P, TIMESTAMP_TZ_P, TIME_P, TIME_TZ_P, TO_P, TRUE_P, TYPE_P, UNKNOWN_P, VARIABLE_P, WITH_P } from '../../../include/utils/adt/jsonpath_gram.ts';
import { pg_strncasecmp } from '../../../port/pgstrcasecmp.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, View, allocator, asView, assignAs, bare, elemAt, fillAs, firstOf, indexOf, memOf, memcpy, newArray, newBytes, offOf, ptrOrder, ptrTo, reallocArr, reserve, reserved, shr64, structArray, structTable, subArr, toInt8, typed } from '../../../runtime/c.ts';
import { elog, ereport, errsave } from '../../../runtime/error.ts';
import { errno, set_errno, strlen, strncmp } from '../../../runtime/libc.ts';
import { palloc, pfree, repalloc } from '../../../runtime/memory.ts';
import { exit } from '../../../runtime/process.ts';
import { clearerr, ferror, fread, getc, stdin, stdout } from '../../../runtime/stdio.ts';
import type { ErrorSaveContext } from '../../../include/nodes/miscnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { YYSTYPE } from '../../../include/utils/adt/jsonpath_gram.ts';
import type { JsonPathParseResult } from '../../../include/utils/jsonpath.ts';
import type { FILE } from '../../../runtime/stdio.ts';

export const YY_BUF_SIZE = 16384;
export const INITIAL = 0;
export const xc = 4;
export const xvq = 3;
export const xq = 1;
export const xnq = 2;
export const YY_END_OF_BUFFER = 54;
export const YY_BUFFER_NEW = 0;
export const YY_BUFFER_NORMAL = 1;
export const YY_MORE_ADJ = 0;
export const EOB_ACT_END_OF_FILE = 1;
export const EOB_ACT_CONTINUE_SCAN = 0;
export const EOB_ACT_LAST_MATCH = 2;
export const YY_BUFFER_EOF_PENDING = 2;
export const YY_READ_BUF_SIZE = 8192;
export const YY_END_OF_BUFFER_CHAR = 0;
export const YY_EXIT_FAILURE = 2;

export type flex_int8_t = number;

export type flex_uint8_t = number;

export type flex_int16_t = number;

export type flex_uint16_t = number;

export type flex_int32_t = number;

export type flex_uint32_t = number;

export type yy_size_t = number;

export type YY_CHAR = number;

export class yy_buffer_state extends Struct {
  yy_input_file: FILE = null;
  /** input buffer */
  yy_ch_buf: Ptr = null;
  /** current position in input buffer */
  yy_buf_pos: Ptr = null;
  yy_buf_size: number = 0;
  yy_n_chars: number = 0;
  yy_is_our_buffer: number = 0;
  yy_is_interactive: number = 0;
  yy_at_bol: number = 0;
  /** *< The line count. */
  yy_bs_lineno: number = 0;
  /** *< The column count. */
  yy_bs_column: number = 0;
  yy_fill_buffer: number = 0;
  yy_buffer_status: number = 0;
  $copy(s: any): void { this.yy_input_file = s.yy_input_file; this.yy_ch_buf = s.yy_ch_buf; this.yy_buf_pos = s.yy_buf_pos; this.yy_buf_size = s.yy_buf_size; this.yy_n_chars = s.yy_n_chars; this.yy_is_our_buffer = s.yy_is_our_buffer; this.yy_is_interactive = s.yy_is_interactive; this.yy_at_bol = s.yy_at_bol; this.yy_bs_lineno = s.yy_bs_lineno; this.yy_bs_column = s.yy_bs_column; this.yy_fill_buffer = s.yy_fill_buffer; this.yy_buffer_status = s.yy_buffer_status; }
  $clear(): void { this.yy_input_file = null; this.yy_ch_buf = null; this.yy_buf_pos = null; this.yy_buf_size = 0; this.yy_n_chars = 0; this.yy_is_our_buffer = 0; this.yy_is_interactive = 0; this.yy_at_bol = 0; this.yy_bs_lineno = 0; this.yy_bs_column = 0; this.yy_fill_buffer = 0; this.yy_buffer_status = 0; }
  static at(p: yy_buffer_state, i: number): yy_buffer_state { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["yy_input_file", 0, "ptr", 0], ["yy_ch_buf", 8, "ptr", 0], ["yy_buf_pos", 16, "ptr", 0], ["yy_buf_size", 24, "i32", 0], ["yy_n_chars", 28, "i32", 0], ["yy_is_our_buffer", 32, "i32", 0], ["yy_is_interactive", 36, "i32", 0], ["yy_at_bol", 40, "i32", 0], ["yy_bs_lineno", 44, "i32", 0], ["yy_bs_column", 48, "i32", 0], ["yy_fill_buffer", 52, "i32", 0], ["yy_buffer_status", 56, "i32", 0]];
}

export class yy_trans_info extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get yy_verify(): number { return this.$m.getI16(this.$o); }
  set yy_verify(v: number) { this.$m.setI16(this.$o, v); }
  get yy_nxt(): number { return this.$m.getI16(this.$o + 2); }
  set yy_nxt(v: number) { this.$m.setI16(this.$o + 2, v); }
  static of(p: any): yy_trans_info { return p === null || p.constructor === yy_trans_info ? p : p.$m !== undefined ? new yy_trans_info(p.$m, p.$o) : asView(yy_trans_info, p); }
  static at(p: Ptr, i: number): yy_trans_info { return new yy_trans_info(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): yy_trans_info { return new yy_trans_info(p.$m, p.$o + n); }
  static alloc(n: number = 4): yy_trans_info { const o = reserve(n); return new yy_trans_info(reserved, o); }
  static palloc(n: number = 4): yy_trans_info { const o = allocator.take(allocator.current(), n); return new yy_trans_info(reserved, o); }
  static $size = 4;
}

export class jsonpath_yy_extra_type extends bare(JsonPathString) {
  constructor() { super(); this.val = null; this.len = 0; this.total = 0; }
  $copy(s: any): void { super.$copy(s);  }
  $clear(): void { super.$clear();  }
  static at(p: jsonpath_yy_extra_type, i: number): jsonpath_yy_extra_type { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [];
}

/** Holds the entire state of the reentrant scanner. */
export class yyguts_t extends Struct {
  yyextra_r: jsonpath_yy_extra_type = null;
  yyin_r: FILE = null;
  yyout_r: FILE = null;
  /** *< index of top of stack. */
  yy_buffer_stack_top: number = 0;
  /** *< capacity of stack. */
  yy_buffer_stack_max: number = 0;
  /** *< Stack as an array. */
  yy_buffer_stack: Arr<yy_buffer_state> = null;
  yy_hold_char: number = 0;
  yy_n_chars: number = 0;
  yyleng_r: number = 0;
  yy_c_buf_p: Ptr = null;
  yy_init: number = 0;
  yy_start: number = 0;
  yy_did_buffer_switch_on_eof: number = 0;
  yy_start_stack_ptr: number = 0;
  yy_start_stack_depth: number = 0;
  yy_start_stack: Arr<number> = null;
  yy_last_accepting_state: yy_trans_info = null;
  yy_last_accepting_cpos: Ptr = null;
  yylineno_r: number = 0;
  yy_flex_debug_r: number = 0;
  yytext_r: Ptr = null;
  yy_more_flag: number = 0;
  yy_more_len: number = 0;
  yylval_r: YYSTYPE = null;
  $copy(s: any): void { this.yyextra_r = s.yyextra_r; this.yyin_r = s.yyin_r; this.yyout_r = s.yyout_r; this.yy_buffer_stack_top = s.yy_buffer_stack_top; this.yy_buffer_stack_max = s.yy_buffer_stack_max; this.yy_buffer_stack = s.yy_buffer_stack; this.yy_hold_char = s.yy_hold_char; this.yy_n_chars = s.yy_n_chars; this.yyleng_r = s.yyleng_r; this.yy_c_buf_p = s.yy_c_buf_p; this.yy_init = s.yy_init; this.yy_start = s.yy_start; this.yy_did_buffer_switch_on_eof = s.yy_did_buffer_switch_on_eof; this.yy_start_stack_ptr = s.yy_start_stack_ptr; this.yy_start_stack_depth = s.yy_start_stack_depth; this.yy_start_stack = s.yy_start_stack; this.yy_last_accepting_state = s.yy_last_accepting_state; this.yy_last_accepting_cpos = s.yy_last_accepting_cpos; this.yylineno_r = s.yylineno_r; this.yy_flex_debug_r = s.yy_flex_debug_r; this.yytext_r = s.yytext_r; this.yy_more_flag = s.yy_more_flag; this.yy_more_len = s.yy_more_len; this.yylval_r = s.yylval_r; }
  $clear(): void { this.yyextra_r = null; this.yyin_r = null; this.yyout_r = null; this.yy_buffer_stack_top = 0; this.yy_buffer_stack_max = 0; this.yy_buffer_stack = null; this.yy_hold_char = 0; this.yy_n_chars = 0; this.yyleng_r = 0; this.yy_c_buf_p = null; this.yy_init = 0; this.yy_start = 0; this.yy_did_buffer_switch_on_eof = 0; this.yy_start_stack_ptr = 0; this.yy_start_stack_depth = 0; this.yy_start_stack = null; this.yy_last_accepting_state = null; this.yy_last_accepting_cpos = null; this.yylineno_r = 0; this.yy_flex_debug_r = 0; this.yytext_r = null; this.yy_more_flag = 0; this.yy_more_len = 0; this.yylval_r = null; }
  static at(p: yyguts_t, i: number): yyguts_t { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 152;
  static $layout: Layout = [["yyextra_r", 0, "ptr", 0], ["yyin_r", 8, "ptr", 0], ["yyout_r", 16, "ptr", 0], ["yy_buffer_stack_top", 24, "un64", 0], ["yy_buffer_stack_max", 32, "un64", 0], ["yy_buffer_stack", 40, "ptr", 0], ["yy_hold_char", 48, "i8", 0], ["yy_n_chars", 52, "i32", 0], ["yyleng_r", 56, "i32", 0], ["yy_c_buf_p", 64, "ptr", 0], ["yy_init", 72, "i32", 0], ["yy_start", 76, "i32", 0], ["yy_did_buffer_switch_on_eof", 80, "i32", 0], ["yy_start_stack_ptr", 84, "i32", 0], ["yy_start_stack_depth", 88, "i32", 0], ["yy_start_stack", 96, "ptr", 0], ["yy_last_accepting_state", 104, "ptr", 0], ["yy_last_accepting_cpos", 112, "ptr", 0], ["yylineno_r", 120, "i32", 0], ["yy_flex_debug_r", 124, "i32", 0], ["yytext_r", 128, "ptr", 0], ["yy_more_flag", 136, "i32", 0], ["yy_more_len", 140, "i32", 0], ["yylval_r", 144, "ptr", 0]];
}

export class JsonPathKeyword extends Struct {
  len: number = 0;
  lowercase: boolean = false;
  val: number = 0;
  keyword: Ptr = null;
  $copy(s: any): void { this.len = s.len; this.lowercase = s.lowercase; this.val = s.val; this.keyword = s.keyword; }
  $clear(): void { this.len = 0; this.lowercase = false; this.val = 0; this.keyword = null; }
  static at(p: JsonPathKeyword, i: number): JsonPathKeyword { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["len", 0, "i16", 0], ["lowercase", 2, "bool", 0], ["val", 4, "i32", 0], ["keyword", 8, "ptr", 0]];
}

// jsonpath_scan.l
// Lexical parser for jsonpath datatype
//
// Splits jsonpath string into tokens represented as JsonPathString structs.
// Decodes unicode and hex escaped strings.
//
// Copyright (c) 2019-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
// src/backend/utils/adt/jsonpath_scan.l
// NB: include jsonpath_gram.h only AFTER including jsonpath_internal.h,
// because jsonpath_internal.h contains the declaration for JsonPathString.
// A lexical scanner generated by flex
// First, we deal with  platform-specific or compiler-specific issues.
// begin standard C headers.
// end standard C headers.
// flex integer type definitions
// C99 systems have <inttypes.h>. Non-C99 systems may or may not.
// C99 says to define __STDC_LIMIT_MACROS before including stdint.h,
// if you want the limit (max/min) macros for int types.
// ! C99
// ! FLEXINT_H
// begin standard C++ headers.
// TODO: this is always defined, so inline it
// Returned upon end-of-file.
// Promotes a possibly negative, possibly signed char to an
//   integer in range [0..255] for use as an array index.
// An opaque pointer.
// For convenience, these vars (plus the bison vars far below)
// are macros in the reentrant scanner.
// Enter a start condition.  This macro really ought to take a parameter,
// but we do it the disgusting crufty way forced on us by the ()-less
// definition of BEGIN.
// Translate the current start state into a value that can be later handed
// to BEGIN to return to the state.  The YYSTATE alias is for lex
// compatibility.
// Action number for EOF rule of a given start state.
// Special action meaning "start processing a new file".
// Size of default input buffer.
// __ia64__
// The state buf must be large enough to hold one state per character in the main buffer.
// Return all but the first "n" matched characters back to the input stream.
// Undo effects of setting up yytext.
// set up yytext again
// input buffer
// current position in input buffer
// Size of input buffer in bytes, not including room for EOB
// characters.
// Number of characters read into yy_ch_buf, not including EOB
// characters.
// Whether we "own" the buffer - i.e., we know we created it,
// and can realloc() it to grow it, and should free() it to
// delete it.
// Whether this is an "interactive" input source; if so, and
// if we're using stdio for input, then we want to use getc()
// instead of fread(), to make sure we stop fetching input after
// each newline.
// Whether we're considered to be at the beginning of a line.
// If so, '^' rules will be active on the next match, otherwise
// not.
// < The line count.
// < The column count.
// Whether to try to fill the input buffer when we reach the
// end of it.
// When an EOF's been seen but there's still some text to process
// then we mark the buffer as YY_EOF_PENDING, to indicate that we
// shouldn't try reading from the input source any more.  We might
// still have a bunch of tokens to match, though, because of
// possible backing-up.
//
// When we actually see the EOF, we change the status to "new"
// (via yyrestart()), so that the user can continue scanning by
// just pointing yyin at a new input file.
// !YY_STRUCT_YY_BUFFER_STATE
// We provide macros for accessing buffer states in case in the
// future we want to put the buffer states in a more general
// "scanner state".
//
// Returns the top of the stack, or NULL.
// Same as previous macro, but useful when we know that the buffer stack is not
// NULL or when we need an lvalue. For internal use only.
// Begin user sect3
// CONSTCOND
// Done after the current pattern has been matched and before the
// corresponding action - sets up yytext.
export const yy_transition: yy_trans_info = structTable(yy_trans_info, 15882, { yy_verify: "BCF-H-fAF-H-fAF-H-fAF-H-fAF-H-fAF-H-fAF-H-fAF-H-fAF-H-fAF-H-fAFGeAsBqBA4BFP6DBE8E6EBFgGFHiHsHqHBCkIFXmLBA4LFazHAA4PFgE-fBHkBEmBwBEyBBDFGeAsBqBgEmCFP6DAoEQ2EBA8E6EBFgGFHiHsHqHBCkIFXmLBA4LFamPBA4PFgE-fBoBoFmFBAoFmFBAgGFHiHAFG0GEqGoGyH4BFP4DyHBD8E6EBD4F2FgGFHiHsHqHBCkIFXmLBA4LFamPBA4PFgE-fAFGeAsBqBA4BFP6DBE8E6EBD4F2FgGFHiHsHqHBCkIFXmLBA4LFamPBA4PFgE-fBfFfkBaF2BkE6DFhF-fAFHiBsBFzH-fAFGeAsBqBA4BFP6DBE8E6EBFgGFHiHsHuB6FBBkIFXmLBA4LFamPBA4PFgE-fBHkBEmBwBEyBBPgE-DAFnBiFsFFzG-fAFGeAsBqBA4BFP6DBE8E6EBFgGFHiHsHqHBCkIFXmLBA4LFamPAwLoEFgE-fBHkBEmBwBEyBBDFGeAsBqBgEmCFP6DBE8E6EBFgGFHiHsHqHBCkIFXmLBA4LFamPBA4PFgE-fAFGeAsBqBA4BFP6DBE8E6EBFgGFHiHsHqHBCkIFXmLBA4LFamPBA4PFgE-fAFGeAsBqBA4BFP6DBE8E6EBFgGFHiHsHqHBCkIFXmLBA4LFamPBA4PFgE-fAFGeAsBqBA4BFP6DBE8E6EBFgGFHiHsHqHBCkIFXmLBA4LFamPBA4PFgE-fAFGeAsBqBA4BFP6DBE8E6EBFgGFHiHsHqHBCkIFXmLBA4LFamPBA4PFgE-fAFGeAsBqBA4BFP6DBE8E6EBAsFqF0FyFAgGFHiHsHqHBCkIFXmLBA4LFamPBA4PFgE-fAFGeAsBqBA4BFP6DBE8E6EBFgGFHiHsHqHBCkIFXmLBA4LFamPBA4PFgE-fAFGeAsBqBA4BFP6DBE8E6EBFgGFHiHsHqHBCkIFXmLBA4LFamPBA4PFgE-fAFGeAsBqBA4BFP6DBE8E6EBD4F2FgGFHiHsHqHBCkIFXmLBA4LFamPBA4PFgE-fAFGeAsBqBA4BFP6DBE8E6EBFgGFHiHsHqHBCkIFXmLBA4LFamPBA4PFgE-fAFfiEsEF2BqL0LFhF-fBuBgGFHiHBEkIFD2IBMgGFHiHkMFDyEFD2IBH0OyOBAsPqPBC0PyPBCkMFD2MAFGeAsBqBA4BFP6DBE8E6EBFgGFHiHsHqHBCkIFXmLBA4LFamPBA4PFgE-fBHkBEmBwBEyBBPgE-DAFnBiFsFFzG-fAFGeAsBqBA4BFP6DBE8E6EBFgGFHiHsHqHBCkIFXmLBA4LFamPBA4PFgE-fBpBsFqF0FyFAgGFHiBFHiHAFGeAsBqBA4BFP6DBE8E6EBFgGFHiHsHqHBCkIFXmLBA4LFamPBA4PFgE-fAFGeAsBqBA4BFP6DBE8E6EBFgGFHiHsHqHBCkIFXmLBA4LFamPBA4PFgE-fBuBgGFHiHAFGeAsBqBA4BFP6DBE8E6EBFgGFHiHsHqHBCkIFXmLBA4LFamPBA4PFgE-fAFGeAsBqBA4BFP6DBE8E6EBFgGFHiHsHqHBCkIFXmLBA4LFamPBA4PFgE-fAFGeAsBqBA4BFP6DBE8E6EBFgGFHiHsHqHBCkIFXmLBA4LFamPBA4PFgE-fAFGeAsBqBA4BFP6DBE8E6EBD4F2FgGFHiHsHqHBCkIFXmLBA4LFamPBA4PFgE-fBuBgGFHiHBEkIFD2CFHiHBEkIFD2IBAkMFD2MBDgGFHiHkMFDyEFD2IBXkMFD2MAFGeAsBqBA4BFP6DBE8E6EBFgGFHiHsHqHBCkIFXmLBA4LFamPBA4PFgE-fAFGeAsBqBA4BFP6DBE8E6EBFgGFHiHsHqHBCkIFXmLBA4LFamPBA4PFgE-fAFGeAsBqBA4BFP6DBE8E6EBFgGFHiHsHqHBCkIFXmLBA4LFamPBA4PFgE-fBuBgGFHiHAFGeAsBqBA4BFP6DBE8E6EBFgGFHiHsHqHBCkIFXmLBA4LFamPBA4PFgE-fAFGeAsBqBA4BFP6DBE8E6EBFgGFHiHsHqHBCkIFXmLBA4LFamPBA4PFgE-fAFGeAsBqBA4BFP6DBE8E6EBFgGFHiHsHqHBCkIFXmLBA4LFamPBA4PFgE-fAFGeAsBqBA4BFP6DBE8E6EBFgGFHiHsHqHBCkIFXmLBA4LFamPBA4PFgE-fAFGeAsBqBA4BFP6DBE8E6EBFgGFHiHsHqHBCkIFXmLBA4LFamPBA4PFgE-fAFGeAsBqBA4BFP6DBE8E6EBFgGFHiHsHqHBCkIFXmLBA4LFamPBA4PFgE-fAFGeAsBqBA4BFP6DBE8E6EBFgGFHiHsHqHBCkIFXmLBA4LFamPBA4PFgE-fAFGeAsBqBA4BFP6DBE8E6EBFgGFHiHsHqHBCkIFXmLBA4LFamPBA4PFgE-fAFGeAsBqBA4BFP6DBE8E6EBFgGFHiHsHqHBCkIFXmLBA4LFamPBA4PFgE-fBuBgGFHiHBEkIFD2CFHiHBEkIFD2IBAkMFD2MBOkMFD2MBHFGeAsBqB0P6NFP6DBE8E6EBFgGFHiHsHqHBCkIFXmLBA4LFamPBA4PFgE-fBuBgGFHiHAFGeAsBqBA4BFP6DBE8E6EBFgGFHiHsHqHBCkIFXmLBA4LFamPBA4PFgE-fAFGeAsBqBA4BFP6DBE8E6EBFgGFHiHsHqHBCkIFXmLBA4LFamPBA4PFgE-fBuBgGFHiHBEkIFD2CFHiHBEkIFD2IBAkMFD2MBOkMFD2MBHFGeAsBqB0P6NFP6DBE8E6EBFgGFHiHsHqHBCkIFXmLBA4LFamPBA4PFgE-fBuBgGFHiHBEkIFD2IBMgGFHiHkMFDyEFD2IBN0PyPBGkMFD2MBT0PyJFHiHBEkIFD2IBMgGFHiHkMFDyEFD2IBLsPqPBIkMFD2MBT0PyPBgEkgB-fCB7H", yy_nxt: "Aoh9Bmh9Bgh9Bu-yBBFogBAmgBogBAmgBBPogBuYIwDkXiX4WmiBwLAs3Bq3BBA03BIkHogBBGm_CuLgkCMwCq7BAuLBXwL07By7BuLBawLw_Du_DuLBgEuiK4g8Bu-yBBFogBAmgBogBAmgBBPogBuYIwDkXiX4WmiBwLAs3Bq3BBA03BIkHogBBGm_CuLgkCMwCq7BAuLBXwL07By7BuLBawLw_Du_DuLBgEmiJwg7BuvuBBe2D4DB2BogBmgBBhF-wMog6BuvuBBe2D4DB2BogBmgBBhF2wLgg5B-usBBFogBAmgBogBAmgBBPogBmkDBDgkC-jCBEwCwhCBH-jCgkC-jCBCgkCBX-jC4jB2jBgkCBa-jCBAgkCBgE-wM4_3B-usBBFogBAmgBogBAmgBBPogBmkDBDgkC-jCBEwCwhCBH-jCgkC-jCBCgkCBX-jC4jB2jBgkCBa-jCBAgkCBgE2wLw_2BuvuBBeWYB2BogBmgBBhF-vIo_1BuvuBBeWYB2BogBmgBBhF2vHg_0BuqrBBmB6iB8iBBzGu0J4-zBuqrBBmB6iB8iBBzG2tIg4yBmqqBBFm0IAo0Im0IAo0IBPm0IBEo0Im0IBFo0IBHm0Io0Im0IoDwzyBuwyBowyBmiqBBXyvIsuyB-yyBo0IBaqoC6rGAo0IBgEuvIw5xBm-xBBFo0IAm0Io0IAm0I0E03xBm8xB0Eo3xBynpBBFm0IAo0Im0Io0IBQm0IAoxFU6xFBAo0Im0IBFo0IBHm0Io0Im0IBCo0IBXm0IBAo0IBam0IBAo0IBgEyvIg3wB-2wB42wB22wBw2wBi7wBBAwDg3wBu6wB0Ew1wBi6wBBPoEszwBmxwBgxwBq3wBBE4xE2xEBAwxEuxEBAg0IBH2uI4uwBinnBBF27EIw7E-5E6yE8sJBPm8EywEBD8sJ6sJBDktKitK8sJBH6sJ8sJ6sJBC8sJwgCugCA4gD2gDBGghE-gEBFohFmhFA6sJBA8sJBBwgCugCA4gD2gDBGghE-gEBFohFmhFA6sJBA8sJBgEynJwuvBinnBBFysIA0sIysIA0sIBPysIBE0sIysIBD8sJ6sJkuOBHiuO0sIysIBC0sIBB4gD2gDBSysIBA0sI4hH2hHBC4gD2gDBSysIBA0sIBgE-nI8uuBmxuBgxuB2yuBwyuB-yuBBPQgwuBiuuB8tuBmwuBBBwCgtuBilfBemmMomMB2Bq6Ms6MBhFmoPkttBu_rBBG2vB4vBB0CgR-QBAoRmRBEwRuRBA4R2R0SgoN2nN6Ss_Nq_NBlEyvB8usBizdBF67OA87O-4OwqsBuxdBP63O8msBqmsBkmsBynsBsnsBqqsB87Ou4OwmsB-ksB4ksB-lsB4lsBulsBolsBmtdBH67O87Oy6NudwjsBijsB8isBirdBX24OsgsBujsB87OBa65Ow9rBu_rB87OBgEy7OwurBiurB8trB2trBwtrBqtrBktrB-srB4srB6xcA67O87OA26O4rrByrrBsrrBmsrBgsrB2prBwprBimrB8lrBqqrBkqrBulrBolrBqrrBBB87Oi5O4nrByucBmB67O87OBzGq1O4jqBmqqBBcsB4kqBimqBB4CwhMuhMBgE4EolpB-ppBBOsEojpBynpBB9HkFoioB6rrBBFwkDAukDwkDAukDBPwkDBEukDwkDBFg5MBH-4MukDwkDBCukDBB49Q29QBSwkDBAukDg_Q--QBC49Q29QBSwkDBAukDBgEsqDohnBmqqBBFkjDAijDkjDAijDBPkjDBEijDkjDBFijDBHkjDijDkjDBCijDBXkjDBAijDBakjDBAijDBgEooD4hmB6rrBBFglFA-kFglFA-kFBPglFBE-kFglFBFshMBHqhM-kFglFBC-kFBB49Q29QBSglFBA-kFBE49Q29QBSglFBA-kFBgE8qF4glBmqqBBF0jFAyjF0jFAyjFBP0jFBEyjF0jFBFshMA-kRBF0jFyjF0jFBCyjFBX0jFBAyjFBa0jFBAyjFBgEwpFwgkBmqqBBF8jGA6jG8jGA6jGBP8jGBE6jG8jGBAshMqhMshMqhMA4oMBH2oM6jG8jGBC6jGBX8jGBA6jGBa8jGBA6jGBgE4pGogjBmqqBBFkkHAikHkkHAikHBPkkHBEikHkkHBF4oMBF6sTAkkHikHkkHBCikHBXkkHBAikHBakkHBAikHBgEgqHggiBmqqBBFskIAqkIskIAqkIBPskIBEqkIskIBF4oMBH2oMqkIskIBC4oMBDitUBRskIBAqkIBAktUBDitUBRskIBAqkIBgE0pIsghBinnBBFwhGAuhGwhGAuhGBPwhGBEuhGwhGBDmhFohFBJuhGwhGBCuhGBB4gD2gDBSwhGBAuhG4hH2hHBC4gD2gDBSwhGBAuhGBgEsnGw_fmqqBBF8kKA6kK8kKA6kKBP8kKBE6kK8kKBFwoLBHuoL6kK8kKBC6kKBX8kKBA6kKBa8kKBA6kKBgEsnK0ifilfB9H0Boje-ie4ie-ie4ieqkeBd4Bs-digeBGooKBHmoKBEooKBDmoKBMkrKBHirKooKBD8CBDirKBH0_cy_cBAkrKirKBC2hM4hMBCkrKBD-qKgzdizdB9HI0yc6ycBd4C8rcyucB9HkFopb6rrBBFw9PAu9Pw9PAu9PBPw9PBEu9Pw9PBQu9Pw9PBCu9PBB49Q29QBSw9PBAu9Pg_Q--QBC49Q29QBSw9PBAu9PBgEwjQkoaiuaBFgG8ma6saBdkpCipCkpCipCAkmHBHgfBH-_Hsga6rrBBFsmRAqmRsmRAqmRBPsmRBEqmRsmRBFg-IBH-9IqmRsmRBCqmRBB49Q29QBSsmRBAqmR0kbykbBC49Q29QBSsmRBAqmRBgEgsR0_YmqqBBFglRA-kRglRA-kRBPglRBE-kRglRBFslJAqqaBFglR-kRglRBC-kRBXglRBA-kR0qbyqbBYglRBA-kRBgE4qRo_X-kYBsBg9EBH-3E04Xq_NBFm-JAo-Jm-JAo-JBPm-JBEo-Jm-JBFw-KBHu-Ko-Jm-JBCo-JBXm-JBAo-JwgCugCBYm-JBAo-JBgE24J83WmqqBBF8sTA6sT8sTA6sTBP8sTBE6sT8sTBF4-LBFyrfA8sT6sT8sTBC6sTBX8sTBA6sT8rgB6rgBBY8sTBA6sTBgEoyT43VmqqBBFktUAitUktUAitUBPktUBEitUktUBFg_MBH--MitUktUBCg_MBDishBBRktUBAitUssiBqsiBkshBBDishBBRktUBAitUBgEsyU03UinnBBFoqSAmqSoqSAmqSBPoqSBEmqSoqSBD-pRgqR2oMBH4oMmqSoqSBCmqSBB4gD2gDBSoqSBAmqS4hH2hHBC4gD2gDBSoqSBAmqSBgE8rSg7Ty8TBS0Bk4T25TBVg_MBH--MA4BozT-0TBAg_MBN--MBEg_MBD--MBAg_MBD--MBDy2XBH02Xg_MBDy1kBBD02XBXy2XBD07XgjTqrrBBFsjYAqjYsjYAqjYBPsjYBEqjYsjYBFo7MBHm7MqjYsjYBCqjYBXsjYBAqjY8-lB6-lBBYsjYBAqjYBgEwoY0iS6rrBBFkkZAikZkkZAikZBPkkZBEikZkkZBFymJBH0mJikZkkZBCikZBB49Q29QBSkkZBAikZg_Q--QBC49Q29QBSkkZBAikZBgEopZsiR6rrBBFskaAqkaskaAqkaBPskaBEqkaskaBQqkaskaBCqkaBB49Q29QBSskaBAqka0kbykbBC49Q29QBSskaBAqkaBgEsqaohQmnQBsBkiLBHu8Ko6PmqqBBFsqaAqqasqaAqqaBPsqaBEqqasqaBHqqaBFsqaqqasqaBCqqaBXsqaBAqqa0qbyqbBYsqaBAqqaBgE8wak5OmqqBBF0qbAyqb0qbAyqbBP0qbBEyqb0qbBFmgBAqqaBF0qbyqb0qbBCyqbBX0qbBAyqbBa0qbBAyqbBgE4wbo5NmqqBBF8qcA6qc8qcA6qcBP8qcBE6qc8qcBF6qcBH8qc6qc8qcBC6qcBX8qcBA6qcBa8qcBA6qcBgE8vck6Mq_NBFogBAmgBogBAmgBBPogBBEmgBogBBQmgBogBBCmgBBXogBBAmgBwgCugCBYogBBAmgBBgEsmB44LmqqBBFsreAqresreAqreBPsreBEqresreBFg6HBH-5HqresreBCqreBXsreBAqreBasreBAqreBgE8wek5KmqqBBF0rfAyrf0rfAyrfBP0rfBEyrf0rfBNyrfA0rfyrf0rfBCyrfBX0rfBAyrf8rgB6rgBBY0rfBAyrfBgEkyf83JmqqBBF8rgBA6rgB8rgBA6rgBBP8rgBBE6rgB8rgBBFmgBBFyrfA8rgB6rgB8rgBBC6rgBBX8rgBBA6rgBBa8rgBBA6rgBBgEoxgB44ImqqBBFkshBAishBkshBAishBBPkshBBEishBkshBBQishBkshBBIishBBRkshBBAishBssiBqsiBkshBBDishBBRkshBBAishBBgE0yhBs3HmqqBBFssiBAqsiBssiBAqsiBBPssiBBEqsiBssiBBFmgBBHogBqsiBssiBBCmgBBDishBBRssiBBAqsiBBAkshBBDishBBRssiBBAqsiBBgEguiBg8Gy9GBS0Bk5G26GBVg5DBH-4DBEg5DBN-4DBEg5DBD-4DBAg5DBD-4DBOg5DBD-4DBFgF4nGqrrBBF0-kBAy-kB0-kBqrjBmzBBP0-kBBEy-kB0-kBBQy-kB0-kBBCy-kBBX0-kBBAy-kB8-lB6-lBBY0-kBBAy-kBBgE4klBsmFusFBsB44CBHyzCggF6rrBBF4mmBA2mmB4mmBA2mmBBP4mmBBE2mmB4mmBBFqiMBHsiM2mmB4mmBBC2mmBBB49Q29QBS4mmBBA2mmB0kbykbBC49Q29QBS4mmBBA2mmBBgE4rmB8_Dq_NBFw6JAu6Jw6JAu6JBPw6JBEu6Jw6JBFm6IBHo6Iu6Jw6JBCu6JBXw6JBAu6JwgCugCBYw6JBAu6JBgEk8JgjDykDBS0BkgD2hDBVuhnBBHwhnBBEuhnBBD4voBBHmuBBEouBBDmuBBAuhnBBDwhnBBOouBBDmuBBFgF4uCqrrBBF03oBAy3oB03oBqknBmzBBP03oBBEy3oB03oBBF-4DBHg5Dy3oB03oBBCy3oBBX03oBBAy3oB8-lB6-lBBY03oBBAy3oBBgEo5oB8xBuzBBhB0BktB2uBBG4EBH2EBE4EBD2EBMwOBHuO4EBD4JBDuOBD0BsjB-kBBFyyoB0yoBBGwOBDuOBJ0B0emgBBFq3oB4_VBH03SBEy3SBD03SBMikdBHkkdy3SBDusKBDkkdBL20S40SBIikdBDkkdBT6lpB8lpBBgE4G2GB8H" });
export const yy_start_state_list: Arr<yy_trans_info> = [yy_trans_info.at(yy_transition, 1), yy_trans_info.at(yy_transition, 3), yy_trans_info.at(yy_transition, 261), yy_trans_info.at(yy_transition, 519), yy_trans_info.at(yy_transition, 777), yy_trans_info.at(yy_transition, 1035), yy_trans_info.at(yy_transition, 1293), yy_trans_info.at(yy_transition, 1551), yy_trans_info.at(yy_transition, 1809), yy_trans_info.at(yy_transition, 2067), yy_trans_info.at(yy_transition, 2325)];

// The intent behind this definition is that it'll catch
// any uses of REJECT which flex missed.

/** Avoid exit() on fatal scanner errors (a bit ugly -- see yy_fatal_error) */
export function fprintf_to_ereport(fmt: Ptr, msg: Ptr): void {
  throw ereport(21, 'jsonpath_scan.l', 51, 'fprintf_to_ereport')(errmsg_internal("%s", msg));
}

// LCOV_EXCL_START

// We use exclusive states for quoted and non-quoted strings,
// quoted variable names and C-style comments.
// Exclusive states:
//  <xq> - quoted strings
//  <xnq> - non-quoted strings
//  <xvq> - quoted variable names
//  <xc> - C-style comment

// "other" means anything that's not special, blank, or '\' or '"'

// DecimalInteger in ECMAScript; must not start with 0 unless it's exactly 0

// DecimalDigits in ECMAScript; only used as part of other rules

// Non-decimal integers; in ECMAScript, these must not have underscore after prefix

// Special case for "unistd.h", since it is non-ANSI. We include it way
// down here because we want the user's section 1 to have been scanned first.
// The user has a chance to override it with an option.

// Holds the entire state of the reentrant scanner.

// User-defined. Not touched by flex.

// The rest are the same as the globals declared in the non-reentrant scanner.

// < index of top of stack.

// < capacity of stack.

// < Stack as an array.

// end struct yyguts_t

// This must go here because YYSTYPE and YYLTYPE are included
// from bison output in section 1.

// Accessor methods to globals.
// These are made visible to non-reentrant scanners for convenience.

// Macros after this point can all be overridden by user definitions in
// section 1.

// Amount of stuff to slurp up with each read.

// __ia64__

// Copy whatever the last rule matched to the standard output.

// This used to be an fputs(), but since the string might contain NUL's,
// we now use fwrite().

// Gets input and stuffs it into "buf".  number of characters read, or YY_NULL,
// is returned in "result".

// No semi-colon after return; correct usage is to write "yyterminate();" -
// we don't want an extra ';' after the "return" because that will cause
// some compilers to complain about unreachable statements.

// Number of entries by which start-condition stack grows.

// Report a fatal error.

// end tables serialization structures and prototypes

// Default declaration of generated scanner - a define so the user can
// easily add parameters.

// !YY_DECL

// Code executed at the beginning of each rule, after yytext and yyleng
// have been set up.

// Code executed at the end of each rule.

// LINTED

/** The main scanner function which does all the work. */
export function jsonpath_yylex(yylval_param: YYSTYPE, result: Arr<JsonPathParseResult>, escontext: Node, yyscanner: any): number {
  let $tmp: Ptr;
  let yy_current_state: yy_trans_info = null;
  let yy_cp$: Mem = null, yy_cp = 0;
  let yy_bp: Ptr = null;
  let yy_act: number = 0;
  const yyg: yyguts_t = yyscanner;
  yyg.yylval_r = yylval_param;
  if (yyg.yy_init === 0) {
    yyg.yy_init = 1;
    if (yyg.yy_start === 0) {
      yyg.yy_start = 1; // first start state
    }
    if (yyg.yyin_r === null) {
      yyg.yyin_r = stdin;
    }
    if (yyg.yyout_r === null) {
      yyg.yyout_r = stdout;
    }
    if ((yyg.yy_buffer_stack ? yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] : null) === null) {
      jsonpath_yyensure_buffer_stack(yyscanner);
      yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] = jsonpath_yy_create_buffer(yyg.yyin_r, YY_BUF_SIZE, yyscanner);
    }
    jsonpath_yy_load_buffer_state(yyscanner);
  }
  {
    while (true) {
      // CONSTCOND
      // loops until end-of-file is reached
      yy_cp$ = memOf($tmp = yyg.yy_c_buf_p), yy_cp = offOf($tmp);
      // Support of yytext.
      yy_cp$.i8[yy_cp] = yyg.yy_hold_char;
      // yy_bp points to the position in yy_ch_buf of the start of
      // the current run.
      yy_bp = ptrTo(yy_cp$, yy_cp);
      yy_current_state = yy_start_state_list[yyg.yy_start];
      yy_match$again: for (;;) {
        {
          let yy_trans_info_: yy_trans_info = null;
          let yy_c: number = 0;
          for (yy_c = yy_cp$.i8[yy_cp] & 0xff; (yy_trans_info_ = yy_trans_info.at(yy_current_state, yy_c)).yy_verify === yy_c; yy_c = yy_cp$.i8[++yy_cp] & 0xff) {
            yy_current_state = yy_trans_info.at(yy_current_state, yy_trans_info_.yy_nxt);
          }
        }
        yy_find_action$again: for (;;) {
          yy_act = yy_trans_info.at(yy_current_state, -1).yy_nxt;
          yyg.yytext_r = yy_bp;
          yyg.yyleng_r = yy_cp - yy_bp.$o | 0;
          yyg.yy_hold_char = yy_cp$.i8[yy_cp];
          yy_cp$.i8[yy_cp] = 0 /* \x0 */;
          yyg.yy_c_buf_p = ptrTo(yy_cp$, yy_cp);
          do_action$again: for (;;) {
            // This label is used only to access EOF actions.
            switch (yy_act) {
              // beginning of action switch
              case 1:
                {
                  addstring(false, yyg.yytext_r, yyg.yyleng_r, yyscanner);
                }
                break;
              case 2:
                {
                  // rule 2 can match eol
                  assignAs(JsonPathString, yyg.yylval_r, yyg.yyextra_r);
                  yyg.yy_start = 1;
                  return checkKeyword(yyscanner) | 0;
                }
                break;
              case 3:
                {
                  assignAs(JsonPathString, yyg.yylval_r, yyg.yyextra_r);
                  yyg.yy_start = 9;
                }
                break;
              case 4:
                {
                  assignAs(JsonPathString, yyg.yylval_r, yyg.yyextra_r);
                  {
                    const yyless_macro_arg: number = 0;
                    yy_cp$.i8[yy_cp] = yyg.yy_hold_char;
                    yyg.yy_c_buf_p = (yy_cp$ = memOf($tmp = yy_bp.$add(yyless_macro_arg)), yy_cp = offOf($tmp), $tmp);
                    yyg.yytext_r = yy_bp;
                    yyg.yyleng_r = yy_cp - yy_bp.$o | 0;
                    yyg.yy_hold_char = yy_cp$.i8[yy_cp];
                    yy_cp$.i8[yy_cp] = 0 /* \x0 */;
                    yyg.yy_c_buf_p = ptrTo(yy_cp$, yy_cp);
                  }
                  yyg.yy_start = 1;
                  return checkKeyword(yyscanner) | 0;
                }
                break;
              case 57:
                {
                  assignAs(JsonPathString, yyg.yylval_r, yyg.yyextra_r);
                  yyg.yy_start = 1;
                  return checkKeyword(yyscanner) | 0;
                }
                break;
              case 5:
                {
                  addchar(false, 8 /* \x8 */, yyscanner);
                }
                break;
              case 6:
                {
                  addchar(false, 12 /* \xc */, yyscanner);
                }
                break;
              case 7:
                {
                  addchar(false, 10 /* \xa */, yyscanner);
                }
                break;
              case 8:
                {
                  addchar(false, 13 /* \xd */, yyscanner);
                }
                break;
              case 9:
                {
                  addchar(false, 9 /* \x9 */, yyscanner);
                }
                break;
              case 10:
                {
                  addchar(false, 11 /* \xb */, yyscanner);
                }
                break;
              case 11:
                {
                  if (!parseUnicode(yyg.yytext_r, yyg.yyleng_r, escontext, yyscanner)) {
                    return 0;
                  }
                }
                break;
              case 12:
                {
                  if (!parseHexChar(yyg.yytext_r, escontext, yyscanner)) {
                    return 0;
                  }
                }
                break;
              case 13:
                {
                  jsonpath_yyerror(null, escontext, yyscanner, $("invalid Unicode escape sequence"));
                  return 0;
                }
                break;
              case 14:
                {
                  jsonpath_yyerror(null, escontext, yyscanner, $("invalid hexadecimal character sequence"));
                  return 0;
                }
                break;
              case 15:
                {
                  // throw back the \\, and treat as unicode
                  {
                    const yyless_macro_arg: number = yyg.yyleng_r - 1;
                    yy_cp$.i8[yy_cp] = yyg.yy_hold_char;
                    yyg.yy_c_buf_p = (yy_cp$ = memOf($tmp = yy_bp.$add(yyless_macro_arg)), yy_cp = offOf($tmp), $tmp);
                    yyg.yytext_r = yy_bp;
                    yyg.yyleng_r = yy_cp - yy_bp.$o | 0;
                    yyg.yy_hold_char = yy_cp$.i8[yy_cp];
                    yy_cp$.i8[yy_cp] = 0 /* \x0 */;
                    yyg.yy_c_buf_p = ptrTo(yy_cp$, yy_cp);
                  }
                  if (!parseUnicode(yyg.yytext_r, yyg.yyleng_r, escontext, yyscanner)) {
                    return 0;
                  }
                }
                break;
              case 16:
                {
                  addchar(false, yyg.yytext_r.$i8(1), yyscanner);
                }
                break;
              case 17:
                {
                  jsonpath_yyerror(null, escontext, yyscanner, $("unexpected end after backslash"));
                  return 0;
                }
                break;
              case 56:
              case 58:
                {
                  jsonpath_yyerror(null, escontext, yyscanner, $("unterminated quoted string"));
                  return 0;
                }
                break;
              case 18:
                {
                  assignAs(JsonPathString, yyg.yylval_r, yyg.yyextra_r);
                  yyg.yy_start = 1;
                  return STRING_P;
                }
                break;
              case 19:
                {
                  assignAs(JsonPathString, yyg.yylval_r, yyg.yyextra_r);
                  yyg.yy_start = 1;
                  return VARIABLE_P;
                }
                break;
              case 20:
                {
                  // rule 20 can match eol
                  addstring(false, yyg.yytext_r, yyg.yyleng_r, yyscanner);
                }
                break;
              case 21:
                {
                  yyg.yy_start = 1;
                }
                break;
              case 22:
                // rule 22 can match eol
                break;
              case 23:
                break;
              case 59:
                {
                  jsonpath_yyerror(null, escontext, yyscanner, $("unexpected end of comment"));
                  return 0;
                }
                break;
              case 24:
                {
                  return AND_P;
                }
                break;
              case 25:
                {
                  return OR_P;
                }
                break;
              case 26:
                {
                  return NOT_P;
                }
                break;
              case 27:
                {
                  return ANY_P;
                }
                break;
              case 28:
                {
                  return LESS_P;
                }
                break;
              case 29:
                {
                  return LESSEQUAL_P;
                }
                break;
              case 30:
                {
                  return EQUAL_P;
                }
                break;
              case 31:
                {
                  return NOTEQUAL_P;
                }
                break;
              case 32:
                {
                  return NOTEQUAL_P;
                }
                break;
              case 33:
                {
                  return GREATEREQUAL_P;
                }
                break;
              case 34:
                {
                  return GREATER_P;
                }
                break;
              case 35:
                {
                  addstring(true, yyg.yytext_r.$add(1), yyg.yyleng_r - 1, yyscanner);
                  addchar(false, 0 /* \x0 */, yyscanner);
                  assignAs(JsonPathString, yyg.yylval_r, yyg.yyextra_r);
                  return VARIABLE_P;
                }
                break;
              case 36:
                {
                  addchar(true, 0 /* \x0 */, yyscanner);
                  yyg.yy_start = 7;
                }
                break;
              case 37:
                {
                  return yyg.yytext_r.$i8(0);
                }
                break;
              case 38:
                // rule 38 can match eol
                // ignore
                break;
              case 39:
                {
                  addchar(true, 0 /* \x0 */, yyscanner);
                  yyg.yy_start = 9;
                }
                break;
              case 40:
                {
                  addstring(true, yyg.yytext_r, yyg.yyleng_r, yyscanner);
                  addchar(false, 0 /* \x0 */, yyscanner);
                  assignAs(JsonPathString, yyg.yylval_r, yyg.yyextra_r);
                  return NUMERIC_P;
                }
                break;
              case 41:
                {
                  addstring(true, yyg.yytext_r, yyg.yyleng_r, yyscanner);
                  addchar(false, 0 /* \x0 */, yyscanner);
                  assignAs(JsonPathString, yyg.yylval_r, yyg.yyextra_r);
                  return NUMERIC_P;
                }
                break;
              case 42:
                {
                  addstring(true, yyg.yytext_r, yyg.yyleng_r, yyscanner);
                  addchar(false, 0 /* \x0 */, yyscanner);
                  assignAs(JsonPathString, yyg.yylval_r, yyg.yyextra_r);
                  return INT_P;
                }
                break;
              case 43:
                {
                  addstring(true, yyg.yytext_r, yyg.yyleng_r, yyscanner);
                  addchar(false, 0 /* \x0 */, yyscanner);
                  assignAs(JsonPathString, yyg.yylval_r, yyg.yyextra_r);
                  return INT_P;
                }
                break;
              case 44:
                {
                  addstring(true, yyg.yytext_r, yyg.yyleng_r, yyscanner);
                  addchar(false, 0 /* \x0 */, yyscanner);
                  assignAs(JsonPathString, yyg.yylval_r, yyg.yyextra_r);
                  return INT_P;
                }
                break;
              case 45:
                {
                  addstring(true, yyg.yytext_r, yyg.yyleng_r, yyscanner);
                  addchar(false, 0 /* \x0 */, yyscanner);
                  assignAs(JsonPathString, yyg.yylval_r, yyg.yyextra_r);
                  return INT_P;
                }
                break;
              case 46:
                {
                  jsonpath_yyerror(null, escontext, yyscanner, $("invalid numeric literal"));
                  return 0;
                }
                break;
              case 47:
                {
                  jsonpath_yyerror(null, escontext, yyscanner, $("trailing junk after numeric literal"));
                  return 0;
                }
                break;
              case 48:
                {
                  jsonpath_yyerror(null, escontext, yyscanner, $("trailing junk after numeric literal"));
                  return 0;
                }
                break;
              case 49:
                {
                  jsonpath_yyerror(null, escontext, yyscanner, $("trailing junk after numeric literal"));
                  return 0;
                }
                break;
              case 50:
                {
                  addchar(true, 0 /* \x0 */, yyscanner);
                  yyg.yy_start = 3;
                }
                break;
              case 51:
                {
                  {
                    const yyless_macro_arg: number = 0;
                    yy_cp$.i8[yy_cp] = yyg.yy_hold_char;
                    yyg.yy_c_buf_p = (yy_cp$ = memOf($tmp = yy_bp.$add(yyless_macro_arg)), yy_cp = offOf($tmp), $tmp);
                    yyg.yytext_r = yy_bp;
                    yyg.yyleng_r = yy_cp - yy_bp.$o | 0;
                    yyg.yy_hold_char = yy_cp$.i8[yy_cp];
                    yy_cp$.i8[yy_cp] = 0 /* \x0 */;
                    yyg.yy_c_buf_p = ptrTo(yy_cp$, yy_cp);
                  }
                  addchar(true, 0 /* \x0 */, yyscanner);
                  yyg.yy_start = 5;
                }
                break;
              case 52:
                {
                  addstring(true, yyg.yytext_r, yyg.yyleng_r, yyscanner);
                  yyg.yy_start = 5;
                }
                break;
              case 55:
                {
                  return 0;
                }
                break;
              case 53:
                yy_fatal_error($("flex scanner jammed"), yyscanner);
                break;
              case YY_END_OF_BUFFER:
                {
                  // Amount of text matched not including the EOB char.
                  const yy_amount_of_matched_text: number = (yy_cp - yyg.yytext_r.$o | 0) - 1;
                  // Undo the effects of YY_DO_BEFORE_ACTION.
                  yy_cp$.i8[yy_cp] = yyg.yy_hold_char;
                  if (yyg.yy_buffer_stack[yyg.yy_buffer_stack_top].yy_buffer_status === YY_BUFFER_NEW) {
                    // We're scanning a new file or input source.  It's
                    // possible that this happened because the user
                    // just pointed yyin at a new source and called
                    // yylex().  If so, then we have to assure
                    // consistency between YY_CURRENT_BUFFER and our
                    // globals.  Here is the right place to do so, because
                    // this is the first action (other than possibly a
                    // back-up) that will match for the new input source.
                    yyg.yy_n_chars = yyg.yy_buffer_stack[yyg.yy_buffer_stack_top].yy_n_chars;
                    yyg.yy_buffer_stack[yyg.yy_buffer_stack_top].yy_input_file = yyg.yyin_r;
                    yyg.yy_buffer_stack[yyg.yy_buffer_stack_top].yy_buffer_status = YY_BUFFER_NORMAL;
                  }
                  // Note that here we test for yy_c_buf_p "<=" to the position
                  // of the first EOB in the buffer, since yy_c_buf_p will
                  // already have been incremented past the NUL character
                  // (since all states make transitions on EOB to the
                  // end-of-buffer state).  Contrast this with the test
                  // in input().
                  if (yyg.yy_c_buf_p.$o <= yyg.yy_buffer_stack[yyg.yy_buffer_stack_top].yy_ch_buf.$add(yyg.yy_n_chars).$o) {
                    // This was really a NUL.
                    let yy_next_state: yy_trans_info = null;
                    yyg.yy_c_buf_p = yyg.yytext_r.$add(yy_amount_of_matched_text);
                    yy_current_state = yy_get_previous_state(yyscanner);
                    // Okay, we're now positioned to make the NUL
                    // transition.  We couldn't have
                    // yy_get_previous_state() go ahead and do it
                    // for us because it doesn't know how to deal
                    // with the possibility of jamming (and we don't
                    // want to build jamming into it because then it
                    // will run more slowly).
                    yy_next_state = yy_try_NUL_trans(yy_current_state, yyscanner);
                    yy_bp = yyg.yytext_r;
                    if (yy_next_state) {
                      // Consume the NUL.
                      yy_cp$ = memOf($tmp = yyg.yy_c_buf_p = yyg.yy_c_buf_p.$add(1)), yy_cp = offOf($tmp);
                      yy_current_state = yy_next_state;
                      continue yy_match$again;
                    } else {
                      yy_cp$ = memOf($tmp = yyg.yy_c_buf_p), yy_cp = offOf($tmp);
                      continue yy_find_action$again;
                    }
                  } else {
                    switch (yy_get_next_buffer(yyscanner)) {
                      case EOB_ACT_END_OF_FILE:
                        {
                          yyg.yy_did_buffer_switch_on_eof = 0;
                          {
                            // Note: because we've taken care in
                            // yy_get_next_buffer() to have set up
                            // yytext, we can now set up
                            // yy_c_buf_p so that if some total
                            // hoser (like flex itself) wants to
                            // call the scanner after we return the
                            // YY_NULL, it'll still work - another
                            // YY_NULL will get returned.
                            yyg.yy_c_buf_p = yyg.yytext_r;
                            yy_act = 54 + Math.trunc((yyg.yy_start - 1) / 2) + 1;
                            continue do_action$again;
                          }
                          break;
                        }
                      case EOB_ACT_CONTINUE_SCAN:
                        yyg.yy_c_buf_p = yyg.yytext_r.$add(yy_amount_of_matched_text);
                        yy_current_state = yy_get_previous_state(yyscanner);
                        yy_cp$ = memOf($tmp = yyg.yy_c_buf_p), yy_cp = offOf($tmp);
                        yy_bp = yyg.yytext_r;
                        continue yy_match$again;
                      case EOB_ACT_LAST_MATCH:
                        yyg.yy_c_buf_p = yyg.yy_buffer_stack[yyg.yy_buffer_stack_top].yy_ch_buf.$add(yyg.yy_n_chars);
                        yy_current_state = yy_get_previous_state(yyscanner);
                        yy_cp$ = memOf($tmp = yyg.yy_c_buf_p), yy_cp = offOf($tmp);
                        yy_bp = yyg.yytext_r;
                        continue yy_find_action$again;
                    }
                  }
                  break;
                }
              default:
                yy_fatal_error($("fatal flex scanner internal error--no action found"), yyscanner);
            }
            break;
          }
          break;
        }
        break;
      }
      // end of action switch
    }
    // end of scanning one token
  }
  // end of user's declarations
}

/**
 * yy_get_next_buffer - try to read in a new buffer
 *
 * Returns a code representing an action:
 * EOB_ACT_LAST_MATCH -
 * EOB_ACT_CONTINUE_SCAN - continue scanning from current position
 * EOB_ACT_END_OF_FILE - end of file
 */
export function yy_get_next_buffer(yyscanner: any): number {
  let $tmp: Ptr;
  const yyg: yyguts_t = yyscanner;
  let dest$: Mem = memOf($tmp = yyg.yy_buffer_stack[yyg.yy_buffer_stack_top].yy_ch_buf), dest = offOf($tmp);
  let source$: Mem = memOf($tmp = yyg.yytext_r), source = offOf($tmp);
  let number_to_move: number = 0;
  let i: number = 0;
  let ret_val: number = 0;
  if (yyg.yy_c_buf_p.$o > yyg.yy_buffer_stack[yyg.yy_buffer_stack_top].yy_ch_buf.$add(yyg.yy_n_chars + 1).$o) {
    yy_fatal_error($("fatal flex scanner internal error--end of buffer missed"), yyscanner);
  }
  if (yyg.yy_buffer_stack[yyg.yy_buffer_stack_top].yy_fill_buffer === 0) {
    // Don't try to fill the buffer, so this is an EOF.
    if (yyg.yy_c_buf_p.$o - yyg.yytext_r.$o - YY_MORE_ADJ === 1) {
      // We matched a single character, the EOB, so
      // treat this as a final EOF.
      return EOB_ACT_END_OF_FILE;
    } else {
      // We matched some text prior to the EOB, first
      // process it.
      return EOB_ACT_LAST_MATCH;
    }
  }
  // Try to read more data.
  // First move last chars to start of buffer.
  number_to_move = yyg.yy_c_buf_p.$o - yyg.yytext_r.$o - 1 | 0;
  for (i = 0; i < number_to_move; ++i) {
    dest$.i8[dest++] = source$.i8[source++];
  }
  if (yyg.yy_buffer_stack[yyg.yy_buffer_stack_top].yy_buffer_status === YY_BUFFER_EOF_PENDING) {
    // don't do the read, it's not guaranteed to return an EOF,
    // just force an EOF
    yyg.yy_buffer_stack[yyg.yy_buffer_stack_top].yy_n_chars = yyg.yy_n_chars = 0;
  } else {
    let num_to_read: number = yyg.yy_buffer_stack[yyg.yy_buffer_stack_top].yy_buf_size - number_to_move - 1;
    while (num_to_read <= 0) {
      // Not enough room in the buffer - grow it.
      // just a shorter name for the current buffer
      const b: yy_buffer_state = yyg.yy_buffer_stack[yyg.yy_buffer_stack_top];
      const yy_c_buf_p_offset: number = yyg.yy_c_buf_p.$o - b.yy_ch_buf.$o | 0;
      if (b.yy_is_our_buffer) {
        const new_size: number = b.yy_buf_size * 2;
        if (new_size <= 0) {
          b.yy_buf_size += Math.trunc(b.yy_buf_size / 8);
        } else {
          b.yy_buf_size = b.yy_buf_size * 2;
        }
        b.yy_ch_buf = jsonpath_yyrealloc(b.yy_ch_buf, b.yy_buf_size + 2, yyscanner);
        // Include room in for 2 EOB chars.
      } else {
        // Can't grow it, we don't own it.
        b.yy_ch_buf = null;
      }
      if (b.yy_ch_buf === null) {
        yy_fatal_error($("fatal error - scanner input buffer overflow"), yyscanner);
      }
      yyg.yy_c_buf_p = b.yy_ch_buf.$add(yy_c_buf_p_offset);
      num_to_read = yyg.yy_buffer_stack[yyg.yy_buffer_stack_top].yy_buf_size - number_to_move - 1;
    }
    if (num_to_read > YY_READ_BUF_SIZE) {
      num_to_read = YY_READ_BUF_SIZE;
    }
    // Read in more data.
    if (yyg.yy_buffer_stack[yyg.yy_buffer_stack_top].yy_is_interactive) {
      let c: number = 42 /* \x2a */;
      let n: number = 0;
      for (n = 0; n < num_to_read && (c = getc(yyg.yyin_r)) !== -1 && c !== 10 /* \xa */; ++n) {
        yyg.yy_buffer_stack[yyg.yy_buffer_stack_top].yy_ch_buf.$add(number_to_move).$put(n, toInt8(c));
      }
      if (c === 10 /* \xa */) {
        yyg.yy_buffer_stack[yyg.yy_buffer_stack_top].yy_ch_buf.$add(number_to_move).$put(n++, toInt8(c));
      }
      if (c === -1 && ferror(yyg.yyin_r) !== 0) {
        yy_fatal_error($("input in flex scanner failed"), yyscanner);
      }
      yyg.yy_n_chars = n;
    } else {
      set_errno(0);
      while ((yyg.yy_n_chars = fread(yyg.yy_buffer_stack[yyg.yy_buffer_stack_top].yy_ch_buf.$add(number_to_move), 1, num_to_read, yyg.yyin_r) | 0) === 0 && ferror(yyg.yyin_r) !== 0) {
        if (errno !== 4) {
          yy_fatal_error($("input in flex scanner failed"), yyscanner);
          break;
        }
        set_errno(0);
        clearerr(yyg.yyin_r);
      }
    }
    yyg.yy_buffer_stack[yyg.yy_buffer_stack_top].yy_n_chars = yyg.yy_n_chars;
  }
  if (yyg.yy_n_chars === 0) {
    if (number_to_move === YY_MORE_ADJ) {
      ret_val = EOB_ACT_END_OF_FILE;
      jsonpath_yyrestart(yyg.yyin_r, yyscanner);
    } else {
      ret_val = EOB_ACT_LAST_MATCH;
      yyg.yy_buffer_stack[yyg.yy_buffer_stack_top].yy_buffer_status = YY_BUFFER_EOF_PENDING;
    }
  } else {
    ret_val = EOB_ACT_CONTINUE_SCAN;
  }
  if (yyg.yy_n_chars + number_to_move > yyg.yy_buffer_stack[yyg.yy_buffer_stack_top].yy_buf_size) {
    // Extend the array by 50%, plus the number we really need.
    const new_size: number = yyg.yy_n_chars + number_to_move + (yyg.yy_n_chars >> 1);
    yyg.yy_buffer_stack[yyg.yy_buffer_stack_top].yy_ch_buf = jsonpath_yyrealloc(yyg.yy_buffer_stack[yyg.yy_buffer_stack_top].yy_ch_buf, new_size, yyscanner);
    if (yyg.yy_buffer_stack[yyg.yy_buffer_stack_top].yy_ch_buf === null) {
      yy_fatal_error($("out of dynamic memory in yy_get_next_buffer()"), yyscanner);
    }
    // "- 2" to take care of EOB's
    yyg.yy_buffer_stack[yyg.yy_buffer_stack_top].yy_buf_size = new_size - 2;
  }
  yyg.yy_n_chars += number_to_move;
  yyg.yy_buffer_stack[yyg.yy_buffer_stack_top].yy_ch_buf.$put(yyg.yy_n_chars, YY_END_OF_BUFFER_CHAR);
  yyg.yy_buffer_stack[yyg.yy_buffer_stack_top].yy_ch_buf.$put(yyg.yy_n_chars + 1, YY_END_OF_BUFFER_CHAR);
  yyg.yytext_r = yyg.yy_buffer_stack[yyg.yy_buffer_stack_top].yy_ch_buf;
  return ret_val;
}

/** yy_get_previous_state - get the state just before the EOB char was reached */
export function yy_get_previous_state(yyscanner: any): yy_trans_info {
  let $tmp: Ptr;
  let yy_current_state: yy_trans_info = null;
  let yy_cp$: Mem = null, yy_cp = 0;
  const yyg: yyguts_t = yyscanner;
  yy_current_state = yy_start_state_list[yyg.yy_start];
  for (yy_cp$ = memOf($tmp = yyg.yytext_r), yy_cp = offOf($tmp); yy_cp < yyg.yy_c_buf_p.$o; ptrTo(yy_cp$, ++yy_cp)) {
    yy_current_state = yy_trans_info.at(yy_current_state, yy_trans_info.at(yy_current_state, yy_cp$.i8[yy_cp] ? yy_cp$.i8[yy_cp] & 0xff : 256).yy_nxt);
  }
  return yy_current_state;
}

/**
 * yy_try_NUL_trans - try to make a transition on the NUL character
 *
 * synopsis
 * next_state = yy_try_NUL_trans( current_state );
 */
export function yy_try_NUL_trans(yy_current_state: yy_trans_info, yyscanner: any): yy_trans_info {
  let yy_is_jam: number = 0;
  const yyg: yyguts_t = yyscanner; // This var may be unused depending upon options.
  const yy_c: number = 256;
  let yy_trans_info_: yy_trans_info = null;
  yy_trans_info_ = yy_trans_info.at(yy_current_state, yy_c >>> 0);
  yy_current_state = yy_trans_info.at(yy_current_state, yy_trans_info_.yy_nxt);
  yy_is_jam = +(yy_trans_info_.yy_verify !== yy_c);
  return yy_is_jam ? null : yy_current_state;
}

// ifndef YY_NO_INPUT

/**
 * Immediately switch to a different input stream.
 * @param input_file A readable stream.
 * @param yyscanner The scanner object.
 * @note This function does not reset the start condition to @c INITIAL .
 */
export function jsonpath_yyrestart(input_file: FILE, yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  if ((yyg.yy_buffer_stack ? yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] : null) === null) {
    jsonpath_yyensure_buffer_stack(yyscanner);
    yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] = jsonpath_yy_create_buffer(yyg.yyin_r, YY_BUF_SIZE, yyscanner);
  }
  jsonpath_yy_init_buffer(yyg.yy_buffer_stack ? yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] : null, input_file, yyscanner);
  jsonpath_yy_load_buffer_state(yyscanner);
}

/**
 * Switch to a different input buffer.
 * @param new_buffer The new input buffer.
 * @param yyscanner The scanner object.
 */
export function jsonpath_yy_switch_to_buffer(new_buffer: yy_buffer_state, yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  // TODO. We should be able to replace this entire function body
  // with
  //   yypop_buffer_state();
  //   yypush_buffer_state(new_buffer);
  jsonpath_yyensure_buffer_stack(yyscanner);
  if ((yyg.yy_buffer_stack ? yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] : null) === new_buffer) {
    return;
  }
  if (yyg.yy_buffer_stack ? yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] : null) {
    // Flush out information for old buffer.
    yyg.yy_c_buf_p.$put(0, yyg.yy_hold_char);
    yyg.yy_buffer_stack[yyg.yy_buffer_stack_top].yy_buf_pos = yyg.yy_c_buf_p;
    yyg.yy_buffer_stack[yyg.yy_buffer_stack_top].yy_n_chars = yyg.yy_n_chars;
  }
  yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] = new_buffer;
  jsonpath_yy_load_buffer_state(yyscanner);
  // We don't actually know whether we did this switch during
  // EOF (yywrap()) processing, but the only time this flag
  // is looked at is after yywrap() is called, so it's safe
  // to go ahead and always set it.
  yyg.yy_did_buffer_switch_on_eof = 1;
}

export function jsonpath_yy_load_buffer_state(yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  yyg.yy_n_chars = yyg.yy_buffer_stack[yyg.yy_buffer_stack_top].yy_n_chars;
  yyg.yytext_r = yyg.yy_c_buf_p = yyg.yy_buffer_stack[yyg.yy_buffer_stack_top].yy_buf_pos;
  yyg.yyin_r = yyg.yy_buffer_stack[yyg.yy_buffer_stack_top].yy_input_file;
  yyg.yy_hold_char = yyg.yy_c_buf_p.$i8(0);
}

/**
 * Allocate and initialize an input buffer state.
 * @param file A readable stream.
 * @param size The character buffer size in bytes. When in doubt, use @c YY_BUF_SIZE.
 * @param yyscanner The scanner object.
 * @return the allocated buffer state.
 */
export function jsonpath_yy_create_buffer(file: FILE, size: number, yyscanner: any): yy_buffer_state {
  let b: yy_buffer_state = null;
  b = new yy_buffer_state();
  if (b === null) {
    yy_fatal_error($("out of dynamic memory in yy_create_buffer()"), yyscanner);
  }
  b.yy_buf_size = size;
  // yy_ch_buf has to be 2 characters longer than the size given because
  // we need to put in 2 end-of-buffer characters.
  b.yy_ch_buf = jsonpath_yyalloc(b.yy_buf_size + 2, yyscanner);
  if (b.yy_ch_buf === null) {
    yy_fatal_error($("out of dynamic memory in yy_create_buffer()"), yyscanner);
  }
  b.yy_is_our_buffer = 1;
  jsonpath_yy_init_buffer(b, file, yyscanner);
  return b;
}

/**
 * Destroy the buffer.
 * @param b a buffer created with yy_create_buffer()
 * @param yyscanner The scanner object.
 */
export function jsonpath_yy_delete_buffer(b: yy_buffer_state, yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  if (b === null) {
    return;
  }
  if (b === (yyg.yy_buffer_stack ? yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] : null)) {
    // Not sure if we should pop here.
    yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] = null;
  }
  if (b.yy_is_our_buffer) {
    jsonpath_yyfree(b.yy_ch_buf, yyscanner);
  }
  jsonpath_yyfree(b, yyscanner);
}

/**
 * Initializes or reinitializes a buffer.
 * This function is sometimes called more than once on the same buffer,
 * such as during a yyrestart() or at EOF.
 */
export function jsonpath_yy_init_buffer(b: yy_buffer_state, file: FILE, yyscanner: any): void {
  const oerrno: number = errno;
  const yyg: yyguts_t = yyscanner;
  jsonpath_yy_flush_buffer(b, yyscanner);
  b.yy_input_file = file;
  b.yy_fill_buffer = 1;
  // If b is the current buffer, then yy_init_buffer was _probably_
  // called from yyrestart() or through yy_get_next_buffer.
  // In that case, we don't want to reset the lineno or column.
  if (b !== (yyg.yy_buffer_stack ? yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] : null)) {
    b.yy_bs_lineno = 1;
    b.yy_bs_column = 0;
  }
  b.yy_is_interactive = 0;
  set_errno(oerrno);
}

/**
 * Discard all buffered characters. On the next scan, YY_INPUT will be called.
 * @param b the buffer state to be flushed, usually @c YY_CURRENT_BUFFER.
 * @param yyscanner The scanner object.
 */
export function jsonpath_yy_flush_buffer(b: yy_buffer_state, yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  if (b === null) {
    return;
  }
  b.yy_n_chars = 0;
  // We always need two end-of-buffer characters.  The first causes
  // a transition to the end-of-buffer state.  The second causes
  // a jam in that state.
  b.yy_ch_buf.$put(0, YY_END_OF_BUFFER_CHAR);
  b.yy_ch_buf.$put(1, YY_END_OF_BUFFER_CHAR);
  b.yy_buf_pos = b.yy_ch_buf;
  b.yy_at_bol = 1;
  b.yy_buffer_status = YY_BUFFER_NEW;
  if (b === (yyg.yy_buffer_stack ? yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] : null)) {
    jsonpath_yy_load_buffer_state(yyscanner);
  }
}

/**
 * Pushes the new state onto the stack. The new state becomes
 *  the current state. This function will allocate the stack
 *  if necessary.
 *  @param new_buffer The new state.
 *  @param yyscanner The scanner object.
 */
export function jsonpath_yypush_buffer_state(new_buffer: yy_buffer_state, yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  if (new_buffer === null) {
    return;
  }
  jsonpath_yyensure_buffer_stack(yyscanner);
  // This block is copied from yy_switch_to_buffer.
  if (yyg.yy_buffer_stack ? yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] : null) {
    // Flush out information for old buffer.
    yyg.yy_c_buf_p.$put(0, yyg.yy_hold_char);
    yyg.yy_buffer_stack[yyg.yy_buffer_stack_top].yy_buf_pos = yyg.yy_c_buf_p;
    yyg.yy_buffer_stack[yyg.yy_buffer_stack_top].yy_n_chars = yyg.yy_n_chars;
  }
  // Only push if top exists. Otherwise, replace top.
  if (yyg.yy_buffer_stack ? yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] : null) {
    yyg.yy_buffer_stack_top++;
  }
  yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] = new_buffer;
  // copied from yy_switch_to_buffer.
  jsonpath_yy_load_buffer_state(yyscanner);
  yyg.yy_did_buffer_switch_on_eof = 1;
}

/**
 * Removes and deletes the top of the stack, if present.
 *  The next element becomes the new top.
 *  @param yyscanner The scanner object.
 */
export function jsonpath_yypop_buffer_state(yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  if ((yyg.yy_buffer_stack ? yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] : null) === null) {
    return;
  }
  jsonpath_yy_delete_buffer(yyg.yy_buffer_stack ? yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] : null, yyscanner);
  yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] = null;
  if (yyg.yy_buffer_stack_top > 0) {
    --yyg.yy_buffer_stack_top;
  }
  if (yyg.yy_buffer_stack ? yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] : null) {
    jsonpath_yy_load_buffer_state(yyscanner);
    yyg.yy_did_buffer_switch_on_eof = 1;
  }
}

/**
 * Allocates the stack if it does not exist.
 *  Guarantees space for at least one push.
 */
export function jsonpath_yyensure_buffer_stack(yyscanner: any): void {
  let num_to_alloc: number = 0;
  const yyg: yyguts_t = yyscanner;
  if (yyg.yy_buffer_stack === null) {
    // First allocation is just for 2 elements, since we don't know if this
    // scanner will even need a stack. We use 2 instead of 1 to avoid an
    // immediate realloc on the next call.
    num_to_alloc = 1; // After all that talk, this was set to 1 anyways...
    yyg.yy_buffer_stack = newArray(num_to_alloc, null);
    if (yyg.yy_buffer_stack === null) {
      yy_fatal_error($("out of dynamic memory in yyensure_buffer_stack()"), yyscanner);
    }
    fillAs(yyg.yy_buffer_stack, "ptr", 0, num_to_alloc * 8);
    yyg.yy_buffer_stack_max = num_to_alloc;
    yyg.yy_buffer_stack_top = 0;
    return;
  }
  if (yyg.yy_buffer_stack_top >= yyg.yy_buffer_stack_max - 1) {
    // Increase the buffer to prepare for a possible push.
    const grow_size: number = 8; // arbitrary grow size
    num_to_alloc = yyg.yy_buffer_stack_max + grow_size;
    yyg.yy_buffer_stack = reallocArr(yyg.yy_buffer_stack, "ptr", num_to_alloc * 8);
    if (yyg.yy_buffer_stack === null) {
      yy_fatal_error($("out of dynamic memory in yyensure_buffer_stack()"), yyscanner);
    }
    // zero only the new slots.
    fillAs(subArr(yyg.yy_buffer_stack, yyg.yy_buffer_stack_max), "ptr", 0, grow_size * 8);
    yyg.yy_buffer_stack_max = num_to_alloc;
  }
}

/**
 * Setup the input buffer state to scan directly from a user-specified character buffer.
 * @param base the character buffer
 * @param size the size in bytes of the character buffer
 * @param yyscanner The scanner object.
 * @return the newly allocated buffer state object.
 */
export function jsonpath_yy_scan_buffer(base: Ptr, size: number, yyscanner: any): yy_buffer_state {
  let b: yy_buffer_state = null;
  if (size < 2 || base.$m.i8[base.$o + (size - 2)] !== YY_END_OF_BUFFER_CHAR || base.$m.i8[base.$o + (size - 1)] !== YY_END_OF_BUFFER_CHAR) {
    // They forgot to leave room for the EOB's.
    return null;
  }
  b = new yy_buffer_state();
  if (b === null) {
    yy_fatal_error($("out of dynamic memory in yy_scan_buffer()"), yyscanner);
  }
  b.yy_buf_size = size - 2 | 0; // "- 2" to take care of EOB's
  b.yy_buf_pos = b.yy_ch_buf = base;
  b.yy_is_our_buffer = 0;
  b.yy_input_file = null;
  b.yy_n_chars = b.yy_buf_size;
  b.yy_is_interactive = 0;
  b.yy_at_bol = 1;
  b.yy_fill_buffer = 0;
  b.yy_buffer_status = YY_BUFFER_NEW;
  jsonpath_yy_switch_to_buffer(b, yyscanner);
  return b;
}

/**
 * Setup the input buffer state to scan a string. The next call to yylex() will
 * scan from a @e copy of @a str.
 * @param yystr a NUL-terminated string to scan
 * @param yyscanner The scanner object.
 * @return the newly allocated buffer state object.
 * @note If you want to scan bytes that may contain NUL values, then use
 *       yy_scan_bytes() instead.
 */
export function jsonpath_yy_scan_string(yystr: Ptr, yyscanner: any): yy_buffer_state {
  return jsonpath_yy_scan_bytes(yystr, strlen(yystr) | 0, yyscanner);
}

/**
 * Setup the input buffer state to scan the given bytes. The next call to yylex() will
 * scan from a @e copy of @a bytes.
 * @param yybytes the byte buffer to scan
 * @param _yybytes_len the number of bytes in the buffer pointed to by @a bytes.
 * @param yyscanner The scanner object.
 * @return the newly allocated buffer state object.
 */
export function jsonpath_yy_scan_bytes(yybytes: Ptr, _yybytes_len: number, yyscanner: any): yy_buffer_state {
  let b: yy_buffer_state = null;
  let buf: Ptr = null;
  let n: number = 0;
  let i: number = 0;
  // Get memory for full buffer, including space for trailing EOB's.
  n = _yybytes_len + 2;
  buf = jsonpath_yyalloc(n, yyscanner);
  if (buf === null) {
    yy_fatal_error($("out of dynamic memory in yy_scan_bytes()"), yyscanner);
  }
  for (i = 0; i < _yybytes_len; ++i) {
    buf.$m.i8[buf.$o + i] = yybytes.$m.i8[yybytes.$o + i];
  }
  buf.$m.i8[buf.$o + _yybytes_len] = buf.$m.i8[buf.$o + (_yybytes_len + 1)] = YY_END_OF_BUFFER_CHAR;
  b = jsonpath_yy_scan_buffer(buf, n, yyscanner);
  if (b === null) {
    yy_fatal_error($("bad buffer in yy_scan_bytes()"), yyscanner);
  }
  // It's okay to grow etc. this buffer, and we should throw it
  // away when we're done.
  b.yy_is_our_buffer = 1;
  return b;
}

export function yy_fatal_error(msg: Ptr, yyscanner: any): never {
  const yyg: yyguts_t = yyscanner;
  fprintf_to_ereport($("%s\n"), msg);
  exit(YY_EXIT_FAILURE);
  throw new Error('unreachable');
}

// Redefine yyless() so it works in section 3 code.

// Undo effects of setting up yytext.

// Accessor  methods (get/set functions) to struct members.

/**
 * Get the user-defined data for this scanner.
 * @param yyscanner The scanner object.
 */
export function jsonpath_yyget_extra(yyscanner: any): jsonpath_yy_extra_type {
  const yyg: yyguts_t = yyscanner;
  return yyg.yyextra_r;
}

/**
 * Get the current line number.
 * @param yyscanner The scanner object.
 */
export function jsonpath_yyget_lineno(yyscanner: any): number {
  const yyg: yyguts_t = yyscanner;
  if ((yyg.yy_buffer_stack ? yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] : null) === null) {
    return 0;
  }
  return yyg.yy_buffer_stack[yyg.yy_buffer_stack_top].yy_bs_lineno;
}

/**
 * Get the current column number.
 * @param yyscanner The scanner object.
 */
export function jsonpath_yyget_column(yyscanner: any): number {
  const yyg: yyguts_t = yyscanner;
  if ((yyg.yy_buffer_stack ? yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] : null) === null) {
    return 0;
  }
  return yyg.yy_buffer_stack[yyg.yy_buffer_stack_top].yy_bs_column;
}

/**
 * Get the input stream.
 * @param yyscanner The scanner object.
 */
export function jsonpath_yyget_in(yyscanner: any): FILE {
  const yyg: yyguts_t = yyscanner;
  return yyg.yyin_r;
}

/**
 * Get the output stream.
 * @param yyscanner The scanner object.
 */
export function jsonpath_yyget_out(yyscanner: any): FILE {
  const yyg: yyguts_t = yyscanner;
  return yyg.yyout_r;
}

/**
 * Get the length of the current token.
 * @param yyscanner The scanner object.
 */
export function jsonpath_yyget_leng(yyscanner: any): number {
  const yyg: yyguts_t = yyscanner;
  return yyg.yyleng_r;
}

/**
 * Get the current token.
 * @param yyscanner The scanner object.
 */
export function jsonpath_yyget_text(yyscanner: any): Ptr {
  const yyg: yyguts_t = yyscanner;
  return yyg.yytext_r;
}

/**
 * Set the user-defined data. This data is never touched by the scanner.
 * @param user_defined The data to be associated with this scanner.
 * @param yyscanner The scanner object.
 */
export function jsonpath_yyset_extra(user_defined: jsonpath_yy_extra_type, yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  yyg.yyextra_r = user_defined;
}

/**
 * Set the current line number.
 * @param _line_number line number
 * @param yyscanner The scanner object.
 */
export function jsonpath_yyset_lineno(_line_number: number, yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  // lineno is only valid if an input buffer exists.
  if ((yyg.yy_buffer_stack ? yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] : null) === null) {
    yy_fatal_error($("yyset_lineno called with no buffer"), yyscanner);
  }
  yyg.yy_buffer_stack[yyg.yy_buffer_stack_top].yy_bs_lineno = _line_number;
}

/**
 * Set the current column.
 * @param _column_no column number
 * @param yyscanner The scanner object.
 */
export function jsonpath_yyset_column(_column_no: number, yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  // column is only valid if an input buffer exists.
  if ((yyg.yy_buffer_stack ? yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] : null) === null) {
    yy_fatal_error($("yyset_column called with no buffer"), yyscanner);
  }
  yyg.yy_buffer_stack[yyg.yy_buffer_stack_top].yy_bs_column = _column_no;
}

/**
 * Set the input stream. This does not discard the current
 * input buffer.
 * @param _in_str A readable stream.
 * @param yyscanner The scanner object.
 * @see yy_switch_to_buffer
 */
export function jsonpath_yyset_in(_in_str: FILE, yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  yyg.yyin_r = _in_str;
}

export function jsonpath_yyset_out(_out_str: FILE, yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  yyg.yyout_r = _out_str;
}

export function jsonpath_yyget_debug(yyscanner: any): number {
  const yyg: yyguts_t = yyscanner;
  return yyg.yy_flex_debug_r;
}

export function jsonpath_yyset_debug(_bdebug: number, yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  yyg.yy_flex_debug_r = _bdebug;
}

/** Accessor methods for yylval and yylloc */
export function jsonpath_yyget_lval(yyscanner: any): YYSTYPE {
  const yyg: yyguts_t = yyscanner;
  return yyg.yylval_r;
}

export function jsonpath_yyset_lval(yylval_param: YYSTYPE, yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  yyg.yylval_r = yylval_param;
}

// User-visible API

/**
 * yylex_init is special because it creates the scanner itself, so it is
 * the ONLY reentrant function that doesn't take the scanner as the last argument.
 * That's why we explicitly handle the declaration, instead of using our macros.
 */
export function jsonpath_yylex_init(ptr_yy_globals: Arr<any>): number {
  if (ptr_yy_globals === null) {
    set_errno(EINVAL);
    return 1;
  }
  ptr_yy_globals[0] = new yyguts_t();
  if (ptr_yy_globals[0] === null) {
    set_errno(ENOMEM);
    return 1;
  }
  // By setting to 0xAA, we expose bugs in yy_init_globals. Leave at 0x00 for releases.
  fillAs(ptr_yy_globals[0], "any", 0x0, yyguts_t.$size);
  return yy_init_globals(ptr_yy_globals[0]);
}

/**
 * yylex_init_extra has the same functionality as yylex_init, but follows the
 * convention of taking the scanner as the last argument. Note however, that
 * this is a *pointer* to a scanner, as it will be allocated by this call (and
 * is the reason, too, why this function also must handle its own declaration).
 * The user defined value in the first argument will be available to yyalloc in
 * the yyextra field.
 */
export function jsonpath_yylex_init_extra(yy_user_defined: jsonpath_yy_extra_type, ptr_yy_globals: Arr<any>): number {
  const dummy_yyguts = new yyguts_t();
  jsonpath_yyset_extra(yy_user_defined, dummy_yyguts);
  if (ptr_yy_globals === null) {
    set_errno(EINVAL);
    return 1;
  }
  ptr_yy_globals[0] = new yyguts_t();
  if (ptr_yy_globals[0] === null) {
    set_errno(ENOMEM);
    return 1;
  }
  // By setting to 0xAA, we expose bugs in
  // yy_init_globals. Leave at 0x00 for releases.
  fillAs(ptr_yy_globals[0], "any", 0x0, yyguts_t.$size);
  jsonpath_yyset_extra(yy_user_defined, ptr_yy_globals[0]);
  return yy_init_globals(ptr_yy_globals[0]);
}

export function yy_init_globals(yyscanner: any): number {
  const yyg: yyguts_t = yyscanner;
  // Initialization is the same as for the non-reentrant scanner.
  // This function is called from yylex_destroy(), so don't allocate here.
  yyg.yy_buffer_stack = null;
  yyg.yy_buffer_stack_top = 0;
  yyg.yy_buffer_stack_max = 0;
  yyg.yy_c_buf_p = null;
  yyg.yy_init = 0;
  yyg.yy_start = 0;
  yyg.yy_start_stack_ptr = 0;
  yyg.yy_start_stack_depth = 0;
  yyg.yy_start_stack = null;
  // Defined in main.c
  yyg.yyin_r = null;
  yyg.yyout_r = null;
  // For future reference: Set errno on error, since we are called by
  // yylex_init()
  return 0;
}

/** yylex_destroy is for both reentrant and non-reentrant scanners. */
export function jsonpath_yylex_destroy(yyscanner: any): number {
  const yyg: yyguts_t = yyscanner;
  // Pop the buffer stack, destroying each element.
  while (yyg.yy_buffer_stack ? yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] : null) {
    jsonpath_yy_delete_buffer(yyg.yy_buffer_stack ? yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] : null, yyscanner);
    yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] = null;
    jsonpath_yypop_buffer_state(yyscanner);
  }
  // Destroy the stack itself.
  jsonpath_yyfree(yyg.yy_buffer_stack, yyscanner);
  yyg.yy_buffer_stack = null;
  // Destroy the start condition stack.
  jsonpath_yyfree(typed(yyg.yy_start_stack, "i32"), yyscanner);
  yyg.yy_start_stack = null;
  // Reset the globals. This is important in a non-reentrant scanner so the next time
  // yylex() is called, initialization will occur.
  yy_init_globals(yyscanner);
  // Destroy the main struct (reentrant only).
  jsonpath_yyfree(yyscanner, yyscanner);
  yyscanner = null;
  return 0;
}

// Internal utility routines.

// LCOV_EXCL_STOP

/** see scan.l */
export function jsonpath_yyerror(result: Arr<JsonPathParseResult>, escontext: Node, yyscanner: any, message: Ptr): void {
  const yyg: yyguts_t = yyscanner;
  // needed for yytext
  // macro
  // don't overwrite escontext if it's already been set
  if (escontext !== null && escontext.type === T_ErrorSaveContext && (escontext as any as ErrorSaveContext).error_occurred) {
    return;
  }
  if (yyg.yytext_r.$i8(0) === YY_END_OF_BUFFER_CHAR) {
    errsave(escontext, 'jsonpath_scan.l', 375, 'jsonpath_yyerror')?.(errcode(16801924), errmsg("%s at end of jsonpath input", message));
    // translator: %s is typically "syntax error"
  } else {
    errsave(escontext, 'jsonpath_scan.l', 382, 'jsonpath_yyerror')?.(errcode(16801924), errmsg("%s at or near \"%s\" of jsonpath input", message, yyg.yytext_r));
    // translator: first %s is typically "syntax error"
  }
}

// Array of key words should be sorted by length and then
// alphabetical order
export const keywords: JsonPathKeyword[] = structArray(JsonPathKeyword, 41, [{ len: 2, lowercase: false, val: IS_P, keyword: $("is") }, { len: 2, lowercase: false, val: TO_P, keyword: $("to") }, { len: 3, lowercase: false, val: ABS_P, keyword: $("abs") }, { len: 3, lowercase: false, val: LAX_P, keyword: $("lax") }, { len: 4, lowercase: false, val: DATE_P, keyword: $("date") }, { len: 4, lowercase: false, val: FLAG_P, keyword: $("flag") }, { len: 4, lowercase: false, val: LAST_P, keyword: $("last") }, { len: 4, lowercase: true, val: NULL_P, keyword: $("null") }, { len: 4, lowercase: false, val: SIZE_P, keyword: $("size") }, { len: 4, lowercase: false, val: TIME_P, keyword: $("time") }, { len: 4, lowercase: true, val: TRUE_P, keyword: $("true") }, { len: 4, lowercase: false, val: TYPE_P, keyword: $("type") }, { len: 4, lowercase: false, val: WITH_P, keyword: $("with") }, { len: 5, lowercase: false, val: STR_BTRIM_P, keyword: $("btrim") }, { len: 5, lowercase: true, val: FALSE_P, keyword: $("false") }, { len: 5, lowercase: false, val: FLOOR_P, keyword: $("floor") }, { len: 5, lowercase: false, val: STR_LOWER_P, keyword: $("lower") }, { len: 5, lowercase: false, val: STR_LTRIM_P, keyword: $("ltrim") }, { len: 5, lowercase: false, val: STR_RTRIM_P, keyword: $("rtrim") }, { len: 5, lowercase: false, val: STR_UPPER_P, keyword: $("upper") }, { len: 6, lowercase: false, val: BIGINT_P, keyword: $("bigint") }, { len: 6, lowercase: false, val: DOUBLE_P, keyword: $("double") }, { len: 6, lowercase: false, val: EXISTS_P, keyword: $("exists") }, { len: 6, lowercase: false, val: NUMBER_P, keyword: $("number") }, { len: 6, lowercase: false, val: STARTS_P, keyword: $("starts") }, { len: 6, lowercase: false, val: STRICT_P, keyword: $("strict") }, { len: 6, lowercase: false, val: STRINGFUNC_P, keyword: $("string") }, { len: 7, lowercase: false, val: BOOLEAN_P, keyword: $("boolean") }, { len: 7, lowercase: false, val: CEILING_P, keyword: $("ceiling") }, { len: 7, lowercase: false, val: DECIMAL_P, keyword: $("decimal") }, { len: 7, lowercase: false, val: STR_INITCAP_P, keyword: $("initcap") }, { len: 7, lowercase: false, val: INTEGER_P, keyword: $("integer") }, { len: 7, lowercase: false, val: STR_REPLACE_P, keyword: $("replace") }, { len: 7, lowercase: false, val: TIME_TZ_P, keyword: $("time_tz") }, { len: 7, lowercase: false, val: UNKNOWN_P, keyword: $("unknown") }, { len: 8, lowercase: false, val: DATETIME_P, keyword: $("datetime") }, { len: 8, lowercase: false, val: KEYVALUE_P, keyword: $("keyvalue") }, { len: 9, lowercase: false, val: TIMESTAMP_P, keyword: $("timestamp") }, { len: 10, lowercase: false, val: LIKE_REGEX_P, keyword: $("like_regex") }, { len: 10, lowercase: false, val: STR_SPLIT_PART_P, keyword: $("split_part") }, { len: 12, lowercase: false, val: TIMESTAMP_TZ_P, keyword: $("timestamp_tz") }]);

/** Check if current scanstring value is a keyword */
export function checkKeyword(yyscanner: any): number {
  let res: number = IDENT_P;
  let diff: number = 0;
  let StopLow: JsonPathKeyword = firstOf(keywords);
  let StopHigh: JsonPathKeyword = JsonPathKeyword.at(firstOf(keywords), 41);
  let StopMiddle: JsonPathKeyword = null;
  if (yyscanner.yyextra_r.len > keywords[40].len) {
    return res >>> 0;
  }
  while (ptrOrder(StopLow, StopHigh) < 0) {
    StopMiddle = JsonPathKeyword.at(StopLow, shr64(indexOf(StopHigh) - indexOf(StopLow), 1));
    if (StopMiddle.len === yyscanner.yyextra_r.len) {
      diff = pg_strncasecmp(StopMiddle.keyword, yyscanner.yyextra_r.val, yyscanner.yyextra_r.len);
    } else {
      diff = StopMiddle.len - yyscanner.yyextra_r.len;
    }
    if (diff < 0) {
      StopLow = JsonPathKeyword.at(StopMiddle, 1);
    } else if (diff > 0) {
      StopHigh = StopMiddle;
    } else {
      if (StopMiddle.lowercase) {
        diff = strncmp(StopMiddle.keyword, yyscanner.yyextra_r.val, yyscanner.yyextra_r.len);
      }
      if (diff === 0) {
        res = StopMiddle.val;
      }
      break;
    }
  }
  return res >>> 0;
}

/**
 * Resize scanstring so that it can append string of given length.
 * Reinitialize if required.
 */
export function resizeString(init: boolean, appendLen: number, yyscanner: any): void {
  if (init) {
    yyscanner.yyextra_r.total = 32 > appendLen ? 32 : appendLen;
    yyscanner.yyextra_r.val = palloc(yyscanner.yyextra_r.total);
    yyscanner.yyextra_r.len = 0;
  } else {
    if (yyscanner.yyextra_r.len + appendLen >= yyscanner.yyextra_r.total) {
      while (yyscanner.yyextra_r.len + appendLen >= yyscanner.yyextra_r.total) {
        yyscanner.yyextra_r.total = yyscanner.yyextra_r.total * 2;
      }
      yyscanner.yyextra_r.val = repalloc(yyscanner.yyextra_r.val, yyscanner.yyextra_r.total);
    }
  }
}

/** Add set of bytes at "s" of length "l" to scanstring */
export function addstring(init: boolean, s: Ptr, l: number, yyscanner: any): void {
  resizeString(init, l + 1, yyscanner);
  memcpy(yyscanner.yyextra_r.val.$add(yyscanner.yyextra_r.len), s, l);
  yyscanner.yyextra_r.len += l;
}

/** Add single byte "c" to scanstring */
export function addchar(init: boolean, c: number, yyscanner: any): void {
  resizeString(init, 1, yyscanner);
  yyscanner.yyextra_r.val.$put(yyscanner.yyextra_r.len, c);
  if (c !== 0 /* \x0 */) {
    yyscanner.yyextra_r.len++;
  }
}

/** Interface to jsonpath parser */
export function parsejsonpath(str: Ptr, len: number, escontext: Node): JsonPathParseResult {
  const parseresult = [null] as Arr<JsonPathParseResult>;
  const scanner = [null] as Arr<any>;
  if (jsonpath_yylex_init(scanner) !== 0) {
    throw elog(21, 'jsonpath_scan.l', 543, 'parsejsonpath')("yylex_init() failed: %m");
  }
  const yyext = new jsonpath_yy_extra_type();
  jsonpath_yyset_extra(yyext, scanner[0]);
  if (len <= 0) {
    len = strlen(str) | 0;
  }
  jsonpath_yy_scan_bytes(str, len, scanner[0]);
  if (jsonpath_yyparse(parseresult, escontext, scanner[0]) !== 0) {
    jsonpath_yyerror(null, escontext, scanner[0], $("invalid input")); // shouldn't happen
  }
  jsonpath_yylex_destroy(scanner[0]);
  return parseresult[0];
}

/** Turn hex character into integer */
export function hexval(c: number, result: Arr<number>, escontext: Node, yyscanner: any): boolean {
  if (c >= 48 /* '0' */ && c <= 57 /* '9' */) {
    result[0] = c - 48 /* '0' */;
    return true;
  }
  if (c >= 97 /* 'a' */ && c <= 102 /* 'f' */) {
    result[0] = c - 97 /* 'a' */ + 0xa;
    return true;
  }
  if (c >= 65 /* 'A' */ && c <= 70 /* 'F' */) {
    result[0] = c - 65 /* 'A' */ + 0xa;
    return true;
  }
  jsonpath_yyerror(null, escontext, yyscanner, $("invalid hexadecimal digit"));
  return false;
}

/** Add given unicode character to scanstring */
export function addUnicodeChar(ch: number, escontext: Node, yyscanner: any): boolean {
  if (ch === 0) {
    // We can't allow this, since our TEXT type doesn't
    errsave(escontext, 'jsonpath_scan.l', 590, 'addUnicodeChar')?.(errcode(84017282), errmsg("unsupported Unicode escape sequence"), errdetail("\\u0000 cannot be converted to text."));
    return false;
  } else {
    const cbuf = newBytes(17);
    // If we're trapping the error status, call the noerror form of the
    // conversion function. Otherwise call the normal form which provides
    // more detailed errors.
    if (escontext === null || escontext.type !== T_ErrorSaveContext) {
      pg_unicode_to_server(ch, cbuf);
    } else if (!pg_unicode_to_server_noerror(ch, cbuf)) {
      errsave(escontext, 'jsonpath_scan.l', 608, 'addUnicodeChar')?.(errcode(16801924), errmsg("could not convert Unicode to server encoding"));
      return false;
    }
    addstring(false, cbuf, strlen(cbuf) | 0, yyscanner);
  }
  return true;
}

/** Add unicode character, processing any surrogate pairs */
export function addUnicode(ch: number, hi_surrogate: Arr<number>, escontext: Node, yyscanner: any): boolean {
  if (is_utf16_surrogate_first(ch)) {
    if (hi_surrogate[0] !== -1) {
      errsave(escontext, 'jsonpath_scan.l', 623, 'addUnicode')?.(errcode(33685634), errmsg("invalid input syntax for type %s", "jsonpath"), errdetail("Unicode high surrogate must not follow a high surrogate."));
      return false;
    }
    hi_surrogate[0] = ch | 0;
    return true;
  } else if (is_utf16_surrogate_second(ch)) {
    if (hi_surrogate[0] === -1) {
      errsave(escontext, 'jsonpath_scan.l', 634, 'addUnicode')?.(errcode(33685634), errmsg("invalid input syntax for type %s", "jsonpath"), errdetail("Unicode low surrogate must follow a high surrogate."));
      return false;
    }
    ch = surrogate_pair_to_codepoint(hi_surrogate[0] & 0xffff, ch & 0xffff);
    hi_surrogate[0] = -1;
  } else if (hi_surrogate[0] !== -1) {
    errsave(escontext, 'jsonpath_scan.l', 644, 'addUnicode')?.(errcode(33685634), errmsg("invalid input syntax for type %s", "jsonpath"), errdetail("Unicode low surrogate must follow a high surrogate."));
    return false;
  }
  return addUnicodeChar(ch, escontext, yyscanner);
}

/**
 * parseUnicode was adopted from json_lex_string() in
 * src/backend/utils/adt/json.c
 */
export function parseUnicode(s: Ptr, l: number, escontext: Node, yyscanner: any): boolean {
  let i: number = 2;
  const hi_surrogate = [-1];
  for (i = 2; i < l; i += 2) {
    // skip '\u'
    let ch: number = 0;
    let j: number = 0;
    const si = [0];
    if (s.$m.i8[s.$o + i] === 123 /* '{' */) {
      // parse '\u{XX...}'
      while (s.$m.i8[s.$o + ++i] !== 125 /* '}' */ && i < l) {
        if (!hexval(s.$m.i8[s.$o + i], si, escontext, yyscanner)) {
          return false;
        }
        ch = ((ch << 4) >>> 0 | si[0] >>> 0) >>> 0;
      }
      i++; // skip '}'
    } else {
      // parse '\uXXXX'
      for (j = 0; j < 4 && i < l; j++) {
        if (!hexval(s.$m.i8[s.$o + i++], si, escontext, yyscanner)) {
          return false;
        }
        ch = ((ch << 4) >>> 0 | si[0] >>> 0) >>> 0;
      }
    }
    if (!addUnicode(ch, hi_surrogate, escontext, yyscanner)) {
      return false;
    }
  }
  if (hi_surrogate[0] !== -1) {
    errsave(escontext, 'jsonpath_scan.l', 696, 'parseUnicode')?.(errcode(33685634), errmsg("invalid input syntax for type %s", "jsonpath"), errdetail("Unicode low surrogate must follow a high surrogate."));
    return false;
  }
  return true;
}

/** Parse sequence of hex-encoded characters */
export function parseHexChar(s: Ptr, escontext: Node, yyscanner: any): boolean {
  const s2 = [0];
  const s3 = [0];
  let ch: number = 0;
  if (!hexval(s.$m.i8[s.$o + 2], s2, escontext, yyscanner)) {
    return false;
  }
  if (!hexval(s.$m.i8[s.$o + 3], s3, escontext, yyscanner)) {
    return false;
  }
  ch = s2[0] << 4 | s3[0];
  return addUnicodeChar(ch >>> 0, escontext, yyscanner);
}

/**
 * Interface functions to make flex use palloc() instead of malloc().
 * It'd be better to make these static, but flex insists otherwise.
 */
export function jsonpath_yyalloc(bytes: number, yyscanner: any): any {
  return palloc(bytes);
}

export function jsonpath_yyrealloc(ptr: any, bytes: number, yyscanner: any): any {
  if (ptr) {
    return repalloc(ptr, bytes);
  } else {
    return palloc(bytes);
  }
}

export function jsonpath_yyfree(ptr: any, yyscanner: any): void {
  if (ptr) {
    pfree(ptr);
  }
}

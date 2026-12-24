import { AllocateFile, FreeFile } from '../../storage/file/fd.ts';
import { errcode, errcode_for_file_access, errmsg } from '../error/elog.ts';
import { IsUnderPostmaster } from '../init/globals.ts';
import { AbsoluteConfigLocation, GetConfFilesInDir } from './conffiles.ts';
import { ProcessConfigFileInternal, guc_name_compare } from './guc.ts';
import { CurrentMemoryContext, MemoryContextDelete, pstrdup } from '../mmgr/mcxt.ts';
import { psprintf } from '../../../common/psprintf.ts';
import { EINVAL, ENOMEM, __jmp_buf_tag } from '../../../include/system.ts';
import { CONF_FILE_MAX_DEPTH } from '../../../include/utils/conffiles.ts';
import { DEBUG1, DEBUG2, LOG } from '../../../include/utils/elog.ts';
import { ConfigVariable } from '../../../include/utils/guc.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, View, allocArray, allocator, asView, byteArray, elemAt, fillAs, firstOf, memOf, newArray, offOf, ptrTo, reallocArr, reserve, reserved, shl64, subArr, toInt8, typed } from '../../../runtime/c.ts';
import { caughtInMain, elog, ereport, siglongjmp } from '../../../runtime/error.ts';
import { errno, free, malloc, realloc, set_errno, strcmp, strlen, strspn } from '../../../runtime/libc.ts';
import { AllocSetContextCreateInternal, palloc, pfree } from '../../../runtime/memory.ts';
import { exit } from '../../../runtime/process.ts';
import { clearerr, ferror, fread, getc, stdin, stdout } from '../../../runtime/stdio.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { GucContext } from '../../../include/utils/guc.ts';
import type { FILE } from '../../../runtime/stdio.ts';

export const YY_BUF_SIZE = 16384;
export const YY_END_OF_BUFFER = 13;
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
export const GUC_ID: number = 1;
export const GUC_STRING: number = 2;
export const GUC_INTEGER: number = 3;
export const GUC_REAL: number = 4;
export const GUC_EQUALS: number = 5;
export const GUC_UNQUOTED_STRING: number = 6;
export const GUC_QUALIFIED_ID: number = 7;
export const GUC_EOL: number = 99;
export const GUC_ERROR: number = 100;

export type flex_int8_t = number;

export type flex_uint8_t = number;

export type flex_int16_t = number;

export type flex_uint16_t = number;

export type flex_int32_t = number;

export type flex_uint32_t = number;

export type yy_size_t = number;

export type YY_CHAR = number;

export type yy_state_type = number;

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

/**
 * This struct is not used in this scanner,
 * but its presence is necessary.
 */
export class yy_trans_info extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get yy_verify(): number { return this.$m.getI32(this.$o); }
  set yy_verify(v: number) { this.$m.setI32(this.$o, v); }
  get yy_nxt(): number { return this.$m.getI32(this.$o + 4); }
  set yy_nxt(v: number) { this.$m.setI32(this.$o + 4, v); }
  static of(p: any): yy_trans_info { return p === null || p.constructor === yy_trans_info ? p : p.$m !== undefined ? new yy_trans_info(p.$m, p.$o) : asView(yy_trans_info, p); }
  static at(p: Ptr, i: number): yy_trans_info { return new yy_trans_info(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): yy_trans_info { return new yy_trans_info(p.$m, p.$o + n); }
  static alloc(n: number = 8): yy_trans_info { const o = reserve(n); return new yy_trans_info(reserved, o); }
  static palloc(n: number = 8): yy_trans_info { const o = allocator.take(allocator.current(), n); return new yy_trans_info(reserved, o); }
  static $size = 8;
}

/** Holds the entire state of the reentrant scanner. */
export class yyguts_t extends Struct {
  yyextra_r: any = null;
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
  yy_last_accepting_state: number = 0;
  yy_last_accepting_cpos: Ptr = null;
  yylineno_r: number = 0;
  yy_flex_debug_r: number = 0;
  yytext_r: Ptr = null;
  yy_more_flag: number = 0;
  yy_more_len: number = 0;
  $copy(s: any): void { this.yyextra_r = s.yyextra_r; this.yyin_r = s.yyin_r; this.yyout_r = s.yyout_r; this.yy_buffer_stack_top = s.yy_buffer_stack_top; this.yy_buffer_stack_max = s.yy_buffer_stack_max; this.yy_buffer_stack = s.yy_buffer_stack; this.yy_hold_char = s.yy_hold_char; this.yy_n_chars = s.yy_n_chars; this.yyleng_r = s.yyleng_r; this.yy_c_buf_p = s.yy_c_buf_p; this.yy_init = s.yy_init; this.yy_start = s.yy_start; this.yy_did_buffer_switch_on_eof = s.yy_did_buffer_switch_on_eof; this.yy_start_stack_ptr = s.yy_start_stack_ptr; this.yy_start_stack_depth = s.yy_start_stack_depth; this.yy_start_stack = s.yy_start_stack; this.yy_last_accepting_state = s.yy_last_accepting_state; this.yy_last_accepting_cpos = s.yy_last_accepting_cpos; this.yylineno_r = s.yylineno_r; this.yy_flex_debug_r = s.yy_flex_debug_r; this.yytext_r = s.yytext_r; this.yy_more_flag = s.yy_more_flag; this.yy_more_len = s.yy_more_len; }
  $clear(): void { this.yyextra_r = null; this.yyin_r = null; this.yyout_r = null; this.yy_buffer_stack_top = 0; this.yy_buffer_stack_max = 0; this.yy_buffer_stack = null; this.yy_hold_char = 0; this.yy_n_chars = 0; this.yyleng_r = 0; this.yy_c_buf_p = null; this.yy_init = 0; this.yy_start = 0; this.yy_did_buffer_switch_on_eof = 0; this.yy_start_stack_ptr = 0; this.yy_start_stack_depth = 0; this.yy_start_stack = null; this.yy_last_accepting_state = 0; this.yy_last_accepting_cpos = null; this.yylineno_r = 0; this.yy_flex_debug_r = 0; this.yytext_r = null; this.yy_more_flag = 0; this.yy_more_len = 0; }
  static at(p: yyguts_t, i: number): yyguts_t { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 144;
  static $layout: Layout = [["yyextra_r", 0, "ptr", 0], ["yyin_r", 8, "ptr", 0], ["yyout_r", 16, "ptr", 0], ["yy_buffer_stack_top", 24, "un64", 0], ["yy_buffer_stack_max", 32, "un64", 0], ["yy_buffer_stack", 40, "ptr", 0], ["yy_hold_char", 48, "i8", 0], ["yy_n_chars", 52, "i32", 0], ["yyleng_r", 56, "i32", 0], ["yy_c_buf_p", 64, "ptr", 0], ["yy_init", 72, "i32", 0], ["yy_start", 76, "i32", 0], ["yy_did_buffer_switch_on_eof", 80, "i32", 0], ["yy_start_stack_ptr", 84, "i32", 0], ["yy_start_stack_depth", 88, "i32", 0], ["yy_start_stack", 96, "ptr", 0], ["yy_last_accepting_state", 104, "i32", 0], ["yy_last_accepting_cpos", 112, "ptr", 0], ["yylineno_r", 120, "i32", 0], ["yy_flex_debug_r", 124, "i32", 0], ["yytext_r", 128, "ptr", 0], ["yy_more_flag", 136, "i32", 0], ["yy_more_len", 140, "i32", 0]];
}

// Scanner for the configuration file
//
// Copyright (c) 2000-2026, PostgreSQL Global Development Group
//
// src/backend/utils/misc/guc-file.l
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
// This struct is not used in this scanner,
// but its presence is necessary.
export const yy_accept: Arr<number> = new Int16Array([0, 0, 0, 13, 11, 2, 1, 3, 11, 11, 9, 8, 8, 10, 4, 2, 3, 0, 6, 0, 9, 8, 8, 9, 0, 8, 8, 7, 7, 4, 4, 0, 9, 8, 8, 7, 5, 5, 5, 5, 0]);
export const yy_ec: Ptr = byteArray([0, 1, 1, 1, 1, 1, 1, 1, 1, 2, 3, 1, 1, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 1, 1, 4, 1, 1, 1, 5, 1, 1, 1, 6, 1, 7, 8, 9, 10, 11, 11, 11, 11, 11, 11, 11, 11, 11, 9, 1, 1, 12, 1, 1, 1, 13, 13, 13, 13, 14, 13, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 1, 16, 1, 1, 17, 1, 13, 13, 13, 13, 14, 13, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 18, 15, 15, 1, 1, 1, 1, 1, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19, 19], 256);
export const yy_meta: Ptr = byteArray([0, 1, 1, 2, 1, 1, 1, 3, 3, 3, 4, 4, 1, 5, 6, 5, 1, 3, 5, 3], 20);
export const yy_base: Arr<number> = new Int16Array([0, 0, 0, 50, 148, 43, 148, 0, 15, 24, 30, 28, 22, 148, 40, 35, 0, 17, 25, 0, 15, 0, 10, 0, 52, 0, 54, 10, 66, 79, 0, 13, 15, 0, 0, 4, 90, 101, 0, 0, 148, 118, 124, 127, 131, 133, 137, 141]);
export const yy_def: Arr<number> = new Int16Array([0, 40, 1, 40, 40, 40, 40, 41, 42, 40, 43, 40, 11, 40, 44, 40, 41, 42, 40, 42, 43, 11, 11, 20, 40, 45, 40, 46, 40, 44, 29, 40, 40, 26, 26, 46, 47, 47, 37, 37, 0, 40, 40, 40, 40, 40, 40, 40]);
export const yy_nxt: Arr<number> = new Int16Array([0, 4, 5, 6, 7, 8, 9, 9, 10, 4, 11, 12, 13, 14, 14, 14, 4, 14, 14, 14, 18, 35, 18, 32, 32, 32, 32, 35, 25, 24, 17, 19, 20, 19, 21, 22, 20, 15, 22, 22, 25, 25, 25, 25, 24, 15, 26, 27, 28, 27, 40, 40, 40, 40, 40, 40, 40, 30, 31, 31, 40, 40, 32, 32, 33, 33, 40, 34, 34, 25, 40, 40, 25, 27, 27, 27, 27, 27, 40, 36, 36, 36, 40, 37, 36, 36, 27, 28, 27, 40, 40, 40, 40, 40, 40, 40, 30, 27, 27, 27, 40, 40, 40, 40, 40, 40, 40, 39, 27, 27, 27, 40, 40, 40, 40, 40, 40, 40, 39, 16, 40, 16, 16, 16, 16, 17, 40, 17, 17, 17, 17, 23, 40, 23, 29, 29, 29, 29, 25, 25, 27, 27, 27, 27, 38, 38, 38, 38, 3, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40]);
export const yy_chk: Arr<number> = new Int16Array([0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 8, 35, 17, 31, 31, 32, 32, 27, 22, 20, 18, 8, 9, 17, 9, 9, 11, 15, 11, 11, 12, 11, 11, 11, 10, 5, 11, 14, 14, 14, 3, 0, 0, 0, 0, 0, 0, 14, 24, 24, 0, 0, 24, 24, 26, 26, 0, 26, 26, 26, 0, 0, 26, 28, 28, 28, 28, 28, 0, 28, 28, 28, 0, 28, 28, 28, 29, 29, 29, 0, 0, 0, 0, 0, 0, 0, 29, 36, 36, 36, 0, 0, 0, 0, 0, 0, 0, 36, 37, 37, 37, 0, 0, 0, 0, 0, 0, 0, 37, 41, 0, 41, 41, 41, 41, 42, 0, 42, 42, 42, 42, 43, 0, 43, 44, 44, 44, 44, 45, 45, 46, 46, 46, 46, 47, 47, 47, 47, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40]);

// The intent behind this definition is that it'll catch
// any uses of REJECT which flex missed.
// flex emits a yy_fatal_error() function that it calls in response to
// critical errors like malloc failure, file I/O errors, and detection of
// internal inconsistency.  That function prints a message and calls exit().
// Mutate it to instead call our handler, which jumps out of the parser.
export let ConfigFileLineno: number = 0;
export function set_ConfigFileLineno(v: number): number { return (ConfigFileLineno = v); }

export let GUC_flex_fatal_errmsg: Ptr = null;
export function set_GUC_flex_fatal_errmsg(v: Ptr): Ptr { return (GUC_flex_fatal_errmsg = v); }

export let GUC_flex_fatal_jmp: Arr<__jmp_buf_tag[]> = null;
export function set_GUC_flex_fatal_jmp(v: Arr<__jmp_buf_tag[]>): Arr<__jmp_buf_tag[]> { return (GUC_flex_fatal_jmp = v); }

// LCOV_EXCL_START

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
export function GUC_yylex(yyscanner: any): number {
  let $tmp: Ptr;
  let yy_current_state: number = 0;
  let yy_cp$: Mem = null, yy_cp = 0;
  let yy_bp: Ptr = null;
  let yy_act: number = 0;
  const yyg: yyguts_t = yyscanner;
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
      GUC_yyensure_buffer_stack(yyscanner);
      yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] = GUC_yy_create_buffer(yyg.yyin_r, YY_BUF_SIZE, yyscanner);
    }
    GUC_yy_load_buffer_state(yyscanner);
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
      yy_current_state = yyg.yy_start;
      yy_match$again: for (;;) {
        do {
          let yy_c: number = yy_ec.$m.u8[yy_ec.$o + (yy_cp$.i8[yy_cp] & 0xff)];
          if (yy_accept[yy_current_state]) {
            yyg.yy_last_accepting_state = yy_current_state;
            yyg.yy_last_accepting_cpos = ptrTo(yy_cp$, yy_cp);
          }
          while (yy_chk[yy_base[yy_current_state] + yy_c] !== yy_current_state) {
            yy_current_state = yy_def[yy_current_state];
            if (yy_current_state >= 41) {
              yy_c = yy_meta.$m.u8[yy_meta.$o + yy_c];
            }
          }
          yy_current_state = yy_nxt[yy_base[yy_current_state] + yy_c];
          ++yy_cp;
        } while (yy_current_state !== 40);
        yy_cp$ = memOf($tmp = yyg.yy_last_accepting_cpos), yy_cp = offOf($tmp);
        yy_current_state = yyg.yy_last_accepting_state;
        yy_find_action$again: for (;;) {
          yy_act = yy_accept[yy_current_state];
          yyg.yytext_r = yy_bp;
          yyg.yyleng_r = yy_cp - yy_bp.$o | 0;
          yyg.yy_hold_char = yy_cp$.i8[yy_cp];
          yy_cp$.i8[yy_cp] = 0 /* \x0 */;
          yyg.yy_c_buf_p = ptrTo(yy_cp$, yy_cp);
          do_action$again: for (;;) {
            // This label is used only to access EOF actions.
            switch (yy_act) {
              // beginning of action switch
              case 0: // must back up
                // undo the effects of YY_DO_BEFORE_ACTION
                yy_cp$.i8[yy_cp] = yyg.yy_hold_char;
                yy_cp$ = memOf($tmp = yyg.yy_last_accepting_cpos), yy_cp = offOf($tmp);
                yy_current_state = yyg.yy_last_accepting_state;
                continue yy_find_action$again;
              case 1:
                // rule 1 can match eol
                ConfigFileLineno = (ConfigFileLineno + 1) >>> 0;
                return GUC_EOL;
                break;
              case 2:
                // eat whitespace
                break;
              case 3:
                // eat comment (.* matches anything until newline)
                break;
              case 4:
                return GUC_ID;
                break;
              case 5:
                return GUC_QUALIFIED_ID;
                break;
              case 6:
                return GUC_STRING;
                break;
              case 7:
                return GUC_UNQUOTED_STRING;
                break;
              case 8:
                return GUC_INTEGER;
                break;
              case 9:
                return GUC_REAL;
                break;
              case 10:
                return GUC_EQUALS;
                break;
              case 11:
                return GUC_ERROR;
                break;
              case 12:
                yy_fatal_error($("flex scanner jammed"), yyscanner);
                break;
              case 14:
                return 0;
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
                    let yy_next_state: number = 0;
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
                      yy_cp$ = memOf($tmp = yyg.yy_last_accepting_cpos), yy_cp = offOf($tmp);
                      yy_current_state = yyg.yy_last_accepting_state;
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
                            yy_act = 13 + Math.trunc((yyg.yy_start - 1) / 2) + 1;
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
        b.yy_ch_buf = GUC_yyrealloc(b.yy_ch_buf, b.yy_buf_size + 2, yyscanner);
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
      GUC_yyrestart(yyg.yyin_r, yyscanner);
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
    yyg.yy_buffer_stack[yyg.yy_buffer_stack_top].yy_ch_buf = GUC_yyrealloc(yyg.yy_buffer_stack[yyg.yy_buffer_stack_top].yy_ch_buf, new_size, yyscanner);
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
export function yy_get_previous_state(yyscanner: any): number {
  let $tmp: Ptr;
  let yy_current_state: number = 0;
  let yy_cp$: Mem = null, yy_cp = 0;
  const yyg: yyguts_t = yyscanner;
  yy_current_state = yyg.yy_start;
  for (yy_cp$ = memOf($tmp = yyg.yytext_r), yy_cp = offOf($tmp); yy_cp < yyg.yy_c_buf_p.$o; ptrTo(yy_cp$, ++yy_cp)) {
    let yy_c: number = (yy_cp$.i8[yy_cp] ? yy_ec.$m.u8[yy_ec.$o + (yy_cp$.i8[yy_cp] & 0xff)] : 1) & 0xff;
    if (yy_accept[yy_current_state]) {
      yyg.yy_last_accepting_state = yy_current_state;
      yyg.yy_last_accepting_cpos = ptrTo(yy_cp$, yy_cp);
    }
    while (yy_chk[yy_base[yy_current_state] + yy_c] !== yy_current_state) {
      yy_current_state = yy_def[yy_current_state];
      if (yy_current_state >= 41) {
        yy_c = yy_meta.$m.u8[yy_meta.$o + yy_c];
      }
    }
    yy_current_state = yy_nxt[yy_base[yy_current_state] + yy_c];
  }
  return yy_current_state;
}

/**
 * yy_try_NUL_trans - try to make a transition on the NUL character
 *
 * synopsis
 * next_state = yy_try_NUL_trans( current_state );
 */
export function yy_try_NUL_trans(yy_current_state: number, yyscanner: any): number {
  let yy_is_jam: number = 0;
  const yyg: yyguts_t = yyscanner; // This var may be unused depending upon options.
  const yy_cp: Ptr = yyg.yy_c_buf_p;
  let yy_c: number = 1;
  if (yy_accept[yy_current_state]) {
    yyg.yy_last_accepting_state = yy_current_state;
    yyg.yy_last_accepting_cpos = yy_cp;
  }
  while (yy_chk[yy_base[yy_current_state] + yy_c] !== yy_current_state) {
    yy_current_state = yy_def[yy_current_state];
    if (yy_current_state >= 41) {
      yy_c = yy_meta.$m.u8[yy_meta.$o + yy_c];
    }
  }
  yy_current_state = yy_nxt[yy_base[yy_current_state] + yy_c];
  yy_is_jam = +(yy_current_state === 40);
  return yy_is_jam ? 0 : yy_current_state;
}

// ifndef YY_NO_INPUT

/**
 * Immediately switch to a different input stream.
 * @param input_file A readable stream.
 * @param yyscanner The scanner object.
 * @note This function does not reset the start condition to @c INITIAL .
 */
export function GUC_yyrestart(input_file: FILE, yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  if ((yyg.yy_buffer_stack ? yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] : null) === null) {
    GUC_yyensure_buffer_stack(yyscanner);
    yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] = GUC_yy_create_buffer(yyg.yyin_r, YY_BUF_SIZE, yyscanner);
  }
  GUC_yy_init_buffer(yyg.yy_buffer_stack ? yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] : null, input_file, yyscanner);
  GUC_yy_load_buffer_state(yyscanner);
}

/**
 * Switch to a different input buffer.
 * @param new_buffer The new input buffer.
 * @param yyscanner The scanner object.
 */
export function GUC_yy_switch_to_buffer(new_buffer: yy_buffer_state, yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  // TODO. We should be able to replace this entire function body
  // with
  //   yypop_buffer_state();
  //   yypush_buffer_state(new_buffer);
  GUC_yyensure_buffer_stack(yyscanner);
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
  GUC_yy_load_buffer_state(yyscanner);
  // We don't actually know whether we did this switch during
  // EOF (yywrap()) processing, but the only time this flag
  // is looked at is after yywrap() is called, so it's safe
  // to go ahead and always set it.
  yyg.yy_did_buffer_switch_on_eof = 1;
}

export function GUC_yy_load_buffer_state(yyscanner: any): void {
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
export function GUC_yy_create_buffer(file: FILE, size: number, yyscanner: any): yy_buffer_state {
  let b: yy_buffer_state = null;
  b = new yy_buffer_state();
  if (b === null) {
    yy_fatal_error($("out of dynamic memory in yy_create_buffer()"), yyscanner);
  }
  b.yy_buf_size = size;
  // yy_ch_buf has to be 2 characters longer than the size given because
  // we need to put in 2 end-of-buffer characters.
  b.yy_ch_buf = GUC_yyalloc(b.yy_buf_size + 2, yyscanner);
  if (b.yy_ch_buf === null) {
    yy_fatal_error($("out of dynamic memory in yy_create_buffer()"), yyscanner);
  }
  b.yy_is_our_buffer = 1;
  GUC_yy_init_buffer(b, file, yyscanner);
  return b;
}

/**
 * Destroy the buffer.
 * @param b a buffer created with yy_create_buffer()
 * @param yyscanner The scanner object.
 */
export function GUC_yy_delete_buffer(b: yy_buffer_state, yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  if (b === null) {
    return;
  }
  if (b === (yyg.yy_buffer_stack ? yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] : null)) {
    // Not sure if we should pop here.
    yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] = null;
  }
  if (b.yy_is_our_buffer) {
    GUC_yyfree(b.yy_ch_buf, yyscanner);
  }
  GUC_yyfree(b, yyscanner);
}

/**
 * Initializes or reinitializes a buffer.
 * This function is sometimes called more than once on the same buffer,
 * such as during a yyrestart() or at EOF.
 */
export function GUC_yy_init_buffer(b: yy_buffer_state, file: FILE, yyscanner: any): void {
  const oerrno: number = errno;
  const yyg: yyguts_t = yyscanner;
  GUC_yy_flush_buffer(b, yyscanner);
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
export function GUC_yy_flush_buffer(b: yy_buffer_state, yyscanner: any): void {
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
    GUC_yy_load_buffer_state(yyscanner);
  }
}

/**
 * Pushes the new state onto the stack. The new state becomes
 *  the current state. This function will allocate the stack
 *  if necessary.
 *  @param new_buffer The new state.
 *  @param yyscanner The scanner object.
 */
export function GUC_yypush_buffer_state(new_buffer: yy_buffer_state, yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  if (new_buffer === null) {
    return;
  }
  GUC_yyensure_buffer_stack(yyscanner);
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
  GUC_yy_load_buffer_state(yyscanner);
  yyg.yy_did_buffer_switch_on_eof = 1;
}

/**
 * Removes and deletes the top of the stack, if present.
 *  The next element becomes the new top.
 *  @param yyscanner The scanner object.
 */
export function GUC_yypop_buffer_state(yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  if ((yyg.yy_buffer_stack ? yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] : null) === null) {
    return;
  }
  GUC_yy_delete_buffer(yyg.yy_buffer_stack ? yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] : null, yyscanner);
  yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] = null;
  if (yyg.yy_buffer_stack_top > 0) {
    --yyg.yy_buffer_stack_top;
  }
  if (yyg.yy_buffer_stack ? yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] : null) {
    GUC_yy_load_buffer_state(yyscanner);
    yyg.yy_did_buffer_switch_on_eof = 1;
  }
}

/**
 * Allocates the stack if it does not exist.
 *  Guarantees space for at least one push.
 */
export function GUC_yyensure_buffer_stack(yyscanner: any): void {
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
export function GUC_yy_scan_buffer(base: Ptr, size: number, yyscanner: any): yy_buffer_state {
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
  GUC_yy_switch_to_buffer(b, yyscanner);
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
export function GUC_yy_scan_string(yystr: Ptr, yyscanner: any): yy_buffer_state {
  return GUC_yy_scan_bytes(yystr, strlen(yystr) | 0, yyscanner);
}

/**
 * Setup the input buffer state to scan the given bytes. The next call to yylex() will
 * scan from a @e copy of @a bytes.
 * @param yybytes the byte buffer to scan
 * @param _yybytes_len the number of bytes in the buffer pointed to by @a bytes.
 * @param yyscanner The scanner object.
 * @return the newly allocated buffer state object.
 */
export function GUC_yy_scan_bytes(yybytes: Ptr, _yybytes_len: number, yyscanner: any): yy_buffer_state {
  let b: yy_buffer_state = null;
  let buf: Ptr = null;
  let n: number = 0;
  let i: number = 0;
  // Get memory for full buffer, including space for trailing EOB's.
  n = _yybytes_len + 2;
  buf = GUC_yyalloc(n, yyscanner);
  if (buf === null) {
    yy_fatal_error($("out of dynamic memory in yy_scan_bytes()"), yyscanner);
  }
  for (i = 0; i < _yybytes_len; ++i) {
    buf.$m.i8[buf.$o + i] = yybytes.$m.i8[yybytes.$o + i];
  }
  buf.$m.i8[buf.$o + _yybytes_len] = buf.$m.i8[buf.$o + (_yybytes_len + 1)] = YY_END_OF_BUFFER_CHAR;
  b = GUC_yy_scan_buffer(buf, n, yyscanner);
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
  GUC_flex_fatal(msg);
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
export function GUC_yyget_extra(yyscanner: any): any {
  const yyg: yyguts_t = yyscanner;
  return yyg.yyextra_r;
}

/**
 * Get the current line number.
 * @param yyscanner The scanner object.
 */
export function GUC_yyget_lineno(yyscanner: any): number {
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
export function GUC_yyget_column(yyscanner: any): number {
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
export function GUC_yyget_in(yyscanner: any): FILE {
  const yyg: yyguts_t = yyscanner;
  return yyg.yyin_r;
}

/**
 * Get the output stream.
 * @param yyscanner The scanner object.
 */
export function GUC_yyget_out(yyscanner: any): FILE {
  const yyg: yyguts_t = yyscanner;
  return yyg.yyout_r;
}

/**
 * Get the length of the current token.
 * @param yyscanner The scanner object.
 */
export function GUC_yyget_leng(yyscanner: any): number {
  const yyg: yyguts_t = yyscanner;
  return yyg.yyleng_r;
}

/**
 * Get the current token.
 * @param yyscanner The scanner object.
 */
export function GUC_yyget_text(yyscanner: any): Ptr {
  const yyg: yyguts_t = yyscanner;
  return yyg.yytext_r;
}

/**
 * Set the user-defined data. This data is never touched by the scanner.
 * @param user_defined The data to be associated with this scanner.
 * @param yyscanner The scanner object.
 */
export function GUC_yyset_extra(user_defined: any, yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  yyg.yyextra_r = user_defined;
}

/**
 * Set the current line number.
 * @param _line_number line number
 * @param yyscanner The scanner object.
 */
export function GUC_yyset_lineno(_line_number: number, yyscanner: any): void {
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
export function GUC_yyset_column(_column_no: number, yyscanner: any): void {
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
export function GUC_yyset_in(_in_str: FILE, yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  yyg.yyin_r = _in_str;
}

export function GUC_yyset_out(_out_str: FILE, yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  yyg.yyout_r = _out_str;
}

export function GUC_yyget_debug(yyscanner: any): number {
  const yyg: yyguts_t = yyscanner;
  return yyg.yy_flex_debug_r;
}

export function GUC_yyset_debug(_bdebug: number, yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  yyg.yy_flex_debug_r = _bdebug;
}

// Accessor methods for yylval and yylloc

// User-visible API

/**
 * yylex_init is special because it creates the scanner itself, so it is
 * the ONLY reentrant function that doesn't take the scanner as the last argument.
 * That's why we explicitly handle the declaration, instead of using our macros.
 */
export function GUC_yylex_init(ptr_yy_globals: Arr<any>): number {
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
export function GUC_yylex_init_extra(yy_user_defined: any, ptr_yy_globals: Arr<any>): number {
  const dummy_yyguts = new yyguts_t();
  GUC_yyset_extra(yy_user_defined, dummy_yyguts);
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
  GUC_yyset_extra(yy_user_defined, ptr_yy_globals[0]);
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
export function GUC_yylex_destroy(yyscanner: any): number {
  const yyg: yyguts_t = yyscanner;
  // Pop the buffer stack, destroying each element.
  while (yyg.yy_buffer_stack ? yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] : null) {
    GUC_yy_delete_buffer(yyg.yy_buffer_stack ? yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] : null, yyscanner);
    yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] = null;
    GUC_yypop_buffer_state(yyscanner);
  }
  // Destroy the stack itself.
  GUC_yyfree(yyg.yy_buffer_stack, yyscanner);
  yyg.yy_buffer_stack = null;
  // Destroy the start condition stack.
  GUC_yyfree(typed(yyg.yy_start_stack, "i32"), yyscanner);
  yyg.yy_start_stack = null;
  // Reset the globals. This is important in a non-reentrant scanner so the next time
  // yylex() is called, initialization will occur.
  yy_init_globals(yyscanner);
  // Destroy the main struct (reentrant only).
  GUC_yyfree(yyscanner, yyscanner);
  yyscanner = null;
  return 0;
}

/** Internal utility routines. */
export function GUC_yyalloc(size: number, yyscanner: any): any {
  const yyg: yyguts_t = yyscanner;
  return malloc(size);
}

export function GUC_yyrealloc(ptr: any, size: number, yyscanner: any): any {
  const yyg: yyguts_t = yyscanner;
  // The cast to (char *) in the following accommodates both
  // implementations that use char* generic pointers, and those
  // that use void* generic pointers.  It works with the latter
  // because both ANSI C and C++ allow castless assignment from
  // any pointer type to void*, and deal with argument conversions
  // as though doing an assignment.
  return realloc(ptr, size);
}

export function GUC_yyfree(ptr: any, yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  free(ptr); // see yyrealloc() for (char *) cast
}

// LCOV_EXCL_STOP

/**
 * Exported function to read and process the configuration file. The
 * parameter indicates in what context the file is being read --- either
 * postmaster startup (including standalone-backend startup) or SIGHUP.
 * All options mentioned in the configuration file are set to new values.
 * If a hard error occurs, no values will be changed.  (There can also be
 * errors that prevent just one value from being changed.)
 */
export function ProcessConfigFile(context: GucContext): void {
  let elevel: number = 0;
  let config_cxt: MemoryContextData = null;
  let caller_cxt: MemoryContextData = null;
  // Config files are processed on startup (by the postmaster only) and on
  // SIGHUP (by the postmaster and its children)
  // To avoid cluttering the log, only the postmaster bleats loudly about
  // problems with the config file.
  elevel = IsUnderPostmaster ? DEBUG2 : LOG;
  // This function is usually called within a process-lifespan memory
  // context.  To ensure that any memory leaked during GUC processing does
  // not accumulate across repeated SIGHUP cycles, do the work in a private
  // context that we can free at exit.
  config_cxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("config file processing"), 0, 8192, 8388608);
  caller_cxt = MemoryContextSwitchTo(config_cxt);
  // Read and apply the config file.  We don't need to examine the result.
  ProcessConfigFileInternal(context, true, elevel);
  // Clean up
  MemoryContextSwitchTo(caller_cxt);
  MemoryContextDelete(config_cxt);
}

/**
 * Read and parse a single configuration file.  This function recurses
 * to handle "include" directives.
 *
 * If "strict" is true, treat failure to open the config file as an error,
 * otherwise just skip the file.
 *
 * calling_file/calling_lineno identify the source of the request.
 * Pass NULL/0 if not recursing from an inclusion request.
 *
 * See ParseConfigFp for further details.  This one merely adds opening the
 * config file rather than working from a caller-supplied file descriptor,
 * and absolute-ifying the path name if necessary.
 */
export function ParseConfigFile(config_file: Ptr, strict: boolean, calling_file: Ptr, calling_lineno: number, depth: number, elevel: number, head_p: Arr<ConfigVariable>, tail_p: Arr<ConfigVariable>): boolean {
  let abs_path: Ptr = null;
  let OK: boolean = false;
  let fp: FILE = null;
  cleanup: {
    OK = true;
    // Reject file name that is all-blank (including empty), as that leads to
    // confusion --- we'd try to read the containing directory as a file.
    if (strspn(config_file, $(" \t\r\n")) === strlen(config_file)) {
      ereport(elevel, 'guc-file.l', 191, 'ParseConfigFile')?.(errcode(50856066), errmsg("empty configuration file name: \"%s\"", config_file));
      record_config_file_error($("empty configuration file name"), calling_file, calling_lineno, head_p, tail_p);
      return false;
    }
    // Reject too-deep include nesting depth.  This is just a safety check to
    // avoid dumping core due to stack overflow if an include file loops back
    // to itself.  The maximum nesting depth is pretty arbitrary.
    if (depth > CONF_FILE_MAX_DEPTH) {
      ereport(elevel, 'guc-file.l', 208, 'ParseConfigFile')?.(errcode(261), errmsg("could not open configuration file \"%s\": maximum nesting depth exceeded", config_file));
      record_config_file_error($("nesting depth exceeded"), calling_file, calling_lineno, head_p, tail_p);
      return false;
    }
    abs_path = AbsoluteConfigLocation(config_file, calling_file);
    // Reject direct recursion.  Indirect recursion is also possible, but it's
    // harder to detect and so doesn't seem worth the trouble.  (We test at
    // this step because the canonicalization done by AbsoluteConfigLocation
    // makes it more likely that a simple strcmp comparison will match.)
    if (calling_file !== null && strcmp(abs_path, calling_file) === 0) {
      ereport(elevel, 'guc-file.l', 228, 'ParseConfigFile')?.(errcode(50856066), errmsg("configuration file recursion in \"%s\"", calling_file));
      record_config_file_error($("configuration file recursion"), calling_file, calling_lineno, head_p, tail_p);
      pfree(abs_path);
      return false;
    }
    fp = AllocateFile(abs_path, $("r"));
    if (fp === null) {
      if (strict) {
        ereport(elevel, 'guc-file.l', 244, 'ParseConfigFile')?.(errcode_for_file_access(), errmsg("could not open configuration file \"%s\": %m", abs_path));
        record_config_file_error(psprintf("could not open file \"%s\"", abs_path), calling_file, calling_lineno, head_p, tail_p);
        OK = false;
      } else {
        ereport(15, 'guc-file.l', 256, 'ParseConfigFile')?.(errmsg("skipping missing configuration file \"%s\"", abs_path));
      }
      break cleanup;
    }
    OK = ParseConfigFp(fp, abs_path, depth, elevel, head_p, tail_p);
  }
  if (fp) {
    FreeFile(fp);
  }
  pfree(abs_path);
  return OK;
}

/**
 * Capture an error message in the ConfigVariable list returned by
 * config file parsing.
 */
export function record_config_file_error(errmsg: Ptr, config_file: Ptr, lineno: number, head_p: Arr<ConfigVariable>, tail_p: Arr<ConfigVariable>): void {
  let item: ConfigVariable = null;
  item = new ConfigVariable();
  item.name = null;
  item.value = null;
  item.errmsg = pstrdup(errmsg);
  item.filename = config_file ? pstrdup(config_file) : null;
  item.sourceline = lineno;
  item.ignore = true;
  item.applied = false;
  item.next = null;
  if (head_p[0] === null) {
    head_p[0] = item;
  } else {
    tail_p[0].next = item;
  }
  tail_p[0] = item;
}

/**
 * Flex fatal errors bring us here.  Stash the error message and jump back to
 * ParseConfigFp().  Assume all msg arguments point to string constants; this
 * holds for all currently known flex versions. Otherwise, we would need to
 * copy the message.
 *
 * We return "int" since this takes the place of calls to fprintf().
 */
export function GUC_flex_fatal(msg: Ptr): number {
  GUC_flex_fatal_errmsg = msg;
  siglongjmp(firstOf(GUC_flex_fatal_jmp[0]), 1);
  return 0; // keep compiler quiet
}

/**
 * Read and parse a single configuration file.  This function recurses
 * to handle "include" directives.
 *
 * Input parameters:
 * fp: file pointer from AllocateFile for the configuration file to parse
 * config_file: absolute or relative path name of the configuration file
 * depth: recursion depth (should be CONF_FILE_START_DEPTH in the outermost
 * call)
 * elevel: error logging level to use
 * Input/Output parameters:
 * head_p, tail_p: head and tail of linked list of name/value pairs
 *
 * *head_p and *tail_p must be initialized, either to NULL or valid pointers
 * to a ConfigVariable list, before calling the outer recursion level.  Any
 * name-value pairs read from the input file(s) will be appended to the list.
 * Error reports will also be appended to the list, if elevel < ERROR.
 *
 * Returns TRUE if successful, FALSE if an error occurred.  The error has
 * already been ereport'd, it is only necessary for the caller to clean up
 * its own state and release the ConfigVariable list.
 *
 * Note: if elevel >= ERROR then an error will not return control to the
 * caller, so there is no need to check the return value in that case.
 *
 * Note: this function is used to parse not only postgresql.conf, but
 * various other configuration files that use the same "name = value"
 * syntax.  Hence, do not do anything here or in the subsidiary routines
 * ParseConfigFile/ParseConfigDirectory that assumes we are processing
 * GUCs specifically.
 */
export function ParseConfigFp(fp: FILE, config_file: Ptr, depth: number, elevel: number, head_p: Arr<ConfigVariable>, tail_p: Arr<ConfigVariable>): boolean {
  let opt_name: Ptr = null;
  let opt_value: Ptr = null;
  let item: ConfigVariable = null;
  let OK: boolean = true;
  const save_ConfigFileLineno: number = ConfigFileLineno;
  const save_GUC_flex_fatal_jmp: Arr<__jmp_buf_tag[]> = GUC_flex_fatal_jmp;
  const flex_fatal_jmp = allocArray(__jmp_buf_tag, 1);
  let scanner: any = null;
  const scanner_init = [null] as Arr<any>; // non-volatile for yylex_init()
  let yyg: yyguts_t = null; // needed for yytext macro
  let lex_buffer: yy_buffer_state = null;
  let errorcount: number = 0;
  let token: number = 0;
  for (let $failed = false; ; ) {
    try {
      cleanup: {
        if ($failed) {
          // Regain control after a fatal, internal flex error.  It may have
          // corrupted parser state.  Consequently, abandon the file, but trust
          // that the state remains sane enough for yy_delete_buffer().
          elog(elevel, 'guc-file.l', 373, 'ParseConfigFp')?.("%s at file \"%s\" line %u", GUC_flex_fatal_errmsg, config_file, ConfigFileLineno);
          record_config_file_error(GUC_flex_fatal_errmsg, config_file, ConfigFileLineno | 0, head_p, tail_p);
          OK = false;
          break cleanup;
        } else {
          GUC_flex_fatal_jmp = [flex_fatal_jmp];
        }
        // Parse
        ConfigFileLineno = 1;
        errorcount = 0;
        if (GUC_yylex_init(scanner_init) !== 0) {
          elog(elevel, 'guc-file.l', 390, 'ParseConfigFp')?.("yylex_init() failed: %m");
          break cleanup;
        }
        scanner = scanner_init[0];
        yyg = scanner;
        lex_buffer = GUC_yy_create_buffer(fp, YY_BUF_SIZE, scanner);
        if (lex_buffer === null) {
          elog(elevel, 'guc-file.l', 399, 'ParseConfigFp')?.("yy_create_buffer() failed");
          break cleanup;
        }
        GUC_yy_switch_to_buffer(lex_buffer, scanner);
        // This loop iterates once per logical line
        while (token = GUC_yylex(scanner)) {
          parse_error: {
            opt_name = null;
            opt_value = null;
            if (token === GUC_EOL) {
              // empty or comment line
              continue;
            }
            // first token on line is option name
            if (token !== GUC_ID && token !== GUC_QUALIFIED_ID) {
              break parse_error;
            }
            opt_name = pstrdup(yyg.yytext_r);
            // next we have an optional equal sign; discard if present
            token = GUC_yylex(scanner);
            if (token === GUC_EQUALS) {
              token = GUC_yylex(scanner);
            }
            // now we must have the option value
            if (token !== GUC_ID && token !== GUC_STRING && token !== GUC_INTEGER && token !== GUC_REAL && token !== GUC_UNQUOTED_STRING) {
              break parse_error;
            }
            if (token === GUC_STRING) {
              // strip quotes and escapes
              opt_value = DeescapeQuotedString(yyg.yytext_r);
            } else {
              opt_value = pstrdup(yyg.yytext_r);
            }
            // now we'd like an end of line, or possibly EOF
            token = GUC_yylex(scanner);
            if (token !== GUC_EOL) {
              if (token !== 0) {
                break parse_error;
              }
              // treat EOF like \n for line numbering purposes, cf bug 4752
              ConfigFileLineno = (ConfigFileLineno + 1) >>> 0;
            }
            // OK, process the option name and value
            if (guc_name_compare(opt_name, $("include_dir")) === 0) {
              // An include_dir directive isn't a variable and should be
              // processed immediately.
              if (!ParseConfigDirectory(opt_value, config_file, (ConfigFileLineno - 1) >>> 0 | 0, depth + 1, elevel, head_p, tail_p)) {
                OK = false;
              }
              GUC_yy_switch_to_buffer(lex_buffer, scanner);
              pfree(opt_name);
              pfree(opt_value);
            } else if (guc_name_compare(opt_name, $("include_if_exists")) === 0) {
              // An include_if_exists directive isn't a variable and should be
              // processed immediately.
              if (!ParseConfigFile(opt_value, false, config_file, (ConfigFileLineno - 1) >>> 0 | 0, depth + 1, elevel, head_p, tail_p)) {
                OK = false;
              }
              GUC_yy_switch_to_buffer(lex_buffer, scanner);
              pfree(opt_name);
              pfree(opt_value);
            } else if (guc_name_compare(opt_name, $("include")) === 0) {
              // An include directive isn't a variable and should be processed
              // immediately.
              if (!ParseConfigFile(opt_value, true, config_file, (ConfigFileLineno - 1) >>> 0 | 0, depth + 1, elevel, head_p, tail_p)) {
                OK = false;
              }
              GUC_yy_switch_to_buffer(lex_buffer, scanner);
              pfree(opt_name);
              pfree(opt_value);
            } else {
              // ordinary variable, append to list
              item = new ConfigVariable();
              item.name = opt_name;
              item.value = opt_value;
              item.errmsg = null;
              item.filename = pstrdup(config_file);
              item.sourceline = (ConfigFileLineno - 1) >>> 0 | 0;
              item.ignore = false;
              item.applied = false;
              item.next = null;
              if (head_p[0] === null) {
                head_p[0] = item;
              } else {
                tail_p[0].next = item;
              }
              tail_p[0] = item;
            }
            // break out of loop if read EOF, else loop for next line
            if (token === 0) {
              break;
            }
            continue;
          }
          // release storage if we allocated any on this line
          if (opt_name) {
            pfree(opt_name);
          }
          if (opt_value) {
            pfree(opt_value);
          }
          // report the error
          if (token === GUC_EOL || token === 0) {
            ereport(elevel, 'guc-file.l', 526, 'ParseConfigFp')?.(errcode(16801924), errmsg("syntax error in file \"%s\" line %u, near end of line", config_file, (ConfigFileLineno - 1) >>> 0));
            record_config_file_error($("syntax error"), config_file, (ConfigFileLineno - 1) >>> 0 | 0, head_p, tail_p);
          } else {
            ereport(elevel, 'guc-file.l', 536, 'ParseConfigFp')?.(errcode(16801924), errmsg("syntax error in file \"%s\" line %u, near token \"%s\"", config_file, ConfigFileLineno, yyg.yytext_r));
            record_config_file_error($("syntax error"), config_file, ConfigFileLineno | 0, head_p, tail_p);
          }
          OK = false;
          errorcount++;
          // To avoid producing too much noise when fed a totally bogus file,
          // give up after 100 syntax errors per file (an arbitrary number).
          // Also, if we're only logging the errors at DEBUG level anyway, might
          // as well give up immediately.  (This prevents postmaster children
          // from bloating the logs with duplicate complaints.)
          if (errorcount >= 100 || elevel <= DEBUG1) {
            ereport(elevel, 'guc-file.l', 556, 'ParseConfigFp')?.(errcode(261), errmsg("too many syntax errors found, abandoning file \"%s\"", config_file));
            break;
          }
          // resync to next end-of-line or EOF
          while (token !== GUC_EOL && token !== 0) {
            token = GUC_yylex(scanner);
          }
          // break out of loop on EOF
          if (token === 0) {
            break;
          }
        }
      }
      if (scanner) {
        GUC_yy_delete_buffer(lex_buffer, scanner);
        GUC_yylex_destroy(scanner);
      }
      // Each recursion level must save and restore these static variables.
      ConfigFileLineno = save_ConfigFileLineno;
      GUC_flex_fatal_jmp = save_GUC_flex_fatal_jmp;
      return OK;
      return;
    } catch ($e) {
      caughtInMain($e);
      $failed = true;
    }
  }
}

/**
 * Read and parse all config files in a subdirectory in alphabetical order
 *
 * includedir is the absolute or relative path to the subdirectory to scan.
 *
 * calling_file/calling_lineno identify the source of the request.
 * Pass NULL/0 if not recursing from an inclusion request.
 *
 * See ParseConfigFp for further details.
 */
export function ParseConfigDirectory(includedir: Ptr, calling_file: Ptr, calling_lineno: number, depth: number, elevel: number, head_p: Arr<ConfigVariable>, tail_p: Arr<ConfigVariable>): boolean {
  const err_msg = [null] as Arr<Ptr>;
  let filenames: Arr<Ptr> = null;
  const num_filenames = [0];
  filenames = GetConfFilesInDir(includedir, calling_file, elevel, num_filenames, err_msg);
  if (filenames === null) {
    record_config_file_error(err_msg[0], calling_file, calling_lineno, head_p, tail_p);
    return false;
  }
  for (let i: number = 0; i < num_filenames[0]; i++) {
    if (!ParseConfigFile(filenames[i], true, calling_file, calling_lineno, depth, elevel, head_p, tail_p)) {
      return false;
    }
  }
  return true;
}

/** Free a list of ConfigVariables, including the names and the values */
export function FreeConfigVariables(list: ConfigVariable): void {
  let item: ConfigVariable = null;
  item = list;
  while (item) {
    const next: ConfigVariable = item.next;
    FreeConfigVariable(item);
    item = next;
  }
}

/** Free a single ConfigVariable */
export function FreeConfigVariable(item: ConfigVariable): void {
  if (item.name) {
    pfree(item.name);
  }
  if (item.value) {
    pfree(item.value);
  }
  if (item.errmsg) {
    pfree(item.errmsg);
  }
  if (item.filename) {
    pfree(item.filename);
  }
  pfree(item);
}

/**
 *   DeescapeQuotedString
 *
 * Strip the quotes surrounding the given string, and collapse any embedded
 * '' sequences and backslash escapes.
 *
 * The string returned is palloc'd and should eventually be pfree'd by the
 * caller.
 *
 * This is exported because it is also used by the bootstrap scanner.
 */
export function DeescapeQuotedString(s_in: Ptr): Ptr {
  let s$ = memOf(s_in), s = offOf(s_in);
  let newStr: Ptr = null;
  let len: number = 0;
  let i: number = 0;
  let j: number = 0;
  // We just Assert that there are leading and trailing quotes
  len = strlen(ptrTo(s$, s)) | 0;
  // Skip the leading quote; we'll handle the trailing quote below
  s++, len--;
  // Since len still includes trailing quote, this is enough space
  newStr = palloc(len);
  for (i = 0, j = 0; i < len; i++) {
    if (s$.i8[s + i] === 92 /* '\' */) {
      i++;
      switch (s$.i8[s + i]) {
        case 98 /* 'b' */:
          newStr.$m.i8[newStr.$o + j] = 8 /* \x8 */;
          break;
        case 102 /* 'f' */:
          newStr.$m.i8[newStr.$o + j] = 12 /* \xc */;
          break;
        case 110 /* 'n' */:
          newStr.$m.i8[newStr.$o + j] = 10 /* \xa */;
          break;
        case 114 /* 'r' */:
          newStr.$m.i8[newStr.$o + j] = 13 /* \xd */;
          break;
        case 116 /* 't' */:
          newStr.$m.i8[newStr.$o + j] = 9 /* \x9 */;
          break;
        case 48 /* '0' */:
        case 49 /* '1' */:
        case 50 /* '2' */:
        case 51 /* '3' */:
        case 52 /* '4' */:
        case 53 /* '5' */:
        case 54 /* '6' */:
        case 55 /* '7' */:
          {
            let k: number = 0;
            let octVal: number = 0;
            for (k = 0; s$.i8[s + (i + k)] >= 48 /* '0' */ && s$.i8[s + (i + k)] <= 55 /* '7' */ && k < 3; k++) {
              octVal = shl64(octVal, 3) + (s$.i8[s + (i + k)] - 48 /* '0' */);
            }
            i += k - 1;
            newStr.$m.i8[newStr.$o + j] = toInt8(octVal);
          }
          break;
        default:
          newStr.$m.i8[newStr.$o + j] = s$.i8[s + i];
          break;
      }
      // switch
    } else if (s$.i8[s + i] === 39 /* ''' */ && s$.i8[s + (i + 1)] === 39 /* ''' */) {
      // doubled quote becomes just one quote
      newStr.$m.i8[newStr.$o + j] = s$.i8[s + ++i];
    } else {
      newStr.$m.i8[newStr.$o + j] = s$.i8[s + i];
    }
    j++;
  }
  // We copied the ending quote to newStr, so replace with \0
  newStr.$m.i8[newStr.$o + --j] = 0 /* \x0 */;
  return newStr;
}

import { downcase_truncate_identifier, truncate_identifier } from '../parser/scansup.ts';
import { errcode, errmsg_internal } from '../utils/error/elog.ts';
import { appendBinaryStringInfo, appendStringInfoChar, initStringInfo } from '../../common/stringinfo.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { IDENT, K_ALTER_REPLICATION_SLOT, K_BASE_BACKUP, K_CREATE_REPLICATION_SLOT, K_DROP_REPLICATION_SLOT, K_EXPORT_SNAPSHOT, K_IDENTIFY_SYSTEM, K_LOGICAL, K_NOEXPORT_SNAPSHOT, K_PHYSICAL, K_READ_REPLICATION_SLOT, K_RESERVE_WAL, K_SHOW, K_SLOT, K_START_REPLICATION, K_TEMPORARY, K_TIMELINE, K_TIMELINE_HISTORY, K_TWO_PHASE, K_UPLOAD_MANIFEST, K_USE_SNAPSHOT, K_WAIT, RECPTR, SCONST, UCONST, YYSTYPE } from '../../include/replication/repl_gram.ts';
import { EINVAL, ENOMEM } from '../../include/system.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, View, allocator, asView, byteArray, elemAt, fillAs, memOf, newArray, numberTable, offOf, ptrTo, reallocArr, reserve, reserved, subArr, toInt8, typed } from '../../runtime/c.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { errno, set_errno, strlen, strtoul } from '../../runtime/libc.ts';
import { palloc, pfree, repalloc } from '../../runtime/memory.ts';
import { sscanf } from '../../runtime/printf.ts';
import { exit } from '../../runtime/process.ts';
import { clearerr, ferror, fread, getc, stdin, stdout } from '../../runtime/stdio.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { FILE } from '../../runtime/stdio.ts';

export const YY_BUF_SIZE = 16384;
export const xq = 2;
export const INITIAL = 0;
export const xd = 1;
export const YY_END_OF_BUFFER = 36;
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

export class replication_yy_extra_type extends Struct {
  repl_pushed_back_token: number = 0;
  litbuf: StringInfoData = new StringInfoData();
  $copy(s: any): void { this.repl_pushed_back_token = s.repl_pushed_back_token; this.litbuf.$set(s.litbuf); }
  $clear(): void { this.repl_pushed_back_token = 0; this.litbuf.$zero(); }
  static at(p: replication_yy_extra_type, i: number): replication_yy_extra_type { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["repl_pushed_back_token", 0, "i32", 0], ["litbuf", 8, "obj", 0, () => StringInfoData]];
}

/** Holds the entire state of the reentrant scanner. */
export class yyguts_t extends Struct {
  yyextra_r: replication_yy_extra_type = null;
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
  yylval_r: YYSTYPE = null;
  $copy(s: any): void { this.yyextra_r = s.yyextra_r; this.yyin_r = s.yyin_r; this.yyout_r = s.yyout_r; this.yy_buffer_stack_top = s.yy_buffer_stack_top; this.yy_buffer_stack_max = s.yy_buffer_stack_max; this.yy_buffer_stack = s.yy_buffer_stack; this.yy_hold_char = s.yy_hold_char; this.yy_n_chars = s.yy_n_chars; this.yyleng_r = s.yyleng_r; this.yy_c_buf_p = s.yy_c_buf_p; this.yy_init = s.yy_init; this.yy_start = s.yy_start; this.yy_did_buffer_switch_on_eof = s.yy_did_buffer_switch_on_eof; this.yy_start_stack_ptr = s.yy_start_stack_ptr; this.yy_start_stack_depth = s.yy_start_stack_depth; this.yy_start_stack = s.yy_start_stack; this.yy_last_accepting_state = s.yy_last_accepting_state; this.yy_last_accepting_cpos = s.yy_last_accepting_cpos; this.yylineno_r = s.yylineno_r; this.yy_flex_debug_r = s.yy_flex_debug_r; this.yytext_r = s.yytext_r; this.yy_more_flag = s.yy_more_flag; this.yy_more_len = s.yy_more_len; this.yylval_r = s.yylval_r; }
  $clear(): void { this.yyextra_r = null; this.yyin_r = null; this.yyout_r = null; this.yy_buffer_stack_top = 0; this.yy_buffer_stack_max = 0; this.yy_buffer_stack = null; this.yy_hold_char = 0; this.yy_n_chars = 0; this.yyleng_r = 0; this.yy_c_buf_p = null; this.yy_init = 0; this.yy_start = 0; this.yy_did_buffer_switch_on_eof = 0; this.yy_start_stack_ptr = 0; this.yy_start_stack_depth = 0; this.yy_start_stack = null; this.yy_last_accepting_state = 0; this.yy_last_accepting_cpos = null; this.yylineno_r = 0; this.yy_flex_debug_r = 0; this.yytext_r = null; this.yy_more_flag = 0; this.yy_more_len = 0; this.yylval_r = null; }
  static at(p: yyguts_t, i: number): yyguts_t { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 152;
  static $layout: Layout = [["yyextra_r", 0, "ptr", 0], ["yyin_r", 8, "ptr", 0], ["yyout_r", 16, "ptr", 0], ["yy_buffer_stack_top", 24, "un64", 0], ["yy_buffer_stack_max", 32, "un64", 0], ["yy_buffer_stack", 40, "ptr", 0], ["yy_hold_char", 48, "i8", 0], ["yy_n_chars", 52, "i32", 0], ["yyleng_r", 56, "i32", 0], ["yy_c_buf_p", 64, "ptr", 0], ["yy_init", 72, "i32", 0], ["yy_start", 76, "i32", 0], ["yy_did_buffer_switch_on_eof", 80, "i32", 0], ["yy_start_stack_ptr", 84, "i32", 0], ["yy_start_stack_depth", 88, "i32", 0], ["yy_start_stack", 96, "ptr", 0], ["yy_last_accepting_state", 104, "i32", 0], ["yy_last_accepting_cpos", 112, "ptr", 0], ["yylineno_r", 120, "i32", 0], ["yy_flex_debug_r", 124, "i32", 0], ["yytext_r", 128, "ptr", 0], ["yy_more_flag", 136, "i32", 0], ["yy_more_len", 140, "i32", 0], ["yylval_r", 144, "ptr", 0]];
}

// repl_scanner.l
//   a lexical scanner for the replication commands
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/replication/repl_scanner.l
// NB: include repl_gram.h only AFTER including walsender_private.h, because
// walsender_private includes headers that define XLogRecPtr.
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
export const yy_accept: Arr<number> = numberTable("i16", 286, "BFwEGuBAcOGoBBNCHBO2C8C6CkEBSDAKCKkBBcyDoBsCBDyB0BBlBuCwCBO2C4CBBuDwDBKmCoCiCkCBN-DgEBDyC0CBL2B4BBU-B6B8DBBuBwBBD6C8CBA6B8BqDsDBLiDSYgDmDa");
export const yy_ec: Ptr = byteArray([0, 1, 1, 1, 1, 1, 1, 1, 1, 2, 3, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 1, 4, 1, 5, 1, 1, 6, 1, 1, 1, 1, 1, 1, 1, 7, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 1, 1, 1, 1, 1, 1, 1, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 18, 25, 26, 27, 28, 29, 30, 31, 32, 18, 1, 1, 1, 1, 33, 1, 34, 34, 34, 34, 34, 34, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 1, 1, 1, 1, 1, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18], 256);
export const yy_meta: Ptr = byteArray([0, 1, 1, 1, 2, 3, 4, 5, 6, 6, 6, 6, 6, 6, 6, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 6], 35);
export const yy_base: Arr<number> = numberTable("i16", 293, "BB0pCCKCVAimCI8lCAmmCIwD2CEU0iCE-iCsBEqBEsDE2BiBqG4oC2oCsoCq-B-J8Ko9BCK69BMQUIMCUKwBSEcEIakBIKqOoqCmqCoqCmqCoQFAmBSoCMiKsKEICIEYOUIFCIEYScK0BeEoyBC6xBMkBIgBS0vBuvBgBScJAEQKUFAJCCMcWcUJCCUCgBOUOcQENAFAklB-kBICIEMYSEIUYRA-CkDQogBigBFEQCMJACMIwBIa4b2aoa2boCJAFCMIFAQEO8BwT6TYuBE4BYwR6RYFBMGMJAFBM8O2OcSEwBaUQEQMCJAFBUOEUcQwICuJsBEUoHiHFDsGiGQEsFmFgFyEGSwBQakBIcU2C8CIMQDAKIgJ6FYIQZA-gC");
export const yy_def: Arr<number> = numberTable("i16", 293, "A0jBujB0jBAEAGBDMEAmiBBBoiBBHESYWAcOAEmiBoiBmiBoiBBOESYWcKB6GikB0jBBE");
export const yy_nxt: Arr<number> = numberTable("i16", 629, "AgBFBKQOUFFAECAIGMKQFCekBiBBAC8BBBFACQBG4eBAyeCYoC4budkBmB0dBAqeEoe2eOQIGBCUIE4dAqfA4C0cucO4EiFqB8B8cmd-BEM4eqbsbidkdBA2ckB0bubQE8aA2aOobAibUwaA-ZgaBCmaEO0ayZIESOUIwZBAyYG8YiZEgZ2Y4YBD-XgYqYQSwYAmXoXBCiYkYBAuXDA4XAqXsX-WgXA6V8VyWC4WiXkXqWOcIWMkWmWoWyVIsVAiVCoVAuVYGgVmUoUqUsU6U8UBA2Ta0UuTwTBA6T8TuUwUiUkUBA-TgUAyTgBGESsTAmSWGYwS-RgSiTkTqSsSBA2RMsRAmRakSAyRQkRA6QI0QuRkBuB8RA-QI4QiQCoQBFuQwQBB-OgP-PgQ6PQsP2PRAW4B4NuOiBY8OyOIWkPA-NGEkOBF6NoB0MA2M4MqNsNBA6L8LiNkNyNoBsMmNGwBgM-MQKYkMmMoMAqLKYSMoLuLwLiLkLBC6KQsK2K4KBB6JSwKAyK0KAmKUKI4JuJEsJmJakKiJI8I-IQwI2IE0ImICsIBC2H4HA-HgIyH0HBB6GOsHAiIkIA6HoBawHAqGWCgBoG-GgH2G4GAiGKQgG2F4FBA6F8FBDuFIoFyF0FyE0EqFMIKkFqECK8EmEoEAiEFAI0DBE2D4DuDwDqDsDBBiDkD-CgDAuCwCyBiBOoDmCoC6C8CyCQEKcK8BmBCYiB4BAiBkBegBBDacWYBEOICMC2fBDIBDUAE8e6eA0CocmcBBIBAgc-bAgcBB2e4emfsDGkc2e4eufAGA-C4iBBf");
export const yy_chk: Arr<number> = numberTable("i16", 629, "AEBfgBAEAMAEBFIEQMEqBQM8hB6gBOQSGEgG6GEsB2BEBFMQEMEcAWwBuBCwFyF8B2B8B-BoBAyCwDCImCwCCMyC0BcWQEQEPAwBWSUMECIQGwBqBaEKsCuBIESOUIgBFAIGMSEUKUEICIEOYiBQSkBICIFCyB4BEIuBDAgCKmBwBiBwBEOcyBC8BmCwBWOcIWMsBuB0BeIgBIWCkBSegBGYFAGMekBEIGekBFCWcuB0BmBsBICqB0BIuBgBGESkBIGWGYUCIqBwBWcICKNADAasBIiBQJAGJAiBkBuB0BEaIYDAMFAJACIEyB8CiBIEOU2BsBmBUkByBUQW4BLAmBdASIWoBIKGEUIFEqBsBICGQiBoBICFAqBwBiCsB0BuCK0BY2BQKYUWcMLAgBaMUagBOUFCWQMWcFAMTAgBEmBgCE2BUKIcSEICasBKNAOQMSEJAGMFBIGEISYKQFBCOYI2BgCE6BoBaoBQOaCkBQqBkBaoBESKQUKUCIagBFBIEqBIcmB0BSoB-BMIKoBOCKkBOgBEeFAQMIFDyB8BqBsCmCsBEIM2B0BuBkCUmCsBCuBSsCiBsBiCoC-BUIOkBKgBKCYiBgBISYSoBOUGDAWiBoBuBOaSC-C6B4IIC2JsKMBDEBDEAEmNoNAEyN0NBBEBAiQkQAqSiFaC-GDAOGqBCuBDCojBBgB");

// The intent behind this definition is that it'll catch
// any uses of REJECT which flex missed.

/** Avoid exit() on fatal scanner errors (a bit ugly -- see yy_fatal_error) */
export function fprintf_to_ereport(fmt: Ptr, msg: Ptr): void {
  throw ereport(21, 'repl_scanner.l', 38, 'fprintf_to_ereport')(errmsg_internal("%s", msg));
}

// Pushed-back token (we only handle one)

// Work area for collecting literals

// LCOV_EXCL_START

// Exclusive states:
//  <xd> delimited identifiers (double-quoted identifiers)
//  <xq> standard single-quoted strings

// Extended quote
// xqdouble implements embedded quote, ''''

// Double quote
// Allows embedded spaces and other special characters into identifiers.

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
export function replication_yylex(yylval_param: YYSTYPE, yyscanner: any): number {
  let $tmp: Ptr;
  let yy_current_state: number = 0;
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
      replication_yyensure_buffer_stack(yyscanner);
      yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] = replication_yy_create_buffer(yyg.yyin_r, YY_BUF_SIZE, yyscanner);
    }
    replication_yy_load_buffer_state(yyscanner);
  }
  {
    // This code is inserted at the start of replication_yylex()
    // If we have a pushed-back token, return that.
    if (yyg.yyextra_r.repl_pushed_back_token) {
      const result: number = yyg.yyextra_r.repl_pushed_back_token;
      yyg.yyextra_r.repl_pushed_back_token = 0;
      return result;
    }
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
            if (yy_current_state >= 286) {
              yy_c = yy_meta.$m.u8[yy_meta.$o + yy_c];
            }
          }
          yy_current_state = yy_nxt[yy_base[yy_current_state] + yy_c];
          ++yy_cp;
        } while (yy_current_state !== 285);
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
                {
                  return K_BASE_BACKUP;
                }
                break;
              case 2:
                {
                  return K_IDENTIFY_SYSTEM;
                }
                break;
              case 3:
                {
                  return K_READ_REPLICATION_SLOT;
                }
                break;
              case 4:
                {
                  return K_SHOW;
                }
                break;
              case 5:
                {
                  return K_TIMELINE;
                }
                break;
              case 6:
                {
                  return K_START_REPLICATION;
                }
                break;
              case 7:
                {
                  return K_CREATE_REPLICATION_SLOT;
                }
                break;
              case 8:
                {
                  return K_DROP_REPLICATION_SLOT;
                }
                break;
              case 9:
                {
                  return K_ALTER_REPLICATION_SLOT;
                }
                break;
              case 10:
                {
                  return K_TIMELINE_HISTORY;
                }
                break;
              case 11:
                {
                  return K_PHYSICAL;
                }
                break;
              case 12:
                {
                  return K_RESERVE_WAL;
                }
                break;
              case 13:
                {
                  return K_LOGICAL;
                }
                break;
              case 14:
                {
                  return K_SLOT;
                }
                break;
              case 15:
                {
                  return K_TEMPORARY;
                }
                break;
              case 16:
                {
                  return K_TWO_PHASE;
                }
                break;
              case 17:
                {
                  return K_EXPORT_SNAPSHOT;
                }
                break;
              case 18:
                {
                  return K_NOEXPORT_SNAPSHOT;
                }
                break;
              case 19:
                {
                  return K_USE_SNAPSHOT;
                }
                break;
              case 20:
                {
                  return K_WAIT;
                }
                break;
              case 21:
                {
                  return K_UPLOAD_MANIFEST;
                }
                break;
              case 22:
                // rule 22 can match eol
                // do nothing
                break;
              case 23:
                {
                  yyg.yylval_r.uintval = strtoul(yyg.yytext_r, null, 10) >>> 0;
                  return UCONST;
                }
                break;
              case 24:
                {
                  const hi = [0];
                  const lo = [0];
                  if (sscanf(yyg.yytext_r, "%X/%08X", hi, lo) !== 2) {
                    replication_yyerror(null, yyscanner, $("invalid streaming start location"));
                  }
                  yyg.yylval_r.recptr = Number(BigInt.asUintN(64, BigInt(hi[0]) << 32n) | BigInt(lo[0]));
                  return RECPTR;
                }
                break;
              case 25:
                {
                  yyg.yy_start = 5;
                  startlit(yyscanner);
                }
                break;
              case 26:
                {
                  {
                    const yyless_macro_arg: number = 1;
                    yy_cp$.i8[yy_cp] = yyg.yy_hold_char;
                    yyg.yy_c_buf_p = (yy_cp$ = memOf($tmp = yy_bp.$add(yyless_macro_arg)), yy_cp = offOf($tmp), $tmp);
                    yyg.yytext_r = yy_bp;
                    yyg.yyleng_r = yy_cp - yy_bp.$o | 0;
                    yyg.yy_hold_char = yy_cp$.i8[yy_cp];
                    yy_cp$.i8[yy_cp] = 0 /* \x0 */;
                    yyg.yy_c_buf_p = ptrTo(yy_cp$, yy_cp);
                  }
                  yyg.yy_start = 1;
                  yyg.yylval_r.str = litbufdup(yyscanner);
                  return SCONST;
                }
                break;
              case 27:
                {
                  addlitchar(39 /* ''' */, yyscanner);
                }
                break;
              case 28:
                {
                  // rule 28 can match eol
                  addlit(yyg.yytext_r, yyg.yyleng_r, yyscanner);
                }
                break;
              case 29:
                {
                  yyg.yy_start = 3;
                  startlit(yyscanner);
                }
                break;
              case 30:
                {
                  let len: number = 0;
                  {
                    const yyless_macro_arg: number = 1;
                    yy_cp$.i8[yy_cp] = yyg.yy_hold_char;
                    yyg.yy_c_buf_p = (yy_cp$ = memOf($tmp = yy_bp.$add(yyless_macro_arg)), yy_cp = offOf($tmp), $tmp);
                    yyg.yytext_r = yy_bp;
                    yyg.yyleng_r = yy_cp - yy_bp.$o | 0;
                    yyg.yy_hold_char = yy_cp$.i8[yy_cp];
                    yy_cp$.i8[yy_cp] = 0 /* \x0 */;
                    yyg.yy_c_buf_p = ptrTo(yy_cp$, yy_cp);
                  }
                  yyg.yy_start = 1;
                  yyg.yylval_r.str = litbufdup(yyscanner);
                  len = strlen(yyg.yylval_r.str) | 0;
                  truncate_identifier(yyg.yylval_r.str, len, true);
                  return IDENT;
                }
                break;
              case 31:
                {
                  addlitchar(34 /* '"' */, yyscanner);
                }
                break;
              case 32:
                {
                  // rule 32 can match eol
                  addlit(yyg.yytext_r, yyg.yyleng_r, yyscanner);
                }
                break;
              case 33:
                {
                  const len: number = strlen(yyg.yytext_r) | 0;
                  yyg.yylval_r.str = downcase_truncate_identifier(yyg.yytext_r, len, true);
                  return IDENT;
                }
                break;
              case 34:
                {
                  // Any char not recognized above is returned as itself
                  return yyg.yytext_r.$i8(0);
                }
                break;
              case 39:
              case 38:
                {
                  replication_yyerror(null, yyscanner, $("unterminated quoted string"));
                }
                break;
              case 37:
                {
                  return 0;
                }
                break;
              case 35:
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
                            yy_act = 36 + Math.trunc((yyg.yy_start - 1) / 2) + 1;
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
        b.yy_ch_buf = replication_yyrealloc(b.yy_ch_buf, b.yy_buf_size + 2, yyscanner);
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
      replication_yyrestart(yyg.yyin_r, yyscanner);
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
    yyg.yy_buffer_stack[yyg.yy_buffer_stack_top].yy_ch_buf = replication_yyrealloc(yyg.yy_buffer_stack[yyg.yy_buffer_stack_top].yy_ch_buf, new_size, yyscanner);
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
      if (yy_current_state >= 286) {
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
    if (yy_current_state >= 286) {
      yy_c = yy_meta.$m.u8[yy_meta.$o + yy_c];
    }
  }
  yy_current_state = yy_nxt[yy_base[yy_current_state] + yy_c];
  yy_is_jam = +(yy_current_state === 285);
  return yy_is_jam ? 0 : yy_current_state;
}

// ifndef YY_NO_INPUT

/**
 * Immediately switch to a different input stream.
 * @param input_file A readable stream.
 * @param yyscanner The scanner object.
 * @note This function does not reset the start condition to @c INITIAL .
 */
export function replication_yyrestart(input_file: FILE, yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  if ((yyg.yy_buffer_stack ? yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] : null) === null) {
    replication_yyensure_buffer_stack(yyscanner);
    yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] = replication_yy_create_buffer(yyg.yyin_r, YY_BUF_SIZE, yyscanner);
  }
  replication_yy_init_buffer(yyg.yy_buffer_stack ? yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] : null, input_file, yyscanner);
  replication_yy_load_buffer_state(yyscanner);
}

/**
 * Switch to a different input buffer.
 * @param new_buffer The new input buffer.
 * @param yyscanner The scanner object.
 */
export function replication_yy_switch_to_buffer(new_buffer: yy_buffer_state, yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  // TODO. We should be able to replace this entire function body
  // with
  //   yypop_buffer_state();
  //   yypush_buffer_state(new_buffer);
  replication_yyensure_buffer_stack(yyscanner);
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
  replication_yy_load_buffer_state(yyscanner);
  // We don't actually know whether we did this switch during
  // EOF (yywrap()) processing, but the only time this flag
  // is looked at is after yywrap() is called, so it's safe
  // to go ahead and always set it.
  yyg.yy_did_buffer_switch_on_eof = 1;
}

export function replication_yy_load_buffer_state(yyscanner: any): void {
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
export function replication_yy_create_buffer(file: FILE, size: number, yyscanner: any): yy_buffer_state {
  let b: yy_buffer_state = null;
  b = new yy_buffer_state();
  if (b === null) {
    yy_fatal_error($("out of dynamic memory in yy_create_buffer()"), yyscanner);
  }
  b.yy_buf_size = size;
  // yy_ch_buf has to be 2 characters longer than the size given because
  // we need to put in 2 end-of-buffer characters.
  b.yy_ch_buf = replication_yyalloc(b.yy_buf_size + 2, yyscanner);
  if (b.yy_ch_buf === null) {
    yy_fatal_error($("out of dynamic memory in yy_create_buffer()"), yyscanner);
  }
  b.yy_is_our_buffer = 1;
  replication_yy_init_buffer(b, file, yyscanner);
  return b;
}

/**
 * Destroy the buffer.
 * @param b a buffer created with yy_create_buffer()
 * @param yyscanner The scanner object.
 */
export function replication_yy_delete_buffer(b: yy_buffer_state, yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  if (b === null) {
    return;
  }
  if (b === (yyg.yy_buffer_stack ? yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] : null)) {
    // Not sure if we should pop here.
    yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] = null;
  }
  if (b.yy_is_our_buffer) {
    replication_yyfree(b.yy_ch_buf, yyscanner);
  }
  replication_yyfree(b, yyscanner);
}

/**
 * Initializes or reinitializes a buffer.
 * This function is sometimes called more than once on the same buffer,
 * such as during a yyrestart() or at EOF.
 */
export function replication_yy_init_buffer(b: yy_buffer_state, file: FILE, yyscanner: any): void {
  const oerrno: number = errno;
  const yyg: yyguts_t = yyscanner;
  replication_yy_flush_buffer(b, yyscanner);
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
export function replication_yy_flush_buffer(b: yy_buffer_state, yyscanner: any): void {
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
    replication_yy_load_buffer_state(yyscanner);
  }
}

/**
 * Pushes the new state onto the stack. The new state becomes
 *  the current state. This function will allocate the stack
 *  if necessary.
 *  @param new_buffer The new state.
 *  @param yyscanner The scanner object.
 */
export function replication_yypush_buffer_state(new_buffer: yy_buffer_state, yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  if (new_buffer === null) {
    return;
  }
  replication_yyensure_buffer_stack(yyscanner);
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
  replication_yy_load_buffer_state(yyscanner);
  yyg.yy_did_buffer_switch_on_eof = 1;
}

/**
 * Removes and deletes the top of the stack, if present.
 *  The next element becomes the new top.
 *  @param yyscanner The scanner object.
 */
export function replication_yypop_buffer_state(yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  if ((yyg.yy_buffer_stack ? yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] : null) === null) {
    return;
  }
  replication_yy_delete_buffer(yyg.yy_buffer_stack ? yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] : null, yyscanner);
  yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] = null;
  if (yyg.yy_buffer_stack_top > 0) {
    --yyg.yy_buffer_stack_top;
  }
  if (yyg.yy_buffer_stack ? yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] : null) {
    replication_yy_load_buffer_state(yyscanner);
    yyg.yy_did_buffer_switch_on_eof = 1;
  }
}

/**
 * Allocates the stack if it does not exist.
 *  Guarantees space for at least one push.
 */
export function replication_yyensure_buffer_stack(yyscanner: any): void {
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
export function replication_yy_scan_buffer(base: Ptr, size: number, yyscanner: any): yy_buffer_state {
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
  replication_yy_switch_to_buffer(b, yyscanner);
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
export function replication_yy_scan_string(yystr: Ptr, yyscanner: any): yy_buffer_state {
  return replication_yy_scan_bytes(yystr, strlen(yystr) | 0, yyscanner);
}

/**
 * Setup the input buffer state to scan the given bytes. The next call to yylex() will
 * scan from a @e copy of @a bytes.
 * @param yybytes the byte buffer to scan
 * @param _yybytes_len the number of bytes in the buffer pointed to by @a bytes.
 * @param yyscanner The scanner object.
 * @return the newly allocated buffer state object.
 */
export function replication_yy_scan_bytes(yybytes: Ptr, _yybytes_len: number, yyscanner: any): yy_buffer_state {
  let b: yy_buffer_state = null;
  let buf: Ptr = null;
  let n: number = 0;
  let i: number = 0;
  // Get memory for full buffer, including space for trailing EOB's.
  n = _yybytes_len + 2;
  buf = replication_yyalloc(n, yyscanner);
  if (buf === null) {
    yy_fatal_error($("out of dynamic memory in yy_scan_bytes()"), yyscanner);
  }
  for (i = 0; i < _yybytes_len; ++i) {
    buf.$m.i8[buf.$o + i] = yybytes.$m.i8[yybytes.$o + i];
  }
  buf.$m.i8[buf.$o + _yybytes_len] = buf.$m.i8[buf.$o + (_yybytes_len + 1)] = YY_END_OF_BUFFER_CHAR;
  b = replication_yy_scan_buffer(buf, n, yyscanner);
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
export function replication_yyget_extra(yyscanner: any): replication_yy_extra_type {
  const yyg: yyguts_t = yyscanner;
  return yyg.yyextra_r;
}

/**
 * Get the current line number.
 * @param yyscanner The scanner object.
 */
export function replication_yyget_lineno(yyscanner: any): number {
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
export function replication_yyget_column(yyscanner: any): number {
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
export function replication_yyget_in(yyscanner: any): FILE {
  const yyg: yyguts_t = yyscanner;
  return yyg.yyin_r;
}

/**
 * Get the output stream.
 * @param yyscanner The scanner object.
 */
export function replication_yyget_out(yyscanner: any): FILE {
  const yyg: yyguts_t = yyscanner;
  return yyg.yyout_r;
}

/**
 * Get the length of the current token.
 * @param yyscanner The scanner object.
 */
export function replication_yyget_leng(yyscanner: any): number {
  const yyg: yyguts_t = yyscanner;
  return yyg.yyleng_r;
}

/**
 * Get the current token.
 * @param yyscanner The scanner object.
 */
export function replication_yyget_text(yyscanner: any): Ptr {
  const yyg: yyguts_t = yyscanner;
  return yyg.yytext_r;
}

/**
 * Set the user-defined data. This data is never touched by the scanner.
 * @param user_defined The data to be associated with this scanner.
 * @param yyscanner The scanner object.
 */
export function replication_yyset_extra(user_defined: replication_yy_extra_type, yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  yyg.yyextra_r = user_defined;
}

/**
 * Set the current line number.
 * @param _line_number line number
 * @param yyscanner The scanner object.
 */
export function replication_yyset_lineno(_line_number: number, yyscanner: any): void {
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
export function replication_yyset_column(_column_no: number, yyscanner: any): void {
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
export function replication_yyset_in(_in_str: FILE, yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  yyg.yyin_r = _in_str;
}

export function replication_yyset_out(_out_str: FILE, yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  yyg.yyout_r = _out_str;
}

export function replication_yyget_debug(yyscanner: any): number {
  const yyg: yyguts_t = yyscanner;
  return yyg.yy_flex_debug_r;
}

export function replication_yyset_debug(_bdebug: number, yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  yyg.yy_flex_debug_r = _bdebug;
}

/** Accessor methods for yylval and yylloc */
export function replication_yyget_lval(yyscanner: any): YYSTYPE {
  const yyg: yyguts_t = yyscanner;
  return yyg.yylval_r;
}

export function replication_yyset_lval(yylval_param: YYSTYPE, yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  yyg.yylval_r = yylval_param;
}

// User-visible API

/**
 * yylex_init is special because it creates the scanner itself, so it is
 * the ONLY reentrant function that doesn't take the scanner as the last argument.
 * That's why we explicitly handle the declaration, instead of using our macros.
 */
export function replication_yylex_init(ptr_yy_globals: Arr<any>): number {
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
export function replication_yylex_init_extra(yy_user_defined: replication_yy_extra_type, ptr_yy_globals: Arr<any>): number {
  const dummy_yyguts = new yyguts_t();
  replication_yyset_extra(yy_user_defined, dummy_yyguts);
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
  replication_yyset_extra(yy_user_defined, ptr_yy_globals[0]);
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
export function replication_yylex_destroy(yyscanner: any): number {
  const yyg: yyguts_t = yyscanner;
  // Pop the buffer stack, destroying each element.
  while (yyg.yy_buffer_stack ? yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] : null) {
    replication_yy_delete_buffer(yyg.yy_buffer_stack ? yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] : null, yyscanner);
    yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] = null;
    replication_yypop_buffer_state(yyscanner);
  }
  // Destroy the stack itself.
  replication_yyfree(yyg.yy_buffer_stack, yyscanner);
  yyg.yy_buffer_stack = null;
  // Destroy the start condition stack.
  replication_yyfree(typed(yyg.yy_start_stack, "i32"), yyscanner);
  yyg.yy_start_stack = null;
  // Reset the globals. This is important in a non-reentrant scanner so the next time
  // yylex() is called, initialization will occur.
  yy_init_globals(yyscanner);
  // Destroy the main struct (reentrant only).
  replication_yyfree(yyscanner, yyscanner);
  yyscanner = null;
  return 0;
}

// Internal utility routines.

// LCOV_EXCL_STOP

/** see scan.l */
export function startlit(yyscanner: any): void {
  initStringInfo(yyscanner.yyextra_r.litbuf);
}

export function litbufdup(yyscanner: any): Ptr {
  return yyscanner.yyextra_r.litbuf.data;
}

export function addlit(ytext: Ptr, yleng: number, yyscanner: any): void {
  appendBinaryStringInfo(yyscanner.yyextra_r.litbuf, ytext, yleng);
}

export function addlitchar(ychar: number, yyscanner: any): void {
  appendStringInfoChar(yyscanner.yyextra_r.litbuf, toInt8(ychar));
}

/**
 * (The first argument is enforced by Bison to match the first argument of
 * yyparse(), but it is not used here.)
 */
export function replication_yyerror(replication_parse_result_p: Arr<Node>, yyscanner: any, message: Ptr): never {
  throw ereport(21, 'repl_scanner.l', 267, 'replication_yyerror')(errcode(16801924), errmsg_internal("%s", message));
}

export function replication_scanner_init(str: Ptr, yyscannerp: Arr<any>): void {
  let yyscanner: any = null;
  const yyext: replication_yy_extra_type = new replication_yy_extra_type();
  if (replication_yylex_init(yyscannerp) !== 0) {
    throw elog(21, 'repl_scanner.l', 279, 'replication_scanner_init')("yylex_init() failed: %m");
  }
  yyscanner = yyscannerp[0];
  replication_yyset_extra(yyext, yyscanner);
  replication_yy_scan_string(str, yyscanner);
}

export function replication_scanner_finish(yyscanner: any): void {
  pfree(yyscanner.yyextra_r);
  replication_yylex_destroy(yyscanner);
}

/**
 * Check to see if the first token of a command is a WalSender keyword.
 *
 * To keep repl_scanner.l minimal, we don't ask it to know every construct
 * that the core lexer knows.  Therefore, we daren't lex more than the
 * first token of a general SQL command.  That will usually look like an
 * IDENT token here, although some other cases are possible.
 */
export function replication_scanner_is_replication_command(yyscanner: any): boolean {
  const dummy = new YYSTYPE();
  const first_token: number = replication_yylex(dummy, yyscanner);
  switch (first_token) {
    case K_IDENTIFY_SYSTEM:
    case K_BASE_BACKUP:
    case K_START_REPLICATION:
    case K_CREATE_REPLICATION_SLOT:
    case K_DROP_REPLICATION_SLOT:
    case K_ALTER_REPLICATION_SLOT:
    case K_READ_REPLICATION_SLOT:
    case K_TIMELINE_HISTORY:
    case K_UPLOAD_MANIFEST:
    case K_SHOW:
      // Yes; push back the first token so we can parse later.
      yyscanner.yyextra_r.repl_pushed_back_token = first_token;
      return true;
    default:
      // Nope; we don't bother to push back the token.
      return false;
  }
}

/**
 * Interface functions to make flex use palloc() instead of malloc().
 * It'd be better to make these static, but flex insists otherwise.
 */
export function replication_yyalloc(size: number, yyscanner: any): any {
  return palloc(size);
}

export function replication_yyrealloc(ptr: any, size: number, yyscanner: any): any {
  if (ptr) {
    return repalloc(ptr, size);
  } else {
    return palloc(size);
  }
}

export function replication_yyfree(ptr: any, yyscanner: any): void {
  if (ptr) {
    pfree(ptr);
  }
}

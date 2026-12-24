import { downcase_truncate_identifier, truncate_identifier } from './scansup.ts';
import { pg_strtoint32_safe } from '../utils/adt/numutils.ts';
import { errcode, errhint, errmsg, errmsg_internal, error_context_stack, errposition, geterrcode, set_error_context_stack } from '../utils/error/elog.ts';
import { pg_get_client_encoding, pg_mbstrlen_with_len, pg_unicode_to_server, pg_verifymbstr } from '../utils/mb/mbutils.ts';
import { pstrdup } from '../utils/mmgr/mcxt.ts';
import { ScanKeywordLookup } from '../../common/kwlookup.ts';
import { GetScanKeyword } from '../../include/common/kwlookup.inline.ts';
import { PG_KOI8U, _PG_LAST_ENCODING_ } from '../../include/mb/pg_wchar.ts';
import { is_utf16_surrogate_first, is_utf16_surrogate_second, is_valid_unicode_codepoint, surrogate_pair_to_codepoint } from '../../include/mb/pg_wchar.inline.ts';
import { ErrorSaveContext } from '../../include/nodes/miscnodes.ts';
import { T_ErrorSaveContext } from '../../include/nodes/nodes.ts';
import { ABORT_P, ABSENT, ABSOLUTE_P, ACCESS, ACTION, ADD_P, ADMIN, AFTER, AGGREGATE, ALL, ALSO, ALTER, ALWAYS, ANALYSE, ANALYZE, AND, ANY, ARRAY, AS, ASC, ASENSITIVE, ASSERTION, ASSIGNMENT, ASYMMETRIC, AT, ATOMIC, ATTACH, ATTRIBUTE, AUTHORIZATION, BACKWARD, BCONST, BEFORE, BEGIN_P, BETWEEN, BIGINT, BINARY, BIT, BOOLEAN_P, BOTH, BREADTH, BY, CACHE, CALL, CALLED, CASCADE, CASCADED, CASE, CAST, CATALOG_P, CHAIN, CHARACTER, CHARACTERISTICS, CHAR_P, CHECK, CHECKPOINT, CLASS, CLOSE, CLUSTER, COALESCE, COLLATE, COLLATION, COLON_EQUALS, COLUMN, COLUMNS, COMMENT, COMMENTS, COMMIT, COMMITTED, COMPRESSION, CONCURRENTLY, CONDITIONAL, CONFIGURATION, CONFLICT, CONNECTION, CONSTRAINT, CONSTRAINTS, CONTENT_P, CONTINUE_P, CONVERSION_P, COPY, COST, CREATE, CROSS, CSV, CUBE, CURRENT_CATALOG, CURRENT_DATE, CURRENT_P, CURRENT_ROLE, CURRENT_SCHEMA, CURRENT_TIME, CURRENT_TIMESTAMP, CURRENT_USER, CURSOR, CYCLE, DATABASE, DATA_P, DAY_P, DEALLOCATE, DEC, DECIMAL_P, DECLARE, DEFAULT, DEFAULTS, DEFERRABLE, DEFERRED, DEFINER, DELETE_P, DELIMITER, DELIMITERS, DEPENDS, DEPTH, DESC, DETACH, DICTIONARY, DISABLE_P, DISCARD, DISTINCT, DO, DOCUMENT_P, DOMAIN_P, DOT_DOT, DOUBLE_P, DROP, EACH, ELSE, EMPTY_P, ENABLE_P, ENCODING, ENCRYPTED, END_P, ENFORCED, ENUM_P, EQUALS_GREATER, ERROR_P, ESCAPE, EVENT, EXCEPT, EXCLUDE, EXCLUDING, EXCLUSIVE, EXECUTE, EXISTS, EXPLAIN, EXPRESSION, EXTENSION, EXTERNAL, EXTRACT, FALSE_P, FAMILY, FCONST, FETCH, FILTER, FINALIZE, FIRST_P, FLOAT_P, FOLLOWING, FOR, FORCE, FOREIGN, FORMAT, FORWARD, FREEZE, FROM, FULL, FUNCTION, FUNCTIONS, GENERATED, GLOBAL, GRANT, GRANTED, GREATER_EQUALS, GREATEST, GROUPING, GROUPS, GROUP_P, HANDLER, HAVING, HEADER_P, HOLD, HOUR_P, ICONST, IDENT, IDENTITY_P, IF_P, IGNORE_P, ILIKE, IMMEDIATE, IMMUTABLE, IMPLICIT_P, IMPORT_P, INCLUDE, INCLUDING, INCREMENT, INDENT, INDEX, INDEXES, INHERIT, INHERITS, INITIALLY, INLINE_P, INNER_P, INOUT, INPUT_P, INSENSITIVE, INSERT, INSTEAD, INTEGER, INTERSECT, INTERVAL, INTO, INT_P, INVOKER, IN_P, IS, ISNULL, ISOLATION, JOIN, JSON, JSON_ARRAY, JSON_ARRAYAGG, JSON_EXISTS, JSON_OBJECT, JSON_OBJECTAGG, JSON_QUERY, JSON_SCALAR, JSON_SERIALIZE, JSON_TABLE, JSON_VALUE, KEEP, KEY, KEYS, LABEL, LANGUAGE, LARGE_P, LAST_P, LATERAL_P, LEADING, LEAKPROOF, LEAST, LEFT, LESS_EQUALS, LEVEL, LIKE, LIMIT, LISTEN, LOAD, LOCAL, LOCALTIME, LOCALTIMESTAMP, LOCATION, LOCKED, LOCK_P, LOGGED, LSN_P, MAPPING, MATCH, MATCHED, MATERIALIZED, MAXVALUE, MERGE, MERGE_ACTION, METHOD, MINUTE_P, MINVALUE, MODE, MONTH_P, MOVE, NAMES, NAME_P, NATIONAL, NATURAL, NCHAR, NESTED, NEW, NEXT, NFC, NFD, NFKC, NFKD, NO, NONE, NORMALIZE, NORMALIZED, NOT, NOTHING, NOTIFY, NOTNULL, NOT_EQUALS, NOWAIT, NULLIF, NULLS_P, NULL_P, NUMERIC, OBJECTS_P, OBJECT_P, OF, OFF, OFFSET, OIDS, OLD, OMIT, ON, ONLY, OPERATOR, OPTION, OPTIONS, OR, ORDER, ORDINALITY, OTHERS, OUTER_P, OUT_P, OVER, OVERLAPS, OVERLAY, OVERRIDING, OWNED, OWNER, Op, PARALLEL, PARAM, PARAMETER, PARSER, PARTIAL, PARTITION, PASSING, PASSWORD, PATH, PERIOD, PLACING, PLAN, PLANS, POLICY, POSITION, PRECEDING, PRECISION, PREPARE, PREPARED, PRESERVE, PRIMARY, PRIOR, PRIVILEGES, PROCEDURAL, PROCEDURE, PROCEDURES, PROGRAM, PUBLICATION, QUOTE, QUOTES, RANGE, READ, REAL, REASSIGN, RECURSIVE, REFERENCES, REFERENCING, REFRESH, REF_P, REINDEX, RELATIVE_P, RELEASE, RENAME, REPACK, REPEATABLE, REPLACE, REPLICA, RESET, RESPECT_P, RESTART, RESTRICT, RETURN, RETURNING, RETURNS, REVOKE, RIGHT, ROLE, ROLLBACK, ROLLUP, ROUTINE, ROUTINES, ROW, ROWS, RULE, SAVEPOINT, SCALAR, SCHEMA, SCHEMAS, SCONST, SCROLL, SEARCH, SECOND_P, SECURITY, SELECT, SEQUENCE, SEQUENCES, SERIALIZABLE, SERVER, SESSION, SESSION_USER, SET, SETOF, SETS, SHARE, SHOW, SIMILAR, SIMPLE, SKIP, SMALLINT, SNAPSHOT, SOME, SOURCE, SQL_P, STABLE, STANDALONE_P, START, STATEMENT, STATISTICS, STDIN, STDOUT, STORAGE, STORED, STRICT_P, STRING_P, STRIP_P, SUBSCRIPTION, SUBSTRING, SUPPORT, SYMMETRIC, SYSID, SYSTEM_P, SYSTEM_USER, TABLE, TABLES, TABLESAMPLE, TABLESPACE, TARGET, TEMP, TEMPLATE, TEMPORARY, TEXT_P, THEN, TIES, TIME, TIMESTAMP, TO, TRAILING, TRANSACTION, TRANSFORM, TREAT, TRIGGER, TRIM, TRUE_P, TRUNCATE, TRUSTED, TYPECAST, TYPES_P, TYPE_P, UESCAPE, UIDENT, UNBOUNDED, UNCOMMITTED, UNCONDITIONAL, UNENCRYPTED, UNION, UNIQUE, UNKNOWN, UNLISTEN, UNLOGGED, UNTIL, UPDATE, USCONST, USER, USING, VACUUM, VALID, VALIDATE, VALIDATOR, VALUES, VALUE_P, VARCHAR, VARIADIC, VARYING, VERBOSE, VERSION_P, VIEW, VIEWS, VIRTUAL, VOLATILE, WAIT, WHEN, WHERE, WHITESPACE_P, WINDOW, WITH, WITHIN, WITHOUT, WORK, WRAPPER, WRITE, XCONST, XMLATTRIBUTES, XMLCONCAT, XMLELEMENT, XMLEXISTS, XMLFOREST, XMLNAMESPACES, XMLPARSE, XMLPI, XMLROOT, XMLSERIALIZE, XMLTABLE, XML_P, YEAR_P, YES_P, ZONE } from '../../include/parser/gram.ts';
import { BACKSLASH_QUOTE_OFF, BACKSLASH_QUOTE_SAFE_ENCODING } from '../../include/parser/parser.ts';
import { ScannerCallbackState } from '../../include/parser/scanner.ts';
import { NAMEDATALEN } from '../../include/pg_config_manual.ts';
import { pg_nextpower2_32 } from '../../include/port/pg_bitutils.inline.ts';
import { EINVAL, ENOMEM } from '../../include/system.ts';
import { ERRCODE_QUERY_CANCELED } from '../../include/utils/errcodes.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, View, allocator, asView, elemAt, fillAs, memOf, memcpy, newArray, newBytes, numberTable, offOf, ptrTo, reallocArr, reserve, reserved, structTable, subArr, toInt8, typed } from '../../runtime/c.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { errno, set_errno, strchr, strcmp, strlen, strstr, strtoul } from '../../runtime/libc.ts';
import { palloc, pfree, repalloc } from '../../runtime/memory.ts';
import { exit } from '../../runtime/process.ts';
import { clearerr, ferror, fread, getc, stdin, stdout } from '../../runtime/stdio.ts';
import type { ScanKeywordList } from '../../include/common/kwlookup.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { core_YYSTYPE, core_yy_extra_type } from '../../include/parser/scanner.ts';
import type { FILE } from '../../runtime/stdio.ts';

export const YY_BUF_SIZE = 16384;
export const xc = 2;
export const INITIAL = 0;
export const xb = 1;
export const xh = 4;
export const xq = 5;
export const xe = 7;
export const xus = 10;
export const xqs = 6;
export const xeu = 11;
export const xdolq = 8;
export const xd = 3;
export const xui = 9;
export const YY_END_OF_BUFFER = 74;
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
  yyextra_r: core_yy_extra_type = null;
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
  yylval_r: core_YYSTYPE = null;
  yylloc_r: Arr<number> = null;
  $copy(s: any): void { this.yyextra_r = s.yyextra_r; this.yyin_r = s.yyin_r; this.yyout_r = s.yyout_r; this.yy_buffer_stack_top = s.yy_buffer_stack_top; this.yy_buffer_stack_max = s.yy_buffer_stack_max; this.yy_buffer_stack = s.yy_buffer_stack; this.yy_hold_char = s.yy_hold_char; this.yy_n_chars = s.yy_n_chars; this.yyleng_r = s.yyleng_r; this.yy_c_buf_p = s.yy_c_buf_p; this.yy_init = s.yy_init; this.yy_start = s.yy_start; this.yy_did_buffer_switch_on_eof = s.yy_did_buffer_switch_on_eof; this.yy_start_stack_ptr = s.yy_start_stack_ptr; this.yy_start_stack_depth = s.yy_start_stack_depth; this.yy_start_stack = s.yy_start_stack; this.yy_last_accepting_state = s.yy_last_accepting_state; this.yy_last_accepting_cpos = s.yy_last_accepting_cpos; this.yylineno_r = s.yylineno_r; this.yy_flex_debug_r = s.yy_flex_debug_r; this.yytext_r = s.yytext_r; this.yy_more_flag = s.yy_more_flag; this.yy_more_len = s.yy_more_len; this.yylval_r = s.yylval_r; this.yylloc_r = s.yylloc_r; }
  $clear(): void { this.yyextra_r = null; this.yyin_r = null; this.yyout_r = null; this.yy_buffer_stack_top = 0; this.yy_buffer_stack_max = 0; this.yy_buffer_stack = null; this.yy_hold_char = 0; this.yy_n_chars = 0; this.yyleng_r = 0; this.yy_c_buf_p = null; this.yy_init = 0; this.yy_start = 0; this.yy_did_buffer_switch_on_eof = 0; this.yy_start_stack_ptr = 0; this.yy_start_stack_depth = 0; this.yy_start_stack = null; this.yy_last_accepting_state = null; this.yy_last_accepting_cpos = null; this.yylineno_r = 0; this.yy_flex_debug_r = 0; this.yytext_r = null; this.yy_more_flag = 0; this.yy_more_len = 0; this.yylval_r = null; this.yylloc_r = null; }
  static at(p: yyguts_t, i: number): yyguts_t { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 160;
  static $layout: Layout = [["yyextra_r", 0, "ptr", 0], ["yyin_r", 8, "ptr", 0], ["yyout_r", 16, "ptr", 0], ["yy_buffer_stack_top", 24, "un64", 0], ["yy_buffer_stack_max", 32, "un64", 0], ["yy_buffer_stack", 40, "ptr", 0], ["yy_hold_char", 48, "i8", 0], ["yy_n_chars", 52, "i32", 0], ["yyleng_r", 56, "i32", 0], ["yy_c_buf_p", 64, "ptr", 0], ["yy_init", 72, "i32", 0], ["yy_start", 76, "i32", 0], ["yy_did_buffer_switch_on_eof", 80, "i32", 0], ["yy_start_stack_ptr", 84, "i32", 0], ["yy_start_stack_depth", 88, "i32", 0], ["yy_start_stack", 96, "ptr", 0], ["yy_last_accepting_state", 104, "ptr", 0], ["yy_last_accepting_cpos", 112, "ptr", 0], ["yylineno_r", 120, "i32", 0], ["yy_flex_debug_r", 124, "i32", 0], ["yytext_r", 128, "ptr", 0], ["yy_more_flag", 136, "i32", 0], ["yy_more_len", 140, "i32", 0], ["yylval_r", 144, "ptr", 0], ["yylloc_r", 152, "ptr", 0]];
}

// scan.l
//   lexical scanner for PostgreSQL
//
// NOTE NOTE NOTE:
//
// The rules in this file must be kept in sync with src/fe_utils/psqlscan.l
// and src/interfaces/ecpg/preproc/pgc.l!
//
// The rules are designed so that the scanner never has to backtrack,
// in the sense that there is always a rule that can match the input
// consumed so far (the rule action may internally throw back some input
// with yyless(), however).  As explained in the flex manual, this makes
// for a useful speed increase --- several percent faster when measuring
// raw parsing (Flex + Bison).  The extra complexity is mostly in the rules
// for handling float numbers and continued string literals.  If you change
// the lexical rules, verify that you haven't broken the no-backtrack
// property by running flex with the "-b" option and checking that the
// resulting "lex.backup" file says that no backing up is needed.  (As of
// Postgres 9.2, this check is made automatically by the Makefile.)
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/parser/scan.l
// only needed for GUC variables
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
export const yy_transition: yy_trans_info = structTable(yy_trans_info, 37182, { yy_verify: "BCF-H-fAF-H-fAF-H-fAF-H-fAF-H-fAF-H-fAF-H-fAF-H-fAF-H-fAF-H-fAF-H-fAF-H-fAF-H-fAF-H-fAF-H-fAF-H-fAF-H-fAF-H-fAF-H-fAF-H-fAF-H-fAF-H-fAF-H-fAF-H-fBJkBFCOFCyBBKgE-DBBgE-DAkEiEsEqE0EE2EBAoFEqF0FyF8F6FBJwHFC2CemEAoFU6FAkEiEsE8CyCE8CyHAoFEqF0FyF8Fe6EBAoEmE4L6GkH-L0FyFwHFC-HBQwPuP4P2PBE4L2LgM-LBCwEuEBIgGFHsIuP4P2PBBkIFXSyKBA8L6LkMFXSyOBBgQF9D6fBfkEiEsECME2EA8EMEmBwBmBwBmBEQmFAoFEQGyF8F6FwHFCqCyFBA0FyFwHFCmC2FgGFHiHBD4L2LgM-LBF4L2LgM-LBNwPuP4P2PBEkEsLiLsLiLE2EBAoFEqF0FyF8F6FBJwHFC-HBK4F2FgGFHiHBB4L2LgM6DFXmLwPuP4P6D6LkMFXmPBCgQF9D6fBsB4F2FgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBfkEiEsEqE0EE2EBAoFEmBwBmBwBmBE2EBAoFEqF0FyF8F6FwHFC-HBDwHFC-HBP4L2LgM-LBF4L2LgM-LBAkEiEsEqE0EE2EBAoFEqF0F8JyJ8J2PBFwPuP4PmIFC-HBAwEuEBIgGFHiHBB4L2LgM6DFXmLwPuP4P6D6LkMFXmPBCgQF9D6fBiBwEuEA8E6EBFgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEA8E6EBFgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEA8E6EBFgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuE4E2EBGgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEA8E6EBFgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fAFkB2EgFF2G-fAFnBiFsFFB2FgGFuG-fAFnBiFsFFB2FgGFuG-fAFfiEsEF7G-fAFkB2EgFF2G-fAFkB2EgFF2G-fBHkBFCOFCyBBKgE-DBBgE6CFCyB8EYyFBB0FyFBHgE-DBD8E6EBC0FyFAFkB2EgFFxBqL0LFhF-fAFkB2EgFFxBqL0LFhF-fAF-H-fAFhBqE0EF5G-fAFhBqE0EF5G-fBJkBFCyBBPgE-DwEuEBZkIFXmLBB8L6LkMFXmPBCgQF9D6fBfkEiEsEqE0EE2EBAoFEmBwBmBwBmBE2EBAoFEqF0FyF8F6FwHFC-HBDwHFC-HBP4L2LgM-LBF4L2LgM-LBNwPuP4P2PBFwPuP4P2JFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fAFHiBsBEuB4BFwH-fBuBgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBfkEiEsEqE0EE2EBAoFEqF0FyF8F6FBJwHFC-HBK4F2FgGFHiHBB4L2LgM6DFXmLwPuP4P6D6LkMFXmPBCgQF9D6fBsB4F2FgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBDsFqF0FyFAgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBfkEiEsEqE0EE2EBAoFEmBwBmBwBmBE2EBAoFEqF0FyF8F6FwHFC-HBDwHFC-HBP4L2LgM-LBF4L2LgM-LBAkEiEsEqE0EE2EBAoFEqF0F8JyJ8J2PBFwPuP4PmIFC-HBFkEiEsEqE0EE2EBAoFEqF0FyF8F6FBD4L2LgM-LBAwHFC-HBQwPuP4P2PBE4L2LgM-LBCwEuEBIgGFHsIuP4P2PBBkIFXmLBB8L6LkMFXmPBCgQF9D6fAFkB2EgFF2G-fAFnBiFsFFB2FgGFuG-fBfkEiEsEqE0EE2EBAoFEqF0FyF8F6FBJwHFC-HBa4L2LgM-LBYwPuP4P2PAFfiEsEF7G-fAFkB2EgFF2G-fAFkB2EgFF2G-fBHkBFCOFCyBBKgE-DBBgE6CFCyB8EYyFBB0FyFBHgE-DBD8E6EBC0FyFAF-H-fAFkB2EgFFxBqL0LFhF-fBuBgGFFaFHiHBEkIFD2CFHiHBEkIFD2IBAkMFD2MBDgGFHiHkMFDyEFD2IBXkMFD2MAFhBqE0EF5G-fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBuBgGFHiHBEkIFD2CFHiHBEkIFD2IBAkMFD2MBMwEuEkMFD2MBBgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fAFHiBsBEuB4BFwH-fAFHiBsBEuB4BFwH-fBuBgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBDsFqF0FyFAgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBfkEiEsEqE0EE2EBAoFEqF0FyF8F6FBJwHFC-HBMgGFHiHBB4L2LgM6DFXmLwPuP4P6D6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBsBwEuEgGFHiBFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBG4F2FgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBfkEiEsEqE0EE2EBAoFEqF0FyF8F6FBJwHFC-HBa4L2LgM-LBYwPuP4P2PAF-H-fAF-H-fAF-H-fAF-H-fBuBgGFFaFHiHBEkIFD2CFHiHBEkIFD2IBAkMFD2MBDgGFHiHkMFDyEFD2IBXkMFD2MBCwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBuBgGFHiHBEkIFD2CFHiHBEkIFD2IBAkMFD2MBMwEuEkMFD2MBBgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBuBgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBuBgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBDsFqF0FyFAgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fAF-H-fAF-H-fBHkBFCyBBPgE-DBD8E6EBC0FyFAF-H-fAF-H-fBuBgGFHiHBEkIFD2CFHiHBEkIFD2IBAkMFD2MBDgGFHiHkMFDyEFD2CFHiHBEkIFD2IBAkMFD2MBMwEuEkMFD2MBBgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBDsFqF0FyFAgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBuBgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fAF-H-fBuBgGFHiHBEkIFD2CFHiHBEkIFD2IBAkMFD2MBDgGFHiHkMFDyEFD2CFHiHBEkIFD2IBAkMFD2MBMwEuEkMFD2MBBgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBuBgGFHiHBEkIFD2CFHiHBEkIFD2IBAkMFD2MBMwEuEkMFD2MBBgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBiBwEuEBIgGFHiHBEkIFXmLBB8L6LkMFXmPBCgQF9D6fBuBgGFHiHBEkIFD2CFHiHBEkIFD2IBAkMFD2MBDgGFHiHkMFDyEFD2CFHiHBEkIFD2IBAkMFD2MBOkMFD2MBBgGFHiHBEkIFD2CFHiHBEkIFD2IBAkMFD2MBOkMFD2MB3EkgB-fCB7H", yy_nxt: "A4nwE2nwEwnwEuh4DBFIUSBAGBPIcS0FoIkgBqoBqDIAwrBAurB8sBsC8IgEkgBBG67CKs8DsBsI-iEAgnEkgBigBAogCmgCBFsgDqgDBDwgEugEA0gFygFAiqE-CgDwrB0-C-mEgnEkgBigBAogCmgCBFsgDqgDBDwgEugEA0gFygFAitEkGiGkGiGktEB9DitE-lYonvEuh4DBFIUSBAGBPIcS0FoIkgBqoBqDIAwrBAurB8sBsC8IgEkgBBG67CKs8DsBsI-iEAgnEkgBigBAogCmgCBFsgDqgDBDwgEugEA0gFygFAiqE-CgDwrB0-C-mEgnEkgBigBAogCmgCBFsgDqgDBDwgEugEA0gFygFAitEkGiGkGiGktEB9DitEukX4luEyztDBjBmqKoqKB2GiygBwltEyztDBjBmqKoqKB2GizfwmsEqzsDBdogBmgBogBmgBogBAmgBBAiqLsqMmgBogBmgBypL0pLBJogBBCmgBBaogBmgBogBmgBBYogBmgBogBmgBB_DizfomrEqzsDBdogBmgBogBmgBogBAmgBBAiqLsqMmgBogBmgBypL0pLBJogBBCmgBBaogBmgBogBmgBBYogBmgBogBmgBB_D6yegmqE6yqDBeupNwpNB7Gizf4lpE6yqDBeupNwpNB7G2xeskoEyypDBjBmrOorOB2G2xekknEyypDBjBmrOorOB2GyydglmEqyoDBjB6nP8nPB2Gyyd4klEqyoDBjB6nP8nPB2GiwcoikE-53DBF8nQUSA0DurQBP8nQ6nQBJIGBwGmoMgijE-53DBF8nQUSA0DurQBP8nQ6nQBJIGBwGmqLgkiEyonDBGogBmgBBZ2wQ4wQBxBwgCugCBhFq7a4jhEyonDBGogBmgBBZ2wQ4wQBxBwgCugCBhFi7ZwjgE6nkDBGogBmgBBWwgCugCB5Gy7boj_D6nkDBGogBmgBBWwgCugCB5Gq7agj-D6yqDBemmNomNB7GiwT4i9D6yqDBemmNomNB7G6vSwi8DqyoDBjB6nP8nPB2GiwToi7DqyoDBjB6nP8nPB2G6vSgi6D633DBGQOBuCwFuFBhFiqC4h5D633DBGQOBuCwFuFBhF6gBw43Dqh4Dkh4Du83Do83D-g4DEwg4D653D053Dqg4Dk6VBCSBC63Vk93Di43D833Du-3D0Gw33Di83D873D693DY483Du93Dk6Vq5Vo83D-83DAw5Vu0Vs33DmjhDi5Wk5Wi5Wk5WAqyW003Dq73Dk5WAi5Wk5Wi5Wk5Wi3Wo43D633D033D233Dw33D253DgCs33Dm03Dg03Di53Dk5WsBqBBAytVGioB403Dy5wCiylB6oBk03DmjhDi0Wk0WynW0nWAqnW2MAk0WAi0Wk0Wi0Wk0W2qVqpBBAgoB-nBk5WywV0wVi5Wo1qBm1qBk0WBCirWkq3Diz3DBBkDov3Dqu3Dku3Dqs3Dks3Dms3Dgs3D2r3Dwr3Dqw3Dkw3Dix3Dk5Wi5Wk5Wq3W0u3D6u3D0u3Diw3DBAk0Wi0Wk0Wi0WBCgBeBIk3WBH-Ci0Wk0Wi0WBBo3XBXktXqkvBBAo3Xm3Xo3XBXgwXmnvBBBo3XB9DywXss2Dut2Dot2Dqx2Dkx2Duy2DAckx2D-x2D0Ggr2Dix2D8w2Dis2D8r2Dyu2Dsu2D6w2DoCou2Dqu2Dku2D-t2D4t2Dus2Dos2Dur2Dor2D6o2D0o2Din2D8m2DmjhD2rV4rV-mVgnVA6mVkp2D2n2DwlVAqBsBqBsBqBAqqV8B0q2DiihDA2pVo1X61XsqVqqV4rVBCogUqopBgn2Dyq2DgkhC-jhCsqVBC-sW0iB4zYBH-vYkk2D-k2D4k2Dyk2Dsk2Dy7gD2rV4rV2rVBA0G4_1Dqm2DBAsqVqqVsqVqqVBN4rV2rV4rV2rVBCkHo71DmjhDoLmLoLmLAi_UBAgrZ6rEi_Uk_Ui_Uk_Ui_UBJk_UBCi_UBKgrZ-qZkraBHiraBBk_Ui_Uk_UksGkgBigBAogCmgCBGsgDqgDBFwgEugEAmrbk_Ui_Uk_U4sL6rgBorbkgBigBAogCmgCBGsgDqgDBFwgEugEAmrbBCorbB9Dikbk70Dmi1DBqB8qY6qYgrZBH-qZBEkraBBogCmgCBSiraBB4rf2rfkraBBogCmgCBSiraBCkraB9Dukaw7zDii0DBG0Gk6zD2g0DBS86S66S86S66S86SA66SBA86SAqBsBqBsBqBAu5SBAw5SAu5Sw5Su5Sw5Su5S86S8wMsBmyMA66SBDw5SA06My6MAu5S0G4xzDq4zDBM86S66S86S66SBFw5Su5Sw5Su5S8IwrzDmjhDixSkxSixSkxSAixSBAkxSAixSkxS4J2J4J66SBFw5Su5Sw5SqI0_My_MBAixSBAg1f-0fBIg1fBH-0fBBkxSixSkxS8jNBX-0fkxSixSkxS8jN-0fg1fBX-0fBCg1fB9DisfsryDm0yDBgB80e60eA68E88EBF80eBH60eBE80eBX60eBB80e60e80eBX60eBC80eB9D-reorxDi0xDBgB40d20dAm8Fo8FBF40dBH20dBE40dBX20dBB40d20d40dBX20dBC40dB9D6rdkrwD-zwDBgB00cy0cAi8Gk8GBF00cBHy0cBE00cBXy0cBB00cy0c00cBXy0cBC00cB9D2rcgrvD6zvDBgBw0bu0b6-G8-GBGw0bBHu0bBEw0bBXu0bBBw0bu0bw0bBXu0bBCw0bB9Dyrb8quD2zuDBgBs0aq0aA2-H4-HBFs0aBHq0aBEs0aBXq0aBBs0aq0as0aBXq0aBCs0aB9DizasytDm_yCBjBq0as0aB2G2za4ysD--xCBmBq0as0aBBq0as0aBuG2zawyrD--xCBmBi0Zk0ZBBi0Zk0ZBuG2uZwtqD2uwCBeikakkaB7G-iawxpDuuvCBjBikakkaB2Guha4voDmuuCBjBikakkaB2G6ha8vnDiynDBAoCovnDuxnDBAkkaUSAUsCBCinaBGoCosnDuunDAkkaikaBBkna-CBCika2-OMs-OBBu-Ow-OBHkkaikaBD2hP4hPBCuhPokP8lnDmksCBjBqkbskbBxBqkbskbBhFyhb0lmDmksCBjBikakkaBxBikakkaBhFmgaoklD2v2DBsB4rrBBF2rrBBa4srB2srBBc0vrByvrBAs0rBq0rBBlEgsRwjkDquqCBgBu5Zw5ZB5Gi1ZojjDquqCBgBm5Yo5YB5Gy0Y4iiDmniDgniDiniDBeioUkoUBZo5YBXm5YBBo5Ym5Yo5YBXm5YBCo5YB9DuyYwghDmnhDBGwGs_gD6lhDBdqBsBqBsBqBAsBBAqBAsBqBsBqBsBBJqBBCsBBK8Gk1gD-7gDBLqBsBqBsBBYqBsBqBsBBOo4YBXm4YBBo4Ym4Yo4YBXm4YBCo4YB9Di0Y43_C67_CBgBm2Xo2XBIo4YBHm4YBEo4YBXm4YBBo4Ym4Yo4YBXm4YBCo4YB9Di4Y07-CujmCBGm4Yo4YAm4Yo4YBQogBmgBogBmgBogBAmgBBAogBAmgBogBmgBogBmgBBJogBBCmgBBaogBmgBogBmgBBYogBmgBogBmgBB_DmwYwz9Cu79CBsBw4ZBHu4ZBE04aBBkgBigBBSy4aBB84c64c04aBBkgBigBBSy4aBC04aB9Dq4ak78Cq78CBbgIsv8Cu-_B64c84c64c84cA64cBA84cA64c84c64c84c64cBJ84cBC64cBKy3Z03Z84cBH64cBB84c64c84cqkDBBkgBigBBSu0Z84c64c84cqkDu0Zw0ZBBkgBigBBSu0ZBCw0ZB9DqtZkw7Cm37CBqBigBkgBBPkgBBBogCmgCBSigBBB4gG2gGkgBBBogCmgCBSigBBCkgBB9DyX0u6Ci36CBgB44b24bBI44bBH24bBE44bBX24bBB44b24b44bBX24bBC44bB9D6wbkv5C-25CBgB04ay4aBI44bAigBBFy4aBE04aBXy4aBB84c64c04aBXy4aBC04aB9Diwasu4C624CBgBw4Zu4ZBD84c64c84c64cAk6cBHi6cBEw4ZBXu4ZBBw4Zu4Zw4ZBXu4ZBCw4ZB9D2wZgv3C223CBgBs4Yq4YBIk6cBF2hEAq4YBEs4YBXq4YBBo6dm6ds4YBXq4YBCs4YB9D2wYgv2Cy22CBgBo4Xm4XBIo6dBHm6dBEo6dBD-hGBRm4XBBs6eq6eo6dBD-hGBRm4XBCo4XB9D2vXgu1Cu21CBgBk4Wi4WBIs6eBHq6eBEk4WBXi4WBBk4Wi4Wk4WBXi4WBCk4WB9D-xWow0Cq20CBGsG0u0C-00CBS6wM8wM6wM8wM6wMA8wMBA6wMAqBsBqBsBqBAoyMBAmyMAoyMmyMoyMmyMoyM6wMBC8wMBDmyMBCoyMgG0m0Cys0CBM6wM8wM6wM8wMBFmyMoyMmyMoyMBAy6M06My6M06My6MA8gNsh0Cyn0Cy6MA06My6M4J2J4J8wMBFmyMoyMmyMqIBC06MBFy_M0_My_M0_My_MA0_MBAy_MA0_My_M0_My_M0_MBDy6M06My6M06MBAy_MBCwoNw2zCq_zCBOy6M06My6M06MBEy_M0_My_M0_MBYy_M0_My_M0_MBgGoBg-yCm_yCB9HUs-xC--xCB9HMs-wC2-wCBd4ib2ib4ib2ib4ibA2ibBA4ibA2ib4ib2ib4ib2ibBJ4ibBC2ibBa4ib2ib4ib2ibBY4ib2ib4ibq9aspwC2uwCB9HkBstvCuuvCB9H0C0ruCmuuCB9HoC4rtC-ttCBAoCkrtCqttCBBUSAUsCBC-CBGoCkotCqqtCBEgD-CBD6ipBMwipBBByipB0ipBBO6lpB8lpBBCylpB8npBoitC2r0BBFogB6ha8haA6ha0hZBPogBmgBBJwgCugCBwG-1YwhsCmksCB9H0DsgrC-jrCBDsD0_qC-irCBSsD48qCigrCBNg5ZBP-4ZAwD83qCq7qCBAg5ZBN-4ZBEg5ZBD-4ZBAg5ZBD-4ZBDg5ZBH-4Zg5ZBJ-4ZBXg5ZBDy0ZgqqCquqCB9HwE0ppCiupCBgBqhtBshtBBI40YBH20YBE40YBX20YBB40Y20Y40YBX20YBC40YB9DqxY0qoC-toCBSsD4noCiroCBV40YBH20YBE40YBN2tY48nC2joCBC40YBD20YBA40YBD20YBM40Y20Y40YBD20YBB40YBH20YBE40YBX20YBB40Y20Y40YBX20YBC40YB9DywYw_mCyjnCBgBuuwBwuwBB4GEsjmCujmCB9HEkjlCujmCBGogBmgBAogBmgBBQogBmgBogBmgBogBAmgBBAogBAmgBogBmgBogBmgBBJogBBCmgBBaogBmgBogBmgBBYogBmgBogBmgBB_DooBg7jC-ikCB9BkgBBBkgBigBBSigBBBsgDqgDkgBBBkgBigBBSigBBCkgBB9DuXo6iC6ijCBgBg0U-zUBIg0UBH-zUBEg0UBX-zUBBg0U-zUg0UBX-zUBCg0UB9DqrUk6hC2iiCBgB8zT6zTBD4kG2kG4kG2kGAg0UBH-zUBE8zTBX6zTBB8zT6zT8zTBX6zTBC8zTB9DmrTg6gCyihCBgB4zS2zSBIg0UBH-zUBE4zSBX2zSBB4zS2zS4zSBX2zSBC4zSB9DuzSoigCuigCBbgIw2_Bu-_BBsBgwUBH-vUBEqkDBBkgBigBBSskDBBkwViwVqkDBBkgBigBBSskDBCqkDB9D8sD81-Bq--BB8HwH429Bm-9BBgBigBkgBBKigBBFkgBBEigBBXkgBBBgwU-vUigBBXkgBBCigBB9DgoBo28Bi-8BBgBmgCogCBIigBAigBBFogCBEmgCBXogCBBmgCogCmgCBXogCBCmgCB9D0oC017B-97BBFoIw07B287BBgByhD0hD8vTBH8eBH2uUBE8uVBX6uVBBgvW-uW8uVBX6uVBC8uVB9DunVo16By86BBgB2hE4hEBQ2hEA4hEBE2hEBX4hEBBgvW-uW2hEBX4hEBC2hEB9DwpE405Bu85BBgB6hF8hFBIigBBF2hEA8hFBE6hFBX8hFBB6hF8hF6hFBX8hFBC6hFB9DkpFk14Bq84BBgB-hGgiGBf-hGBRgiGBB8uV6uVBE-hGBRgiGBC-hGB9D0pG003Bm83BBgBiiHkiHBIigBBHkgBBEigBBD-hGBRkiHBBiiHkiHigBBD-hGBRkiHBCiiHB9DopHg12Bi82BBgBmiIoiIBGm7lBo7lBBP4uUBBkgBigBBS2uUBBgvW-uW4uUBBkgBigBBS2uUBC4uUB9DquU071B-71BB7DoC4p1B-sfBFpgBAmgBAogBugCBPogBmgBBJsmCqmCBwG28Vwp0B2r0BBFogB6ha8haA6ha0hZBPogBmgBBJwgCugCBwGoCopzB2r0BBFogB6ha8haA6ha0hZBPogBmgBBJwgCugCBwGwiBgpyB2r0BBFogB6ha8haA6ha0hZBPogBmgBBJslYqlYBwGkkCsnxB-qxBBDsD0mxB-pxBBSsD4jxBinxBBNy_kCBFwj7CBH6jWA4D0-wBqixBBA8jWBN6jWBE8jWBD6jWBA8jWBD6jWBDullCBHwllC8jWBDqp7CBDgqlC80wBq5wBBVullCBDwllCBCi2lCk2lCB4GsD81vBm5vBBSsDgzvBq2vBBV46UBH26UBE46UBN2zUgovB-uvBBC46UBD26UBA46UBD26UBO46UBD26UBxG0IomuB6uuBB8HoIwmtB2utBBgBigBkgBBIw6SBHu6SBE06TBXy6TBB46U26U06TBXy6TBC06TB9DyyT0msByusBBgBmgCogCBZ46UBBkgBigBBS26UBBg7W-6W46UBBkgBigBBS26UBC46UB9D2yUwmrBuurBB9Bq0XBBkgBigBBSs0XBBkgBigBq0XBBkgBigBBSs0XBCq0XB9Dg9X4lqBquqBBgBugEwgEBI86VBH66VBEugEBXwgEBBugEwgEugEBXwgEBCugEB9DgpE4lpBmupBBgBiwVkwVBI-vUAigBBFkwVBEiwVBXkwVBBiwVkwViwVBXkwVBCiwVB9Ds4V8loBiuoBBsB46UBH26UBE86VBX66VBBg7W-6W86VBX66VBC86VB9DyyV4lnB-tnBBgBqwXswXBZkgBBXigBBBogCmgCkgBBXigBBCkgBB9DyXslmB6tmBBgB86V66VBI86VBH66VBE86VBX66VBB86V66V86VBX66VBC86VB9DqyVollB2tlBBgB46U26UBI86VBH66VBE46UBX26UBB46U26U46UBX26UBC46UB9DmyUklkBytkBBgB2wa4waBI-uWBF2hEA4waBE2waBX4waBB2wa4wa2waBX4waBC2waB9Do5agljButjBBgB6wb8wbBI6uVBH8uVBE6uVBD-hGBR8wbBB6wb8wb6uVBD-hGBR8wbBC6wbB9Ds5b8kiBqtiBBgB-wcgxcBI-wcBHgxcBE-wcBXgxcBB-wcgxc-wcBXgxcBC-wcB9Dw5c4khBmthBBgBixdkxdBD2wa4wa2wa4waAuvaBHwvaBEixdBXkxdBBixdkxdixdBXkxdBCixdB9D05d0kgBitgBBgBmxeoxeBI-uWBHgvWBEmxeBXoxeBBmxeoxemxeBXoxeBCmxeB9Dwze4qf-sfBFpgBAmgBAogBugCBPogBmgBBJsmCqmCBwGoCwqe-sfBFpgBAmgBAogBugCBPogBmgBBJsmCqmCBwGwiBoqdusdBF69vBBC89vBBP69vB89vBBD2j5C4j5CBCuj5C4l5Cskd-sfBFpgBAmgBAogBugCBPogBmgBBJo6Qm6QBwG0oCkkc2r0BBFogB6ha8haA6ha0hZBPogBmgBBJslYqlYBwG4oY4ibimbBSsD8_amjbBV0zNBHyzNAsDk7au-aBA0zNBNyzNAsDo4ay7aBA0zNBDyzNBA0zNBDyzNBD0zNBHyzN0zNBTqrNgsam0aBC0zNBDyzNBA0zNBDyzNBMy6T06T0zNBDyzNBSkgBBXigBBBogCmgCkgBBXigBBCkgBB9DuXwrZi0ZBgBwzMuzMBIwzMBHuzMBEwzMBXuzMBBwzMuzMwzMBXuzMBCwzMB9D6qMsrY-zYBgBszLqzLBIwzMBHuzMBEszLBXqzLBBszLqzLszLBXqzLBCszLB9D2qLorX6zXBgB-6Wg7WBI-6WBHg7WBE-6WBXg7WBB-6Wg7W-6WBXg7WBC-6WB9D0jXkrW2zWBgBi7Xk7XBDmqlBoqlBmqlBoqlBA-6WBHg7WBEi7XBXk7XBBi7Xk7Xi7XBXk7XBCi7XB9D4jYgrVyzVBgBm7Yo7YBI-6WBHg7WBEm7YBXo7YBBm7Yo7Ym7YBXo7YBCm7YB9DojZwrUuzUBgBq7Zs7ZBZqgDBBkgBigBBSsgDBBkzJizJqgDBBkgBigBBSsgDBCqgDB9D0oDkrTqzTB9BkgBBXigBBBogCmgCkgBBXigBBCkgBB9DqXwqSmzSBgBgzI-yIBIgzIBH-yIBEgzIBX-yIBBgzI-yIgzIBX-yIBCgzIB9DmqIsqRizRBgB8yH6yHBIgzIBH-yIBE8yHBX6yHBB8yH6yH8yHBX6yHBC8yHB9DqqHwqQ-yQB8HoI0qP6yPBgBigBkgBBZ8yHBX6yHBBgzI-yI8yHBX6yHBC8yHB9DywHwwO-sfBFpgBAmgBAogBugCBPogBmgBBJo6Qm6QBwG09QkvNuyNBSsDosNyvNBV4yHBH2yHAsDwnN6qNBA4yHBD2qwDBHg4oDAsD0kN-nNBA-3oDBDg4oDBA4yHBD2yHBDguHBH-tH-3oDBDgmwDBDqtwDBHgopDg4MygNBCq_oDBDs_oDBAguHBD-tHBOq_oDBDs_oDBxGoIo4LugMBgBigBkgBBZgrGBX-qGBBkrHirHgrGBX-qGBCgrGB9DqiG43KqgLBgBuujBwujBBIizJBHkzJBEuujBBXwujBBBuujBwujBuujBBXwujBBCuujBB9Do3jBw3JmgKB8HoI83IigJBgBigBkgBBZ8qFBX6qFBBgrG-qG8qFBX6qFBC8qFB9DqiFw3H-_HBgB-yIgzIBI-yIBHgzIBE-yIBXgzIBB-yIgzI-yIBXgzIBC-yIB9Dw7Is3G6_GBgBizJkzJBI-yIBHgzIBEizJBXkzJBBizJkzJizJBXkzJBCizJB9Dw2Js8F2_FBSsDw5F68FBV4qEBH2qEBE4qEBNiiE8sFu1FBC4qEBD2qEBA4qEBD2qEBMirHkrH4qEBD2qEBBirHBHkrHBEirHBXkrHBBirHkrHirHBXkrHBCirHB9D4zH4sEq1EBgBmrIorIBIirHBHkrHBEmrIBXorIBBmrIorImrIBXorIBCmrIB9Dg0IwsDm1DBgB-qGgrGBI-qGBHgrGBE-qGBXgrGBB-qGgrG-qGBXgrGBC-qGB9D4zGssCi1CBgBirHkrHBI-qGBHgrGBEirHBXkrHBBirHkrHirHBXkrHBCirHB9DwuH0xB-0BBSsD4uBiyBBV0HBHyHAsDgqBqtBBA0HBNyHAsDknBuqBBA0HBDyHBA0HBDyHBDoKBHmK0HBD0CBN6G4fijBBCoKBDmKBAoKBDmKsD8cmgBBLoKBDmKBBuk1DBHwk1DBEuk1DBDyCBHkn1DBEin1DBDkn1DBAuk1DBDwk1DBOin1DBDkn1DB3EoJmJB8H" });
export const yy_start_state_list: Arr<yy_trans_info> = [yy_trans_info.at(yy_transition, 1), yy_trans_info.at(yy_transition, 3), yy_trans_info.at(yy_transition, 261), yy_trans_info.at(yy_transition, 519), yy_trans_info.at(yy_transition, 777), yy_trans_info.at(yy_transition, 1035), yy_trans_info.at(yy_transition, 1293), yy_trans_info.at(yy_transition, 1551), yy_trans_info.at(yy_transition, 1809), yy_trans_info.at(yy_transition, 2067), yy_trans_info.at(yy_transition, 2325), yy_trans_info.at(yy_transition, 2583), yy_trans_info.at(yy_transition, 2841), yy_trans_info.at(yy_transition, 3099), yy_trans_info.at(yy_transition, 3357), yy_trans_info.at(yy_transition, 3615), yy_trans_info.at(yy_transition, 3873), yy_trans_info.at(yy_transition, 4131), yy_trans_info.at(yy_transition, 4389), yy_trans_info.at(yy_transition, 4647), yy_trans_info.at(yy_transition, 4905), yy_trans_info.at(yy_transition, 5163), yy_trans_info.at(yy_transition, 5421), yy_trans_info.at(yy_transition, 5679), yy_trans_info.at(yy_transition, 5937)];

// The intent behind this definition is that it'll catch
// any uses of REJECT which flex missed.

// LCOV_EXCL_START

/** Avoid exit() on fatal scanner errors (a bit ugly -- see yy_fatal_error) */
export function fprintf_to_ereport(fmt: Ptr, msg: Ptr): void {
  throw ereport(21, 'scan.l', 59, 'fprintf_to_ereport')(errmsg_internal("%s", msg));
}

// GUC variable.  This is a DIRECT violation of the warning given at the
// head of gram.y, ie flex/bison code must not depend on any GUC variables;
// as such, changing its value can induce very unintuitive behavior.
// In practice, backslash_quote is not too awful since it only controls
// whether to throw an error: it cannot change non-error results.
export let backslash_quote: number = BACKSLASH_QUOTE_SAFE_ENCODING;
export function set_backslash_quote(v: number): number { return (backslash_quote = v); }

// Constant data exported from this file.  This array maps from the
// zero-based keyword numbers returned by ScanKeywordLookup to the
// Bison token numbers needed by gram.y.  This is exported because
// callers need to pass it to scanner_init, if they are using the
// standard keyword list ScanKeywords.
export const ScanKeywordTokens: Arr<number> = numberTable("u16", 499, "siBFVICIFoJIEGMF5BICIF1BICIFwB");

// Set the type of YYSTYPE.

// Each call to yylex must set yylloc to the location of the found token
// (expressed as a byte offset from the start of the input text).
// When we parse a token that requires multiple lexer rules to process,
// this should be done in the first such rule, else yylloc will point
// into the middle of the token.

// Advance yylloc by the given number of bytes.

// Sometimes, we do want yylloc to point into the middle of a token; this is
// useful for instance to throw an error about an escape sequence within a
// string literal.  But if we find no error there, we want to revert yylloc
// to the token start, so that that's the location reported to the parser.
// Use PUSH_YYLLOC/POP_YYLLOC to save/restore yylloc around such code.
// (Currently the implied "stack" is just one location, but someday we might
// need to nest these.)

// OK, here is a short description of lex/flex rules behavior.
// The longest pattern which matches an input string is always chosen.
// For equal-length patterns, the first occurring in the rules list is chosen.
// INITIAL is the starting state, to which all non-conditional rules apply.
// Exclusive states change parsing rules while the state is active.  When in
// an exclusive state, only those rules defined for that state apply.
//
// We use exclusive states for quoted strings, extended comments,
// and to eliminate parsing troubles for numeric strings.
// Exclusive states:
//  <xb> bit string literal
//  <xc> extended C-style comments
//  <xd> delimited identifiers (double-quoted identifiers)
//  <xh> hexadecimal byte string
//  <xq> standard quoted strings
//  <xqs> quote stop (detect continued strings)
//  <xe> extended quoted strings (support backslash escape sequences)
//  <xdolq> $foo$ quoted strings
//  <xui> quoted identifier with Unicode escapes
//  <xus> quoted string with Unicode escapes
//  <xeu> Unicode surrogate pair in extended quoted string
//
// Remember to add an <<EOF>> case whenever you add a new exclusive state!
// The default one is probably not the right thing.

// In order to make the world safe for Windows and Mac clients as well as
// Unix ones, we accept either \n or \r as a newline.  A DOS-style \r\n
// sequence will be seen as two successive newlines, but that doesn't cause
// any problems.  Comments that start with -- and extend to the next
// newline are treated as equivalent to a single whitespace character.
//
// NOTE a fine point: if there is no newline following --, we will absorb
// everything to the end of the input as a comment.  This is correct.  Older
// versions of Postgres failed to recognize -- as a comment if the input
// did not end with a newline.
//
// non_newline_space tracks all the other space characters except newlines.
//
// XXX if you change the set of whitespace characters, fix scanner_isspace()
// to agree.

// SQL requires at least one newline in the whitespace separating
// string literals that are to be concatenated.  Silly, but who are we
// to argue?  Note that {whitespace_with_newline} should not have * after
// it, whereas {whitespace} should generally have a * after it...

// If we see {quote} then {quotecontinue}, the quoted string continues

// {quotecontinuefail} is needed to avoid lexer backup when we fail to match
// {quotecontinue}.  It might seem that this could just be {whitespace}*,
// but if there's a dash after {whitespace_with_newline}, it must be consumed
// to see if there's another dash --- which would start a {comment} and thus
// allow continuation of the {quotecontinue} token.

// Bit string
// It is tempting to scan the string for only those characters
// which are allowed. However, this leads to silently swallowed
// characters if illegal characters are included in the string.
// For example, if xbinside is [01] then B'ABCD' is interpreted
// as a zero-length string, and the ABCD' is lost!
// Better to pass the string forward and let the input routines
// validate the contents.

// Hexadecimal byte string

// National character

// Quoted string that allows backslash escapes

// Extended quote
// xqdouble implements embedded quote, ''''

// $foo$ style quotes ("dollar quoting")
// The quoted string starts with $foo$ where "foo" is an optional string
// in the form of an identifier, except that it may not contain "$",
// and extends to the first occurrence of an identical string.
// There is *no* processing of the quoted text.
//
// {dolqfailed} is an error rule to avoid scanner backup when {dolqdelim}
// fails to match its trailing "$".

// Double quote
// Allows embedded spaces and other special characters into identifiers.

// Quoted identifier with Unicode escapes

// Quoted string with Unicode escapes

// error rule to avoid backup

// C-style comments
//
// The "extended comment" syntax closely resembles allowable operator syntax.
// The tricky part here is to get lex to recognize a string starting with
// slash-star as a comment, when interpreting it as an operator would produce
// a longer match --- remember lex will prefer a longer match!  Also, if we
// have something like plus-slash-star, lex will think this is a 3-character
// operator whereas we want to see it as a + operator and a comment start.
// The solution is two-fold:
// 1. append {op_chars}* to xcstart so that it matches as much text as
//    {operator} would. Then the tie-breaker (first matching rule of same
//    length) ensures xcstart wins.  We put back the extra stuff with yyless()
//    in case it contains a star-slash that should terminate the comment.
// 2. In the operator rule, check for slash-star within the operator, and
//    if found throw it back with yyless().  This handles the plus-slash-star
//    problem.
// Dash-dash comments have similar interactions with the operator rule.

// Assorted special-case operators and operator-like tokens

// These operator-like tokens (unlike the above ones) also match the {operator}
// rule, which means that they might be overridden by a longer match if they
// are followed by a comment start or a + or - character. Accordingly, if you
// add to this list, you must also add corresponding code to the {operator}
// block to return the correct token in such cases. (This is not needed in
// psqlscan.l since the token value is ignored there.)

// "self" is the set of chars that should be returned as single-character
// tokens.  "op_chars" is the set of chars that can make up "Op" tokens,
// which can be one or more characters long (but if a single-char token
// appears in the "self" set, it is not to be returned as an Op).  Note
// that the sets overlap, but each has some chars that are not in the other.
//
// If you change either set, adjust the character lists appearing in the
// rule for "operator"!

// Numbers
//
// Unary minus is not part of a number here.  Instead we pass it separately to
// the parser, and there it gets coerced via doNegate().
//
// {numericfail} is used because we would like "1..10" to lex as 1, dot_dot, 10.
//
// {realfail} is added to prevent the need for scanner
// backup when the {real} rule fails to match completely.

// Positional parameters don't accept underscores.

// An identifier immediately following an integer literal is disallowed because
// in some cases it's ambiguous what is meant: for example, 0x1234 could be
// either a hexinteger or a decinteger "0" and an identifier "x1234".  We can
// detect such problems by seeing if integer_junk matches a longer substring
// than any of the XXXinteger patterns (decinteger, hexinteger, octinteger,
// bininteger).  One "junk" pattern is sufficient because
// {decinteger}{identifier} will match all the same strings we'd match with
// {hexinteger}{identifier} etc.
//
// Note that the rule for integer_junk must appear after the ones for
// XXXinteger to make this work correctly: 0x1234 will match both hexinteger
// and integer_junk, and we need hexinteger to be chosen in that case.
//
// Also disallow strings matched by numeric_junk, real_junk and param_junk
// for consistency.

// Dollar quoted strings are totally opaque, and no escaping is done on them.
// Other quoted strings must allow some special characters such as single-quote
//  and newline.
// Embedded single-quotes are implemented both in the SQL standard
//  style of two adjacent single quotes "''" and in the Postgres/Java style
//  of escaped-quote "\'".
// Other embedded escaped characters are matched explicitly and the leading
//  backslash is dropped from the string.
// Note that xcstart must appear before operator, as explained above!
//  Also whitespace (comment) must appear before operator.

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
export function core_yylex(yylval_param: core_YYSTYPE, yylloc_param: Arr<number>, yyscanner: any): number {
  let $tmp: Ptr;
  let yy_current_state: yy_trans_info = null;
  let yy_cp$: Mem = null, yy_cp = 0;
  let yy_bp: Ptr = null;
  let yy_act: number = 0;
  const yyg: yyguts_t = yyscanner;
  yyg.yylval_r = yylval_param;
  yyg.yylloc_r = yylloc_param;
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
      core_yyensure_buffer_stack(yyscanner);
      yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] = core_yy_create_buffer(yyg.yyin_r, YY_BUF_SIZE, yyscanner);
    }
    core_yy_load_buffer_state(yyscanner);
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
                // rule 1 can match eol
                // ignore
                break;
              case 2:
                {
                  // Set location in case of syntax error in comment
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  yyg.yyextra_r.xcdepth = 0;
                  yyg.yy_start = 5;
                  // Put back any characters past slash-star; see above
                  {
                    const yyless_macro_arg: number = 2;
                    yy_cp$.i8[yy_cp] = yyg.yy_hold_char;
                    yyg.yy_c_buf_p = (yy_cp$ = memOf($tmp = yy_bp.$add(yyless_macro_arg)), yy_cp = offOf($tmp), $tmp);
                    yyg.yytext_r = yy_bp;
                    yyg.yyleng_r = yy_cp - yy_bp.$o | 0;
                    yyg.yy_hold_char = yy_cp$.i8[yy_cp];
                    yy_cp$.i8[yy_cp] = 0 /* \x0 */;
                    yyg.yy_c_buf_p = ptrTo(yy_cp$, yy_cp);
                  }
                }
                break;
              case 3:
                {
                  yyg.yyextra_r.xcdepth++;
                  // Put back any characters past slash-star; see above
                  {
                    const yyless_macro_arg: number = 2;
                    yy_cp$.i8[yy_cp] = yyg.yy_hold_char;
                    yyg.yy_c_buf_p = (yy_cp$ = memOf($tmp = yy_bp.$add(yyless_macro_arg)), yy_cp = offOf($tmp), $tmp);
                    yyg.yytext_r = yy_bp;
                    yyg.yyleng_r = yy_cp - yy_bp.$o | 0;
                    yyg.yy_hold_char = yy_cp$.i8[yy_cp];
                    yy_cp$.i8[yy_cp] = 0 /* \x0 */;
                    yyg.yy_c_buf_p = ptrTo(yy_cp$, yy_cp);
                  }
                }
                break;
              case 4:
                {
                  if (yyg.yyextra_r.xcdepth <= 0) {
                    yyg.yy_start = 1;
                  } else {
                    yyg.yyextra_r.xcdepth--;
                  }
                }
                break;
              case 5:
                // rule 5 can match eol
                // ignore
                break;
              case 6:
                // ignore
                break;
              case 7:
                // ignore
                break;
              case 77:
                {
                  scanner_yyerror($("unterminated /* comment"), yyscanner);
                }
                break;
              // <xc>
              case 8:
                {
                  // Binary bit type.
                  // At some point we should simply pass the string
                  // forward to the parser and label it there.
                  // In the meantime, place a leading "b" on the string
                  // to mark it for the input routine as a binary string.
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  yyg.yy_start = 3;
                  yyg.yyextra_r.literallen = 0;
                  addlitchar(98 /* 'b' */, yyscanner);
                }
                break;
              case 9:
              // rule 9 can match eol
              case 10:
                {
                  // rule 10 can match eol
                  addlit(yyg.yytext_r, yyg.yyleng_r, yyscanner);
                }
                break;
              case 76:
                {
                  scanner_yyerror($("unterminated bit string literal"), yyscanner);
                }
                break;
              case 11:
                {
                  // Hexadecimal bit type.
                  // At some point we should simply pass the string
                  // forward to the parser and label it there.
                  // In the meantime, place a leading "x" on the string
                  // to mark it for the input routine as a hex string.
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  yyg.yy_start = 9;
                  yyg.yyextra_r.literallen = 0;
                  addlitchar(120 /* 'x' */, yyscanner);
                }
                break;
              case 79:
                {
                  scanner_yyerror($("unterminated hexadecimal string literal"), yyscanner);
                }
                break;
              case 12:
                {
                  // National character.
                  // We will pass this along as a normal character string,
                  // but preceded with an internally-generated "NCHAR".
                  let kwnum: number = 0;
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  {
                    const yyless_macro_arg: number = 1; // eat only 'n' this time
                    yy_cp$.i8[yy_cp] = yyg.yy_hold_char;
                    yyg.yy_c_buf_p = (yy_cp$ = memOf($tmp = yy_bp.$add(yyless_macro_arg)), yy_cp = offOf($tmp), $tmp);
                    yyg.yytext_r = yy_bp;
                    yyg.yyleng_r = yy_cp - yy_bp.$o | 0;
                    yyg.yy_hold_char = yy_cp$.i8[yy_cp];
                    yy_cp$.i8[yy_cp] = 0 /* \x0 */;
                    yyg.yy_c_buf_p = ptrTo(yy_cp$, yy_cp);
                  }
                  kwnum = ScanKeywordLookup($("nchar"), yyg.yyextra_r.keywordlist);
                  if (kwnum >= 0) {
                    yyg.yylval_r.keyword = GetScanKeyword(kwnum, yyg.yyextra_r.keywordlist);
                    return yyg.yyextra_r.keyword_tokens[kwnum];
                  } else {
                    // If NCHAR isn't a keyword, just return "n"
                    yyg.yylval_r.str = pstrdup($("n"));
                    return IDENT;
                  }
                }
                break;
              case 13:
                {
                  yyg.yyextra_r.saw_non_ascii = false;
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  yyg.yy_start = 11;
                  yyg.yyextra_r.literallen = 0;
                }
                break;
              case 14:
                {
                  yyg.yyextra_r.saw_non_ascii = false;
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  yyg.yy_start = 15;
                  yyg.yyextra_r.literallen = 0;
                }
                break;
              case 15:
                {
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  yyg.yy_start = 21;
                  yyg.yyextra_r.literallen = 0;
                }
                break;
              case 16:
                {
                  // When we are scanning a quoted string and see an end
                  // quote, we must look ahead for a possible continuation.
                  // If we don't see one, we know the end quote was in fact
                  // the end of the string.  To reduce the lexer table size,
                  // we use a single "xqs" state to do the lookahead for all
                  // types of strings.
                  yyg.yyextra_r.state_before_str_stop = Math.trunc((yyg.yy_start - 1) / 2);
                  yyg.yy_start = 13;
                }
                break;
              case 17:
                {
                  // rule 17 can match eol
                  // Found a quote continuation, so return to the in-quote
                  // state and continue scanning the literal.  Nothing is
                  // added to the literal's contents.
                  yyg.yy_start = 1 + 2 * yyg.yyextra_r.state_before_str_stop;
                }
                break;
              case 18:
              // rule 18 can match eol
              case 19:
              // rule 19 can match eol
              case 81:
                {
                  // Failed to see a quote continuation.  Throw back
                  // everything after the end quote, and handle the string
                  // according to the state we were in previously.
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
                  switch (yyg.yyextra_r.state_before_str_stop) {
                    case xb:
                      yyg.yylval_r.str = litbufdup(yyscanner);
                      return BCONST;
                    case xh:
                      yyg.yylval_r.str = litbufdup(yyscanner);
                      return XCONST;
                    case xq:
                    case xe:
                      // Check that the data remains valid, if it might
                      // have been made invalid by unescaping any chars.
                      if (yyg.yyextra_r.saw_non_ascii) {
                        pg_verifymbstr(yyg.yyextra_r.literalbuf, yyg.yyextra_r.literallen, false);
                      }
                      yyg.yylval_r.str = litbufdup(yyscanner);
                      return SCONST;
                    case xus:
                      yyg.yylval_r.str = litbufdup(yyscanner);
                      return USCONST;
                    default:
                      scanner_yyerror($("unhandled previous state in xqs"), yyscanner);
                  }
                }
                break;
              case 20:
                {
                  addlitchar(39 /* ''' */, yyscanner);
                }
                break;
              case 21:
                {
                  // rule 21 can match eol
                  addlit(yyg.yytext_r, yyg.yyleng_r, yyscanner);
                }
                break;
              case 22:
                {
                  // rule 22 can match eol
                  addlit(yyg.yytext_r, yyg.yyleng_r, yyscanner);
                }
                break;
              case 23:
                {
                  const c: number = strtoul(yyg.yytext_r.$add(2), null, 16) >>> 0;
                  // Remember start of overall string token ...
                  yyg.yyextra_r.save_yylloc = yyg.yylloc_r[0];
                  // ... and set the error cursor to point at this esc seq
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  if (is_utf16_surrogate_first(c)) {
                    yyg.yyextra_r.utf16_first_part = c | 0;
                    yyg.yy_start = 23;
                  } else if (is_utf16_surrogate_second(c)) {
                    scanner_yyerror($("invalid Unicode surrogate pair"), yyscanner);
                  } else {
                    addunicode(c, yyscanner);
                  }
                  // Restore yylloc to be start of string token
                  yyg.yylloc_r[0] = yyg.yyextra_r.save_yylloc;
                }
                break;
              case 24:
                {
                  let c: number = strtoul(yyg.yytext_r.$add(2), null, 16) >>> 0;
                  // Remember start of overall string token ...
                  yyg.yyextra_r.save_yylloc = yyg.yylloc_r[0];
                  // ... and set the error cursor to point at this esc seq
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  if (!is_utf16_surrogate_second(c)) {
                    scanner_yyerror($("invalid Unicode surrogate pair"), yyscanner);
                  }
                  c = surrogate_pair_to_codepoint(yyg.yyextra_r.utf16_first_part & 0xffff, c & 0xffff);
                  addunicode(c, yyscanner);
                  // Restore yylloc to be start of string token
                  yyg.yylloc_r[0] = yyg.yyextra_r.save_yylloc;
                  yyg.yy_start = 15;
                }
                break;
              case 25:
              case 26:
              // rule 26 can match eol
              case 86:
                {
                  // Set the error cursor to point at missing esc seq
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  scanner_yyerror($("invalid Unicode surrogate pair"), yyscanner);
                }
                break;
              case 27:
                {
                  // Set the error cursor to point at malformed esc seq
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  throw ereport(21, 'scan.l', 678, 'core_yylex')(errcode(84410498), errmsg("invalid Unicode escape"), errhint("Unicode escapes must be \\uXXXX or \\UXXXXXXXX."), scanner_errposition(yyg.yylloc_r[0], yyscanner));
                }
                break;
              case 28:
                {
                  // rule 28 can match eol
                  if (yyg.yytext_r.$i8(1) === 39 /* ''' */) {
                    if (yyg.yyextra_r.backslash_quote === BACKSLASH_QUOTE_OFF || yyg.yyextra_r.backslash_quote === BACKSLASH_QUOTE_SAFE_ENCODING && (pg_get_client_encoding() > PG_KOI8U && pg_get_client_encoding() < _PG_LAST_ENCODING_)) {
                      throw ereport(21, 'scan.l', 690, 'core_yylex')(errcode(100794498), errmsg("unsafe use of \\' in a string literal"), errhint("Use '' to write quotes in strings. \\' is insecure in client-only encodings."), scanner_errposition(yyg.yylloc_r[0], yyscanner));
                    }
                  }
                  addlitchar(unescape_single_char(yyg.yytext_r.$i8(1) & 0xff, yyscanner), yyscanner);
                }
                break;
              case 29:
                {
                  const c: number = strtoul(yyg.yytext_r.$add(1), null, 8) & 0xff;
                  addlitchar(c, yyscanner);
                  if (c === 0 /* \x0 */ || (c & 0x80) !== 0) {
                    yyg.yyextra_r.saw_non_ascii = true;
                  }
                }
                break;
              case 30:
                {
                  const c: number = strtoul(yyg.yytext_r.$add(2), null, 16) & 0xff;
                  addlitchar(c, yyscanner);
                  if (c === 0 /* \x0 */ || (c & 0x80) !== 0) {
                    yyg.yyextra_r.saw_non_ascii = true;
                  }
                }
                break;
              case 31:
                {
                  // This is only needed for \ just before EOF
                  addlitchar(yyg.yytext_r.$i8(0) & 0xff, yyscanner);
                }
                break;
              case 80:
              case 82:
              case 85:
                {
                  scanner_yyerror($("unterminated quoted string"), yyscanner);
                }
                break;
              case 32:
                {
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  yyg.yyextra_r.dolqstart = pstrdup(yyg.yytext_r);
                  yyg.yy_start = 17;
                  yyg.yyextra_r.literallen = 0;
                }
                break;
              case 33:
                {
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  // throw back all but the initial "$"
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
                  // and treat it as {other}
                  return yyg.yytext_r.$i8(0);
                }
                break;
              case 34:
                {
                  if (strcmp(yyg.yytext_r, yyg.yyextra_r.dolqstart) === 0) {
                    pfree(yyg.yyextra_r.dolqstart);
                    yyg.yyextra_r.dolqstart = null;
                    yyg.yy_start = 1;
                    yyg.yylval_r.str = litbufdup(yyscanner);
                    return SCONST;
                  } else {
                    // When we fail to match $...$ to dolqstart, transfer
                    // the $... part to the output, but put back the final
                    // $ for rescanning.  Consider $delim$...$junk$delim$
                    addlit(yyg.yytext_r, yyg.yyleng_r - 1, yyscanner);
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
                  }
                }
                break;
              case 35:
                {
                  // rule 35 can match eol
                  addlit(yyg.yytext_r, yyg.yyleng_r, yyscanner);
                }
                break;
              case 36:
                {
                  addlit(yyg.yytext_r, yyg.yyleng_r, yyscanner);
                }
                break;
              case 37:
                {
                  // This is only needed for $ inside the quoted text
                  addlitchar(yyg.yytext_r.$i8(0) & 0xff, yyscanner);
                }
                break;
              case 83:
                {
                  scanner_yyerror($("unterminated dollar-quoted string"), yyscanner);
                }
                break;
              case 38:
                {
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  yyg.yy_start = 7;
                  yyg.yyextra_r.literallen = 0;
                }
                break;
              case 39:
                {
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  yyg.yy_start = 19;
                  yyg.yyextra_r.literallen = 0;
                }
                break;
              case 40:
                {
                  let ident: Ptr = null;
                  yyg.yy_start = 1;
                  if (yyg.yyextra_r.literallen === 0) {
                    scanner_yyerror($("zero-length delimited identifier"), yyscanner);
                  }
                  ident = litbufdup(yyscanner);
                  if (yyg.yyextra_r.literallen >= NAMEDATALEN) {
                    truncate_identifier(ident, yyg.yyextra_r.literallen, true);
                  }
                  yyg.yylval_r.str = ident;
                  return IDENT;
                }
                break;
              case 41:
                {
                  yyg.yy_start = 1;
                  if (yyg.yyextra_r.literallen === 0) {
                    scanner_yyerror($("zero-length delimited identifier"), yyscanner);
                  }
                  // can't truncate till after we de-escape the ident
                  yyg.yylval_r.str = litbufdup(yyscanner);
                  return UIDENT;
                }
                break;
              case 42:
                {
                  addlitchar(34 /* '"' */, yyscanner);
                }
                break;
              case 43:
                {
                  // rule 43 can match eol
                  addlit(yyg.yytext_r, yyg.yyleng_r, yyscanner);
                }
                break;
              case 78:
              case 84:
                {
                  scanner_yyerror($("unterminated quoted identifier"), yyscanner);
                }
                break;
              case 44:
                {
                  let ident: Ptr = null;
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  // throw back all but the initial u/U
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
                  // and treat it as {identifier}
                  ident = downcase_truncate_identifier(yyg.yytext_r, yyg.yyleng_r, true);
                  yyg.yylval_r.str = ident;
                  return IDENT;
                }
                break;
              case 45:
                {
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  return TYPECAST;
                }
                break;
              case 46:
                {
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  return DOT_DOT;
                }
                break;
              case 47:
                {
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  return COLON_EQUALS;
                }
                break;
              case 48:
                {
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  return EQUALS_GREATER;
                }
                break;
              case 49:
                {
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  return LESS_EQUALS;
                }
                break;
              case 50:
                {
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  return GREATER_EQUALS;
                }
                break;
              case 51:
                {
                  // We accept both "<>" and "!=" as meaning NOT_EQUALS
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  return NOT_EQUALS;
                }
                break;
              case 52:
                {
                  // We accept both "<>" and "!=" as meaning NOT_EQUALS
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  return NOT_EQUALS;
                }
                break;
              case 53:
                {
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  return yyg.yytext_r.$i8(0);
                }
                break;
              case 54:
                {
                  // Check for embedded slash-star or dash-dash; those
                  // are comment starts, so operator must stop there.
                  // Note that slash-star or dash-dash at the first
                  // character will match a prior rule, not this one.
                  let nchars: number = yyg.yyleng_r;
                  let slashstar: Ptr = strstr(yyg.yytext_r, $("/*"));
                  const dashdash: Ptr = strstr(yyg.yytext_r, $("--"));
                  if (slashstar !== null && dashdash !== null) {
                    // if both appear, take the first one
                    if (slashstar.$o > dashdash.$o) {
                      slashstar = dashdash;
                    }
                  } else if (slashstar === null) {
                    slashstar = dashdash;
                  }
                  if (slashstar) {
                    nchars = slashstar.$o - yyg.yytext_r.$o | 0;
                  }
                  // For SQL compatibility, '+' and '-' cannot be the
                  // last char of a multi-char operator unless the operator
                  // contains chars that are not in SQL operators.
                  // The idea is to lex '=-' as two operators, but not
                  // to forbid operator names like '?-' that could not be
                  // sequences of SQL operators.
                  if (nchars > 1 && (yyg.yytext_r.$i8(nchars - 1) === 43 /* '+' */ || yyg.yytext_r.$i8(nchars - 1) === 45 /* '-' */)) {
                    let ic: number = 0;
                    for (ic = nchars - 2; ic >= 0; ic--) {
                      const c: number = yyg.yytext_r.$i8(ic);
                      if (c === 126 /* '~' */ || c === 33 /* '!' */ || c === 64 /* '@' */ || c === 35 /* '#' */ || c === 94 /* '^' */ || c === 38 /* '&' */ || c === 124 /* '|' */ || c === 96 /* '`' */ || c === 63 /* '?' */ || c === 37 /* '%' */) {
                        break;
                      }
                    }
                    if (ic < 0) {
                      // didn't find a qualifying character, so remove
                      // all trailing [+-]
                      do {
                        nchars--;
                      } while (nchars > 1 && (yyg.yytext_r.$i8(nchars - 1) === 43 /* '+' */ || yyg.yytext_r.$i8(nchars - 1) === 45 /* '-' */));
                    }
                  }
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  if (nchars < yyg.yyleng_r) {
                    // Strip the unwanted chars from the token
                    {
                      const yyless_macro_arg: number = nchars;
                      yy_cp$.i8[yy_cp] = yyg.yy_hold_char;
                      yyg.yy_c_buf_p = (yy_cp$ = memOf($tmp = yy_bp.$add(yyless_macro_arg)), yy_cp = offOf($tmp), $tmp);
                      yyg.yytext_r = yy_bp;
                      yyg.yyleng_r = yy_cp - yy_bp.$o | 0;
                      yyg.yy_hold_char = yy_cp$.i8[yy_cp];
                      yy_cp$.i8[yy_cp] = 0 /* \x0 */;
                      yyg.yy_c_buf_p = ptrTo(yy_cp$, yy_cp);
                    }
                    // If what we have left is only one char, and it's
                    // one of the characters matching "self", then
                    // return it as a character token the same way
                    // that the "self" rule would have.
                    if (nchars === 1 && strchr($(",()[].;:+-*/%^<>="), yyg.yytext_r.$i8(0)) !== null) {
                      return yyg.yytext_r.$i8(0);
                    }
                    // Likewise, if what we have left is two chars, and
                    // those match the tokens ">=", "<=", "=>", "<>" or
                    // "!=", then we must return the appropriate token
                    // rather than the generic Op.
                    if (nchars === 2) {
                      if (yyg.yytext_r.$i8(0) === 61 /* '=' */ && yyg.yytext_r.$i8(1) === 62 /* '>' */) {
                        return EQUALS_GREATER;
                      }
                      if (yyg.yytext_r.$i8(0) === 62 /* '>' */ && yyg.yytext_r.$i8(1) === 61 /* '=' */) {
                        return GREATER_EQUALS;
                      }
                      if (yyg.yytext_r.$i8(0) === 60 /* '<' */ && yyg.yytext_r.$i8(1) === 61 /* '=' */) {
                        return LESS_EQUALS;
                      }
                      if (yyg.yytext_r.$i8(0) === 60 /* '<' */ && yyg.yytext_r.$i8(1) === 62 /* '>' */) {
                        return NOT_EQUALS;
                      }
                      if (yyg.yytext_r.$i8(0) === 33 /* '!' */ && yyg.yytext_r.$i8(1) === 61 /* '=' */) {
                        return NOT_EQUALS;
                      }
                    }
                  }
                  // Complain if operator is too long.  Unlike the case
                  // for identifiers, we make this an error not a notice-
                  // and-truncate, because the odds are we are looking at
                  // a syntactic mistake anyway.
                  if (nchars >= NAMEDATALEN) {
                    scanner_yyerror($("operator too long"), yyscanner);
                  }
                  yyg.yylval_r.str = pstrdup(yyg.yytext_r);
                  return Op;
                }
                break;
              case 55:
                {
                  const escontext = new ErrorSaveContext();
                  escontext.type = T_ErrorSaveContext;
                  let val: number = 0;
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  val = pg_strtoint32_safe(yyg.yytext_r.$add(1), escontext as any as Node);
                  if (escontext.error_occurred) {
                    scanner_yyerror($("parameter number too large"), yyscanner);
                  }
                  yyg.yylval_r.ival = val;
                  return PARAM;
                }
                break;
              case 56:
                {
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  scanner_yyerror($("trailing junk after parameter"), yyscanner);
                }
                break;
              case 57:
                {
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  return process_integer_literal(yyg.yytext_r, yyg.yylval_r, 10);
                }
                break;
              case 58:
                {
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  return process_integer_literal(yyg.yytext_r, yyg.yylval_r, 16);
                }
                break;
              case 59:
                {
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  return process_integer_literal(yyg.yytext_r, yyg.yylval_r, 8);
                }
                break;
              case 60:
                {
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  return process_integer_literal(yyg.yytext_r, yyg.yylval_r, 2);
                }
                break;
              case 61:
                {
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  scanner_yyerror($("invalid hexadecimal integer"), yyscanner);
                }
                break;
              case 62:
                {
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  scanner_yyerror($("invalid octal integer"), yyscanner);
                }
                break;
              case 63:
                {
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  scanner_yyerror($("invalid binary integer"), yyscanner);
                }
                break;
              case 64:
                {
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  yyg.yylval_r.str = pstrdup(yyg.yytext_r);
                  return FCONST;
                }
                break;
              case 65:
                {
                  // throw back the .., and treat as integer
                  {
                    const yyless_macro_arg: number = yyg.yyleng_r - 2;
                    yy_cp$.i8[yy_cp] = yyg.yy_hold_char;
                    yyg.yy_c_buf_p = (yy_cp$ = memOf($tmp = yy_bp.$add(yyless_macro_arg)), yy_cp = offOf($tmp), $tmp);
                    yyg.yytext_r = yy_bp;
                    yyg.yyleng_r = yy_cp - yy_bp.$o | 0;
                    yyg.yy_hold_char = yy_cp$.i8[yy_cp];
                    yy_cp$.i8[yy_cp] = 0 /* \x0 */;
                    yyg.yy_c_buf_p = ptrTo(yy_cp$, yy_cp);
                  }
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  return process_integer_literal(yyg.yytext_r, yyg.yylval_r, 10);
                }
                break;
              case 66:
                {
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  yyg.yylval_r.str = pstrdup(yyg.yytext_r);
                  return FCONST;
                }
                break;
              case 67:
                {
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  scanner_yyerror($("trailing junk after numeric literal"), yyscanner);
                }
                break;
              case 68:
                {
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  scanner_yyerror($("trailing junk after numeric literal"), yyscanner);
                }
                break;
              case 69:
                {
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  scanner_yyerror($("trailing junk after numeric literal"), yyscanner);
                }
                break;
              case 70:
                {
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  scanner_yyerror($("trailing junk after numeric literal"), yyscanner);
                }
                break;
              case 71:
                {
                  let kwnum: number = 0;
                  let ident: Ptr = null;
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  // Is it a keyword?
                  kwnum = ScanKeywordLookup(yyg.yytext_r, yyg.yyextra_r.keywordlist);
                  if (kwnum >= 0) {
                    yyg.yylval_r.keyword = GetScanKeyword(kwnum, yyg.yyextra_r.keywordlist);
                    return yyg.yyextra_r.keyword_tokens[kwnum];
                  }
                  // No.  Convert the identifier to lower case, and truncate
                  // if necessary.
                  ident = downcase_truncate_identifier(yyg.yytext_r, yyg.yyleng_r, true);
                  yyg.yylval_r.str = ident;
                  return IDENT;
                }
                break;
              case 72:
                {
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  return yyg.yytext_r.$i8(0);
                }
                break;
              case 75:
                {
                  yyg.yylloc_r[0] = yyg.yytext_r.$o - yyg.yyextra_r.scanbuf.$o | 0;
                  return 0;
                }
                break;
              case 73:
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
                            yy_act = 74 + Math.trunc((yyg.yy_start - 1) / 2) + 1;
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
        b.yy_ch_buf = core_yyrealloc(b.yy_ch_buf, b.yy_buf_size + 2, yyscanner);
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
      core_yyrestart(yyg.yyin_r, yyscanner);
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
    yyg.yy_buffer_stack[yyg.yy_buffer_stack_top].yy_ch_buf = core_yyrealloc(yyg.yy_buffer_stack[yyg.yy_buffer_stack_top].yy_ch_buf, new_size, yyscanner);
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
export function core_yyrestart(input_file: FILE, yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  if ((yyg.yy_buffer_stack ? yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] : null) === null) {
    core_yyensure_buffer_stack(yyscanner);
    yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] = core_yy_create_buffer(yyg.yyin_r, YY_BUF_SIZE, yyscanner);
  }
  core_yy_init_buffer(yyg.yy_buffer_stack ? yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] : null, input_file, yyscanner);
  core_yy_load_buffer_state(yyscanner);
}

/**
 * Switch to a different input buffer.
 * @param new_buffer The new input buffer.
 * @param yyscanner The scanner object.
 */
export function core_yy_switch_to_buffer(new_buffer: yy_buffer_state, yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  // TODO. We should be able to replace this entire function body
  // with
  //   yypop_buffer_state();
  //   yypush_buffer_state(new_buffer);
  core_yyensure_buffer_stack(yyscanner);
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
  core_yy_load_buffer_state(yyscanner);
  // We don't actually know whether we did this switch during
  // EOF (yywrap()) processing, but the only time this flag
  // is looked at is after yywrap() is called, so it's safe
  // to go ahead and always set it.
  yyg.yy_did_buffer_switch_on_eof = 1;
}

export function core_yy_load_buffer_state(yyscanner: any): void {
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
export function core_yy_create_buffer(file: FILE, size: number, yyscanner: any): yy_buffer_state {
  let b: yy_buffer_state = null;
  b = new yy_buffer_state();
  if (b === null) {
    yy_fatal_error($("out of dynamic memory in yy_create_buffer()"), yyscanner);
  }
  b.yy_buf_size = size;
  // yy_ch_buf has to be 2 characters longer than the size given because
  // we need to put in 2 end-of-buffer characters.
  b.yy_ch_buf = core_yyalloc(b.yy_buf_size + 2, yyscanner);
  if (b.yy_ch_buf === null) {
    yy_fatal_error($("out of dynamic memory in yy_create_buffer()"), yyscanner);
  }
  b.yy_is_our_buffer = 1;
  core_yy_init_buffer(b, file, yyscanner);
  return b;
}

/**
 * Destroy the buffer.
 * @param b a buffer created with yy_create_buffer()
 * @param yyscanner The scanner object.
 */
export function core_yy_delete_buffer(b: yy_buffer_state, yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  if (b === null) {
    return;
  }
  if (b === (yyg.yy_buffer_stack ? yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] : null)) {
    // Not sure if we should pop here.
    yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] = null;
  }
  if (b.yy_is_our_buffer) {
    core_yyfree(b.yy_ch_buf, yyscanner);
  }
  core_yyfree(b, yyscanner);
}

/**
 * Initializes or reinitializes a buffer.
 * This function is sometimes called more than once on the same buffer,
 * such as during a yyrestart() or at EOF.
 */
export function core_yy_init_buffer(b: yy_buffer_state, file: FILE, yyscanner: any): void {
  const oerrno: number = errno;
  const yyg: yyguts_t = yyscanner;
  core_yy_flush_buffer(b, yyscanner);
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
export function core_yy_flush_buffer(b: yy_buffer_state, yyscanner: any): void {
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
    core_yy_load_buffer_state(yyscanner);
  }
}

/**
 * Pushes the new state onto the stack. The new state becomes
 *  the current state. This function will allocate the stack
 *  if necessary.
 *  @param new_buffer The new state.
 *  @param yyscanner The scanner object.
 */
export function core_yypush_buffer_state(new_buffer: yy_buffer_state, yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  if (new_buffer === null) {
    return;
  }
  core_yyensure_buffer_stack(yyscanner);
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
  core_yy_load_buffer_state(yyscanner);
  yyg.yy_did_buffer_switch_on_eof = 1;
}

/**
 * Removes and deletes the top of the stack, if present.
 *  The next element becomes the new top.
 *  @param yyscanner The scanner object.
 */
export function core_yypop_buffer_state(yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  if ((yyg.yy_buffer_stack ? yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] : null) === null) {
    return;
  }
  core_yy_delete_buffer(yyg.yy_buffer_stack ? yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] : null, yyscanner);
  yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] = null;
  if (yyg.yy_buffer_stack_top > 0) {
    --yyg.yy_buffer_stack_top;
  }
  if (yyg.yy_buffer_stack ? yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] : null) {
    core_yy_load_buffer_state(yyscanner);
    yyg.yy_did_buffer_switch_on_eof = 1;
  }
}

/**
 * Allocates the stack if it does not exist.
 *  Guarantees space for at least one push.
 */
export function core_yyensure_buffer_stack(yyscanner: any): void {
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
export function core_yy_scan_buffer(base: Ptr, size: number, yyscanner: any): yy_buffer_state {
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
  core_yy_switch_to_buffer(b, yyscanner);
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
export function core_yy_scan_string(yystr: Ptr, yyscanner: any): yy_buffer_state {
  return core_yy_scan_bytes(yystr, strlen(yystr) | 0, yyscanner);
}

/**
 * Setup the input buffer state to scan the given bytes. The next call to yylex() will
 * scan from a @e copy of @a bytes.
 * @param yybytes the byte buffer to scan
 * @param _yybytes_len the number of bytes in the buffer pointed to by @a bytes.
 * @param yyscanner The scanner object.
 * @return the newly allocated buffer state object.
 */
export function core_yy_scan_bytes(yybytes: Ptr, _yybytes_len: number, yyscanner: any): yy_buffer_state {
  let b: yy_buffer_state = null;
  let buf: Ptr = null;
  let n: number = 0;
  let i: number = 0;
  // Get memory for full buffer, including space for trailing EOB's.
  n = _yybytes_len + 2;
  buf = core_yyalloc(n, yyscanner);
  if (buf === null) {
    yy_fatal_error($("out of dynamic memory in yy_scan_bytes()"), yyscanner);
  }
  for (i = 0; i < _yybytes_len; ++i) {
    buf.$m.i8[buf.$o + i] = yybytes.$m.i8[yybytes.$o + i];
  }
  buf.$m.i8[buf.$o + _yybytes_len] = buf.$m.i8[buf.$o + (_yybytes_len + 1)] = YY_END_OF_BUFFER_CHAR;
  b = core_yy_scan_buffer(buf, n, yyscanner);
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
export function core_yyget_extra(yyscanner: any): core_yy_extra_type {
  const yyg: yyguts_t = yyscanner;
  return yyg.yyextra_r;
}

/**
 * Get the current line number.
 * @param yyscanner The scanner object.
 */
export function core_yyget_lineno(yyscanner: any): number {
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
export function core_yyget_column(yyscanner: any): number {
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
export function core_yyget_in(yyscanner: any): FILE {
  const yyg: yyguts_t = yyscanner;
  return yyg.yyin_r;
}

/**
 * Get the output stream.
 * @param yyscanner The scanner object.
 */
export function core_yyget_out(yyscanner: any): FILE {
  const yyg: yyguts_t = yyscanner;
  return yyg.yyout_r;
}

/**
 * Get the length of the current token.
 * @param yyscanner The scanner object.
 */
export function core_yyget_leng(yyscanner: any): number {
  const yyg: yyguts_t = yyscanner;
  return yyg.yyleng_r;
}

/**
 * Get the current token.
 * @param yyscanner The scanner object.
 */
export function core_yyget_text(yyscanner: any): Ptr {
  const yyg: yyguts_t = yyscanner;
  return yyg.yytext_r;
}

/**
 * Set the user-defined data. This data is never touched by the scanner.
 * @param user_defined The data to be associated with this scanner.
 * @param yyscanner The scanner object.
 */
export function core_yyset_extra(user_defined: core_yy_extra_type, yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  yyg.yyextra_r = user_defined;
}

/**
 * Set the current line number.
 * @param _line_number line number
 * @param yyscanner The scanner object.
 */
export function core_yyset_lineno(_line_number: number, yyscanner: any): void {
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
export function core_yyset_column(_column_no: number, yyscanner: any): void {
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
export function core_yyset_in(_in_str: FILE, yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  yyg.yyin_r = _in_str;
}

export function core_yyset_out(_out_str: FILE, yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  yyg.yyout_r = _out_str;
}

export function core_yyget_debug(yyscanner: any): number {
  const yyg: yyguts_t = yyscanner;
  return yyg.yy_flex_debug_r;
}

export function core_yyset_debug(_bdebug: number, yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  yyg.yy_flex_debug_r = _bdebug;
}

/** Accessor methods for yylval and yylloc */
export function core_yyget_lval(yyscanner: any): core_YYSTYPE {
  const yyg: yyguts_t = yyscanner;
  return yyg.yylval_r;
}

export function core_yyset_lval(yylval_param: core_YYSTYPE, yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  yyg.yylval_r = yylval_param;
}

export function core_yyget_lloc(yyscanner: any): Arr<number> {
  const yyg: yyguts_t = yyscanner;
  return yyg.yylloc_r;
}

export function core_yyset_lloc(yylloc_param: Arr<number>, yyscanner: any): void {
  const yyg: yyguts_t = yyscanner;
  yyg.yylloc_r = yylloc_param;
}

// User-visible API

/**
 * yylex_init is special because it creates the scanner itself, so it is
 * the ONLY reentrant function that doesn't take the scanner as the last argument.
 * That's why we explicitly handle the declaration, instead of using our macros.
 */
export function core_yylex_init(ptr_yy_globals: Arr<any>): number {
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
export function core_yylex_init_extra(yy_user_defined: core_yy_extra_type, ptr_yy_globals: Arr<any>): number {
  const dummy_yyguts = new yyguts_t();
  core_yyset_extra(yy_user_defined, dummy_yyguts);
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
  core_yyset_extra(yy_user_defined, ptr_yy_globals[0]);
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
export function core_yylex_destroy(yyscanner: any): number {
  const yyg: yyguts_t = yyscanner;
  // Pop the buffer stack, destroying each element.
  while (yyg.yy_buffer_stack ? yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] : null) {
    core_yy_delete_buffer(yyg.yy_buffer_stack ? yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] : null, yyscanner);
    yyg.yy_buffer_stack[yyg.yy_buffer_stack_top] = null;
    core_yypop_buffer_state(yyscanner);
  }
  // Destroy the stack itself.
  core_yyfree(yyg.yy_buffer_stack, yyscanner);
  yyg.yy_buffer_stack = null;
  // Destroy the start condition stack.
  core_yyfree(typed(yyg.yy_start_stack, "i32"), yyscanner);
  yyg.yy_start_stack = null;
  // Reset the globals. This is important in a non-reentrant scanner so the next time
  // yylex() is called, initialization will occur.
  yy_init_globals(yyscanner);
  // Destroy the main struct (reentrant only).
  core_yyfree(yyscanner, yyscanner);
  yyscanner = null;
  return 0;
}

// Internal utility routines.

// LCOV_EXCL_STOP

// Arrange access to yyextra for subroutines of the main yylex() function.
// We expect each subroutine to have a yyscanner parameter.  Rather than
// use the yyget_xxx functions, which might or might not get inlined by the
// compiler, we cheat just a bit and cast yyscanner to the right type.

// Likewise for a couple of other things we need.

/**
 * scanner_errposition
 *   Report a lexer or grammar error cursor position, if possible.
 *
 * This is expected to be used within an ereport() call, or via an error
 * callback such as setup_scanner_errposition_callback().  The return value
 * is a dummy (always 0, in fact).
 *
 * Note that this can only be used for messages emitted during raw parsing
 * (essentially, scan.l, parser.c, and gram.y), since it requires the
 * yyscanner struct to still be available.
 */
export function scanner_errposition(location: number, yyscanner: any): number {
  let pos: number = 0;
  if (location < 0) {
    return 0; // no-op if location is unknown
  }
  // Convert byte offset to character number
  pos = pg_mbstrlen_with_len(yyscanner.yyextra_r.scanbuf, location) + 1;
  // And pass it to the ereport mechanism
  return errposition(pos);
}

/**
 * Error context callback for inserting scanner error location.
 *
 * Note that this will be called for *any* error occurring while the
 * callback is installed.  We avoid inserting an irrelevant error location
 * if the error is a query cancel --- are there any other important cases?
 */
export function scb_error_callback(arg: any): void {
  const scbstate: ScannerCallbackState = arg;
  if (geterrcode() !== ERRCODE_QUERY_CANCELED) {
    scanner_errposition(scbstate.location, scbstate.yyscanner);
  }
}

/**
 * setup_scanner_errposition_callback
 *   Arrange for non-scanner errors to report an error position
 *
 * Sometimes the scanner calls functions that aren't part of the scanner
 * subsystem and can't reasonably be passed the yyscanner pointer; yet
 * we would like any errors thrown in those functions to be tagged with an
 * error location.  Use this function to set up an error context stack
 * entry that will accomplish that.  Usage pattern:
 *
 *   declare a local variable "ScannerCallbackState scbstate"
 *   ...
 *   setup_scanner_errposition_callback(&scbstate, yyscanner, location);
 *   call function that might throw error;
 *   cancel_scanner_errposition_callback(&scbstate);
 */
export function setup_scanner_errposition_callback(scbstate: ScannerCallbackState, yyscanner: any, location: number): void {
  // Setup error traceback support for ereport()
  scbstate.yyscanner = yyscanner;
  scbstate.location = location;
  scbstate.errcallback.callback = scb_error_callback;
  scbstate.errcallback.arg = scbstate;
  scbstate.errcallback.previous = error_context_stack;
  set_error_context_stack(scbstate.errcallback);
}

/** Cancel a previously-set-up errposition callback. */
export function cancel_scanner_errposition_callback(scbstate: ScannerCallbackState): void {
  // Pop the error context stack
  set_error_context_stack(scbstate.errcallback.previous);
}

/**
 * scanner_yyerror
 *   Report a lexer or grammar error.
 *
 * The message's cursor position is whatever YYLLOC was last set to,
 * ie, the start of the current token if called within yylex(), or the
 * most recently lexed token if called from the grammar.
 * This is OK for syntax error messages from the Bison parser, because Bison
 * parsers report error as soon as the first unparsable token is reached.
 * Beware of using yyerror for other purposes, as the cursor position might
 * be misleading!
 */
export function scanner_yyerror(message: Ptr, yyscanner: any): never {
  const loc: Ptr = yyscanner.yyextra_r.scanbuf.$add(yyscanner.yylloc_r[0]);
  if (loc.$m.i8[loc.$o] === YY_END_OF_BUFFER_CHAR) {
    throw ereport(21, 'scan.l', 1203, 'scanner_yyerror')(errcode(16801924), errmsg("%s at end of input", message), scanner_errposition(yyscanner.yylloc_r[0], yyscanner));
    // translator: %s is typically the translation of "syntax error"
  } else {
    throw ereport(21, 'scan.l', 1211, 'scanner_yyerror')(errcode(16801924), errmsg("%s at or near \"%s\"", message, loc), scanner_errposition(yyscanner.yylloc_r[0], yyscanner));
    // translator: first %s is typically the translation of "syntax error"
  }
}

/** Called before any actual parsing is done */
export function scanner_init(str: Ptr, yyext: core_yy_extra_type, keywordlist: ScanKeywordList, keyword_tokens: Arr<number>): any {
  const slen: number = strlen(str);
  const scanner = [null] as Arr<any>;
  if (core_yylex_init(scanner) !== 0) {
    throw elog(21, 'scan.l', 1233, 'scanner_init')("yylex_init() failed: %m");
  }
  core_yyset_extra(yyext, scanner[0]);
  yyext.keywordlist = keywordlist;
  yyext.keyword_tokens = keyword_tokens;
  yyext.backslash_quote = backslash_quote;
  // Make a scan buffer with special termination needed by flex.
  yyext.scanbuf = palloc(slen + 2);
  yyext.scanbuflen = slen;
  memcpy(yyext.scanbuf, str, slen);
  yyext.scanbuf.$put(slen, yyext.scanbuf.$put(slen + 1, YY_END_OF_BUFFER_CHAR));
  core_yy_scan_buffer(yyext.scanbuf, slen + 2, scanner[0]);
  // initialize literal buffer to a reasonable but expansible size
  yyext.literalalloc = 1024;
  yyext.literalbuf = palloc(yyext.literalalloc);
  yyext.literallen = 0;
  return scanner[0];
}

/** Called after parsing is done to clean up after scanner_init() */
export function scanner_finish(yyscanner: any): void {
  // We don't bother to call yylex_destroy(), because all it would do is
  // pfree a small amount of control storage.  It's cheaper to leak the
  // storage until the parsing context is destroyed.  The amount of space
  // involved is usually negligible compared to the output parse tree
  // anyway.
  //
  // We do bother to pfree the scanbuf and literal buffer, but only if they
  // represent a nontrivial amount of space.  The 8K cutoff is arbitrary.
  if (yyscanner.yyextra_r.scanbuflen >= 8192) {
    pfree(yyscanner.yyextra_r.scanbuf);
  }
  if (yyscanner.yyextra_r.literalalloc >= 8192) {
    pfree(yyscanner.yyextra_r.literalbuf);
  }
}

export function addlit(ytext: Ptr, yleng: number, yyscanner: any): void {
  // enlarge buffer if needed
  if (yyscanner.yyextra_r.literallen + yleng >= yyscanner.yyextra_r.literalalloc) {
    yyscanner.yyextra_r.literalalloc = pg_nextpower2_32(yyscanner.yyextra_r.literallen + yleng + 1 >>> 0) | 0;
    yyscanner.yyextra_r.literalbuf = repalloc(yyscanner.yyextra_r.literalbuf, yyscanner.yyextra_r.literalalloc);
  }
  // append new data
  memcpy(yyscanner.yyextra_r.literalbuf.$add(yyscanner.yyextra_r.literallen), ytext, yleng);
  yyscanner.yyextra_r.literallen += yleng;
}

export function addlitchar(ychar: number, yyscanner: any): void {
  // enlarge buffer if needed
  if (yyscanner.yyextra_r.literallen + 1 >= yyscanner.yyextra_r.literalalloc) {
    yyscanner.yyextra_r.literalalloc = yyscanner.yyextra_r.literalalloc * 2;
    yyscanner.yyextra_r.literalbuf = repalloc(yyscanner.yyextra_r.literalbuf, yyscanner.yyextra_r.literalalloc);
  }
  // append new data
  yyscanner.yyextra_r.literalbuf.$put(yyscanner.yyextra_r.literallen, toInt8(ychar));
  yyscanner.yyextra_r.literallen += 1;
}

/** Create a palloc'd copy of literalbuf, adding a trailing null. */
export function litbufdup(yyscanner: any): Ptr {
  const llen: number = yyscanner.yyextra_r.literallen;
  let new_: Ptr = null;
  new_ = palloc(llen + 1);
  memcpy(new_, yyscanner.yyextra_r.literalbuf, llen);
  new_.$m.i8[new_.$o + llen] = 0 /* \x0 */;
  return new_;
}

/**
 * Process {decinteger}, {hexinteger}, etc.  Note this will also do the right
 * thing with {numeric}, ie digits and a decimal point.
 */
export function process_integer_literal(token: Ptr, lval: core_YYSTYPE, base: number): number {
  const escontext = new ErrorSaveContext();
  escontext.type = T_ErrorSaveContext;
  let val: number = 0;
  val = pg_strtoint32_safe(token, escontext as any as Node);
  if (escontext.error_occurred) {
    // integer too large (or contains decimal pt), treat it as a float
    lval.str = pstrdup(token);
    return FCONST;
  }
  lval.ival = val;
  return ICONST;
}

export function addunicode(c: number, yyscanner: any): void {
  if (!is_valid_unicode_codepoint(c)) {
    scanner_yyerror($("invalid Unicode escape value"), yyscanner);
  }
  const scbstate = new ScannerCallbackState();
  // We expect that pg_unicode_to_server() will complain about any
  // unconvertible code point, so we don't have to set saw_non_ascii.
  setup_scanner_errposition_callback(scbstate, yyscanner, yyscanner.yylloc_r[0]);
  const buf = newBytes(17);
  pg_unicode_to_server(c, buf);
  cancel_scanner_errposition_callback(scbstate);
  addlit(buf, strlen(buf) | 0, yyscanner);
}

export function unescape_single_char(c: number, yyscanner: any): number {
  switch (c) {
    case 98 /* 'b' */:
      return 8 /* \x8 */;
    case 102 /* 'f' */:
      return 12 /* \xc */;
    case 110 /* 'n' */:
      return 10 /* \xa */;
    case 114 /* 'r' */:
      return 13 /* \xd */;
    case 116 /* 't' */:
      return 9 /* \x9 */;
    case 118 /* 'v' */:
      return 11 /* \xb */;
    default:
      // check for backslash followed by non-7-bit-ASCII
      if (c === 0 /* \x0 */ || (c & 0x80) !== 0) {
        yyscanner.yyextra_r.saw_non_ascii = true;
      }
      return c;
  }
}

/**
 * Interface functions to make flex use palloc() instead of malloc().
 * It'd be better to make these static, but flex insists otherwise.
 */
export function core_yyalloc(bytes: number, yyscanner: any): any {
  return palloc(bytes);
}

export function core_yyrealloc(ptr: any, bytes: number, yyscanner: any): any {
  if (ptr) {
    return repalloc(ptr, bytes);
  } else {
    return palloc(bytes);
  }
}

export function core_yyfree(ptr: any, yyscanner: any): void {
  if (ptr) {
    pfree(ptr);
  }
}

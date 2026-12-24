// A Bison parser, made by GNU Bison 3.8.2.
import { NameListToString, get_collation_oid } from '../../../backend/catalog/namespace.ts';
import { lappend, list_free, list_make1_impl } from '../../../backend/nodes/list.ts';
import { makeString } from '../../../backend/nodes/value.ts';
import { typeStringToTypeName, typenameTypeIdAndMod } from '../../../backend/parser/parse_type.ts';
import { raw_parser } from '../../../backend/parser/parser.ts';
import { scanner_isspace } from '../../../backend/parser/scansup.ts';
import { format_type_be } from '../../../backend/utils/adt/format_type.ts';
import { quote_identifier } from '../../../backend/utils/adt/ruleutils.ts';
import { errcode, errhint, errmsg, error_context_stack, errposition, geterrposition, getinternalerrposition, internalerrposition, set_error_context_stack } from '../../../backend/utils/error/elog.ts';
import { pstrdup } from '../../../backend/utils/mmgr/mcxt.ts';
import { appendStringInfo, appendStringInfoSpaces, appendStringInfoString, initStringInfo } from '../../../common/stringinfo.ts';
import { PROKIND_PROCEDURE } from '../../../include/catalog/pg_proc_d.ts';
import { INT4OID, RECORDOID, REFCURSOROID, TEXTOID, VOIDOID } from '../../../include/catalog/pg_type_d.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { T_List } from '../../../include/nodes/nodes.ts';
import { CURSOR_OPT_FAST_PLAN, CURSOR_OPT_NO_SCROLL, CURSOR_OPT_SCROLL, FETCH_ABSOLUTE, FETCH_ALL, FETCH_BACKWARD, FETCH_FORWARD, FETCH_RELATIVE } from '../../../include/nodes/parsenodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_length, list_make_ptr_cell, list_nth_cell } from '../../../include/nodes/pg_list.inline.ts';
import { RAW_PARSE_DEFAULT, RAW_PARSE_PLPGSQL_ASSIGN1, RAW_PARSE_PLPGSQL_ASSIGN2, RAW_PARSE_PLPGSQL_ASSIGN3, RAW_PARSE_PLPGSQL_EXPR } from '../../../include/parser/parser.ts';
import { COLON_EQUALS, DOT_DOT, EQUALS_GREATER, ICONST, IDENT, K_ABSOLUTE, K_ALL, K_ARRAY, K_BACKWARD, K_BEGIN, K_BY, K_CALL, K_CASE, K_COLLATE, K_COLUMN, K_COLUMN_NAME, K_CONSTRAINT, K_CONSTRAINT_NAME, K_DATATYPE, K_DEBUG, K_DEFAULT, K_DETAIL, K_DO, K_END, K_ERRCODE, K_EXCEPTION, K_EXECUTE, K_FIRST, K_FOR, K_FORWARD, K_FROM, K_HINT, K_IMPORT, K_IN, K_INFO, K_INSERT, K_INTO, K_LAST, K_LOG, K_LOOP, K_MERGE, K_MESSAGE, K_MESSAGE_TEXT, K_NEXT, K_NO, K_NOT, K_NOTICE, K_OR, K_PERFORM, K_PG_CONTEXT, K_PG_DATATYPE_NAME, K_PG_EXCEPTION_CONTEXT, K_PG_EXCEPTION_DETAIL, K_PG_EXCEPTION_HINT, K_PG_ROUTINE_OID, K_PRIOR, K_QUERY, K_RELATIVE, K_RETURNED_SQLSTATE, K_REVERSE, K_ROWTYPE, K_ROW_COUNT, K_SCHEMA, K_SCHEMA_NAME, K_SCROLL, K_SQLSTATE, K_STRICT, K_TABLE, K_TABLE_NAME, K_THEN, K_TYPE, K_USING, K_WARNING, K_WHEN, SCONST, T_CWORD, T_DATUM, T_WORD, YYEMPTY, YYEOF, YYSTYPE, YYUNDEF, YYerror } from '../../../include/pl/plpgsql/src/pl_gram.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { DEBUG1, ERROR, ErrorContextCallback, INFO, LOG, NOTICE, WARNING } from '../../../include/utils/elog.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { plpgsql_Datums, plpgsql_add_initdatums, plpgsql_adddatum, plpgsql_build_datatype, plpgsql_build_datatype_arrayof, plpgsql_build_record, plpgsql_build_variable, plpgsql_check_syntax, plpgsql_compile_tmp_cxt, plpgsql_curr_compile, plpgsql_nDatums, plpgsql_parse_cwordrowtype, plpgsql_parse_cwordtype, plpgsql_parse_err_condition, plpgsql_parse_wordrowtype, plpgsql_parse_wordtype, plpgsql_recognize_err_condition, set_plpgsql_DumpExecTree } from './pl_comp.ts';
import { plpgsql_getdiag_kindname, plpgsql_ns_additem, plpgsql_ns_find_nearest_loop, plpgsql_ns_lookup, plpgsql_ns_lookup_label, plpgsql_ns_pop, plpgsql_ns_push, plpgsql_ns_top } from './pl_funcs.ts';
import { plpgsql_IdentifierLookup, plpgsql_append_source_text, plpgsql_location_to_lineno, plpgsql_peek, plpgsql_peek2, plpgsql_push_back_token, plpgsql_scanner_errposition, plpgsql_token_is_unreserved_keyword, plpgsql_token_length, plpgsql_yyerror, plpgsql_yylex, set_plpgsql_IdentifierLookup } from './pl_scanner.ts';
import { IDENTIFIER_LOOKUP_DECLARE, IDENTIFIER_LOOKUP_EXPR, IDENTIFIER_LOOKUP_NORMAL, PLPGSQL_DTYPE_PROMISE, PLPGSQL_DTYPE_REC, PLPGSQL_DTYPE_RECFIELD, PLPGSQL_DTYPE_ROW, PLPGSQL_DTYPE_VAR, PLPGSQL_GETDIAG_COLUMN_NAME, PLPGSQL_GETDIAG_CONSTRAINT_NAME, PLPGSQL_GETDIAG_CONTEXT, PLPGSQL_GETDIAG_DATATYPE_NAME, PLPGSQL_GETDIAG_ERROR_CONTEXT, PLPGSQL_GETDIAG_ERROR_DETAIL, PLPGSQL_GETDIAG_ERROR_HINT, PLPGSQL_GETDIAG_MESSAGE_TEXT, PLPGSQL_GETDIAG_RETURNED_SQLSTATE, PLPGSQL_GETDIAG_ROUTINE_OID, PLPGSQL_GETDIAG_ROW_COUNT, PLPGSQL_GETDIAG_SCHEMA_NAME, PLPGSQL_GETDIAG_TABLE_NAME, PLPGSQL_LABEL_BLOCK, PLPGSQL_LABEL_LOOP, PLPGSQL_LABEL_OTHER, PLPGSQL_RAISEOPTION_COLUMN, PLPGSQL_RAISEOPTION_CONSTRAINT, PLPGSQL_RAISEOPTION_DATATYPE, PLPGSQL_RAISEOPTION_DETAIL, PLPGSQL_RAISEOPTION_ERRCODE, PLPGSQL_RAISEOPTION_HINT, PLPGSQL_RAISEOPTION_MESSAGE, PLPGSQL_RAISEOPTION_SCHEMA, PLPGSQL_RAISEOPTION_TABLE, PLPGSQL_RESOLVE_COLUMN, PLPGSQL_RESOLVE_ERROR, PLPGSQL_RESOLVE_VARIABLE, PLPGSQL_STMT_ASSERT, PLPGSQL_STMT_ASSIGN, PLPGSQL_STMT_BLOCK, PLPGSQL_STMT_CALL, PLPGSQL_STMT_CASE, PLPGSQL_STMT_CLOSE, PLPGSQL_STMT_COMMIT, PLPGSQL_STMT_DYNEXECUTE, PLPGSQL_STMT_DYNFORS, PLPGSQL_STMT_EXECSQL, PLPGSQL_STMT_EXIT, PLPGSQL_STMT_FETCH, PLPGSQL_STMT_FORC, PLPGSQL_STMT_FOREACH_A, PLPGSQL_STMT_FORI, PLPGSQL_STMT_FORS, PLPGSQL_STMT_GETDIAG, PLPGSQL_STMT_IF, PLPGSQL_STMT_LOOP, PLPGSQL_STMT_OPEN, PLPGSQL_STMT_PERFORM, PLPGSQL_STMT_RAISE, PLPGSQL_STMT_RETURN, PLPGSQL_STMT_RETURN_NEXT, PLPGSQL_STMT_RETURN_QUERY, PLPGSQL_STMT_ROLLBACK, PLPGSQL_STMT_WHILE, PLPGSQL_XCHECK_SHADOWVAR, PLpgSQL_case_when, PLpgSQL_condition, PLpgSQL_diag_item, PLpgSQL_exception, PLpgSQL_exception_block, PLpgSQL_expr, PLpgSQL_if_elsif, PLpgSQL_raise_option, PLpgSQL_row, PLpgSQL_stmt_assert, PLpgSQL_stmt_assign, PLpgSQL_stmt_block, PLpgSQL_stmt_call, PLpgSQL_stmt_case, PLpgSQL_stmt_close, PLpgSQL_stmt_commit, PLpgSQL_stmt_dynexecute, PLpgSQL_stmt_dynfors, PLpgSQL_stmt_execsql, PLpgSQL_stmt_exit, PLpgSQL_stmt_fetch, PLpgSQL_stmt_forc, PLpgSQL_stmt_foreach_a, PLpgSQL_stmt_fori, PLpgSQL_stmt_fors, PLpgSQL_stmt_getdiag, PLpgSQL_stmt_if, PLpgSQL_stmt_loop, PLpgSQL_stmt_open, PLpgSQL_stmt_perform, PLpgSQL_stmt_raise, PLpgSQL_stmt_return, PLpgSQL_stmt_return_next, PLpgSQL_stmt_return_query, PLpgSQL_stmt_rollback, PLpgSQL_stmt_while } from './plpgsql.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, allocArray, allocObjs, arrDiff, byteArray, copyAs, copyNumbers, elemAt, firstOf, memOf, memcpy, memmove, memset, newArray, newBytes, numberTable, numbers, offOf, ptrTo, samePtr, subArr, toInt16, typed } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { strcmp, strlen, strspn } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { TypeName } from '../../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { RawParseMode } from '../../../include/parser/parser.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { IdentifierLookup, PLcword, PLpgSQL_datum, PLpgSQL_nsitem, PLpgSQL_recfield, PLpgSQL_stmt, PLpgSQL_stmt_forq, PLpgSQL_type, PLpgSQL_var, PLpgSQL_variable, PLwdatum, PLword } from './plpgsql.ts';

export const YYINITDEPTH = 200;
export const YYMAXDEPTH = 10000;
export const YYFINAL = 3;
export const YYLAST = 1305;
export const YYNTOKENS = 137;

/** Symbol kind. */

export const YYSYMBOL_YYEMPTY: number = -2;
export const YYSYMBOL_YYEOF: number = 0;
export const YYSYMBOL_YYerror: number = 1;
export const YYSYMBOL_YYUNDEF: number = 2;
export const YYSYMBOL_IDENT: number = 3;
export const YYSYMBOL_UIDENT: number = 4;
export const YYSYMBOL_FCONST: number = 5;
export const YYSYMBOL_SCONST: number = 6;
export const YYSYMBOL_USCONST: number = 7;
export const YYSYMBOL_BCONST: number = 8;
export const YYSYMBOL_XCONST: number = 9;
export const YYSYMBOL_Op: number = 10;
export const YYSYMBOL_ICONST: number = 11;
export const YYSYMBOL_PARAM: number = 12;
export const YYSYMBOL_TYPECAST: number = 13;
export const YYSYMBOL_DOT_DOT: number = 14;
export const YYSYMBOL_COLON_EQUALS: number = 15;
export const YYSYMBOL_EQUALS_GREATER: number = 16;
export const YYSYMBOL_LESS_EQUALS: number = 17;
export const YYSYMBOL_GREATER_EQUALS: number = 18;
export const YYSYMBOL_NOT_EQUALS: number = 19;
export const YYSYMBOL_T_WORD: number = 20;
export const YYSYMBOL_T_CWORD: number = 21;
export const YYSYMBOL_T_DATUM: number = 22;
export const YYSYMBOL_LESS_LESS: number = 23;
export const YYSYMBOL_GREATER_GREATER: number = 24;
export const YYSYMBOL_K_ABSOLUTE: number = 25;
export const YYSYMBOL_K_ALIAS: number = 26;
export const YYSYMBOL_K_ALL: number = 27;
export const YYSYMBOL_K_AND: number = 28;
export const YYSYMBOL_K_ARRAY: number = 29;
export const YYSYMBOL_K_ASSERT: number = 30;
export const YYSYMBOL_K_BACKWARD: number = 31;
export const YYSYMBOL_K_BEGIN: number = 32;
export const YYSYMBOL_K_BY: number = 33;
export const YYSYMBOL_K_CALL: number = 34;
export const YYSYMBOL_K_CASE: number = 35;
export const YYSYMBOL_K_CHAIN: number = 36;
export const YYSYMBOL_K_CLOSE: number = 37;
export const YYSYMBOL_K_COLLATE: number = 38;
export const YYSYMBOL_K_COLUMN: number = 39;
export const YYSYMBOL_K_COLUMN_NAME: number = 40;
export const YYSYMBOL_K_COMMIT: number = 41;
export const YYSYMBOL_K_CONSTANT: number = 42;
export const YYSYMBOL_K_CONSTRAINT: number = 43;
export const YYSYMBOL_K_CONSTRAINT_NAME: number = 44;
export const YYSYMBOL_K_CONTINUE: number = 45;
export const YYSYMBOL_K_CURRENT: number = 46;
export const YYSYMBOL_K_CURSOR: number = 47;
export const YYSYMBOL_K_DATATYPE: number = 48;
export const YYSYMBOL_K_DEBUG: number = 49;
export const YYSYMBOL_K_DECLARE: number = 50;
export const YYSYMBOL_K_DEFAULT: number = 51;
export const YYSYMBOL_K_DETAIL: number = 52;
export const YYSYMBOL_K_DIAGNOSTICS: number = 53;
export const YYSYMBOL_K_DO: number = 54;
export const YYSYMBOL_K_DUMP: number = 55;
export const YYSYMBOL_K_ELSE: number = 56;
export const YYSYMBOL_K_ELSIF: number = 57;
export const YYSYMBOL_K_END: number = 58;
export const YYSYMBOL_K_ERRCODE: number = 59;
export const YYSYMBOL_K_ERROR: number = 60;
export const YYSYMBOL_K_EXCEPTION: number = 61;
export const YYSYMBOL_K_EXECUTE: number = 62;
export const YYSYMBOL_K_EXIT: number = 63;
export const YYSYMBOL_K_FETCH: number = 64;
export const YYSYMBOL_K_FIRST: number = 65;
export const YYSYMBOL_K_FOR: number = 66;
export const YYSYMBOL_K_FOREACH: number = 67;
export const YYSYMBOL_K_FORWARD: number = 68;
export const YYSYMBOL_K_FROM: number = 69;
export const YYSYMBOL_K_GET: number = 70;
export const YYSYMBOL_K_HINT: number = 71;
export const YYSYMBOL_K_IF: number = 72;
export const YYSYMBOL_K_IMPORT: number = 73;
export const YYSYMBOL_K_IN: number = 74;
export const YYSYMBOL_K_INFO: number = 75;
export const YYSYMBOL_K_INSERT: number = 76;
export const YYSYMBOL_K_INTO: number = 77;
export const YYSYMBOL_K_IS: number = 78;
export const YYSYMBOL_K_LAST: number = 79;
export const YYSYMBOL_K_LOG: number = 80;
export const YYSYMBOL_K_LOOP: number = 81;
export const YYSYMBOL_K_MERGE: number = 82;
export const YYSYMBOL_K_MESSAGE: number = 83;
export const YYSYMBOL_K_MESSAGE_TEXT: number = 84;
export const YYSYMBOL_K_MOVE: number = 85;
export const YYSYMBOL_K_NEXT: number = 86;
export const YYSYMBOL_K_NO: number = 87;
export const YYSYMBOL_K_NOT: number = 88;
export const YYSYMBOL_K_NOTICE: number = 89;
export const YYSYMBOL_K_NULL: number = 90;
export const YYSYMBOL_K_OPEN: number = 91;
export const YYSYMBOL_K_OPTION: number = 92;
export const YYSYMBOL_K_OR: number = 93;
export const YYSYMBOL_K_PERFORM: number = 94;
export const YYSYMBOL_K_PG_CONTEXT: number = 95;
export const YYSYMBOL_K_PG_DATATYPE_NAME: number = 96;
export const YYSYMBOL_K_PG_EXCEPTION_CONTEXT: number = 97;
export const YYSYMBOL_K_PG_EXCEPTION_DETAIL: number = 98;
export const YYSYMBOL_K_PG_EXCEPTION_HINT: number = 99;
export const YYSYMBOL_K_PG_ROUTINE_OID: number = 100;
export const YYSYMBOL_K_PRINT_STRICT_PARAMS: number = 101;
export const YYSYMBOL_K_PRIOR: number = 102;
export const YYSYMBOL_K_QUERY: number = 103;
export const YYSYMBOL_K_RAISE: number = 104;
export const YYSYMBOL_K_RELATIVE: number = 105;
export const YYSYMBOL_K_RETURN: number = 106;
export const YYSYMBOL_K_RETURNED_SQLSTATE: number = 107;
export const YYSYMBOL_K_REVERSE: number = 108;
export const YYSYMBOL_K_ROLLBACK: number = 109;
export const YYSYMBOL_K_ROW_COUNT: number = 110;
export const YYSYMBOL_K_ROWTYPE: number = 111;
export const YYSYMBOL_K_SCHEMA: number = 112;
export const YYSYMBOL_K_SCHEMA_NAME: number = 113;
export const YYSYMBOL_K_SCROLL: number = 114;
export const YYSYMBOL_K_SLICE: number = 115;
export const YYSYMBOL_K_SQLSTATE: number = 116;
export const YYSYMBOL_K_STACKED: number = 117;
export const YYSYMBOL_K_STRICT: number = 118;
export const YYSYMBOL_K_TABLE: number = 119;
export const YYSYMBOL_K_TABLE_NAME: number = 120;
export const YYSYMBOL_K_THEN: number = 121;
export const YYSYMBOL_K_TO: number = 122;
export const YYSYMBOL_K_TYPE: number = 123;
export const YYSYMBOL_K_USE_COLUMN: number = 124;
export const YYSYMBOL_K_USE_VARIABLE: number = 125;
export const YYSYMBOL_K_USING: number = 126;
export const YYSYMBOL_K_VARIABLE_CONFLICT: number = 127;
export const YYSYMBOL_K_WARNING: number = 128;
export const YYSYMBOL_K_WHEN: number = 129;
export const YYSYMBOL_K_WHILE: number = 130;
export const YYSYMBOL_131_: number = 131;
export const YYSYMBOL_132_: number = 132;
export const YYSYMBOL_133_: number = 133;
export const YYSYMBOL_134_: number = 134;
export const YYSYMBOL_135_: number = 135;
export const YYSYMBOL_136_: number = 136;
export const YYSYMBOL_YYACCEPT: number = 137;
export const YYSYMBOL_pl_function: number = 138;
export const YYSYMBOL_comp_options: number = 139;
export const YYSYMBOL_comp_option: number = 140;
export const YYSYMBOL_option_value: number = 141;
export const YYSYMBOL_opt_semi: number = 142;
export const YYSYMBOL_pl_block: number = 143;
export const YYSYMBOL_decl_sect: number = 144;
export const YYSYMBOL_decl_start: number = 145;
export const YYSYMBOL_decl_stmts: number = 146;
export const YYSYMBOL_decl_stmt: number = 147;
export const YYSYMBOL_decl_statement: number = 148;
export const YYSYMBOL_149_1: number = 149;
export const YYSYMBOL_opt_scrollable: number = 150;
export const YYSYMBOL_decl_cursor_query: number = 151;
export const YYSYMBOL_decl_cursor_args: number = 152;
export const YYSYMBOL_decl_cursor_arglist: number = 153;
export const YYSYMBOL_decl_cursor_arg: number = 154;
export const YYSYMBOL_decl_is_for: number = 155;
export const YYSYMBOL_decl_aliasitem: number = 156;
export const YYSYMBOL_decl_varname: number = 157;
export const YYSYMBOL_decl_const: number = 158;
export const YYSYMBOL_decl_datatype: number = 159;
export const YYSYMBOL_decl_collate: number = 160;
export const YYSYMBOL_decl_notnull: number = 161;
export const YYSYMBOL_decl_defval: number = 162;
export const YYSYMBOL_decl_defkey: number = 163;
export const YYSYMBOL_assign_operator: number = 164;
export const YYSYMBOL_proc_sect: number = 165;
export const YYSYMBOL_proc_stmt: number = 166;
export const YYSYMBOL_stmt_perform: number = 167;
export const YYSYMBOL_stmt_call: number = 168;
export const YYSYMBOL_stmt_assign: number = 169;
export const YYSYMBOL_stmt_getdiag: number = 170;
export const YYSYMBOL_getdiag_area_opt: number = 171;
export const YYSYMBOL_getdiag_list: number = 172;
export const YYSYMBOL_getdiag_list_item: number = 173;
export const YYSYMBOL_getdiag_item: number = 174;
export const YYSYMBOL_getdiag_target: number = 175;
export const YYSYMBOL_stmt_if: number = 176;
export const YYSYMBOL_stmt_elsifs: number = 177;
export const YYSYMBOL_stmt_else: number = 178;
export const YYSYMBOL_stmt_case: number = 179;
export const YYSYMBOL_opt_expr_until_when: number = 180;
export const YYSYMBOL_case_when_list: number = 181;
export const YYSYMBOL_case_when: number = 182;
export const YYSYMBOL_opt_case_else: number = 183;
export const YYSYMBOL_stmt_loop: number = 184;
export const YYSYMBOL_stmt_while: number = 185;
export const YYSYMBOL_stmt_for: number = 186;
export const YYSYMBOL_for_control: number = 187;
export const YYSYMBOL_for_variable: number = 188;
export const YYSYMBOL_stmt_foreach_a: number = 189;
export const YYSYMBOL_foreach_slice: number = 190;
export const YYSYMBOL_stmt_exit: number = 191;
export const YYSYMBOL_exit_type: number = 192;
export const YYSYMBOL_stmt_return: number = 193;
export const YYSYMBOL_stmt_raise: number = 194;
export const YYSYMBOL_stmt_assert: number = 195;
export const YYSYMBOL_loop_body: number = 196;
export const YYSYMBOL_stmt_execsql: number = 197;
export const YYSYMBOL_stmt_dynexecute: number = 198;
export const YYSYMBOL_stmt_open: number = 199;
export const YYSYMBOL_stmt_fetch: number = 200;
export const YYSYMBOL_stmt_move: number = 201;
export const YYSYMBOL_opt_fetch_direction: number = 202;
export const YYSYMBOL_stmt_close: number = 203;
export const YYSYMBOL_stmt_null: number = 204;
export const YYSYMBOL_stmt_commit: number = 205;
export const YYSYMBOL_stmt_rollback: number = 206;
export const YYSYMBOL_opt_transaction_chain: number = 207;
export const YYSYMBOL_cursor_variable: number = 208;
export const YYSYMBOL_exception_sect: number = 209;
export const YYSYMBOL_210_2: number = 210;
export const YYSYMBOL_proc_exceptions: number = 211;
export const YYSYMBOL_proc_exception: number = 212;
export const YYSYMBOL_proc_conditions: number = 213;
export const YYSYMBOL_proc_condition: number = 214;
export const YYSYMBOL_expr_until_semi: number = 215;
export const YYSYMBOL_expr_until_then: number = 216;
export const YYSYMBOL_expr_until_loop: number = 217;
export const YYSYMBOL_opt_block_label: number = 218;
export const YYSYMBOL_opt_loop_label: number = 219;
export const YYSYMBOL_opt_label: number = 220;
export const YYSYMBOL_opt_exitcond: number = 221;
export const YYSYMBOL_any_identifier: number = 222;
export const YYSYMBOL_unreserved_keyword: number = 223;
export const YYENOMEM: number = -2;

export type yysymbol_kind_t = number;

export type yytype_int8 = number;

export type yytype_int16 = number;

export type yytype_uint8 = number;

export type yytype_uint16 = number;

export type yy_state_t = number;

export type yy_state_fast_t = number;

export class sql_error_callback_arg extends Struct {
  location: number = 0;
  yyscanner: any = null;
  $copy(s: any): void { this.location = s.location; this.yyscanner = s.yyscanner; }
  $clear(): void { this.location = 0; this.yyscanner = null; }
  static at(p: sql_error_callback_arg, i: number): sql_error_callback_arg { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["location", 0, "i32", 0], ["yyscanner", 8, "ptr", 0]];
}

/** A type that is properly aligned for any stack member. */
export class yyalloc extends Struct {
  yyss_alloc: number = 0;
  $yyvs_alloc: YYSTYPE = undefined;
  get yyvs_alloc(): YYSTYPE { return (this.$yyvs_alloc ??= new YYSTYPE()); }
  set yyvs_alloc(v: YYSTYPE) { this.yyvs_alloc.$set(v); }
  yyls_alloc: number = 0;
  $copy(s: any): void { this.yyss_alloc = s.yyss_alloc; if (s.$yyvs_alloc !== undefined) this.yyvs_alloc.$set(s.$yyvs_alloc); this.yyls_alloc = s.yyls_alloc; }
  $clear(): void { this.yyss_alloc = 0; this.$yyvs_alloc = undefined; this.yyls_alloc = 0; }
  static at(p: yyalloc, i: number): yyalloc { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["yyss_alloc", 0, "i16", 0], ["yyvs_alloc", 0, "lazy", 0], ["yyls_alloc", 0, "i32", 0]];
}

// Bison implementation for Yacc-like parsers in C
//
// Copyright (C) 1984, 1989-1990, 2000-2015, 2018-2021 Free Software Foundation,
// Inc.
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU General Public License for more details.
//
// You should have received a copy of the GNU General Public License
// along with this program.  If not, see <https://www.gnu.org/licenses/>.
// As a special exception, you may create a larger work that contains
// part or all of the Bison parser skeleton and distribute that work
// under terms of your choice, so long as that work isn't itself a
// parser generator using the skeleton or a modified version thereof
// as a parser skeleton.  Alternatively, if you modify or redistribute
// the parser skeleton itself, you may (at your option) remove this
// special exception, which will cause the skeleton and the resulting
// Bison output files to be licensed under the GNU General Public
// License without this special exception.
//
// This special exception was added by the Free Software Foundation in
// version 2.2 of Bison.
// C LALR(1) parser skeleton written by Richard Stallman, by
// simplifying the original so-called "semantic" parser.
// DO NOT RELY ON FEATURES THAT ARE NOT DOCUMENTED in the manual,
// especially those whose name start with YY_ or yy_.  They are
// private implementation details that can be changed or removed.
// All symbols defined below should begin with yy or YY, to avoid
// infringing on user name space.  This should be done even for local
// variables, as they might otherwise be expanded by user macros.
// There are some unavoidable exceptions within include files to
// define necessary library symbols; they are noted "INFRINGES ON
// USER NAME SPACE" below.
// Identify Bison output, and Bison version.
// Bison version string.
// Skeleton name.
// Pure parsers.
// Push parsers.
// Pull parsers.
// Substitute the variable and function names.
// First part of user prologue.
// pl_gram.y      - Parser for the PL/pgSQL procedural language
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/pl/plpgsql/src/pl_gram.y
// Location tracking support --- simpler than bison's default
// Bison doesn't allocate anything that needs to live across parser calls,
// so we can easily have it use palloc instead of malloc.  This prevents
// memory leaks if we error out during parsing.
// need forward reference for tok_is_keyword
// Symbol kind.
// "end of file"
// error
// "invalid token"
// IDENT
// UIDENT
// FCONST
// SCONST
// USCONST
// BCONST
// XCONST
// Op
// ICONST
// PARAM
// TYPECAST
// DOT_DOT
// COLON_EQUALS
// EQUALS_GREATER
// LESS_EQUALS
// GREATER_EQUALS
// NOT_EQUALS
// T_WORD
// T_CWORD
// T_DATUM
// LESS_LESS
// GREATER_GREATER
// K_ABSOLUTE
// K_ALIAS
// K_ALL
// K_AND
// K_ARRAY
// K_ASSERT
// K_BACKWARD
// K_BEGIN
// K_BY
// K_CALL
// K_CASE
// K_CHAIN
// K_CLOSE
// K_COLLATE
// K_COLUMN
// K_COLUMN_NAME
// K_COMMIT
// K_CONSTANT
// K_CONSTRAINT
// K_CONSTRAINT_NAME
// K_CONTINUE
// K_CURRENT
// K_CURSOR
// K_DATATYPE
// K_DEBUG
// K_DECLARE
// K_DEFAULT
// K_DETAIL
// K_DIAGNOSTICS
// K_DO
// K_DUMP
// K_ELSE
// K_ELSIF
// K_END
// K_ERRCODE
// K_ERROR
// K_EXCEPTION
// K_EXECUTE
// K_EXIT
// K_FETCH
// K_FIRST
// K_FOR
// K_FOREACH
// K_FORWARD
// K_FROM
// K_GET
// K_HINT
// K_IF
// K_IMPORT
// K_IN
// K_INFO
// K_INSERT
// K_INTO
// K_IS
// K_LAST
// K_LOG
// K_LOOP
// K_MERGE
// K_MESSAGE
// K_MESSAGE_TEXT
// K_MOVE
// K_NEXT
// K_NO
// K_NOT
// K_NOTICE
// K_NULL
// K_OPEN
// K_OPTION
// K_OR
// K_PERFORM
// K_PG_CONTEXT
// K_PG_DATATYPE_NAME
// K_PG_EXCEPTION_CONTEXT
// K_PG_EXCEPTION_DETAIL
// K_PG_EXCEPTION_HINT
// K_PG_ROUTINE_OID
// K_PRINT_STRICT_PARAMS
// K_PRIOR
// K_QUERY
// K_RAISE
// K_RELATIVE
// K_RETURN
// K_RETURNED_SQLSTATE
// K_REVERSE
// K_ROLLBACK
// K_ROW_COUNT
// K_ROWTYPE
// K_SCHEMA
// K_SCHEMA_NAME
// K_SCROLL
// K_SLICE
// K_SQLSTATE
// K_STACKED
// K_STRICT
// K_TABLE
// K_TABLE_NAME
// K_THEN
// K_TO
// K_TYPE
// K_USE_COLUMN
// K_USE_VARIABLE
// K_USING
// K_VARIABLE_CONFLICT
// K_WARNING
// K_WHEN
// K_WHILE
// '#'
// ';'
// '('
// ')'
// ','
// '='
// $accept
// pl_function
// comp_options
// comp_option
// option_value
// opt_semi
// pl_block
// decl_sect
// decl_start
// decl_stmts
// decl_stmt
// decl_statement
// $@1
// opt_scrollable
// decl_cursor_query
// decl_cursor_args
// decl_cursor_arglist
// decl_cursor_arg
// decl_is_for
// decl_aliasitem
// decl_varname
// decl_const
// decl_datatype
// decl_collate
// decl_notnull
// decl_defval
// decl_defkey
// assign_operator
// proc_sect
// proc_stmt
// stmt_perform
// stmt_call
// stmt_assign
// stmt_getdiag
// getdiag_area_opt
// getdiag_list
// getdiag_list_item
// getdiag_item
// getdiag_target
// stmt_if
// stmt_elsifs
// stmt_else
// stmt_case
// opt_expr_until_when
// case_when_list
// case_when
// opt_case_else
// stmt_loop
// stmt_while
// stmt_for
// for_control
// for_variable
// stmt_foreach_a
// foreach_slice
// stmt_exit
// exit_type
// stmt_return
// stmt_raise
// stmt_assert
// loop_body
// stmt_execsql
// stmt_dynexecute
// stmt_open
// stmt_fetch
// stmt_move
// opt_fetch_direction
// stmt_close
// stmt_null
// stmt_commit
// stmt_rollback
// opt_transaction_chain
// cursor_variable
// exception_sect
// @2
// proc_exceptions
// proc_exception
// proc_conditions
// proc_condition
// expr_until_semi
// expr_until_then
// expr_until_loop
// opt_block_label
// opt_loop_label
// opt_label
// opt_exitcond
// any_identifier
// unreserved_keyword
// On compilers that do not define __PTRDIFF_MAX__ etc., make sure
// <limits.h> and (if available) <stdint.h> are included
// so that the code can choose integer types of a good width.
// Narrow types that promote to a signed type and that can represent a
// signed or unsigned integer of at least N bits.  In tables they can
// save space and decrease cache pressure.  Promoting to a signed type
// helps avoid bugs in integer arithmetic.
// Work around bug in HP-UX 11.23, which defines these macros
// incorrectly for preprocessor constants.  This workaround can likely
// be removed in 2023, as HPE has promised support for HP-UX 11.23
// (aka HP-UX 11i v2) only through the end of 2022; see Table 2 of
// <https://h20195.www2.hpe.com/V2/getpdf.aspx/4AA4-7673ENW.pdf>.
// Stored state numbers (used for stacks).
// State numbers in computations.
// Suppress unused-variable warnings by "using" E.
// Suppress an incorrect diagnostic about yylval being uninitialized.
// The parser invokes alloca or malloc; define the necessary symbols.
// !defined yyoverflow
// A type that is properly aligned for any stack member.
// The size of the maximum gap between one aligned stack and the next.
// The size of an array large to enough to hold all stacks, each with
// N elements.
// Relocate STACK from its old location to the new one.  The
// local variables YYSIZE and YYSTACKSIZE give the old and new number of
// elements in the stack, and YYPTR gives the new location of the
// stack.  Advance YYPTR to a properly aligned location for the next
// stack.
// Copy COUNT objects from SRC to DST.  The source and destination do
// not overlap.
// !YYCOPY_NEEDED
// YYFINAL -- State number of the termination state.
// YYLAST -- Last index in YYTABLE.
// YYNTOKENS -- Number of terminals.
// YYNNTS -- Number of nonterminals.
// YYNRULES -- Number of rules.
// YYNSTATES -- Number of states.
// YYMAXUTOK -- Last valid token kind.
// YYTRANSLATE(TOKEN-NUM) -- Symbol number corresponding to TOKEN-NUM
// as returned by yylex, with out-of-bounds checking.
// YYTRANSLATE[TOKEN-NUM] -- Symbol number corresponding to TOKEN-NUM
// as returned by yylex.
export const yytranslate: Ptr = byteArray([0, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 131, 2, 2, 2, 2, 133, 134, 2, 2, 135, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 132, 2, 136, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99, 100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114, 115, 116, 117, 118, 119, 120, 121, 122, 123, 124, 125, 126, 127, 128, 129, 130], 386);

// Accessing symbol of state STATE.
// YYPACT[STATE-NUM] -- Index in YYTABLE of the portion describing
// STATE-NUM.
export const yypact: Arr<number> = numberTable("i16", 336, "yeoiB6FqcwnCmvBmYoSsNCufBzCslBqlBwgBwvC21CmaBB85B65BBFs7Eq7EwnCunC85B65BAsdqdBBwnCunCBAskBwC6mBBDsZqZBC0Z4KqkBBA8mB2MiaBJwnCunCBJwjB2JgP2oBojBmjBoemegmB-lBopB-MmcBA0csBmBY8GqkBAomBmmBskBqkBA4d2dsVqVwnC6gBAymBBAk1Ci1CAgpB6JifwZuZBA8pB6pBwnC-pBud8kB0DsiD-rD6eBGwlBmFsjEyjFBBgf-eofwjCi-BykBBA0pBypBoVmVBE0VyVkdQydBBsuByHSimBAo9DqhD6bBAolBmII0uEi_D4aunCAwoBuoBBCgqB-pB4tB4ZywB6WBIkhBihBssBqsBAk0Fi0F8oB6oB8hB6hBo9Dm9DBAkzEixD-hBBC");

// YYDEFACT[STATE-NUM] -- Default reduction number in state STATE-NUM.
// Performed when YYTABLE does not specify something else to do.  Zero
// means the default is an error.
export const yydefact: Ptr = byteArray([3, 0, 161, 1, 0, 0, 4, 12, 0, 15, 169, 171, 172, 173, 174, 175, 176, 177, 178, 179, 180, 181, 182, 183, 184, 185, 186, 187, 188, 189, 190, 191, 192, 193, 194, 195, 196, 197, 198, 199, 200, 201, 202, 203, 204, 205, 206, 207, 208, 209, 210, 211, 212, 213, 214, 215, 216, 217, 218, 219, 220, 221, 222, 223, 224, 225, 226, 227, 228, 229, 230, 231, 232, 233, 234, 235, 236, 237, 238, 239, 240, 241, 242, 243, 244, 245, 246, 247, 248, 249, 250, 251, 252, 253, 254, 255, 0, 170, 0, 0, 0, 13, 2, 59, 18, 16, 162, 5, 10, 6, 11, 7, 9, 8, 163, 42, 0, 22, 17, 20, 21, 44, 43, 132, 133, 88, 0, 127, 86, 106, 0, 145, 124, 87, 150, 134, 123, 138, 90, 159, 129, 130, 131, 138, 0, 0, 85, 126, 125, 145, 0, 60, 75, 76, 62, 77, 63, 64, 65, 66, 67, 68, 69, 165, 70, 71, 72, 73, 74, 78, 79, 80, 81, 82, 83, 84, 0, 0, 0, 19, 0, 45, 0, 30, 0, 46, 0, 0, 147, 148, 146, 0, 0, 0, 0, 0, 91, 92, 0, 59, 0, 140, 135, 0, 61, 0, 166, 165, 0, 0, 59, 160, 23, 0, 29, 26, 47, 164, 159, 110, 108, 139, 143, 0, 141, 0, 151, 153, 0, 0, 163, 0, 142, 158, 167, 122, 14, 117, 118, 116, 59, 0, 120, 163, 112, 59, 39, 41, 0, 40, 32, 0, 51, 59, 59, 107, 0, 144, 0, 156, 157, 152, 136, 98, 99, 97, 0, 94, 0, 103, 137, 168, 114, 115, 0, 0, 0, 113, 25, 0, 0, 48, 50, 49, 0, 0, 163, 163, 0, 0, 59, 89, 0, 58, 57, 96, 59, 159, 0, 121, 0, 165, 0, 34, 46, 38, 37, 31, 52, 56, 53, 24, 54, 55, 0, 155, 163, 93, 95, 163, 59, 0, 160, 0, 33, 0, 36, 27, 105, 163, 0, 59, 128, 35, 100, 119], 336);

// YYPGOTO[NTERM-NUM].
export const yypgoto: Arr<number> = new Int16Array([-245, -245, -245, -245, -245, -245, 159, -245, -245, -245, 44, -245, -245, -245, -245, -245, -245, -162, -245, -245, -244, -245, -139, -245, -245, -245, -245, -119, -97, -245, -245, -245, -245, -245, -245, -245, -125, -245, -245, -245, -245, -245, -245, -245, -245, -50, -245, -245, -245, -245, -245, -38, -245, -245, -245, -245, -245, -245, -245, -223, -245, -245, -245, -245, -245, 32, -245, -245, -245, -245, 21, -131, -245, -245, -245, -49, -245, -113, -245, -210, -144, -245, -245, -194, -245, -4, -98]);

// YYDEFGOTO[NTERM-NUM].
export const yydefgoto: Arr<number> = new Int16Array([0, 1, 2, 6, 109, 102, 150, 8, 105, 118, 119, 120, 250, 184, 327, 280, 302, 303, 307, 248, 121, 185, 216, 252, 285, 311, 312, 295, 243, 151, 152, 153, 154, 155, 198, 266, 267, 318, 268, 156, 269, 298, 157, 187, 219, 220, 256, 158, 159, 160, 240, 241, 161, 275, 162, 163, 164, 165, 166, 244, 167, 168, 169, 170, 171, 195, 172, 173, 174, 175, 193, 191, 176, 194, 226, 227, 258, 259, 271, 199, 245, 9, 177, 205, 235, 206, 97]);

// YYTABLE[YYPACT[STATE-NUM]] -- What to do in state STATE-NUM.  If
// positive, shift that token.  If negative, reduce the rule whose
// number is the opposite.  If YYTABLE_NINF, syntax error.
export const yytable: Arr<number> = numberTable("i16", 1306, "gM4B8WAiM-X4NgBsQmQFB4NmEwGmJwLkCmUSqjB42BySEmCsC4JE2ZgQsLiF-J8DwVm6B4QkqB26BghBSgOyJwV2zB8xB6xB0yBE2YwEFAqlBsxBkJmZoQ-LkT-SEgT-H6K8FFAkFuPsE4WE2W4GiMoKuJ4EE8TiKyJsLFAkK2MmNEoMmB2G0FuFgHMmHoOFAqEiC2D0DMwNwB2OEOuEyVgcwCuDMypBs0ByKoDiIwNA2HkDUwBC2SFBgSgBY8BuC0CyV4V25B06BuWE8T2TgXcE6X0YyF8F2YoTE0FI69BgVwVoT-YkYyBQ66BkzBuG8EqNFA8HsO2G4IqpBoR-BkCEuRA0RyRBC4R4VunB8R6RBA8nB6VEiSAoSmSBGsSqSwSuSA0SySwgBugBkpBipBBAoPmPBHsOyhBoTwOuOwBEyB4BFBiCAoCmCsCFL0KuKFCyE4E2E8EFEyFwgB2a2F8FE-FkGiGoGEqGwGFA2G8GFDuH0HyH4HE6HgIFYmLAsLFAyL4LEyKmBsBqBAwBEyB4BFBiCAoCmCsCFL-DkEFCyE4E2E8EFEyFA4F2F8FE-FkGiGoGEqGwGFA2G8GFDuH0HyH4HE6HgIFYmLAsLFAyL4LE8SE6eBAwBEyB4BFBiCAoCmCsCFL-DkEFCyE4E2E8EFEyFA4F2F8FE-FkGiGoGEqGwGFA2G8GFDuH0HyH4HE6HgIFYmLAsLFAyL4LEoXEmjBBAwBEyB4BFBiCAoCmCsCFL-DkEFCyE4E2E8EFEyFA4F2F8FE-FkGiGoGEqGwGFA2G8GFDuH0HyH4HE6HgIFYmLAsLFA8B2BE6LAwBEyB4BFBiCAoCmCsCFL-DkEFCyE4E2E8EFEyFA4F2F8FE-FkGiGoGEqGwGFA2G8GFDuH0HyH4HE6HgIFYmLAsLFA4CyCE6LAwBEyB4BFBiCAoCmCsCFL-DkEFCyE4E2E8EFEyFA4F2F8FE-FkGiGoGEqGwGFA2G8GFDuH0HyH4HE6HgIFYmLAsLFAyL4LEwDFB2PBD8P6PiUkUgQEiQoQmQBAsQqQBAwQuQBBiUkUBA0QyQyMBA0MBA8QFAiRBCoRmRsREuRA0RyRBC4R2RA8RuCFBoCEiSAoSmS8P6PiUkUgQEiQoQkCqSwSiCqQ0SySwQuQBBiUkUBA0QyQ2MBA4MBA8QFAiRBCoRmRsREuRA0RyRBC4R2RA8RuCFBoCEiSAoSmS8P6PiUkUgQEiQoQkCqSwSiCqQ0SySwQuQBBiUkUBA0QyQBAyS0SA4QFBiRBCoRmRsREuRA0RyRBC4R2RA8RuCFBoCEiSAoSmS8P6PiUkUgQEiQoQkCqSwSiCqQ0SySwQuQBBiUkUBA0QyQBAwiBuiBBA8QFAiRBCoRmRsREuRA0RyRBC4R2RA8RuCFBoCEiSAoSmS8P6PiUkUgQEiQoQkCqSwSiCqQ0SySwQuQBBiUkUBA0QyQBA6N8NBA8QFAiRBCoRmRsREuRA0RyRBC4R2RA8RuCFBoCEiSAoSmS8P6PiUkUgQEiQoQkCqSwSiCqQ0SySwQuQBBiUkUBA0QyQBA-MgNBA8QFAiRBCoRmRsREuRA0RyRBC4R2RA8R6RBBgSEiSAoSmSBGsSqSwSuSA0S");
export const yycheck: Arr<number> = numberTable("i16", 1306, "Q8LuKA8D6CgKIkO2YFBgX2HiL2D4aqS6HgL2K0aqaEkD6C0DEqIkFSYoL6Kod6e8BQCmCwHqBqDwBmBkI6HGEwF6EFA2B8JqGuDoK2H4HuHE4HwH6O-GFAoWiSsDwGEmGgEoB-E6HoIEod2dcmJFAsiB-USEUIuDuJ4JoDmJsGiLFAkWyQgGmL8C4f4DqmBkN6BI8B2JgUiKAKMKqLgLoBAO-LkF4EiF2GFB0NAuFyJoPqHuFsGiGoH-GE8CyCG8CyDwBsL8OqWqDgaEmPAmK-FwO8Z6hBofqCcmdkU2IwHqSFA8JoS6HgMqoB8Ika6ZEmJA0JyJBCsKgaqkB4K2KBAklB2ZEuLA8L6LBGkNiNsNqNA4N2NocmckoBioBBA4oB2oBBH0C0NmQgD-CoDEqD0DFB-DAsEqE0EFR-GoHmHwHFEmIokBybyI8IE-IoJmJwJEyJ8JFAiKsKFD-KoLmLwLEyL8LFYiPAwPFA2PgQEuNyC8C6CAoDEqD0DFB-DAsEqE0EFLmGwGFC-GoHmHwHFEmIA0IyI8IE-IoJmJwJEyJ8JFAiKsKFD-KoLmLwLEyL8LFYiPAwPFA2PgQEuNE2CBAoDEqD0DFB-DAsEqE0EFLmGwGFC-GoHmHwHFEmIA0IyI8IE-IoJmJwJEyJ8JFAiKsKFD-KoLmLwLEyL8LFYiPAwPFA2PgQEuNE2CBAoDEqD0DFB-DAsEqE0EFLmGwGFC-GoHmHwHFEmIA0IyI8IE-IoJmJwJEyJ8JFAiKsKFD-KoLmLwLEyL8LFYiPAwPFAiNsNEiQAoDEqD0DFB-DAsEqE0EFLmGwGFC-GoHmHwHFEmIA0IyI8IE-IoJmJwJEyJ8JFAiKsKFD-KoLmLwLEyL8LFYiPAwPFAiNsNEiQAoDEqD0DFB-DAsEqE0EFLmGwGFC-GoHmHwHFEmIA0IyI8IE-IoJmJwJEyJ8JFAiKsKFD-KoLmLwLEyL8LFYiPAwPFA2PgQEuNFB-CBD8D6DkEiEsEEuE4E2EBAoFmFBA4F2FBBsGqGBA8G6GkHFAqHBA8HFAiIBC8I6IkJEmJA0JyJBCsKqKA4KiIFBsIEuLA8L6L8D6DkEiEsEEuE4EsIiNsNiImF4N2N4F2FBBsGqGBA8G6GkHFAqHBA8HFAiIBC8I6IkJEmJA0JyJBCsKqKA4KiIFBsIEuLA8L6L8D6DkEiEsEEuE4EsIiNsNiImF4N2N4F2FBBsGqGBA8G6GBAsHqHA4HFBiIBC8I6IkJEmJA0JyJBCsKqKA4KiIFBsIEuLA8L6L8D6DkEiEsEEuE4EsIiNsNiImF4N2N4F2FBBsGqGBA8G6GBAsHqHBA8HFAiIBC8I6IkJEmJA0JyJBCsKqKA4KiIFBsIEuLA8L6L8D6DkEiEsEEuE4EsIiNsNiImF4N2N4F2FBBsGqGBA8G6GBAsHqHBA8HFAiIBC8I6IkJEmJA0JyJBCsKqKA4KiIFBsIEuLA8L6L8D6DkEiEsEEuE4EsIiNsNiImF4N2N4F2FBBsGqGBA8G6GBAsHqHBA8HFAiIBC8I6IkJEmJA0JyJBCsKqKA4K2KBBsLEuLA8L6LBGkNiNsNqNA4N");

// YYSTOS[STATE-NUM] -- The symbol kind of the accessing symbol of
// state STATE-NUM.
export const yystos: Ptr = byteArray([0, 138, 139, 0, 23, 131, 140, 143, 144, 218, 20, 22, 25, 26, 28, 29, 30, 31, 34, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 51, 52, 53, 54, 55, 57, 59, 60, 61, 62, 63, 64, 65, 68, 70, 71, 73, 75, 76, 78, 79, 80, 82, 83, 84, 85, 86, 87, 89, 91, 92, 94, 95, 96, 97, 98, 99, 100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114, 115, 116, 117, 118, 119, 120, 123, 124, 125, 127, 128, 222, 223, 92, 101, 127, 132, 142, 32, 50, 145, 24, 55, 20, 141, 223, 60, 124, 125, 165, 20, 23, 50, 146, 147, 148, 157, 223, 20, 21, 22, 23, 30, 34, 35, 37, 41, 45, 54, 61, 62, 63, 64, 70, 72, 73, 76, 82, 85, 90, 91, 94, 104, 106, 109, 143, 166, 167, 168, 169, 170, 176, 179, 184, 185, 186, 189, 191, 192, 193, 194, 195, 197, 198, 199, 200, 201, 203, 204, 205, 206, 209, 219, 222, 147, 26, 42, 87, 114, 150, 158, 222, 180, 20, 21, 22, 208, 28, 207, 210, 202, 46, 117, 171, 216, 202, 132, 208, 207, 132, 220, 222, 58, 66, 67, 81, 130, 24, 66, 114, 47, 159, 24, 129, 181, 182, 132, 36, 87, 132, 129, 211, 212, 208, 53, 165, 208, 132, 129, 132, 221, 220, 20, 21, 22, 187, 188, 188, 165, 196, 217, 20, 21, 156, 223, 149, 38, 160, 216, 56, 182, 183, 36, 213, 214, 222, 212, 77, 20, 21, 22, 172, 173, 175, 177, 132, 215, 196, 74, 115, 190, 58, 196, 132, 133, 152, 20, 21, 223, 88, 161, 165, 165, 58, 93, 121, 132, 135, 15, 136, 164, 56, 57, 178, 11, 74, 81, 153, 154, 157, 66, 78, 155, 90, 51, 132, 162, 163, 164, 35, 214, 165, 173, 174, 165, 216, 58, 29, 220, 134, 135, 159, 151, 132, 165, 72, 217, 132, 154, 132, 196], 336);

// YYR1[RULE-NUM] -- Symbol kind of the left-hand side of rule RULE-NUM.
export const yyr1: Ptr = byteArray([0, 137, 138, 139, 139, 140, 140, 140, 140, 140, 141, 141, 142, 142, 143, 144, 144, 144, 145, 146, 146, 147, 147, 147, 148, 148, 149, 148, 150, 150, 150, 151, 152, 152, 153, 153, 154, 155, 155, 156, 156, 156, 157, 157, 158, 158, 159, 160, 160, 160, 160, 161, 161, 162, 162, 163, 163, 164, 164, 165, 165, 166, 166, 166, 166, 166, 166, 166, 166, 166, 166, 166, 166, 166, 166, 166, 166, 166, 166, 166, 166, 166, 166, 166, 166, 167, 168, 168, 169, 170, 171, 171, 171, 172, 172, 173, 174, 175, 175, 175, 176, 177, 177, 178, 178, 179, 180, 181, 181, 182, 183, 183, 184, 185, 186, 187, 188, 188, 188, 189, 190, 190, 191, 192, 192, 193, 194, 195, 196, 197, 197, 197, 197, 197, 198, 199, 200, 201, 202, 203, 204, 205, 206, 207, 207, 207, 208, 208, 208, 209, 210, 209, 211, 211, 212, 213, 213, 214, 215, 216, 217, 218, 218, 219, 219, 220, 220, 221, 221, 222, 222, 222, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223, 223], 256);

// YYR2[RULE-NUM] -- Number of symbols on the right-hand side of rule RULE-NUM.
export const yyr2: Ptr = byteArray([0, 2, 3, 0, 2, 3, 3, 3, 3, 3, 1, 1, 0, 1, 6, 1, 2, 3, 1, 2, 1, 1, 1, 3, 6, 5, 0, 7, 0, 2, 1, 0, 0, 3, 1, 3, 2, 1, 1, 1, 1, 1, 1, 1, 0, 1, 0, 0, 2, 2, 2, 0, 2, 1, 1, 1, 1, 1, 1, 0, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 5, 0, 1, 1, 3, 1, 3, 0, 1, 1, 1, 8, 0, 4, 0, 2, 7, 0, 2, 1, 3, 0, 2, 3, 4, 4, 2, 1, 1, 1, 8, 0, 2, 3, 1, 1, 1, 1, 1, 5, 1, 1, 1, 1, 1, 1, 2, 4, 4, 0, 3, 2, 3, 3, 2, 3, 0, 1, 1, 1, 0, 0, 3, 2, 1, 4, 3, 1, 1, 0, 0, 0, 0, 3, 0, 3, 0, 1, 1, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1], 256);

// Backward compatibility with an undocumented macro.
// Use YYerror or YYUNDEF.

// YYLLOC_DEFAULT -- Set CURRENT to span from RHS[1] to RHS[N].
// If N is 0, then set CURRENT to the empty location which ends
// the previous symbol: RHS[0] (always defined).

// Enable debugging if requested.

// !YYDEBUG

// !YYDEBUG

// YYINITDEPTH -- initial size of the parser's stacks.

// YYMAXDEPTH -- maximum size the stacks can grow to (effective only
// if the built-in stack extension method is used).
//
// Do not make this value too large; the results are undefined if
// YYSTACK_ALLOC_MAXIMUM < YYSTACK_BYTES (YYMAXDEPTH)
// evaluated with infinite-precision integer arithmetic.

/**
 * -----------------------------------------------.
 * | Release the memory associated to this symbol.  |
 * `-----------------------------------------------
 */
export function yydestruct(yymsg: Ptr, yykind: number, yyvaluep: YYSTYPE, yylocationp: Arr<number>, plpgsql_parse_result_p: Arr<PLpgSQL_stmt_block>, yyscanner: any): void {
  if (yymsg === null) {
    yymsg = $("Deleting");
  }
}

/**
 * ----------.
 * | yyparse.  |
 * `----------
 */
let plpgsql_yyparse$yyval_default: YYSTYPE = new YYSTYPE();
let plpgsql_yyparse$yyloc_default: number = 0;

export function plpgsql_yyparse(plpgsql_parse_result_p: Arr<PLpgSQL_stmt_block>, yyscanner: any): number {
  let yychar: number = 0;
  let yylval: YYSTYPE;
  let yylloc = [0];
  let plpgsql_yynerrs: number = 0;
  let yystate: number = 0;
  let yyerrstatus: number = 0;
  let yystacksize: number = 0;
  let yyssa: Arr<number>;
  let yyss: Arr<number> = null;
  let yyssp$: Arr<number> = null, yyssp = 0;
  let yyvsa: YYSTYPE[];
  let yyvs: YYSTYPE = null;
  let yyvsp: YYSTYPE = null;
  let yylsa: Arr<number>;
  let yyls: Arr<number> = null;
  let yylsp$: Arr<number> = null, yylsp = 0;
  let yyn: number = 0;
  let yyresult: number = 0;
  let yytoken: number = 0;
  let yyval: YYSTYPE;
  let yyloc: number = 0;
  let yyerror_range: Arr<number>;
  let yylen: number = 0;
  let $pc = 0;
  jump: for (;;) {
    switch ($pc) {
      case 0:
        // Lookahead token kind.
        // The semantic value of the lookahead symbol.
        // Default value used for initialization, for pacifying older GCCs
        // or non-GCC compilers.
        yylval = plpgsql_yyparse$yyval_default.$clone();
        // Location data for the lookahead symbol.
        yylloc[0] = plpgsql_yyparse$yyloc_default;
        // Number of syntax errors so far.
        plpgsql_yynerrs = 0;
        yystate = 0;
        // Number of tokens to shift before error messages enabled.
        yyerrstatus = 0;
        // Refer to the stacks through separate pointers, to allow yyoverflow
        // to reallocate them elsewhere.
        // Their size.
        yystacksize = YYINITDEPTH;
        // The state stack: array, bottom, top.
        yyssa = numbers(Int16Array, 200);
        yyss = yyssa;
        yyssp$ = yyss, yyssp = 0;
        // The semantic value stack: array, bottom, top.
        yyvsa = allocArray(YYSTYPE, 200);
        yyvs = firstOf(yyvsa);
        yyvsp = yyvs;
        // The location stack: array, bottom, top.
        yylsa = numbers(Int32Array, 200);
        yyls = yylsa;
        yylsp$ = yyls, yylsp = 0;
        // The return value of yyparse.
        // Lookahead symbol kind.
        yytoken = 4294967294;
        // The variables used to return semantic value and location from the
        // action routines.
        yyval = new YYSTYPE();
        // The locations where the error started and ended.
        yyerror_range = new Int32Array(3);
        // The number of symbols on the RHS of the reduced rule.
        // Keep to zero when no symbol should be popped.
        yylen = 0;
        yychar = YYEMPTY; // Cause a token to be read.
        yylsp$[yylsp] = yylloc[0];
        { $pc = 2; continue jump; }
      case 1: // yynewstate
        // ------------------------------------------------------------.
        // | yynewstate -- push a new state, which is found in yystate.  |
        // `------------------------------------------------------------
        // In all cases, when you get here, the value and location stacks
        // have just been pushed.  So pushing a state here evens the stacks.
        yyssp++;
      case 2: // yysetstate
        // --------------------------------------------------------------------.
        // | yysetstate -- set current state (the top of the stack) to yystate.  |
        // `--------------------------------------------------------------------
        yyssp$[yyssp] = toInt16(yystate);
        if (arrDiff(subArr(subArr(yyss, yystacksize), -1), 0, yyssp$, yyssp) <= 0) {
          // Get the current used size of the three stacks, in elements.
          const yysize: number = arrDiff(yyssp$, yyssp, yyss, 0) + 1;
          // defined YYSTACK_RELOCATE
          // Extend the stack our own way.
          if (YYMAXDEPTH <= yystacksize) {
            { $pc = 11; continue jump; }
          }
          yystacksize *= 2;
          if (YYMAXDEPTH < yystacksize) {
            yystacksize = YYMAXDEPTH;
          }
          {
            const yyss1: Arr<number> = numbers(Int16Array, yystacksize);
            const yyvs1: YYSTYPE = allocObjs(YYSTYPE, yystacksize);
            const yyls1: Arr<number> = numbers(Int32Array, yystacksize);
            copyNumbers(yyss1, 0, yyss, 0, "i16", yysize * 2);
            yyss = yyss1;
            copyAs(yyvs1, "obj", yyvs, "obj", yysize * YYSTYPE.$size);
            yyvs = yyvs1;
            copyNumbers(yyls1, 0, yyls, 0, "i32", yysize * 4);
            yyls = yyls1;
          }
          yyssp$ = yyss, yyssp = yysize + -1;
          yyvsp = YYSTYPE.at(YYSTYPE.at(yyvs, yysize), -1);
          yylsp$ = yyls, yylsp = yysize + -1;
          if (arrDiff(subArr(subArr(yyss, yystacksize), -1), 0, yyssp$, yyssp) <= 0) {
            { $pc = 10; continue jump; }
          }
        }
        // !defined yyoverflow && !defined YYSTACK_RELOCATE
        if (yystate === YYFINAL) {
          { $pc = 9; continue jump; }
        }
        { $pc = 3; continue jump; }
      case 3: // yybackup
        // -----------.
        // | yybackup.  |
        // `-----------
        // Do appropriate processing given the current state.  Read a
        // lookahead token if we need one and don't already have one.
        // First try to decide what to do without reference to lookahead token.
        yyn = yypact[yystate];
        if (yyn === -245) {
          { $pc = 4; continue jump; }
        }
        // Not known => get a lookahead token if don't already have one.
        // YYCHAR is either empty, or end-of-input, or a valid lookahead.
        if (yychar === YYEMPTY) {
          yychar = plpgsql_yylex(yylval, yylloc, yyscanner);
        }
        if (yychar <= YYEOF) {
          yychar = YYEOF;
          yytoken = YYSYMBOL_YYEOF;
        } else if (yychar === YYerror) {
          // The scanner already issued an error message, process directly
          // to error recovery.  But do not keep the error token as
          // lookahead, it is too special and may lead us to an endless
          // loop in error recovery.
          yychar = YYUNDEF;
          yytoken = YYSYMBOL_YYerror;
          yyerror_range[1] = yylloc[0];
          { $pc = 8; continue jump; }
        } else {
          yytoken = (0 <= yychar && yychar <= 385 ? yytranslate.$m.u8[yytranslate.$o + yychar] | 0 : YYSYMBOL_YYUNDEF) >>> 0;
        }
        // If the proper action on seeing token YYTOKEN is to reduce or to
        // detect an error, take that action.
        yyn += yytoken | 0;
        if (yyn < 0 || YYLAST < yyn || yycheck[yyn] !== (yytoken | 0)) {
          { $pc = 4; continue jump; }
        }
        yyn = yytable[yyn];
        if (yyn <= 0) {
          yyn = -yyn;
          { $pc = 5; continue jump; }
        }
        // Count tokens shifted since error; after three, turn off error
        // status.
        if (yyerrstatus) {
          yyerrstatus--;
        }
        // Shift the lookahead token.
        yystate = yyn;
        (yyvsp = YYSTYPE.at(yyvsp, 1)).$set(yylval);
        yylsp$[++yylsp] = yylloc[0];
        // Discard the shifted token.
        yychar = YYEMPTY;
        { $pc = 1; continue jump; }
      case 4: // yydefault
        // -----------------------------------------------------------.
        // | yydefault -- do the default action for the current state.  |
        // `-----------------------------------------------------------
        yyn = yydefact.$m.u8[yydefact.$o + yystate];
        if (yyn === 0) {
          { $pc = 6; continue jump; }
        }
        { $pc = 5; continue jump; }
      case 5: // yyreduce
        // -----------------------------.
        // | yyreduce -- do a reduction.  |
        // `-----------------------------
        // yyn is the number of a rule to reduce with.
        yylen = yyr2.$m.i8[yyr2.$o + yyn];
        // If YYLEN is nonzero, implement the default value of the action:
        // '$$ = $1'.
        //
        // Otherwise, the following line sets YYVAL to garbage.
        // This behavior is undocumented and Bison
        // users should not rely upon it.  Assigning to YYVAL
        // unconditionally makes the parser a bit smaller, and it avoids a
        // GCC warning that YYVAL may be used uninitialized.
        yyval.$set(YYSTYPE.at(yyvsp, 1 - yylen));
        // Default location.
        if (yylen) {
          yyloc = yylsp$[yylsp - yylen + 1];
        } else {
          yyloc = yylsp$[yylsp - yylen];
        }
        yyerror_range[1] = yyloc;
        switch (yyn) {
          case 2: // pl_function: comp_options pl_block opt_semi
            {
              plpgsql_parse_result_p[0] = YYSTYPE.at(yyvsp, -1).stmt as any as PLpgSQL_stmt_block; // suppress compiler warning
            }
            break;
          case 5: // comp_option: '#' K_OPTION K_DUMP
            {
              set_plpgsql_DumpExecTree(true);
            }
            break;
          case 6: // comp_option: '#' K_PRINT_STRICT_PARAMS option_value
            {
              if (strcmp(yyvsp.str, $("on")) === 0) {
                plpgsql_curr_compile.print_strict_params = true;
              } else if (strcmp(yyvsp.str, $("off")) === 0) {
                plpgsql_curr_compile.print_strict_params = false;
              } else {
                throw elog(21, 'pl_gram.y', 396, 'plpgsql_yyparse')("unrecognized print_strict_params option %s", yyvsp.str);
              }
            }
            break;
          case 7: // comp_option: '#' K_VARIABLE_CONFLICT K_ERROR
            {
              plpgsql_curr_compile.resolve_option = PLPGSQL_RESOLVE_ERROR;
            }
            break;
          case 8: // comp_option: '#' K_VARIABLE_CONFLICT K_USE_VARIABLE
            {
              plpgsql_curr_compile.resolve_option = PLPGSQL_RESOLVE_VARIABLE;
            }
            break;
          case 9: // comp_option: '#' K_VARIABLE_CONFLICT K_USE_COLUMN
            {
              plpgsql_curr_compile.resolve_option = PLPGSQL_RESOLVE_COLUMN;
            }
            break;
          case 10: // option_value: T_WORD
            {
              yyval.str = yyvsp.ident;
            }
            break;
          case 11: // option_value: unreserved_keyword
            {
              yyval.str = pstrdup(yyvsp.keyword);
            }
            break;
          case 14: // pl_block: decl_sect K_BEGIN proc_sect exception_sect K_END opt_label
            {
              let new_: PLpgSQL_stmt_block = null;
              new_ = new PLpgSQL_stmt_block();
              new_.cmd_type = PLPGSQL_STMT_BLOCK;
              new_.lineno = plpgsql_location_to_lineno(yylsp$[yylsp + -4], yyscanner);
              new_.stmtid = ++plpgsql_curr_compile.nstatements;
              new_.label = YYSTYPE.at(yyvsp, -5).label;
              new_.n_initvars = YYSTYPE.at(yyvsp, -5).n_initvars;
              new_.initvarnos = YYSTYPE.at(yyvsp, -5).initvarnos;
              new_.body = YYSTYPE.at(yyvsp, -3).list;
              new_.exceptions = YYSTYPE.at(yyvsp, -2).exception_block;
              check_labels(YYSTYPE.at(yyvsp, -5).label, yyvsp.str, yylsp$[yylsp], yyscanner);
              plpgsql_ns_pop();
              yyval.stmt = new_ as any as PLpgSQL_stmt;
            }
            break;
          case 15: // decl_sect: opt_block_label
            {
              // done with decls, so resume identifier lookup
              set_plpgsql_IdentifierLookup(IDENTIFIER_LOOKUP_NORMAL);
              yyval.label = yyvsp.str;
              yyval.n_initvars = 0;
              yyval.initvarnos = null;
            }
            break;
          case 16: // decl_sect: opt_block_label decl_start
            {
              set_plpgsql_IdentifierLookup(IDENTIFIER_LOOKUP_NORMAL);
              yyval.label = YYSTYPE.at(yyvsp, -1).str;
              yyval.n_initvars = 0;
              yyval.initvarnos = null;
            }
            break;
          case 17: // decl_sect: opt_block_label decl_start decl_stmts
            {
              set_plpgsql_IdentifierLookup(IDENTIFIER_LOOKUP_NORMAL);
              yyval.label = YYSTYPE.at(yyvsp, -2).str;
              // Remember variables declared in decl_stmts
              yyval.n_initvars = plpgsql_add_initdatums(yyval.initvarnos$);
            }
            break;
          case 18: // decl_start: K_DECLARE
            {
              // Forget any variables created before block
              plpgsql_add_initdatums(null);
              // Disable scanner lookup of identifiers while
              // we process the decl_stmts
              set_plpgsql_IdentifierLookup(IDENTIFIER_LOOKUP_DECLARE);
            }
            break;
          case 22: // decl_stmt: K_DECLARE
            // We allow useless extra DECLAREs
            break;
          case 23: // decl_stmt: LESS_LESS any_identifier GREATER_GREATER
            {
              // Throw a helpful error if user tries to put block
              // label just before BEGIN, instead of before DECLARE.
              throw ereport(21, 'pl_gram.y', 499, 'plpgsql_yyparse')(errcode(16801924), errmsg("block label must be placed before DECLARE, not after"), plpgsql_scanner_errposition(yylsp$[yylsp + -2], yyscanner));
            }
            break;
          case 24: // decl_statement: decl_varname decl_const decl_datatype decl_collate decl_notnull decl_defval
            {
              let var_: PLpgSQL_variable = null;
              // If a collation is supplied, insert it into the
              // datatype.  We assume decl_datatype always returns
              // a freshly built struct not shared with other
              // variables.
              if (YYSTYPE.at(yyvsp, -2).oid !== 0) {
                if (!(YYSTYPE.at(yyvsp, -3).dtype.collation !== 0)) {
                  throw ereport(21, 'pl_gram.y', 519, 'plpgsql_yyparse')(errcode(67141764), errmsg("collations are not supported by type %s", format_type_be(YYSTYPE.at(yyvsp, -3).dtype.typoid)), plpgsql_scanner_errposition(yylsp$[yylsp + -2], yyscanner));
                }
                YYSTYPE.at(yyvsp, -3).dtype.collation = YYSTYPE.at(yyvsp, -2).oid;
              }
              var_ = plpgsql_build_variable(YYSTYPE.at(yyvsp, -5).name, YYSTYPE.at(yyvsp, -5).lineno, YYSTYPE.at(yyvsp, -3).dtype, true);
              var_.isconst = YYSTYPE.at(yyvsp, -4).boolean;
              var_.notnull = YYSTYPE.at(yyvsp, -1).boolean;
              var_.default_val = yyvsp.expr;
              // The combination of NOT NULL without an initializer
              // can't work, so let's reject it at compile time.
              if (var_.notnull && var_.default_val === null) {
                throw ereport(21, 'pl_gram.y', 538, 'plpgsql_yyparse')(errcode(67108994), errmsg("variable \"%s\" must have a default value, since it's declared NOT NULL", var_.refname), plpgsql_scanner_errposition(yylsp$[yylsp + -1], yyscanner));
              }
              if (var_.default_val !== null) {
                mark_expr_as_assignment_source(var_.default_val, var_ as any as PLpgSQL_datum);
              }
            }
            break;
          case 25: // decl_statement: decl_varname K_ALIAS K_FOR decl_aliasitem ';'
            {
              plpgsql_ns_additem(YYSTYPE.at(yyvsp, -1).nsitem.itemtype, YYSTYPE.at(yyvsp, -1).nsitem.itemno, YYSTYPE.at(yyvsp, -4).name);
            }
            break;
          case 26: // $@1: %empty
            {
              plpgsql_ns_push(YYSTYPE.at(yyvsp, -2).name, PLPGSQL_LABEL_OTHER);
            }
            break;
          case 27: /* decl_statement: decl_varname opt_scrollable K_CURSOR $@1 decl_cursor_args decl_is_for decl_cursor_query */
            {
              let new_: PLpgSQL_var = null;
              // pop local namespace for cursor args
              plpgsql_ns_pop();
              new_ = plpgsql_build_variable(YYSTYPE.at(yyvsp, -6).name, YYSTYPE.at(yyvsp, -6).lineno, plpgsql_build_datatype(REFCURSOROID, -1, InvalidOid, null), true) as any as PLpgSQL_var;
              new_.cursor_explicit_expr = yyvsp.expr;
              if (YYSTYPE.at(yyvsp, -2).datum === null) {
                new_.cursor_explicit_argrow = -1;
              } else {
                new_.cursor_explicit_argrow = YYSTYPE.at(yyvsp, -2).datum.dno;
              }
              new_.cursor_options = CURSOR_OPT_FAST_PLAN | YYSTYPE.at(yyvsp, -5).ival;
            }
            break;
          case 28: // opt_scrollable: %empty
            {
              yyval.ival = 0;
            }
            break;
          case 29: // opt_scrollable: K_NO K_SCROLL
            {
              yyval.ival = CURSOR_OPT_NO_SCROLL;
            }
            break;
          case 30: // opt_scrollable: K_SCROLL
            {
              yyval.ival = CURSOR_OPT_SCROLL;
            }
            break;
          case 31: // decl_cursor_query: %empty
            {
              yyval.expr = read_sql_stmt(yylval, yylloc, yyscanner);
            }
            break;
          case 32: // decl_cursor_args: %empty
            {
              yyval.datum = null;
            }
            break;
          case 33: // decl_cursor_args: '(' decl_cursor_arglist ')'
            {
              let new_: PLpgSQL_row = null;
              let i: number = 0;
              let l: ListCell = null;
              new_ = new PLpgSQL_row();
              new_.dtype = PLPGSQL_DTYPE_ROW;
              new_.refname = $("(unnamed row)");
              new_.lineno = plpgsql_location_to_lineno(yylsp$[yylsp + -2], yyscanner);
              new_.rowtupdesc = null;
              new_.nfields = list_length(YYSTYPE.at(yyvsp, -1).list);
              new_.fieldnames = newArray(new_.nfields, null);
              new_.varnos = numbers(Int32Array, new_.nfields);
              i = 0;
              for (let l__state = { l: YYSTYPE.at(yyvsp, -1).list, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
                const arg: PLpgSQL_variable = l.ptr_value;
                new_.fieldnames[i] = arg.refname;
                new_.varnos[i] = arg.dno;
                i++;
              }
              list_free(YYSTYPE.at(yyvsp, -1).list);
              plpgsql_adddatum(new_ as any as PLpgSQL_datum);
              yyval.datum = new_ as any as PLpgSQL_datum;
            }
            break;
          case 34: // decl_cursor_arglist: decl_cursor_arg
            {
              yyval.list = list_make1_impl(T_List, list_make_ptr_cell(yyvsp.datum));
            }
            break;
          case 35: // decl_cursor_arglist: decl_cursor_arglist ',' decl_cursor_arg
            {
              yyval.list = lappend(YYSTYPE.at(yyvsp, -2).list, yyvsp.datum);
            }
            break;
          case 36: // decl_cursor_arg: decl_varname decl_datatype
            {
              yyval.datum = plpgsql_build_variable(YYSTYPE.at(yyvsp, -1).name, YYSTYPE.at(yyvsp, -1).lineno, yyvsp.dtype, true) as any as PLpgSQL_datum;
            }
            break;
          case 39: // decl_aliasitem: T_WORD
            {
              let nsi: PLpgSQL_nsitem = null;
              nsi = plpgsql_ns_lookup(plpgsql_ns_top(), false, yyvsp.ident, null, null, null);
              if (nsi === null) {
                throw ereport(21, 'pl_gram.y', 663, 'plpgsql_yyparse')(errcode(67137668), errmsg("variable \"%s\" does not exist", yyvsp.ident), plpgsql_scanner_errposition(yylsp$[yylsp], yyscanner));
              }
              yyval.nsitem = nsi;
            }
            break;
          case 40: // decl_aliasitem: unreserved_keyword
            {
              let nsi: PLpgSQL_nsitem = null;
              nsi = plpgsql_ns_lookup(plpgsql_ns_top(), false, yyvsp.keyword, null, null, null);
              if (nsi === null) {
                throw ereport(21, 'pl_gram.y', 678, 'plpgsql_yyparse')(errcode(67137668), errmsg("variable \"%s\" does not exist", yyvsp.keyword), plpgsql_scanner_errposition(yylsp$[yylsp], yyscanner));
              }
              yyval.nsitem = nsi;
            }
            break;
          case 41: // decl_aliasitem: T_CWORD
            {
              let nsi: PLpgSQL_nsitem = null;
              if (list_length(yyvsp.idents) === 2) {
                nsi = plpgsql_ns_lookup(plpgsql_ns_top(), false, list_nth_cell(yyvsp.idents, 0).ptr_value.sval, list_nth_cell(yyvsp.idents, 1).ptr_value.sval, null, null);
              } else if (list_length(yyvsp.idents) === 3) {
                nsi = plpgsql_ns_lookup(plpgsql_ns_top(), false, list_nth_cell(yyvsp.idents, 0).ptr_value.sval, list_nth_cell(yyvsp.idents, 1).ptr_value.sval, list_nth_cell(yyvsp.idents, 2).ptr_value.sval, null);
              } else {
                nsi = null;
              }
              if (nsi === null) {
                throw ereport(21, 'pl_gram.y', 704, 'plpgsql_yyparse')(errcode(67137668), errmsg("variable \"%s\" does not exist", NameListToString(yyvsp.idents)), plpgsql_scanner_errposition(yylsp$[yylsp], yyscanner));
              }
              yyval.nsitem = nsi;
            }
            break;
          case 42: // decl_varname: T_WORD
            {
              yyval.name = yyvsp.ident;
              yyval.lineno = plpgsql_location_to_lineno(yylsp$[yylsp], yyscanner);
              // Check to make sure name isn't already declared
              // in the current block.
              if (plpgsql_ns_lookup(plpgsql_ns_top(), true, yyvsp.ident, null, null, null) !== null) {
                plpgsql_yyerror(yylloc, null, yyscanner, $("duplicate declaration"));
              }
              if ((plpgsql_curr_compile.extra_warnings & PLPGSQL_XCHECK_SHADOWVAR) !== 0 || (plpgsql_curr_compile.extra_errors & PLPGSQL_XCHECK_SHADOWVAR) !== 0) {
                let nsi: PLpgSQL_nsitem = null;
                nsi = plpgsql_ns_lookup(plpgsql_ns_top(), false, yyvsp.ident, null, null, null);
                if (nsi !== null) {
                  ereport(plpgsql_curr_compile.extra_errors & 2 ? 21 : 19, 'pl_gram.y', 733, 'plpgsql_yyparse')?.(errcode(33845380), errmsg("variable \"%s\" shadows a previously defined variable", yyvsp.ident), plpgsql_scanner_errposition(yylsp$[yylsp], yyscanner));
                }
              }
            }
            break;
          case 43: // decl_varname: unreserved_keyword
            {
              yyval.name = pstrdup(yyvsp.keyword);
              yyval.lineno = plpgsql_location_to_lineno(yylsp$[yylsp], yyscanner);
              // Check to make sure name isn't already declared
              // in the current block.
              if (plpgsql_ns_lookup(plpgsql_ns_top(), true, yyvsp.keyword, null, null, null) !== null) {
                plpgsql_yyerror(yylloc, null, yyscanner, $("duplicate declaration"));
              }
              if ((plpgsql_curr_compile.extra_warnings & PLPGSQL_XCHECK_SHADOWVAR) !== 0 || (plpgsql_curr_compile.extra_errors & PLPGSQL_XCHECK_SHADOWVAR) !== 0) {
                let nsi: PLpgSQL_nsitem = null;
                nsi = plpgsql_ns_lookup(plpgsql_ns_top(), false, yyvsp.keyword, null, null, null);
                if (nsi !== null) {
                  ereport(plpgsql_curr_compile.extra_errors & 2 ? 21 : 19, 'pl_gram.y', 761, 'plpgsql_yyparse')?.(errcode(33845380), errmsg("variable \"%s\" shadows a previously defined variable", yyvsp.keyword), plpgsql_scanner_errposition(yylsp$[yylsp], yyscanner));
                }
              }
            }
            break;
          case 44: // decl_const: %empty
            {
              yyval.boolean = false;
            }
            break;
          case 45: // decl_const: K_CONSTANT
            {
              yyval.boolean = true;
            }
            break;
          case 46: // decl_datatype: %empty
            {
              // If there's a lookahead token, read_datatype() will
              // consume it, and then we must tell bison to forget
              // it.
              yyval.dtype = read_datatype(yychar, yylval, yylloc, yyscanner);
              yychar = YYEMPTY;
            }
            break;
          case 47: // decl_collate: %empty
            {
              yyval.oid = InvalidOid;
            }
            break;
          case 48: // decl_collate: K_COLLATE T_WORD
            {
              yyval.oid = get_collation_oid(list_make1_impl(T_List, list_make_ptr_cell(makeString(yyvsp.ident))), false);
            }
            break;
          case 49: // decl_collate: K_COLLATE unreserved_keyword
            {
              yyval.oid = get_collation_oid(list_make1_impl(T_List, list_make_ptr_cell(makeString(pstrdup(yyvsp.keyword)))), false);
            }
            break;
          case 50: // decl_collate: K_COLLATE T_CWORD
            {
              yyval.oid = get_collation_oid(yyvsp.idents, false);
            }
            break;
          case 51: // decl_notnull: %empty
            {
              yyval.boolean = false;
            }
            break;
          case 52: // decl_notnull: K_NOT K_NULL
            {
              yyval.boolean = true;
            }
            break;
          case 53: // decl_defval: ';'
            {
              yyval.expr = null;
            }
            break;
          case 54: // decl_defval: decl_defkey
            {
              yyval.expr = read_sql_expression(59 /* ';' */, $(";"), yylval, yylloc, yyscanner);
            }
            break;
          case 59: // proc_sect: %empty
            {
              yyval.list = null;
            }
            break;
          case 60: // proc_sect: proc_sect proc_stmt
            {
              // don't bother linking null statements into list
              if (yyvsp.stmt === null) {
                yyval.list = YYSTYPE.at(yyvsp, -1).list;
              } else {
                yyval.list = lappend(YYSTYPE.at(yyvsp, -1).list, yyvsp.stmt);
              }
            }
            break;
          case 61: // proc_stmt: pl_block ';'
            {
              yyval.stmt = YYSTYPE.at(yyvsp, -1).stmt;
            }
            break;
          case 62: // proc_stmt: stmt_assign
            {
              yyval.stmt = yyvsp.stmt;
            }
            break;
          case 63: // proc_stmt: stmt_if
            {
              yyval.stmt = yyvsp.stmt;
            }
            break;
          case 64: // proc_stmt: stmt_case
            {
              yyval.stmt = yyvsp.stmt;
            }
            break;
          case 65: // proc_stmt: stmt_loop
            {
              yyval.stmt = yyvsp.stmt;
            }
            break;
          case 66: // proc_stmt: stmt_while
            {
              yyval.stmt = yyvsp.stmt;
            }
            break;
          case 67: // proc_stmt: stmt_for
            {
              yyval.stmt = yyvsp.stmt;
            }
            break;
          case 68: // proc_stmt: stmt_foreach_a
            {
              yyval.stmt = yyvsp.stmt;
            }
            break;
          case 69: // proc_stmt: stmt_exit
            {
              yyval.stmt = yyvsp.stmt;
            }
            break;
          case 70: // proc_stmt: stmt_return
            {
              yyval.stmt = yyvsp.stmt;
            }
            break;
          case 71: // proc_stmt: stmt_raise
            {
              yyval.stmt = yyvsp.stmt;
            }
            break;
          case 72: // proc_stmt: stmt_assert
            {
              yyval.stmt = yyvsp.stmt;
            }
            break;
          case 73: // proc_stmt: stmt_execsql
            {
              yyval.stmt = yyvsp.stmt;
            }
            break;
          case 74: // proc_stmt: stmt_dynexecute
            {
              yyval.stmt = yyvsp.stmt;
            }
            break;
          case 75: // proc_stmt: stmt_perform
            {
              yyval.stmt = yyvsp.stmt;
            }
            break;
          case 76: // proc_stmt: stmt_call
            {
              yyval.stmt = yyvsp.stmt;
            }
            break;
          case 77: // proc_stmt: stmt_getdiag
            {
              yyval.stmt = yyvsp.stmt;
            }
            break;
          case 78: // proc_stmt: stmt_open
            {
              yyval.stmt = yyvsp.stmt;
            }
            break;
          case 79: // proc_stmt: stmt_fetch
            {
              yyval.stmt = yyvsp.stmt;
            }
            break;
          case 80: // proc_stmt: stmt_move
            {
              yyval.stmt = yyvsp.stmt;
            }
            break;
          case 81: // proc_stmt: stmt_close
            {
              yyval.stmt = yyvsp.stmt;
            }
            break;
          case 82: // proc_stmt: stmt_null
            {
              yyval.stmt = yyvsp.stmt;
            }
            break;
          case 83: // proc_stmt: stmt_commit
            {
              yyval.stmt = yyvsp.stmt;
            }
            break;
          case 84: // proc_stmt: stmt_rollback
            {
              yyval.stmt = yyvsp.stmt;
            }
            break;
          case 85: // stmt_perform: K_PERFORM
            {
              let new_: PLpgSQL_stmt_perform = null;
              const startloc = [0];
              new_ = new PLpgSQL_stmt_perform();
              new_.cmd_type = PLPGSQL_STMT_PERFORM;
              new_.lineno = plpgsql_location_to_lineno(yylsp$[yylsp], yyscanner);
              new_.stmtid = ++plpgsql_curr_compile.nstatements;
              plpgsql_push_back_token(K_PERFORM, yylval, yylloc, yyscanner);
              // Since PERFORM isn't legal SQL, we have to cheat to
              // the extent of substituting "SELECT" for "PERFORM"
              // in the parsed text.  It does not seem worth
              // inventing a separate parse mode for this one case.
              // We can't do syntax-checking until after we make the
              // substitution.
              new_.expr = read_sql_construct(59 /* ';' */, 0, 0, $(";"), RAW_PARSE_DEFAULT, false, false, startloc, null, yylval, yylloc, yyscanner);
              // overwrite "perform" ...
              memcpy(new_.expr.query, $(" SELECT"), 7);
              // left-justify to get rid of the leading space
              memmove(new_.expr.query, new_.expr.query.$add(1), strlen(new_.expr.query));
              // offset syntax error position to account for that
              check_sql_expr(new_.expr.query, new_.expr.parseMode, startloc[0] + 1, yyscanner);
              yyval.stmt = new_ as any as PLpgSQL_stmt;
            }
            break;
          case 86: // stmt_call: K_CALL
            {
              let new_: PLpgSQL_stmt_call = null;
              new_ = new PLpgSQL_stmt_call();
              new_.cmd_type = PLPGSQL_STMT_CALL;
              new_.lineno = plpgsql_location_to_lineno(yylsp$[yylsp], yyscanner);
              new_.stmtid = ++plpgsql_curr_compile.nstatements;
              plpgsql_push_back_token(K_CALL, yylval, yylloc, yyscanner);
              new_.expr = read_sql_stmt(yylval, yylloc, yyscanner);
              new_.is_call = true;
              // Remember we may need a procedure resource owner
              plpgsql_curr_compile.requires_procedure_resowner = true;
              yyval.stmt = new_ as any as PLpgSQL_stmt;
            }
            break;
          case 87: // stmt_call: K_DO
            {
              // use the same structures as for CALL, for simplicity
              let new_: PLpgSQL_stmt_call = null;
              new_ = new PLpgSQL_stmt_call();
              new_.cmd_type = PLPGSQL_STMT_CALL;
              new_.lineno = plpgsql_location_to_lineno(yylsp$[yylsp], yyscanner);
              new_.stmtid = ++plpgsql_curr_compile.nstatements;
              plpgsql_push_back_token(K_DO, yylval, yylloc, yyscanner);
              new_.expr = read_sql_stmt(yylval, yylloc, yyscanner);
              new_.is_call = false;
              // Remember we may need a procedure resource owner
              plpgsql_curr_compile.requires_procedure_resowner = true;
              yyval.stmt = new_ as any as PLpgSQL_stmt;
            }
            break;
          case 88: // stmt_assign: T_DATUM
            {
              let new_: PLpgSQL_stmt_assign = null;
              let pmode: RawParseMode = 0;
              // see how many names identify the datum
              switch (yyvsp.ident ? 1 : list_length(yyvsp.idents)) {
                case 1:
                  pmode = RAW_PARSE_PLPGSQL_ASSIGN1;
                  break;
                case 2:
                  pmode = RAW_PARSE_PLPGSQL_ASSIGN2;
                  break;
                case 3:
                  pmode = RAW_PARSE_PLPGSQL_ASSIGN3;
                  break;
                default:
                  throw elog(21, 'pl_gram.y', 990, 'plpgsql_yyparse')("unexpected number of names");
                  pmode = 0; // keep compiler quiet
              }
              check_assignable(yyvsp.datum, yylsp$[yylsp], yyscanner);
              new_ = new PLpgSQL_stmt_assign();
              new_.cmd_type = PLPGSQL_STMT_ASSIGN;
              new_.lineno = plpgsql_location_to_lineno(yylsp$[yylsp], yyscanner);
              new_.stmtid = ++plpgsql_curr_compile.nstatements;
              new_.varno = yyvsp.datum.dno;
              // Push back the head name to include it in the stmt
              plpgsql_push_back_token(T_DATUM, yylval, yylloc, yyscanner);
              new_.expr = read_sql_construct(59 /* ';' */, 0, 0, $(";"), pmode, false, true, null, null, yylval, yylloc, yyscanner);
              mark_expr_as_assignment_source(new_.expr, yyvsp.datum);
              yyval.stmt = new_ as any as PLpgSQL_stmt;
            }
            break;
          case 89: // stmt_getdiag: K_GET getdiag_area_opt K_DIAGNOSTICS getdiag_list ';'
            {
              let new_: PLpgSQL_stmt_getdiag = null;
              let lc: ListCell = null;
              new_ = new PLpgSQL_stmt_getdiag();
              new_.cmd_type = PLPGSQL_STMT_GETDIAG;
              new_.lineno = plpgsql_location_to_lineno(yylsp$[yylsp + -4], yyscanner);
              new_.stmtid = ++plpgsql_curr_compile.nstatements;
              new_.is_stacked = YYSTYPE.at(yyvsp, -3).boolean;
              new_.diag_items = YYSTYPE.at(yyvsp, -1).list;
              // Check information items are valid for area option.
              for (let lc__state = { l: new_.diag_items, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
                const ditem: PLpgSQL_diag_item = lc.ptr_value;
                switch (ditem.kind) {
                  // these fields are disallowed in stacked case
                  case PLPGSQL_GETDIAG_ROW_COUNT:
                  case PLPGSQL_GETDIAG_ROUTINE_OID:
                    if (new_.is_stacked) {
                      throw ereport(21, 'pl_gram.y', 1038, 'plpgsql_yyparse')(errcode(16801924), errmsg("diagnostics item %s is not allowed in GET STACKED DIAGNOSTICS", plpgsql_getdiag_kindname(ditem.kind)), plpgsql_scanner_errposition(yylsp$[yylsp + -4], yyscanner));
                    }
                    break;
                  // these fields are disallowed in current case
                  case PLPGSQL_GETDIAG_ERROR_CONTEXT:
                  case PLPGSQL_GETDIAG_ERROR_DETAIL:
                  case PLPGSQL_GETDIAG_ERROR_HINT:
                  case PLPGSQL_GETDIAG_RETURNED_SQLSTATE:
                  case PLPGSQL_GETDIAG_COLUMN_NAME:
                  case PLPGSQL_GETDIAG_CONSTRAINT_NAME:
                  case PLPGSQL_GETDIAG_DATATYPE_NAME:
                  case PLPGSQL_GETDIAG_MESSAGE_TEXT:
                  case PLPGSQL_GETDIAG_TABLE_NAME:
                  case PLPGSQL_GETDIAG_SCHEMA_NAME:
                    if (!new_.is_stacked) {
                      throw ereport(21, 'pl_gram.y', 1056, 'plpgsql_yyparse')(errcode(16801924), errmsg("diagnostics item %s is not allowed in GET CURRENT DIAGNOSTICS", plpgsql_getdiag_kindname(ditem.kind)), plpgsql_scanner_errposition(yylsp$[yylsp + -4], yyscanner));
                    }
                    break;
                  // these fields are allowed in either case
                  case PLPGSQL_GETDIAG_CONTEXT:
                    break;
                  default:
                    throw elog(21, 'pl_gram.y', 1066, 'plpgsql_yyparse')("unrecognized diagnostic item kind: %d", ditem.kind);
                    break;
                }
              }
              yyval.stmt = new_ as any as PLpgSQL_stmt;
            }
            break;
          case 90: // getdiag_area_opt: %empty
            {
              yyval.boolean = false;
            }
            break;
          case 91: // getdiag_area_opt: K_CURRENT
            {
              yyval.boolean = false;
            }
            break;
          case 92: // getdiag_area_opt: K_STACKED
            {
              yyval.boolean = true;
            }
            break;
          case 93: // getdiag_list: getdiag_list ',' getdiag_list_item
            {
              yyval.list = lappend(YYSTYPE.at(yyvsp, -2).list, yyvsp.diagitem);
            }
            break;
          case 94: // getdiag_list: getdiag_list_item
            {
              yyval.list = list_make1_impl(T_List, list_make_ptr_cell(yyvsp.diagitem));
            }
            break;
          case 95: // getdiag_list_item: getdiag_target assign_operator getdiag_item
            {
              let new_: PLpgSQL_diag_item = null;
              new_ = new PLpgSQL_diag_item();
              new_.target = YYSTYPE.at(yyvsp, -2).datum.dno;
              new_.kind = yyvsp.ival >>> 0;
              yyval.diagitem = new_;
            }
            break;
          case 96: // getdiag_item: %empty
            {
              const tok: number = plpgsql_yylex(yylval, yylloc, yyscanner);
              if (tok_is_keyword(tok, yylval, K_ROW_COUNT, $("row_count"))) {
                yyval.ival = PLPGSQL_GETDIAG_ROW_COUNT;
              } else if (tok_is_keyword(tok, yylval, K_PG_ROUTINE_OID, $("pg_routine_oid"))) {
                yyval.ival = PLPGSQL_GETDIAG_ROUTINE_OID;
              } else if (tok_is_keyword(tok, yylval, K_PG_CONTEXT, $("pg_context"))) {
                yyval.ival = PLPGSQL_GETDIAG_CONTEXT;
              } else if (tok_is_keyword(tok, yylval, K_PG_EXCEPTION_DETAIL, $("pg_exception_detail"))) {
                yyval.ival = PLPGSQL_GETDIAG_ERROR_DETAIL;
              } else if (tok_is_keyword(tok, yylval, K_PG_EXCEPTION_HINT, $("pg_exception_hint"))) {
                yyval.ival = PLPGSQL_GETDIAG_ERROR_HINT;
              } else if (tok_is_keyword(tok, yylval, K_PG_EXCEPTION_CONTEXT, $("pg_exception_context"))) {
                yyval.ival = PLPGSQL_GETDIAG_ERROR_CONTEXT;
              } else if (tok_is_keyword(tok, yylval, K_COLUMN_NAME, $("column_name"))) {
                yyval.ival = PLPGSQL_GETDIAG_COLUMN_NAME;
              } else if (tok_is_keyword(tok, yylval, K_CONSTRAINT_NAME, $("constraint_name"))) {
                yyval.ival = PLPGSQL_GETDIAG_CONSTRAINT_NAME;
              } else if (tok_is_keyword(tok, yylval, K_PG_DATATYPE_NAME, $("pg_datatype_name"))) {
                yyval.ival = PLPGSQL_GETDIAG_DATATYPE_NAME;
              } else if (tok_is_keyword(tok, yylval, K_MESSAGE_TEXT, $("message_text"))) {
                yyval.ival = PLPGSQL_GETDIAG_MESSAGE_TEXT;
              } else if (tok_is_keyword(tok, yylval, K_TABLE_NAME, $("table_name"))) {
                yyval.ival = PLPGSQL_GETDIAG_TABLE_NAME;
              } else if (tok_is_keyword(tok, yylval, K_SCHEMA_NAME, $("schema_name"))) {
                yyval.ival = PLPGSQL_GETDIAG_SCHEMA_NAME;
              } else if (tok_is_keyword(tok, yylval, K_RETURNED_SQLSTATE, $("returned_sqlstate"))) {
                yyval.ival = PLPGSQL_GETDIAG_RETURNED_SQLSTATE;
              } else {
                plpgsql_yyerror(yylloc, null, yyscanner, $("unrecognized GET DIAGNOSTICS item"));
              }
            }
            break;
          case 97: // getdiag_target: T_DATUM
            {
              // In principle we should support a getdiag_target
              // that is an array element, but for now we don't, so
              // just throw an error if next token is '['.
              if (yyvsp.datum.dtype === PLPGSQL_DTYPE_ROW || yyvsp.datum.dtype === PLPGSQL_DTYPE_REC || plpgsql_peek(yyscanner) === 91 /* '[' */) {
                throw ereport(21, 'pl_gram.y', 1170, 'plpgsql_yyparse')(errcode(16801924), errmsg("\"%s\" is not a scalar variable", NameOfDatum(yyvsp)), plpgsql_scanner_errposition(yylsp$[yylsp], yyscanner));
              }
              check_assignable(yyvsp.datum, yylsp$[yylsp], yyscanner);
              yyval.datum = yyvsp.datum;
            }
            break;
          case 98: // getdiag_target: T_WORD
            {
              // just to give a better message than "syntax error"
              word_is_not_variable(yyvsp, yylsp$[yylsp], yyscanner);
            }
            break;
          case 99: // getdiag_target: T_CWORD
            {
              // just to give a better message than "syntax error"
              cword_is_not_variable(yyvsp, yylsp$[yylsp], yyscanner);
            }
            break;
          case 100: // stmt_if: K_IF expr_until_then proc_sect stmt_elsifs stmt_else K_END K_IF ';'
            {
              let new_: PLpgSQL_stmt_if = null;
              new_ = new PLpgSQL_stmt_if();
              new_.cmd_type = PLPGSQL_STMT_IF;
              new_.lineno = plpgsql_location_to_lineno(yylsp$[yylsp + -7], yyscanner);
              new_.stmtid = ++plpgsql_curr_compile.nstatements;
              new_.cond = YYSTYPE.at(yyvsp, -6).expr;
              new_.then_body = YYSTYPE.at(yyvsp, -5).list;
              new_.elsif_list = YYSTYPE.at(yyvsp, -4).list;
              new_.else_body = YYSTYPE.at(yyvsp, -3).list;
              yyval.stmt = new_ as any as PLpgSQL_stmt;
            }
            break;
          case 101: // stmt_elsifs: %empty
            {
              yyval.list = null;
            }
            break;
          case 102: // stmt_elsifs: stmt_elsifs K_ELSIF expr_until_then proc_sect
            {
              let new_: PLpgSQL_if_elsif = null;
              new_ = new PLpgSQL_if_elsif();
              new_.lineno = plpgsql_location_to_lineno(yylsp$[yylsp + -2], yyscanner);
              new_.cond = YYSTYPE.at(yyvsp, -1).expr;
              new_.stmts = yyvsp.list;
              yyval.list = lappend(YYSTYPE.at(yyvsp, -3).list, new_);
            }
            break;
          case 103: // stmt_else: %empty
            {
              yyval.list = null;
            }
            break;
          case 104: // stmt_else: K_ELSE proc_sect
            {
              yyval.list = yyvsp.list;
            }
            break;
          case 105: // stmt_case: K_CASE opt_expr_until_when case_when_list opt_case_else K_END K_CASE ';'
            {
              yyval.stmt = make_case(yylsp$[yylsp + -6], YYSTYPE.at(yyvsp, -5).expr, YYSTYPE.at(yyvsp, -4).list, YYSTYPE.at(yyvsp, -3).list, yyscanner);
            }
            break;
          case 106: // opt_expr_until_when: %empty
            {
              let expr: PLpgSQL_expr = null;
              const tok: number = plpgsql_yylex(yylval, yylloc, yyscanner);
              if (tok !== K_WHEN) {
                plpgsql_push_back_token(tok, yylval, yylloc, yyscanner);
                expr = read_sql_expression(K_WHEN, $("WHEN"), yylval, yylloc, yyscanner);
              }
              plpgsql_push_back_token(K_WHEN, yylval, yylloc, yyscanner);
              yyval.expr = expr;
            }
            break;
          case 107: // case_when_list: case_when_list case_when
            {
              yyval.list = lappend(YYSTYPE.at(yyvsp, -1).list, yyvsp.casewhen);
            }
            break;
          case 108: // case_when_list: case_when
            {
              yyval.list = list_make1_impl(T_List, list_make_ptr_cell(yyvsp.casewhen));
            }
            break;
          case 109: // case_when: K_WHEN expr_until_then proc_sect
            {
              const new_: PLpgSQL_case_when = new PLpgSQL_case_when();
              new_.lineno = plpgsql_location_to_lineno(yylsp$[yylsp + -2], yyscanner);
              new_.expr = YYSTYPE.at(yyvsp, -1).expr;
              new_.stmts = yyvsp.list;
              yyval.casewhen = new_;
            }
            break;
          case 110: // opt_case_else: %empty
            {
              yyval.list = null;
            }
            break;
          case 111: // opt_case_else: K_ELSE proc_sect
            {
              // proc_sect could return an empty list, but we
              // must distinguish that from not having ELSE at all.
              // Simplest fix is to return a list with one NULL
              // pointer, which make_case() must take care of.
              if (yyvsp.list !== null) {
                yyval.list = yyvsp.list;
              } else {
                yyval.list = list_make1_impl(T_List, list_make_ptr_cell(null));
              }
            }
            break;
          case 112: // stmt_loop: opt_loop_label K_LOOP loop_body
            {
              let new_: PLpgSQL_stmt_loop = null;
              new_ = new PLpgSQL_stmt_loop();
              new_.cmd_type = PLPGSQL_STMT_LOOP;
              new_.lineno = plpgsql_location_to_lineno(yylsp$[yylsp + -1], yyscanner);
              new_.stmtid = ++plpgsql_curr_compile.nstatements;
              new_.label = YYSTYPE.at(yyvsp, -2).str;
              new_.body = yyvsp.stmts;
              check_labels(YYSTYPE.at(yyvsp, -2).str, yyvsp.end_label, yyvsp.end_label_location, yyscanner);
              plpgsql_ns_pop();
              yyval.stmt = new_ as any as PLpgSQL_stmt;
            }
            break;
          case 113: // stmt_while: opt_loop_label K_WHILE expr_until_loop loop_body
            {
              let new_: PLpgSQL_stmt_while = null;
              new_ = new PLpgSQL_stmt_while();
              new_.cmd_type = PLPGSQL_STMT_WHILE;
              new_.lineno = plpgsql_location_to_lineno(yylsp$[yylsp + -2], yyscanner);
              new_.stmtid = ++plpgsql_curr_compile.nstatements;
              new_.label = YYSTYPE.at(yyvsp, -3).str;
              new_.cond = YYSTYPE.at(yyvsp, -1).expr;
              new_.body = yyvsp.stmts;
              check_labels(YYSTYPE.at(yyvsp, -3).str, yyvsp.end_label, yyvsp.end_label_location, yyscanner);
              plpgsql_ns_pop();
              yyval.stmt = new_ as any as PLpgSQL_stmt;
            }
            break;
          case 114: // stmt_for: opt_loop_label K_FOR for_control loop_body
            {
              // This runs after we've scanned the loop body
              if (YYSTYPE.at(yyvsp, -1).stmt.cmd_type === PLPGSQL_STMT_FORI) {
                let new_: PLpgSQL_stmt_fori = null;
                new_ = YYSTYPE.at(yyvsp, -1).stmt as any as PLpgSQL_stmt_fori;
                new_.lineno = plpgsql_location_to_lineno(yylsp$[yylsp + -2], yyscanner);
                new_.label = YYSTYPE.at(yyvsp, -3).str;
                new_.body = yyvsp.stmts;
                yyval.stmt = new_ as any as PLpgSQL_stmt;
              } else {
                let new_: PLpgSQL_stmt_forq = null;
                // forq is the common supertype of all three
                new_ = YYSTYPE.at(yyvsp, -1).stmt as any as PLpgSQL_stmt_forq;
                new_.lineno = plpgsql_location_to_lineno(yylsp$[yylsp + -2], yyscanner);
                new_.label = YYSTYPE.at(yyvsp, -3).str;
                new_.body = yyvsp.stmts;
                yyval.stmt = new_ as any as PLpgSQL_stmt;
              }
              check_labels(YYSTYPE.at(yyvsp, -3).str, yyvsp.end_label, yyvsp.end_label_location, yyscanner);
              // close namespace started in opt_loop_label
              plpgsql_ns_pop();
            }
            break;
          case 115: // for_control: for_variable K_IN
            {
              const tok = [plpgsql_yylex(yylval, yylloc, yyscanner)];
              const tokloc: number = yylloc[0];
              if (tok_is_keyword(tok[0], yylval, K_EXECUTE, $("execute"))) {
                // EXECUTE means it's a dynamic FOR loop
                let new_: PLpgSQL_stmt_dynfors = null;
                let expr: PLpgSQL_expr = null;
                const term = [0];
                expr = read_sql_expression2(K_LOOP, K_USING, $("LOOP or USING"), term, yylval, yylloc, yyscanner);
                new_ = new PLpgSQL_stmt_dynfors();
                new_.cmd_type = PLPGSQL_STMT_DYNFORS;
                new_.stmtid = ++plpgsql_curr_compile.nstatements;
                if (YYSTYPE.at(yyvsp, -1).row) {
                  new_.var = YYSTYPE.at(yyvsp, -1).row as any as PLpgSQL_variable;
                  check_assignable(YYSTYPE.at(yyvsp, -1).row, yylsp$[yylsp + -1], yyscanner);
                } else if (YYSTYPE.at(yyvsp, -1).scalar) {
                  // convert single scalar to list
                  new_.var = make_scalar_list1(YYSTYPE.at(yyvsp, -1).name, YYSTYPE.at(yyvsp, -1).scalar, YYSTYPE.at(yyvsp, -1).lineno, yylsp$[yylsp + -1], yyscanner) as any as PLpgSQL_variable;
                  // make_scalar_list1 did check_assignable
                } else {
                  throw ereport(21, 'pl_gram.y', 1401, 'plpgsql_yyparse')(errcode(67141764), errmsg("loop variable of loop over rows must be a record variable or list of scalar variables"), plpgsql_scanner_errposition(yylsp$[yylsp + -1], yyscanner));
                }
                new_.query = expr;
                if (term[0] === K_USING) {
                  do {
                    expr = read_sql_expression2(44 /* ',' */, K_LOOP, $(", or LOOP"), term, yylval, yylloc, yyscanner);
                    new_.params = lappend(new_.params, expr);
                  } while (term[0] === 44 /* ',' */);
                }
                yyval.stmt = new_ as any as PLpgSQL_stmt;
              } else if (tok[0] === T_DATUM && yylval.datum.dtype === PLPGSQL_DTYPE_VAR && (yylval.datum as any as PLpgSQL_var).datatype.typoid === REFCURSOROID) {
                // It's FOR var IN cursor
                let new_: PLpgSQL_stmt_forc = null;
                const cursor: PLpgSQL_var = yylval.datum as any as PLpgSQL_var;
                new_ = new PLpgSQL_stmt_forc();
                new_.cmd_type = PLPGSQL_STMT_FORC;
                new_.stmtid = ++plpgsql_curr_compile.nstatements;
                new_.curvar = cursor.dno;
                // Should have had a single variable name
                if (YYSTYPE.at(yyvsp, -1).scalar !== null && YYSTYPE.at(yyvsp, -1).row !== null) {
                  throw ereport(21, 'pl_gram.y', 1436, 'plpgsql_yyparse')(errcode(16801924), errmsg("cursor FOR loop must have only one target variable"), plpgsql_scanner_errposition(yylsp$[yylsp + -1], yyscanner));
                }
                // can't use an unbound cursor this way
                if (cursor.cursor_explicit_expr === null) {
                  throw ereport(21, 'pl_gram.y', 1443, 'plpgsql_yyparse')(errcode(16801924), errmsg("cursor FOR loop must use a bound cursor variable"), plpgsql_scanner_errposition(tokloc, yyscanner));
                }
                // collect cursor's parameters if any
                new_.argquery = read_cursor_args(cursor, K_LOOP, yylval, yylloc, yyscanner);
                // create loop's private RECORD variable
                new_.var = plpgsql_build_record(YYSTYPE.at(yyvsp, -1).name, YYSTYPE.at(yyvsp, -1).lineno, null, RECORDOID, true) as any as PLpgSQL_variable;
                yyval.stmt = new_ as any as PLpgSQL_stmt;
              } else {
                let expr1: PLpgSQL_expr = null;
                const expr1loc = [0];
                let reverse: boolean = false;
                // We have to distinguish between two
                // alternatives: FOR var IN a .. b and FOR
                // var IN query. Unfortunately this is
                // tricky, since the query in the second
                // form needn't start with a SELECT
                // keyword.  We use the ugly hack of
                // looking for two periods after the first
                // token. We also check for the REVERSE
                // keyword, which means it must be an
                // integer loop.
                if (tok_is_keyword(tok[0], yylval, K_REVERSE, $("reverse"))) {
                  reverse = true;
                } else {
                  plpgsql_push_back_token(tok[0], yylval, yylloc, yyscanner);
                }
                // Read tokens until we see either a ".."
                // or a LOOP.  The text we read may be either
                // an expression or a whole SQL statement, so
                // we need to invoke read_sql_construct directly,
                // and tell it not to check syntax yet.
                expr1 = read_sql_construct(DOT_DOT, K_LOOP, 0, $("LOOP"), RAW_PARSE_DEFAULT, true, false, expr1loc, tok, yylval, yylloc, yyscanner);
                if (tok[0] === DOT_DOT) {
                  // Saw "..", so it must be an integer loop
                  let expr2: PLpgSQL_expr = null;
                  let expr_by: PLpgSQL_expr = null;
                  let fvar: PLpgSQL_var = null;
                  let new_: PLpgSQL_stmt_fori = null;
                  // Relabel first expression as an expression;
                  // then we can check its syntax.
                  expr1.parseMode = RAW_PARSE_PLPGSQL_EXPR;
                  check_sql_expr(expr1.query, expr1.parseMode, expr1loc[0], yyscanner);
                  // Read and check the second one
                  expr2 = read_sql_expression2(K_LOOP, K_BY, $("LOOP"), tok, yylval, yylloc, yyscanner);
                  // Get the BY clause if any
                  if (tok[0] === K_BY) {
                    expr_by = read_sql_expression(K_LOOP, $("LOOP"), yylval, yylloc, yyscanner);
                  } else {
                    expr_by = null;
                  }
                  // Should have had a single variable name
                  if (YYSTYPE.at(yyvsp, -1).scalar !== null && YYSTYPE.at(yyvsp, -1).row !== null) {
                    throw ereport(21, 'pl_gram.y', 1533, 'plpgsql_yyparse')(errcode(16801924), errmsg("integer FOR loop must have only one target variable"), plpgsql_scanner_errposition(yylsp$[yylsp + -1], yyscanner));
                  }
                  // create loop's private variable
                  fvar = plpgsql_build_variable(YYSTYPE.at(yyvsp, -1).name, YYSTYPE.at(yyvsp, -1).lineno, plpgsql_build_datatype(INT4OID, -1, InvalidOid, null), true) as any as PLpgSQL_var;
                  new_ = new PLpgSQL_stmt_fori();
                  new_.cmd_type = PLPGSQL_STMT_FORI;
                  new_.stmtid = ++plpgsql_curr_compile.nstatements;
                  new_.var = fvar;
                  new_.reverse = +reverse;
                  new_.lower = expr1;
                  new_.upper = expr2;
                  new_.step = expr_by;
                  yyval.stmt = new_ as any as PLpgSQL_stmt;
                } else {
                  // No "..", so it must be a query loop.
                  let new_: PLpgSQL_stmt_fors = null;
                  if (reverse) {
                    throw ereport(21, 'pl_gram.y', 1567, 'plpgsql_yyparse')(errcode(16801924), errmsg("cannot specify REVERSE in query FOR loop"), plpgsql_scanner_errposition(tokloc, yyscanner));
                  }
                  // Check syntax as a regular query
                  check_sql_expr(expr1.query, expr1.parseMode, expr1loc[0], yyscanner);
                  new_ = new PLpgSQL_stmt_fors();
                  new_.cmd_type = PLPGSQL_STMT_FORS;
                  new_.stmtid = ++plpgsql_curr_compile.nstatements;
                  if (YYSTYPE.at(yyvsp, -1).row) {
                    new_.var = YYSTYPE.at(yyvsp, -1).row as any as PLpgSQL_variable;
                    check_assignable(YYSTYPE.at(yyvsp, -1).row, yylsp$[yylsp + -1], yyscanner);
                  } else if (YYSTYPE.at(yyvsp, -1).scalar) {
                    // convert single scalar to list
                    new_.var = make_scalar_list1(YYSTYPE.at(yyvsp, -1).name, YYSTYPE.at(yyvsp, -1).scalar, YYSTYPE.at(yyvsp, -1).lineno, yylsp$[yylsp + -1], yyscanner) as any as PLpgSQL_variable;
                    // make_scalar_list1 did check_assignable
                  } else {
                    throw ereport(21, 'pl_gram.y', 1594, 'plpgsql_yyparse')(errcode(16801924), errmsg("loop variable of loop over rows must be a record variable or list of scalar variables"), plpgsql_scanner_errposition(yylsp$[yylsp + -1], yyscanner));
                  }
                  new_.query = expr1;
                  yyval.stmt = new_ as any as PLpgSQL_stmt;
                }
              }
            }
            break;
          case 116: // for_variable: T_DATUM
            {
              yyval.name = NameOfDatum(yyvsp);
              yyval.lineno = plpgsql_location_to_lineno(yylsp$[yylsp], yyscanner);
              if (yyvsp.datum.dtype === PLPGSQL_DTYPE_ROW || yyvsp.datum.dtype === PLPGSQL_DTYPE_REC) {
                yyval.scalar = null;
                yyval.row = yyvsp.datum;
              } else {
                let tok: number = 0;
                yyval.scalar = yyvsp.datum;
                yyval.row = null;
                // check for comma-separated list
                tok = plpgsql_yylex(yylval, yylloc, yyscanner);
                plpgsql_push_back_token(tok, yylval, yylloc, yyscanner);
                if (tok === 44 /* ',' */) {
                  yyval.row = read_into_scalar_list(yyval.name, yyval.scalar, yylsp$[yylsp], yylval, yylloc, yyscanner) as any as PLpgSQL_datum;
                }
              }
            }
            break;
          case 117: // for_variable: T_WORD
            {
              let tok: number = 0;
              yyval.name = yyvsp.ident;
              yyval.lineno = plpgsql_location_to_lineno(yylsp$[yylsp], yyscanner);
              yyval.scalar = null;
              yyval.row = null;
              // check for comma-separated list
              tok = plpgsql_yylex(yylval, yylloc, yyscanner);
              plpgsql_push_back_token(tok, yylval, yylloc, yyscanner);
              if (tok === 44 /* ',' */) {
                word_is_not_variable(yyvsp, yylsp$[yylsp], yyscanner);
              }
            }
            break;
          case 118: // for_variable: T_CWORD
            {
              // just to give a better message than "syntax error"
              cword_is_not_variable(yyvsp, yylsp$[yylsp], yyscanner);
            }
            break;
          case 119: /* stmt_foreach_a: opt_loop_label K_FOREACH for_variable foreach_slice K_IN K_ARRAY expr_until_loop loop_body */
            {
              let new_: PLpgSQL_stmt_foreach_a = null;
              new_ = new PLpgSQL_stmt_foreach_a();
              new_.cmd_type = PLPGSQL_STMT_FOREACH_A;
              new_.lineno = plpgsql_location_to_lineno(yylsp$[yylsp + -6], yyscanner);
              new_.stmtid = ++plpgsql_curr_compile.nstatements;
              new_.label = YYSTYPE.at(yyvsp, -7).str;
              new_.slice = YYSTYPE.at(yyvsp, -4).ival;
              new_.expr = YYSTYPE.at(yyvsp, -1).expr;
              new_.body = yyvsp.stmts;
              if (YYSTYPE.at(yyvsp, -5).row) {
                new_.varno = YYSTYPE.at(yyvsp, -5).row.dno;
                check_assignable(YYSTYPE.at(yyvsp, -5).row, yylsp$[yylsp + -5], yyscanner);
              } else if (YYSTYPE.at(yyvsp, -5).scalar) {
                new_.varno = YYSTYPE.at(yyvsp, -5).scalar.dno;
                check_assignable(YYSTYPE.at(yyvsp, -5).scalar, yylsp$[yylsp + -5], yyscanner);
              } else {
                throw ereport(21, 'pl_gram.y', 1699, 'plpgsql_yyparse')(errcode(16801924), errmsg("loop variable of FOREACH must be a known variable or list of variables"), plpgsql_scanner_errposition(yylsp$[yylsp + -5], yyscanner));
              }
              check_labels(YYSTYPE.at(yyvsp, -7).str, yyvsp.end_label, yyvsp.end_label_location, yyscanner);
              plpgsql_ns_pop();
              yyval.stmt = new_ as any as PLpgSQL_stmt;
            }
            break;
          case 120: // foreach_slice: %empty
            {
              yyval.ival = 0;
            }
            break;
          case 121: // foreach_slice: K_SLICE ICONST
            {
              yyval.ival = yyvsp.ival;
            }
            break;
          case 122: // stmt_exit: exit_type opt_label opt_exitcond
            {
              let new_: PLpgSQL_stmt_exit = null;
              new_ = new PLpgSQL_stmt_exit();
              new_.cmd_type = PLPGSQL_STMT_EXIT;
              new_.stmtid = ++plpgsql_curr_compile.nstatements;
              new_.is_exit = YYSTYPE.at(yyvsp, -2).boolean;
              new_.lineno = plpgsql_location_to_lineno(yylsp$[yylsp + -2], yyscanner);
              new_.label = YYSTYPE.at(yyvsp, -1).str;
              new_.cond = yyvsp.expr;
              if (YYSTYPE.at(yyvsp, -1).str) {
                // We have a label, so verify it exists
                let label: PLpgSQL_nsitem = null;
                label = plpgsql_ns_lookup_label(plpgsql_ns_top(), YYSTYPE.at(yyvsp, -1).str);
                if (label === null) {
                  throw ereport(21, 'pl_gram.y', 1741, 'plpgsql_yyparse')(errcode(16801924), errmsg("there is no label \"%s\" attached to any block or loop enclosing this statement", YYSTYPE.at(yyvsp, -1).str), plpgsql_scanner_errposition(yylsp$[yylsp + -1], yyscanner));
                }
                // CONTINUE only allows loop labels
                if (label.itemno !== PLPGSQL_LABEL_LOOP && !new_.is_exit) {
                  throw ereport(21, 'pl_gram.y', 1749, 'plpgsql_yyparse')(errcode(16801924), errmsg("block label \"%s\" cannot be used in CONTINUE", YYSTYPE.at(yyvsp, -1).str), plpgsql_scanner_errposition(yylsp$[yylsp + -1], yyscanner));
                }
              } else {
                // No label, so make sure there is some loop (an
                // unlabeled EXIT does not match a block, so this
                // is the same test for both EXIT and CONTINUE)
                if (plpgsql_ns_find_nearest_loop(plpgsql_ns_top()) === null) {
                  throw ereport(21, 'pl_gram.y', 1763, 'plpgsql_yyparse')(errcode(16801924), new_.is_exit ? errmsg("EXIT cannot be used outside a loop, unless it has a label") : errmsg("CONTINUE cannot be used outside a loop"), plpgsql_scanner_errposition(yylsp$[yylsp + -2], yyscanner));
                }
              }
              yyval.stmt = new_ as any as PLpgSQL_stmt;
            }
            break;
          case 123: // exit_type: K_EXIT
            {
              yyval.boolean = true;
            }
            break;
          case 124: // exit_type: K_CONTINUE
            {
              yyval.boolean = false;
            }
            break;
          case 125: // stmt_return: K_RETURN
            {
              let tok: number = 0;
              tok = plpgsql_yylex(yylval, yylloc, yyscanner);
              if (tok === 0) {
                plpgsql_yyerror(yylloc, null, yyscanner, $("unexpected end of function definition"));
              }
              if (tok_is_keyword(tok, yylval, K_NEXT, $("next"))) {
                yyval.stmt = make_return_next_stmt(yylsp$[yylsp], yylval, yylloc, yyscanner);
              } else if (tok_is_keyword(tok, yylval, K_QUERY, $("query"))) {
                yyval.stmt = make_return_query_stmt(yylsp$[yylsp], yylval, yylloc, yyscanner);
              } else {
                plpgsql_push_back_token(tok, yylval, yylloc, yyscanner);
                yyval.stmt = make_return_stmt(yylsp$[yylsp], yylval, yylloc, yyscanner);
              }
            }
            break;
          case 126: // stmt_raise: K_RAISE
            {
              let new_: PLpgSQL_stmt_raise = null;
              const tok = [0];
              new_ = new PLpgSQL_stmt_raise();
              new_.cmd_type = PLPGSQL_STMT_RAISE;
              new_.lineno = plpgsql_location_to_lineno(yylsp$[yylsp], yyscanner);
              new_.stmtid = ++plpgsql_curr_compile.nstatements;
              new_.elog_level = ERROR; // default
              new_.condname = null;
              new_.message = null;
              new_.params = null;
              new_.options = null;
              tok[0] = plpgsql_yylex(yylval, yylloc, yyscanner);
              if (tok[0] === 0) {
                plpgsql_yyerror(yylloc, null, yyscanner, $("unexpected end of function definition"));
              }
              // We could have just RAISE, meaning to re-throw
              // the current error.
              if (tok[0] !== 59 /* ';' */) {
                // First is an optional elog severity level.
                if (tok_is_keyword(tok[0], yylval, K_EXCEPTION, $("exception"))) {
                  new_.elog_level = ERROR;
                  tok[0] = plpgsql_yylex(yylval, yylloc, yyscanner);
                } else if (tok_is_keyword(tok[0], yylval, K_WARNING, $("warning"))) {
                  new_.elog_level = WARNING;
                  tok[0] = plpgsql_yylex(yylval, yylloc, yyscanner);
                } else if (tok_is_keyword(tok[0], yylval, K_NOTICE, $("notice"))) {
                  new_.elog_level = NOTICE;
                  tok[0] = plpgsql_yylex(yylval, yylloc, yyscanner);
                } else if (tok_is_keyword(tok[0], yylval, K_INFO, $("info"))) {
                  new_.elog_level = INFO;
                  tok[0] = plpgsql_yylex(yylval, yylloc, yyscanner);
                } else if (tok_is_keyword(tok[0], yylval, K_LOG, $("log"))) {
                  new_.elog_level = LOG;
                  tok[0] = plpgsql_yylex(yylval, yylloc, yyscanner);
                } else if (tok_is_keyword(tok[0], yylval, K_DEBUG, $("debug"))) {
                  new_.elog_level = DEBUG1;
                  tok[0] = plpgsql_yylex(yylval, yylloc, yyscanner);
                }
                if (tok[0] === 0) {
                  plpgsql_yyerror(yylloc, null, yyscanner, $("unexpected end of function definition"));
                }
                // Next we can have a condition name, or
                // equivalently SQLSTATE 'xxxxx', or a string
                // literal that is the old-style message format,
                // or USING to start the option list immediately.
                if (tok[0] === SCONST) {
                  // old style message and parameters
                  new_.message = yylval.str;
                  // We expect either a semi-colon, which
                  // indicates no parameters, or a comma that
                  // begins the list of parameter expressions,
                  // or USING to begin the options list.
                  tok[0] = plpgsql_yylex(yylval, yylloc, yyscanner);
                  if (tok[0] !== 44 /* ',' */ && tok[0] !== 59 /* ';' */ && tok[0] !== K_USING) {
                    plpgsql_yyerror(yylloc, null, yyscanner, $("syntax error"));
                  }
                  while (tok[0] === 44 /* ',' */) {
                    let expr: PLpgSQL_expr = null;
                    expr = read_sql_construct(44 /* ',' */, 59 /* ';' */, K_USING, $(", or ; or USING"), RAW_PARSE_PLPGSQL_EXPR, true, true, null, tok, yylval, yylloc, yyscanner);
                    new_.params = lappend(new_.params, expr);
                  }
                } else if (tok[0] !== K_USING) {
                  // must be condition name or SQLSTATE
                  if (tok_is_keyword(tok[0], yylval, K_SQLSTATE, $("sqlstate"))) {
                    // next token should be a string literal
                    let sqlstatestr: Ptr = null;
                    if (plpgsql_yylex(yylval, yylloc, yyscanner) !== SCONST) {
                      plpgsql_yyerror(yylloc, null, yyscanner, $("syntax error"));
                    }
                    sqlstatestr = yylval.str;
                    if (strlen(sqlstatestr) !== 5) {
                      plpgsql_yyerror(yylloc, null, yyscanner, $("invalid SQLSTATE code"));
                    }
                    if (strspn(sqlstatestr, $("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ")) !== 5) {
                      plpgsql_yyerror(yylloc, null, yyscanner, $("invalid SQLSTATE code"));
                    }
                    new_.condname = sqlstatestr;
                  } else {
                    if (tok[0] === T_WORD) {
                      new_.condname = yylval.ident;
                    } else if (plpgsql_token_is_unreserved_keyword(tok[0])) {
                      new_.condname = pstrdup(yylval.keyword);
                    } else {
                      plpgsql_yyerror(yylloc, null, yyscanner, $("syntax error"));
                    }
                    plpgsql_recognize_err_condition(new_.condname, false);
                  }
                  tok[0] = plpgsql_yylex(yylval, yylloc, yyscanner);
                  if (tok[0] !== 59 /* ';' */ && tok[0] !== K_USING) {
                    plpgsql_yyerror(yylloc, null, yyscanner, $("syntax error"));
                  }
                }
                if (tok[0] === K_USING) {
                  new_.options = read_raise_options(yylval, yylloc, yyscanner);
                }
              }
              check_raise_parameters(new_);
              yyval.stmt = new_ as any as PLpgSQL_stmt;
            }
            break;
          case 127: // stmt_assert: K_ASSERT
            {
              let new_: PLpgSQL_stmt_assert = null;
              const tok = [0];
              new_ = new PLpgSQL_stmt_assert();
              new_.cmd_type = PLPGSQL_STMT_ASSERT;
              new_.lineno = plpgsql_location_to_lineno(yylsp$[yylsp], yyscanner);
              new_.stmtid = ++plpgsql_curr_compile.nstatements;
              new_.cond = read_sql_expression2(44 /* ',' */, 59 /* ';' */, $(", or ;"), tok, yylval, yylloc, yyscanner);
              if (tok[0] === 44 /* ',' */) {
                new_.message = read_sql_expression(59 /* ';' */, $(";"), yylval, yylloc, yyscanner);
              } else {
                new_.message = null;
              }
              yyval.stmt = new_ as any as PLpgSQL_stmt;
            }
            break;
          case 128: // loop_body: proc_sect K_END K_LOOP opt_label ';'
            {
              yyval.stmts = YYSTYPE.at(yyvsp, -4).list;
              yyval.end_label = YYSTYPE.at(yyvsp, -1).str;
              yyval.end_label_location = yylsp$[yylsp + -1];
            }
            break;
          case 129: // stmt_execsql: K_IMPORT
            {
              yyval.stmt = make_execsql_stmt(K_IMPORT, yylsp$[yylsp], null, yylval, yylloc, yyscanner);
            }
            break;
          case 130: // stmt_execsql: K_INSERT
            {
              yyval.stmt = make_execsql_stmt(K_INSERT, yylsp$[yylsp], null, yylval, yylloc, yyscanner);
            }
            break;
          case 131: // stmt_execsql: K_MERGE
            {
              yyval.stmt = make_execsql_stmt(K_MERGE, yylsp$[yylsp], null, yylval, yylloc, yyscanner);
            }
            break;
          case 132: // stmt_execsql: T_WORD
            {
              let tok: number = 0;
              tok = plpgsql_yylex(yylval, yylloc, yyscanner);
              plpgsql_push_back_token(tok, yylval, yylloc, yyscanner);
              if (tok === 61 /* '=' */ || tok === COLON_EQUALS || tok === 91 /* '[' */ || tok === 46 /* '.' */) {
                word_is_not_variable(yyvsp, yylsp$[yylsp], yyscanner);
              }
              yyval.stmt = make_execsql_stmt(T_WORD, yylsp$[yylsp], yyvsp, yylval, yylloc, yyscanner);
            }
            break;
          case 133: // stmt_execsql: T_CWORD
            {
              let tok: number = 0;
              tok = plpgsql_yylex(yylval, yylloc, yyscanner);
              plpgsql_push_back_token(tok, yylval, yylloc, yyscanner);
              if (tok === 61 /* '=' */ || tok === COLON_EQUALS || tok === 91 /* '[' */ || tok === 46 /* '.' */) {
                cword_is_not_variable(yyvsp, yylsp$[yylsp], yyscanner);
              }
              yyval.stmt = make_execsql_stmt(T_CWORD, yylsp$[yylsp], null, yylval, yylloc, yyscanner);
            }
            break;
          case 134: // stmt_dynexecute: K_EXECUTE
            {
              let new_: PLpgSQL_stmt_dynexecute = null;
              let expr: PLpgSQL_expr = null;
              const endtoken = [0];
              expr = read_sql_construct(K_INTO, K_USING, 59 /* ';' */, $("INTO or USING or ;"), RAW_PARSE_PLPGSQL_EXPR, true, true, null, endtoken, yylval, yylloc, yyscanner);
              new_ = new PLpgSQL_stmt_dynexecute();
              new_.cmd_type = PLPGSQL_STMT_DYNEXECUTE;
              new_.lineno = plpgsql_location_to_lineno(yylsp$[yylsp], yyscanner);
              new_.stmtid = ++plpgsql_curr_compile.nstatements;
              new_.query = expr;
              new_.into = false;
              new_.strict = false;
              new_.target = null;
              new_.params = null;
              // We loop to allow the INTO and USING clauses to
              // appear in either order, since people easily get
              // that wrong.  This coding also prevents "INTO foo"
              // from getting absorbed into a USING expression,
              // which is *really* confusing.
              for (;;) {
                if (endtoken[0] === K_INTO) {
                  if (new_.into) { // multiple INTO
                    plpgsql_yyerror(yylloc, null, yyscanner, $("syntax error"));
                  }
                  new_.into = true;
                  read_into_target(new_.target$, new_.strict$, yylval, yylloc, yyscanner);
                  endtoken[0] = plpgsql_yylex(yylval, yylloc, yyscanner);
                } else if (endtoken[0] === K_USING) {
                  if (new_.params) { // multiple USING
                    plpgsql_yyerror(yylloc, null, yyscanner, $("syntax error"));
                  }
                  do {
                    expr = read_sql_construct(44 /* ',' */, 59 /* ';' */, K_INTO, $(", or ; or INTO"), RAW_PARSE_PLPGSQL_EXPR, true, true, null, endtoken, yylval, yylloc, yyscanner);
                    new_.params = lappend(new_.params, expr);
                  } while (endtoken[0] === 44 /* ',' */);
                } else if (endtoken[0] === 59 /* ';' */) {
                  break;
                } else {
                  plpgsql_yyerror(yylloc, null, yyscanner, $("syntax error"));
                }
              }
              yyval.stmt = new_ as any as PLpgSQL_stmt;
            }
            break;
          case 135: // stmt_open: K_OPEN cursor_variable
            {
              let new_: PLpgSQL_stmt_open = null;
              let tok: number = 0;
              new_ = new PLpgSQL_stmt_open();
              new_.cmd_type = PLPGSQL_STMT_OPEN;
              new_.lineno = plpgsql_location_to_lineno(yylsp$[yylsp + -1], yyscanner);
              new_.stmtid = ++plpgsql_curr_compile.nstatements;
              new_.curvar = yyvsp.var.dno;
              new_.cursor_options = CURSOR_OPT_FAST_PLAN;
              if (yyvsp.var.cursor_explicit_expr === null) {
                // be nice if we could use opt_scrollable here
                tok = plpgsql_yylex(yylval, yylloc, yyscanner);
                if (tok_is_keyword(tok, yylval, K_NO, $("no"))) {
                  tok = plpgsql_yylex(yylval, yylloc, yyscanner);
                  if (tok_is_keyword(tok, yylval, K_SCROLL, $("scroll"))) {
                    new_.cursor_options |= CURSOR_OPT_NO_SCROLL;
                    tok = plpgsql_yylex(yylval, yylloc, yyscanner);
                  }
                } else if (tok_is_keyword(tok, yylval, K_SCROLL, $("scroll"))) {
                  new_.cursor_options |= CURSOR_OPT_SCROLL;
                  tok = plpgsql_yylex(yylval, yylloc, yyscanner);
                }
                if (tok !== K_FOR) {
                  plpgsql_yyerror(yylloc, null, yyscanner, $("syntax error, expected \"FOR\""));
                }
                tok = plpgsql_yylex(yylval, yylloc, yyscanner);
                if (tok_is_keyword(tok, yylval, K_EXECUTE, $("execute"))) {
                  const endtoken = [0];
                  new_.dynquery = read_sql_expression2(K_USING, 59 /* ';' */, $("USING or ;"), endtoken, yylval, yylloc, yyscanner);
                  // If we found "USING", collect argument(s)
                  if (endtoken[0] === K_USING) {
                    let expr: PLpgSQL_expr = null;
                    do {
                      expr = read_sql_expression2(44 /* ',' */, 59 /* ';' */, $(", or ;"), endtoken, yylval, yylloc, yyscanner);
                      new_.params = lappend(new_.params, expr);
                    } while (endtoken[0] === 44 /* ',' */);
                  }
                } else {
                  plpgsql_push_back_token(tok, yylval, yylloc, yyscanner);
                  new_.query = read_sql_stmt(yylval, yylloc, yyscanner);
                }
              } else {
                // predefined cursor query, so read args
                new_.argquery = read_cursor_args(yyvsp.var, 59 /* ';' */, yylval, yylloc, yyscanner);
              }
              yyval.stmt = new_ as any as PLpgSQL_stmt;
            }
            break;
          case 136: // stmt_fetch: K_FETCH opt_fetch_direction cursor_variable K_INTO
            {
              const fetch: PLpgSQL_stmt_fetch = YYSTYPE.at(yyvsp, -2).fetch;
              const target = [null] as Arr<PLpgSQL_variable>;
              // We have already parsed everything through the INTO keyword
              read_into_target(target, null, yylval, yylloc, yyscanner);
              if (plpgsql_yylex(yylval, yylloc, yyscanner) !== 59 /* ';' */) {
                plpgsql_yyerror(yylloc, null, yyscanner, $("syntax error"));
              }
              // We don't allow multiple rows in PL/pgSQL's FETCH
              // statement, only in MOVE.
              if (fetch.returns_multiple_rows) {
                throw ereport(21, 'pl_gram.y', 2196, 'plpgsql_yyparse')(errcode(1088), errmsg("FETCH statement cannot return multiple rows"), plpgsql_scanner_errposition(yylsp$[yylsp + -3], yyscanner));
              }
              fetch.lineno = plpgsql_location_to_lineno(yylsp$[yylsp + -3], yyscanner);
              fetch.target = target[0];
              fetch.curvar = YYSTYPE.at(yyvsp, -1).var.dno;
              fetch.is_move = false;
              yyval.stmt = fetch as any as PLpgSQL_stmt;
            }
            break;
          case 137: // stmt_move: K_MOVE opt_fetch_direction cursor_variable ';'
            {
              const fetch: PLpgSQL_stmt_fetch = YYSTYPE.at(yyvsp, -2).fetch;
              fetch.lineno = plpgsql_location_to_lineno(yylsp$[yylsp + -3], yyscanner);
              fetch.curvar = YYSTYPE.at(yyvsp, -1).var.dno;
              fetch.is_move = true;
              yyval.stmt = fetch as any as PLpgSQL_stmt;
            }
            break;
          case 138: // opt_fetch_direction: %empty
            {
              yyval.fetch = read_fetch_direction(yylval, yylloc, yyscanner);
            }
            break;
          case 139: // stmt_close: K_CLOSE cursor_variable ';'
            {
              let new_: PLpgSQL_stmt_close = null;
              new_ = new PLpgSQL_stmt_close();
              new_.cmd_type = PLPGSQL_STMT_CLOSE;
              new_.lineno = plpgsql_location_to_lineno(yylsp$[yylsp + -2], yyscanner);
              new_.stmtid = ++plpgsql_curr_compile.nstatements;
              new_.curvar = YYSTYPE.at(yyvsp, -1).var.dno;
              yyval.stmt = new_ as any as PLpgSQL_stmt;
            }
            break;
          case 140: // stmt_null: K_NULL ';'
            {
              // We do not bother building a node for NULL
              yyval.stmt = null;
            }
            break;
          case 141: // stmt_commit: K_COMMIT opt_transaction_chain ';'
            {
              let new_: PLpgSQL_stmt_commit = null;
              new_ = new PLpgSQL_stmt_commit();
              new_.cmd_type = PLPGSQL_STMT_COMMIT;
              new_.lineno = plpgsql_location_to_lineno(yylsp$[yylsp + -2], yyscanner);
              new_.stmtid = ++plpgsql_curr_compile.nstatements;
              new_.chain = YYSTYPE.at(yyvsp, -1).ival !== 0;
              yyval.stmt = new_ as any as PLpgSQL_stmt;
            }
            break;
          case 142: // stmt_rollback: K_ROLLBACK opt_transaction_chain ';'
            {
              let new_: PLpgSQL_stmt_rollback = null;
              new_ = new PLpgSQL_stmt_rollback();
              new_.cmd_type = PLPGSQL_STMT_ROLLBACK;
              new_.lineno = plpgsql_location_to_lineno(yylsp$[yylsp + -2], yyscanner);
              new_.stmtid = ++plpgsql_curr_compile.nstatements;
              new_.chain = YYSTYPE.at(yyvsp, -1).ival !== 0;
              yyval.stmt = new_ as any as PLpgSQL_stmt;
            }
            break;
          case 143: // opt_transaction_chain: K_AND K_CHAIN
            {
              yyval.ival = 1;
            }
            break;
          case 144: // opt_transaction_chain: K_AND K_NO K_CHAIN
            {
              yyval.ival = 0;
            }
            break;
          case 145: // opt_transaction_chain: %empty
            {
              yyval.ival = 0;
            }
            break;
          case 146: // cursor_variable: T_DATUM
            {
              // In principle we should support a cursor_variable
              // that is an array element, but for now we don't, so
              // just throw an error if next token is '['.
              if (yyvsp.datum.dtype !== PLPGSQL_DTYPE_VAR || plpgsql_peek(yyscanner) === 91 /* '[' */) {
                throw ereport(21, 'pl_gram.y', 2293, 'plpgsql_yyparse')(errcode(67141764), errmsg("cursor variable must be a simple variable"), plpgsql_scanner_errposition(yylsp$[yylsp], yyscanner));
              }
              if ((yyvsp.datum as any as PLpgSQL_var).datatype.typoid !== REFCURSOROID) {
                throw ereport(21, 'pl_gram.y', 2299, 'plpgsql_yyparse')(errcode(67141764), errmsg("variable \"%s\" must be of type cursor or refcursor", (yyvsp.datum as any as PLpgSQL_var).refname), plpgsql_scanner_errposition(yylsp$[yylsp], yyscanner));
              }
              yyval.var = yyvsp.datum as any as PLpgSQL_var;
            }
            break;
          case 147: // cursor_variable: T_WORD
            {
              // just to give a better message than "syntax error"
              word_is_not_variable(yyvsp, yylsp$[yylsp], yyscanner);
            }
            break;
          case 148: // cursor_variable: T_CWORD
            {
              // just to give a better message than "syntax error"
              cword_is_not_variable(yyvsp, yylsp$[yylsp], yyscanner);
            }
            break;
          case 149: // exception_sect: %empty
            {
              yyval.exception_block = null;
            }
            break;
          case 150: // @2: %empty
            {
              // We use a mid-rule action to add these
              // special variables to the namespace before
              // parsing the WHEN clauses themselves.  The
              // scope of the names extends to the end of the
              // current block.
              const lineno: number = plpgsql_location_to_lineno(yylsp$[yylsp], yyscanner);
              const new_: PLpgSQL_exception_block = new PLpgSQL_exception_block();
              let var_: PLpgSQL_variable = null;
              plpgsql_curr_compile.has_exception_block = true;
              var_ = plpgsql_build_variable($("sqlstate"), lineno, plpgsql_build_datatype(TEXTOID, -1, plpgsql_curr_compile.fn_input_collation, null), true);
              var_.isconst = true;
              new_.sqlstate_varno = var_.dno;
              var_ = plpgsql_build_variable($("sqlerrm"), lineno, plpgsql_build_datatype(TEXTOID, -1, plpgsql_curr_compile.fn_input_collation, null), true);
              var_.isconst = true;
              new_.sqlerrm_varno = var_.dno;
              yyval.exception_block = new_;
            }
            break;
          case 151: // exception_sect: K_EXCEPTION @2 proc_exceptions
            {
              const new_: PLpgSQL_exception_block = YYSTYPE.at(yyvsp, -1).exception_block;
              new_.exc_list = yyvsp.list;
              yyval.exception_block = new_;
            }
            break;
          case 152: // proc_exceptions: proc_exceptions proc_exception
            {
              yyval.list = lappend(YYSTYPE.at(yyvsp, -1).list, yyvsp.exception);
            }
            break;
          case 153: // proc_exceptions: proc_exception
            {
              yyval.list = list_make1_impl(T_List, list_make_ptr_cell(yyvsp.exception));
            }
            break;
          case 154: // proc_exception: K_WHEN proc_conditions K_THEN proc_sect
            {
              let new_: PLpgSQL_exception = null;
              new_ = new PLpgSQL_exception();
              new_.lineno = plpgsql_location_to_lineno(yylsp$[yylsp + -3], yyscanner);
              new_.conditions = YYSTYPE.at(yyvsp, -2).condition;
              new_.action = yyvsp.list;
              yyval.exception = new_;
            }
            break;
          case 155: // proc_conditions: proc_conditions K_OR proc_condition
            {
              let old: PLpgSQL_condition = null;
              for (old = YYSTYPE.at(yyvsp, -2).condition; old.next !== null; old = old.next) {
              }
              // skip
              old.next = yyvsp.condition;
              yyval.condition = YYSTYPE.at(yyvsp, -2).condition;
            }
            break;
          case 156: // proc_conditions: proc_condition
            {
              yyval.condition = yyvsp.condition;
            }
            break;
          case 157: // proc_condition: any_identifier
            {
              if (strcmp(yyvsp.str, $("sqlstate")) !== 0) {
                yyval.condition = plpgsql_parse_err_condition(yyvsp.str);
              } else {
                let new_: PLpgSQL_condition = null;
                let sqlstatestr: Ptr = null;
                // next token should be a string literal
                if (plpgsql_yylex(yylval, yylloc, yyscanner) !== SCONST) {
                  plpgsql_yyerror(yylloc, null, yyscanner, $("syntax error"));
                }
                sqlstatestr = yylval.str;
                if (strlen(sqlstatestr) !== 5) {
                  plpgsql_yyerror(yylloc, null, yyscanner, $("invalid SQLSTATE code"));
                }
                if (strspn(sqlstatestr, $("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ")) !== 5) {
                  plpgsql_yyerror(yylloc, null, yyscanner, $("invalid SQLSTATE code"));
                }
                new_ = new PLpgSQL_condition();
                new_.sqlerrstate = (sqlstatestr.$m.i8[sqlstatestr.$o] - 48 /* '0' */ & 0x3f) + ((sqlstatestr.$m.i8[sqlstatestr.$o + 1] - 48 /* '0' */ & 0x3f) << 6) + ((sqlstatestr.$m.i8[sqlstatestr.$o + 2] - 48 /* '0' */ & 0x3f) << 12) + ((sqlstatestr.$m.i8[sqlstatestr.$o + 3] - 48 /* '0' */ & 0x3f) << 18) + ((sqlstatestr.$m.i8[sqlstatestr.$o + 4] - 48 /* '0' */ & 0x3f) << 24);
                new_.condname = sqlstatestr;
                new_.next = null;
                yyval.condition = new_;
              }
            }
            break;
          case 158: // expr_until_semi: %empty
            {
              yyval.expr = read_sql_expression(59 /* ';' */, $(";"), yylval, yylloc, yyscanner);
            }
            break;
          case 159: // expr_until_then: %empty
            {
              yyval.expr = read_sql_expression(K_THEN, $("THEN"), yylval, yylloc, yyscanner);
            }
            break;
          case 160: // expr_until_loop: %empty
            {
              yyval.expr = read_sql_expression(K_LOOP, $("LOOP"), yylval, yylloc, yyscanner);
            }
            break;
          case 161: // opt_block_label: %empty
            {
              plpgsql_ns_push(null, PLPGSQL_LABEL_BLOCK);
              yyval.str = null;
            }
            break;
          case 162: // opt_block_label: LESS_LESS any_identifier GREATER_GREATER
            {
              plpgsql_ns_push(YYSTYPE.at(yyvsp, -1).str, PLPGSQL_LABEL_BLOCK);
              yyval.str = YYSTYPE.at(yyvsp, -1).str;
            }
            break;
          case 163: // opt_loop_label: %empty
            {
              plpgsql_ns_push(null, PLPGSQL_LABEL_LOOP);
              yyval.str = null;
            }
            break;
          case 164: // opt_loop_label: LESS_LESS any_identifier GREATER_GREATER
            {
              plpgsql_ns_push(YYSTYPE.at(yyvsp, -1).str, PLPGSQL_LABEL_LOOP);
              yyval.str = YYSTYPE.at(yyvsp, -1).str;
            }
            break;
          case 165: // opt_label: %empty
            {
              yyval.str = null;
            }
            break;
          case 166: // opt_label: any_identifier
            {
              // label validity will be checked by outer production
              yyval.str = yyvsp.str;
            }
            break;
          case 167: // opt_exitcond: ';'
            {
              yyval.expr = null;
            }
            break;
          case 168: // opt_exitcond: K_WHEN expr_until_semi
            {
              yyval.expr = yyvsp.expr;
            }
            break;
          case 169: // any_identifier: T_WORD
            {
              yyval.str = yyvsp.ident;
            }
            break;
          case 170: // any_identifier: unreserved_keyword
            {
              yyval.str = pstrdup(yyvsp.keyword);
            }
            break;
          case 171: // any_identifier: T_DATUM
            {
              if (yyvsp.ident === null) {
                // composite name not OK
                plpgsql_yyerror(yylloc, null, yyscanner, $("syntax error"));
              }
              yyval.str = yyvsp.ident;
            }
            break;
          default:
            break;
        }
        // User semantic actions sometimes alter yychar, and that requires
        // that yytoken be updated with the new translation.  We take the
        // approach of translating immediately before every use of yytoken.
        // One alternative is translating here after every semantic action,
        // but that translation would be missed if the semantic action invokes
        // YYABORT, YYACCEPT, or YYERROR immediately after altering yychar or
        // if it invokes YYBACKUP.  In the case of YYABORT or YYACCEPT, an
        // incorrect destructor might then be invoked immediately.  In the
        // case of YYERROR or YYBACKUP, subsequent parser actions might lead
        // to an incorrect destructor call or verbose syntax error message
        // before the lookahead is translated.
        yyvsp = YYSTYPE.at(yyvsp, -yylen), yyssp -= yylen, yylsp -= yylen;
        yylen = 0;
        (yyvsp = YYSTYPE.at(yyvsp, 1)).$set(yyval);
        yylsp$[++yylsp] = yyloc;
        {
          // Now 'shift' the result of the reduction.  Determine what state
          // that goes to, based on the state we popped back to and the rule
          // number reduced by.
          const yylhs: number = yyr1.$m.u8[yyr1.$o + yyn] - YYNTOKENS;
          const yyi: number = yypgoto[yylhs] + yyssp$[yyssp];
          yystate = 0 <= yyi && yyi <= YYLAST && yycheck[yyi] === yyssp$[yyssp] ? yytable[yyi] : yydefgoto[yylhs];
        }
        { $pc = 1; continue jump; }
      case 6: // yyerrlab
        // --------------------------------------.
        // | yyerrlab -- here on detecting error.  |
        // `--------------------------------------
        // Make sure we have latest lookahead translation.  See comments at
        // user semantic actions for why this is necessary.
        yytoken = (yychar === YYEMPTY ? YYSYMBOL_YYEMPTY : 0 <= yychar && yychar <= 385 ? yytranslate.$m.u8[yytranslate.$o + yychar] | 0 : YYSYMBOL_YYUNDEF) >>> 0;
        // If not already recovering from an error, report this error.
        if (yyerrstatus === 0) {
          ++plpgsql_yynerrs;
          plpgsql_yyerror(yylloc, plpgsql_parse_result_p, yyscanner, $("syntax error"));
        }
        yyerror_range[1] = yylloc[0];
        if (yyerrstatus === 3) {
          // If just tried and failed to reuse lookahead token after an
          // error, discard it.
          if (yychar <= YYEOF) {
            // Return failure if at end of input.
            if (yychar === YYEOF) {
              { $pc = 10; continue jump; }
            }
          } else {
            yydestruct($("Error: discarding"), yytoken, yylval, yylloc, plpgsql_parse_result_p, yyscanner);
            yychar = YYEMPTY;
          }
        }
        // Else will try to reuse lookahead token after shifting the error
        // token.
        { $pc = 8; continue jump; }
      case 7: // yyerrorlab
        // ---------------------------------------------------.
        // | yyerrorlab -- error raised explicitly by YYERROR.  |
        // `---------------------------------------------------
        // Pacify compilers when the user code never invokes YYERROR and the
        // label yyerrorlab therefore never appears in user code.
        ++plpgsql_yynerrs;
        // Do not reclaim the symbols of the rule whose action triggered
        // this YYERROR.
        yyvsp = YYSTYPE.at(yyvsp, -yylen), yyssp -= yylen, yylsp -= yylen;
        yylen = 0;
        yystate = yyssp$[yyssp];
        { $pc = 8; continue jump; }
      case 8: // yyerrlab1
        // -------------------------------------------------------------.
        // | yyerrlab1 -- common code for both syntax error and YYERROR.  |
        // `-------------------------------------------------------------
        yyerrstatus = 3; // Each real token shifted decrements this.
        // Pop stack until we find a state that shifts the error token.
        for (;;) {
          yyn = yypact[yystate];
          if (yyn !== -245) {
            yyn = yyn + YYSYMBOL_YYerror;
            if (0 <= yyn && yyn <= YYLAST && yycheck[yyn] === YYSYMBOL_YYerror) {
              yyn = yytable[yyn];
              if (0 < yyn) {
                break;
              }
            }
          }
          // Pop the current state because it cannot handle the error token.
          if (samePtr(subArr(yyssp$, yyssp), yyss)) {
            { $pc = 10; continue jump; }
          }
          yyerror_range[1] = yylsp$[yylsp];
          yydestruct($("Error: popping"), yystos.$m.u8[yystos.$o + yystate], yyvsp, subArr(yylsp$, yylsp), plpgsql_parse_result_p, yyscanner);
          yyvsp = YYSTYPE.at(yyvsp, -1), yyssp -= 1, yylsp -= 1;
          yystate = yyssp$[yyssp];
        }
        (yyvsp = YYSTYPE.at(yyvsp, 1)).$set(yylval);
        yyerror_range[2] = yylloc[0];
        ++yylsp;
        yylsp$[yylsp] = yyerror_range[1];
        // Shift the error token.
        yystate = yyn;
        { $pc = 1; continue jump; }
      case 9: // yyacceptlab
        // -------------------------------------.
        // | yyacceptlab -- YYACCEPT comes here.  |
        // `-------------------------------------
        yyresult = 0;
        { $pc = 12; continue jump; }
      case 10: // yyabortlab
        // -----------------------------------.
        // | yyabortlab -- YYABORT comes here.  |
        // `-----------------------------------
        yyresult = 1;
        { $pc = 12; continue jump; }
      case 11: // yyexhaustedlab
        // -----------------------------------------------------------.
        // | yyexhaustedlab -- YYNOMEM (memory exhaustion) comes here.  |
        // `-----------------------------------------------------------
        plpgsql_yyerror(yylloc, plpgsql_parse_result_p, yyscanner, $("memory exhausted"));
        yyresult = 2;
        { $pc = 12; continue jump; }
      case 12: // yyreturnlab
        // ----------------------------------------------------------.
        // | yyreturnlab -- parsing is finished, clean up and return.  |
        // `----------------------------------------------------------
        if (yychar !== YYEMPTY) {
          // Make sure we have latest lookahead translation.  See comments at
          // user semantic actions for why this is necessary.
          yytoken = (0 <= yychar && yychar <= 385 ? yytranslate.$m.u8[yytranslate.$o + yychar] | 0 : YYSYMBOL_YYUNDEF) >>> 0;
          yydestruct($("Cleanup: discarding lookahead"), yytoken, yylval, yylloc, plpgsql_parse_result_p, yyscanner);
        }
        // Do not reclaim the symbols of the rule whose action triggered
        // this YYABORT or YYACCEPT.
        yyvsp = YYSTYPE.at(yyvsp, -yylen), yyssp -= yylen, yylsp -= yylen;
        while (!samePtr(subArr(yyssp$, yyssp), yyss)) {
          yydestruct($("Cleanup: popping"), yystos.$m.u8[yystos.$o + yyssp$[yyssp]], yyvsp, subArr(yylsp$, yylsp), plpgsql_parse_result_p, yyscanner);
          yyvsp = YYSTYPE.at(yyvsp, -1), yyssp -= 1, yylsp -= 1;
        }
        if (!samePtr(yyss, yyssa)) {
          pfree(typed(yyss, "i16"));
        }
        return yyresult;
    }
  }
}

/**
 * Check whether a token represents an "unreserved keyword".
 * We have various places where we want to recognize a keyword in preference
 * to a variable name, but not reserve that keyword in other contexts.
 * Hence, this kluge.
 */
export function tok_is_keyword(token: number, lval: YYSTYPE, kw_token: number, kw_str: Ptr): boolean {
  if (token === kw_token) {
    // Normal case, was recognized by scanner (no conflicting variable)
    return true;
  } else if (token === T_DATUM) {
    // It's a variable, so recheck the string name.  Note we will not
    // match composite names (hence an unreserved word followed by "."
    // will not be recognized).
    if (!lval.quoted && lval.ident !== null && strcmp(lval.ident, kw_str) === 0) {
      return true;
    }
  }
  return false; // not the keyword
}

/**
 * Convenience routine to complain when we expected T_DATUM and got T_WORD,
 * ie, unrecognized variable.
 */
export function word_is_not_variable(word_: PLword, location: number, yyscanner: any): void {
  throw ereport(21, 'pl_gram.y', 2635, 'word_is_not_variable')(errcode(16801924), errmsg("\"%s\" is not a known variable", word_.ident), plpgsql_scanner_errposition(location, yyscanner));
}

/** Same, for a CWORD */
export function cword_is_not_variable(cword: PLcword, location: number, yyscanner: any): void {
  throw ereport(21, 'pl_gram.y', 2646, 'cword_is_not_variable')(errcode(16801924), errmsg("\"%s\" is not a known variable", NameListToString(cword.idents)), plpgsql_scanner_errposition(location, yyscanner));
}

/**
 * Convenience routine to complain when we expected T_DATUM and got
 * something else.  "tok" must be the current token, since we also
 * look at yylval and yylloc.
 */
export function current_token_is_not_variable(tok: number, yylvalp: YYSTYPE, yyllocp: Arr<number>, yyscanner: any): void {
  if (tok === T_WORD) {
    word_is_not_variable(yylvalp, yyllocp[0], yyscanner);
  } else if (tok === T_CWORD) {
    cword_is_not_variable(yylvalp, yyllocp[0], yyscanner);
  } else {
    plpgsql_yyerror(yyllocp, null, yyscanner, $("syntax error"));
  }
}

/** Convenience routine to construct a PLpgSQL_expr struct */
export function make_plpgsql_expr(query: Ptr, parsemode: RawParseMode): PLpgSQL_expr {
  const expr: PLpgSQL_expr = new PLpgSQL_expr();
  expr.query = pstrdup(query);
  expr.parseMode = parsemode;
  expr.func = plpgsql_curr_compile;
  expr.ns = plpgsql_ns_top();
  // might get changed later during parsing:
  expr.target_param = -1;
  expr.target_is_local = false;
  // other fields are left as zeroes until first execution
  return expr;
}

/** Mark a PLpgSQL_expr as being the source of an assignment to target */
export function mark_expr_as_assignment_source(expr: PLpgSQL_expr, target: PLpgSQL_datum): void {
  // Mark the expression as being an assignment source, if target is a
  // simple variable.  We don't currently support optimized assignments to
  // other DTYPEs, so no need to mark in other cases.
  if (target.dtype === PLPGSQL_DTYPE_VAR) {
    expr.target_param = target.dno;
    // For now, assume the target is local to the nearest enclosing
    // exception block.  That's correct if the function contains no
    // exception blocks; otherwise we'll update this later.
    expr.target_is_local = true;
  } else {
    expr.target_param = -1; // should be that already
    expr.target_is_local = false; // ditto
  }
}

/** Convenience routine to read an expression with one possible terminator */
export function read_sql_expression(until: number, expected: Ptr, yylvalp: YYSTYPE, yyllocp: Arr<number>, yyscanner: any): PLpgSQL_expr {
  return read_sql_construct(until, 0, 0, expected, RAW_PARSE_PLPGSQL_EXPR, true, true, null, null, yylvalp, yyllocp, yyscanner);
}

/** Convenience routine to read an expression with two possible terminators */
export function read_sql_expression2(until: number, until2: number, expected: Ptr, endtoken: Arr<number>, yylvalp: YYSTYPE, yyllocp: Arr<number>, yyscanner: any): PLpgSQL_expr {
  return read_sql_construct(until, until2, 0, expected, RAW_PARSE_PLPGSQL_EXPR, true, true, null, endtoken, yylvalp, yyllocp, yyscanner);
}

/** Convenience routine to read a SQL statement that must end with ';' */
export function read_sql_stmt(yylvalp: YYSTYPE, yyllocp: Arr<number>, yyscanner: any): PLpgSQL_expr {
  return read_sql_construct(59 /* ';' */, 0, 0, $(";"), RAW_PARSE_DEFAULT, false, true, null, null, yylvalp, yyllocp, yyscanner);
}

/**
 * Read a SQL construct and build a PLpgSQL_expr for it.
 *
 * until:    token code for expected terminator
 * until2:    token code for alternate terminator (pass 0 if none)
 * until3:    token code for another alternate terminator (pass 0 if none)
 * expected:  text to use in complaining that terminator was not found
 * parsemode:  raw_parser() mode to use
 * isexpression: whether to say we're reading an "expression" or a "statement"
 * valid_sql:   whether to check the syntax of the expr
 * startloc:  if not NULL, location of first token is stored at *startloc
 * endtoken:  if not NULL, ending token is stored at *endtoken
 *       (this is only interesting if until2 or until3 isn't zero)
 */
export function read_sql_construct(until: number, until2: number, until3: number, expected: Ptr, parsemode: RawParseMode, isexpression: boolean, valid_sql: boolean, startloc: Arr<number>, endtoken: Arr<number>, yylvalp: YYSTYPE, yyllocp: Arr<number>, yyscanner: any): PLpgSQL_expr {
  let tok: number = 0;
  let save_IdentifierLookup: IdentifierLookup = 0;
  let startlocation: number = -1;
  let endlocation: number = -1;
  let parenlevel: number = 0;
  let expr: PLpgSQL_expr = null;
  const ds = new StringInfoData();
  initStringInfo(ds);
  // special lookup mode for identifiers within the SQL text
  save_IdentifierLookup = plpgsql_IdentifierLookup;
  set_plpgsql_IdentifierLookup(IDENTIFIER_LOOKUP_EXPR);
  for (;;) {
    tok = plpgsql_yylex(yylvalp, yyllocp, yyscanner);
    if (startlocation < 0) {
      // remember loc of first token
      startlocation = yyllocp[0];
    }
    if (tok === until && parenlevel === 0) {
      break;
    }
    if (tok === until2 && parenlevel === 0) {
      break;
    }
    if (tok === until3 && parenlevel === 0) {
      break;
    }
    if (tok === 40 /* '(' */ || tok === 91 /* '[' */) {
      parenlevel++;
    } else if (tok === 41 /* ')' */ || tok === 93 /* ']' */) {
      parenlevel--;
      if (parenlevel < 0) {
        plpgsql_yyerror(yyllocp, null, yyscanner, $("mismatched parentheses"));
      }
    }
    // End of function definition is an error, and we don't expect to hit
    // a semicolon either (unless it's the until symbol, in which case we
    // should have fallen out above).
    if (tok === 0 || tok === 59 /* ';' */) {
      if (parenlevel !== 0) {
        plpgsql_yyerror(yyllocp, null, yyscanner, $("mismatched parentheses"));
      }
      if (isexpression) {
        throw ereport(21, 'pl_gram.y', 2816, 'read_sql_construct')(errcode(16801924), errmsg("missing \"%s\" at end of SQL expression", expected), plpgsql_scanner_errposition(yyllocp[0], yyscanner));
      } else {
        throw ereport(21, 'pl_gram.y', 2822, 'read_sql_construct')(errcode(16801924), errmsg("missing \"%s\" at end of SQL statement", expected), plpgsql_scanner_errposition(yyllocp[0], yyscanner));
      }
    }
    // Remember end+1 location of last accepted token
    endlocation = yyllocp[0] + plpgsql_token_length(yyscanner);
  }
  set_plpgsql_IdentifierLookup(save_IdentifierLookup);
  if (startloc) {
    startloc[0] = startlocation;
  }
  if (endtoken) {
    endtoken[0] = tok;
  }
  // give helpful complaint about empty input
  if (startlocation >= endlocation) {
    if (isexpression) {
      plpgsql_yyerror(yyllocp, null, yyscanner, $("missing expression"));
    } else {
      plpgsql_yyerror(yyllocp, null, yyscanner, $("missing SQL statement"));
    }
  }
  // We save only the text from startlocation to endlocation-1.  This
  // suppresses the "until" token as well as any whitespace or comments
  // following the last accepted token.  (We used to strip such trailing
  // whitespace by hand, but that causes problems if there's a "-- comment"
  // in front of said whitespace.)
  plpgsql_append_source_text(ds, startlocation, endlocation, yyscanner);
  expr = make_plpgsql_expr(ds.data, parsemode);
  pfree(ds.data);
  if (valid_sql) {
    check_sql_expr(expr.query, expr.parseMode, startlocation, yyscanner);
  }
  return expr;
}

/**
 * Read a datatype declaration, consuming the current lookahead token if any.
 * Returns a PLpgSQL_type struct.
 */
export function read_datatype(tok: number, yylvalp: YYSTYPE, yyllocp: Arr<number>, yyscanner: any): PLpgSQL_type {
  let type_name: Ptr = null;
  let startlocation: number = 0;
  let result: PLpgSQL_type = null;
  let parenlevel: number = 0;
  // Should only be called while parsing DECLARE sections
  // Often there will be a lookahead token, but if not, get one
  if (tok === YYEMPTY) {
    tok = plpgsql_yylex(yylvalp, yyllocp, yyscanner);
  }
  // The current token is the start of what we'll pass to parse_datatype
  startlocation = yyllocp[0];
  // If we have a simple or composite identifier, check for %TYPE and
  // %ROWTYPE constructs.
  if (tok === T_WORD) {
    const dtname: Ptr = yylvalp.ident;
    tok = plpgsql_yylex(yylvalp, yyllocp, yyscanner);
    if (tok === 37 /* '%' */) {
      tok = plpgsql_yylex(yylvalp, yyllocp, yyscanner);
      if (tok_is_keyword(tok, yylvalp, K_TYPE, $("type"))) {
        result = plpgsql_parse_wordtype(dtname);
      } else if (tok_is_keyword(tok, yylvalp, K_ROWTYPE, $("rowtype"))) {
        result = plpgsql_parse_wordrowtype(dtname);
      }
    }
  } else if (plpgsql_token_is_unreserved_keyword(tok)) {
    const dtname: Ptr = pstrdup(yylvalp.keyword);
    tok = plpgsql_yylex(yylvalp, yyllocp, yyscanner);
    if (tok === 37 /* '%' */) {
      tok = plpgsql_yylex(yylvalp, yyllocp, yyscanner);
      if (tok_is_keyword(tok, yylvalp, K_TYPE, $("type"))) {
        result = plpgsql_parse_wordtype(dtname);
      } else if (tok_is_keyword(tok, yylvalp, K_ROWTYPE, $("rowtype"))) {
        result = plpgsql_parse_wordrowtype(dtname);
      }
    }
  } else if (tok === T_CWORD) {
    const dtnames: List = yylvalp.idents;
    tok = plpgsql_yylex(yylvalp, yyllocp, yyscanner);
    if (tok === 37 /* '%' */) {
      tok = plpgsql_yylex(yylvalp, yyllocp, yyscanner);
      if (tok_is_keyword(tok, yylvalp, K_TYPE, $("type"))) {
        result = plpgsql_parse_cwordtype(dtnames);
      } else if (tok_is_keyword(tok, yylvalp, K_ROWTYPE, $("rowtype"))) {
        result = plpgsql_parse_cwordrowtype(dtnames);
      }
    }
  }
  // If we recognized a %TYPE or %ROWTYPE construct, see if it is followed
  // by array decoration: [ ARRAY ] [ '[' [ iconst ] ']' [ ... ] ]
  //
  // Like the core parser, we ignore the specific numbers and sizes of
  // dimensions; arrays of different dimensionality are still the same type
  // in Postgres.
  if (result) {
    let is_array: boolean = false;
    tok = plpgsql_yylex(yylvalp, yyllocp, yyscanner);
    if (tok_is_keyword(tok, yylvalp, K_ARRAY, $("array"))) {
      is_array = true;
      tok = plpgsql_yylex(yylvalp, yyllocp, yyscanner);
    }
    while (tok === 91 /* '[' */) {
      is_array = true;
      tok = plpgsql_yylex(yylvalp, yyllocp, yyscanner);
      if (tok === ICONST) {
        tok = plpgsql_yylex(yylvalp, yyllocp, yyscanner);
      }
      if (tok !== 93 /* ']' */) {
        plpgsql_yyerror(yyllocp, null, yyscanner, $("syntax error, expected \"]\""));
      }
      tok = plpgsql_yylex(yylvalp, yyllocp, yyscanner);
    }
    plpgsql_push_back_token(tok, yylvalp, yyllocp, yyscanner);
    if (is_array) {
      result = plpgsql_build_datatype_arrayof(result);
    }
    return result;
  }
  // Not %TYPE or %ROWTYPE, so scan to the end of the datatype declaration,
  // which could include typmod or array decoration.  We are not very picky
  // here, instead relying on parse_datatype to complain about garbage.  But
  // we must count parens to handle typmods within cursor_arg correctly.
  while (tok !== 59 /* ';' */) {
    if (tok === 0) {
      if (parenlevel !== 0) {
        plpgsql_yyerror(yyllocp, null, yyscanner, $("mismatched parentheses"));
      } else {
        plpgsql_yyerror(yyllocp, null, yyscanner, $("incomplete data type declaration"));
      }
    }
    // Possible followers for datatype in a declaration
    if (tok === K_COLLATE || tok === K_NOT || tok === 61 /* '=' */ || tok === COLON_EQUALS || tok === K_DEFAULT) {
      break;
    }
    // Possible followers for datatype in a cursor_arg list
    if ((tok === 44 /* ',' */ || tok === 41 /* ')' */) && parenlevel === 0) {
      break;
    }
    if (tok === 40 /* '(' */) {
      parenlevel++;
    } else if (tok === 41 /* ')' */) {
      parenlevel--;
    }
    tok = plpgsql_yylex(yylvalp, yyllocp, yyscanner);
  }
  const ds = new StringInfoData();
  // set up ds to contain complete typename text
  initStringInfo(ds);
  plpgsql_append_source_text(ds, startlocation, yyllocp[0], yyscanner);
  type_name = ds.data;
  if (type_name.$m.i8[type_name.$o] === 0 /* \x0 */) {
    plpgsql_yyerror(yyllocp, null, yyscanner, $("missing data type declaration"));
  }
  result = parse_datatype(type_name, startlocation, yyscanner);
  pfree(ds.data);
  plpgsql_push_back_token(tok, yylvalp, yyllocp, yyscanner);
  return result;
}

/**
 * Read a generic SQL statement.  We have already read its first token;
 * firsttoken is that token's code and location its starting location.
 * If firsttoken == T_WORD, pass its yylval value as "word", else pass NULL.
 */
export function make_execsql_stmt(firsttoken: number, location: number, word_: PLword, yylvalp: YYSTYPE, yyllocp: Arr<number>, yyscanner: any): PLpgSQL_stmt {
  let save_IdentifierLookup: IdentifierLookup = 0;
  let execsql: PLpgSQL_stmt_execsql = null;
  let expr: PLpgSQL_expr = null;
  const target = [null] as Arr<PLpgSQL_variable>;
  let tok: number = 0;
  let prev_tok: number = 0;
  let have_into: boolean = false;
  const have_strict = [false];
  let into_start_loc: number = -1;
  let into_end_loc: number = -1;
  let paren_depth: number = 0;
  let begin_depth: number = 0;
  let in_routine_definition: boolean = false;
  let token_count: number = 0;
  const ds = new StringInfoData();
  // records the first few tokens
  initStringInfo(ds);
  const tokens = newBytes(4);
  memset(tokens, 0, 4);
  // special lookup mode for identifiers within the SQL text
  save_IdentifierLookup = plpgsql_IdentifierLookup;
  set_plpgsql_IdentifierLookup(IDENTIFIER_LOOKUP_EXPR);
  // Scan to the end of the SQL command.  Identify any INTO-variables clause
  // lurking within it, and parse that via read_into_target().
  //
  // The end of the statement is defined by a semicolon ... except that
  // semicolons within parentheses or BEGIN/END blocks don't terminate a
  // statement.  We follow psql's lead in not recognizing BEGIN/END except
  // after CREATE [OR REPLACE] {FUNCTION|PROCEDURE}.  END can also appear
  // within a CASE construct, so we treat CASE/END like BEGIN/END.
  //
  // Because INTO is sometimes used in the main SQL grammar, we have to be
  // careful not to take any such usage of INTO as a PL/pgSQL INTO clause.
  // There are currently three such cases:
  //
  // 1. SELECT ... INTO.  We don't care, we just override that with the
  // PL/pgSQL definition.
  //
  // 2. INSERT INTO.  This is relatively easy to recognize since the words
  // must appear adjacently; but we can't assume INSERT starts the command,
  // because it can appear in CREATE RULE or WITH.  Unfortunately, INSERT is
  // *not* fully reserved, so that means there is a chance of a false match;
  // but it's not very likely.
  //
  // 3. IMPORT FOREIGN SCHEMA ... INTO.  This is not allowed in CREATE RULE
  // or WITH, so we just check for IMPORT as the command's first token. (If
  // IMPORT FOREIGN SCHEMA returned data someone might wish to capture with
  // an INTO-variables clause, we'd have to work much harder here.)
  //
  // Fortunately, INTO is a fully reserved word in the main grammar, so at
  // least we need not worry about it appearing as an identifier.
  //
  // Any future additional uses of INTO in the main grammar will doubtless
  // break this logic again ... beware!
  tok = firsttoken;
  if (tok === T_WORD && strcmp(word_.ident, $("create")) === 0) {
    tokens.$m.i8[tokens.$o + token_count] = 99 /* 'c' */;
  }
  token_count++;
  for (;;) {
    prev_tok = tok;
    tok = plpgsql_yylex(yylvalp, yyllocp, yyscanner);
    if (have_into && into_end_loc < 0) {
      into_end_loc = yyllocp[0]; // token after the INTO part
    }
    // Detect CREATE [OR REPLACE] {FUNCTION|PROCEDURE}
    if (tokens.$m.i8[tokens.$o] === 99 /* 'c' */ && token_count < 4) {
      if (tok === K_OR) {
        tokens.$m.i8[tokens.$o + token_count] = 111 /* 'o' */;
      } else if (tok === T_WORD && strcmp(yylvalp.ident, $("replace")) === 0) {
        tokens.$m.i8[tokens.$o + token_count] = 114 /* 'r' */;
      } else if (tok === T_WORD && strcmp(yylvalp.ident, $("function")) === 0) {
        tokens.$m.i8[tokens.$o + token_count] = 102 /* 'f' */;
      } else if (tok === T_WORD && strcmp(yylvalp.ident, $("procedure")) === 0) {
        tokens.$m.i8[tokens.$o + token_count] = 102 /* 'f' */; // treat same as "function"
      }
      if (tokens.$m.i8[tokens.$o + 1] === 102 /* 'f' */ || tokens.$m.i8[tokens.$o + 1] === 111 /* 'o' */ && tokens.$m.i8[tokens.$o + 2] === 114 /* 'r' */ && tokens.$m.i8[tokens.$o + 3] === 102 /* 'f' */) {
        in_routine_definition = true;
      }
      token_count++;
    }
    // Track paren nesting (needed for CREATE RULE syntax)
    if (tok === 40 /* '(' */) {
      paren_depth++;
    } else if (tok === 41 /* ')' */ && paren_depth > 0) {
      paren_depth--;
    }
    // We need track BEGIN/END nesting only in a routine definition
    if (in_routine_definition && paren_depth === 0) {
      if (tok === K_BEGIN || tok === K_CASE) {
        begin_depth++;
      } else if (tok === K_END && begin_depth > 0) {
        begin_depth--;
      }
    }
    // Command-ending semicolon?
    if (tok === 59 /* ';' */ && paren_depth === 0 && begin_depth === 0) {
      break;
    }
    if (tok === 0) {
      plpgsql_yyerror(yyllocp, null, yyscanner, $("unexpected end of function definition"));
    }
    if (tok === K_INTO) {
      if (prev_tok === K_INSERT) {
        continue;
      }
      // INSERT INTO is not an INTO-target
      if (prev_tok === K_MERGE) {
        continue;
      }
      // MERGE INTO is not an INTO-target
      if (firsttoken === K_IMPORT) {
        continue;
      }
      // IMPORT ... INTO is not an INTO-target
      if (have_into) {
        plpgsql_yyerror(yyllocp, null, yyscanner, $("INTO specified more than once"));
      }
      have_into = true;
      into_start_loc = yyllocp[0];
      set_plpgsql_IdentifierLookup(IDENTIFIER_LOOKUP_NORMAL);
      read_into_target(target, have_strict, yylvalp, yyllocp, yyscanner);
      set_plpgsql_IdentifierLookup(IDENTIFIER_LOOKUP_EXPR);
    }
  }
  set_plpgsql_IdentifierLookup(save_IdentifierLookup);
  if (have_into) {
    // Insert an appropriate number of spaces corresponding to the INTO
    // text, so that locations within the redacted SQL statement still
    // line up with those in the original source text.
    plpgsql_append_source_text(ds, location, into_start_loc, yyscanner);
    appendStringInfoSpaces(ds, into_end_loc - into_start_loc);
    plpgsql_append_source_text(ds, into_end_loc, yyllocp[0], yyscanner);
  } else {
    plpgsql_append_source_text(ds, location, yyllocp[0], yyscanner);
  }
  // trim any trailing whitespace, for neatness
  while (ds.len > 0 && scanner_isspace(ds.data.$i8(ds.len - 1))) {
    ds.data.$put(--ds.len, 0 /* \x0 */);
  }
  expr = make_plpgsql_expr(ds.data, RAW_PARSE_DEFAULT);
  pfree(ds.data);
  check_sql_expr(expr.query, expr.parseMode, location, yyscanner);
  execsql = new PLpgSQL_stmt_execsql();
  execsql.cmd_type = PLPGSQL_STMT_EXECSQL;
  execsql.lineno = plpgsql_location_to_lineno(location, yyscanner);
  execsql.stmtid = ++plpgsql_curr_compile.nstatements;
  execsql.sqlstmt = expr;
  execsql.into = have_into;
  execsql.strict = have_strict[0];
  execsql.target = target[0];
  return execsql as any as PLpgSQL_stmt;
}

/** Read FETCH or MOVE direction clause (everything through FROM/IN). */
export function read_fetch_direction(yylvalp: YYSTYPE, yyllocp: Arr<number>, yyscanner: any): PLpgSQL_stmt_fetch {
  let fetch: PLpgSQL_stmt_fetch = null;
  let tok: number = 0;
  const check_FROM = [true];
  // We create the PLpgSQL_stmt_fetch struct here, but only fill in the
  // fields arising from the optional direction clause
  fetch = new PLpgSQL_stmt_fetch();
  fetch.cmd_type = PLPGSQL_STMT_FETCH;
  fetch.stmtid = ++plpgsql_curr_compile.nstatements;
  // set direction defaults:
  fetch.direction = FETCH_FORWARD;
  fetch.how_many = 1;
  fetch.expr = null;
  fetch.returns_multiple_rows = false;
  tok = plpgsql_yylex(yylvalp, yyllocp, yyscanner);
  if (tok === 0) {
    plpgsql_yyerror(yyllocp, null, yyscanner, $("unexpected end of function definition"));
  }
  if (tok_is_keyword(tok, yylvalp, K_NEXT, $("next"))) {
    // use defaults
  } else if (tok_is_keyword(tok, yylvalp, K_PRIOR, $("prior"))) {
    fetch.direction = FETCH_BACKWARD;
  } else if (tok_is_keyword(tok, yylvalp, K_FIRST, $("first"))) {
    fetch.direction = FETCH_ABSOLUTE;
  } else if (tok_is_keyword(tok, yylvalp, K_LAST, $("last"))) {
    fetch.direction = FETCH_ABSOLUTE;
    fetch.how_many = -1;
  } else if (tok_is_keyword(tok, yylvalp, K_ABSOLUTE, $("absolute"))) {
    fetch.direction = FETCH_ABSOLUTE;
    fetch.expr = read_sql_expression2(K_FROM, K_IN, $("FROM or IN"), null, yylvalp, yyllocp, yyscanner);
    check_FROM[0] = false;
  } else if (tok_is_keyword(tok, yylvalp, K_RELATIVE, $("relative"))) {
    fetch.direction = FETCH_RELATIVE;
    fetch.expr = read_sql_expression2(K_FROM, K_IN, $("FROM or IN"), null, yylvalp, yyllocp, yyscanner);
    check_FROM[0] = false;
  } else if (tok_is_keyword(tok, yylvalp, K_ALL, $("all"))) {
    fetch.how_many = 9223372036854775807;
    fetch.returns_multiple_rows = true;
  } else if (tok_is_keyword(tok, yylvalp, K_FORWARD, $("forward"))) {
    complete_direction(fetch, check_FROM, yylvalp, yyllocp, yyscanner);
  } else if (tok_is_keyword(tok, yylvalp, K_BACKWARD, $("backward"))) {
    fetch.direction = FETCH_BACKWARD;
    complete_direction(fetch, check_FROM, yylvalp, yyllocp, yyscanner);
  } else if (tok === K_FROM || tok === K_IN) {
    // empty direction
    check_FROM[0] = false;
  } else if (tok === T_DATUM) {
    // Assume there's no direction clause and tok is a cursor name
    plpgsql_push_back_token(tok, yylvalp, yyllocp, yyscanner);
    check_FROM[0] = false;
  } else {
    // Assume it's a count expression with no preceding keyword. Note: we
    // allow this syntax because core SQL does, but it's ambiguous with
    // the case of an omitted direction clause; for instance, "MOVE n IN
    // c" will fail if n is a variable, because the preceding else-arm
    // will trigger.  Perhaps this can be improved someday, but it hardly
    // seems worth a lot of work.
    plpgsql_push_back_token(tok, yylvalp, yyllocp, yyscanner);
    fetch.expr = read_sql_expression2(K_FROM, K_IN, $("FROM or IN"), null, yylvalp, yyllocp, yyscanner);
    fetch.returns_multiple_rows = true;
    check_FROM[0] = false;
  }
  // check FROM or IN keyword after direction's specification
  if (check_FROM[0]) {
    tok = plpgsql_yylex(yylvalp, yyllocp, yyscanner);
    if (tok !== K_FROM && tok !== K_IN) {
      plpgsql_yyerror(yyllocp, null, yyscanner, $("expected FROM or IN"));
    }
  }
  return fetch;
}

/**
 * Process remainder of FETCH/MOVE direction after FORWARD or BACKWARD.
 * Allows these cases:
 *   FORWARD expr,  FORWARD ALL,  FORWARD
 *   BACKWARD expr, BACKWARD ALL, BACKWARD
 */
export function complete_direction(fetch: PLpgSQL_stmt_fetch, check_FROM: Arr<boolean>, yylvalp: YYSTYPE, yyllocp: Arr<number>, yyscanner: any): void {
  let tok: number = 0;
  tok = plpgsql_yylex(yylvalp, yyllocp, yyscanner);
  if (tok === 0) {
    plpgsql_yyerror(yyllocp, null, yyscanner, $("unexpected end of function definition"));
  }
  if (tok === K_FROM || tok === K_IN) {
    check_FROM[0] = false;
    return;
  }
  if (tok === K_ALL) {
    fetch.how_many = 9223372036854775807;
    fetch.returns_multiple_rows = true;
    check_FROM[0] = true;
    return;
  }
  plpgsql_push_back_token(tok, yylvalp, yyllocp, yyscanner);
  fetch.expr = read_sql_expression2(K_FROM, K_IN, $("FROM or IN"), null, yylvalp, yyllocp, yyscanner);
  fetch.returns_multiple_rows = true;
  check_FROM[0] = false;
}

export function make_return_stmt(location: number, yylvalp: YYSTYPE, yyllocp: Arr<number>, yyscanner: any): PLpgSQL_stmt {
  let new_: PLpgSQL_stmt_return = null;
  new_ = new PLpgSQL_stmt_return();
  new_.cmd_type = PLPGSQL_STMT_RETURN;
  new_.lineno = plpgsql_location_to_lineno(location, yyscanner);
  new_.stmtid = ++plpgsql_curr_compile.nstatements;
  new_.expr = null;
  new_.retvarno = -1;
  if (plpgsql_curr_compile.fn_retset) {
    if (plpgsql_yylex(yylvalp, yyllocp, yyscanner) !== 59 /* ';' */) {
      throw ereport(21, 'pl_gram.y', 3373, 'make_return_stmt')(errcode(67141764), errmsg("RETURN cannot have a parameter in function returning set"), errhint("Use RETURN NEXT or RETURN QUERY."), plpgsql_scanner_errposition(yyllocp[0], yyscanner));
    }
  } else if (plpgsql_curr_compile.fn_rettype === VOIDOID) {
    if (plpgsql_yylex(yylvalp, yyllocp, yyscanner) !== 59 /* ';' */) {
      if (plpgsql_curr_compile.fn_prokind === PROKIND_PROCEDURE) {
        throw ereport(21, 'pl_gram.y', 3384, 'make_return_stmt')(errcode(16801924), errmsg("RETURN cannot have a parameter in a procedure"), plpgsql_scanner_errposition(yyllocp[0], yyscanner));
      } else {
        throw ereport(21, 'pl_gram.y', 3389, 'make_return_stmt')(errcode(67141764), errmsg("RETURN cannot have a parameter in function returning void"), plpgsql_scanner_errposition(yyllocp[0], yyscanner));
      }
    }
  } else if (plpgsql_curr_compile.out_param_varno >= 0) {
    if (plpgsql_yylex(yylvalp, yyllocp, yyscanner) !== 59 /* ';' */) {
      throw ereport(21, 'pl_gram.y', 3398, 'make_return_stmt')(errcode(67141764), errmsg("RETURN cannot have a parameter in function with OUT parameters"), plpgsql_scanner_errposition(yyllocp[0], yyscanner));
    }
    new_.retvarno = plpgsql_curr_compile.out_param_varno;
  } else {
    // We want to special-case simple variable references for efficiency.
    // So peek ahead to see if that's what we have.
    let tok: number = plpgsql_yylex(yylvalp, yyllocp, yyscanner);
    if (tok === T_DATUM && plpgsql_peek(yyscanner) === 59 /* ';' */ && (yylvalp.datum.dtype === PLPGSQL_DTYPE_VAR || yylvalp.datum.dtype === PLPGSQL_DTYPE_PROMISE || yylvalp.datum.dtype === PLPGSQL_DTYPE_ROW || yylvalp.datum.dtype === PLPGSQL_DTYPE_REC)) {
      new_.retvarno = yylvalp.datum.dno;
      // eat the semicolon token that we only peeked at above
      tok = plpgsql_yylex(yylvalp, yyllocp, yyscanner);
    } else {
      // Not (just) a variable name, so treat as expression.
      //
      // Note that a well-formed expression is _required_ here; anything
      // else is a compile-time error.
      plpgsql_push_back_token(tok, yylvalp, yyllocp, yyscanner);
      new_.expr = read_sql_expression(59 /* ';' */, $(";"), yylvalp, yyllocp, yyscanner);
    }
  }
  return new_ as any as PLpgSQL_stmt;
}

export function make_return_next_stmt(location: number, yylvalp: YYSTYPE, yyllocp: Arr<number>, yyscanner: any): PLpgSQL_stmt {
  let new_: PLpgSQL_stmt_return_next = null;
  if (!plpgsql_curr_compile.fn_retset) {
    throw ereport(21, 'pl_gram.y', 3446, 'make_return_next_stmt')(errcode(67141764), errmsg("cannot use RETURN NEXT in a non-SETOF function"), plpgsql_scanner_errposition(location, yyscanner));
  }
  new_ = new PLpgSQL_stmt_return_next();
  new_.cmd_type = PLPGSQL_STMT_RETURN_NEXT;
  new_.lineno = plpgsql_location_to_lineno(location, yyscanner);
  new_.stmtid = ++plpgsql_curr_compile.nstatements;
  new_.expr = null;
  new_.retvarno = -1;
  if (plpgsql_curr_compile.out_param_varno >= 0) {
    if (plpgsql_yylex(yylvalp, yyllocp, yyscanner) !== 59 /* ';' */) {
      throw ereport(21, 'pl_gram.y', 3461, 'make_return_next_stmt')(errcode(67141764), errmsg("RETURN NEXT cannot have a parameter in function with OUT parameters"), plpgsql_scanner_errposition(yyllocp[0], yyscanner));
    }
    new_.retvarno = plpgsql_curr_compile.out_param_varno;
  } else {
    // We want to special-case simple variable references for efficiency.
    // So peek ahead to see if that's what we have.
    let tok: number = plpgsql_yylex(yylvalp, yyllocp, yyscanner);
    if (tok === T_DATUM && plpgsql_peek(yyscanner) === 59 /* ';' */ && (yylvalp.datum.dtype === PLPGSQL_DTYPE_VAR || yylvalp.datum.dtype === PLPGSQL_DTYPE_PROMISE || yylvalp.datum.dtype === PLPGSQL_DTYPE_ROW || yylvalp.datum.dtype === PLPGSQL_DTYPE_REC)) {
      new_.retvarno = yylvalp.datum.dno;
      // eat the semicolon token that we only peeked at above
      tok = plpgsql_yylex(yylvalp, yyllocp, yyscanner);
    } else {
      // Not (just) a variable name, so treat as expression.
      //
      // Note that a well-formed expression is _required_ here; anything
      // else is a compile-time error.
      plpgsql_push_back_token(tok, yylvalp, yyllocp, yyscanner);
      new_.expr = read_sql_expression(59 /* ';' */, $(";"), yylvalp, yyllocp, yyscanner);
    }
  }
  return new_ as any as PLpgSQL_stmt;
}

export function make_return_query_stmt(location: number, yylvalp: YYSTYPE, yyllocp: Arr<number>, yyscanner: any): PLpgSQL_stmt {
  let new_: PLpgSQL_stmt_return_query = null;
  let tok: number = 0;
  if (!plpgsql_curr_compile.fn_retset) {
    throw ereport(21, 'pl_gram.y', 3510, 'make_return_query_stmt')(errcode(67141764), errmsg("cannot use RETURN QUERY in a non-SETOF function"), plpgsql_scanner_errposition(location, yyscanner));
  }
  new_ = new PLpgSQL_stmt_return_query();
  new_.cmd_type = PLPGSQL_STMT_RETURN_QUERY;
  new_.lineno = plpgsql_location_to_lineno(location, yyscanner);
  new_.stmtid = ++plpgsql_curr_compile.nstatements;
  // check for RETURN QUERY EXECUTE
  tok = plpgsql_yylex(yylvalp, yyllocp, yyscanner);
  if (!tok_is_keyword(tok, yylvalp, K_EXECUTE, $("execute"))) {
    // ordinary static query
    plpgsql_push_back_token(tok, yylvalp, yyllocp, yyscanner);
    new_.query = read_sql_stmt(yylvalp, yyllocp, yyscanner);
  } else {
    // dynamic SQL
    const term = [0];
    new_.dynquery = read_sql_expression2(59 /* ';' */, K_USING, $("; or USING"), term, yylvalp, yyllocp, yyscanner);
    if (term[0] === K_USING) {
      do {
        let expr: PLpgSQL_expr = null;
        expr = read_sql_expression2(44 /* ',' */, 59 /* ';' */, $(", or ;"), term, yylvalp, yyllocp, yyscanner);
        new_.params = lappend(new_.params, expr);
      } while (term[0] === 44 /* ',' */);
    }
  }
  return new_ as any as PLpgSQL_stmt;
}

/** convenience routine to fetch the name of a T_DATUM */
export function NameOfDatum(wdatum: PLwdatum): Ptr {
  if (wdatum.ident) {
    return wdatum.ident;
  }
  return NameListToString(wdatum.idents);
}

export function check_assignable(datum: PLpgSQL_datum, location: number, yyscanner: any): void {
  switch (datum.dtype) {
    case PLPGSQL_DTYPE_VAR:
    case PLPGSQL_DTYPE_PROMISE:
    case PLPGSQL_DTYPE_REC:
      if ((datum as any as PLpgSQL_variable).isconst) {
        throw ereport(21, 'pl_gram.y', 3570, 'check_assignable')(errcode(83886210), errmsg("variable \"%s\" is declared CONSTANT", (datum as any as PLpgSQL_variable).refname), plpgsql_scanner_errposition(location, yyscanner));
      }
      break;
    case PLPGSQL_DTYPE_ROW:
      // always assignable; member vars were checked at compile time
      break;
    case PLPGSQL_DTYPE_RECFIELD:
      // assignable if parent record is
      check_assignable(plpgsql_Datums[(datum as any as PLpgSQL_recfield).recparentno], location, yyscanner);
      break;
    default:
      throw elog(21, 'pl_gram.y', 3585, 'check_assignable')("unrecognized dtype: %d", datum.dtype);
      break;
  }
}

/**
 * Read the argument of an INTO clause.  On entry, we have just read the
 * INTO keyword.
 */
export function read_into_target(target: Arr<PLpgSQL_variable>, strict: Arr<boolean>, yylvalp: YYSTYPE, yyllocp: Arr<number>, yyscanner: any): void {
  let tok: number = 0;
  // Set default results
  target[0] = null;
  if (strict) {
    strict[0] = false;
  }
  tok = plpgsql_yylex(yylvalp, yyllocp, yyscanner);
  if (strict !== null && tok_is_keyword(tok, yylvalp, K_STRICT, $("strict"))) {
    strict[0] = true;
    tok = plpgsql_yylex(yylvalp, yyllocp, yyscanner);
  }
  // Currently, a row or record variable can be the single INTO target, but
  // not a member of a multi-target list.  So we throw error if there is a
  // comma after it, because that probably means the user tried to write a
  // multi-target list.  If this ever gets generalized, we should probably
  // refactor read_into_scalar_list so it handles all cases.
  switch (tok) {
    case T_DATUM:
      if (yylvalp.datum.dtype === PLPGSQL_DTYPE_ROW || yylvalp.datum.dtype === PLPGSQL_DTYPE_REC) {
        check_assignable(yylvalp.datum, yyllocp[0], yyscanner);
        target[0] = yylvalp.datum as any as PLpgSQL_variable;
        if ((tok = plpgsql_yylex(yylvalp, yyllocp, yyscanner)) === 44 /* ',' */) {
          throw ereport(21, 'pl_gram.y', 3628, 'read_into_target')(errcode(16801924), errmsg("record variable cannot be part of multiple-item INTO list"), plpgsql_scanner_errposition(yyllocp[0], yyscanner));
        }
        plpgsql_push_back_token(tok, yylvalp, yyllocp, yyscanner);
      } else {
        target[0] = read_into_scalar_list(NameOfDatum(yylvalp), yylvalp.datum, yyllocp[0], yylvalp, yyllocp, yyscanner) as any as PLpgSQL_variable;
      }
      break;
    default:
      // just to give a better message than "syntax error"
      current_token_is_not_variable(tok, yylvalp, yyllocp, yyscanner);
  }
}

/**
 * Given the first datum and name in the INTO list, continue to read
 * comma-separated scalar variables until we run out. Then construct
 * and return a fake "row" variable that represents the list of
 * scalars.
 */
export function read_into_scalar_list(initial_name: Ptr, initial_datum: PLpgSQL_datum, initial_location: number, yylvalp: YYSTYPE, yyllocp: Arr<number>, yyscanner: any): PLpgSQL_row {
  let nfields: number = 0;
  let row: PLpgSQL_row = null;
  let tok: number = 0;
  check_assignable(initial_datum, initial_location, yyscanner);
  const fieldnames: Arr<Ptr> = newArray(1024, null);
  fieldnames[0] = initial_name;
  const varnos = numbers(Int32Array, 1024);
  varnos[0] = initial_datum.dno;
  nfields = 1;
  while ((tok = plpgsql_yylex(yylvalp, yyllocp, yyscanner)) === 44 /* ',' */) {
    // Check for array overflow
    if (nfields >= 1024) {
      throw ereport(21, 'pl_gram.y', 3676, 'read_into_scalar_list')(errcode(261), errmsg("too many INTO variables specified"), plpgsql_scanner_errposition(yyllocp[0], yyscanner));
    }
    tok = plpgsql_yylex(yylvalp, yyllocp, yyscanner);
    switch (tok) {
      case T_DATUM:
        check_assignable(yylvalp.datum, yyllocp[0], yyscanner);
        if (yylvalp.datum.dtype === PLPGSQL_DTYPE_ROW || yylvalp.datum.dtype === PLPGSQL_DTYPE_REC) {
          throw ereport(21, 'pl_gram.y', 3688, 'read_into_scalar_list')(errcode(16801924), errmsg("\"%s\" is not a scalar variable", NameOfDatum(yylvalp)), plpgsql_scanner_errposition(yyllocp[0], yyscanner));
        }
        fieldnames[nfields] = NameOfDatum(yylvalp);
        varnos[nfields++] = yylvalp.datum.dno;
        break;
      default:
        // just to give a better message than "syntax error"
        current_token_is_not_variable(tok, yylvalp, yyllocp, yyscanner);
    }
  }
  // We read an extra, non-comma token from yylex(), so push it back onto
  // the input stream
  plpgsql_push_back_token(tok, yylvalp, yyllocp, yyscanner);
  row = new PLpgSQL_row();
  row.dtype = PLPGSQL_DTYPE_ROW;
  row.refname = $("(unnamed row)");
  row.lineno = plpgsql_location_to_lineno(initial_location, yyscanner);
  row.rowtupdesc = null;
  row.nfields = nfields;
  row.fieldnames = newArray(nfields, null);
  row.varnos = numbers(Int32Array, nfields);
  while (--nfields >= 0) {
    row.fieldnames[nfields] = fieldnames[nfields];
    row.varnos[nfields] = varnos[nfields];
  }
  plpgsql_adddatum(row as any as PLpgSQL_datum);
  return row;
}

/**
 * Convert a single scalar into a "row" list.  This is exactly
 * like read_into_scalar_list except we never consume any input.
 *
 * Note: lineno could be computed from location, but since callers
 * have it at hand already, we may as well pass it in.
 */
export function make_scalar_list1(initial_name: Ptr, initial_datum: PLpgSQL_datum, lineno: number, location: number, yyscanner: any): PLpgSQL_row {
  let row: PLpgSQL_row = null;
  check_assignable(initial_datum, location, yyscanner);
  row = new PLpgSQL_row();
  row.dtype = PLPGSQL_DTYPE_ROW;
  row.refname = $("(unnamed row)");
  row.lineno = lineno;
  row.rowtupdesc = null;
  row.nfields = 1;
  row.fieldnames = newArray(1, null);
  row.varnos = numbers(Int32Array, 1);
  row.fieldnames[0] = initial_name;
  row.varnos[0] = initial_datum.dno;
  plpgsql_adddatum(row as any as PLpgSQL_datum);
  return row;
}

/**
 * When the PL/pgSQL parser expects to see a SQL statement, it is very
 * liberal in what it accepts; for example, we often assume an
 * unrecognized keyword is the beginning of a SQL statement. This
 * avoids the need to duplicate parts of the SQL grammar in the
 * PL/pgSQL grammar, but it means we can accept wildly malformed
 * input. To try and catch some of the more obviously invalid input,
 * we run the strings we expect to be SQL statements through the main
 * SQL parser.
 *
 * We only invoke the raw parser (not the analyzer); this doesn't do
 * any database access and does not check any semantic rules, it just
 * checks for basic syntactic correctness. We do this here, rather
 * than after parsing has finished, because a malformed SQL statement
 * may cause the PL/pgSQL parser to become confused about statement
 * borders. So it is best to bail out as early as we can.
 *
 * It is assumed that "stmt" represents a copy of the function source text
 * beginning at offset "location".  We use this assumption to transpose
 * any error cursor position back to the function source text.
 * If no error cursor is provided, we'll just point at "location".
 */
export function check_sql_expr(stmt: Ptr, parseMode: RawParseMode, location: number, yyscanner: any): void {
  let oldCxt: MemoryContextData = null;
  if (!plpgsql_check_syntax) {
    return;
  }
  const cbarg = new sql_error_callback_arg();
  cbarg.location = location;
  cbarg.yyscanner = yyscanner;
  const syntax_errcontext = new ErrorContextCallback();
  syntax_errcontext.callback = plpgsql_sql_error_callback;
  syntax_errcontext.arg = cbarg;
  syntax_errcontext.previous = error_context_stack;
  set_error_context_stack(syntax_errcontext);
  oldCxt = MemoryContextSwitchTo(plpgsql_compile_tmp_cxt);
  raw_parser(stmt, parseMode);
  MemoryContextSwitchTo(oldCxt);
  // Restore former ereport callback
  set_error_context_stack(syntax_errcontext.previous);
}

export function plpgsql_sql_error_callback(arg: any): void {
  const cbarg: sql_error_callback_arg = arg;
  const yyscanner: any = cbarg.yyscanner;
  let errpos: number = 0;
  // First, set up internalerrposition to point to the start of the
  // statement text within the function text.  Note this converts location
  // (a byte offset) to a character number.
  plpgsql_scanner_errposition(cbarg.location, yyscanner);
  // If the core parser provided an error position, transpose it. Note we
  // are dealing with 1-based character numbers at this point.
  errpos = geterrposition();
  if (errpos > 0) {
    const myerrpos: number = getinternalerrposition();
    if (myerrpos > 0) {
      // safety check
      internalerrposition(myerrpos + errpos - 1);
    }
  }
  // In any case, flush errposition --- we want internalerrposition only
  errposition(0);
}

/**
 * Parse a SQL datatype name and produce a PLpgSQL_type structure.
 *
 * The heavy lifting is done elsewhere.  Here we are only concerned
 * with setting up an errcontext link that will let us give an error
 * cursor pointing into the plpgsql function source, if necessary.
 * This is handled the same as in check_sql_expr(), and we likewise
 * expect that the given string is a copy from the source text.
 */
export function parse_datatype(string: Ptr, location: number, yyscanner: any): PLpgSQL_type {
  let typeName: TypeName = null;
  const type_id = [0];
  const typmod = [0];
  let oldCxt: MemoryContextData = null;
  const cbarg = new sql_error_callback_arg();
  cbarg.location = location;
  cbarg.yyscanner = yyscanner;
  const syntax_errcontext = new ErrorContextCallback();
  syntax_errcontext.callback = plpgsql_sql_error_callback;
  syntax_errcontext.arg = cbarg;
  syntax_errcontext.previous = error_context_stack;
  set_error_context_stack(syntax_errcontext);
  // Let the main parser try to parse it under standard SQL rules.  The
  // parser leaks memory, so run it in temp context.
  oldCxt = MemoryContextSwitchTo(plpgsql_compile_tmp_cxt);
  typeName = typeStringToTypeName(string, null);
  typenameTypeIdAndMod(null, typeName, type_id, typmod);
  MemoryContextSwitchTo(oldCxt);
  // Restore former ereport callback
  set_error_context_stack(syntax_errcontext.previous);
  // Okay, build a PLpgSQL_type data structure for it
  return plpgsql_build_datatype(type_id[0], typmod[0], plpgsql_curr_compile.fn_input_collation, typeName);
}

/** Check block starting and ending labels match. */
export function check_labels(start_label: Ptr, end_label: Ptr, end_location: number, yyscanner: any): void {
  if (end_label) {
    if (start_label === null) {
      throw ereport(21, 'pl_gram.y', 3893, 'check_labels')(errcode(16801924), errmsg("end label \"%s\" specified for unlabeled block", end_label), plpgsql_scanner_errposition(end_location, yyscanner));
    }
    if (strcmp(start_label, end_label) !== 0) {
      throw ereport(21, 'pl_gram.y', 3900, 'check_labels')(errcode(16801924), errmsg("end label \"%s\" differs from block's label \"%s\"", end_label, start_label), plpgsql_scanner_errposition(end_location, yyscanner));
    }
  }
}

/**
 * Read the arguments (if any) for a cursor, followed by the until token
 *
 * If cursor has no args, just swallow the until token and return NULL.
 * If it does have args, we expect to see "( arg [, arg ...] )" followed
 * by the until token, where arg may be a plain expression, or a named
 * parameter assignment of the form argname := expr. Consume all that and
 * return a SELECT query that evaluates the expression(s) (without the outer
 * parens).
 */
export function read_cursor_args(cursor: PLpgSQL_var, until: number, yylvalp: YYSTYPE, yyllocp: Arr<number>, yyscanner: any): PLpgSQL_expr {
  let expr: PLpgSQL_expr = null;
  let row: PLpgSQL_row = null;
  let tok: number = 0;
  let argc: number = 0;
  let argv: Arr<Ptr> = null;
  let any_named: boolean = false;
  tok = plpgsql_yylex(yylvalp, yyllocp, yyscanner);
  if (cursor.cursor_explicit_argrow < 0) {
    // No arguments expected
    if (tok === 40 /* '(' */) {
      throw ereport(21, 'pl_gram.y', 3934, 'read_cursor_args')(errcode(16801924), errmsg("cursor \"%s\" has no arguments", cursor.refname), plpgsql_scanner_errposition(yyllocp[0], yyscanner));
    }
    if (tok !== until) {
      plpgsql_yyerror(yyllocp, null, yyscanner, $("syntax error"));
    }
    return null;
  }
  // Else better provide arguments
  if (tok !== 40 /* '(' */) {
    throw ereport(21, 'pl_gram.y', 3948, 'read_cursor_args')(errcode(16801924), errmsg("cursor \"%s\" has arguments", cursor.refname), plpgsql_scanner_errposition(yyllocp[0], yyscanner));
  }
  // Read the arguments, one by one.
  row = plpgsql_Datums[cursor.cursor_explicit_argrow] as any as PLpgSQL_row;
  argv = newArray(row.nfields, null);
  for (argc = 0; argc < row.nfields; argc++) {
    let item: PLpgSQL_expr = null;
    const endtoken = [0];
    let argpos: number = 0;
    const tok1 = [0];
    const tok2 = [0];
    const arglocation = [0];
    // Check if it's a named parameter: "param := value"
    // or "param => value"
    plpgsql_peek2(tok1, tok2, arglocation, null, yyscanner);
    if (tok1[0] === IDENT && (tok2[0] === COLON_EQUALS || tok2[0] === EQUALS_GREATER)) {
      let argname: Ptr = null;
      let save_IdentifierLookup: IdentifierLookup = 0;
      // Read the argument name, ignoring any matching variable
      save_IdentifierLookup = plpgsql_IdentifierLookup;
      set_plpgsql_IdentifierLookup(IDENTIFIER_LOOKUP_DECLARE);
      plpgsql_yylex(yylvalp, yyllocp, yyscanner);
      argname = yylvalp.str;
      set_plpgsql_IdentifierLookup(save_IdentifierLookup);
      // Match argument name to cursor arguments
      for (argpos = 0; argpos < row.nfields; argpos++) {
        if (strcmp(row.fieldnames[argpos], argname) === 0) {
          break;
        }
      }
      if (argpos === row.nfields) {
        throw ereport(21, 'pl_gram.y', 3993, 'read_cursor_args')(errcode(16801924), errmsg("cursor \"%s\" has no argument named \"%s\"", cursor.refname, argname), plpgsql_scanner_errposition(yyllocp[0], yyscanner));
      }
      // Eat the ":=" or "=>".  We already peeked, so the error should
      // never happen.
      tok2[0] = plpgsql_yylex(yylvalp, yyllocp, yyscanner);
      if (tok2[0] !== COLON_EQUALS && tok2[0] !== EQUALS_GREATER) {
        plpgsql_yyerror(yyllocp, null, yyscanner, $("syntax error"));
      }
      any_named = true;
    } else {
      argpos = argc;
    }
    if (argv[argpos] !== null) {
      throw ereport(21, 'pl_gram.y', 4013, 'read_cursor_args')(errcode(16801924), errmsg("value for parameter \"%s\" of cursor \"%s\" specified more than once", row.fieldnames[argpos], cursor.refname), plpgsql_scanner_errposition(arglocation[0], yyscanner));
    }
    // Read the value expression. To provide the user with meaningful
    // parse error positions, we check the syntax immediately, instead of
    // checking the final expression that may have the arguments
    // reordered.
    item = read_sql_construct(44 /* ',' */, 41 /* ')' */, 0, $(",\" or \")"), RAW_PARSE_PLPGSQL_EXPR, true, true, null, endtoken, yylvalp, yyllocp, yyscanner);
    argv[argpos] = item.query;
    if (endtoken[0] === 41 /* ')' */ && argc !== row.nfields - 1) {
      throw ereport(21, 'pl_gram.y', 4035, 'read_cursor_args')(errcode(16801924), errmsg("not enough arguments for cursor \"%s\"", cursor.refname), plpgsql_scanner_errposition(yyllocp[0], yyscanner));
    }
    if (endtoken[0] === 44 /* ',' */ && argc === row.nfields - 1) {
      throw ereport(21, 'pl_gram.y', 4042, 'read_cursor_args')(errcode(16801924), errmsg("too many arguments for cursor \"%s\"", cursor.refname), plpgsql_scanner_errposition(yyllocp[0], yyscanner));
    }
  }
  const ds = new StringInfoData();
  // Make positional argument list
  initStringInfo(ds);
  for (argc = 0; argc < row.nfields; argc++) {
    // Because named notation allows permutated argument lists, include
    // the parameter name for meaningful runtime errors.
    appendStringInfoString(ds, argv[argc]);
    if (any_named) {
      appendStringInfo(ds, " AS %s", quote_identifier(row.fieldnames[argc]));
    }
    if (argc < row.nfields - 1) {
      appendStringInfoString(ds, $(", "));
    }
  }
  expr = make_plpgsql_expr(ds.data, RAW_PARSE_PLPGSQL_EXPR);
  pfree(ds.data);
  // Next we'd better find the until token
  tok = plpgsql_yylex(yylvalp, yyllocp, yyscanner);
  if (tok !== until) {
    plpgsql_yyerror(yyllocp, null, yyscanner, $("syntax error"));
  }
  return expr;
}

/** Parse RAISE ... USING options */
export function read_raise_options(yylvalp: YYSTYPE, yyllocp: Arr<number>, yyscanner: any): List {
  let result: List = null;
  for (;;) {
    let opt: PLpgSQL_raise_option = null;
    const tok = [0];
    if ((tok[0] = plpgsql_yylex(yylvalp, yyllocp, yyscanner)) === 0) {
      plpgsql_yyerror(yyllocp, null, yyscanner, $("unexpected end of function definition"));
    }
    opt = new PLpgSQL_raise_option();
    if (tok_is_keyword(tok[0], yylvalp, K_ERRCODE, $("errcode"))) {
      opt.opt_type = PLPGSQL_RAISEOPTION_ERRCODE;
    } else if (tok_is_keyword(tok[0], yylvalp, K_MESSAGE, $("message"))) {
      opt.opt_type = PLPGSQL_RAISEOPTION_MESSAGE;
    } else if (tok_is_keyword(tok[0], yylvalp, K_DETAIL, $("detail"))) {
      opt.opt_type = PLPGSQL_RAISEOPTION_DETAIL;
    } else if (tok_is_keyword(tok[0], yylvalp, K_HINT, $("hint"))) {
      opt.opt_type = PLPGSQL_RAISEOPTION_HINT;
    } else if (tok_is_keyword(tok[0], yylvalp, K_COLUMN, $("column"))) {
      opt.opt_type = PLPGSQL_RAISEOPTION_COLUMN;
    } else if (tok_is_keyword(tok[0], yylvalp, K_CONSTRAINT, $("constraint"))) {
      opt.opt_type = PLPGSQL_RAISEOPTION_CONSTRAINT;
    } else if (tok_is_keyword(tok[0], yylvalp, K_DATATYPE, $("datatype"))) {
      opt.opt_type = PLPGSQL_RAISEOPTION_DATATYPE;
    } else if (tok_is_keyword(tok[0], yylvalp, K_TABLE, $("table"))) {
      opt.opt_type = PLPGSQL_RAISEOPTION_TABLE;
    } else if (tok_is_keyword(tok[0], yylvalp, K_SCHEMA, $("schema"))) {
      opt.opt_type = PLPGSQL_RAISEOPTION_SCHEMA;
    } else {
      plpgsql_yyerror(yyllocp, null, yyscanner, $("unrecognized RAISE statement option"));
    }
    tok[0] = plpgsql_yylex(yylvalp, yyllocp, yyscanner);
    if (tok[0] !== 61 /* '=' */ && tok[0] !== COLON_EQUALS) {
      plpgsql_yyerror(yyllocp, null, yyscanner, $("syntax error, expected \"=\""));
    }
    opt.expr = read_sql_expression2(44 /* ',' */, 59 /* ';' */, $(", or ;"), tok, yylvalp, yyllocp, yyscanner);
    result = lappend(result, opt);
    if (tok[0] === 59 /* ';' */) {
      break;
    }
  }
  return result;
}

/**
 * Check that the number of parameter placeholders in the message matches the
 * number of parameters passed to it, if a message was given.
 */
export function check_raise_parameters(stmt: PLpgSQL_stmt_raise): void {
  let $tmp: Ptr;
  let cp$: Mem = null, cp = 0;
  let expected_nparams: number = 0;
  if (stmt.message === null) {
    return;
  }
  for (cp$ = memOf($tmp = stmt.message), cp = offOf($tmp); cp$.i8[cp]; ptrTo(cp$, cp++)) {
    if (cp$.i8[cp] === 37 /* '%' */) {
      // ignore literal % characters
      if (cp$.i8[cp + 1] === 37 /* '%' */) {
        cp++;
      } else {
        expected_nparams++;
      }
    }
  }
  if (expected_nparams < list_length(stmt.params)) {
    throw ereport(21, 'pl_gram.y', 4167, 'check_raise_parameters')(errcode(16801924), errmsg("too many parameters specified for RAISE"));
  }
  if (expected_nparams > list_length(stmt.params)) {
    throw ereport(21, 'pl_gram.y', 4171, 'check_raise_parameters')(errcode(16801924), errmsg("too few parameters specified for RAISE"));
  }
}

/** Fix up CASE statement */
export function make_case(location: number, t_expr: PLpgSQL_expr, case_when_list: List, else_stmts: List, yyscanner: any): PLpgSQL_stmt {
  let new_: PLpgSQL_stmt_case = null;
  new_ = new PLpgSQL_stmt_case();
  new_.cmd_type = PLPGSQL_STMT_CASE;
  new_.lineno = plpgsql_location_to_lineno(location, yyscanner);
  new_.stmtid = ++plpgsql_curr_compile.nstatements;
  new_.t_expr = t_expr;
  new_.t_varno = 0;
  new_.case_when_list = case_when_list;
  new_.have_else = else_stmts !== null;
  // Get rid of list-with-NULL hack
  if (list_length(else_stmts) === 1 && list_nth_cell(else_stmts, 0).ptr_value === null) {
    new_.else_stmts = null;
  } else {
    new_.else_stmts = else_stmts;
  }
  // When test expression is present, we create a var for it and then
  // convert all the WHEN expressions to "VAR IN (original_expression)".
  // This is a bit klugy, but okay since we haven't yet done more than read
  // the expressions as text.  (Note that previous parsing won't have
  // complained if the WHEN ... THEN expression contained multiple
  // comma-separated values.)
  if (t_expr) {
    let t_var: PLpgSQL_var = null;
    let l: ListCell = null;
    const varname = newBytes(32);
    // use a name unlikely to collide with any user names
    pg_snprintf(varname, 32, "__Case__Variable_%d__", plpgsql_nDatums);
    // We don't yet know the result datatype of t_expr.  Build the
    // variable as if it were INT4; we'll fix this at runtime if needed.
    t_var = plpgsql_build_variable(varname, new_.lineno, plpgsql_build_datatype(INT4OID, -1, InvalidOid, null), true) as any as PLpgSQL_var;
    new_.t_varno = t_var.dno;
    for (let l__state = { l: case_when_list, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const cwt: PLpgSQL_case_when = l.ptr_value;
      const expr: PLpgSQL_expr = cwt.expr;
      // We expect to have expressions not statements
      const ds = new StringInfoData();
      // Do the string hacking
      initStringInfo(ds);
      appendStringInfo(ds, "\"%s\" IN (%s)", varname, expr.query);
      pfree(expr.query);
      expr.query = pstrdup(ds.data);
      // Adjust expr's namespace to include the case variable
      expr.ns = plpgsql_ns_top();
      pfree(ds.data);
    }
  }
  return new_ as any as PLpgSQL_stmt;
}

// A Bison parser, made by GNU Bison 3.8.2.
import { lappend, list_make1_impl, list_make2_impl } from '../../nodes/list.ts';
import { pg_regcomp } from '../../regex/regcomp.ts';
import { pg_regerror } from '../../regex/regerror.ts';
import { pg_regfree } from '../../regex/regfree.ts';
import { jsonpath_yyerror, jsonpath_yylex } from './jsonpath_scan.ts';
import { numeric_in, numeric_uminus } from './numeric.ts';
import { pg_strtoint32 } from './numutils.ts';
import { errcode, errdetail, errmsg } from '../error/elog.ts';
import { DirectFunctionCall1Coll, DirectFunctionCall3Coll } from '../fmgr/fmgr.ts';
import { pg_mb2wchar_with_len, pg_mblen_range } from '../mb/mbutils.ts';
import { PG_UINT32_MAX } from '../../../include/c.ts';
import { DEFAULT_COLLATION_OID } from '../../../include/catalog/pg_collation_d.ts';
import { T_List } from '../../../include/nodes/nodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { for_each_from_setup, list_length, list_make_ptr_cell, list_nth_cell } from '../../../include/nodes/pg_list.inline.ts';
import { REG_ADVANCED, REG_ICASE, REG_NLANCH, REG_NLSTOP, REG_OKAY, REG_QUOTE, pg_regex_t } from '../../../include/regex/regex.ts';
import { YYEMPTY, YYEOF, YYSTYPE, YYUNDEF, YYerror } from '../../../include/utils/adt/jsonpath_gram.ts';
import { JSP_REGEX_DOTALL, JSP_REGEX_ICASE, JSP_REGEX_MLINE, JSP_REGEX_QUOTE, JSP_REGEX_WSPACE, JsonPathParseItem, JsonPathParseItem_value_array_, JsonPathParseResult, jpiAbs, jpiAdd, jpiAnd, jpiAny, jpiAnyArray, jpiAnyKey, jpiBigint, jpiBool, jpiBoolean, jpiCeiling, jpiCurrent, jpiDate, jpiDatetime, jpiDecimal, jpiDiv, jpiDouble, jpiEqual, jpiExists, jpiFilter, jpiFloor, jpiGreater, jpiGreaterOrEqual, jpiIndexArray, jpiInteger, jpiIsUnknown, jpiKey, jpiKeyValue, jpiLast, jpiLess, jpiLessOrEqual, jpiLikeRegex, jpiMinus, jpiMod, jpiMul, jpiNot, jpiNotEqual, jpiNull, jpiNumber, jpiNumeric, jpiOr, jpiPlus, jpiRoot, jpiSize, jpiStartsWith, jpiStrBtrim, jpiStrInitcap, jpiStrLower, jpiStrLtrim, jpiStrReplace, jpiStrRtrim, jpiStrSplitPart, jpiStrUpper, jpiString, jpiStringFunc, jpiSub, jpiSubscript, jpiTime, jpiTimeTz, jpiTimestamp, jpiTimestampTz, jpiType, jpiVariable } from '../../../include/utils/jsonpath.ts';
import { DatumGetNumeric, NumericGetDatum } from '../../../include/utils/numeric.inline.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, allocArray, allocObjs, byteArray, copyAs, elemAt, firstOf, memOf, memcpy, newBytes, numberTable, numbers, offOf, ptrTo, samePtr } from '../../../runtime/c.ts';
import { CStringGetDatum, Int32GetDatum, ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { errsave } from '../../../runtime/error.ts';
import { palloc, pfree } from '../../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../../runtime/process.ts';
import type { JsonPathString } from './jsonpath_internal.ts';
import type { pg_wchar } from '../../../include/mb/pg_wchar.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { JsonPathItemType } from '../../../include/utils/jsonpath.ts';

export const YYINITDEPTH = 200;
export const YYMAXDEPTH = 10000;
export const YYFINAL = 5;
export const YYLAST = 266;
export const YYNTOKENS = 76;

/** Symbol kind. */

export const YYSYMBOL_YYEMPTY: number = -2;
export const YYSYMBOL_YYEOF: number = 0;
export const YYSYMBOL_YYerror: number = 1;
export const YYSYMBOL_YYUNDEF: number = 2;
export const YYSYMBOL_TO_P: number = 3;
export const YYSYMBOL_NULL_P: number = 4;
export const YYSYMBOL_TRUE_P: number = 5;
export const YYSYMBOL_FALSE_P: number = 6;
export const YYSYMBOL_IS_P: number = 7;
export const YYSYMBOL_UNKNOWN_P: number = 8;
export const YYSYMBOL_EXISTS_P: number = 9;
export const YYSYMBOL_IDENT_P: number = 10;
export const YYSYMBOL_STRING_P: number = 11;
export const YYSYMBOL_NUMERIC_P: number = 12;
export const YYSYMBOL_INT_P: number = 13;
export const YYSYMBOL_VARIABLE_P: number = 14;
export const YYSYMBOL_OR_P: number = 15;
export const YYSYMBOL_AND_P: number = 16;
export const YYSYMBOL_NOT_P: number = 17;
export const YYSYMBOL_LESS_P: number = 18;
export const YYSYMBOL_LESSEQUAL_P: number = 19;
export const YYSYMBOL_EQUAL_P: number = 20;
export const YYSYMBOL_NOTEQUAL_P: number = 21;
export const YYSYMBOL_GREATEREQUAL_P: number = 22;
export const YYSYMBOL_GREATER_P: number = 23;
export const YYSYMBOL_ANY_P: number = 24;
export const YYSYMBOL_STRICT_P: number = 25;
export const YYSYMBOL_LAX_P: number = 26;
export const YYSYMBOL_LAST_P: number = 27;
export const YYSYMBOL_STARTS_P: number = 28;
export const YYSYMBOL_WITH_P: number = 29;
export const YYSYMBOL_LIKE_REGEX_P: number = 30;
export const YYSYMBOL_FLAG_P: number = 31;
export const YYSYMBOL_ABS_P: number = 32;
export const YYSYMBOL_SIZE_P: number = 33;
export const YYSYMBOL_TYPE_P: number = 34;
export const YYSYMBOL_FLOOR_P: number = 35;
export const YYSYMBOL_DOUBLE_P: number = 36;
export const YYSYMBOL_CEILING_P: number = 37;
export const YYSYMBOL_KEYVALUE_P: number = 38;
export const YYSYMBOL_DATETIME_P: number = 39;
export const YYSYMBOL_BIGINT_P: number = 40;
export const YYSYMBOL_BOOLEAN_P: number = 41;
export const YYSYMBOL_DATE_P: number = 42;
export const YYSYMBOL_DECIMAL_P: number = 43;
export const YYSYMBOL_INTEGER_P: number = 44;
export const YYSYMBOL_NUMBER_P: number = 45;
export const YYSYMBOL_STRINGFUNC_P: number = 46;
export const YYSYMBOL_TIME_P: number = 47;
export const YYSYMBOL_TIME_TZ_P: number = 48;
export const YYSYMBOL_TIMESTAMP_P: number = 49;
export const YYSYMBOL_TIMESTAMP_TZ_P: number = 50;
export const YYSYMBOL_STR_REPLACE_P: number = 51;
export const YYSYMBOL_STR_LOWER_P: number = 52;
export const YYSYMBOL_STR_UPPER_P: number = 53;
export const YYSYMBOL_STR_LTRIM_P: number = 54;
export const YYSYMBOL_STR_RTRIM_P: number = 55;
export const YYSYMBOL_STR_BTRIM_P: number = 56;
export const YYSYMBOL_STR_INITCAP_P: number = 57;
export const YYSYMBOL_STR_SPLIT_PART_P: number = 58;
export const YYSYMBOL_59_: number = 59;
export const YYSYMBOL_60_: number = 60;
export const YYSYMBOL_61_: number = 61;
export const YYSYMBOL_62_: number = 62;
export const YYSYMBOL_63_: number = 63;
export const YYSYMBOL_UMINUS: number = 64;
export const YYSYMBOL_65_: number = 65;
export const YYSYMBOL_66_: number = 66;
export const YYSYMBOL_67_: number = 67;
export const YYSYMBOL_68_: number = 68;
export const YYSYMBOL_69_: number = 69;
export const YYSYMBOL_70_: number = 70;
export const YYSYMBOL_71_: number = 71;
export const YYSYMBOL_72_: number = 72;
export const YYSYMBOL_73_: number = 73;
export const YYSYMBOL_74_: number = 74;
export const YYSYMBOL_75_: number = 75;
export const YYSYMBOL_YYACCEPT: number = 76;
export const YYSYMBOL_result: number = 77;
export const YYSYMBOL_expr_or_predicate: number = 78;
export const YYSYMBOL_mode: number = 79;
export const YYSYMBOL_scalar_value: number = 80;
export const YYSYMBOL_comp_op: number = 81;
export const YYSYMBOL_delimited_predicate: number = 82;
export const YYSYMBOL_predicate: number = 83;
export const YYSYMBOL_starts_with_initial: number = 84;
export const YYSYMBOL_path_primary: number = 85;
export const YYSYMBOL_accessor_expr: number = 86;
export const YYSYMBOL_expr: number = 87;
export const YYSYMBOL_index_elem: number = 88;
export const YYSYMBOL_index_list: number = 89;
export const YYSYMBOL_array_accessor: number = 90;
export const YYSYMBOL_any_level: number = 91;
export const YYSYMBOL_any_path: number = 92;
export const YYSYMBOL_accessor_op: number = 93;
export const YYSYMBOL_int_elem: number = 94;
export const YYSYMBOL_int_list: number = 95;
export const YYSYMBOL_opt_int_list: number = 96;
export const YYSYMBOL_uint_elem: number = 97;
export const YYSYMBOL_opt_uint_arg: number = 98;
export const YYSYMBOL_str_elem: number = 99;
export const YYSYMBOL_opt_str_arg: number = 100;
export const YYSYMBOL_str_int_args: number = 101;
export const YYSYMBOL_str_str_args: number = 102;
export const YYSYMBOL_key: number = 103;
export const YYSYMBOL_key_name: number = 104;
export const YYSYMBOL_method: number = 105;
export const YYENOMEM: number = -2;

export type yysymbol_kind_t = number;

export type yytype_int8 = number;

export type yytype_int16 = number;

export type yytype_uint8 = number;

export type yytype_uint16 = number;

export type yy_state_t = number;

export type yy_state_fast_t = number;

/** A type that is properly aligned for any stack member. */
export class yyalloc extends Struct {
  yyss_alloc: number = 0;
  $yyvs_alloc: YYSTYPE = undefined;
  get yyvs_alloc(): YYSTYPE { return (this.$yyvs_alloc ??= new YYSTYPE()); }
  set yyvs_alloc(v: YYSTYPE) { this.yyvs_alloc.$set(v); }
  $copy(s: any): void { this.yyss_alloc = s.yyss_alloc; if (s.$yyvs_alloc !== undefined) this.yyvs_alloc.$set(s.$yyvs_alloc); }
  $clear(): void { this.yyss_alloc = 0; this.$yyvs_alloc = undefined; }
  static at(p: yyalloc, i: number): yyalloc { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["yyss_alloc", 0, "u8", 0], ["yyvs_alloc", 0, "lazy", 0]];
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
// jsonpath_gram.y
//  Grammar definitions for jsonpath datatype
//
// Transforms tokenized jsonpath into tree of JsonPathParseItem structs.
//
// Copyright (c) 2019-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
// src/backend/utils/adt/jsonpath_gram.y
// Bison doesn't allocate anything that needs to live across parser calls,
// so we can easily have it use palloc instead of malloc.  This prevents
// memory leaks if we error out during parsing.
// Symbol kind.
// "end of file"
// error
// "invalid token"
// TO_P
// NULL_P
// TRUE_P
// FALSE_P
// IS_P
// UNKNOWN_P
// EXISTS_P
// IDENT_P
// STRING_P
// NUMERIC_P
// INT_P
// VARIABLE_P
// OR_P
// AND_P
// NOT_P
// LESS_P
// LESSEQUAL_P
// EQUAL_P
// NOTEQUAL_P
// GREATEREQUAL_P
// GREATER_P
// ANY_P
// STRICT_P
// LAX_P
// LAST_P
// STARTS_P
// WITH_P
// LIKE_REGEX_P
// FLAG_P
// ABS_P
// SIZE_P
// TYPE_P
// FLOOR_P
// DOUBLE_P
// CEILING_P
// KEYVALUE_P
// DATETIME_P
// BIGINT_P
// BOOLEAN_P
// DATE_P
// DECIMAL_P
// INTEGER_P
// NUMBER_P
// STRINGFUNC_P
// TIME_P
// TIME_TZ_P
// TIMESTAMP_P
// TIMESTAMP_TZ_P
// STR_REPLACE_P
// STR_LOWER_P
// STR_UPPER_P
// STR_LTRIM_P
// STR_RTRIM_P
// STR_BTRIM_P
// STR_INITCAP_P
// STR_SPLIT_PART_P
// '+'
// '-'
// '*'
// '/'
// '%'
// UMINUS
// '('
// ')'
// '$'
// '@'
// ','
// '['
// ']'
// '{'
// '}'
// '.'
// '?'
// $accept
// result
// expr_or_predicate
// mode
// scalar_value
// comp_op
// delimited_predicate
// predicate
// starts_with_initial
// path_primary
// accessor_expr
// expr
// index_elem
// index_list
// array_accessor
// any_level
// any_path
// accessor_op
// int_elem
// int_list
// opt_int_list
// uint_elem
// opt_uint_arg
// str_elem
// opt_str_arg
// str_int_args
// str_str_args
// key
// key_name
// method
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
export const yytranslate: Ptr = byteArray([0, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 67, 63, 2, 2, 65, 66, 61, 59, 69, 60, 74, 62, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 75, 68, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 70, 2, 71, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 72, 2, 73, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 64], 315);

// Accessing symbol of state STATE.
// YYPACT[STATE-NUM] -- Index in YYTABLE of the portion describing
// STATE-NUM.
export const yypact: Arr<number> = new Int16Array([88, -182, -182, 11, 26, -182, -182, -182, -182, -37, -182, -182, -182, -182, -6, -182, 68, 68, 26, -182, -182, -182, -182, -182, 74, -182, 76, 191, 68, 26, -182, 26, -182, -182, -9, 178, 26, 26, 50, 134, -36, -182, -182, -182, -182, -182, -182, -182, -182, 31, 25, 68, 68, 68, 68, 68, 68, 60, 10, 191, 30, -5, 76, 52, -182, -29, 38, -182, -53, -182, -182, -182, -182, -182, -182, -182, -182, -182, 12, -182, -182, -182, -182, -182, -182, -182, 18, 22, 27, 43, 47, 51, 59, 67, 69, 92, 128, 129, 137, 138, 139, 140, 142, 150, 151, 152, 153, 155, 162, 164, 165, 166, 167, -182, -182, -182, -182, 168, 26, 64, 94, 44, 44, -182, -182, -182, 163, -182, -182, 76, 121, -182, -182, -182, 68, 68, -182, 6, 141, 7, 215, 215, 215, 215, 141, 141, 141, 141, 141, 169, 87, -182, -182, -182, 223, -182, 163, -182, -182, -182, -2, -182, -182, 170, -182, 229, 230, -182, 176, 180, -182, -182, 181, 182, 183, 189, 187, 192, 193, 194, 195, 188, 196, -182, -182, -182, 6, -182, -182, -182, -182, 7, -182, -182, -182, -182, -182, 141, -182, -182, -182, -182, 7, -182, 190, -182, -182, -182, -182]);

// YYDEFACT[STATE-NUM] -- Default reduction number in state STATE-NUM.
// Performed when YYTABLE does not specify something else to do.  Zero
// means the default is an error.
export const yydefact: Ptr = byteArray([8, 6, 7, 0, 0, 1, 10, 11, 12, 0, 9, 13, 14, 15, 0, 38, 0, 0, 0, 36, 37, 2, 35, 24, 5, 39, 43, 4, 0, 0, 28, 0, 45, 46, 0, 0, 0, 0, 0, 0, 0, 65, 42, 18, 20, 16, 17, 21, 19, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 22, 44, 27, 26, 0, 52, 54, 0, 98, 99, 100, 101, 102, 103, 104, 96, 97, 60, 105, 106, 115, 116, 117, 118, 119, 107, 108, 109, 110, 111, 112, 114, 113, 120, 121, 122, 123, 124, 125, 126, 127, 128, 129, 130, 134, 131, 132, 136, 137, 138, 133, 135, 64, 66, 63, 95, 0, 0, 0, 31, 47, 48, 49, 50, 51, 25, 23, 22, 0, 0, 41, 40, 56, 0, 0, 57, 0, 92, 86, 89, 89, 89, 89, 0, 92, 92, 92, 0, 0, 0, 33, 34, 30, 0, 29, 53, 55, 58, 59, 0, 90, 91, 0, 80, 0, 0, 83, 85, 0, 87, 88, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 67, 68, 32, 0, 61, 70, 81, 82, 0, 69, 71, 72, 73, 74, 0, 75, 77, 78, 79, 0, 76, 0, 84, 94, 93, 62], 209);

// YYPGOTO[NTERM-NUM].
export const yypgoto: Arr<number> = new Int16Array([-182, -182, -182, -182, -182, -182, 250, -14, -182, -182, -182, -4, 130, -182, -182, 80, -182, -18, -181, -182, -182, -182, 13, -139, 2, -182, -182, -182, -182, -182]);

// YYDEFGOTO[NTERM-NUM].
export const yydefgoto: Ptr = byteArray([0, 3, 21, 4, 22, 56, 23, 24, 153, 25, 26, 59, 67, 68, 41, 160, 114, 131, 167, 168, 169, 171, 172, 162, 163, 182, 177, 115, 116, 117], 30);

// YYTABLE[YYPACT[STATE-NUM]] -- What to do in state STATE-NUM.  If
// positive, shift that token.  If negative, reduce the rule whose
// number is the opposite.  If YYTABLE_NINF, syntax error.
export const yytable: Arr<number> = numberTable("i16", 267, "sD8T-GiPkD4RuREUsRgD-YsDEI8C0JqJwJ4CYsF-REayCEGaoL-NFA8SyLiH8N2NFBkPC6O4O-LEwKFD6NiBFA0GkSiWoLyNFBkD8PEiQIEsSyWFA8R6CiOkR2RFB-SwiBiPEyTkR8EEqC6TgUESoO2JFCqCEkOiMFAyY4TEgG-ZgSE0D6VsUE8DFC-YslBqD6NEoREmLgJqNiW0UEkGFG6EwRFAyREkP8CqBFAmoBkcFgBugB8jBmD2IFDyYDAskBqLwLqLaFD4LFA-kBkZmZsZFDoLkD-CEylB4lBEwEGUiRFC4QE-PkQFC-RFC0REUOFBIUmW8P8F");
export const yycheck: Ptr = byteArray([4, 3, 7, 9, 18, 144, 15, 16, 26, 148, 191, 0, 16, 17, 18, 29, 69, 31, 71, 13, 13, 202, 36, 37, 28, 15, 16, 31, 65, 65, 4, 5, 6, 27, 38, 9, 11, 11, 12, 13, 14, 3, 71, 17, 62, 15, 16, 51, 52, 53, 54, 55, 56, 27, 4, 5, 6, 66, 197, 65, 29, 11, 12, 13, 14, 70, 59, 60, 16, 74, 75, 73, 4, 5, 6, 11, 66, 27, 14, 11, 12, 13, 14, 65, 72, 59, 60, 65, 0, 15, 16, 65, 65, 67, 68, 27, 66, 59, 60, 61, 62, 63, 15, 16, 118, 61, 62, 63, 65, 59, 60, 61, 65, 25, 26, 65, 65, 67, 68, 59, 60, 61, 62, 63, 65, 31, 66, 59, 60, 8, 134, 135, 65, 65, 65, 67, 68, 3, 4, 5, 6, 7, 8, 9, 10, 11, 70, 145, 146, 147, 74, 75, 11, 66, 141, 142, 143, 65, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 65, 65, 61, 18, 19, 20, 21, 22, 23, 65, 65, 65, 65, 28, 65, 30, 18, 19, 20, 21, 22, 23, 65, 65, 65, 65, 28, 65, 30, 59, 60, 61, 62, 63, 65, 13, 65, 65, 65, 65, 65, 11, 66, 66, 59, 60, 61, 62, 63, 13, 13, 66, 69, 66, 66, 66, 66, 59, 60, 61, 62, 63, 66, 69, 69, 66, 66, 66, 66, 66, 73, 14, 135, 186], 267);

// YYSTOS[STATE-NUM] -- The symbol kind of the accessing symbol of
// state STATE-NUM.
export const yystos: Ptr = byteArray([0, 25, 26, 77, 79, 0, 4, 5, 6, 9, 11, 12, 13, 14, 17, 27, 59, 60, 65, 67, 68, 78, 80, 82, 83, 85, 86, 87, 65, 65, 82, 65, 87, 87, 83, 87, 15, 16, 70, 74, 75, 90, 93, 18, 19, 20, 21, 22, 23, 28, 30, 59, 60, 61, 62, 63, 81, 87, 83, 87, 83, 66, 66, 83, 83, 61, 87, 88, 89, 3, 4, 5, 6, 7, 8, 9, 10, 11, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 61, 92, 103, 104, 105, 65, 29, 11, 87, 87, 87, 87, 87, 87, 66, 66, 66, 7, 93, 93, 71, 3, 69, 71, 72, 65, 65, 65, 65, 65, 65, 65, 65, 65, 65, 65, 65, 83, 11, 14, 84, 31, 8, 87, 88, 13, 27, 91, 11, 99, 100, 13, 59, 60, 94, 95, 96, 13, 97, 98, 98, 98, 98, 99, 102, 100, 100, 100, 99, 101, 66, 66, 11, 3, 73, 66, 13, 13, 69, 66, 66, 66, 66, 66, 69, 66, 66, 66, 66, 69, 66, 91, 94, 99, 94, 73], 209);

// YYR1[RULE-NUM] -- Symbol kind of the left-hand side of rule RULE-NUM.
export const yyr1: Ptr = byteArray([0, 76, 77, 77, 78, 78, 79, 79, 79, 80, 80, 80, 80, 80, 80, 80, 81, 81, 81, 81, 81, 81, 82, 82, 83, 83, 83, 83, 83, 83, 83, 83, 83, 84, 84, 85, 85, 85, 85, 86, 86, 86, 86, 87, 87, 87, 87, 87, 87, 87, 87, 87, 88, 88, 89, 89, 90, 90, 91, 91, 92, 92, 92, 93, 93, 93, 93, 93, 93, 93, 93, 93, 93, 93, 93, 93, 93, 93, 93, 93, 94, 94, 94, 95, 95, 96, 96, 97, 98, 98, 99, 100, 100, 101, 102, 103, 104, 104, 104, 104, 104, 104, 104, 104, 104, 104, 104, 104, 104, 104, 104, 104, 104, 104, 104, 104, 104, 104, 104, 104, 104, 104, 104, 104, 104, 104, 104, 104, 104, 104, 104, 104, 104, 104, 104, 104, 104, 104, 104, 105, 105, 105, 105, 105, 105, 105, 105, 105, 105, 105, 105, 105, 105, 105, 105], 155);

// YYR2[RULE-NUM] -- Number of symbols on the right-hand side of rule RULE-NUM.
export const yyr2: Ptr = byteArray([0, 2, 2, 0, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 3, 4, 1, 3, 3, 3, 2, 5, 4, 3, 5, 1, 1, 1, 1, 1, 1, 1, 4, 4, 2, 1, 3, 2, 2, 3, 3, 3, 3, 3, 1, 3, 1, 3, 3, 3, 1, 1, 1, 4, 6, 2, 2, 1, 2, 4, 4, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 1, 2, 2, 1, 3, 1, 0, 1, 1, 0, 1, 1, 0, 3, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1], 155);

// Backward compatibility with an undocumented macro.
// Use YYerror or YYUNDEF.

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
export function yydestruct(yymsg: Ptr, yykind: number, yyvaluep: YYSTYPE, result: Arr<JsonPathParseResult>, escontext: Node, yyscanner: any): void {
  if (yymsg === null) {
    yymsg = $("Deleting");
  }
}

/**
 * ----------.
 * | yyparse.  |
 * `----------
 */
let jsonpath_yyparse$yyval_default: YYSTYPE = new YYSTYPE();

export function jsonpath_yyparse(result: Arr<JsonPathParseResult>, escontext: Node, yyscanner: any): number {
  let $tmp: Ptr;
  let yychar: number = 0;
  let yylval: YYSTYPE;
  let jsonpath_yynerrs: number = 0;
  let yystate: number = 0;
  let yyerrstatus: number = 0;
  let yystacksize: number = 0;
  let yyssa: Ptr;
  let yyss: Ptr = null;
  let yyssp$: Mem = null, yyssp = 0;
  let yyvsa: YYSTYPE[];
  let yyvs: YYSTYPE = null;
  let yyvsp: YYSTYPE = null;
  let yyn: number = 0;
  let yyresult: number = 0;
  let yytoken: number = 0;
  let yyval: YYSTYPE;
  let yylen: number = 0;
  let $pc = 0;
  jump: for (;;) {
    switch ($pc) {
      case 0:
        // Lookahead token kind.
        // The semantic value of the lookahead symbol.
        // Default value used for initialization, for pacifying older GCCs
        // or non-GCC compilers.
        yylval = jsonpath_yyparse$yyval_default.$clone();
        // Number of syntax errors so far.
        jsonpath_yynerrs = 0;
        yystate = 0;
        // Number of tokens to shift before error messages enabled.
        yyerrstatus = 0;
        // Refer to the stacks through separate pointers, to allow yyoverflow
        // to reallocate them elsewhere.
        // Their size.
        yystacksize = YYINITDEPTH;
        // The state stack: array, bottom, top.
        yyssa = newBytes(200);
        yyss = yyssa;
        yyssp$ = memOf(yyss), yyssp = offOf(yyss);
        // The semantic value stack: array, bottom, top.
        yyvsa = allocArray(YYSTYPE, 200);
        yyvs = firstOf(yyvsa);
        yyvsp = yyvs;
        // The return value of yyparse.
        // Lookahead symbol kind.
        yytoken = 4294967294;
        // The variables used to return semantic value and location from the
        // action routines.
        yyval = new YYSTYPE();
        // The number of symbols on the RHS of the reduced rule.
        // Keep to zero when no symbol should be popped.
        yylen = 0;
        yychar = YYEMPTY; // Cause a token to be read.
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
        yyssp$.u8[yyssp] = yystate & 0xff;
        if (yyss.$add(yystacksize + -1).$o <= yyssp) {
          // Get the current used size of the three stacks, in elements.
          const yysize: number = yyssp - yyss.$o + 1;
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
            const yyss1: Ptr = palloc(yystacksize * 1);
            const yyvs1: YYSTYPE = allocObjs(YYSTYPE, yystacksize);
            memcpy(yyss1, yyss, yysize * 1);
            yyss = yyss1;
            copyAs(yyvs1, "obj", yyvs, "obj", yysize * YYSTYPE.$size);
            yyvs = yyvs1;
          }
          yyssp$ = memOf($tmp = yyss.$add(yysize + -1)), yyssp = offOf($tmp);
          yyvsp = YYSTYPE.at(YYSTYPE.at(yyvs, yysize), -1);
          if (yyss.$add(yystacksize + -1).$o <= yyssp) {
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
        if (yyn === -182) {
          { $pc = 4; continue jump; }
        }
        // Not known => get a lookahead token if don't already have one.
        // YYCHAR is either empty, or end-of-input, or a valid lookahead.
        if (yychar === YYEMPTY) {
          yychar = jsonpath_yylex(yylval, result, escontext, yyscanner);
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
          { $pc = 8; continue jump; }
        } else {
          yytoken = (0 <= yychar && yychar <= 314 ? yytranslate.$m.i8[yytranslate.$o + yychar] >>> 0 | 0 : YYSYMBOL_YYUNDEF) >>> 0;
        }
        // If the proper action on seeing token YYTOKEN is to reduce or to
        // detect an error, take that action.
        yyn += yytoken | 0;
        if (yyn < 0 || YYLAST < yyn || yycheck.$m.u8[yycheck.$o + yyn] !== (yytoken | 0)) {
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
        switch (yyn) {
          case 2: // result: mode expr_or_predicate
            {
              result[0] = new JsonPathParseResult();
              result[0].expr = yyvsp.value;
              result[0].lax = YYSTYPE.at(yyvsp, -1).boolean;
            }
            break;
          case 3: // result: %empty
            {
              result[0] = null;
            }
            break;
          case 4: // expr_or_predicate: expr
            {
              yyval.value = yyvsp.value;
            }
            break;
          case 5: // expr_or_predicate: predicate
            {
              yyval.value = yyvsp.value;
            }
            break;
          case 6: // mode: STRICT_P
            {
              yyval.boolean = false;
            }
            break;
          case 7: // mode: LAX_P
            {
              yyval.boolean = true;
            }
            break;
          case 8: // mode: %empty
            {
              yyval.boolean = true;
            }
            break;
          case 9: // scalar_value: STRING_P
            {
              yyval.value = makeItemString(yyvsp);
            }
            break;
          case 10: // scalar_value: NULL_P
            {
              yyval.value = makeItemString(null);
            }
            break;
          case 11: // scalar_value: TRUE_P
            {
              yyval.value = makeItemBool(true);
            }
            break;
          case 12: // scalar_value: FALSE_P
            {
              yyval.value = makeItemBool(false);
            }
            break;
          case 13: // scalar_value: NUMERIC_P
            {
              yyval.value = makeItemNumeric(yyvsp);
            }
            break;
          case 14: // scalar_value: INT_P
            {
              yyval.value = makeItemNumeric(yyvsp);
            }
            break;
          case 15: // scalar_value: VARIABLE_P
            {
              yyval.value = makeItemVariable(yyvsp);
            }
            break;
          case 16: // comp_op: EQUAL_P
            {
              yyval.optype = jpiEqual;
            }
            break;
          case 17: // comp_op: NOTEQUAL_P
            {
              yyval.optype = jpiNotEqual;
            }
            break;
          case 18: // comp_op: LESS_P
            {
              yyval.optype = jpiLess;
            }
            break;
          case 19: // comp_op: GREATER_P
            {
              yyval.optype = jpiGreater;
            }
            break;
          case 20: // comp_op: LESSEQUAL_P
            {
              yyval.optype = jpiLessOrEqual;
            }
            break;
          case 21: // comp_op: GREATEREQUAL_P
            {
              yyval.optype = jpiGreaterOrEqual;
            }
            break;
          case 22: // delimited_predicate: '(' predicate ')'
            {
              yyval.value = YYSTYPE.at(yyvsp, -1).value;
            }
            break;
          case 23: // delimited_predicate: EXISTS_P '(' expr ')'
            {
              yyval.value = makeItemUnary(jpiExists, YYSTYPE.at(yyvsp, -1).value);
            }
            break;
          case 24: // predicate: delimited_predicate
            {
              yyval.value = yyvsp.value;
            }
            break;
          case 25: // predicate: expr comp_op expr
            {
              yyval.value = makeItemBinary(YYSTYPE.at(yyvsp, -1).optype, YYSTYPE.at(yyvsp, -2).value, yyvsp.value);
            }
            break;
          case 26: // predicate: predicate AND_P predicate
            {
              yyval.value = makeItemBinary(jpiAnd, YYSTYPE.at(yyvsp, -2).value, yyvsp.value);
            }
            break;
          case 27: // predicate: predicate OR_P predicate
            {
              yyval.value = makeItemBinary(jpiOr, YYSTYPE.at(yyvsp, -2).value, yyvsp.value);
            }
            break;
          case 28: // predicate: NOT_P delimited_predicate
            {
              yyval.value = makeItemUnary(jpiNot, yyvsp.value);
            }
            break;
          case 29: // predicate: '(' predicate ')' IS_P UNKNOWN_P
            {
              yyval.value = makeItemUnary(jpiIsUnknown, YYSTYPE.at(yyvsp, -3).value);
            }
            break;
          case 30: // predicate: expr STARTS_P WITH_P starts_with_initial
            {
              yyval.value = makeItemBinary(jpiStartsWith, YYSTYPE.at(yyvsp, -3).value, yyvsp.value);
            }
            break;
          case 31: // predicate: expr LIKE_REGEX_P STRING_P
            {
              const jppitem = [null] as Arr<JsonPathParseItem>;
              if (!makeItemLikeRegex(YYSTYPE.at(yyvsp, -2).value, yyvsp, null, jppitem, escontext)) {
                { $pc = 10; continue jump; }
              }
              yyval.value = jppitem[0];
            }
            break;
          case 32: // predicate: expr LIKE_REGEX_P STRING_P FLAG_P STRING_P
            {
              const jppitem = [null] as Arr<JsonPathParseItem>;
              if (!makeItemLikeRegex(YYSTYPE.at(yyvsp, -4).value, YYSTYPE.at(yyvsp, -2), yyvsp, jppitem, escontext)) {
                { $pc = 10; continue jump; }
              }
              yyval.value = jppitem[0];
            }
            break;
          case 33: // starts_with_initial: STRING_P
            {
              yyval.value = makeItemString(yyvsp);
            }
            break;
          case 34: // starts_with_initial: VARIABLE_P
            {
              yyval.value = makeItemVariable(yyvsp);
            }
            break;
          case 35: // path_primary: scalar_value
            {
              yyval.value = yyvsp.value;
            }
            break;
          case 36: // path_primary: '$'
            {
              yyval.value = makeItemType(jpiRoot);
            }
            break;
          case 37: // path_primary: '@'
            {
              yyval.value = makeItemType(jpiCurrent);
            }
            break;
          case 38: // path_primary: LAST_P
            {
              yyval.value = makeItemType(jpiLast);
            }
            break;
          case 39: // accessor_expr: path_primary
            {
              yyval.elems = list_make1_impl(T_List, list_make_ptr_cell(yyvsp.value));
            }
            break;
          case 40: // accessor_expr: '(' expr ')' accessor_op
            {
              yyval.elems = list_make2_impl(T_List, list_make_ptr_cell(YYSTYPE.at(yyvsp, -2).value), list_make_ptr_cell(yyvsp.value));
            }
            break;
          case 41: // accessor_expr: '(' predicate ')' accessor_op
            {
              yyval.elems = list_make2_impl(T_List, list_make_ptr_cell(YYSTYPE.at(yyvsp, -2).value), list_make_ptr_cell(yyvsp.value));
            }
            break;
          case 42: // accessor_expr: accessor_expr accessor_op
            {
              yyval.elems = lappend(YYSTYPE.at(yyvsp, -1).elems, yyvsp.value);
            }
            break;
          case 43: // expr: accessor_expr
            {
              yyval.value = makeItemList(yyvsp.elems);
            }
            break;
          case 44: // expr: '(' expr ')'
            {
              yyval.value = YYSTYPE.at(yyvsp, -1).value;
            }
            break;
          case 45: // expr: '+' expr
            {
              yyval.value = makeItemUnary(jpiPlus, yyvsp.value);
            }
            break;
          case 46: // expr: '-' expr
            {
              yyval.value = makeItemUnary(jpiMinus, yyvsp.value);
            }
            break;
          case 47: // expr: expr '+' expr
            {
              yyval.value = makeItemBinary(jpiAdd, YYSTYPE.at(yyvsp, -2).value, yyvsp.value);
            }
            break;
          case 48: // expr: expr '-' expr
            {
              yyval.value = makeItemBinary(jpiSub, YYSTYPE.at(yyvsp, -2).value, yyvsp.value);
            }
            break;
          case 49: // expr: expr '*' expr
            {
              yyval.value = makeItemBinary(jpiMul, YYSTYPE.at(yyvsp, -2).value, yyvsp.value);
            }
            break;
          case 50: // expr: expr '/' expr
            {
              yyval.value = makeItemBinary(jpiDiv, YYSTYPE.at(yyvsp, -2).value, yyvsp.value);
            }
            break;
          case 51: // expr: expr '%' expr
            {
              yyval.value = makeItemBinary(jpiMod, YYSTYPE.at(yyvsp, -2).value, yyvsp.value);
            }
            break;
          case 52: // index_elem: expr
            {
              yyval.value = makeItemBinary(jpiSubscript, yyvsp.value, null);
            }
            break;
          case 53: // index_elem: expr TO_P expr
            {
              yyval.value = makeItemBinary(jpiSubscript, YYSTYPE.at(yyvsp, -2).value, yyvsp.value);
            }
            break;
          case 54: // index_list: index_elem
            {
              yyval.indexs = list_make1_impl(T_List, list_make_ptr_cell(yyvsp.value));
            }
            break;
          case 55: // index_list: index_list ',' index_elem
            {
              yyval.indexs = lappend(YYSTYPE.at(yyvsp, -2).indexs, yyvsp.value);
            }
            break;
          case 56: // array_accessor: '[' '*' ']'
            {
              yyval.value = makeItemType(jpiAnyArray);
            }
            break;
          case 57: // array_accessor: '[' index_list ']'
            {
              yyval.value = makeIndexArray(YYSTYPE.at(yyvsp, -1).indexs);
            }
            break;
          case 58: // any_level: INT_P
            {
              yyval.integer = pg_strtoint32(yyvsp.val);
            }
            break;
          case 59: // any_level: LAST_P
            {
              yyval.integer = -1;
            }
            break;
          case 60: // any_path: ANY_P
            {
              yyval.value = makeAny(0, -1);
            }
            break;
          case 61: // any_path: ANY_P '{' any_level '}'
            {
              yyval.value = makeAny(YYSTYPE.at(yyvsp, -1).integer, YYSTYPE.at(yyvsp, -1).integer);
            }
            break;
          case 62: // any_path: ANY_P '{' any_level TO_P any_level '}'
            {
              yyval.value = makeAny(YYSTYPE.at(yyvsp, -3).integer, YYSTYPE.at(yyvsp, -1).integer);
            }
            break;
          case 63: // accessor_op: '.' key
            {
              yyval.value = yyvsp.value;
            }
            break;
          case 64: // accessor_op: '.' '*'
            {
              yyval.value = makeItemType(jpiAnyKey);
            }
            break;
          case 65: // accessor_op: array_accessor
            {
              yyval.value = yyvsp.value;
            }
            break;
          case 66: // accessor_op: '.' any_path
            {
              yyval.value = yyvsp.value;
            }
            break;
          case 67: // accessor_op: '.' method '(' ')'
            {
              yyval.value = makeItemType(YYSTYPE.at(yyvsp, -2).optype);
            }
            break;
          case 68: // accessor_op: '?' '(' predicate ')'
            {
              yyval.value = makeItemUnary(jpiFilter, YYSTYPE.at(yyvsp, -1).value);
            }
            break;
          case 69: // accessor_op: '.' DECIMAL_P '(' opt_int_list ')'
            {
              if (list_length(YYSTYPE.at(yyvsp, -1).elems) === 0) {
                yyval.value = makeItemBinary(jpiDecimal, null, null);
              } else if (list_length(YYSTYPE.at(yyvsp, -1).elems) === 1) {
                yyval.value = makeItemBinary(jpiDecimal, list_nth_cell(YYSTYPE.at(yyvsp, -1).elems, 0).ptr_value, null);
              } else if (list_length(YYSTYPE.at(yyvsp, -1).elems) === 2) {
                yyval.value = makeItemBinary(jpiDecimal, list_nth_cell(YYSTYPE.at(yyvsp, -1).elems, 0).ptr_value, list_nth_cell(YYSTYPE.at(yyvsp, -1).elems, 1).ptr_value);
              } else {
                errsave(escontext, 'jsonpath_gram.y', 268, 'jsonpath_yyparse')?.(errcode(16801924), errmsg("invalid input syntax for type %s", "jsonpath"), errdetail(".decimal() can only have an optional precision[,scale]."));
                return 0;
              }
            }
            break;
          case 70: // accessor_op: '.' DATETIME_P '(' opt_str_arg ')'
            {
              yyval.value = makeItemUnary(jpiDatetime, YYSTYPE.at(yyvsp, -1).value);
            }
            break;
          case 71: // accessor_op: '.' TIME_P '(' opt_uint_arg ')'
            {
              yyval.value = makeItemUnary(jpiTime, YYSTYPE.at(yyvsp, -1).value);
            }
            break;
          case 72: // accessor_op: '.' TIME_TZ_P '(' opt_uint_arg ')'
            {
              yyval.value = makeItemUnary(jpiTimeTz, YYSTYPE.at(yyvsp, -1).value);
            }
            break;
          case 73: // accessor_op: '.' TIMESTAMP_P '(' opt_uint_arg ')'
            {
              yyval.value = makeItemUnary(jpiTimestamp, YYSTYPE.at(yyvsp, -1).value);
            }
            break;
          case 74: // accessor_op: '.' TIMESTAMP_TZ_P '(' opt_uint_arg ')'
            {
              yyval.value = makeItemUnary(jpiTimestampTz, YYSTYPE.at(yyvsp, -1).value);
            }
            break;
          case 75: // accessor_op: '.' STR_REPLACE_P '(' str_str_args ')'
            {
              yyval.value = makeItemBinary(jpiStrReplace, list_nth_cell(YYSTYPE.at(yyvsp, -1).elems, 0).ptr_value, list_nth_cell(YYSTYPE.at(yyvsp, -1).elems, 1).ptr_value);
            }
            break;
          case 76: // accessor_op: '.' STR_SPLIT_PART_P '(' str_int_args ')'
            {
              yyval.value = makeItemBinary(jpiStrSplitPart, list_nth_cell(YYSTYPE.at(yyvsp, -1).elems, 0).ptr_value, list_nth_cell(YYSTYPE.at(yyvsp, -1).elems, 1).ptr_value);
            }
            break;
          case 77: // accessor_op: '.' STR_LTRIM_P '(' opt_str_arg ')'
            {
              yyval.value = makeItemUnary(jpiStrLtrim, YYSTYPE.at(yyvsp, -1).value);
            }
            break;
          case 78: // accessor_op: '.' STR_RTRIM_P '(' opt_str_arg ')'
            {
              yyval.value = makeItemUnary(jpiStrRtrim, YYSTYPE.at(yyvsp, -1).value);
            }
            break;
          case 79: // accessor_op: '.' STR_BTRIM_P '(' opt_str_arg ')'
            {
              yyval.value = makeItemUnary(jpiStrBtrim, YYSTYPE.at(yyvsp, -1).value);
            }
            break;
          case 80: // int_elem: INT_P
            {
              yyval.value = makeItemNumeric(yyvsp);
            }
            break;
          case 81: // int_elem: '+' INT_P
            {
              yyval.value = makeItemUnary(jpiPlus, makeItemNumeric(yyvsp));
            }
            break;
          case 82: // int_elem: '-' INT_P
            {
              yyval.value = makeItemUnary(jpiMinus, makeItemNumeric(yyvsp));
            }
            break;
          case 83: // int_list: int_elem
            {
              yyval.elems = list_make1_impl(T_List, list_make_ptr_cell(yyvsp.value));
            }
            break;
          case 84: // int_list: int_list ',' int_elem
            {
              yyval.elems = lappend(YYSTYPE.at(yyvsp, -2).elems, yyvsp.value);
            }
            break;
          case 85: // opt_int_list: int_list
            {
              yyval.elems = yyvsp.elems;
            }
            break;
          case 86: // opt_int_list: %empty
            {
              yyval.elems = null;
            }
            break;
          case 87: // uint_elem: INT_P
            {
              yyval.value = makeItemNumeric(yyvsp);
            }
            break;
          case 88: // opt_uint_arg: uint_elem
            {
              yyval.value = yyvsp.value;
            }
            break;
          case 89: // opt_uint_arg: %empty
            {
              yyval.value = null;
            }
            break;
          case 90: // str_elem: STRING_P
            {
              yyval.value = makeItemString(yyvsp);
            }
            break;
          case 91: // opt_str_arg: str_elem
            {
              yyval.value = yyvsp.value;
            }
            break;
          case 92: // opt_str_arg: %empty
            {
              yyval.value = null;
            }
            break;
          case 93: // str_int_args: str_elem ',' int_elem
            {
              yyval.elems = list_make2_impl(T_List, list_make_ptr_cell(YYSTYPE.at(yyvsp, -2).value), list_make_ptr_cell(yyvsp.value));
            }
            break;
          case 94: // str_str_args: str_elem ',' str_elem
            {
              yyval.elems = list_make2_impl(T_List, list_make_ptr_cell(YYSTYPE.at(yyvsp, -2).value), list_make_ptr_cell(yyvsp.value));
            }
            break;
          case 95: // key: key_name
            {
              yyval.value = makeItemKey(yyvsp);
            }
            break;
          case 139: // method: ABS_P
            {
              yyval.optype = jpiAbs;
            }
            break;
          case 140: // method: SIZE_P
            {
              yyval.optype = jpiSize;
            }
            break;
          case 141: // method: TYPE_P
            {
              yyval.optype = jpiType;
            }
            break;
          case 142: // method: FLOOR_P
            {
              yyval.optype = jpiFloor;
            }
            break;
          case 143: // method: DOUBLE_P
            {
              yyval.optype = jpiDouble;
            }
            break;
          case 144: // method: CEILING_P
            {
              yyval.optype = jpiCeiling;
            }
            break;
          case 145: // method: KEYVALUE_P
            {
              yyval.optype = jpiKeyValue;
            }
            break;
          case 146: // method: BIGINT_P
            {
              yyval.optype = jpiBigint;
            }
            break;
          case 147: // method: BOOLEAN_P
            {
              yyval.optype = jpiBoolean;
            }
            break;
          case 148: // method: DATE_P
            {
              yyval.optype = jpiDate;
            }
            break;
          case 149: // method: INTEGER_P
            {
              yyval.optype = jpiInteger;
            }
            break;
          case 150: // method: NUMBER_P
            {
              yyval.optype = jpiNumber;
            }
            break;
          case 151: // method: STRINGFUNC_P
            {
              yyval.optype = jpiStringFunc;
            }
            break;
          case 152: // method: STR_LOWER_P
            {
              yyval.optype = jpiStrLower;
            }
            break;
          case 153: // method: STR_UPPER_P
            {
              yyval.optype = jpiStrUpper;
            }
            break;
          case 154: // method: STR_INITCAP_P
            {
              yyval.optype = jpiStrInitcap;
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
        yyvsp = YYSTYPE.at(yyvsp, -yylen), yyssp -= yylen;
        yylen = 0;
        (yyvsp = YYSTYPE.at(yyvsp, 1)).$set(yyval);
        {
          // Now 'shift' the result of the reduction.  Determine what state
          // that goes to, based on the state we popped back to and the rule
          // number reduced by.
          const yylhs: number = yyr1.$m.i8[yyr1.$o + yyn] - YYNTOKENS;
          const yyi: number = yypgoto[yylhs] + yyssp$.u8[yyssp];
          yystate = 0 <= yyi && yyi <= YYLAST && yycheck.$m.u8[yycheck.$o + yyi] === yyssp$.u8[yyssp] ? yytable[yyi] : yydefgoto.$m.u8[yydefgoto.$o + yylhs];
        }
        { $pc = 1; continue jump; }
      case 6: // yyerrlab
        // --------------------------------------.
        // | yyerrlab -- here on detecting error.  |
        // `--------------------------------------
        // Make sure we have latest lookahead translation.  See comments at
        // user semantic actions for why this is necessary.
        yytoken = (yychar === YYEMPTY ? YYSYMBOL_YYEMPTY : 0 <= yychar && yychar <= 314 ? yytranslate.$m.i8[yytranslate.$o + yychar] >>> 0 | 0 : YYSYMBOL_YYUNDEF) >>> 0;
        // If not already recovering from an error, report this error.
        if (yyerrstatus === 0) {
          ++jsonpath_yynerrs;
          jsonpath_yyerror(result, escontext, yyscanner, $("syntax error"));
        }
        if (yyerrstatus === 3) {
          // If just tried and failed to reuse lookahead token after an
          // error, discard it.
          if (yychar <= YYEOF) {
            // Return failure if at end of input.
            if (yychar === YYEOF) {
              { $pc = 10; continue jump; }
            }
          } else {
            yydestruct($("Error: discarding"), yytoken, yylval, result, escontext, yyscanner);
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
        ++jsonpath_yynerrs;
        // Do not reclaim the symbols of the rule whose action triggered
        // this YYERROR.
        yyvsp = YYSTYPE.at(yyvsp, -yylen), yyssp -= yylen;
        yylen = 0;
        yystate = yyssp$.u8[yyssp];
        { $pc = 8; continue jump; }
      case 8: // yyerrlab1
        // -------------------------------------------------------------.
        // | yyerrlab1 -- common code for both syntax error and YYERROR.  |
        // `-------------------------------------------------------------
        yyerrstatus = 3; // Each real token shifted decrements this.
        // Pop stack until we find a state that shifts the error token.
        for (;;) {
          yyn = yypact[yystate];
          if (yyn !== -182) {
            yyn = yyn + YYSYMBOL_YYerror;
            if (0 <= yyn && yyn <= YYLAST && yycheck.$m.u8[yycheck.$o + yyn] === YYSYMBOL_YYerror) {
              yyn = yytable[yyn];
              if (0 < yyn) {
                break;
              }
            }
          }
          // Pop the current state because it cannot handle the error token.
          if (samePtr(ptrTo(yyssp$, yyssp), yyss)) {
            { $pc = 10; continue jump; }
          }
          yydestruct($("Error: popping"), yystos.$m.i8[yystos.$o + yystate] >>> 0, yyvsp, result, escontext, yyscanner);
          yyvsp = YYSTYPE.at(yyvsp, -1), yyssp -= 1;
          yystate = yyssp$.u8[yyssp];
        }
        (yyvsp = YYSTYPE.at(yyvsp, 1)).$set(yylval);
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
        jsonpath_yyerror(result, escontext, yyscanner, $("memory exhausted"));
        yyresult = 2;
        { $pc = 12; continue jump; }
      case 12: // yyreturnlab
        // ----------------------------------------------------------.
        // | yyreturnlab -- parsing is finished, clean up and return.  |
        // `----------------------------------------------------------
        if (yychar !== YYEMPTY) {
          // Make sure we have latest lookahead translation.  See comments at
          // user semantic actions for why this is necessary.
          yytoken = (0 <= yychar && yychar <= 314 ? yytranslate.$m.i8[yytranslate.$o + yychar] >>> 0 | 0 : YYSYMBOL_YYUNDEF) >>> 0;
          yydestruct($("Cleanup: discarding lookahead"), yytoken, yylval, result, escontext, yyscanner);
        }
        // Do not reclaim the symbols of the rule whose action triggered
        // this YYABORT or YYACCEPT.
        yyvsp = YYSTYPE.at(yyvsp, -yylen), yyssp -= yylen;
        while (!samePtr(ptrTo(yyssp$, yyssp), yyss)) {
          yydestruct($("Cleanup: popping"), yystos.$m.i8[yystos.$o + yyssp$.u8[yyssp]] >>> 0, yyvsp, result, escontext, yyscanner);
          yyvsp = YYSTYPE.at(yyvsp, -1), yyssp -= 1;
        }
        if (!samePtr(yyss, yyssa)) {
          pfree(yyss);
        }
        return yyresult;
    }
  }
}

/**
 * The helper functions below allocate and fill JsonPathParseItem's of various
 * types.
 */
export function makeItemType(type: JsonPathItemType): JsonPathParseItem {
  const v: JsonPathParseItem = new JsonPathParseItem();
  CHECK_FOR_INTERRUPTS();
  v.type = type;
  v.next = null;
  return v;
}

export function makeItemString(s: JsonPathString): JsonPathParseItem {
  let v: JsonPathParseItem = null;
  if (s === null) {
    v = makeItemType(jpiNull);
  } else {
    v = makeItemType(jpiString);
    v.value.string.val = s.val;
    v.value.string.len = s.len >>> 0;
  }
  return v;
}

export function makeItemVariable(s: JsonPathString): JsonPathParseItem {
  let v: JsonPathParseItem = null;
  v = makeItemType(jpiVariable);
  v.value.string.val = s.val;
  v.value.string.len = s.len >>> 0;
  return v;
}

export function makeItemKey(s: JsonPathString): JsonPathParseItem {
  let v: JsonPathParseItem = null;
  v = makeItemString(s);
  v.type = jpiKey;
  return v;
}

export function makeItemNumeric(s: JsonPathString): JsonPathParseItem {
  let v: JsonPathParseItem = null;
  v = makeItemType(jpiNumeric);
  v.value.numeric = DatumGetNumeric(DirectFunctionCall3Coll(numeric_in, 0, CStringGetDatum(s.val), ObjectIdGetDatum(0), Int32GetDatum(-1)));
  return v;
}

export function makeItemBool(val: boolean): JsonPathParseItem {
  const v: JsonPathParseItem = makeItemType(jpiBool);
  v.value.boolean = val;
  return v;
}

export function makeItemBinary(type: JsonPathItemType, la: JsonPathParseItem, ra: JsonPathParseItem): JsonPathParseItem {
  const v: JsonPathParseItem = makeItemType(type);
  v.value.args.left = la;
  v.value.args.right = ra;
  return v;
}

export function makeItemUnary(type: JsonPathItemType, a: JsonPathParseItem): JsonPathParseItem {
  let v: JsonPathParseItem = null;
  if (type === jpiPlus && a.type === jpiNumeric && a.next === null) {
    return a;
  }
  if (type === jpiMinus && a.type === jpiNumeric && a.next === null) {
    v = makeItemType(jpiNumeric);
    v.value.numeric = DatumGetNumeric(DirectFunctionCall1Coll(numeric_uminus, 0, NumericGetDatum(a.value.numeric)));
    return v;
  }
  v = makeItemType(type);
  v.value.arg = a;
  return v;
}

export function makeItemList(list: List): JsonPathParseItem {
  let head: JsonPathParseItem = null;
  let end: JsonPathParseItem = null;
  let cell: ListCell = null;
  head = end = list_nth_cell(list, 0).ptr_value;
  if (list_length(list) === 1) {
    return head;
  }
  // append items to the end of already existing list
  while (end.next) {
    end = end.next;
  }
  for (let cell__state = for_each_from_setup(list, 1); cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const c: JsonPathParseItem = cell.ptr_value;
    end.next = c;
    end = c;
  }
  return head;
}

export function makeIndexArray(list: List): JsonPathParseItem {
  const v: JsonPathParseItem = makeItemType(jpiIndexArray);
  let cell: ListCell = null;
  let i: number = 0;
  v.value.array.nelems = list_length(list);
  v.value.array.elems = allocObjs(JsonPathParseItem_value_array_, v.value.array.nelems);
  for (let cell__state = { l: list, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const jpi: JsonPathParseItem = cell.ptr_value;
    JsonPathParseItem_value_array_.at(v.value.array.elems, i).from = jpi.value.args.left;
    JsonPathParseItem_value_array_.at(v.value.array.elems, i++).to = jpi.value.args.right;
  }
  return v;
}

export function makeAny(first: number, last: number): JsonPathParseItem {
  const v: JsonPathParseItem = makeItemType(jpiAny);
  v.value.anybounds.first = first >= 0 ? first >>> 0 : PG_UINT32_MAX;
  v.value.anybounds.last = last >= 0 ? last >>> 0 : PG_UINT32_MAX;
  return v;
}

export function makeItemLikeRegex(expr: JsonPathParseItem, pattern: JsonPathString, flags: JsonPathString, result: Arr<JsonPathParseItem>, escontext: Node): boolean {
  const v: JsonPathParseItem = makeItemType(jpiLikeRegex);
  let i: number = 0;
  const cflags = [0];
  v.value.like_regex.expr = expr;
  v.value.like_regex.pattern = pattern.val;
  v.value.like_regex.patternlen = pattern.len >>> 0;
  // Parse the flags string, convert to bitmask.  Duplicate flags are OK.
  v.value.like_regex.flags = 0;
  for (i = 0; flags !== null && i < flags.len; i++) {
    switch (flags.val.$i8(i)) {
      case 105 /* 'i' */:
        v.value.like_regex.flags = (v.value.like_regex.flags | JSP_REGEX_ICASE) >>> 0;
        break;
      case 115 /* 's' */:
        v.value.like_regex.flags = (v.value.like_regex.flags | JSP_REGEX_DOTALL) >>> 0;
        break;
      case 109 /* 'm' */:
        v.value.like_regex.flags = (v.value.like_regex.flags | JSP_REGEX_MLINE) >>> 0;
        break;
      case 120 /* 'x' */:
        v.value.like_regex.flags = (v.value.like_regex.flags | JSP_REGEX_WSPACE) >>> 0;
        break;
      case 113 /* 'q' */:
        v.value.like_regex.flags = (v.value.like_regex.flags | JSP_REGEX_QUOTE) >>> 0;
        break;
      default:
        errsave(escontext, 'jsonpath_gram.y', 629, 'makeItemLikeRegex')?.(errcode(16801924), errmsg("invalid input syntax for type %s", "jsonpath"), errdetail("Unrecognized flag character \"%.*s\" in LIKE_REGEX predicate.", pg_mblen_range(flags.val.$add(i), flags.val.$add(flags.len)), flags.val.$add(i)));
        return false;
        break;
    }
  }
  // Convert flags to what pg_regcomp needs
  if (!jspConvertRegexFlags(v.value.like_regex.flags, cflags, escontext)) {
    return false;
  }
  {
    // check regex validity
    let wpattern: Arr<pg_wchar> = null;
    let wpattern_len: number = 0;
    let re_result: number = 0;
    wpattern = numbers(Uint32Array, pattern.len + 1);
    wpattern_len = pg_mb2wchar_with_len(pattern.val, wpattern, pattern.len);
    const re_tmp = new pg_regex_t();
    if ((re_result = pg_regcomp(re_tmp, wpattern, wpattern_len, cflags[0], DEFAULT_COLLATION_OID)) !== REG_OKAY) {
      const errMsg = newBytes(100);
      pg_regerror(re_result, re_tmp, errMsg, 100);
      errsave(escontext, 'jsonpath_gram.y', 661, 'makeItemLikeRegex')?.(errcode(302252162), errmsg("invalid regular expression: %s", errMsg));
      return false;
    }
    pg_regfree(re_tmp);
  }
  result[0] = v;
  return true;
}

/** Convert from XQuery regex flags to those recognized by our regex library. */
export function jspConvertRegexFlags(xflags: number, result: Arr<number>, escontext: Node): boolean {
  // By default, XQuery is very nearly the same as Spencer's AREs
  let cflags: number = REG_ADVANCED;
  // Ignore-case means the same thing, too, modulo locale issues
  if (xflags & JSP_REGEX_ICASE) {
    cflags |= REG_ICASE;
  }
  // Per XQuery spec, if 'q' is specified then 'm', 's', 'x' are ignored
  if (xflags & JSP_REGEX_QUOTE) {
    cflags &= ~REG_ADVANCED;
    cflags |= REG_QUOTE;
  } else {
    // Note that dotall mode is the default in POSIX
    if ((xflags & JSP_REGEX_DOTALL) === 0) {
      cflags |= REG_NLSTOP;
    }
    if (xflags & JSP_REGEX_MLINE) {
      cflags |= REG_NLANCH;
    }
    // XQuery's 'x' mode is related to Spencer's expanded mode, but it's
    // not really enough alike to justify treating JSP_REGEX_WSPACE as
    // REG_EXPANDED.  For now we treat 'x' as unimplemented; perhaps in
    // future we'll modify the regex library to have an option for
    // XQuery-style ignore-whitespace mode.
    if (xflags & JSP_REGEX_WSPACE) {
      errsave(escontext, 'jsonpath_gram.y', 709, 'jspConvertRegexFlags')?.(errcode(1088), errmsg("XQuery \"x\" flag (expanded regular expressions) is not implemented"));
      return false;
    }
  }
  result[0] = cflags;
  return true;
}

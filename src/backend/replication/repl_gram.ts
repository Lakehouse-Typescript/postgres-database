// A Bison parser, made by GNU Bison 3.8.2.
import { lappend, list_make1_impl } from '../nodes/list.ts';
import { makeDefElem } from '../nodes/makefuncs.ts';
import { makeBoolean, makeInteger, makeString } from '../nodes/value.ts';
import { replication_yyerror, replication_yylex } from './repl_scanner.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { psprintf } from '../../common/psprintf.ts';
import { T_AlterReplicationSlotCmd, T_BaseBackupCmd, T_CreateReplicationSlotCmd, T_DropReplicationSlotCmd, T_IdentifySystemCmd, T_List, T_ReadReplicationSlotCmd, T_StartReplicationCmd, T_TimeLineHistoryCmd, T_UploadManifestCmd, T_VariableShowStmt } from '../../include/nodes/nodes.ts';
import { VariableShowStmt } from '../../include/nodes/parsenodes.ts';
import { list_make_ptr_cell } from '../../include/nodes/pg_list.inline.ts';
import { AlterReplicationSlotCmd, BaseBackupCmd, CreateReplicationSlotCmd, DropReplicationSlotCmd, IdentifySystemCmd, REPLICATION_KIND_LOGICAL, REPLICATION_KIND_PHYSICAL, ReadReplicationSlotCmd, StartReplicationCmd, TimeLineHistoryCmd, UploadManifestCmd } from '../../include/nodes/replnodes.ts';
import { YYEMPTY, YYEOF, YYSTYPE, YYUNDEF, YYerror } from '../../include/replication/repl_gram.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, allocArray, allocObjs, byteArray, copyAs, elemAt, firstOf, makeNode, memOf, memcpy, newBytes, offOf, ptrTo, samePtr, toInt8 } from '../../runtime/c.ts';
import { ereport } from '../../runtime/error.ts';
import { palloc, pfree } from '../../runtime/memory.ts';
import type { Node } from '../../include/nodes/nodes.ts';

export const YYINITDEPTH = 200;
export const YYMAXDEPTH = 10000;
export const YYFINAL = 34;
export const YYLAST = 80;
export const YYNTOKENS = 33;

/** Symbol kind. */

export const YYSYMBOL_YYEMPTY: number = -2;
export const YYSYMBOL_YYEOF: number = 0;
export const YYSYMBOL_YYerror: number = 1;
export const YYSYMBOL_YYUNDEF: number = 2;
export const YYSYMBOL_SCONST: number = 3;
export const YYSYMBOL_IDENT: number = 4;
export const YYSYMBOL_UCONST: number = 5;
export const YYSYMBOL_RECPTR: number = 6;
export const YYSYMBOL_K_BASE_BACKUP: number = 7;
export const YYSYMBOL_K_IDENTIFY_SYSTEM: number = 8;
export const YYSYMBOL_K_READ_REPLICATION_SLOT: number = 9;
export const YYSYMBOL_K_SHOW: number = 10;
export const YYSYMBOL_K_START_REPLICATION: number = 11;
export const YYSYMBOL_K_CREATE_REPLICATION_SLOT: number = 12;
export const YYSYMBOL_K_DROP_REPLICATION_SLOT: number = 13;
export const YYSYMBOL_K_ALTER_REPLICATION_SLOT: number = 14;
export const YYSYMBOL_K_TIMELINE_HISTORY: number = 15;
export const YYSYMBOL_K_WAIT: number = 16;
export const YYSYMBOL_K_TIMELINE: number = 17;
export const YYSYMBOL_K_PHYSICAL: number = 18;
export const YYSYMBOL_K_LOGICAL: number = 19;
export const YYSYMBOL_K_SLOT: number = 20;
export const YYSYMBOL_K_RESERVE_WAL: number = 21;
export const YYSYMBOL_K_TEMPORARY: number = 22;
export const YYSYMBOL_K_TWO_PHASE: number = 23;
export const YYSYMBOL_K_EXPORT_SNAPSHOT: number = 24;
export const YYSYMBOL_K_NOEXPORT_SNAPSHOT: number = 25;
export const YYSYMBOL_K_USE_SNAPSHOT: number = 26;
export const YYSYMBOL_K_UPLOAD_MANIFEST: number = 27;
export const YYSYMBOL_28_: number = 28;
export const YYSYMBOL_29_: number = 29;
export const YYSYMBOL_30_: number = 30;
export const YYSYMBOL_31_: number = 31;
export const YYSYMBOL_32_: number = 32;
export const YYSYMBOL_YYACCEPT: number = 33;
export const YYSYMBOL_firstcmd: number = 34;
export const YYSYMBOL_opt_semicolon: number = 35;
export const YYSYMBOL_command: number = 36;
export const YYSYMBOL_identify_system: number = 37;
export const YYSYMBOL_read_replication_slot: number = 38;
export const YYSYMBOL_show: number = 39;
export const YYSYMBOL_var_name: number = 40;
export const YYSYMBOL_base_backup: number = 41;
export const YYSYMBOL_create_replication_slot: number = 42;
export const YYSYMBOL_create_slot_options: number = 43;
export const YYSYMBOL_create_slot_legacy_opt_list: number = 44;
export const YYSYMBOL_create_slot_legacy_opt: number = 45;
export const YYSYMBOL_drop_replication_slot: number = 46;
export const YYSYMBOL_alter_replication_slot: number = 47;
export const YYSYMBOL_start_replication: number = 48;
export const YYSYMBOL_start_logical_replication: number = 49;
export const YYSYMBOL_timeline_history: number = 50;
export const YYSYMBOL_upload_manifest: number = 51;
export const YYSYMBOL_opt_physical: number = 52;
export const YYSYMBOL_opt_temporary: number = 53;
export const YYSYMBOL_opt_slot: number = 54;
export const YYSYMBOL_opt_timeline: number = 55;
export const YYSYMBOL_plugin_options: number = 56;
export const YYSYMBOL_plugin_opt_list: number = 57;
export const YYSYMBOL_plugin_opt_elem: number = 58;
export const YYSYMBOL_plugin_opt_arg: number = 59;
export const YYSYMBOL_generic_option_list: number = 60;
export const YYSYMBOL_generic_option: number = 61;
export const YYSYMBOL_ident_or_keyword: number = 62;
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
  static $size = 8;
  static $layout: Layout = [["yyss_alloc", 0, "i8", 0], ["yyvs_alloc", 0, "lazy", 0]];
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
// repl_gram.y        - Parser for the replication commands
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/replication/repl_gram.y
// Bison doesn't allocate anything that needs to live across parser calls,
// so we can easily have it use palloc instead of malloc.  This prevents
// memory leaks if we error out during parsing.
// Symbol kind.
// "end of file"
// error
// "invalid token"
// SCONST
// IDENT
// UCONST
// RECPTR
// K_BASE_BACKUP
// K_IDENTIFY_SYSTEM
// K_READ_REPLICATION_SLOT
// K_SHOW
// K_START_REPLICATION
// K_CREATE_REPLICATION_SLOT
// K_DROP_REPLICATION_SLOT
// K_ALTER_REPLICATION_SLOT
// K_TIMELINE_HISTORY
// K_WAIT
// K_TIMELINE
// K_PHYSICAL
// K_LOGICAL
// K_SLOT
// K_RESERVE_WAL
// K_TEMPORARY
// K_TWO_PHASE
// K_EXPORT_SNAPSHOT
// K_NOEXPORT_SNAPSHOT
// K_USE_SNAPSHOT
// K_UPLOAD_MANIFEST
// ';'
// '.'
// '('
// ')'
// ','
// $accept
// firstcmd
// opt_semicolon
// command
// identify_system
// read_replication_slot
// show
// var_name
// base_backup
// create_replication_slot
// create_slot_options
// create_slot_legacy_opt_list
// create_slot_legacy_opt
// drop_replication_slot
// alter_replication_slot
// start_replication
// start_logical_replication
// timeline_history
// upload_manifest
// opt_physical
// opt_temporary
// opt_slot
// opt_timeline
// plugin_options
// plugin_opt_list
// plugin_opt_elem
// plugin_opt_arg
// generic_option_list
// generic_option
// ident_or_keyword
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
export const yytranslate: Ptr = byteArray([0, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 30, 31, 2, 2, 32, 2, 29, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 28, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27], 283);

// Accessing symbol of state STATE.
// YYPACT[STATE-NUM] -- Index in YYTABLE of the portion describing
// STATE-NUM.
export const yypact: Ptr = byteArray([17, -25, -36, 31, 31, 23, 50, 51, 52, 53, -36, 57, 32, -36, -36, -36, -36, -36, -36, -36, -36, -36, -36, -36, -4, -36, 30, 30, 58, 43, 41, 48, 35, -36, -36, -36, -36, -36, -36, -36, -36, -36, -36, -36, -36, -36, -36, -36, -36, -36, -36, -36, -36, -36, -36, -36, -36, -36, -30, -36, 37, 62, 49, -36, 61, -36, 27, -36, -4, -36, -4, -36, -36, -36, -36, 63, 54, 40, 68, 16, -36, 44, 70, -36, -4, -36, 13, 40, -36, 69, -36, -36, 19, -36, -36, -36, -36, -36, -36, -36, 73, 21, -36, -36, -36, -36, -36, 69, -36], 109);

// YYDEFACT[STATE-NUM] -- Default reduction number in state STATE-NUM.
// Performed when YYTABLE does not specify something else to do.  Zero
// means the default is an error.
export const yydefact: Ptr = byteArray([0, 22, 16, 0, 0, 46, 0, 0, 0, 0, 40, 0, 4, 5, 12, 14, 6, 9, 10, 11, 7, 8, 13, 15, 0, 19, 17, 18, 0, 42, 44, 34, 0, 39, 1, 3, 2, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 0, 57, 58, 0, 45, 41, 0, 43, 0, 35, 0, 21, 0, 60, 59, 61, 20, 0, 48, 28, 0, 0, 56, 50, 0, 37, 0, 23, 26, 28, 36, 0, 38, 47, 0, 32, 33, 29, 30, 31, 27, 24, 55, 0, 51, 25, 54, 53, 49, 0, 52], 109);

// YYPGOTO[NTERM-NUM].
export const yypgoto: Ptr = byteArray([-36, -36, -36, -36, -36, -36, -36, 74, -36, -36, -10, -36, -36, -36, -36, -36, -36, -36, -36, -36, -36, -36, -36, -36, -36, -28, -36, -35, 10, -36], 30);

// YYDEFGOTO[NTERM-NUM].
export const yydefgoto: Ptr = byteArray([0, 11, 36, 12, 13, 14, 15, 26, 16, 17, 85, 86, 98, 18, 19, 20, 21, 22, 23, 64, 66, 29, 83, 90, 101, 102, 105, 58, 59, 60], 30);

// YYTABLE[YYPACT[STATE-NUM]] -- What to do in state STATE-NUM.  If
// positive, shift that token.  If negative, reduce the rule whose
// number is the opposite.  If YYTABLE_NINF, syntax error.
export const yytable: Ptr = byteArray([37, 69, 70, 38, 39, 24, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 1, 2, 3, 4, 5, 6, 7, 8, 9, 79, 93, 25, 94, 95, 96, 97, 71, 72, 73, 28, 10, 77, 78, 88, 70, 92, 103, 70, 106, 107, 30, 31, 32, 34, 33, 61, 35, 63, 62, 65, 67, 68, 74, 76, 75, 81, 84, 82, 87, 100, 89, 91, 104, 99, 27, 108, 80], 81);
export const yycheck: Ptr = byteArray([4, 31, 32, 7, 8, 30, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 7, 8, 9, 10, 11, 12, 13, 14, 15, 68, 21, 4, 23, 24, 25, 26, 3, 4, 5, 20, 27, 18, 19, 31, 32, 84, 31, 32, 31, 32, 4, 4, 4, 0, 5, 29, 28, 18, 4, 22, 16, 30, 4, 6, 19, 6, 30, 17, 4, 4, 30, 5, 3, 87, 4, 107, 70], 81);

// YYSTOS[STATE-NUM] -- The symbol kind of the accessing symbol of
// state STATE-NUM.
export const yystos: Ptr = byteArray([0, 7, 8, 9, 10, 11, 12, 13, 14, 15, 27, 34, 36, 37, 38, 39, 41, 42, 46, 47, 48, 49, 50, 51, 30, 4, 40, 40, 20, 54, 4, 4, 4, 5, 0, 28, 35, 4, 7, 8, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 60, 61, 62, 29, 4, 18, 52, 22, 53, 16, 30, 31, 32, 3, 4, 5, 4, 19, 6, 18, 19, 60, 61, 6, 17, 55, 30, 43, 44, 4, 31, 30, 56, 5, 60, 21, 23, 24, 25, 26, 45, 43, 4, 57, 58, 31, 3, 59, 31, 32, 58], 109);

// YYR1[RULE-NUM] -- Symbol kind of the left-hand side of rule RULE-NUM.
export const yyr1: Ptr = byteArray([0, 33, 34, 35, 35, 36, 36, 36, 36, 36, 36, 36, 36, 36, 36, 36, 37, 38, 39, 40, 40, 41, 41, 42, 42, 43, 43, 44, 44, 45, 45, 45, 45, 45, 46, 46, 47, 48, 49, 50, 51, 52, 52, 53, 53, 54, 54, 55, 55, 56, 56, 57, 57, 58, 59, 59, 60, 60, 61, 61, 61, 61, 62, 62, 62, 62, 62, 62, 62, 62, 62, 62, 62, 62, 62, 62, 62, 62, 62, 62, 62, 62, 62], 83);

// YYR2[RULE-NUM] -- Number of symbols on the right-hand side of rule RULE-NUM.
export const yyr2: Ptr = byteArray([0, 2, 2, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 1, 3, 4, 1, 5, 6, 3, 1, 2, 0, 1, 1, 1, 1, 1, 2, 3, 5, 5, 6, 2, 1, 1, 0, 1, 0, 2, 0, 2, 0, 3, 0, 1, 3, 2, 1, 0, 3, 1, 1, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1], 83);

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
export function yydestruct(yymsg: Ptr, yykind: number, yyvaluep: YYSTYPE, replication_parse_result_p: Arr<Node>, yyscanner: any): void {
  if (yymsg === null) {
    yymsg = $("Deleting");
  }
}

/**
 * ----------.
 * | yyparse.  |
 * `----------
 */
let replication_yyparse$yyval_default: YYSTYPE = new YYSTYPE();

export function replication_yyparse(replication_parse_result_p: Arr<Node>, yyscanner: any): number {
  let $tmp: Ptr;
  let yychar: number = 0;
  let yylval: YYSTYPE;
  let replication_yynerrs: number = 0;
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
        yylval = replication_yyparse$yyval_default.$clone();
        // Number of syntax errors so far.
        replication_yynerrs = 0;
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
        yyssp$.i8[yyssp] = toInt8(yystate);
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
        yyn = yypact.$m.i8[yypact.$o + yystate];
        if (yyn === -36) {
          { $pc = 4; continue jump; }
        }
        // Not known => get a lookahead token if don't already have one.
        // YYCHAR is either empty, or end-of-input, or a valid lookahead.
        if (yychar === YYEMPTY) {
          yychar = replication_yylex(yylval, yyscanner);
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
          yytoken = (0 <= yychar && yychar <= 282 ? yytranslate.$m.i8[yytranslate.$o + yychar] >>> 0 | 0 : YYSYMBOL_YYUNDEF) >>> 0;
        }
        // If the proper action on seeing token YYTOKEN is to reduce or to
        // detect an error, take that action.
        yyn += yytoken | 0;
        if (yyn < 0 || YYLAST < yyn || yycheck.$m.i8[yycheck.$o + yyn] !== (yytoken | 0)) {
          { $pc = 4; continue jump; }
        }
        yyn = yytable.$m.i8[yytable.$o + yyn];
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
        yyn = yydefact.$m.i8[yydefact.$o + yystate];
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
          case 2: // firstcmd: command opt_semicolon
            {
              replication_parse_result_p[0] = YYSTYPE.at(yyvsp, -1).node; // suppress compiler warning
            }
            break;
          case 16: // identify_system: K_IDENTIFY_SYSTEM
            {
              yyval.node = makeNode(IdentifySystemCmd, T_IdentifySystemCmd) as any as Node;
            }
            break;
          case 17: // read_replication_slot: K_READ_REPLICATION_SLOT var_name
            {
              const n: ReadReplicationSlotCmd = makeNode(ReadReplicationSlotCmd, T_ReadReplicationSlotCmd);
              n.slotname = yyvsp.str;
              yyval.node = n as any as Node;
            }
            break;
          case 18: // show: K_SHOW var_name
            {
              const n: VariableShowStmt = makeNode(VariableShowStmt, T_VariableShowStmt);
              n.name = yyvsp.str;
              yyval.node = n as any as Node;
            }
            break;
          case 19: // var_name: IDENT
            {
              yyval.str = yyvsp.str;
            }
            break;
          case 20: // var_name: var_name '.' IDENT
            {
              yyval.str = psprintf("%s.%s", YYSTYPE.at(yyvsp, -2).str, yyvsp.str);
            }
            break;
          case 21: // base_backup: K_BASE_BACKUP '(' generic_option_list ')'
            {
              const cmd: BaseBackupCmd = makeNode(BaseBackupCmd, T_BaseBackupCmd);
              cmd.options = YYSTYPE.at(yyvsp, -1).list;
              yyval.node = cmd as any as Node;
            }
            break;
          case 22: // base_backup: K_BASE_BACKUP
            {
              const cmd: BaseBackupCmd = makeNode(BaseBackupCmd, T_BaseBackupCmd);
              yyval.node = cmd as any as Node;
            }
            break;
          case 23: /* create_replication_slot: K_CREATE_REPLICATION_SLOT IDENT opt_temporary K_PHYSICAL create_slot_options */
            {
              let cmd: CreateReplicationSlotCmd = null;
              cmd = makeNode(CreateReplicationSlotCmd, T_CreateReplicationSlotCmd);
              cmd.kind = REPLICATION_KIND_PHYSICAL;
              cmd.slotname = YYSTYPE.at(yyvsp, -3).str;
              cmd.temporary = YYSTYPE.at(yyvsp, -2).boolval;
              cmd.options = yyvsp.list;
              yyval.node = cmd as any as Node;
            }
            break;
          case 24: /* create_replication_slot: K_CREATE_REPLICATION_SLOT IDENT opt_temporary K_LOGICAL IDENT create_slot_options */
            {
              let cmd: CreateReplicationSlotCmd = null;
              cmd = makeNode(CreateReplicationSlotCmd, T_CreateReplicationSlotCmd);
              cmd.kind = REPLICATION_KIND_LOGICAL;
              cmd.slotname = YYSTYPE.at(yyvsp, -4).str;
              cmd.temporary = YYSTYPE.at(yyvsp, -3).boolval;
              cmd.plugin = YYSTYPE.at(yyvsp, -1).str;
              cmd.options = yyvsp.list;
              yyval.node = cmd as any as Node;
            }
            break;
          case 25: // create_slot_options: '(' generic_option_list ')'
            {
              yyval.list = YYSTYPE.at(yyvsp, -1).list;
            }
            break;
          case 26: // create_slot_options: create_slot_legacy_opt_list
            {
              yyval.list = yyvsp.list;
            }
            break;
          case 27: // create_slot_legacy_opt_list: create_slot_legacy_opt_list create_slot_legacy_opt
            {
              yyval.list = lappend(YYSTYPE.at(yyvsp, -1).list, yyvsp.defelt);
            }
            break;
          case 28: // create_slot_legacy_opt_list: %empty
            {
              yyval.list = null;
            }
            break;
          case 29: // create_slot_legacy_opt: K_EXPORT_SNAPSHOT
            {
              yyval.defelt = makeDefElem($("snapshot"), makeString($("export")) as any as Node, -1);
            }
            break;
          case 30: // create_slot_legacy_opt: K_NOEXPORT_SNAPSHOT
            {
              yyval.defelt = makeDefElem($("snapshot"), makeString($("nothing")) as any as Node, -1);
            }
            break;
          case 31: // create_slot_legacy_opt: K_USE_SNAPSHOT
            {
              yyval.defelt = makeDefElem($("snapshot"), makeString($("use")) as any as Node, -1);
            }
            break;
          case 32: // create_slot_legacy_opt: K_RESERVE_WAL
            {
              yyval.defelt = makeDefElem($("reserve_wal"), makeBoolean(true) as any as Node, -1);
            }
            break;
          case 33: // create_slot_legacy_opt: K_TWO_PHASE
            {
              yyval.defelt = makeDefElem($("two_phase"), makeBoolean(true) as any as Node, -1);
            }
            break;
          case 34: // drop_replication_slot: K_DROP_REPLICATION_SLOT IDENT
            {
              let cmd: DropReplicationSlotCmd = null;
              cmd = makeNode(DropReplicationSlotCmd, T_DropReplicationSlotCmd);
              cmd.slotname = yyvsp.str;
              cmd.wait = false;
              yyval.node = cmd as any as Node;
            }
            break;
          case 35: // drop_replication_slot: K_DROP_REPLICATION_SLOT IDENT K_WAIT
            {
              let cmd: DropReplicationSlotCmd = null;
              cmd = makeNode(DropReplicationSlotCmd, T_DropReplicationSlotCmd);
              cmd.slotname = YYSTYPE.at(yyvsp, -1).str;
              cmd.wait = true;
              yyval.node = cmd as any as Node;
            }
            break;
          case 36: // alter_replication_slot: K_ALTER_REPLICATION_SLOT IDENT '(' generic_option_list ')'
            {
              let cmd: AlterReplicationSlotCmd = null;
              cmd = makeNode(AlterReplicationSlotCmd, T_AlterReplicationSlotCmd);
              cmd.slotname = YYSTYPE.at(yyvsp, -3).str;
              cmd.options = YYSTYPE.at(yyvsp, -1).list;
              yyval.node = cmd as any as Node;
            }
            break;
          case 37: // start_replication: K_START_REPLICATION opt_slot opt_physical RECPTR opt_timeline
            {
              let cmd: StartReplicationCmd = null;
              cmd = makeNode(StartReplicationCmd, T_StartReplicationCmd);
              cmd.kind = REPLICATION_KIND_PHYSICAL;
              cmd.slotname = YYSTYPE.at(yyvsp, -3).str;
              cmd.startpoint = YYSTYPE.at(yyvsp, -1).recptr;
              cmd.timeline = yyvsp.uintval;
              yyval.node = cmd as any as Node;
            }
            break;
          case 38: // start_logical_replication: K_START_REPLICATION K_SLOT IDENT K_LOGICAL RECPTR plugin_options
            {
              let cmd: StartReplicationCmd = null;
              cmd = makeNode(StartReplicationCmd, T_StartReplicationCmd);
              cmd.kind = REPLICATION_KIND_LOGICAL;
              cmd.slotname = YYSTYPE.at(yyvsp, -3).str;
              cmd.startpoint = YYSTYPE.at(yyvsp, -1).recptr;
              cmd.options = yyvsp.list;
              yyval.node = cmd as any as Node;
            }
            break;
          case 39: // timeline_history: K_TIMELINE_HISTORY UCONST
            {
              let cmd: TimeLineHistoryCmd = null;
              if (yyvsp.uintval <= 0) {
                throw ereport(21, 'repl_gram.y', 320, 'replication_yyparse')(errcode(16801924), errmsg("invalid timeline %u", yyvsp.uintval));
              }
              cmd = makeNode(TimeLineHistoryCmd, T_TimeLineHistoryCmd);
              cmd.timeline = yyvsp.uintval;
              yyval.node = cmd as any as Node;
            }
            break;
          case 40: // upload_manifest: K_UPLOAD_MANIFEST
            {
              const cmd: UploadManifestCmd = makeNode(UploadManifestCmd, T_UploadManifestCmd);
              yyval.node = cmd as any as Node;
            }
            break;
          case 43: // opt_temporary: K_TEMPORARY
            {
              yyval.boolval = true;
            }
            break;
          case 44: // opt_temporary: %empty
            {
              yyval.boolval = false;
            }
            break;
          case 45: // opt_slot: K_SLOT IDENT
            {
              yyval.str = yyvsp.str;
            }
            break;
          case 46: // opt_slot: %empty
            {
              yyval.str = null;
            }
            break;
          case 47: // opt_timeline: K_TIMELINE UCONST
            {
              if (yyvsp.uintval <= 0) {
                throw ereport(21, 'repl_gram.y', 361, 'replication_yyparse')(errcode(16801924), errmsg("invalid timeline %u", yyvsp.uintval));
              }
              yyval.uintval = yyvsp.uintval;
            }
            break;
          case 48: // opt_timeline: %empty
            {
              yyval.uintval = 0;
            }
            break;
          case 49: // plugin_options: '(' plugin_opt_list ')'
            {
              yyval.list = YYSTYPE.at(yyvsp, -1).list;
            }
            break;
          case 50: // plugin_options: %empty
            {
              yyval.list = null;
            }
            break;
          case 51: // plugin_opt_list: plugin_opt_elem
            {
              yyval.list = list_make1_impl(T_List, list_make_ptr_cell(yyvsp.defelt));
            }
            break;
          case 52: // plugin_opt_list: plugin_opt_list ',' plugin_opt_elem
            {
              yyval.list = lappend(YYSTYPE.at(yyvsp, -2).list, yyvsp.defelt);
            }
            break;
          case 53: // plugin_opt_elem: IDENT plugin_opt_arg
            {
              yyval.defelt = makeDefElem(YYSTYPE.at(yyvsp, -1).str, yyvsp.node, -1);
            }
            break;
          case 54: // plugin_opt_arg: SCONST
            {
              yyval.node = makeString(yyvsp.str) as any as Node;
            }
            break;
          case 55: // plugin_opt_arg: %empty
            {
              yyval.node = null;
            }
            break;
          case 56: // generic_option_list: generic_option_list ',' generic_option
            {
              yyval.list = lappend(YYSTYPE.at(yyvsp, -2).list, yyvsp.defelt);
            }
            break;
          case 57: // generic_option_list: generic_option
            {
              yyval.list = list_make1_impl(T_List, list_make_ptr_cell(yyvsp.defelt));
            }
            break;
          case 58: // generic_option: ident_or_keyword
            {
              yyval.defelt = makeDefElem(yyvsp.str, null, -1);
            }
            break;
          case 59: // generic_option: ident_or_keyword IDENT
            {
              yyval.defelt = makeDefElem(YYSTYPE.at(yyvsp, -1).str, makeString(yyvsp.str) as any as Node, -1);
            }
            break;
          case 60: // generic_option: ident_or_keyword SCONST
            {
              yyval.defelt = makeDefElem(YYSTYPE.at(yyvsp, -1).str, makeString(yyvsp.str) as any as Node, -1);
            }
            break;
          case 61: // generic_option: ident_or_keyword UCONST
            {
              yyval.defelt = makeDefElem(YYSTYPE.at(yyvsp, -1).str, makeInteger(yyvsp.uintval | 0) as any as Node, -1);
            }
            break;
          case 62: // ident_or_keyword: IDENT
            {
              yyval.str = yyvsp.str;
            }
            break;
          case 63: // ident_or_keyword: K_BASE_BACKUP
            {
              yyval.str = $("base_backup");
            }
            break;
          case 64: // ident_or_keyword: K_IDENTIFY_SYSTEM
            {
              yyval.str = $("identify_system");
            }
            break;
          case 65: // ident_or_keyword: K_SHOW
            {
              yyval.str = $("show");
            }
            break;
          case 66: // ident_or_keyword: K_START_REPLICATION
            {
              yyval.str = $("start_replication");
            }
            break;
          case 67: // ident_or_keyword: K_CREATE_REPLICATION_SLOT
            {
              yyval.str = $("create_replication_slot");
            }
            break;
          case 68: // ident_or_keyword: K_DROP_REPLICATION_SLOT
            {
              yyval.str = $("drop_replication_slot");
            }
            break;
          case 69: // ident_or_keyword: K_ALTER_REPLICATION_SLOT
            {
              yyval.str = $("alter_replication_slot");
            }
            break;
          case 70: // ident_or_keyword: K_TIMELINE_HISTORY
            {
              yyval.str = $("timeline_history");
            }
            break;
          case 71: // ident_or_keyword: K_WAIT
            {
              yyval.str = $("wait");
            }
            break;
          case 72: // ident_or_keyword: K_TIMELINE
            {
              yyval.str = $("timeline");
            }
            break;
          case 73: // ident_or_keyword: K_PHYSICAL
            {
              yyval.str = $("physical");
            }
            break;
          case 74: // ident_or_keyword: K_LOGICAL
            {
              yyval.str = $("logical");
            }
            break;
          case 75: // ident_or_keyword: K_SLOT
            {
              yyval.str = $("slot");
            }
            break;
          case 76: // ident_or_keyword: K_RESERVE_WAL
            {
              yyval.str = $("reserve_wal");
            }
            break;
          case 77: // ident_or_keyword: K_TEMPORARY
            {
              yyval.str = $("temporary");
            }
            break;
          case 78: // ident_or_keyword: K_TWO_PHASE
            {
              yyval.str = $("two_phase");
            }
            break;
          case 79: // ident_or_keyword: K_EXPORT_SNAPSHOT
            {
              yyval.str = $("export_snapshot");
            }
            break;
          case 80: // ident_or_keyword: K_NOEXPORT_SNAPSHOT
            {
              yyval.str = $("noexport_snapshot");
            }
            break;
          case 81: // ident_or_keyword: K_USE_SNAPSHOT
            {
              yyval.str = $("use_snapshot");
            }
            break;
          case 82: // ident_or_keyword: K_UPLOAD_MANIFEST
            {
              yyval.str = $("upload_manifest");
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
          const yyi: number = yypgoto.$m.i8[yypgoto.$o + yylhs] + yyssp$.i8[yyssp];
          yystate = 0 <= yyi && yyi <= YYLAST && yycheck.$m.i8[yycheck.$o + yyi] === yyssp$.i8[yyssp] ? yytable.$m.i8[yytable.$o + yyi] : yydefgoto.$m.i8[yydefgoto.$o + yylhs];
        }
        { $pc = 1; continue jump; }
      case 6: // yyerrlab
        // --------------------------------------.
        // | yyerrlab -- here on detecting error.  |
        // `--------------------------------------
        // Make sure we have latest lookahead translation.  See comments at
        // user semantic actions for why this is necessary.
        yytoken = (yychar === YYEMPTY ? YYSYMBOL_YYEMPTY : 0 <= yychar && yychar <= 282 ? yytranslate.$m.i8[yytranslate.$o + yychar] >>> 0 | 0 : YYSYMBOL_YYUNDEF) >>> 0;
        // If not already recovering from an error, report this error.
        if (yyerrstatus === 0) {
          ++replication_yynerrs;
          replication_yyerror(replication_parse_result_p, yyscanner, $("syntax error"));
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
            yydestruct($("Error: discarding"), yytoken, yylval, replication_parse_result_p, yyscanner);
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
        ++replication_yynerrs;
        // Do not reclaim the symbols of the rule whose action triggered
        // this YYERROR.
        yyvsp = YYSTYPE.at(yyvsp, -yylen), yyssp -= yylen;
        yylen = 0;
        yystate = yyssp$.i8[yyssp];
        { $pc = 8; continue jump; }
      case 8: // yyerrlab1
        // -------------------------------------------------------------.
        // | yyerrlab1 -- common code for both syntax error and YYERROR.  |
        // `-------------------------------------------------------------
        yyerrstatus = 3; // Each real token shifted decrements this.
        // Pop stack until we find a state that shifts the error token.
        for (;;) {
          yyn = yypact.$m.i8[yypact.$o + yystate];
          if (yyn !== -36) {
            yyn = yyn + YYSYMBOL_YYerror;
            if (0 <= yyn && yyn <= YYLAST && yycheck.$m.i8[yycheck.$o + yyn] === YYSYMBOL_YYerror) {
              yyn = yytable.$m.i8[yytable.$o + yyn];
              if (0 < yyn) {
                break;
              }
            }
          }
          // Pop the current state because it cannot handle the error token.
          if (samePtr(ptrTo(yyssp$, yyssp), yyss)) {
            { $pc = 10; continue jump; }
          }
          yydestruct($("Error: popping"), yystos.$m.i8[yystos.$o + yystate] >>> 0, yyvsp, replication_parse_result_p, yyscanner);
          yyvsp = YYSTYPE.at(yyvsp, -1), yyssp -= 1;
          yystate = yyssp$.i8[yyssp];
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
        replication_yyerror(replication_parse_result_p, yyscanner, $("memory exhausted"));
        yyresult = 2;
        { $pc = 12; continue jump; }
      case 12: // yyreturnlab
        // ----------------------------------------------------------.
        // | yyreturnlab -- parsing is finished, clean up and return.  |
        // `----------------------------------------------------------
        if (yychar !== YYEMPTY) {
          // Make sure we have latest lookahead translation.  See comments at
          // user semantic actions for why this is necessary.
          yytoken = (0 <= yychar && yychar <= 282 ? yytranslate.$m.i8[yytranslate.$o + yychar] >>> 0 | 0 : YYSYMBOL_YYUNDEF) >>> 0;
          yydestruct($("Cleanup: discarding lookahead"), yytoken, yylval, replication_parse_result_p, yyscanner);
        }
        // Do not reclaim the symbols of the rule whose action triggered
        // this YYABORT or YYACCEPT.
        yyvsp = YYSTYPE.at(yyvsp, -yylen), yyssp -= yylen;
        while (!samePtr(ptrTo(yyssp$, yyssp), yyss)) {
          yydestruct($("Cleanup: popping"), yystos.$m.i8[yystos.$o + yyssp$.i8[yyssp]] >>> 0, yyvsp, replication_parse_result_p, yyscanner);
          yyvsp = YYSTYPE.at(yyvsp, -1), yyssp -= 1;
        }
        if (!samePtr(yyss, yyssa)) {
          pfree(yyss);
        }
        return yyresult;
    }
  }
}

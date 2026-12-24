// A Bison parser, made by GNU Bison 3.8.2.
import { CreateTupleDesc } from '../access/common/tupdesc.ts';
import { boot_yyerror, boot_yylex } from './bootscanner.ts';
import { DefineAttr, InsertOneNull, InsertOneTuple, InsertOneValue, attrtypes, boot_openrel, boot_reldesc, build_indices, closerel, numattr, set_boot_reldesc, set_numattr } from './bootstrap.ts';
import { heap_create, heap_create_with_catalog } from '../catalog/heap.ts';
import { RangeVarGetRelidExtended } from '../catalog/namespace.ts';
import { BootstrapToastTable } from '../catalog/toasting.ts';
import { DefineIndex } from '../commands/indexcmds.ts';
import { lappend, list_make1_impl } from '../nodes/list.ts';
import { makeRangeVar } from '../nodes/makefuncs.ts';
import { makeString } from '../nodes/value.ts';
import { CurTransactionContext, MemoryContextReset, pstrdup } from '../utils/mmgr/mcxt.ts';
import { YYEMPTY, YYEOF, YYSTYPE, YYUNDEF, YYerror } from '../../include/bootstrap/bootparse.ts';
import { BOOTCOL_NULL_AUTO, BOOTCOL_NULL_FORCE_NOT_NULL, BOOTCOL_NULL_FORCE_NULL, MAXATTR } from '../../include/bootstrap/bootstrap.ts';
import { InvalidSubTransactionId } from '../../include/c.ts';
import { RVR_MISSING_OK } from '../../include/catalog/namespace.ts';
import { HEAP_TABLE_AM_OID } from '../../include/catalog/pg_am_d.ts';
import { BOOTSTRAP_SUPERUSERID } from '../../include/catalog/pg_authid_d.ts';
import { RELKIND_RELATION, RELPERSISTENCE_PERMANENT } from '../../include/catalog/pg_class_d.ts';
import { PG_CATALOG_NAMESPACE } from '../../include/catalog/pg_namespace_d.ts';
import { GLOBALTABLESPACE_OID } from '../../include/catalog/pg_tablespace_d.ts';
import { InvalidRelFileNumber } from '../../include/common/relpath.ts';
import { T_IndexElem, T_IndexStmt, T_List } from '../../include/nodes/nodes.ts';
import { IndexElem, IndexStmt, SORTBY_DEFAULT, SORTBY_NULLS_DEFAULT } from '../../include/nodes/parsenodes.ts';
import { list_make_ptr_cell } from '../../include/nodes/pg_list.inline.ts';
import { ONCOMMIT_NOOP } from '../../include/nodes/primnodes.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, allocArray, allocObjs, byteArray, copyAs, elemAt, firstOf, makeNode, memOf, memcpy, newBytes, offOf, ptrTo, samePtr, toInt8 } from '../../runtime/c.ts';
import { elog } from '../../runtime/error.ts';
import { isatty } from '../../runtime/io.ts';
import { strtoul } from '../../runtime/libc.ts';
import { AllocSetContextCreateInternal, palloc, pfree } from '../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import { fflush, pg_printf, stdout } from '../../runtime/stdio.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { MultiXactId, TransactionId } from '../../include/c.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';

export const YYINITDEPTH = 200;
export const YYMAXDEPTH = 10000;
export const YYFINAL = 46;
export const YYLAST = 169;
export const YYNTOKENS = 28;

/** Symbol kind. */

export const YYSYMBOL_YYEMPTY: number = -2;
export const YYSYMBOL_YYEOF: number = 0;
export const YYSYMBOL_YYerror: number = 1;
export const YYSYMBOL_YYUNDEF: number = 2;
export const YYSYMBOL_ID: number = 3;
export const YYSYMBOL_COMMA: number = 4;
export const YYSYMBOL_EQUALS: number = 5;
export const YYSYMBOL_LPAREN: number = 6;
export const YYSYMBOL_RPAREN: number = 7;
export const YYSYMBOL_NULLVAL: number = 8;
export const YYSYMBOL_OPEN: number = 9;
export const YYSYMBOL_XCLOSE: number = 10;
export const YYSYMBOL_XCREATE: number = 11;
export const YYSYMBOL_INSERT_TUPLE: number = 12;
export const YYSYMBOL_XDECLARE: number = 13;
export const YYSYMBOL_INDEX: number = 14;
export const YYSYMBOL_ON: number = 15;
export const YYSYMBOL_USING: number = 16;
export const YYSYMBOL_XBUILD: number = 17;
export const YYSYMBOL_INDICES: number = 18;
export const YYSYMBOL_UNIQUE: number = 19;
export const YYSYMBOL_XTOAST: number = 20;
export const YYSYMBOL_OBJ_ID: number = 21;
export const YYSYMBOL_XBOOTSTRAP: number = 22;
export const YYSYMBOL_XSHARED_RELATION: number = 23;
export const YYSYMBOL_XROWTYPE_OID: number = 24;
export const YYSYMBOL_XFORCE: number = 25;
export const YYSYMBOL_XNOT: number = 26;
export const YYSYMBOL_XNULL: number = 27;
export const YYSYMBOL_YYACCEPT: number = 28;
export const YYSYMBOL_TopLevel: number = 29;
export const YYSYMBOL_Boot_Queries: number = 30;
export const YYSYMBOL_Boot_Query: number = 31;
export const YYSYMBOL_Boot_OpenStmt: number = 32;
export const YYSYMBOL_Boot_CloseStmt: number = 33;
export const YYSYMBOL_Boot_CreateStmt: number = 34;
export const YYSYMBOL_35_1: number = 35;
export const YYSYMBOL_36_2: number = 36;
export const YYSYMBOL_Boot_InsertStmt: number = 37;
export const YYSYMBOL_38_3: number = 38;
export const YYSYMBOL_Boot_DeclareIndexStmt: number = 39;
export const YYSYMBOL_Boot_DeclareUniqueIndexStmt: number = 40;
export const YYSYMBOL_Boot_DeclareToastStmt: number = 41;
export const YYSYMBOL_Boot_BuildIndsStmt: number = 42;
export const YYSYMBOL_boot_index_params: number = 43;
export const YYSYMBOL_boot_index_param: number = 44;
export const YYSYMBOL_optbootstrap: number = 45;
export const YYSYMBOL_optsharedrelation: number = 46;
export const YYSYMBOL_optrowtypeoid: number = 47;
export const YYSYMBOL_boot_column_list: number = 48;
export const YYSYMBOL_boot_column_def: number = 49;
export const YYSYMBOL_boot_column_nullness: number = 50;
export const YYSYMBOL_oidspec: number = 51;
export const YYSYMBOL_boot_column_val_list: number = 52;
export const YYSYMBOL_boot_column_val: number = 53;
export const YYSYMBOL_boot_ident: number = 54;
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
// bootparse.y
//   yacc grammar for the "bootstrap" mode (BKI file format)
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/bootstrap/bootparse.y
// Bison doesn't allocate anything that needs to live across parser calls,
// so we can easily have it use palloc instead of malloc.  This prevents
// memory leaks if we error out during parsing.
export let per_line_ctx: MemoryContextData = null;
export function set_per_line_ctx(v: MemoryContextData): MemoryContextData { return (per_line_ctx = v); }

export function do_start(): void {
  // First time through, create the per-line working context
  if (per_line_ctx === null) {
    per_line_ctx = AllocSetContextCreateInternal(CurTransactionContext, $("bootstrap per-line processing"), 0, 8192, 8388608);
  }
  MemoryContextSwitchTo(per_line_ctx);
}

export function do_end(): void {
  // Reclaim memory allocated while processing this line
  MemoryContextSwitchTo(CurTransactionContext);
  MemoryContextReset(per_line_ctx);
  CHECK_FOR_INTERRUPTS(); // allow SIGINT to kill bootstrap run
  if (isatty(0)) {
    pg_printf("bootstrap> ");
    fflush(stdout);
  }
}

export let num_columns_read: number = 0;
export function set_num_columns_read(v: number): number { return (num_columns_read = v); }

// Symbol kind.
// "end of file"
// error
// "invalid token"
// ID
// COMMA
// EQUALS
// LPAREN
// RPAREN
// NULLVAL
// OPEN
// XCLOSE
// XCREATE
// INSERT_TUPLE
// XDECLARE
// INDEX
// ON
// USING
// XBUILD
// INDICES
// UNIQUE
// XTOAST
// OBJ_ID
// XBOOTSTRAP
// XSHARED_RELATION
// XROWTYPE_OID
// XFORCE
// XNOT
// XNULL
// $accept
// TopLevel
// Boot_Queries
// Boot_Query
// Boot_OpenStmt
// Boot_CloseStmt
// Boot_CreateStmt
// $@1
// $@2
// Boot_InsertStmt
// $@3
// Boot_DeclareIndexStmt
// Boot_DeclareUniqueIndexStmt
// Boot_DeclareToastStmt
// Boot_BuildIndsStmt
// boot_index_params
// boot_index_param
// optbootstrap
// optsharedrelation
// optrowtypeoid
// boot_column_list
// boot_column_def
// boot_column_nullness
// oidspec
// boot_column_val_list
// boot_column_val
// boot_ident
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
export const yytranslate: Ptr = byteArray([0, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27], 283);

// Accessing symbol of state STATE.
// YYPACT[STATE-NUM] -- Index in YYTABLE of the portion describing
// STATE-NUM.
export const yypact: Arr<number> = new Int16Array([-4, 142, 142, 142, -53, 2, -14, 25, -4, -53, -53, -53, -53, -53, -53, -53, -53, -53, -53, -53, -53, -53, -53, -53, -53, -53, -53, -53, -53, -53, -53, -53, -53, -53, -53, -53, -53, -53, -53, -53, 142, 20, 142, 13, 142, -53, -53, -53, 6, -53, 117, 142, 142, 142, -53, 8, -53, 92, -53, -53, 14, 142, 17, -53, 9, 117, -53, -53, 142, 19, 142, 142, 29, -53, 21, 142, -53, -53, -53, 142, 22, 142, 30, 142, 35, -53, 37, 142, 34, 142, 36, 142, 10, -53, 142, 142, -53, -53, 23, 142, -53, -53, 11, -3, -53, -53, -53, 18, -53, -53]);

// YYDEFACT[STATE-NUM] -- Default reduction number in state STATE-NUM.
// Performed when YYTABLE does not specify something else to do.  Zero
// means the default is an error.
export const yydefact: Ptr = byteArray([3, 0, 0, 0, 19, 0, 0, 0, 2, 4, 6, 7, 8, 9, 10, 11, 12, 13, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 14, 15, 0, 0, 0, 0, 0, 24, 1, 5, 29, 40, 0, 0, 0, 0, 28, 31, 45, 0, 41, 44, 0, 0, 0, 30, 33, 0, 20, 42, 0, 0, 0, 0, 0, 43, 0, 0, 23, 32, 16, 0, 0, 0, 0, 0, 17, 34, 0, 0, 0, 0, 0, 0, 0, 26, 0, 0, 35, 18, 39, 0, 21, 27, 0, 0, 36, 25, 22, 0, 38, 37], 110);

// YYPGOTO[NTERM-NUM].
export const yypgoto: Ptr = byteArray([-53, -53, -53, 38, -53, -53, -53, -53, -53, -53, -53, -53, -53, -53, -53, -51, -52, -53, -53, -53, -53, -39, -53, -41, -53, -46, -1], 27);

// YYDEFGOTO[NTERM-NUM].
export const yydefgoto: Ptr = byteArray([0, 7, 8, 9, 10, 11, 12, 81, 90, 13, 41, 14, 15, 16, 17, 92, 93, 55, 64, 72, 84, 85, 104, 48, 57, 58, 49], 27);

// YYTABLE[YYPACT[STATE-NUM]] -- What to do in state STATE-NUM.  If
// positive, shift that token.  If negative, reduce the rule whose
// number is the opposite.  If YYTABLE_NINF, syntax error.
export const yytable: Ptr = byteArray([38, 39, 40, 53, 45, 1, 2, 3, 4, 5, 60, 67, 62, 6, 99, 99, 42, 100, 106, 73, 69, 43, 44, 107, 108, 46, 50, 52, 54, 68, 77, 63, 70, 71, 75, 78, 87, 79, 83, 89, 95, 51, 91, 97, 102, 109, 47, 105, 103, 59, 96, 61, 0, 0, 0, 0, 59, 0, 0, 0, 0, 0, 0, 0, 59, 0, 0, 74, 0, 76, 0, 0, 0, 0, 80, 0, 0, 0, 82, 0, 86, 0, 88, 0, 0, 0, 94, 0, 86, 0, 98, 0, 0, 101, 94, 18, 65, 0, 94, 66, 56, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 18, 0, 0, 0, 0, 56, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 18, 0, 0, 0, 0, 0, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37], 170);
export const yycheck: Ptr = byteArray([1, 2, 3, 44, 18, 9, 10, 11, 12, 13, 51, 57, 53, 17, 4, 4, 14, 7, 7, 65, 61, 19, 20, 26, 27, 0, 6, 14, 22, 15, 71, 23, 15, 24, 15, 6, 6, 16, 16, 4, 6, 42, 5, 7, 95, 27, 8, 99, 25, 50, 89, 52, -1, -1, -1, -1, 57, -1, -1, -1, -1, -1, -1, -1, 65, -1, -1, 68, -1, 70, -1, -1, -1, -1, 75, -1, -1, -1, 79, -1, 81, -1, 83, -1, -1, -1, 87, -1, 89, -1, 91, -1, -1, 94, 95, 3, 4, -1, 99, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 3, -1, -1, -1, -1, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 3, -1, -1, -1, -1, -1, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27], 170);

// YYSTOS[STATE-NUM] -- The symbol kind of the accessing symbol of
// state STATE-NUM.
export const yystos: Ptr = byteArray([0, 9, 10, 11, 12, 13, 17, 29, 30, 31, 32, 33, 34, 37, 39, 40, 41, 42, 3, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 54, 54, 54, 38, 14, 19, 20, 18, 0, 31, 51, 54, 6, 54, 14, 51, 22, 45, 8, 52, 53, 54, 51, 54, 51, 23, 46, 4, 7, 53, 15, 51, 15, 24, 47, 53, 54, 15, 54, 51, 6, 16, 54, 35, 54, 16, 48, 49, 54, 6, 54, 4, 36, 5, 43, 44, 54, 6, 49, 7, 54, 4, 7, 54, 43, 25, 50, 44, 7, 26, 27, 27], 110);

// YYR1[RULE-NUM] -- Symbol kind of the left-hand side of rule RULE-NUM.
export const yyr1: Ptr = byteArray([0, 28, 29, 29, 30, 30, 31, 31, 31, 31, 31, 31, 31, 31, 32, 33, 35, 36, 34, 38, 37, 39, 40, 41, 42, 43, 43, 44, 45, 45, 46, 46, 47, 47, 48, 48, 49, 50, 50, 50, 51, 52, 52, 52, 53, 53, 54, 54, 54, 54, 54, 54, 54, 54, 54, 54, 54, 54, 54, 54, 54, 54, 54, 54, 54, 54], 66);

// YYR2[RULE-NUM] -- Number of symbols on the right-hand side of rule RULE-NUM.
export const yyr2: Ptr = byteArray([0, 2, 1, 0, 1, 2, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 0, 0, 11, 0, 5, 11, 12, 6, 2, 3, 1, 2, 1, 0, 1, 0, 2, 0, 1, 3, 4, 3, 2, 0, 1, 1, 2, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1], 66);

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
export function yydestruct(yymsg: Ptr, yykind: number, yyvaluep: YYSTYPE, yyscanner: any): void {
  if (yymsg === null) {
    yymsg = $("Deleting");
  }
}

/**
 * ----------.
 * | yyparse.  |
 * `----------
 */
let boot_yyparse$yyval_default: YYSTYPE = new YYSTYPE();

export function boot_yyparse(yyscanner: any): number {
  let $tmp: Ptr;
  let yychar: number = 0;
  let yylval: YYSTYPE;
  let boot_yynerrs: number = 0;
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
        yylval = boot_yyparse$yyval_default.$clone();
        // Number of syntax errors so far.
        boot_yynerrs = 0;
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
        yyn = yypact[yystate];
        if (yyn === -53) {
          { $pc = 4; continue jump; }
        }
        // Not known => get a lookahead token if don't already have one.
        // YYCHAR is either empty, or end-of-input, or a valid lookahead.
        if (yychar === YYEMPTY) {
          yychar = boot_yylex(yylval, yyscanner);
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
          case 14: // Boot_OpenStmt: OPEN boot_ident
            {
              do_start();
              boot_openrel(yyvsp.str);
              do_end(); // suppress compiler warning
            }
            break;
          case 15: // Boot_CloseStmt: XCLOSE boot_ident
            {
              do_start();
              closerel(yyvsp.str);
              do_end();
            }
            break;
          case 16: // $@1: %empty
            {
              do_start();
              set_numattr(0);
              elog(11, 'bootparse.y', 162, 'boot_yyparse')?.("creating%s%s relation %s %u", YYSTYPE.at(yyvsp, -3).ival ? $(" bootstrap") : $(""), YYSTYPE.at(yyvsp, -2).ival ? $(" shared") : $(""), YYSTYPE.at(yyvsp, -5).str, YYSTYPE.at(yyvsp, -4).oidval);
            }
            break;
          case 17: // $@2: %empty
            {
              do_end();
            }
            break;
          case 18: /* Boot_CreateStmt: XCREATE boot_ident oidspec optbootstrap optsharedrelation optrowtypeoid LPAREN $@1 boot_column_list $@2 RPAREN */
            {
              let tupdesc: TupleDescData = null;
              let shared_relation: boolean = false;
              let mapped_relation: boolean = false;
              do_start();
              tupdesc = CreateTupleDesc(numattr, attrtypes);
              shared_relation = YYSTYPE.at(yyvsp, -6).ival !== 0;
              // The catalogs that use the relation mapper are the
              // bootstrap catalogs plus the shared catalogs.  If this
              // ever gets more complicated, we should invent a BKI
              // keyword to mark the mapped catalogs, but for now a
              // quick hack seems the most appropriate thing.  Note in
              // particular that all "nailed" heap rels (see formrdesc
              // in relcache.c) must be mapped.
              mapped_relation = YYSTYPE.at(yyvsp, -7).ival !== 0 || shared_relation;
              if (YYSTYPE.at(yyvsp, -7).ival) {
                const relfrozenxid = [0];
                const relminmxid = [0];
                if (boot_reldesc) {
                  elog(11, 'bootparse.y', 202, 'boot_yyparse')?.("create bootstrap: warning, open relation exists, closing first");
                  closerel(null);
                }
                set_boot_reldesc(heap_create(YYSTYPE.at(yyvsp, -9).str, PG_CATALOG_NAMESPACE, (shared_relation ? GLOBALTABLESPACE_OID : 0) >>> 0, YYSTYPE.at(yyvsp, -8).oidval, InvalidOid, HEAP_TABLE_AM_OID, tupdesc, RELKIND_RELATION, RELPERSISTENCE_PERMANENT, shared_relation, mapped_relation, true, relfrozenxid, relminmxid, true));
                elog(11, 'bootparse.y', 221, 'boot_yyparse')?.("bootstrap relation created");
              } else {
                let id: Oid = 0;
                id = heap_create_with_catalog(YYSTYPE.at(yyvsp, -9).str, PG_CATALOG_NAMESPACE, (shared_relation ? GLOBALTABLESPACE_OID : 0) >>> 0, YYSTYPE.at(yyvsp, -8).oidval, YYSTYPE.at(yyvsp, -5).oidval, InvalidOid, BOOTSTRAP_SUPERUSERID, HEAP_TABLE_AM_OID, tupdesc, null, RELKIND_RELATION, RELPERSISTENCE_PERMANENT, shared_relation, mapped_relation, ONCOMMIT_NOOP, 0, false, true, false, InvalidOid, null);
                elog(11, 'bootparse.y', 248, 'boot_yyparse')?.("relation created with OID %u", id);
              }
              do_end();
            }
            break;
          case 19: // $@3: %empty
            {
              do_start();
              elog(11, 'bootparse.y', 258, 'boot_yyparse')?.("inserting row");
              num_columns_read = 0;
            }
            break;
          case 20: // Boot_InsertStmt: INSERT_TUPLE $@3 LPAREN boot_column_val_list RPAREN
            {
              if (num_columns_read !== numattr) {
                throw elog(21, 'bootparse.y', 264, 'boot_yyparse')("incorrect number of columns in row (expected %d, got %d)", numattr, num_columns_read);
              }
              if (boot_reldesc === null) {
                throw elog(22, 'bootparse.y', 267, 'boot_yyparse')("relation not open");
              }
              InsertOneTuple();
              do_end();
            }
            break;
          case 21: /* Boot_DeclareIndexStmt: XDECLARE INDEX boot_ident oidspec ON boot_ident USING boot_ident LPAREN boot_index_params RPAREN */
            {
              const stmt: IndexStmt = makeNode(IndexStmt, T_IndexStmt);
              let relationId: Oid = 0;
              elog(11, 'bootparse.y', 279, 'boot_yyparse')?.("creating index \"%s\"", YYSTYPE.at(yyvsp, -8).str);
              do_start();
              stmt.idxname = YYSTYPE.at(yyvsp, -8).str;
              stmt.relation = makeRangeVar(null, YYSTYPE.at(yyvsp, -5).str, -1);
              stmt.accessMethod = YYSTYPE.at(yyvsp, -3).str;
              stmt.tableSpace = null;
              stmt.indexParams = YYSTYPE.at(yyvsp, -1).list;
              stmt.indexIncludingParams = null;
              stmt.options = null;
              stmt.whereClause = null;
              stmt.excludeOpNames = null;
              stmt.idxcomment = null;
              stmt.indexOid = InvalidOid;
              stmt.oldNumber = InvalidRelFileNumber;
              stmt.oldCreateSubid = InvalidSubTransactionId;
              stmt.oldFirstRelfilelocatorSubid = InvalidSubTransactionId;
              stmt.unique = false;
              stmt.primary = false;
              stmt.isconstraint = false;
              stmt.deferrable = false;
              stmt.initdeferred = false;
              stmt.transformed = false;
              stmt.concurrent = false;
              stmt.if_not_exists = false;
              stmt.reset_default_tblspc = false;
              // locks and races need not concern us in bootstrap mode
              relationId = RangeVarGetRelidExtended(stmt.relation, 0, 0, null, null);
              DefineIndex(null, relationId, stmt, YYSTYPE.at(yyvsp, -7).oidval, InvalidOid, InvalidOid, -1, false, false, false, true, false);
              // skip_build
              do_end();
            }
            break;
          case 22: /* Boot_DeclareUniqueIndexStmt: XDECLARE UNIQUE INDEX boot_ident oidspec ON boot_ident USING boot_ident LPAREN boot_index_params RPAREN */
            {
              const stmt: IndexStmt = makeNode(IndexStmt, T_IndexStmt);
              let relationId: Oid = 0;
              elog(11, 'bootparse.y', 333, 'boot_yyparse')?.("creating unique index \"%s\"", YYSTYPE.at(yyvsp, -8).str);
              do_start();
              stmt.idxname = YYSTYPE.at(yyvsp, -8).str;
              stmt.relation = makeRangeVar(null, YYSTYPE.at(yyvsp, -5).str, -1);
              stmt.accessMethod = YYSTYPE.at(yyvsp, -3).str;
              stmt.tableSpace = null;
              stmt.indexParams = YYSTYPE.at(yyvsp, -1).list;
              stmt.indexIncludingParams = null;
              stmt.options = null;
              stmt.whereClause = null;
              stmt.excludeOpNames = null;
              stmt.idxcomment = null;
              stmt.indexOid = InvalidOid;
              stmt.oldNumber = InvalidRelFileNumber;
              stmt.oldCreateSubid = InvalidSubTransactionId;
              stmt.oldFirstRelfilelocatorSubid = InvalidSubTransactionId;
              stmt.unique = true;
              stmt.primary = false;
              stmt.isconstraint = false;
              stmt.deferrable = false;
              stmt.initdeferred = false;
              stmt.transformed = false;
              stmt.concurrent = false;
              stmt.if_not_exists = false;
              stmt.reset_default_tblspc = false;
              // locks and races need not concern us in bootstrap mode
              relationId = RangeVarGetRelidExtended(stmt.relation, 0, 0, null, null);
              DefineIndex(null, relationId, stmt, YYSTYPE.at(yyvsp, -7).oidval, InvalidOid, InvalidOid, -1, false, false, false, true, false);
              // skip_build
              do_end();
            }
            break;
          case 23: // Boot_DeclareToastStmt: XDECLARE XTOAST oidspec oidspec ON boot_ident
            {
              elog(11, 'bootparse.y', 384, 'boot_yyparse')?.("creating toast table for table \"%s\"", yyvsp.str);
              do_start();
              BootstrapToastTable(yyvsp.str, YYSTYPE.at(yyvsp, -3).oidval, YYSTYPE.at(yyvsp, -2).oidval);
              do_end();
            }
            break;
          case 24: // Boot_BuildIndsStmt: XBUILD INDICES
            {
              do_start();
              build_indices();
              do_end();
            }
            break;
          case 25: // boot_index_params: boot_index_params COMMA boot_index_param
            {
              yyval.list = lappend(YYSTYPE.at(yyvsp, -2).list, yyvsp.ielem);
            }
            break;
          case 26: // boot_index_params: boot_index_param
            {
              yyval.list = list_make1_impl(T_List, list_make_ptr_cell(yyvsp.ielem));
            }
            break;
          case 27: // boot_index_param: boot_ident boot_ident
            {
              const n: IndexElem = makeNode(IndexElem, T_IndexElem);
              n.name = YYSTYPE.at(yyvsp, -1).str;
              n.expr = null;
              n.indexcolname = null;
              n.collation = null;
              n.opclass = list_make1_impl(T_List, list_make_ptr_cell(makeString(yyvsp.str)));
              n.ordering = SORTBY_DEFAULT;
              n.nulls_ordering = SORTBY_NULLS_DEFAULT;
              n.location = -1;
              yyval.ielem = n;
            }
            break;
          case 28: // optbootstrap: XBOOTSTRAP
            {
              yyval.ival = 1;
            }
            break;
          case 29: // optbootstrap: %empty
            {
              yyval.ival = 0;
            }
            break;
          case 30: // optsharedrelation: XSHARED_RELATION
            {
              yyval.ival = 1;
            }
            break;
          case 31: // optsharedrelation: %empty
            {
              yyval.ival = 0;
            }
            break;
          case 32: // optrowtypeoid: XROWTYPE_OID oidspec
            {
              yyval.oidval = yyvsp.oidval;
            }
            break;
          case 33: // optrowtypeoid: %empty
            {
              yyval.oidval = InvalidOid;
            }
            break;
          case 36: // boot_column_def: boot_ident EQUALS boot_ident boot_column_nullness
            {
              if (set_numattr(numattr + 1) > MAXATTR) {
                throw elog(22, 'bootparse.y', 449, 'boot_yyparse')("too many columns");
              }
              DefineAttr(YYSTYPE.at(yyvsp, -3).str, YYSTYPE.at(yyvsp, -1).str, numattr - 1, yyvsp.ival);
            }
            break;
          case 37: // boot_column_nullness: XFORCE XNOT XNULL
            {
              yyval.ival = BOOTCOL_NULL_FORCE_NOT_NULL;
            }
            break;
          case 38: // boot_column_nullness: XFORCE XNULL
            {
              yyval.ival = BOOTCOL_NULL_FORCE_NULL;
            }
            break;
          case 39: // boot_column_nullness: %empty
            {
              yyval.ival = BOOTCOL_NULL_AUTO;
            }
            break;
          case 40: // oidspec: boot_ident
            {
              yyval.oidval = strtoul(yyvsp.str, null, 10) >>> 0;
            }
            break;
          case 44: // boot_column_val: boot_ident
            {
              InsertOneValue(yyvsp.str, num_columns_read++);
            }
            break;
          case 45: // boot_column_val: NULLVAL
            {
              InsertOneNull(num_columns_read++);
            }
            break;
          case 46: // boot_ident: ID
            {
              yyval.str = yyvsp.str;
            }
            break;
          case 47: // boot_ident: OPEN
            {
              yyval.str = pstrdup(yyvsp.kw);
            }
            break;
          case 48: // boot_ident: XCLOSE
            {
              yyval.str = pstrdup(yyvsp.kw);
            }
            break;
          case 49: // boot_ident: XCREATE
            {
              yyval.str = pstrdup(yyvsp.kw);
            }
            break;
          case 50: // boot_ident: INSERT_TUPLE
            {
              yyval.str = pstrdup(yyvsp.kw);
            }
            break;
          case 51: // boot_ident: XDECLARE
            {
              yyval.str = pstrdup(yyvsp.kw);
            }
            break;
          case 52: // boot_ident: INDEX
            {
              yyval.str = pstrdup(yyvsp.kw);
            }
            break;
          case 53: // boot_ident: ON
            {
              yyval.str = pstrdup(yyvsp.kw);
            }
            break;
          case 54: // boot_ident: USING
            {
              yyval.str = pstrdup(yyvsp.kw);
            }
            break;
          case 55: // boot_ident: XBUILD
            {
              yyval.str = pstrdup(yyvsp.kw);
            }
            break;
          case 56: // boot_ident: INDICES
            {
              yyval.str = pstrdup(yyvsp.kw);
            }
            break;
          case 57: // boot_ident: UNIQUE
            {
              yyval.str = pstrdup(yyvsp.kw);
            }
            break;
          case 58: // boot_ident: XTOAST
            {
              yyval.str = pstrdup(yyvsp.kw);
            }
            break;
          case 59: // boot_ident: OBJ_ID
            {
              yyval.str = pstrdup(yyvsp.kw);
            }
            break;
          case 60: // boot_ident: XBOOTSTRAP
            {
              yyval.str = pstrdup(yyvsp.kw);
            }
            break;
          case 61: // boot_ident: XSHARED_RELATION
            {
              yyval.str = pstrdup(yyvsp.kw);
            }
            break;
          case 62: // boot_ident: XROWTYPE_OID
            {
              yyval.str = pstrdup(yyvsp.kw);
            }
            break;
          case 63: // boot_ident: XFORCE
            {
              yyval.str = pstrdup(yyvsp.kw);
            }
            break;
          case 64: // boot_ident: XNOT
            {
              yyval.str = pstrdup(yyvsp.kw);
            }
            break;
          case 65: // boot_ident: XNULL
            {
              yyval.str = pstrdup(yyvsp.kw);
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
          ++boot_yynerrs;
          boot_yyerror(yyscanner, $("syntax error"));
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
            yydestruct($("Error: discarding"), yytoken, yylval, yyscanner);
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
        ++boot_yynerrs;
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
          yyn = yypact[yystate];
          if (yyn !== -53) {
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
          yydestruct($("Error: popping"), yystos.$m.i8[yystos.$o + yystate] >>> 0, yyvsp, yyscanner);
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
        boot_yyerror(yyscanner, $("memory exhausted"));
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
          yydestruct($("Cleanup: discarding lookahead"), yytoken, yylval, yyscanner);
        }
        // Do not reclaim the symbols of the rule whose action triggered
        // this YYABORT or YYACCEPT.
        yyvsp = YYSTYPE.at(yyvsp, -yylen), yyssp -= yylen;
        while (!samePtr(ptrTo(yyssp$, yyssp), yyss)) {
          yydestruct($("Cleanup: popping"), yystos.$m.i8[yystos.$o + yyssp$.i8[yyssp]] >>> 0, yyvsp, yyscanner);
          yyvsp = YYSTYPE.at(yyvsp, -1), yyssp -= 1;
        }
        if (!samePtr(yyss, yyssa)) {
          pfree(yyss);
        }
        return yyresult;
    }
  }
}

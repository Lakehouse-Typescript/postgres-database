// A Bison parser, made by GNU Bison 3.8.2.
import { lappend, list_make1_impl } from '../nodes/list.ts';
import { syncrep_yyerror, syncrep_yylex } from './syncrep_scanner.ts';
import { T_List } from '../../include/nodes/nodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_make_ptr_cell } from '../../include/nodes/pg_list.inline.ts';
import { SYNC_REP_PRIORITY, SYNC_REP_QUORUM, SyncRepConfigData } from '../../include/replication/syncrep.ts';
import { YYEMPTY, YYEOF, YYSTYPE, YYUNDEF, YYerror } from '../../include/replication/syncrep_gram.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, allocArray, allocObjs, allocSome, byteArray, copyAs, elemAt, firstOf, memOf, memcpy, newBytes, offOf, ptrTo, samePtr, toInt8 } from '../../runtime/c.ts';
import { atoi, strcpy, strlen } from '../../runtime/libc.ts';
import { palloc, pfree } from '../../runtime/memory.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';

export const YYINITDEPTH = 200;
export const YYMAXDEPTH = 10000;
export const YYFINAL = 12;
export const YYLAST = 22;
export const YYNTOKENS = 11;

/** Symbol kind. */

export const YYSYMBOL_YYEMPTY: number = -2;
export const YYSYMBOL_YYEOF: number = 0;
export const YYSYMBOL_YYerror: number = 1;
export const YYSYMBOL_YYUNDEF: number = 2;
export const YYSYMBOL_NAME: number = 3;
export const YYSYMBOL_NUM: number = 4;
export const YYSYMBOL_JUNK: number = 5;
export const YYSYMBOL_ANY: number = 6;
export const YYSYMBOL_FIRST: number = 7;
export const YYSYMBOL_8_: number = 8;
export const YYSYMBOL_9_: number = 9;
export const YYSYMBOL_10_: number = 10;
export const YYSYMBOL_YYACCEPT: number = 11;
export const YYSYMBOL_result: number = 12;
export const YYSYMBOL_standby_config: number = 13;
export const YYSYMBOL_standby_list: number = 14;
export const YYSYMBOL_standby_name: number = 15;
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
// syncrep_gram.y        - Parser for synchronous_standby_names
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/replication/syncrep_gram.y
// Bison doesn't allocate anything that needs to live across parser calls,
// so we can easily have it use palloc instead of malloc.  This prevents
// memory leaks if we error out during parsing.
// Symbol kind.
// "end of file"
// error
// "invalid token"
// NAME
// NUM
// JUNK
// ANY
// FIRST
// '('
// ')'
// ','
// $accept
// result
// standby_config
// standby_list
// standby_name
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
export const yytranslate: Ptr = byteArray([0, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 8, 9, 2, 2, 10, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 1, 2, 3, 4, 5, 6, 7], 263);

// Accessing symbol of state STATE.
// YYPACT[STATE-NUM] -- Index in YYTABLE of the portion describing
// STATE-NUM.
export const yypact: Ptr = byteArray([-2, -10, -5, 11, 14, 19, -10, -4, -10, 6, 12, 13, -10, 6, -10, 2, 6, 6, -10, -10, 4, 7, -10, -10], 24);

// YYDEFACT[STATE-NUM] -- Default reduction number in state STATE-NUM.
// Performed when YYTABLE does not specify something else to do.  Zero
// means the default is an error.
export const yydefact: Ptr = byteArray([0, 9, 10, 0, 0, 0, 2, 3, 7, 0, 0, 0, 1, 0, 10, 0, 0, 0, 8, 4, 0, 0, 5, 6], 24);

// YYPGOTO[NTERM-NUM].
export const yypgoto: Ptr = byteArray([-10, -10, -10, -9, 9], 5);

// YYDEFGOTO[NTERM-NUM].
export const yydefgoto: Ptr = byteArray([0, 5, 6, 7, 8], 5);

// YYTABLE[YYPACT[STATE-NUM]] -- What to do in state STATE-NUM.  If
// positive, shift that token.  If negative, reduce the rule whose
// number is the opposite.  If YYTABLE_NINF, syntax error.
export const yytable: Ptr = byteArray([15, 1, 2, 9, 3, 4, 13, 20, 21, 1, 14, 19, 13, 22, 13, 10, 23, 13, 11, 12, 16, 17, 18], 23);
export const yycheck: Ptr = byteArray([9, 3, 4, 8, 6, 7, 10, 16, 17, 3, 4, 9, 10, 9, 10, 4, 9, 10, 4, 0, 8, 8, 13], 23);

// YYSTOS[STATE-NUM] -- The symbol kind of the accessing symbol of
// state STATE-NUM.
export const yystos: Ptr = byteArray([0, 3, 4, 6, 7, 12, 13, 14, 15, 8, 4, 4, 0, 10, 4, 14, 8, 8, 15, 9, 14, 14, 9, 9], 24);

// YYR1[RULE-NUM] -- Symbol kind of the left-hand side of rule RULE-NUM.
export const yyr1: Ptr = byteArray([0, 11, 12, 13, 13, 13, 13, 14, 14, 15, 15], 11);

// YYR2[RULE-NUM] -- Number of symbols on the right-hand side of rule RULE-NUM.
export const yyr2: Ptr = byteArray([0, 2, 1, 1, 4, 5, 5, 1, 3, 1, 1], 11);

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
export function yydestruct(yymsg: Ptr, yykind: number, yyvaluep: YYSTYPE, syncrep_parse_result_p: Arr<SyncRepConfigData>, syncrep_parse_error_msg_p: Arr<Ptr>, yyscanner: any): void {
  if (yymsg === null) {
    yymsg = $("Deleting");
  }
}

/**
 * ----------.
 * | yyparse.  |
 * `----------
 */
let syncrep_yyparse$yyval_default: YYSTYPE = new YYSTYPE();

export function syncrep_yyparse(syncrep_parse_result_p: Arr<SyncRepConfigData>, syncrep_parse_error_msg_p: Arr<Ptr>, yyscanner: any): number {
  let $tmp: Ptr;
  let yychar: number = 0;
  let yylval: YYSTYPE;
  let syncrep_yynerrs: number = 0;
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
        yylval = syncrep_yyparse$yyval_default.$clone();
        // Number of syntax errors so far.
        syncrep_yynerrs = 0;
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
        if (yyn === -10) {
          { $pc = 4; continue jump; }
        }
        // Not known => get a lookahead token if don't already have one.
        // YYCHAR is either empty, or end-of-input, or a valid lookahead.
        if (yychar === YYEMPTY) {
          yychar = syncrep_yylex(yylval, syncrep_parse_error_msg_p, yyscanner);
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
          yytoken = (0 <= yychar && yychar <= 262 ? yytranslate.$m.i8[yytranslate.$o + yychar] >>> 0 | 0 : YYSYMBOL_YYUNDEF) >>> 0;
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
          case 2: // result: standby_config
            {
              syncrep_parse_result_p[0] = yyvsp.config; // suppress compiler warning
            }
            break;
          case 3: // standby_config: standby_list
            {
              yyval.config = create_syncrep_config($("1"), yyvsp.list, SYNC_REP_PRIORITY);
            }
            break;
          case 4: // standby_config: NUM '(' standby_list ')'
            {
              yyval.config = create_syncrep_config(YYSTYPE.at(yyvsp, -3).str, YYSTYPE.at(yyvsp, -1).list, SYNC_REP_PRIORITY);
            }
            break;
          case 5: // standby_config: ANY NUM '(' standby_list ')'
            {
              yyval.config = create_syncrep_config(YYSTYPE.at(yyvsp, -3).str, YYSTYPE.at(yyvsp, -1).list, SYNC_REP_QUORUM);
            }
            break;
          case 6: // standby_config: FIRST NUM '(' standby_list ')'
            {
              yyval.config = create_syncrep_config(YYSTYPE.at(yyvsp, -3).str, YYSTYPE.at(yyvsp, -1).list, SYNC_REP_PRIORITY);
            }
            break;
          case 7: // standby_list: standby_name
            {
              yyval.list = list_make1_impl(T_List, list_make_ptr_cell(yyvsp.str));
            }
            break;
          case 8: // standby_list: standby_list ',' standby_name
            {
              yyval.list = lappend(YYSTYPE.at(yyvsp, -2).list, yyvsp.str);
            }
            break;
          case 9: // standby_name: NAME
            {
              yyval.str = yyvsp.str;
            }
            break;
          case 10: // standby_name: NUM
            {
              yyval.str = yyvsp.str;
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
        yytoken = (yychar === YYEMPTY ? YYSYMBOL_YYEMPTY : 0 <= yychar && yychar <= 262 ? yytranslate.$m.i8[yytranslate.$o + yychar] >>> 0 | 0 : YYSYMBOL_YYUNDEF) >>> 0;
        // If not already recovering from an error, report this error.
        if (yyerrstatus === 0) {
          ++syncrep_yynerrs;
          syncrep_yyerror(syncrep_parse_result_p, syncrep_parse_error_msg_p, yyscanner, $("syntax error"));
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
            yydestruct($("Error: discarding"), yytoken, yylval, syncrep_parse_result_p, syncrep_parse_error_msg_p, yyscanner);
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
        ++syncrep_yynerrs;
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
          if (yyn !== -10) {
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
          yydestruct($("Error: popping"), yystos.$m.i8[yystos.$o + yystate] >>> 0, yyvsp, syncrep_parse_result_p, syncrep_parse_error_msg_p, yyscanner);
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
        syncrep_yyerror(syncrep_parse_result_p, syncrep_parse_error_msg_p, yyscanner, $("memory exhausted"));
        yyresult = 2;
        { $pc = 12; continue jump; }
      case 12: // yyreturnlab
        // ----------------------------------------------------------.
        // | yyreturnlab -- parsing is finished, clean up and return.  |
        // `----------------------------------------------------------
        if (yychar !== YYEMPTY) {
          // Make sure we have latest lookahead translation.  See comments at
          // user semantic actions for why this is necessary.
          yytoken = (0 <= yychar && yychar <= 262 ? yytranslate.$m.i8[yytranslate.$o + yychar] >>> 0 | 0 : YYSYMBOL_YYUNDEF) >>> 0;
          yydestruct($("Cleanup: discarding lookahead"), yytoken, yylval, syncrep_parse_result_p, syncrep_parse_error_msg_p, yyscanner);
        }
        // Do not reclaim the symbols of the rule whose action triggered
        // this YYABORT or YYACCEPT.
        yyvsp = YYSTYPE.at(yyvsp, -yylen), yyssp -= yylen;
        while (!samePtr(ptrTo(yyssp$, yyssp), yyss)) {
          yydestruct($("Cleanup: popping"), yystos.$m.i8[yystos.$o + yyssp$.i8[yyssp]] >>> 0, yyvsp, syncrep_parse_result_p, syncrep_parse_error_msg_p, yyscanner);
          yyvsp = YYSTYPE.at(yyvsp, -1), yyssp -= 1;
        }
        if (!samePtr(yyss, yyssa)) {
          pfree(yyss);
        }
        return yyresult;
    }
  }
}

export function create_syncrep_config(num_sync: Ptr, members: List, syncrep_method: number): SyncRepConfigData {
  let $tmp: Ptr;
  let config: SyncRepConfigData = null;
  let size: number = 0;
  let lc: ListCell = null;
  let ptr$: Mem = null, ptr = 0;
  // Compute space needed for flat representation
  size = 16 /* member_names */;
  for (let lc__state = { l: members, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const standby_name: Ptr = lc.ptr_value;
    size = size + (strlen(standby_name) + 1) | 0;
  }
  // And transform the data into flat representation
  config = allocSome(SyncRepConfigData, size);
  config.config_size = size;
  config.num_sync = atoi(num_sync);
  config.syncrep_method = syncrep_method;
  config.nmembers = list_length(members);
  ptr$ = memOf($tmp = config.member_names), ptr = offOf($tmp);
  for (let lc__state = { l: members, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const standby_name: Ptr = lc.ptr_value;
    strcpy(ptrTo(ptr$, ptr), standby_name);
    ptr += strlen(standby_name) + 1;
  }
  return config;
}

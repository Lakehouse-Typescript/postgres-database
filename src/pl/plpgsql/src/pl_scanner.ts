// pl_scanner.c
//   lexical scanning for PL/pgSQL
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/pl/plpgsql/src/pl_scanner.c
import { core_yylex, scanner_finish, scanner_init } from '../../../backend/parser/scan.ts';
import { errcode, errmsg, internalerrposition, internalerrquery } from '../../../backend/utils/error/elog.ts';
import { pg_mbstrlen_with_len } from '../../../backend/utils/mb/mbutils.ts';
import { pstrdup } from '../../../backend/utils/mmgr/mcxt.ts';
import { ScanKeywordLookup } from '../../../common/kwlookup.ts';
import { appendBinaryStringInfo } from '../../../common/stringinfo.ts';
import { GetScanKeyword } from '../../../include/common/kwlookup.inline.ts';
import { core_yy_extra_type } from '../../../include/parser/scanner.ts';
import { COLON_EQUALS, GREATER_GREATER, IDENT, K_ABSOLUTE, K_ALIAS, K_ALL, K_AND, K_ARRAY, K_ASSERT, K_BACKWARD, K_BEGIN, K_BY, K_CALL, K_CASE, K_CHAIN, K_CLOSE, K_COLLATE, K_COLUMN, K_COLUMN_NAME, K_COMMIT, K_CONSTANT, K_CONSTRAINT, K_CONSTRAINT_NAME, K_CONTINUE, K_CURRENT, K_CURSOR, K_DATATYPE, K_DEBUG, K_DECLARE, K_DEFAULT, K_DETAIL, K_DIAGNOSTICS, K_DO, K_DUMP, K_ELSE, K_ELSIF, K_END, K_ERRCODE, K_ERROR, K_EXCEPTION, K_EXECUTE, K_EXIT, K_FETCH, K_FIRST, K_FOR, K_FOREACH, K_FORWARD, K_FROM, K_GET, K_HINT, K_IF, K_IMPORT, K_IN, K_INFO, K_INSERT, K_INTO, K_IS, K_LAST, K_LOG, K_LOOP, K_MERGE, K_MESSAGE, K_MESSAGE_TEXT, K_MOVE, K_NEXT, K_NO, K_NOT, K_NOTICE, K_NULL, K_OPEN, K_OPTION, K_OR, K_PERFORM, K_PG_CONTEXT, K_PG_DATATYPE_NAME, K_PG_EXCEPTION_CONTEXT, K_PG_EXCEPTION_DETAIL, K_PG_EXCEPTION_HINT, K_PG_ROUTINE_OID, K_PRINT_STRICT_PARAMS, K_PRIOR, K_QUERY, K_RAISE, K_RELATIVE, K_RETURN, K_RETURNED_SQLSTATE, K_REVERSE, K_ROLLBACK, K_ROWTYPE, K_ROW_COUNT, K_SCHEMA, K_SCHEMA_NAME, K_SCROLL, K_SLICE, K_SQLSTATE, K_STACKED, K_STRICT, K_TABLE, K_TABLE_NAME, K_THEN, K_TO, K_TYPE, K_USE_COLUMN, K_USE_VARIABLE, K_USING, K_VARIABLE_CONFLICT, K_WARNING, K_WHEN, K_WHILE, LESS_LESS, Op, PARAM, T_CWORD, T_DATUM, T_WORD, YYSTYPE } from '../../../include/pl/plpgsql/src/pl_gram.ts';
import { plpgsql_parse_dblword, plpgsql_parse_tripword, plpgsql_parse_word } from './pl_comp.ts';
import { ReservedPLKeywords } from './pl_reserved_kwlist_d.inline.ts';
import { UnreservedPLKeywords } from './pl_unreserved_kwlist_d.inline.ts';
import { IDENTIFIER_LOOKUP_NORMAL } from './plpgsql.ts';
import { $, Arr, Layout, Ptr, Struct, allocArray, bare, elemAt, fieldBox, setArr, sizeof, zeroArr } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { strchr, strcmp, strlen } from '../../../runtime/libc.ts';
import type { StringInfoData } from '../../../include/lib/stringinfo.ts';
import type { IdentifierLookup, PLpgSQL_stmt_block } from './plpgsql.ts';

export const MAX_PUSHBACKS = 4;

/** Auxiliary data about a token (other than the token type) */
export class TokenAuxData extends Struct {
  /** semantic information */
  lval: YYSTYPE = new YYSTYPE();
  /** offset in scanbuf */
  lloc$v: number = 0;
  lloc$p: Arr<number> = null;
  get lloc(): number { const p = this.lloc$p; return p === null ? this.lloc$v : p[0]; }
  set lloc(v: number) { const p = this.lloc$p; if (p === null) this.lloc$v = v; else p[0] = v; }
  get lloc$(): Arr<number> { return (this.lloc$p ??= fieldBox(this.lloc$v, "i32")); }
  /** length in bytes */
  leng: number = 0;
  $copy(s: any): void { this.lval.$set(s.lval); this.lloc = s.lloc; this.leng = s.leng; }
  $clear(): void { this.lval.$zero(); this.lloc = 0; this.leng = 0; }
  static at(p: TokenAuxData, i: number): TokenAuxData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["lval", 0, "obj", 0, () => YYSTYPE], ["lloc", 32, "i32", 0], ["leng", 36, "i32", 0]];
}

/** Scanner working state. */
export class plpgsql_yy_extra_type extends bare(core_yy_extra_type) {
  scanorig: Ptr = null;
  plpgsql_yyleng: number = 0;
  plpgsql_yytoken: number = 0;
  num_pushbacks: number = 0;
  pushback_token: Arr<number> = new Int32Array(4);
  pushback_auxdata: TokenAuxData[] = allocArray(TokenAuxData, 4);
  cur_line_start: Ptr = null;
  cur_line_end: Ptr = null;
  cur_line_num: number = 0;
  constructor() { super(); this.scanbuf = null; this.scanbuflen = 0; this.keywordlist = null; this.keyword_tokens = null; this.backslash_quote = 0; this.literalbuf = null; this.literallen = 0; this.literalalloc = 0; this.state_before_str_stop = 0; this.xcdepth = 0; this.dolqstart = null; this.save_yylloc = 0; this.utf16_first_part = 0; this.saw_non_ascii = false; }
  $copy(s: any): void { super.$copy(s); this.scanorig = s.scanorig; this.plpgsql_yyleng = s.plpgsql_yyleng; this.plpgsql_yytoken = s.plpgsql_yytoken; this.num_pushbacks = s.num_pushbacks; setArr(this.pushback_token, s.pushback_token, 4); setArr(this.pushback_auxdata, s.pushback_auxdata, 4); this.cur_line_start = s.cur_line_start; this.cur_line_end = s.cur_line_end; this.cur_line_num = s.cur_line_num; }
  $clear(): void { super.$clear(); this.scanorig = null; this.plpgsql_yyleng = 0; this.plpgsql_yytoken = 0; this.num_pushbacks = 0; zeroArr(this.pushback_token, "i32", 4, null); zeroArr(this.pushback_auxdata, "obj", 4, null); this.cur_line_start = null; this.cur_line_end = null; this.cur_line_num = 0; }
  static at(p: plpgsql_yy_extra_type, i: number): plpgsql_yy_extra_type { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 312;
  static $layout: Layout = [["scanorig", 88, "ptr", 0], ["plpgsql_yyleng", 96, "i32", 0], ["plpgsql_yytoken", 100, "i32", 0], ["num_pushbacks", 104, "i32", 0], ["pushback_token", 108, "i32[]", 4], ["pushback_auxdata", 128, "obj[]", 4, () => TokenAuxData], ["cur_line_start", 288, "ptr", 0], ["cur_line_end", 296, "ptr", 0], ["cur_line_num", 304, "i32", 0]];
}

/**
 * This is normally provided by the generated flex code, but we don't have
 * that here, so we make a minimal version ourselves.
 */
export class yyguts_t extends Struct {
  yyextra_r: plpgsql_yy_extra_type = null;
  $copy(s: any): void { this.yyextra_r = s.yyextra_r; }
  $clear(): void { this.yyextra_r = null; }
  static at(p: yyguts_t, i: number): yyguts_t { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["yyextra_r", 0, "ptr", 0]];
}

/** For error reports. */
const $c = 'pl_scanner.c';

// must be after parser/scanner.h
// Klugy flag to tell scanner how to look up identifiers
export let plpgsql_IdentifierLookup: IdentifierLookup = IDENTIFIER_LOOKUP_NORMAL;
export function set_plpgsql_IdentifierLookup(v: IdentifierLookup): IdentifierLookup { return (plpgsql_IdentifierLookup = v); }

// A word about keywords:
//
// We keep reserved and unreserved keywords in separate headers.  Be careful
// not to put the same word in both headers.  Also be sure that pl_gram.y's
// unreserved_keyword production agrees with the unreserved header.  The
// reserved keywords are passed to the core scanner, so they will be
// recognized before (and instead of) any variable name.  Unreserved words
// are checked for separately, usually after determining that the identifier
// isn't a known variable name.  If plpgsql_IdentifierLookup is DECLARE then
// no variable names will be recognized, so the unreserved words always work.
// (Note in particular that this helps us avoid reserving keywords that are
// only needed in DECLARE sections.)
//
// In certain contexts it is desirable to prefer recognizing an unreserved
// keyword over recognizing a variable name.  In particular, at the start
// of a statement we should prefer unreserved keywords unless the statement
// looks like an assignment (i.e., first token is followed by ':=' or '[').
// This rule allows most statement-introducing keywords to be kept unreserved.
// (We still have to reserve initial keywords that might follow a block
// label, unfortunately, since the method used to determine if we are at
// start of statement doesn't recognize such cases.  We'd also have to
// reserve any keyword that could legitimately be followed by ':=' or '['.)
// Some additional cases are handled in pl_gram.y using tok_is_keyword().
//
// We try to avoid reserving more keywords than we have to; but there's
// little point in not reserving a word if it's reserved in the core grammar.
// Currently, the following words are reserved here but not in the core:
// BEGIN BY DECLARE FOREACH IF LOOP WHILE
// ScanKeywordList lookup data for PL/pgSQL keywords
// Token codes for PL/pgSQL keywords
export const ReservedPLKeywordTokens: Arr<number> = new Uint16Array([K_ALL, K_BEGIN, K_BY, K_CASE, K_DECLARE, K_ELSE, K_END, K_FOR, K_FOREACH, K_FROM, K_IF, K_IN, K_INTO, K_LOOP, K_NOT, K_NULL, K_OR, K_THEN, K_TO, K_USING, K_WHEN, K_WHILE]);
export const UnreservedPLKeywordTokens: Arr<number> = new Uint16Array([K_ABSOLUTE, K_ALIAS, K_AND, K_ARRAY, K_ASSERT, K_BACKWARD, K_CALL, K_CHAIN, K_CLOSE, K_COLLATE, K_COLUMN, K_COLUMN_NAME, K_COMMIT, K_CONSTANT, K_CONSTRAINT, K_CONSTRAINT_NAME, K_CONTINUE, K_CURRENT, K_CURSOR, K_DATATYPE, K_DEBUG, K_DEFAULT, K_DETAIL, K_DIAGNOSTICS, K_DO, K_DUMP, K_ELSIF, K_ELSIF, K_ERRCODE, K_ERROR, K_EXCEPTION, K_EXECUTE, K_EXIT, K_FETCH, K_FIRST, K_FORWARD, K_GET, K_HINT, K_IMPORT, K_INFO, K_INSERT, K_IS, K_LAST, K_LOG, K_MERGE, K_MESSAGE, K_MESSAGE_TEXT, K_MOVE, K_NEXT, K_NO, K_NOTICE, K_OPEN, K_OPTION, K_PERFORM, K_PG_CONTEXT, K_PG_DATATYPE_NAME, K_PG_EXCEPTION_CONTEXT, K_PG_EXCEPTION_DETAIL, K_PG_EXCEPTION_HINT, K_PG_ROUTINE_OID, K_PRINT_STRICT_PARAMS, K_PRIOR, K_QUERY, K_RAISE, K_RELATIVE, K_RETURN, K_RETURNED_SQLSTATE, K_REVERSE, K_ROLLBACK, K_ROW_COUNT, K_ROWTYPE, K_SCHEMA, K_SCHEMA_NAME, K_SCROLL, K_SLICE, K_SQLSTATE, K_STACKED, K_STRICT, K_TABLE, K_TABLE_NAME, K_TYPE, K_USE_COLUMN, K_USE_VARIABLE, K_VARIABLE_CONFLICT, K_WARNING]);

// This macro must recognize all tokens that can immediately precede a
// PL/pgSQL executable statement (that is, proc_sect or proc_stmt in the
// grammar).  Fortunately, there are not very many, so hard-coding in this
// fashion seems sufficient.

// Auxiliary data about a token (other than the token type)

// semantic information

// offset in scanbuf

// length in bytes

// Scanner working state.

// The stuff the core lexer needs

// The original input string

// Current token's length (corresponds to plpgsql_yylval and
// plpgsql_yylloc)

// Current token's code (corresponds to plpgsql_yylval and plpgsql_yylloc)

// Token pushback stack

// State for plpgsql_location_to_lineno()

// Internal functions

// This is normally provided by the generated flex code, but we don't have
// that here, so we make a minimal version ourselves.

// see scan.l

/**
 * This is the yylex routine called from the PL/pgSQL grammar.
 * It is a wrapper around the core lexer, with the ability to recognize
 * PL/pgSQL variables and return them as special T_DATUM tokens.  If a
 * word or compound word does not match any variable name, or if matching
 * is turned off by plpgsql_IdentifierLookup, it is returned as
 * T_WORD or T_CWORD respectively, or as an unreserved keyword if it
 * matches one of those.
 */
export function plpgsql_yylex(yylvalp: YYSTYPE, yyllocp: Arr<number>, yyscanner: any): number {
  let tok1: number = 0;
  let kwnum: number = 0;
  const aux1 = new TokenAuxData();
  tok1 = internal_yylex(aux1, yyscanner);
  if (tok1 === IDENT || tok1 === PARAM) {
    let tok2: number = 0;
    const aux2 = new TokenAuxData();
    tok2 = internal_yylex(aux2, yyscanner);
    if (tok2 === 46 /* '.' */) {
      let tok3: number = 0;
      const aux3 = new TokenAuxData();
      tok3 = internal_yylex(aux3, yyscanner);
      if (tok3 === IDENT) {
        let tok4: number = 0;
        const aux4 = new TokenAuxData();
        tok4 = internal_yylex(aux4, yyscanner);
        if (tok4 === 46 /* '.' */) {
          let tok5: number = 0;
          const aux5 = new TokenAuxData();
          tok5 = internal_yylex(aux5, yyscanner);
          if (tok5 === IDENT) {
            if (plpgsql_parse_tripword(aux1.lval.str, aux3.lval.str, aux5.lval.str, aux1.lval, aux1.lval)) {
              tok1 = T_DATUM;
            } else {
              tok1 = T_CWORD;
            }
            // Adjust token length to include A.B.C
            aux1.leng = aux5.lloc - aux1.lloc + aux5.leng;
          } else {
            // not A.B.C, so just process A.B
            push_back_token(tok5, aux5, yyscanner);
            push_back_token(tok4, aux4, yyscanner);
            if (plpgsql_parse_dblword(aux1.lval.str, aux3.lval.str, aux1.lval, aux1.lval)) {
              tok1 = T_DATUM;
            } else {
              tok1 = T_CWORD;
            }
            // Adjust token length to include A.B
            aux1.leng = aux3.lloc - aux1.lloc + aux3.leng;
          }
        } else {
          // not A.B.C, so just process A.B
          push_back_token(tok4, aux4, yyscanner);
          if (plpgsql_parse_dblword(aux1.lval.str, aux3.lval.str, aux1.lval, aux1.lval)) {
            tok1 = T_DATUM;
          } else {
            tok1 = T_CWORD;
          }
          // Adjust token length to include A.B
          aux1.leng = aux3.lloc - aux1.lloc + aux3.leng;
        }
      } else {
        // not A.B, so just process A
        push_back_token(tok3, aux3, yyscanner);
        push_back_token(tok2, aux2, yyscanner);
        if (plpgsql_parse_word(aux1.lval.str, yyscanner.yyextra_r.scanbuf.$add(aux1.lloc), true, aux1.lval, aux1.lval)) {
          tok1 = T_DATUM;
        } else if (!aux1.lval.quoted && (kwnum = ScanKeywordLookup(aux1.lval.ident, UnreservedPLKeywords)) >= 0) {
          aux1.lval.keyword = GetScanKeyword(kwnum, UnreservedPLKeywords);
          tok1 = UnreservedPLKeywordTokens[kwnum];
        } else {
          tok1 = T_WORD;
        }
      }
    } else {
      // not A.B, so just process A
      push_back_token(tok2, aux2, yyscanner);
      // See if it matches a variable name, except in the context where
      // we are at start of statement and the next token isn't
      // assignment or '['.  In that case, it couldn't validly be a
      // variable name, and skipping the lookup allows variable names to
      // be used that would conflict with plpgsql or core keywords that
      // introduce statements (e.g., "comment").  Without this special
      // logic, every statement-introducing keyword would effectively be
      // reserved in PL/pgSQL, which would be unpleasant.
      //
      // If it isn't a variable name, try to match against unreserved
      // plpgsql keywords.  If not one of those either, it's T_WORD.
      //
      // Note: we must call plpgsql_parse_word even if we don't want to
      // do variable lookup, because it sets up aux1.lval.word for the
      // non-variable cases.
      if (plpgsql_parse_word(aux1.lval.str, yyscanner.yyextra_r.scanbuf.$add(aux1.lloc), !(yyscanner.yyextra_r.plpgsql_yytoken === 59 /* ';' */ || yyscanner.yyextra_r.plpgsql_yytoken === K_BEGIN || yyscanner.yyextra_r.plpgsql_yytoken === K_THEN || yyscanner.yyextra_r.plpgsql_yytoken === K_ELSE || yyscanner.yyextra_r.plpgsql_yytoken === K_LOOP) || (tok2 === 61 /* '=' */ || tok2 === COLON_EQUALS || tok2 === 91 /* '[' */), aux1.lval, aux1.lval)) {
        tok1 = T_DATUM;
      } else if (!aux1.lval.quoted && (kwnum = ScanKeywordLookup(aux1.lval.ident, UnreservedPLKeywords)) >= 0) {
        aux1.lval.keyword = GetScanKeyword(kwnum, UnreservedPLKeywords);
        tok1 = UnreservedPLKeywordTokens[kwnum];
      } else {
        tok1 = T_WORD;
      }
    }
  }
  // Not a potential plpgsql variable name, just return the data.
  //
  // Note that we also come through here if the grammar pushed back a
  // T_DATUM, T_CWORD, T_WORD, or unreserved-keyword token returned by a
  // previous lookup cycle; thus, pushbacks do not incur extra lookup
  // work, since we'll never do the above code twice for the same token.
  // This property also makes it safe to rely on the old value of
  // plpgsql_yytoken in the is-this-start-of-statement test above.
  yylvalp.$set(aux1.lval);
  yyllocp[0] = aux1.lloc;
  yyscanner.yyextra_r.plpgsql_yyleng = aux1.leng;
  yyscanner.yyextra_r.plpgsql_yytoken = tok1;
  return tok1;
}

/**
 * Return the length of the token last returned by plpgsql_yylex().
 *
 * In the case of compound tokens, the length includes all the parts.
 */
export function plpgsql_token_length(yyscanner: any): number {
  return yyscanner.yyextra_r.plpgsql_yyleng;
}

/**
 * Internal yylex function.  This wraps the core lexer and adds one feature:
 * a token pushback stack.  We also make a couple of trivial single-token
 * translations from what the core lexer does to what we want, in particular
 * interfacing from the core_YYSTYPE to YYSTYPE union.
 */
export function internal_yylex(auxdata: TokenAuxData, yyscanner: any): number {
  let token: number = 0;
  let yytext: Ptr = null;
  if (yyscanner.yyextra_r.num_pushbacks > 0) {
    yyscanner.yyextra_r.num_pushbacks--;
    token = yyscanner.yyextra_r.pushback_token[yyscanner.yyextra_r.num_pushbacks];
    auxdata.$set(yyscanner.yyextra_r.pushback_auxdata[yyscanner.yyextra_r.num_pushbacks]);
  } else {
    token = core_yylex(auxdata.lval as any, auxdata.lloc$, yyscanner);
    // remember the length of yytext before it gets changed
    yytext = yyscanner.yyextra_r.scanbuf.$add(auxdata.lloc);
    auxdata.leng = strlen(yytext) | 0;
    // Check for << >> and #, which the core considers operators
    if (token === Op) {
      if (strcmp(auxdata.lval.str, $("<<")) === 0) {
        token = LESS_LESS;
      } else if (strcmp(auxdata.lval.str, $(">>")) === 0) {
        token = GREATER_GREATER;
      } else if (strcmp(auxdata.lval.str, $("#")) === 0) {
        token = 35 /* '#' */;
      }
    // The core returns PARAM as ival, but we treat it like IDENT
    } else if (token === PARAM) {
      auxdata.lval.str = pstrdup(yytext);
    }
  }
  return token;
}

/** Push back a token to be re-read by next internal_yylex() call. */
export function push_back_token(token: number, auxdata: TokenAuxData, yyscanner: any): void {
  if (yyscanner.yyextra_r.num_pushbacks >= MAX_PUSHBACKS) {
    throw elog(21, $c, 388, 'push_back_token')("too many tokens pushed back");
  }
  yyscanner.yyextra_r.pushback_token[yyscanner.yyextra_r.num_pushbacks] = token;
  yyscanner.yyextra_r.pushback_auxdata[yyscanner.yyextra_r.num_pushbacks].$set(auxdata);
  yyscanner.yyextra_r.num_pushbacks++;
}

/**
 * Push back a single token to be re-read by next plpgsql_yylex() call.
 *
 * NOTE: this does not cause yylval or yylloc to "back up".  Also, it
 * is not a good idea to push back a token code other than what you read.
 */
export function plpgsql_push_back_token(token: number, yylvalp: YYSTYPE, yyllocp: Arr<number>, yyscanner: any): void {
  const auxdata = new TokenAuxData();
  auxdata.lval.$set(yylvalp);
  auxdata.lloc = yyllocp[0];
  auxdata.leng = yyscanner.yyextra_r.plpgsql_yyleng;
  push_back_token(token, auxdata, yyscanner);
}

/**
 * Tell whether a token is an unreserved keyword.
 *
 * (If it is, its lowercased form was returned as the token value, so we
 * do not need to offer that data here.)
 */
export function plpgsql_token_is_unreserved_keyword(token: number): boolean {
  let i: number = 0;
  for (i = 0; i < 85; i++) {
    if (UnreservedPLKeywordTokens[i] === token) {
      return true;
    }
  }
  return false;
}

/**
 * Append the function text starting at startlocation and extending to
 * (not including) endlocation onto the existing contents of "buf".
 */
export function plpgsql_append_source_text(buf: StringInfoData, startlocation: number, endlocation: number, yyscanner: any): void {
  appendBinaryStringInfo(buf, yyscanner.yyextra_r.scanorig.$add(startlocation), endlocation - startlocation);
}

/**
 * Peek one token ahead in the input stream.  Only the token code is
 * made available, not any of the auxiliary info such as location.
 *
 * NB: no variable or unreserved keyword lookup is performed here, they will
 * be returned as IDENT. Reserved keywords are resolved as usual.
 */
export function plpgsql_peek(yyscanner: any): number {
  let tok1: number = 0;
  const aux1 = new TokenAuxData();
  tok1 = internal_yylex(aux1, yyscanner);
  push_back_token(tok1, aux1, yyscanner);
  return tok1;
}

/**
 * Peek two tokens ahead in the input stream. The first token and its
 * location in the query are returned in *tok1_p and *tok1_loc, second token
 * and its location in *tok2_p and *tok2_loc.
 *
 * NB: no variable or unreserved keyword lookup is performed here, they will
 * be returned as IDENT. Reserved keywords are resolved as usual.
 */
export function plpgsql_peek2(tok1_p: Arr<number>, tok2_p: Arr<number>, tok1_loc: Arr<number>, tok2_loc: Arr<number>, yyscanner: any): void {
  let tok1: number = 0;
  let tok2: number = 0;
  const aux1 = new TokenAuxData();
  tok1 = internal_yylex(aux1, yyscanner);
  const aux2 = new TokenAuxData();
  tok2 = internal_yylex(aux2, yyscanner);
  tok1_p[0] = tok1;
  if (tok1_loc) {
    tok1_loc[0] = aux1.lloc;
  }
  tok2_p[0] = tok2;
  if (tok2_loc) {
    tok2_loc[0] = aux2.lloc;
  }
  push_back_token(tok2, aux2, yyscanner);
  push_back_token(tok1, aux1, yyscanner);
}

/**
 * plpgsql_scanner_errposition
 *   Report an error cursor position, if possible.
 *
 * This is expected to be used within an ereport() call.  The return value
 * is a dummy (always 0, in fact).
 *
 * Note that this can only be used for messages emitted during initial
 * parsing of a plpgsql function, since it requires the scanorig string
 * to still be available.
 */
export function plpgsql_scanner_errposition(location: number, yyscanner: any): number {
  let pos: number = 0;
  if (location < 0 || yyscanner.yyextra_r.scanorig === null) {
    return 0; // no-op if location is unknown
  }
  // Convert byte offset to character number
  pos = pg_mbstrlen_with_len(yyscanner.yyextra_r.scanorig, location) + 1;
  // And pass it to the ereport mechanism
  internalerrposition(pos);
  // Also pass the function body string
  return internalerrquery(yyscanner.yyextra_r.scanorig);
}

/**
 * plpgsql_yyerror
 *   Report a lexer or grammar error.
 *
 * The message's cursor position refers to the current token (the one
 * last returned by plpgsql_yylex()).
 * This is OK for syntax error messages from the Bison parser, because Bison
 * parsers report error as soon as the first unparsable token is reached.
 * Beware of using yyerror for other purposes, as the cursor position might
 * be misleading!
 *
 * (The second argument is enforced by Bison to match the second argument of
 * yyparse(), but it is not used here.)
 */
export function plpgsql_yyerror(yyllocp: Arr<number>, plpgsql_parse_result_p: Arr<PLpgSQL_stmt_block>, yyscanner: any, message: Ptr): never {
  const yytext: Ptr = yyscanner.yyextra_r.scanbuf.$add(yyllocp[0]);
  if (yytext.$m.i8[yytext.$o] === 0 /* \x0 */) {
    throw ereport(21, $c, 540, 'plpgsql_yyerror')(errcode(16801924), errmsg("%s at end of input", message), plpgsql_scanner_errposition(yyllocp[0], yyscanner));
    // translator: %s is typically the translation of "syntax error"
  } else {
    // If we have done any lookahead then flex will have restored the
    // character after the end-of-token.  Zap it again so that we report
    // only the single token here.  This modifies scanbuf but we no longer
    // care about that.
    yytext.$m.i8[yytext.$o + yyscanner.yyextra_r.plpgsql_yyleng] = 0 /* \x0 */;
    throw ereport(21, $c, 556, 'plpgsql_yyerror')(errcode(16801924), errmsg("%s at or near \"%s\"", message, yytext), plpgsql_scanner_errposition(yyllocp[0], yyscanner));
    // translator: first %s is typically the translation of "syntax error"
  }
}

/**
 * Given a location (a byte offset in the function source text),
 * return a line number.
 *
 * We expect that this is typically called for a sequence of increasing
 * location values, so optimize accordingly by tracking the endpoints
 * of the "current" line.
 */
export function plpgsql_location_to_lineno(location: number, yyscanner: any): number {
  let loc: Ptr = null;
  if (location < 0 || yyscanner.yyextra_r.scanorig === null) {
    return 0; // garbage in, garbage out
  }
  loc = yyscanner.yyextra_r.scanorig.$add(location);
  // be correct, but not fast, if input location goes backwards
  if (loc.$o < yyscanner.yyextra_r.cur_line_start.$o) {
    location_lineno_init(yyscanner);
  }
  while (yyscanner.yyextra_r.cur_line_end !== null && loc.$o > yyscanner.yyextra_r.cur_line_end.$o) {
    yyscanner.yyextra_r.cur_line_start = yyscanner.yyextra_r.cur_line_end.$add(1);
    yyscanner.yyextra_r.cur_line_num++;
    yyscanner.yyextra_r.cur_line_end = strchr(yyscanner.yyextra_r.cur_line_start, 10 /* \xa */);
  }
  return yyscanner.yyextra_r.cur_line_num;
}

/** initialize or reset the state for plpgsql_location_to_lineno */
export function location_lineno_init(yyscanner: any): void {
  yyscanner.yyextra_r.cur_line_start = yyscanner.yyextra_r.scanorig;
  yyscanner.yyextra_r.cur_line_num = 1;
  yyscanner.yyextra_r.cur_line_end = strchr(yyscanner.yyextra_r.cur_line_start, 10 /* \xa */);
}

/** return the most recently computed lineno */
export function plpgsql_latest_lineno(yyscanner: any): number {
  return yyscanner.yyextra_r.cur_line_num;
}

/**
 * Called before any actual parsing is done
 *
 * Note: the passed "str" must remain valid until plpgsql_scanner_finish().
 * Although it is not fed directly to flex, we need the original string
 * to cite in error messages.
 */
export function plpgsql_scanner_init(str: Ptr): any {
  let yyscanner: any = null;
  const yyext: plpgsql_yy_extra_type = new plpgsql_yy_extra_type();
  // Start up the core scanner
  yyscanner = scanner_init(str, yyext, ReservedPLKeywords, ReservedPLKeywordTokens);
  // scanorig points to the original string, which unlike the scanner's
  // scanbuf won't be modified on-the-fly by flex.  Notice that although
  // yytext points into scanbuf, we rely on being able to apply locations
  // (offsets from string start) to scanorig as well.
  yyext.scanorig = str;
  // Other setup
  plpgsql_IdentifierLookup = IDENTIFIER_LOOKUP_NORMAL;
  yyext.plpgsql_yytoken = 0;
  yyext.num_pushbacks = 0;
  location_lineno_init(yyscanner);
  return yyscanner;
}

/** Called after parsing is done to clean up after plpgsql_scanner_init() */
export function plpgsql_scanner_finish(yyscanner: any): void {
  // release storage
  scanner_finish(yyscanner);
}

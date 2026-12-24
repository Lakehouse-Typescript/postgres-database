// parser.c
//   Main entry point/driver for PostgreSQL grammar
//
// Note that the grammar is not allowed to perform any table access
// (since we need to be able to do basic parsing even while inside an
// aborted transaction).  Therefore, the data structures returned by
// the grammar are "raw" parsetrees that still need to be analyzed by
// analyze.c and related files.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/parser/parser.c
import { base_yyparse, parser_init } from './gram.ts';
import { base_yy_extra_type } from './gramparse.ts';
import { ScanKeywordTokens, cancel_scanner_errposition_callback, core_yylex, scanner_errposition, scanner_finish, scanner_init, scanner_yyerror, setup_scanner_errposition_callback } from './scan.ts';
import { scanner_isspace, truncate_identifier } from './scansup.ts';
import { errcode, errhint, errmsg } from '../utils/error/elog.ts';
import { pg_unicode_to_server } from '../utils/mb/mbutils.ts';
import { ScanKeywords } from '../../common/kwlist_d.inline.ts';
import { MAX_UNICODE_EQUIVALENT_STRING } from '../../include/mb/pg_wchar.ts';
import { is_utf16_surrogate_first, is_utf16_surrogate_second, is_valid_unicode_codepoint, surrogate_pair_to_codepoint } from '../../include/mb/pg_wchar.inline.ts';
import { BETWEEN, FIRST_P, FORMAT, FORMAT_LA, IDENT, ILIKE, IN_P, JSON, LAST_P, LIKE, MODE_PLPGSQL_ASSIGN1, MODE_PLPGSQL_ASSIGN2, MODE_PLPGSQL_ASSIGN3, MODE_PLPGSQL_EXPR, MODE_TYPE_NAME, NOT, NOT_LA, NULLS_LA, NULLS_P, ORDINALITY, SCONST, SIMILAR, TIME, UESCAPE, UIDENT, USCONST, WITH, WITHOUT, WITHOUT_LA, WITH_LA } from '../../include/parser/gram.ts';
import { RAW_PARSE_DEFAULT } from '../../include/parser/parser.ts';
import { ScannerCallbackState } from '../../include/parser/scanner.ts';
import { _ISxdigit } from '../../include/system.ts';
import { $, Arr, Mem, Ptr, memOf, offOf, ptrTo, toInt8 } from '../../runtime/c.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { __ctype_b_loc, strlen } from '../../runtime/libc.ts';
import { palloc, repalloc } from '../../runtime/memory.ts';
import type { List } from '../../include/nodes/pg_list.ts';
import type { YYSTYPE } from '../../include/parser/gram.ts';
import type { RawParseMode } from '../../include/parser/parser.ts';

/** For error reports. */
const $c = 'parser.c';

/**
 * raw_parser
 *   Given a query in string form, do lexical and grammatical analysis.
 *
 * Returns a list of raw (un-analyzed) parse trees.  The contents of the
 * list have the form required by the specified RawParseMode.
 */
let raw_parser$mode_token: Arr<number> = new Int32Array([0, MODE_TYPE_NAME, MODE_PLPGSQL_EXPR, MODE_PLPGSQL_ASSIGN1, MODE_PLPGSQL_ASSIGN2, MODE_PLPGSQL_ASSIGN3]);

export function raw_parser(str: Ptr, mode: RawParseMode): List {
  let yyscanner: any = null;
  let yyresult: number = 0;
  const yyextra = new base_yy_extra_type();
  // initialize the flex scanner
  yyscanner = scanner_init(str, yyextra, ScanKeywords, ScanKeywordTokens);
  // base_yylex() only needs us to initialize the lookahead token, if any
  if (mode === RAW_PARSE_DEFAULT) {
    yyextra.have_lookahead = false;
  } else {
    // this array is indexed by RawParseMode enum
    yyextra.have_lookahead = true;
    yyextra.lookahead_token = raw_parser$mode_token[mode];
    yyextra.lookahead_yylloc = 0;
    yyextra.lookahead_end = null;
  }
  // initialize the bison parser
  parser_init(yyextra);
  // Parse!
  yyresult = base_yyparse(yyscanner);
  // Clean up (release memory)
  scanner_finish(yyscanner);
  if (yyresult) { // error
    return null;
  }
  return yyextra.parsetree;
}

/**
 * Intermediate filter between parser and core lexer (core_yylex in scan.l).
 *
 * This filter is needed because in some cases the standard SQL grammar
 * requires more than one token lookahead.  We reduce these cases to one-token
 * lookahead by replacing tokens here, in order to keep the grammar LALR(1).
 *
 * Using a filter is simpler than trying to recognize multiword tokens
 * directly in scan.l, because we'd have to allow for comments between the
 * words.  Furthermore it's not clear how to do that without re-introducing
 * scanner backtrack, which would cost more performance than this filter
 * layer does.
 *
 * We also use this filter to convert UIDENT and USCONST sequences into
 * plain IDENT and SCONST tokens.  While that could be handled by additional
 * productions in the main grammar, it's more efficient to do it like this.
 *
 * The filter also provides a convenient place to translate between
 * the core_YYSTYPE and YYSTYPE representations (which are really the
 * same thing anyway, but notationally they're different).
 */
export function base_yylex(lvalp: YYSTYPE, llocp: Arr<number>, yyscanner: any): number {
  const yyextra: base_yy_extra_type = yyscanner.yyextra_r;
  let cur_token: number = 0;
  let next_token: number = 0;
  let cur_token_length: number = 0;
  let cur_yylloc: number = 0;
  // Get next token --- we might already have it
  if (yyextra.have_lookahead) {
    cur_token = yyextra.lookahead_token;
    lvalp.$set(yyextra.lookahead_yylval);
    llocp[0] = yyextra.lookahead_yylloc;
    if (yyextra.lookahead_end) {
      yyextra.lookahead_end.$put(0, yyextra.lookahead_hold_char);
    }
    yyextra.have_lookahead = false;
  } else {
    cur_token = core_yylex(lvalp, llocp, yyscanner);
  }
  // If this token isn't one that requires lookahead, just return it.  If it
  // does, determine the token length.  (We could get that via strlen(), but
  // since we have such a small set of possibilities, hardwiring seems
  // feasible and more efficient --- at least for the fixed-length cases.)
  switch (cur_token) {
    case FORMAT:
      cur_token_length = 6;
      break;
    case NOT:
      cur_token_length = 3;
      break;
    case NULLS_P:
      cur_token_length = 5;
      break;
    case WITH:
      cur_token_length = 4;
      break;
    case UIDENT:
    case USCONST:
      cur_token_length = strlen(yyextra.scanbuf.$add(llocp[0])) | 0;
      break;
    case WITHOUT:
      cur_token_length = 7;
      break;
    default:
      return cur_token;
  }
  // Identify end+1 of current token.  core_yylex() has temporarily stored a
  // '\0' here, and will undo that when we call it again.  We need to redo
  // it to fully revert the lookahead call for error reporting purposes.
  yyextra.lookahead_end = yyextra.scanbuf.$add(llocp[0] + cur_token_length);
  // Save and restore *llocp around the call.  It might look like we could
  // avoid this by just passing &lookahead_yylloc to core_yylex(), but that
  // does not work because flex actually holds onto the last-passed pointer
  // internally, and will use that for error reporting.  We need any error
  // reports to point to the current token, not the next one.
  cur_yylloc = llocp[0];
  // Get next token, saving outputs into lookahead variables
  next_token = core_yylex(yyextra.lookahead_yylval, llocp, yyscanner);
  yyextra.lookahead_token = next_token;
  yyextra.lookahead_yylloc = llocp[0];
  llocp[0] = cur_yylloc;
  // Now revert the un-truncation of the current token
  yyextra.lookahead_hold_char = yyextra.lookahead_end.$i8(0);
  yyextra.lookahead_end.$put(0, 0 /* \x0 */);
  yyextra.have_lookahead = true;
  // Replace cur_token if needed, based on lookahead
  switch (cur_token) {
    case FORMAT:
      // Replace FORMAT by FORMAT_LA if it's followed by JSON
      switch (next_token) {
        case JSON:
          cur_token = FORMAT_LA;
          break;
      }
      break;
    case NOT:
      // Replace NOT by NOT_LA if it's followed by BETWEEN, IN, etc
      switch (next_token) {
        case BETWEEN:
        case IN_P:
        case LIKE:
        case ILIKE:
        case SIMILAR:
          cur_token = NOT_LA;
          break;
      }
      break;
    case NULLS_P:
      // Replace NULLS_P by NULLS_LA if it's followed by FIRST or LAST
      switch (next_token) {
        case FIRST_P:
        case LAST_P:
          cur_token = NULLS_LA;
          break;
      }
      break;
    case WITH:
      // Replace WITH by WITH_LA if it's followed by TIME or ORDINALITY
      switch (next_token) {
        case TIME:
        case ORDINALITY:
          cur_token = WITH_LA;
          break;
      }
      break;
    case WITHOUT:
      // Replace WITHOUT by WITHOUT_LA if it's followed by TIME
      switch (next_token) {
        case TIME:
          cur_token = WITHOUT_LA;
          break;
      }
      break;
    case UIDENT:
    case USCONST:
      // Look ahead for UESCAPE
      if (next_token === UESCAPE) {
        // Yup, so get third token, which had better be SCONST
        let escstr: Ptr = null;
        // Again save and restore *llocp
        cur_yylloc = llocp[0];
        // Un-truncate current token so errors point to third token
        yyextra.lookahead_end.$put(0, yyextra.lookahead_hold_char);
        // Get third token
        next_token = core_yylex(yyextra.lookahead_yylval, llocp, yyscanner);
        // If we throw error here, it will point to third token
        if (next_token !== SCONST) {
          scanner_yyerror($("UESCAPE must be followed by a simple string literal"), yyscanner);
        }
        escstr = yyextra.lookahead_yylval.str;
        if (strlen(escstr) !== 1 || !check_uescapechar(escstr.$m.i8[escstr.$o] & 0xff)) {
          scanner_yyerror($("invalid Unicode escape character"), yyscanner);
        }
        // Now restore *llocp; errors will point to first token
        llocp[0] = cur_yylloc;
        // Apply Unicode conversion
        lvalp.str = str_udeescape(lvalp.str, escstr.$m.i8[escstr.$o], llocp[0], yyscanner);
        // We don't need to revert the un-truncation of UESCAPE.  What
        // we do want to do is clear have_lookahead, thereby consuming
        // all three tokens.
        yyextra.have_lookahead = false;
      } else {
        // No UESCAPE, so convert using default escape character
        lvalp.str = str_udeescape(lvalp.str, 92 /* '\' */, llocp[0], yyscanner);
      }
      if (cur_token === UIDENT) {
        // It's an identifier, so truncate as appropriate
        truncate_identifier(lvalp.str, strlen(lvalp.str) | 0, true);
        cur_token = IDENT;
      } else if (cur_token === USCONST) {
        cur_token = SCONST;
      }
      break;
  }
  return cur_token;
}

/** convert hex digit (caller should have verified that) to value */
export function hexval(c: number): number {
  if (c >= 48 /* '0' */ && c <= 57 /* '9' */) {
    return c - 48 /* '0' */ >>> 0;
  }
  if (c >= 97 /* 'a' */ && c <= 102 /* 'f' */) {
    return c - 97 /* 'a' */ + 0xa >>> 0;
  }
  if (c >= 65 /* 'A' */ && c <= 70 /* 'F' */) {
    return c - 65 /* 'A' */ + 0xa >>> 0;
  }
  throw elog(21, $c, 336, 'hexval')("invalid hexadecimal digit");
  return 0; // not reached
}

/** is Unicode code point acceptable? */
export function check_unicode_value(c: number): void {
  if (!is_valid_unicode_codepoint(c)) {
    throw ereport(21, $c, 345, 'check_unicode_value')(errcode(16801924), errmsg("invalid Unicode escape value"));
  }
}

/** is 'escape' acceptable as Unicode escape character (UESCAPE syntax) ? */
export function check_uescapechar(escape: number): boolean {
  if ((__ctype_b_loc()[0][escape] & _ISxdigit) !== 0 || escape === 43 /* '+' */ || escape === 39 /* ''' */ || escape === 34 /* '"' */ || scanner_isspace(toInt8(escape))) {
    return false;
  } else {
    return true;
  }
}

/**
 * Process Unicode escapes in "str", producing a palloc'd plain string
 *
 * escape: the escape character to use
 * position: start position of U&'' or U&"" string token
 * yyscanner: context information needed for error reports
 */
export function str_udeescape(str: Ptr, escape: number, position: number, yyscanner: any): Ptr {
  let $tmp: Ptr;
  let in_$: Mem = null, in_ = 0;
  let new_: Ptr = null;
  let out$: Mem = null, out = 0;
  let new_len: number = 0;
  let pair_first: number = 0;
  let scbstate: ScannerCallbackState;
  invalid_pair: {
    pair_first = 0;
    scbstate = new ScannerCallbackState();
    // Guesstimate that result will be no longer than input, but allow enough
    // padding for Unicode conversion.
    new_len = strlen(str) + MAX_UNICODE_EQUIVALENT_STRING + 1;
    new_ = palloc(new_len);
    in_$ = memOf(str), in_ = offOf(str);
    out$ = memOf(new_), out = offOf(new_);
    while (in_$.i8[in_]) {
      // Enlarge string if needed
      const out_dist: number = out - new_.$o;
      if (out_dist > new_len - (MAX_UNICODE_EQUIVALENT_STRING + 1)) {
        new_len *= 2;
        new_ = repalloc(new_, new_len);
        out$ = memOf($tmp = new_.$add(out_dist)), out = offOf($tmp);
      }
      if (in_$.i8[in_] === escape) {
        // Any errors reported while processing this escape sequence will
        // have an error cursor pointing at the escape.
        setup_scanner_errposition_callback(scbstate, yyscanner, in_ - str.$o + position + 3 | 0); // 3 for U&"
        if (in_$.i8[in_ + 1] === escape) {
          if (pair_first) {
            break invalid_pair;
          }
          out$.i8[out++] = escape;
          in_ += 2;
        } else if ((__ctype_b_loc()[0][in_$.i8[in_ + 1] & 0xff] & _ISxdigit) !== 0 && (__ctype_b_loc()[0][in_$.i8[in_ + 2] & 0xff] & _ISxdigit) !== 0 && (__ctype_b_loc()[0][in_$.i8[in_ + 3] & 0xff] & _ISxdigit) !== 0 && (__ctype_b_loc()[0][in_$.i8[in_ + 4] & 0xff] & _ISxdigit) !== 0) {
          let unicode: number = 0;
          unicode = (((((((hexval(in_$.i8[in_ + 1] & 0xff) << 12) >>> 0) + ((hexval(in_$.i8[in_ + 2] & 0xff) << 8) >>> 0)) >>> 0) + ((hexval(in_$.i8[in_ + 3] & 0xff) << 4) >>> 0)) >>> 0) + hexval(in_$.i8[in_ + 4] & 0xff)) >>> 0;
          check_unicode_value(unicode);
          if (pair_first) {
            if (is_utf16_surrogate_second(unicode)) {
              unicode = surrogate_pair_to_codepoint(pair_first, unicode & 0xffff);
              pair_first = 0;
            } else {
              break invalid_pair;
            }
          } else if (is_utf16_surrogate_second(unicode)) {
            break invalid_pair;
          }
          if (is_utf16_surrogate_first(unicode)) {
            pair_first = unicode & 0xffff;
          } else {
            pg_unicode_to_server(unicode, ptrTo(out$, out));
            out += strlen(ptrTo(out$, out));
          }
          in_ += 5;
        } else if (in_$.i8[in_ + 1] === 43 /* '+' */ && (__ctype_b_loc()[0][in_$.i8[in_ + 2] & 0xff] & _ISxdigit) !== 0 && (__ctype_b_loc()[0][in_$.i8[in_ + 3] & 0xff] & _ISxdigit) !== 0 && (__ctype_b_loc()[0][in_$.i8[in_ + 4] & 0xff] & _ISxdigit) !== 0 && (__ctype_b_loc()[0][in_$.i8[in_ + 5] & 0xff] & _ISxdigit) !== 0 && (__ctype_b_loc()[0][in_$.i8[in_ + 6] & 0xff] & _ISxdigit) !== 0 && (__ctype_b_loc()[0][in_$.i8[in_ + 7] & 0xff] & _ISxdigit) !== 0) {
          let unicode: number = 0;
          unicode = (((((((((((hexval(in_$.i8[in_ + 2] & 0xff) << 20) >>> 0) + ((hexval(in_$.i8[in_ + 3] & 0xff) << 16) >>> 0)) >>> 0) + ((hexval(in_$.i8[in_ + 4] & 0xff) << 12) >>> 0)) >>> 0) + ((hexval(in_$.i8[in_ + 5] & 0xff) << 8) >>> 0)) >>> 0) + ((hexval(in_$.i8[in_ + 6] & 0xff) << 4) >>> 0)) >>> 0) + hexval(in_$.i8[in_ + 7] & 0xff)) >>> 0;
          check_unicode_value(unicode);
          if (pair_first) {
            if (is_utf16_surrogate_second(unicode)) {
              unicode = surrogate_pair_to_codepoint(pair_first, unicode & 0xffff);
              pair_first = 0;
            } else {
              break invalid_pair;
            }
          } else if (is_utf16_surrogate_second(unicode)) {
            break invalid_pair;
          }
          if (is_utf16_surrogate_first(unicode)) {
            pair_first = unicode & 0xffff;
          } else {
            pg_unicode_to_server(unicode, ptrTo(out$, out));
            out += strlen(ptrTo(out$, out));
          }
          in_ += 8;
        } else {
          throw ereport(21, $c, 492, 'str_udeescape')(errcode(16801924), errmsg("invalid Unicode escape"), errhint("Unicode escapes must be \\XXXX or \\+XXXXXX."));
        }
        cancel_scanner_errposition_callback(scbstate);
      } else {
        if (pair_first) {
          break invalid_pair;
        }
        out$.i8[out++] = in_$.i8[in_++];
      }
    }
    // unfinished surrogate pair?
    if (pair_first) {
      break invalid_pair;
    }
    out$.i8[out] = 0 /* \x0 */;
    return new_;
  }
  // We might get here with the error callback active, or not.  Call
  // scanner_errposition to make sure an error cursor appears; if the
  // callback is active, this is duplicative but harmless.
  throw ereport(21, $c, 521, 'str_udeescape')(errcode(16801924), errmsg("invalid Unicode surrogate pair"), scanner_errposition(in_ - str.$o + position + 3 | 0, yyscanner));
  // 3 for U&"
  return null; // keep compiler quiet
}

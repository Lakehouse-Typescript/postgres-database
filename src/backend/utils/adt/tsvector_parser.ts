// tsvector_parser.c
//   Parser for tsvector
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/utils/adt/tsvector_parser.c
import { errcode, errmsg } from '../error/elog.ts';
import { pg_database_encoding_max_length, pg_mblen_cstr } from '../mb/mbutils.ts';
import { _ISdigit, _ISspace } from '../../../include/system.ts';
import { ts_copychar_cstr } from '../../../include/tsearch/ts_locale.inline.ts';
import { P_TSV_IS_TSQUERY, P_TSV_IS_WEB, P_TSV_OPR_IS_DELIM } from '../../../include/tsearch/ts_utils.ts';
import { Arr, Layout, Mem, Ptr, Struct, elemAt, memOf, numbers, offOf, ptrTo, reallocArr, samePtr, typed } from '../../../runtime/c.ts';
import { elog, errsave } from '../../../runtime/error.ts';
import { __ctype_b_loc, atoi } from '../../../runtime/libc.ts';
import { palloc, pfree, repalloc } from '../../../runtime/memory.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { WordEntryPos } from '../../../include/tsearch/ts_type.ts';

export const WAITWORD = 1;
export const WAITENDCMPLX = 4;
export const WAITNEXTCHAR = 3;
export const WAITENDWORD = 2;
export const INPOSINFO = 6;
export const WAITCHARCMPLX = 8;
export const WAITPOSINFO = 5;
export const WAITPOSDELIM = 7;

/**
 * Private state of tsvector parser.  Note that tsquery also uses this code to
 * parse its input, hence the boolean flags.  The oprisdelim and is_tsquery
 * flags are both true or both false in current usage, but we keep them
 * separate for clarity.
 *
 * If oprisdelim is set, the following characters are treated as delimiters
 * (in addition to whitespace): ! | & ( )
 *
 * is_tsquery affects *only* the content of error messages.
 *
 * is_web can be true to further modify tsquery parsing.
 *
 * If escontext is an ErrorSaveContext node, then soft errors can be
 * captured there rather than being thrown.
 */
export class TSVectorParseStateData extends Struct {
  /** next input character */
  prsbuf: Ptr = null;
  /** whole string (used only for errors) */
  bufstart: Ptr = null;
  /** buffer to hold the current word */
  word: Ptr = null;
  /** size in bytes allocated for 'word' */
  len: number = 0;
  /** max bytes per character */
  eml: number = 0;
  /** treat ! | * ( ) as delimiters? */
  oprisdelim: boolean = false;
  /** say "tsquery" not "tsvector" in errors? */
  is_tsquery: boolean = false;
  /** we're in websearch_to_tsquery() */
  is_web: boolean = false;
  /** for soft error reporting */
  escontext: Node = null;
  $copy(s: any): void { this.prsbuf = s.prsbuf; this.bufstart = s.bufstart; this.word = s.word; this.len = s.len; this.eml = s.eml; this.oprisdelim = s.oprisdelim; this.is_tsquery = s.is_tsquery; this.is_web = s.is_web; this.escontext = s.escontext; }
  $clear(): void { this.prsbuf = null; this.bufstart = null; this.word = null; this.len = 0; this.eml = 0; this.oprisdelim = false; this.is_tsquery = false; this.is_web = false; this.escontext = null; }
  static at(p: TSVectorParseStateData, i: number): TSVectorParseStateData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["prsbuf", 0, "ptr", 0], ["bufstart", 8, "ptr", 0], ["word", 16, "ptr", 0], ["len", 24, "i32", 0], ["eml", 28, "i32", 0], ["oprisdelim", 32, "bool", 0], ["is_tsquery", 33, "bool", 0], ["is_web", 34, "bool", 0], ["escontext", 40, "ptr", 0]];
}

/** For error reports. */
const $c = 'tsvector_parser.c';

// Private state of tsvector parser.  Note that tsquery also uses this code to
// parse its input, hence the boolean flags.  The oprisdelim and is_tsquery
// flags are both true or both false in current usage, but we keep them
// separate for clarity.
//
// If oprisdelim is set, the following characters are treated as delimiters
// (in addition to whitespace): ! | & ( )
//
// is_tsquery affects *only* the content of error messages.
//
// is_web can be true to further modify tsquery parsing.
//
// If escontext is an ErrorSaveContext node, then soft errors can be
// captured there rather than being thrown.

// next input character

// whole string (used only for errors)

// buffer to hold the current word

// size in bytes allocated for 'word'

// max bytes per character

// treat ! | * ( ) as delimiters?

// say "tsquery" not "tsvector" in errors?

// we're in websearch_to_tsquery()

// for soft error reporting

/**
 * Initializes a parser state object for the given input string.
 * A bitmask of flags (see ts_utils.h) and an error context object
 * can be provided as well.
 */
export function init_tsvector_parser(input: Ptr, flags: number, escontext: Node): TSVectorParseStateData {
  let state_: TSVectorParseStateData = null;
  state_ = new TSVectorParseStateData();
  state_.prsbuf = input;
  state_.bufstart = input;
  state_.len = 32;
  state_.word = palloc(state_.len);
  state_.eml = pg_database_encoding_max_length();
  state_.oprisdelim = (flags & P_TSV_OPR_IS_DELIM) !== 0;
  state_.is_tsquery = (flags & P_TSV_IS_TSQUERY) !== 0;
  state_.is_web = (flags & P_TSV_IS_WEB) !== 0;
  state_.escontext = escontext;
  return state_;
}

/**
 * Reinitializes parser to parse 'input', instead of previous input.
 *
 * Note that bufstart (the string reported in errors) is not changed.
 */
export function reset_tsvector_parser(state_: TSVectorParseStateData, input: Ptr): void {
  state_.prsbuf = input;
}

/** Shuts down a tsvector parser. */
export function close_tsvector_parser(state_: TSVectorParseStateData): void {
  pfree(state_.word);
  pfree(state_);
}

// increase the size of 'word' if needed to hold one more character

// Fills gettoken_tsvector's output parameters, and returns true

/** State codes used in gettoken_tsvector */
export function prssyntaxerror(state_: TSVectorParseStateData): boolean {
  errsave(state_.escontext, $c, 144, 'prssyntaxerror')?.(errcode(16801924), state_.is_tsquery ? errmsg("syntax error in tsquery: \"%s\"", state_.bufstart) : errmsg("syntax error in tsvector: \"%s\"", state_.bufstart));
  // In soft error situation, return false as convenience for caller
  return false;
}

/**
 * Get next token from string being parsed. Returns true if successful,
 * false if end of input string is reached or soft error.
 *
 * On success, these output parameters are filled in:
 *
 * *strval    pointer to token
 * *lenval    length of *strval
 * *pos_ptr    pointer to a palloc'd array of positions and weights
 *       associated with the token. If the caller is not interested
 *       in the information, NULL can be supplied. Otherwise
 *       the caller is responsible for pfreeing the array.
 * *poslen    number of elements in *pos_ptr
 * *endptr    scan resumption point
 *
 * Pass NULL for any unwanted output parameters.
 *
 * If state->escontext is an ErrorSaveContext, then caller must check
 * SOFT_ERROR_OCCURRED() to determine whether a "false" result means
 * error or normal end-of-string.
 */
export function gettoken_tsvector(state_: TSVectorParseStateData, strval: Arr<Ptr>, lenval: Arr<number>, pos_ptr: Arr<Arr<WordEntryPos>>, poslen: Arr<number>, endptr: Arr<Ptr>): boolean {
  let $tmp: Ptr;
  let oldstate: number = 0;
  let curpos$: Mem = memOf($tmp = state_.word), curpos = offOf($tmp);
  let statecode: number = WAITWORD;
  // pos is for collecting the comma delimited list of positions followed by
  // the actual token.
  let pos: Arr<WordEntryPos> = null;
  let npos: number = 0; // elements of pos used
  let posalen: number = 0; // allocated size of pos
  while (true) {
    if (statecode === WAITWORD) {
      if (state_.prsbuf.$i8(0) === 0 /* \x0 */) {
        return false;
      } else if (!state_.is_web && state_.prsbuf.$u8(0) === 39 /* ''' */) {
        statecode = WAITENDCMPLX;
      } else if (!state_.is_web && state_.prsbuf.$u8(0) === 92 /* '\' */) {
        statecode = WAITNEXTCHAR;
        oldstate = WAITENDWORD;
      } else if (state_.oprisdelim && (state_.prsbuf.$i8(0) === 33 /* '!' */ || state_.prsbuf.$i8(0) === 38 /* '&' */ || state_.prsbuf.$i8(0) === 124 /* '|' */ || state_.prsbuf.$i8(0) === 40 /* '(' */ || state_.prsbuf.$i8(0) === 41 /* ')' */ || state_.prsbuf.$i8(0) === 60 /* '<' */) || state_.is_web && state_.prsbuf.$u8(0) === 34 /* '"' */) {
        return prssyntaxerror(state_);
      } else if ((__ctype_b_loc()[0][state_.prsbuf.$i8(0) & 0xff] & _ISspace) === 0) {
        curpos += ts_copychar_cstr(ptrTo(curpos$, curpos), state_.prsbuf);
        statecode = WAITENDWORD;
      }
    } else if (statecode === WAITNEXTCHAR) {
      if (state_.prsbuf.$i8(0) === 0 /* \x0 */) {
        errsave(state_.escontext, $c, 218, 'gettoken_tsvector')?.(errcode(16801924), errmsg("there is no escaped character: \"%s\"", state_.bufstart));
        return false;
      } else {
        {
          const clen: number = curpos - state_.word.$o | 0;
          if (clen + state_.eml >= state_.len) {
            state_.len = state_.len * 2;
            state_.word = repalloc(state_.word, state_.len);
            curpos$ = memOf($tmp = state_.word.$add(clen)), curpos = offOf($tmp);
          }
        }
        curpos += ts_copychar_cstr(ptrTo(curpos$, curpos), state_.prsbuf);
        statecode = oldstate;
      }
    } else if (statecode === WAITENDWORD) {
      if (!state_.is_web && state_.prsbuf.$u8(0) === 92 /* '\' */) {
        statecode = WAITNEXTCHAR;
        oldstate = WAITENDWORD;
      } else if ((__ctype_b_loc()[0][state_.prsbuf.$i8(0) & 0xff] & _ISspace) !== 0 || state_.prsbuf.$i8(0) === 0 /* \x0 */ || state_.oprisdelim && (state_.prsbuf.$i8(0) === 33 /* '!' */ || state_.prsbuf.$i8(0) === 38 /* '&' */ || state_.prsbuf.$i8(0) === 124 /* '|' */ || state_.prsbuf.$i8(0) === 40 /* '(' */ || state_.prsbuf.$i8(0) === 41 /* ')' */ || state_.prsbuf.$i8(0) === 60 /* '<' */) || state_.is_web && state_.prsbuf.$u8(0) === 34 /* '"' */) {
        {
          const clen: number = curpos - state_.word.$o | 0;
          if (clen + state_.eml >= state_.len) {
            state_.len = state_.len * 2;
            state_.word = repalloc(state_.word, state_.len);
            curpos$ = memOf($tmp = state_.word.$add(clen)), curpos = offOf($tmp);
          }
        }
        if (samePtr(ptrTo(curpos$, curpos), state_.word)) {
          return prssyntaxerror(state_);
        }
        curpos$.i8[curpos] = 0 /* \x0 */;
        if (pos_ptr !== null) {
          pos_ptr[0] = pos;
          poslen[0] = npos;
        } else if (pos !== null) {
          pfree(typed(pos, "u16"));
        }
        if (strval !== null) {
          strval[0] = state_.word;
        }
        if (lenval !== null) {
          lenval[0] = curpos - state_.word.$o | 0;
        }
        if (endptr !== null) {
          endptr[0] = state_.prsbuf;
        }
        return true;
      } else if (state_.prsbuf.$u8(0) === 58 /* ':' */) {
        if (samePtr(ptrTo(curpos$, curpos), state_.word)) {
          return prssyntaxerror(state_);
        }
        curpos$.i8[curpos] = 0 /* \x0 */;
        if (state_.oprisdelim) {
          if (pos_ptr !== null) {
            pos_ptr[0] = pos;
            poslen[0] = npos;
          } else if (pos !== null) {
            pfree(typed(pos, "u16"));
          }
          if (strval !== null) {
            strval[0] = state_.word;
          }
          if (lenval !== null) {
            lenval[0] = curpos - state_.word.$o | 0;
          }
          if (endptr !== null) {
            endptr[0] = state_.prsbuf;
          }
          return true;
        } else {
          statecode = INPOSINFO;
        }
      } else {
        {
          const clen: number = curpos - state_.word.$o | 0;
          if (clen + state_.eml >= state_.len) {
            state_.len = state_.len * 2;
            state_.word = repalloc(state_.word, state_.len);
            curpos$ = memOf($tmp = state_.word.$add(clen)), curpos = offOf($tmp);
          }
        }
        curpos += ts_copychar_cstr(ptrTo(curpos$, curpos), state_.prsbuf);
      }
    } else if (statecode === WAITENDCMPLX) {
      if (!state_.is_web && state_.prsbuf.$u8(0) === 39 /* ''' */) {
        statecode = WAITCHARCMPLX;
      } else if (!state_.is_web && state_.prsbuf.$u8(0) === 92 /* '\' */) {
        statecode = WAITNEXTCHAR;
        oldstate = WAITENDCMPLX;
      } else if (state_.prsbuf.$i8(0) === 0 /* \x0 */) {
        return prssyntaxerror(state_);
      } else {
        {
          const clen: number = curpos - state_.word.$o | 0;
          if (clen + state_.eml >= state_.len) {
            state_.len = state_.len * 2;
            state_.word = repalloc(state_.word, state_.len);
            curpos$ = memOf($tmp = state_.word.$add(clen)), curpos = offOf($tmp);
          }
        }
        curpos += ts_copychar_cstr(ptrTo(curpos$, curpos), state_.prsbuf);
      }
    } else if (statecode === WAITCHARCMPLX) {
      if (!state_.is_web && state_.prsbuf.$u8(0) === 39 /* ''' */) {
        {
          const clen: number = curpos - state_.word.$o | 0;
          if (clen + state_.eml >= state_.len) {
            state_.len = state_.len * 2;
            state_.word = repalloc(state_.word, state_.len);
            curpos$ = memOf($tmp = state_.word.$add(clen)), curpos = offOf($tmp);
          }
        }
        curpos += ts_copychar_cstr(ptrTo(curpos$, curpos), state_.prsbuf);
        statecode = WAITENDCMPLX;
      } else {
        {
          const clen: number = curpos - state_.word.$o | 0;
          if (clen + state_.eml >= state_.len) {
            state_.len = state_.len * 2;
            state_.word = repalloc(state_.word, state_.len);
            curpos$ = memOf($tmp = state_.word.$add(clen)), curpos = offOf($tmp);
          }
        }
        curpos$.i8[curpos] = 0 /* \x0 */;
        if (samePtr(ptrTo(curpos$, curpos), state_.word)) {
          return prssyntaxerror(state_);
        }
        if (state_.oprisdelim) {
          // state->prsbuf+=pg_mblen_cstr(state->prsbuf);
          if (pos_ptr !== null) {
            pos_ptr[0] = pos;
            poslen[0] = npos;
          } else if (pos !== null) {
            pfree(typed(pos, "u16"));
          }
          if (strval !== null) {
            strval[0] = state_.word;
          }
          if (lenval !== null) {
            lenval[0] = curpos - state_.word.$o | 0;
          }
          if (endptr !== null) {
            endptr[0] = state_.prsbuf;
          }
          return true;
        } else {
          statecode = WAITPOSINFO;
        }
        continue;
        // recheck current character
      }
    } else if (statecode === WAITPOSINFO) {
      if (state_.prsbuf.$u8(0) === 58 /* ':' */) {
        statecode = INPOSINFO;
      } else {
        if (pos_ptr !== null) {
          pos_ptr[0] = pos;
          poslen[0] = npos;
        } else if (pos !== null) {
          pfree(typed(pos, "u16"));
        }
        if (strval !== null) {
          strval[0] = state_.word;
        }
        if (lenval !== null) {
          lenval[0] = curpos - state_.word.$o | 0;
        }
        if (endptr !== null) {
          endptr[0] = state_.prsbuf;
        }
        return true;
      }
    } else if (statecode === INPOSINFO) {
      if (__ctype_b_loc()[0][state_.prsbuf.$i8(0) & 0xff] & _ISdigit) {
        if (posalen === 0) {
          posalen = 4;
          pos = numbers(Uint16Array, posalen);
          npos = 0;
        } else if (npos + 1 >= posalen) {
          posalen = posalen * 2;
          pos = reallocArr(pos, "u16", 2 * posalen);
        }
        npos++;
        pos[npos - 1] = (pos[npos - 1] & 0xc000 | (atoi(state_.prsbuf) >= 16384 ? 16383 : atoi(state_.prsbuf)) & 0x3fff) & 0xffff;
        // we cannot get here in tsquery, so no need for 2 errmsgs
        if ((pos[npos - 1] & 0x3fff) === 0) {
          errsave(state_.escontext, $c, 332, 'gettoken_tsvector')?.(errcode(16801924), errmsg("wrong position info in tsvector: \"%s\"", state_.bufstart));
          return false;
        }
        pos[npos - 1] = (0 | pos[npos - 1] & 0x3fff) & 0xffff;
        statecode = WAITPOSDELIM;
      } else {
        return prssyntaxerror(state_);
      }
    } else if (statecode === WAITPOSDELIM) {
      if (state_.prsbuf.$u8(0) === 44 /* ',' */) {
        statecode = INPOSINFO;
      } else if (state_.prsbuf.$u8(0) === 97 /* 'a' */ || state_.prsbuf.$u8(0) === 65 /* 'A' */ || state_.prsbuf.$u8(0) === 42 /* \x2a */) {
        if (pos[npos - 1] >> 14) {
          return prssyntaxerror(state_);
        }
        pos[npos - 1] = (49152 | pos[npos - 1] & 0x3fff) & 0xffff;
      } else if (state_.prsbuf.$u8(0) === 98 /* 'b' */ || state_.prsbuf.$u8(0) === 66 /* 'B' */) {
        if (pos[npos - 1] >> 14) {
          return prssyntaxerror(state_);
        }
        pos[npos - 1] = (32768 | pos[npos - 1] & 0x3fff) & 0xffff;
      } else if (state_.prsbuf.$u8(0) === 99 /* 'c' */ || state_.prsbuf.$u8(0) === 67 /* 'C' */) {
        if (pos[npos - 1] >> 14) {
          return prssyntaxerror(state_);
        }
        pos[npos - 1] = (16384 | pos[npos - 1] & 0x3fff) & 0xffff;
      } else if (state_.prsbuf.$u8(0) === 100 /* 'd' */ || state_.prsbuf.$u8(0) === 68 /* 'D' */) {
        if (pos[npos - 1] >> 14) {
          return prssyntaxerror(state_);
        }
        pos[npos - 1] = (0 | pos[npos - 1] & 0x3fff) & 0xffff;
      } else if ((__ctype_b_loc()[0][state_.prsbuf.$i8(0) & 0xff] & _ISspace) !== 0 || state_.prsbuf.$i8(0) === 0 /* \x0 */) {
        if (pos_ptr !== null) {
          pos_ptr[0] = pos;
          poslen[0] = npos;
        } else if (pos !== null) {
          pfree(typed(pos, "u16"));
        }
        if (strval !== null) {
          strval[0] = state_.word;
        }
        if (lenval !== null) {
          lenval[0] = curpos - state_.word.$o | 0;
        }
        if (endptr !== null) {
          endptr[0] = state_.prsbuf;
        }
        return true;
      } else if ((__ctype_b_loc()[0][state_.prsbuf.$i8(0) & 0xff] & _ISdigit) === 0) {
        return prssyntaxerror(state_);
      }
    } else {
      // internal error
      throw elog(21, $c, 377, 'gettoken_tsvector')("unrecognized state in gettoken_tsvector: %d", statecode);
    }
    // get next char
    state_.prsbuf = state_.prsbuf.$add(pg_mblen_cstr(state_.prsbuf));
  }
}

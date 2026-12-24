// tsquery.c
//   I/O functions for tsquery
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/utils/adt/tsquery.c
import { pq_begintypsend, pq_endtypsend, pq_getmsgint, pq_getmsgstring, pq_sendstring } from '../../libpq/pqformat.ts';
import { lcons } from '../../nodes/list.ts';
import { t_isalnum_cstr } from '../../tsearch/ts_locale.ts';
import { clean_NOT, cleanup_tsquery_stopwords } from './tsquery_cleanup.ts';
import { close_tsvector_parser, gettoken_tsvector, init_tsvector_parser, reset_tsvector_parser } from './tsvector_parser.ts';
import { cstring_to_text, cstring_to_text_with_len } from './varlena.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { pg_crc32_table } from '../hash/pg_crc.ts';
import { pg_database_encoding_max_length, pg_mblen_cstr } from '../mb/mbutils.ts';
import { VARHDRSZ } from '../../../include/c.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { pq_sendint16, pq_sendint32, pq_sendint8 } from '../../../include/libpq/pqformat.inline.ts';
import { T_ErrorSaveContext } from '../../../include/nodes/nodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_length } from '../../../include/nodes/pg_list.inline.ts';
import { ERANGE, _ISdigit, _ISspace } from '../../../include/system.ts';
import { ts_copychar_cstr } from '../../../include/tsearch/ts_locale.inline.ts';
import { HDRSIZETQ, MAXENTRYPOS, MAXSTRLEN, MAXSTRPOS, OP_AND, OP_NOT, OP_OR, OP_PHRASE, QI_OPR, QI_VAL, QI_VALSTOP, QueryItem, QueryOperand, QueryOperator, TSQueryData } from '../../../include/tsearch/ts_type.ts';
import { DatumGetTSQuery, TSQueryGetDatum } from '../../../include/tsearch/ts_type.inline.ts';
import { P_TSQ_PLAIN, P_TSQ_WEB, P_TSV_IS_TSQUERY, P_TSV_IS_WEB, P_TSV_OPR_IS_DELIM } from '../../../include/tsearch/ts_utils.ts';
import { MaxAllocSize } from '../../../include/utils/memutils.ts';
import { pg_strncasecmp } from '../../../port/pgstrcasecmp.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, allocArray, byteBox, elemAt, fieldBox, firstOf, memOf, memcpy, newArray, offOf, ptrTo, reallocOf, samePtr, toInt16, toInt8 } from '../../../runtime/c.ts';
import { CStringGetDatum, DatumGetCString, DatumGetPointer, SET_VARSIZE } from '../../../runtime/datum.ts';
import { elog, ereport, errsave } from '../../../runtime/error.ts';
import { __ctype_b_loc, errno, set_errno, strchr, strlen, strtol } from '../../../runtime/libc.ts';
import { palloc, palloc_mul, pfree, repalloc } from '../../../runtime/memory.ts';
import { pg_sprintf } from '../../../runtime/printf.ts';
import { check_stack_depth } from '../../../runtime/sys.ts';
import type { TSVectorParseStateData } from './tsvector_parser.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { ErrorSaveContext } from '../../../include/nodes/miscnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { PushFunction } from '../../../include/tsearch/ts_utils.ts';
import type { pg_crc32 } from '../../../include/utils/pg_crc.ts';

export const STACKDEPTH = 32;

/** parser's states */

export const WAITOPERAND: number = 1;
export const WAITOPERATOR: number = 2;
export const WAITFIRSTOPERAND: number = 3;

/** token types for parsing */

export const PT_END: number = 0;
export const PT_ERR: number = 1;
export const PT_VAL: number = 2;
export const PT_OPR: number = 3;
export const PT_OPEN: number = 4;
export const PT_CLOSE: number = 5;
export const PHRASE_OPEN: number = 0;
export const PHRASE_DIST: number = 1;
export const PHRASE_CLOSE: number = 2;
export const PHRASE_FINISH: number = 3;

export type ts_parserstate = number;

export type ts_tokentype = number;

export type ts_tokenizer = (a0: TSQueryParserStateData, a1: Ptr, a2: Arr<number>, a3: Arr<Ptr>, a4: Arr<number>, a5: Arr<boolean>) => number;

export class TSQueryParserStateData extends Struct {
  gettoken: (a0: TSQueryParserStateData, a1: Ptr, a2: Arr<number>, a3: Arr<Ptr>, a4: Arr<number>, a5: Arr<boolean>) => number = null;
  /** entire string we are scanning */
  buffer: Ptr = null;
  /** current scan point */
  buf$v: Ptr = null;
  buf$p: Arr<Ptr> = null;
  get buf(): Ptr { const p = this.buf$p; return p === null ? this.buf$v : p[0]; }
  set buf(v: Ptr) { const p = this.buf$p; if (p === null) this.buf$v = v; else p[0] = v; }
  get buf$(): Arr<Ptr> { return (this.buf$p ??= fieldBox(this.buf$v, "ptr")); }
  count: number = 0;
  state: number = 0;
  polstr: List = null;
  op: Ptr = null;
  curop: Ptr = null;
  /** allocated size of op */
  lenop: number = 0;
  /** used size of op */
  sumlen: number = 0;
  valstate: TSVectorParseStateData = null;
  escontext: Node = null;
  $copy(s: any): void { this.gettoken = s.gettoken; this.buffer = s.buffer; this.buf = s.buf; this.count = s.count; this.state = s.state; this.polstr = s.polstr; this.op = s.op; this.curop = s.curop; this.lenop = s.lenop; this.sumlen = s.sumlen; this.valstate = s.valstate; this.escontext = s.escontext; }
  $clear(): void { this.gettoken = null; this.buffer = null; this.buf = null; this.count = 0; this.state = 0; this.polstr = null; this.op = null; this.curop = null; this.lenop = 0; this.sumlen = 0; this.valstate = null; this.escontext = null; }
  static at(p: TSQueryParserStateData, i: number): TSQueryParserStateData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 80;
  static $layout: Layout = [["gettoken", 0, "ptr", 0], ["buffer", 8, "ptr", 0], ["buf", 16, "ptr", 0], ["count", 24, "i32", 0], ["state", 28, "e32", 0], ["polstr", 32, "ptr", 0], ["op", 40, "ptr", 0], ["curop", 48, "ptr", 0], ["lenop", 56, "i32", 0], ["sumlen", 60, "i32", 0], ["valstate", 64, "ptr", 0], ["escontext", 72, "ptr", 0]];
}

export class OperatorElement extends Struct {
  op: number = 0;
  distance: number = 0;
  $copy(s: any): void { this.op = s.op; this.distance = s.distance; }
  $clear(): void { this.op = 0; this.distance = 0; }
  static at(p: OperatorElement, i: number): OperatorElement { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 4;
  static $layout: Layout = [["op", 0, "i8", 0], ["distance", 2, "i16", 0]];
}

/** out function */
export class INFIX extends Struct {
  curpol: QueryItem = null;
  buf: Ptr = null;
  cur: Ptr = null;
  op: Ptr = null;
  buflen: number = 0;
  $copy(s: any): void { this.curpol = s.curpol; this.buf = s.buf; this.cur = s.cur; this.op = s.op; this.buflen = s.buflen; }
  $clear(): void { this.curpol = null; this.buf = null; this.cur = null; this.op = null; this.buflen = 0; }
  static at(p: INFIX, i: number): INFIX { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["curpol", 0, "ptr", 0], ["buf", 8, "ptr", 0], ["cur", 16, "ptr", 0], ["op", 24, "ptr", 0], ["buflen", 32, "i32", 0]];
}

/** For error reports. */
const $c = 'tsquery.c';

// FTS operator priorities, see ts_type.h
export const tsearch_op_priority: Arr<number> = new Int32Array([4, 2, 1, 3]);

// OP_NOT

// OP_AND

// OP_OR

// OP_PHRASE

// parser's states

// token types for parsing

// get token from query string
//
// All arguments except "state" are output arguments.
//
// If return value is PT_OPR, then *operator is filled with an OP_* code
// and *weight will contain a distance value in case of phrase operator.
//
// If return value is PT_VAL, then *lenval, *strval, *weight, and *prefix
// are filled.
//
// If PT_ERR is returned then a soft error has occurred.  If state->escontext
// isn't already filled then this should be reported as a generic parse error.

// Tokenizer used for parsing tsquery

// State of tokenizer function

// entire string we are scanning

// current scan point

// nesting count, incremented by (,
// decremented by )

// polish (prefix) notation in list, filled in by push* functions

// Strings from operands are collected in op. curop is a pointer to the
// end of used space of op.

// allocated size of op

// used size of op

// state for value's parser

// context object for soft errors - must match valstate's escontext

/**
 * subroutine to parse the modifiers (weight and prefix flag currently)
 * part, like ':AB*' of a query.
 */
export function get_modifiers(buf_in: Ptr, weight: Arr<number>, prefix: Arr<boolean>): Ptr {
  let buf$ = memOf(buf_in), buf = offOf(buf_in);
  weight[0] = 0;
  prefix[0] = false;
  if (buf$.u8[buf] !== 58 /* ':' */) {
    return ptrTo(buf$, buf);
  }
  buf++;
  while (buf$.i8[buf] !== 0 && pg_mblen_cstr(ptrTo(buf$, buf)) === 1) {
    switch (buf$.i8[buf]) {
      case 97 /* 'a' */:
      case 65 /* 'A' */:
        weight[0] |= 8;
        break;
      case 98 /* 'b' */:
      case 66 /* 'B' */:
        weight[0] |= 4;
        break;
      case 99 /* 'c' */:
      case 67 /* 'C' */:
        weight[0] |= 2;
        break;
      case 100 /* 'd' */:
      case 68 /* 'D' */:
        weight[0] |= 1;
        break;
      case 42 /* \x2a */:
        prefix[0] = true;
        break;
      default:
        return ptrTo(buf$, buf);
    }
    buf++;
  }
  return ptrTo(buf$, buf);
}

/**
 * Parse phrase operator. The operator
 * may take the following forms:
 *
 *   a <N> b (distance is exactly N lexemes)
 *   a <-> b (default distance = 1)
 *
 * The buffer should begin with '<' char
 */
export function parse_phrase_operator(pstate: TSQueryParserStateData, distance: Arr<number>): boolean {
  let $tmp: Ptr;
  let state_: number = PHRASE_OPEN;
  let ptr$: Mem = memOf($tmp = pstate.buf), ptr = offOf($tmp);
  const endptr = [null] as Arr<Ptr>;
  let l: number = 1; // default distance
  while (ptr$.i8[ptr]) {
    switch (state_) {
      case PHRASE_OPEN:
        if (ptr$.u8[ptr] === 60 /* '<' */) {
          state_ = PHRASE_DIST;
          ptr++;
        } else {
          return false;
        }
        break;
      case PHRASE_DIST:
        if (ptr$.u8[ptr] === 45 /* '-' */) {
          state_ = PHRASE_CLOSE;
          ptr++;
          continue;
        }
        if ((__ctype_b_loc()[0][ptr$.i8[ptr] & 0xff] & _ISdigit) === 0) {
          return false;
        }
        set_errno(0);
        l = strtol(ptrTo(ptr$, ptr), endptr, 10);
        if (samePtr(ptrTo(ptr$, ptr), endptr[0])) {
          return false;
        } else if (errno === ERANGE || l < 0 || l > MAXENTRYPOS) {
          errsave(pstate.escontext, $c, 208, 'parse_phrase_operator')?.(errcode(50856066), errmsg("distance in phrase operator must be an integer value between zero and %d inclusive", 16384));
          return false;
        } else {
          state_ = PHRASE_CLOSE;
          ptr$ = memOf($tmp = endptr[0]), ptr = offOf($tmp);
        }
        break;
      case PHRASE_CLOSE:
        if (ptr$.u8[ptr] === 62 /* '>' */) {
          state_ = PHRASE_FINISH;
          ptr++;
        } else {
          return false;
        }
        break;
      case PHRASE_FINISH:
        distance[0] = toInt16(l);
        pstate.buf = ptrTo(ptr$, ptr);
        return true;
    }
  }
  return false;
}

/**
 * Parse OR operator used in websearch_to_tsquery(), returns true if we
 * believe that "OR" literal could be an operator OR
 */
export function parse_or_operator(pstate: TSQueryParserStateData): boolean {
  let $tmp: Ptr;
  let ptr$: Mem = memOf($tmp = pstate.buf), ptr = offOf($tmp);
  // it should begin with "OR" literal
  if (pg_strncasecmp(ptrTo(ptr$, ptr), $("or"), 2) !== 0) {
    return false;
  }
  ptr += 2;
  // it shouldn't be a part of any word but somewhere later it should be
  // some operand
  if (ptr$.i8[ptr] === 0 /* \x0 */) {
    // no operand
    return false;
  }
  // it shouldn't be a part of any word
  if (ptr$.u8[ptr] === 45 /* '-' */ || ptr$.u8[ptr] === 95 /* '_' */ || t_isalnum_cstr(ptrTo(ptr$, ptr)) !== 0) {
    return false;
  }
  for (;;) {
    ptr += pg_mblen_cstr(ptrTo(ptr$, ptr));
    if (ptr$.i8[ptr] === 0 /* \x0 */) {
      // got end of string without operand
      return false;
    }
    // Suppose, we found an operand, but could be a not correct operand.
    // So we still treat OR literal as operation with possibly incorrect
    // operand and will not search it as lexeme
    if ((__ctype_b_loc()[0][ptr$.i8[ptr] & 0xff] & _ISspace) === 0) {
      break;
    }
  }
  pstate.buf = pstate.buf.$add(2);
  return true;
}

export function gettoken_query_standard(state_: TSQueryParserStateData, operator: Ptr, lenval: Arr<number>, strval: Arr<Ptr>, weight: Arr<number>, prefix: Arr<boolean>): number {
  weight[0] = 0;
  prefix[0] = false;
  while (true) {
    switch (state_.state) {
      case WAITFIRSTOPERAND:
      case WAITOPERAND:
        if (state_.buf.$u8(0) === 33 /* '!' */) {
          state_.buf = state_.buf.$add(1);
          state_.state = WAITOPERAND;
          operator.$m.i8[operator.$o] = OP_NOT;
          return PT_OPR;
        } else if (state_.buf.$u8(0) === 40 /* '(' */) {
          state_.buf = state_.buf.$add(1);
          state_.state = WAITOPERAND;
          state_.count++;
          return PT_OPEN;
        } else if (state_.buf.$u8(0) === 58 /* ':' */) {
          // generic syntax error message is fine
          return PT_ERR;
        } else if ((__ctype_b_loc()[0][state_.buf.$i8(0) & 0xff] & _ISspace) === 0) {
          // We rely on the tsvector parser to parse the value for
          // us
          reset_tsvector_parser(state_.valstate, state_.buf);
          if (gettoken_tsvector(state_.valstate, strval, lenval, null, null, state_.buf$)) {
            state_.buf = get_modifiers(state_.buf, weight, prefix);
            state_.state = WAITOPERATOR;
            return PT_VAL;
          } else if (state_.escontext !== null && state_.escontext.type === T_ErrorSaveContext && (state_.escontext as any as ErrorSaveContext).error_occurred) {
            // gettoken_tsvector reported a soft error
            return PT_ERR;
          } else if (state_.state === WAITFIRSTOPERAND) {
            return PT_END;
          } else {
            errsave(state_.escontext, $c, 342, 'gettoken_query_standard')?.(errcode(16801924), errmsg("no operand in tsquery: \"%s\"", state_.buffer));
            return PT_ERR;
          }
        }
        break;
      case WAITOPERATOR:
        if (state_.buf.$u8(0) === 38 /* '&' */) {
          state_.buf = state_.buf.$add(1);
          state_.state = WAITOPERAND;
          operator.$m.i8[operator.$o] = OP_AND;
          return PT_OPR;
        } else if (state_.buf.$u8(0) === 124 /* '|' */) {
          state_.buf = state_.buf.$add(1);
          state_.state = WAITOPERAND;
          operator.$m.i8[operator.$o] = OP_OR;
          return PT_OPR;
        } else if (parse_phrase_operator(state_, weight)) {
          // weight var is used as storage for distance
          state_.state = WAITOPERAND;
          operator.$m.i8[operator.$o] = OP_PHRASE;
          return PT_OPR;
        } else if (state_.escontext !== null && state_.escontext.type === T_ErrorSaveContext && (state_.escontext as any as ErrorSaveContext).error_occurred) {
          // parse_phrase_operator reported a soft error
          return PT_ERR;
        } else if (state_.buf.$u8(0) === 41 /* ')' */) {
          state_.buf = state_.buf.$add(1);
          state_.count--;
          return (state_.count < 0 ? PT_ERR : PT_CLOSE) >>> 0;
        } else if (state_.buf.$i8(0) === 0 /* \x0 */) {
          return (state_.count ? PT_ERR : PT_END) >>> 0;
        } else if ((__ctype_b_loc()[0][state_.buf.$i8(0) & 0xff] & _ISspace) === 0) {
          return PT_ERR;
        }
        break;
    }
    state_.buf = state_.buf.$add(pg_mblen_cstr(state_.buf));
  }
}

export function gettoken_query_websearch(state_: TSQueryParserStateData, operator: Ptr, lenval: Arr<number>, strval: Arr<Ptr>, weight: Arr<number>, prefix: Arr<boolean>): number {
  weight[0] = 0;
  prefix[0] = false;
  while (true) {
    switch (state_.state) {
      case WAITFIRSTOPERAND:
      case WAITOPERAND:
        if (state_.buf.$u8(0) === 45 /* '-' */) {
          state_.buf = state_.buf.$add(1);
          state_.state = WAITOPERAND;
          operator.$m.i8[operator.$o] = OP_NOT;
          return PT_OPR;
        } else if (state_.buf.$u8(0) === 34 /* '"' */) {
          // Everything in quotes is processed as a single token
          // skip opening quote
          state_.buf = state_.buf.$add(1);
          strval[0] = state_.buf;
          // iterate to the closing quote or end of the string
          while (state_.buf.$i8(0) !== 0 /* \x0 */ && state_.buf.$u8(0) !== 34 /* '"' */) {
            state_.buf = state_.buf.$add(1);
          }
          lenval[0] = state_.buf.$o - strval[0].$o | 0;
          // skip closing quote if not end of the string
          if (state_.buf.$i8(0) !== 0 /* \x0 */) {
            state_.buf = state_.buf.$add(1);
          }
          state_.state = WAITOPERATOR;
          state_.count++;
          return PT_VAL;
        } else if (state_.buf.$i8(0) === 33 /* '!' */ || state_.buf.$i8(0) === 38 /* '&' */ || state_.buf.$i8(0) === 124 /* '|' */ || state_.buf.$i8(0) === 40 /* '(' */ || state_.buf.$i8(0) === 41 /* ')' */ || state_.buf.$i8(0) === 60 /* '<' */) {
          // ignore, else gettoken_tsvector() will raise an error
          state_.buf = state_.buf.$add(1);
          state_.state = WAITOPERAND;
          continue;
        } else if ((__ctype_b_loc()[0][state_.buf.$i8(0) & 0xff] & _ISspace) === 0) {
          // We rely on the tsvector parser to parse the value for
          // us
          reset_tsvector_parser(state_.valstate, state_.buf);
          if (gettoken_tsvector(state_.valstate, strval, lenval, null, null, state_.buf$)) {
            state_.state = WAITOPERATOR;
            return PT_VAL;
          } else if (state_.escontext !== null && state_.escontext.type === T_ErrorSaveContext && (state_.escontext as any as ErrorSaveContext).error_occurred) {
            // gettoken_tsvector reported a soft error
            return PT_ERR;
          } else if (state_.state === WAITFIRSTOPERAND) {
            return PT_END;
          } else {
            // finally, we have to provide an operand
            pushStop(state_);
            return PT_END;
          }
        }
        break;
      case WAITOPERATOR:
        if (state_.buf.$i8(0) === 0 /* \x0 */) {
          return PT_END;
        } else if (parse_or_operator(state_)) {
          state_.state = WAITOPERAND;
          operator.$m.i8[operator.$o] = OP_OR;
          return PT_OPR;
        } else if (state_.buf.$i8(0) === 33 /* '!' */ || state_.buf.$i8(0) === 38 /* '&' */ || state_.buf.$i8(0) === 124 /* '|' */ || state_.buf.$i8(0) === 40 /* '(' */ || state_.buf.$i8(0) === 41 /* ')' */ || state_.buf.$i8(0) === 60 /* '<' */) {
          // ignore other operators in this state too
          state_.buf = state_.buf.$add(1);
          continue;
        } else if ((__ctype_b_loc()[0][state_.buf.$i8(0) & 0xff] & _ISspace) === 0) {
          // insert implicit AND between operands
          state_.state = WAITOPERAND;
          operator.$m.i8[operator.$o] = OP_AND;
          return PT_OPR;
        }
        break;
    }
    state_.buf = state_.buf.$add(pg_mblen_cstr(state_.buf));
  }
}

export function gettoken_query_plain(state_: TSQueryParserStateData, operator: Ptr, lenval: Arr<number>, strval: Arr<Ptr>, weight: Arr<number>, prefix: Arr<boolean>): number {
  weight[0] = 0;
  prefix[0] = false;
  if (state_.buf.$i8(0) === 0 /* \x0 */) {
    return PT_END;
  }
  strval[0] = state_.buf;
  lenval[0] = strlen(state_.buf) | 0;
  state_.buf = state_.buf.$add(lenval[0]);
  state_.count++;
  return PT_VAL;
}

/** Push an operator to state->polstr */
export function pushOperator(state_: TSQueryParserStateData, oper: number, distance: number): void {
  let tmp: QueryOperator = null;
  tmp = QueryOperator.palloc();
  tmp.type = QI_OPR;
  tmp.oper = oper;
  tmp.distance = toInt16(oper === OP_PHRASE ? distance : 0);
  // left is filled in later with findoprnd
  state_.polstr = lcons(tmp, state_.polstr);
}

export function pushValue_internal(state_: TSQueryParserStateData, valcrc: pg_crc32, distance: number, lenval: number, weight: number, prefix: boolean): void {
  let tmp: QueryOperand = null;
  if (distance > MAXSTRPOS) {
    errsave(state_.escontext, $c, 552, 'pushValue_internal')?.(errcode(261), errmsg("value is too big in tsquery: \"%s\"", state_.buffer));
    return;
  }
  if (lenval > MAXSTRLEN) {
    errsave(state_.escontext, $c, 557, 'pushValue_internal')?.(errcode(261), errmsg("operand is too long in tsquery: \"%s\"", state_.buffer));
    return;
  }
  tmp = QueryOperand.palloc();
  tmp.type = QI_VAL;
  tmp.weight = weight & 0xff;
  tmp.prefix = prefix;
  tmp.valcrc = valcrc | 0;
  tmp.length = lenval >>> 0;
  tmp.distance = distance >>> 0;
  state_.polstr = lcons(tmp, state_.polstr);
}

/**
 * Push an operand to state->polstr.
 *
 * strval must point to a string equal to state->curop. lenval is the length
 * of the string.
 */
export function pushValue(state_: TSQueryParserStateData, strval: Ptr, lenval: number, weight: number, prefix: boolean): void {
  let valcrc: pg_crc32 = 0;
  if (lenval > MAXSTRLEN) {
    errsave(state_.escontext, $c, 585, 'pushValue')?.(errcode(261), errmsg("word is too long in tsquery: \"%s\"", state_.buffer));
    return;
  }
  valcrc = 0xffffffff;
  {
    let __data$: Mem = memOf(strval), __data = offOf(strval);
    let __len: number = lenval >>> 0;
    while (__len-- > 0) {
      const __tab_index: number = ((valcrc >>> 24 | 0) ^ __data$.u8[__data++]) & 0xff;
      valcrc = (pg_crc32_table[__tab_index] ^ (valcrc << 8) >>> 0) >>> 0;
    }
  }
  valcrc = (valcrc ^ 0xffffffff) >>> 0;
  pushValue_internal(state_, valcrc, state_.curop.$o - state_.op.$o | 0, lenval, weight, prefix);
  // append the value string to state.op, enlarging buffer if needed first
  while (state_.curop.$o - state_.op.$o + lenval + 1 >= state_.lenop) {
    const used: number = state_.curop.$o - state_.op.$o | 0;
    state_.lenop = state_.lenop * 2;
    state_.op = repalloc(state_.op, state_.lenop);
    state_.curop = state_.op.$add(used);
  }
  memcpy(state_.curop, strval, lenval);
  state_.curop = state_.curop.$add(lenval);
  state_.curop.$put(0, 0 /* \x0 */);
  state_.curop = state_.curop.$add(1);
  state_.sumlen += lenval + 1; // \0
}

/** Push a stopword placeholder to state->polstr */
export function pushStop(state_: TSQueryParserStateData): void {
  let tmp: QueryOperand = null;
  tmp = QueryOperand.palloc();
  tmp.type = QI_VALSTOP;
  state_.polstr = lcons(tmp, state_.polstr);
}

export function pushOpStack(state_: TSQueryParserStateData, stack: OperatorElement, lenstack: Arr<number>, op: number, distance: number): void {
  if (lenstack[0] >= STACKDEPTH) {
    errsave(state_.escontext, $c, 641, 'pushOpStack')?.(errcode(261), errmsg("tsquery is too complex"));
    return;
  }
  OperatorElement.at(stack, lenstack[0]).op = op;
  OperatorElement.at(stack, lenstack[0]).distance = distance;
  lenstack[0]++;
}

export function cleanOpStack(state_: TSQueryParserStateData, stack: OperatorElement, lenstack: Arr<number>, op: number): void {
  const opPriority: number = tsearch_op_priority[op - 1];
  while (lenstack[0]) {
    // NOT is right associative unlike to others
    if (op !== OP_NOT && opPriority > tsearch_op_priority[OperatorElement.at(stack, lenstack[0] - 1).op - 1] || op === OP_NOT && opPriority >= tsearch_op_priority[OperatorElement.at(stack, lenstack[0] - 1).op - 1]) {
      break;
    }
    lenstack[0]--;
    pushOperator(state_, OperatorElement.at(stack, lenstack[0]).op, OperatorElement.at(stack, lenstack[0]).distance);
  }
}

/**
 * Make polish (prefix) notation of query.
 *
 * See parse_tsquery for explanation of pushval.
 */
export function makepol(state_: TSQueryParserStateData, pushval: PushFunction, opaque: any): void {
  const operator = byteBox(0);
  let type: number = 0;
  const lenval = [0];
  const strval = [null] as Arr<Ptr>;
  const lenstack = [0];
  const weight = [0];
  const prefix = [false];
  // since this function recurses, it could be driven to stack overflow
  check_stack_depth();
  const opstack = allocArray(OperatorElement, 32);
  while ((type = state_.gettoken(state_, operator, lenval, strval, weight, prefix)) !== PT_END) {
    switch (type) {
      case PT_VAL:
        pushval(opaque, state_, strval[0], lenval[0], weight[0], prefix[0]);
        break;
      case PT_OPR:
        cleanOpStack(state_, firstOf(opstack), lenstack, operator.$m.i8[operator.$o]);
        pushOpStack(state_, firstOf(opstack), lenstack, operator.$m.i8[operator.$o], weight[0]);
        break;
      case PT_OPEN:
        makepol(state_, pushval, opaque);
        break;
      case PT_CLOSE:
        cleanOpStack(state_, firstOf(opstack), lenstack, OP_OR); // lowest
        return;
      case PT_ERR:
      default:
        // don't overwrite a soft error saved by gettoken function
        if (!(state_.escontext !== null && state_.escontext.type === T_ErrorSaveContext && (state_.escontext as any as ErrorSaveContext).error_occurred)) {
          errsave(state_.escontext, $c, 715, 'makepol')?.(errcode(16801924), errmsg("syntax error in tsquery: \"%s\"", state_.buffer));
        }
        return;
    }
    // detect soft error in pushval, pushOpStack, or recursion
    if (state_.escontext !== null && state_.escontext.type === T_ErrorSaveContext && (state_.escontext as any as ErrorSaveContext).error_occurred) {
      return;
    }
  }
  cleanOpStack(state_, firstOf(opstack), lenstack, OP_OR); // lowest
}

export function findoprnd_recurse(ptr: QueryItem, pos: Arr<number>, nnodes: number, needcleanup: Arr<boolean>): void {
  // since this function recurses, it could be driven to stack overflow.
  check_stack_depth();
  if (pos[0] >= nnodes >>> 0) {
    throw elog(21, $c, 736, 'findoprnd_recurse')("malformed tsquery: operand not found");
  }
  if (QueryItem.at(ptr, pos[0]).type === QI_VAL) {
    pos[0] = (pos[0] + 1) >>> 0;
  } else if (QueryItem.at(ptr, pos[0]).type === QI_VALSTOP) {
    needcleanup[0] = true; // we'll have to remove stop words
    pos[0] = (pos[0] + 1) >>> 0;
  } else {
    if (QueryItem.at(ptr, pos[0]).qoperator.oper === OP_NOT) {
      QueryItem.at(ptr, pos[0]).qoperator.left = 1; // fixed offset
      pos[0] = (pos[0] + 1) >>> 0;
      // process the only argument
      findoprnd_recurse(ptr, pos, nnodes, needcleanup);
    } else {
      const curitem: QueryOperator = QueryItem.at(ptr, pos[0]).qoperator;
      const tmp: number = pos[0] | 0; // save current position
      pos[0] = (pos[0] + 1) >>> 0;
      // process RIGHT argument
      findoprnd_recurse(ptr, pos, nnodes, needcleanup);
      curitem.left = (pos[0] - (tmp >>> 0)) >>> 0; // set LEFT arg's offset
      // process LEFT argument
      findoprnd_recurse(ptr, pos, nnodes, needcleanup);
    }
  }
}

/**
 * Fill in the left-fields previously left unfilled.
 * The input QueryItems must be in polish (prefix) notation.
 * Also, set *needcleanup to true if there are any QI_VALSTOP nodes.
 */
export function findoprnd(ptr: QueryItem, size: number, needcleanup: Arr<boolean>): void {
  const pos = [0];
  needcleanup[0] = false;
  pos[0] = 0;
  findoprnd_recurse(ptr, pos, size, needcleanup);
  if (pos[0] !== size >>> 0) {
    throw elog(21, $c, 797, 'findoprnd')("malformed tsquery: extra nodes");
  }
}

/**
 * Parse the tsquery stored in "buf".
 *
 * Each value (operand) in the query is passed to pushval. pushval can
 * transform the simple value to an arbitrarily complex expression using
 * pushValue and pushOperator. It must push a single value with pushValue,
 * a complete expression with all operands, or a stopword placeholder
 * with pushStop, otherwise the prefix notation representation will be broken,
 * having an operator with no operand.
 *
 * opaque is passed on to pushval as is, pushval can use it to store its
 * private state.
 *
 * The pushval function can record soft errors via escontext.
 * Callers must check SOFT_ERROR_OCCURRED to detect that.
 *
 * A bitmask of flags (see ts_utils.h) and an error context object
 * can be provided as well.  If a soft error occurs, NULL is returned.
 */
export function parse_tsquery(buf: Ptr, pushval: PushFunction, opaque: any, flags: number, escontext: Node): TSQueryData {
  let i: number = 0;
  let query: TSQueryData = null;
  let commonlen: number = 0;
  let ptr: QueryItem = null;
  let cell: ListCell = null;
  let noisy: boolean = false;
  const needcleanup = [false];
  let tsv_flags: number = P_TSV_OPR_IS_DELIM | P_TSV_IS_TSQUERY;
  // plain should not be used with web
  const state_ = new TSQueryParserStateData();
  // select suitable tokenizer
  if (flags & P_TSQ_PLAIN) {
    state_.gettoken = gettoken_query_plain;
  } else if (flags & P_TSQ_WEB) {
    state_.gettoken = gettoken_query_websearch;
    tsv_flags |= P_TSV_IS_WEB;
  } else {
    state_.gettoken = gettoken_query_standard;
  }
  // emit nuisance NOTICEs only if not doing soft errors
  noisy = !(escontext !== null && escontext.type === T_ErrorSaveContext);
  // init state
  state_.buffer = buf;
  state_.buf = buf;
  state_.count = 0;
  state_.state = WAITFIRSTOPERAND;
  state_.polstr = null;
  state_.escontext = escontext;
  // init value parser's state
  state_.valstate = init_tsvector_parser(state_.buffer, tsv_flags, escontext);
  // init list of operand
  state_.sumlen = 0;
  state_.lenop = 64;
  state_.curop = state_.op = palloc(state_.lenop);
  state_.curop.$put(0, 0 /* \x0 */);
  // parse query & make polish notation (postfix, but in reverse order)
  makepol(state_, pushval, opaque);
  close_tsvector_parser(state_.valstate);
  if (escontext !== null && escontext.type === T_ErrorSaveContext && (escontext as any as ErrorSaveContext).error_occurred) {
    return null;
  }
  if (state_.polstr === null) {
    if (noisy) {
      ereport(18, $c, 882, 'parse_tsquery')?.(errmsg("text-search query doesn't contain lexemes: \"%s\"", state_.buffer));
    }
    query = TSQueryData.palloc(HDRSIZETQ);
    SET_VARSIZE(query, HDRSIZETQ);
    query.size = 0;
    return query;
  }
  if (state_.sumlen > 1073741815 || list_length(state_.polstr) > Math.trunc((1073741815 - state_.sumlen) / QueryItem.$size)) {
    errsave(escontext, $c, 892, 'parse_tsquery')?.(errcode(261), errmsg("tsquery is too large"));
    return null;
  }
  commonlen = 8 + list_length(state_.polstr) * QueryItem.$size + state_.sumlen | 0;
  // Pack the QueryItems in the final TSQuery struct to return to caller
  query = TSQueryData.palloc(commonlen);
  SET_VARSIZE(query, commonlen);
  query.size = list_length(state_.polstr);
  ptr = QueryItem.from(query, 8);
  // Copy QueryItems to TSQuery
  i = 0;
  for (let cell__state = { l: state_.polstr, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const item: QueryItem = QueryItem.of(cell.ptr_value);
    switch (item.type) {
      case QI_VAL:
        memcpy(QueryItem.at(ptr, i), item, QueryOperand.$size);
        break;
      case QI_VALSTOP:
        QueryItem.at(ptr, i).type = QI_VALSTOP;
        break;
      case QI_OPR:
        memcpy(QueryItem.at(ptr, i), item, QueryOperator.$size);
        break;
      default:
        throw elog(21, $c, 921, 'parse_tsquery')("unrecognized QueryItem type: %d", item.type);
    }
    i++;
  }
  // Copy all the operand strings to TSQuery
  memcpy(QueryItem.from(query, 8).$add(query.size * QueryItem.$size), state_.op, state_.sumlen);
  pfree(state_.op);
  // Set left operand pointers for every operator.  While we're at it,
  // detect whether there are any QI_VALSTOP nodes.
  findoprnd(ptr, query.size, needcleanup);
  // If there are QI_VALSTOP nodes, delete them and simplify the tree.
  if (needcleanup[0]) {
    query = cleanup_tsquery_stopwords(query, noisy);
  }
  return query;
}

export function pushval_asis(opaque: any, state_: TSQueryParserStateData, strval: Ptr, lenval: number, weight: number, prefix: boolean): void {
  pushValue(state_, strval, lenval, weight, prefix);
}

/** in without morphology */
export function tsqueryin(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: Ptr = DatumGetCString(fcinfo.args[0].value);
  const escontext: Node = fcinfo.context;
  return TSQueryGetDatum(parse_tsquery(in_, pushval_asis, null, 0, escontext));
}

// out function

// Makes sure inf->buf is large enough for adding 'addsize' bytes

/**
 * recursively traverse the tree and
 * print it in infix (human-readable) form
 */
export function infix(in_: INFIX, parentPriority: number, rightPhraseOp: boolean): void {
  let $tmp: Ptr;
  // since this function recurses, it could be driven to stack overflow.
  check_stack_depth();
  if (in_.curpol.type === QI_VAL) {
    const curpol: QueryOperand = in_.curpol.qoperand;
    let op$: Mem = memOf($tmp = in_.op.$add(curpol.distance | 0)), op = offOf($tmp);
    let clen: number = 0;
    while (in_.cur.$o - in_.buf.$o + ((curpol.length | 0) * (pg_database_encoding_max_length() + 1) + 2 + 6) + 1 >= in_.buflen) {
      const len: number = in_.cur.$o - in_.buf.$o | 0;
      in_.buflen = in_.buflen * 2;
      in_.buf = repalloc(in_.buf, in_.buflen);
      in_.cur = in_.buf.$add(len);
    }
    in_.cur.$put(0, 39 /* ''' */);
    in_.cur = in_.cur.$add(1);
    while (op$.i8[op]) {
      if (op$.u8[op] === 39 /* ''' */) {
        in_.cur.$put(0, 39 /* ''' */);
        in_.cur = in_.cur.$add(1);
      } else if (op$.u8[op] === 92 /* '\' */) {
        in_.cur.$put(0, 92 /* '\' */);
        in_.cur = in_.cur.$add(1);
      }
      clen = ts_copychar_cstr(in_.cur, ptrTo(op$, op));
      op += clen;
      in_.cur = in_.cur.$add(clen);
    }
    in_.cur.$put(0, 39 /* ''' */);
    in_.cur = in_.cur.$add(1);
    if (curpol.weight !== 0 || curpol.prefix) {
      in_.cur.$put(0, 58 /* ':' */);
      in_.cur = in_.cur.$add(1);
      if (curpol.prefix) {
        in_.cur.$put(0, 42 /* \x2a */);
        in_.cur = in_.cur.$add(1);
      }
      if (curpol.weight & 8) {
        in_.cur.$put(0, 65 /* 'A' */);
        in_.cur = in_.cur.$add(1);
      }
      if (curpol.weight & 4) {
        in_.cur.$put(0, 66 /* 'B' */);
        in_.cur = in_.cur.$add(1);
      }
      if (curpol.weight & 2) {
        in_.cur.$put(0, 67 /* 'C' */);
        in_.cur = in_.cur.$add(1);
      }
      if (curpol.weight & 1) {
        in_.cur.$put(0, 68 /* 'D' */);
        in_.cur = in_.cur.$add(1);
      }
    }
    in_.cur.$put(0, 0 /* \x0 */);
    in_.curpol = QueryItem.at(in_.curpol, 1);
  } else if (in_.curpol.qoperator.oper === OP_NOT) {
    const priority: number = tsearch_op_priority[QueryOperator.of(in_.curpol).oper - 1];
    if (priority < parentPriority) {
      while (in_.cur.$o - in_.buf.$o + 2 + 1 >= in_.buflen) {
        const len: number = in_.cur.$o - in_.buf.$o | 0;
        in_.buflen = in_.buflen * 2;
        in_.buf = repalloc(in_.buf, in_.buflen);
        in_.cur = in_.buf.$add(len);
      }
      pg_sprintf(in_.cur, "( ");
      in_.cur = strchr(in_.cur, 0 /* \x0 */);
    }
    while (in_.cur.$o - in_.buf.$o + 1 + 1 >= in_.buflen) {
      const len: number = in_.cur.$o - in_.buf.$o | 0;
      in_.buflen = in_.buflen * 2;
      in_.buf = repalloc(in_.buf, in_.buflen);
      in_.cur = in_.buf.$add(len);
    }
    in_.cur.$put(0, 33 /* '!' */);
    in_.cur = in_.cur.$add(1);
    in_.cur.$put(0, 0 /* \x0 */);
    in_.curpol = QueryItem.at(in_.curpol, 1);
    infix(in_, priority, false);
    if (priority < parentPriority) {
      while (in_.cur.$o - in_.buf.$o + 2 + 1 >= in_.buflen) {
        const len: number = in_.cur.$o - in_.buf.$o | 0;
        in_.buflen = in_.buflen * 2;
        in_.buf = repalloc(in_.buf, in_.buflen);
        in_.cur = in_.buf.$add(len);
      }
      pg_sprintf(in_.cur, " )");
      in_.cur = strchr(in_.cur, 0 /* \x0 */);
    }
  } else {
    const op: number = in_.curpol.qoperator.oper;
    const priority: number = tsearch_op_priority[QueryOperator.of(in_.curpol).oper - 1];
    const distance: number = in_.curpol.qoperator.distance;
    let needParenthesis: boolean = false;
    in_.curpol = QueryItem.at(in_.curpol, 1);
    if (priority < parentPriority || op === OP_PHRASE && rightPhraseOp) {
      // phrase operator depends on order
      needParenthesis = true;
      while (in_.cur.$o - in_.buf.$o + 2 + 1 >= in_.buflen) {
        const len: number = in_.cur.$o - in_.buf.$o | 0;
        in_.buflen = in_.buflen * 2;
        in_.buf = repalloc(in_.buf, in_.buflen);
        in_.cur = in_.buf.$add(len);
      }
      pg_sprintf(in_.cur, "( ");
      in_.cur = strchr(in_.cur, 0 /* \x0 */);
    }
    const nrm = new INFIX();
    nrm.curpol = in_.curpol;
    nrm.op = in_.op;
    nrm.buflen = 16;
    nrm.cur = nrm.buf = palloc_mul(1, nrm.buflen);
    // get right operand
    infix(nrm, priority, op === OP_PHRASE);
    // get & print left operand
    in_.curpol = nrm.curpol;
    infix(in_, priority, false);
    // print operator & right operand
    while (in_.cur.$o - in_.buf.$o + (15 + (nrm.cur.$o - nrm.buf.$o)) + 1 >= in_.buflen) {
      const len: number = in_.cur.$o - in_.buf.$o | 0; // distance
      in_.buflen = in_.buflen * 2;
      in_.buf = repalloc(in_.buf, in_.buflen);
      in_.cur = in_.buf.$add(len);
    }
    switch (op) {
      case OP_OR:
        pg_sprintf(in_.cur, " | %s", nrm.buf);
        break;
      case OP_AND:
        pg_sprintf(in_.cur, " & %s", nrm.buf);
        break;
      case OP_PHRASE:
        if (distance !== 1) {
          pg_sprintf(in_.cur, " <%d> %s", distance, nrm.buf);
        } else {
          pg_sprintf(in_.cur, " <-> %s", nrm.buf);
        }
        break;
      default:
        // OP_NOT is handled in above if-branch
        throw elog(21, $c, 1134, 'infix')("unrecognized operator type: %d", op);
    }
    in_.cur = strchr(in_.cur, 0 /* \x0 */);
    pfree(nrm.buf);
    if (needParenthesis) {
      while (in_.cur.$o - in_.buf.$o + 2 + 1 >= in_.buflen) {
        const len: number = in_.cur.$o - in_.buf.$o | 0;
        in_.buflen = in_.buflen * 2;
        in_.buf = repalloc(in_.buf, in_.buflen);
        in_.cur = in_.buf.$add(len);
      }
      pg_sprintf(in_.cur, " )");
      in_.cur = strchr(in_.cur, 0 /* \x0 */);
    }
  }
}

export function tsqueryout(fcinfo: FunctionCallInfoBaseData): Datum {
  const query: TSQueryData = DatumGetTSQuery(fcinfo.args[0].value);
  if (query.size === 0) {
    const b: Ptr = palloc(1);
    b.$m.i8[b.$o] = 0 /* \x0 */;
    return b ?? 0;
  }
  const nrm = new INFIX();
  nrm.curpol = QueryItem.from(query, 8);
  nrm.buflen = 32;
  nrm.cur = nrm.buf = palloc_mul(1, nrm.buflen);
  nrm.cur.$put(0, 0 /* \x0 */);
  nrm.op = QueryItem.from(query, 8).$add(query.size * QueryItem.$size);
  infix(nrm, -1, false); // lowest priority
  if (!samePtr(query, TSQueryData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(query);
  }
  return CStringGetDatum(nrm.buf);
}

/**
 * Binary Input / Output functions. The binary format is as follows:
 *
 * uint32   number of operators/operands in the query
 *
 * Followed by the operators and operands, in prefix notation. For each
 * operand:
 *
 * uint8  type, QI_VAL
 * uint8  weight
 * uint8  prefix
 *     operand text in client encoding, null-terminated
 *
 * For each operator:
 *
 * uint8  type, QI_OPR
 * uint8  operator, one of OP_AND, OP_PHRASE OP_OR, OP_NOT.
 * uint16  distance (only for OP_PHRASE)
 */
export function tsquerysend(fcinfo: FunctionCallInfoBaseData): Datum {
  const query: TSQueryData = DatumGetTSQuery(fcinfo.args[0].value);
  let i: number = 0;
  let item: QueryItem = QueryItem.from(query, 8);
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendint32(buf, query.size >>> 0);
  for (i = 0; i < query.size; i++) {
    pq_sendint8(buf, item.type & 0xff);
    switch (item.type) {
      case QI_VAL:
        pq_sendint8(buf, item.$m.getU8(item.$o + 1 /* qoperand.weight */));
        pq_sendint8(buf, +item.$m.getBool(item.$o + 2 /* qoperand.prefix */));
        pq_sendstring(buf, QueryItem.from(query, 8).$add((query.size * QueryItem.$size) + (item.qoperand.distance | 0)));
        break;
      case QI_OPR:
        pq_sendint8(buf, item.$m.getI8(item.$o + 1 /* qoperator.oper */) & 0xff);
        if (item.$m.getI8(item.$o + 1 /* qoperator.oper */) === OP_PHRASE) {
          pq_sendint16(buf, item.$m.getI16(item.$o + 2 /* qoperator.distance */) & 0xffff);
        }
        break;
      default:
        throw elog(21, $c, 1219, 'tsquerysend')("unrecognized tsquery node type: %d", item.type);
    }
    item = QueryItem.at(item, 1);
  }
  if (!samePtr(query, TSQueryData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(query);
  }
  return pq_endtypsend(buf) ?? 0;
}

export function tsqueryrecv(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  let query: TSQueryData = null;
  let i: number = 0;
  let len: number = 0;
  let item: QueryItem = null;
  let datalen: number = 0;
  let ptr$: Mem = null, ptr = 0;
  let size: number = 0;
  let operands: Arr<Ptr> = null;
  const needcleanup = [false];
  size = pq_getmsgint(buf, 4);
  if (size > Math.trunc(MaxAllocSize / QueryItem.$size)) {
    throw elog(21, $c, 1245, 'tsqueryrecv')("invalid size of tsquery");
  }
  // Allocate space to temporarily hold operand strings
  operands = newArray(size, null);
  // Allocate space for all the QueryItems.
  len = HDRSIZETQ + QueryItem.$size * size | 0;
  query = TSQueryData.palloc(len);
  query.size = size | 0;
  item = QueryItem.from(query, 8);
  datalen = 0;
  for (i = 0; i >>> 0 < size; i++) {
    item.type = toInt8(pq_getmsgint(buf, 1));
    if (item.type === QI_VAL) {
      let val_len: number = 0;
      // length after recoding to server
      // encoding
      let weight: number = 0;
      let prefix: number = 0;
      let val: Ptr = null;
      let valcrc: pg_crc32 = 0;
      weight = pq_getmsgint(buf, 1) & 0xff;
      prefix = pq_getmsgint(buf, 1) & 0xff;
      val = pq_getmsgstring(buf);
      val_len = strlen(val);
      // Sanity checks
      if (weight > 0xf) {
        throw elog(21, $c, 1278, 'tsqueryrecv')("invalid tsquery: invalid weight bitmap");
      }
      if (val_len === 0) {
        throw elog(21, $c, 1281, 'tsqueryrecv')("invalid tsquery: empty operand");
      }
      if (val_len > MAXSTRLEN) {
        throw elog(21, $c, 1284, 'tsqueryrecv')("invalid tsquery: operand too long");
      }
      if (datalen > MAXSTRPOS) {
        throw elog(21, $c, 1287, 'tsqueryrecv')("invalid tsquery: total operand length exceeded");
      }
      // Looks valid.
      valcrc = 0xffffffff;
      {
        let __data$: Mem = memOf(val), __data = offOf(val);
        let __len: number = val_len >>> 0;
        while (__len-- > 0) {
          const __tab_index: number = ((valcrc >>> 24 | 0) ^ __data$.u8[__data++]) & 0xff;
          valcrc = (pg_crc32_table[__tab_index] ^ (valcrc << 8) >>> 0) >>> 0;
        }
      }
      valcrc = (valcrc ^ 0xffffffff) >>> 0;
      item.$m.setU8(item.$o + 1 /* qoperand.weight */, weight);
      item.$m.setBool(item.$o + 2 /* qoperand.prefix */, prefix ? true : false);
      item.$m.setI32(item.$o + 4 /* qoperand.valcrc */, valcrc | 0);
      item.qoperand.length = val_len >>> 0;
      item.qoperand.distance = datalen >>> 0;
      // Operand strings are copied to the final struct after this loop;
      // here we just collect them to an array
      operands[i] = val;
      datalen = datalen + (val_len + 1) | 0; // + 1 for the '\0' terminator
    } else if (item.type === QI_OPR) {
      let oper: number = 0;
      oper = toInt8(pq_getmsgint(buf, 1));
      if (oper !== OP_NOT && oper !== OP_OR && oper !== OP_AND && oper !== OP_PHRASE) {
        throw elog(21, $c, 1315, 'tsqueryrecv')("invalid tsquery: unrecognized operator type %d", oper);
      }
      if (i >>> 0 === (size - 1) >>> 0) {
        throw elog(21, $c, 1318, 'tsqueryrecv')("invalid pointer to right operand");
      }
      item.$m.setI8(item.$o + 1 /* qoperator.oper */, oper);
      if (oper === OP_PHRASE) {
        const dist: number = pq_getmsgint(buf, 2);
        if (dist > MAXENTRYPOS) {
          throw elog(21, $c, 1326, 'tsqueryrecv')("invalid tsquery: invalid phrase distance %u", dist);
        }
        item.$m.setI16(item.$o + 2 /* qoperator.distance */, toInt16(dist));
      }
    } else {
      throw elog(21, $c, 1332, 'tsqueryrecv')("unrecognized tsquery node type: %d", item.type);
    }
    item = QueryItem.at(item, 1);
  }
  // Enlarge buffer to make room for the operand values.
  query = reallocOf(query, TSQueryData, len + datalen);
  item = QueryItem.from(query, 8);
  ptr$ = memOf($tmp = QueryItem.from(query, 8).$add(query.size * QueryItem.$size)), ptr = offOf($tmp);
  // Fill in the left-pointers. Checks that the tree is well-formed as a
  // side-effect.
  if (size > 0) {
    findoprnd(item, size | 0, needcleanup);
    // Can't have found any QI_VALSTOP nodes
  }
  // Copy operands to output struct
  for (i = 0; i >>> 0 < size; i++) {
    if (item.type === QI_VAL) {
      memcpy(ptrTo(ptr$, ptr), operands[i], (item.qoperand.length | 0) + 1);
      ptr += (item.qoperand.length | 0) + 1;
    }
    item = QueryItem.at(item, 1);
  }
  pfree(operands);
  SET_VARSIZE(query, len + datalen);
  return TSQueryGetDatum(query);
}

/**
 * debug function, used only for view query
 * which will be executed in non-leaf pages in index
 */
export function tsquerytree(fcinfo: FunctionCallInfoBaseData): Datum {
  const query: TSQueryData = DatumGetTSQuery(fcinfo.args[0].value);
  let res: Ptr = null;
  let q: QueryItem = null;
  const len = [0];
  if (query.size === 0) {
    res = palloc(VARHDRSZ);
    SET_VARSIZE(res, VARHDRSZ);
    return res ?? 0;
  }
  q = clean_NOT(QueryItem.from(query, 8), len);
  if (q === null) {
    res = cstring_to_text($("T"));
  } else {
    const nrm = new INFIX();
    nrm.curpol = q;
    nrm.buflen = 32;
    nrm.cur = nrm.buf = palloc_mul(1, nrm.buflen);
    nrm.cur.$put(0, 0 /* \x0 */);
    nrm.op = QueryItem.from(query, 8).$add(query.size * QueryItem.$size);
    infix(nrm, -1, false);
    res = cstring_to_text_with_len(nrm.buf, nrm.cur.$o - nrm.buf.$o | 0);
    pfree(q);
  }
  if (!samePtr(query, TSQueryData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(query);
  }
  return res ?? 0;
}

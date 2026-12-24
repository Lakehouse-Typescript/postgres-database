// to_tsany.c
//   to_ts* function definitions
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/tsearch/to_tsany.c
import { parsetext } from './ts_parse.ts';
import { iterate_json_values, iterate_jsonb_values, parse_jsonb_index_flags } from '../utils/adt/jsonfuncs.ts';
import { parse_tsquery, pushOperator, pushStop, pushValue } from '../utils/adt/tsquery.ts';
import { tsCompareString } from '../utils/adt/tsvector_op.ts';
import { text_to_cstring } from '../utils/adt/varlena.ts';
import { getTSCurrentConfig } from '../utils/cache/ts_cache.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { DirectFunctionCall2Coll, pg_detoast_datum, pg_detoast_datum_packed } from '../utils/fmgr/fmgr.ts';
import { TSL_PREFIX } from '../../include/tsearch/ts_public.ts';
import { MAXENTRYPOS, MAXNUMPOS, MAXSTRLEN, MAXSTRPOS, OP_AND, OP_OR, OP_PHRASE, TSVectorData, WordEntry, WordEntryPosVector } from '../../include/tsearch/ts_type.ts';
import { TSQueryGetDatum, TSVectorGetDatum } from '../../include/tsearch/ts_type.inline.ts';
import { P_TSQ_PLAIN, P_TSQ_WEB, ParsedText, ParsedWord } from '../../include/tsearch/ts_utils.ts';
import { Jsonb } from '../../include/utils/jsonb.ts';
import { DatumGetJsonbP } from '../../include/utils/jsonb.inline.ts';
import { jtiString } from '../../include/utils/jsonfuncs.ts';
import { MaxAllocSize } from '../../include/utils/memutils.ts';
import { Arr, Datum, Layout, Ptr, Struct, alignDown, allocObjs, arrAt, elemAt, indexOf, memcpy, numbers, reallocArr, samePtr, toInt8 } from '../../runtime/c.ts';
import { DatumGetObjectId, DatumGetPointer, ObjectIdGetDatum, SET_VARSIZE, VARDATA_ANY, VARSIZE_ANY_EXHDR } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strncmp } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import { pg_qsort } from '../../runtime/sort.ts';
import type { TSQueryParserStateData } from '../utils/adt/tsquery.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { TSQueryData, WordEntryPos } from '../../include/tsearch/ts_type.ts';

/** Opaque data structure, which is passed by parse_tsquery() to pushval_morph(). */
export class MorphOpaque extends Struct {
  cfg_id: Oid = 0;
  qoperator: number = 0;
  $copy(s: any): void { this.cfg_id = s.cfg_id; this.qoperator = s.qoperator; }
  $clear(): void { this.cfg_id = 0; this.qoperator = 0; }
  static at(p: MorphOpaque, i: number): MorphOpaque { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["cfg_id", 0, "u32", 0], ["qoperator", 4, "i32", 0]];
}

export class TSVectorBuildState extends Struct {
  prs: ParsedText = null;
  cfgId: Oid = 0;
  $copy(s: any): void { this.prs = s.prs; this.cfgId = s.cfgId; }
  $clear(): void { this.prs = null; this.cfgId = 0; }
  static at(p: TSVectorBuildState, i: number): TSVectorBuildState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["prs", 0, "ptr", 0], ["cfgId", 8, "u32", 0]];
}

/** For error reports. */
const $c = 'to_tsany.c';

// Opaque data structure, which is passed by parse_tsquery() to pushval_morph().

/**
 * Single tsquery morph could be parsed into multiple words.  When these
 * words reside in adjacent positions, they are connected using this
 * operator.  Usually, that is OP_PHRASE, which requires word positions of
 * a complex morph to exactly match the tsvector.
 */
export function get_current_ts_config(fcinfo: FunctionCallInfoBaseData): Datum {
  return ObjectIdGetDatum(getTSCurrentConfig(true));
}

/** to_tsvector */
export function compareWORD(a: any, b: any): number {
  let res: number = 0;
  res = tsCompareString(a.word, a.len, b.word, b.len, false);
  if (res === 0) {
    if (a.pos.pos === b.pos.pos) {
      return 0;
    }
    res = a.pos.pos > b.pos.pos ? 1 : -1;
  }
  return res;
}

export function uniqueWORD(a: ParsedWord, l: number): number {
  let ptr: ParsedWord = null;
  let res: ParsedWord = null;
  let tmppos: number = 0;
  if (l === 1) {
    tmppos = a.pos.pos >= 16384 ? 16383 : a.pos.pos;
    a.alen = 2;
    a.pos.apos = numbers(Uint16Array, a.alen);
    a.pos.apos[0] = 1;
    a.pos.apos[1] = tmppos & 0xffff;
    return l;
  }
  res = a;
  ptr = ParsedWord.at(a, 1);
  // Sort words with its positions
  pg_qsort(a, l, ParsedWord.$size, compareWORD);
  // Initialize first word and its first position
  tmppos = a.pos.pos >= 16384 ? 16383 : a.pos.pos;
  a.alen = 2;
  a.pos.apos = numbers(Uint16Array, a.alen);
  a.pos.apos[0] = 1;
  a.pos.apos[1] = tmppos & 0xffff;
  // Summarize position information for each word
  while (indexOf(ptr) - indexOf(a) < l) {
    if (!(ptr.len === res.len && strncmp(ptr.word, res.word, res.len) === 0)) {
      // Got a new word, so put it in result
      res = ParsedWord.at(res, 1);
      res.len = ptr.len;
      res.word = ptr.word;
      tmppos = ptr.pos.pos >= 16384 ? 16383 : ptr.pos.pos;
      res.alen = 2;
      res.pos.apos = numbers(Uint16Array, res.alen);
      res.pos.apos[0] = 1;
      res.pos.apos[1] = tmppos & 0xffff;
    } else {
      // The word already exists, so adjust position information. But
      // before we should check size of position's array, max allowed
      // value for position and uniqueness of position
      pfree(ptr.word);
      if (res.pos.apos[0] < MAXNUMPOS - 1 && res.pos.apos[res.pos.apos[0]] !== MAXENTRYPOS - 1 && res.pos.apos[res.pos.apos[0]] !== (ptr.pos.pos >= 16384 ? 16383 : ptr.pos.pos)) {
        if (res.pos.apos[0] + 1 >= res.alen) {
          res.alen = res.alen * 2 & 0xffff;
          res.pos.apos = reallocArr(res.pos.apos, "u16", 2 * res.alen);
        }
        if (res.pos.apos[0] === 0 || res.pos.apos[res.pos.apos[0]] !== (ptr.pos.pos >= 16384 ? 16383 : ptr.pos.pos)) {
          res.pos.apos[res.pos.apos[0] + 1] = (ptr.pos.pos >= 16384 ? 16383 : ptr.pos.pos) & 0xffff;
          res.pos.apos[0] = res.pos.apos[0] + 1;
        }
      }
    }
    ptr = ParsedWord.at(ptr, 1);
  }
  return indexOf(ParsedWord.at(res, 1)) - indexOf(a) | 0;
}

/**
 * make value of tsvector, given parsed text
 *
 * Note: frees prs->words and subsidiary data.
 */
export function make_tsvector(prs: ParsedText): TSVectorData {
  let i: number = 0;
  let j: number = 0;
  let lenstr: number = 0;
  let totallen: number = 0;
  let in_: TSVectorData = null;
  let ptr: WordEntry = null;
  let str: Ptr = null;
  let stroff: number = 0;
  // Merge duplicate words
  if (prs.curwords > 0) {
    prs.curwords = uniqueWORD(prs.words, prs.curwords);
  }
  // Determine space needed.  Since what we are calculating is equivalent to
  // the size of a portion of the input data structure, lenstr surely can't
  // overflow size_t.
  for (i = 0; i < prs.curwords; i++) {
    const toklen: number = ParsedWord.at(prs.words, i).len;
    // Double-check that caller passed only lexemes of valid lengths
    if (toklen <= 0 || toklen > MAXSTRLEN) {
      throw ereport(21, $c, 191, 'make_tsvector')(errcode(261), errmsg("lexeme is too long for tsvector (%zu bytes, max %zu bytes)", toklen, 2047));
    }
    lenstr += toklen;
    if (ParsedWord.at(prs.words, i).alen) {
      lenstr = alignDown(lenstr + 1, 2);
      lenstr += 2 + ParsedWord.at(prs.words, i).pos.apos[0] * 2;
    }
  }
  if (lenstr > MAXSTRPOS) {
    throw ereport(21, $c, 204, 'make_tsvector')(errcode(261), errmsg("string is too long for tsvector (%zu bytes, max %zu bytes)", lenstr, 1048575));
  }
  totallen = 8 /* entries */ + prs.curwords * WordEntry.$size + lenstr;
  in_ = TSVectorData.palloc(totallen);
  SET_VARSIZE(in_, totallen);
  in_.size = prs.curwords;
  ptr = in_.entries;
  str = WordEntry.at(in_.entries, in_.size);
  stroff = 0;
  for (i = 0; i < prs.curwords; i++) {
    ptr.len = ParsedWord.at(prs.words, i).len;
    ptr.pos = stroff >>> 0;
    memcpy(str.$add(stroff), ParsedWord.at(prs.words, i).word, ParsedWord.at(prs.words, i).len);
    stroff += ParsedWord.at(prs.words, i).len;
    pfree(ParsedWord.at(prs.words, i).word);
    if (ParsedWord.at(prs.words, i).alen) {
      const k: number = ParsedWord.at(prs.words, i).pos.apos[0];
      let wptr: Arr<WordEntryPos> = null;
      if (k > 0xffff) {
        throw elog(21, $c, 230, 'make_tsvector')("positions array too long");
      }
      ptr.haspos = 1;
      stroff = alignDown(stroff + 1, 2) | 0;
      arrAt(str.$add(stroff), "u16")[0] = k & 0xffff;
      wptr = WordEntryPosVector.from(WordEntry.at(in_.entries, in_.size), alignDown((ptr.pos | 0) + (ptr.len | 0) + 1, 2)).pos;
      for (j = 0; j < k; j++) {
        wptr[j] = (0 | wptr[j] & 0x3fff) & 0xffff;
        wptr[j] = (wptr[j] & 0xc000 | ParsedWord.at(prs.words, i).pos.apos[j + 1] & 0x3fff) & 0xffff;
      }
      stroff = stroff + (2 + k * 2) | 0;
      pfree(ParsedWord.at(prs.words, i).pos.apos);
    } else {
      ptr.haspos = 0;
    }
    ptr = WordEntry.at(ptr, 1);
  }
  if (prs.words) {
    pfree(prs.words);
  }
  return in_;
}

export function to_tsvector_byid(fcinfo: FunctionCallInfoBaseData): Datum {
  const cfgId: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const in_: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let out: TSVectorData = null;
  const prs = new ParsedText();
  prs.lenwords = Math.trunc(VARSIZE_ANY_EXHDR(in_) / 6) | 0;
  // just estimation of word's
  // number
  if (prs.lenwords < 2) {
    prs.lenwords = 2;
  } else if (prs.lenwords > Math.trunc(MaxAllocSize / ParsedWord.$size)) {
    prs.lenwords = Math.trunc(MaxAllocSize / ParsedWord.$size);
  }
  prs.curwords = 0;
  prs.pos = 0;
  prs.words = allocObjs(ParsedWord, prs.lenwords);
  parsetext(cfgId, prs, VARDATA_ANY(in_), VARSIZE_ANY_EXHDR(in_) | 0);
  if (!samePtr(in_, DatumGetPointer(fcinfo.args[1].value))) {
    pfree(in_);
  }
  out = make_tsvector(prs);
  return TSVectorGetDatum(out);
}

export function to_tsvector(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let cfgId: Oid = 0;
  cfgId = getTSCurrentConfig(true);
  return DirectFunctionCall2Coll(to_tsvector_byid, 0, ObjectIdGetDatum(cfgId), in_ ?? 0);
}

/** Worker function for jsonb(_string)_to_tsvector(_byid) */
export function jsonb_to_tsvector_worker(cfgId: Oid, jb: Jsonb, flags: number): TSVectorData {
  const prs = new ParsedText();
  prs.words = null;
  prs.curwords = 0;
  const state_ = new TSVectorBuildState();
  state_.prs = prs;
  state_.cfgId = cfgId;
  iterate_jsonb_values(jb, flags, state_, add_to_tsvector);
  return make_tsvector(prs);
}

export function jsonb_string_to_tsvector_byid(fcinfo: FunctionCallInfoBaseData): Datum {
  const cfgId: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const jb: Jsonb = DatumGetJsonbP(fcinfo.args[1].value);
  let result: TSVectorData = null;
  result = jsonb_to_tsvector_worker(cfgId, jb, jtiString);
  if (!samePtr(jb, Jsonb.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(jb);
  }
  return TSVectorGetDatum(result);
}

export function jsonb_string_to_tsvector(fcinfo: FunctionCallInfoBaseData): Datum {
  const jb: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  let cfgId: Oid = 0;
  let result: TSVectorData = null;
  cfgId = getTSCurrentConfig(true);
  result = jsonb_to_tsvector_worker(cfgId, jb, jtiString);
  if (!samePtr(jb, Jsonb.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(jb);
  }
  return TSVectorGetDatum(result);
}

export function jsonb_to_tsvector_byid(fcinfo: FunctionCallInfoBaseData): Datum {
  const cfgId: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const jb: Jsonb = DatumGetJsonbP(fcinfo.args[1].value);
  const jbFlags: Jsonb = DatumGetJsonbP(fcinfo.args[2].value);
  let result: TSVectorData = null;
  const flags: number = parse_jsonb_index_flags(jbFlags);
  result = jsonb_to_tsvector_worker(cfgId, jb, flags);
  if (!samePtr(jb, Jsonb.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(jb);
  }
  if (!samePtr(jbFlags, Jsonb.of(DatumGetPointer(fcinfo.args[2].value)))) {
    pfree(jbFlags);
  }
  return TSVectorGetDatum(result);
}

export function jsonb_to_tsvector(fcinfo: FunctionCallInfoBaseData): Datum {
  const jb: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  const jbFlags: Jsonb = DatumGetJsonbP(fcinfo.args[1].value);
  let cfgId: Oid = 0;
  let result: TSVectorData = null;
  const flags: number = parse_jsonb_index_flags(jbFlags);
  cfgId = getTSCurrentConfig(true);
  result = jsonb_to_tsvector_worker(cfgId, jb, flags);
  if (!samePtr(jb, Jsonb.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(jb);
  }
  if (!samePtr(jbFlags, Jsonb.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(jbFlags);
  }
  return TSVectorGetDatum(result);
}

/** Worker function for json(_string)_to_tsvector(_byid) */
export function json_to_tsvector_worker(cfgId: Oid, json: Ptr, flags: number): TSVectorData {
  const prs = new ParsedText();
  prs.words = null;
  prs.curwords = 0;
  const state_ = new TSVectorBuildState();
  state_.prs = prs;
  state_.cfgId = cfgId;
  iterate_json_values(json, flags, state_, add_to_tsvector);
  return make_tsvector(prs);
}

export function json_string_to_tsvector_byid(fcinfo: FunctionCallInfoBaseData): Datum {
  const cfgId: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const json: Ptr = pg_detoast_datum(DatumGetPointer(fcinfo.args[1].value));
  let result: TSVectorData = null;
  result = json_to_tsvector_worker(cfgId, json, jtiString);
  if (!samePtr(json, DatumGetPointer(fcinfo.args[1].value))) {
    pfree(json);
  }
  return TSVectorGetDatum(result);
}

export function json_string_to_tsvector(fcinfo: FunctionCallInfoBaseData): Datum {
  const json: Ptr = pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value));
  let cfgId: Oid = 0;
  let result: TSVectorData = null;
  cfgId = getTSCurrentConfig(true);
  result = json_to_tsvector_worker(cfgId, json, jtiString);
  if (!samePtr(json, DatumGetPointer(fcinfo.args[0].value))) {
    pfree(json);
  }
  return TSVectorGetDatum(result);
}

export function json_to_tsvector_byid(fcinfo: FunctionCallInfoBaseData): Datum {
  const cfgId: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const json: Ptr = pg_detoast_datum(DatumGetPointer(fcinfo.args[1].value));
  const jbFlags: Jsonb = DatumGetJsonbP(fcinfo.args[2].value);
  let result: TSVectorData = null;
  const flags: number = parse_jsonb_index_flags(jbFlags);
  result = json_to_tsvector_worker(cfgId, json, flags);
  if (!samePtr(json, DatumGetPointer(fcinfo.args[1].value))) {
    pfree(json);
  }
  if (!samePtr(jbFlags, Jsonb.of(DatumGetPointer(fcinfo.args[2].value)))) {
    pfree(jbFlags);
  }
  return TSVectorGetDatum(result);
}

export function json_to_tsvector(fcinfo: FunctionCallInfoBaseData): Datum {
  const json: Ptr = pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value));
  const jbFlags: Jsonb = DatumGetJsonbP(fcinfo.args[1].value);
  let cfgId: Oid = 0;
  let result: TSVectorData = null;
  const flags: number = parse_jsonb_index_flags(jbFlags);
  cfgId = getTSCurrentConfig(true);
  result = json_to_tsvector_worker(cfgId, json, flags);
  if (!samePtr(json, DatumGetPointer(fcinfo.args[0].value))) {
    pfree(json);
  }
  if (!samePtr(jbFlags, Jsonb.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(jbFlags);
  }
  return TSVectorGetDatum(result);
}

/** Parse lexemes in an element of a json(b) value, add to TSVectorBuildState. */
export function add_to_tsvector(_state: any, elem_value: Ptr, elem_len: number): void {
  const state_: TSVectorBuildState = _state;
  const prs: ParsedText = state_.prs;
  let prevwords: number = 0;
  if (prs.words === null) {
    // First time through: initialize words array to a reasonable size.
    // (parsetext() will realloc it bigger as needed.)
    prs.lenwords = 16;
    prs.words = allocObjs(ParsedWord, prs.lenwords);
    prs.curwords = 0;
    prs.pos = 0;
  }
  prevwords = prs.curwords;
  parsetext(state_.cfgId, prs, elem_value, elem_len);
  // If we extracted any words from this JSON element, advance pos to create
  // an artificial break between elements.  This is because we don't want
  // phrase searches to think that the last word in this element is adjacent
  // to the first word in the next one.
  if (prs.curwords > prevwords) {
    prs.pos += 1;
  }
}

// to_tsquery

/**
 * This function is used for morph parsing.
 *
 * The value is passed to parsetext which will call the right dictionary to
 * lexize the word. If it turns out to be a stopword, we push a QI_VALSTOP
 * to the stack.
 *
 * All words belonging to the same variant are pushed as an ANDed list,
 * and different variants are ORed together.
 */
export function pushval_morph(opaque: any, state_: TSQueryParserStateData, strval: Ptr, lenval: number, weight: number, prefix: boolean): void {
  let count: number = 0;
  let variant: number = 0;
  let pos: number = 0;
  let cntvar: number = 0;
  let cntpos: number = 0;
  let cnt: number = 0;
  const data: MorphOpaque = opaque;
  const prs = new ParsedText();
  prs.lenwords = 4;
  prs.curwords = 0;
  prs.pos = 0;
  prs.words = allocObjs(ParsedWord, prs.lenwords);
  parsetext(data.cfg_id, prs, strval, lenval);
  if (prs.curwords > 0) {
    while (count < prs.curwords) {
      // Were any stop words removed? If so, fill empty positions with
      // placeholders linked by an appropriate operator.
      if (pos > 0 && (pos + 1) >>> 0 < ParsedWord.at(prs.words, count).pos.pos) {
        while ((pos + 1) >>> 0 < ParsedWord.at(prs.words, count).pos.pos) {
          // put placeholders for each missing stop word
          pushStop(state_);
          if (cntpos) {
            pushOperator(state_, toInt8(data.qoperator), 1);
          }
          cntpos = (cntpos + 1) >>> 0;
          pos = (pos + 1) >>> 0;
        }
      }
      // save current word's position
      pos = ParsedWord.at(prs.words, count).pos.pos;
      // Go through all variants obtained from this token
      cntvar = 0;
      while (count < prs.curwords && pos === ParsedWord.at(prs.words, count).pos.pos) {
        variant = ParsedWord.at(prs.words, count).nvariant;
        // Push all words belonging to the same variant
        cnt = 0;
        while (count < prs.curwords && pos === ParsedWord.at(prs.words, count).pos.pos && variant === ParsedWord.at(prs.words, count).nvariant) {
          pushValue(state_, ParsedWord.at(prs.words, count).word, ParsedWord.at(prs.words, count).len, weight, (ParsedWord.at(prs.words, count).flags & TSL_PREFIX) !== 0 || prefix);
          pfree(ParsedWord.at(prs.words, count).word);
          if (cnt) {
            pushOperator(state_, OP_AND, 0);
          }
          cnt = (cnt + 1) >>> 0;
          count++;
        }
        if (cntvar) {
          pushOperator(state_, OP_OR, 0);
        }
        cntvar = (cntvar + 1) >>> 0;
      }
      if (cntpos) {
        // distance may be useful
        pushOperator(state_, toInt8(data.qoperator), 1);
      }
      cntpos = (cntpos + 1) >>> 0;
    }
    pfree(prs.words);
  } else {
    pushStop(state_);
  }
}

export function to_tsquery_byid(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let query: TSQueryData = null;
  const data = new MorphOpaque();
  data.cfg_id = DatumGetObjectId(fcinfo.args[0].value);
  // Passing OP_PHRASE as a qoperator makes tsquery require matching of word
  // positions of a complex morph exactly match the tsvector.  Also, when
  // the complex morphs are connected with OP_PHRASE operator, we connect
  // all their words into the OP_PHRASE sequence.
  data.qoperator = OP_PHRASE;
  query = parse_tsquery(text_to_cstring(in_), pushval_morph, data, 0, null);
  return TSQueryGetDatum(query);
}

export function to_tsquery(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let cfgId: Oid = 0;
  cfgId = getTSCurrentConfig(true);
  return DirectFunctionCall2Coll(to_tsquery_byid, 0, ObjectIdGetDatum(cfgId), in_ ?? 0);
}

export function plainto_tsquery_byid(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let query: TSQueryData = null;
  const data = new MorphOpaque();
  data.cfg_id = DatumGetObjectId(fcinfo.args[0].value);
  // parse_tsquery() with P_TSQ_PLAIN flag takes the whole input text as a
  // single morph.  Passing OP_PHRASE as a qoperator makes tsquery require
  // matching of all words independently on their positions.
  data.qoperator = OP_AND;
  query = parse_tsquery(text_to_cstring(in_), pushval_morph, data, P_TSQ_PLAIN, null);
  return query ?? 0;
}

export function plainto_tsquery(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let cfgId: Oid = 0;
  cfgId = getTSCurrentConfig(true);
  return DirectFunctionCall2Coll(plainto_tsquery_byid, 0, ObjectIdGetDatum(cfgId), in_ ?? 0);
}

export function phraseto_tsquery_byid(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let query: TSQueryData = null;
  const data = new MorphOpaque();
  data.cfg_id = DatumGetObjectId(fcinfo.args[0].value);
  // parse_tsquery() with P_TSQ_PLAIN flag takes the whole input text as a
  // single morph.  Passing OP_PHRASE as a qoperator makes tsquery require
  // matching of word positions.
  data.qoperator = OP_PHRASE;
  query = parse_tsquery(text_to_cstring(in_), pushval_morph, data, P_TSQ_PLAIN, null);
  return TSQueryGetDatum(query);
}

export function phraseto_tsquery(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let cfgId: Oid = 0;
  cfgId = getTSCurrentConfig(true);
  return DirectFunctionCall2Coll(phraseto_tsquery_byid, 0, ObjectIdGetDatum(cfgId), in_ ?? 0);
}

export function websearch_to_tsquery_byid(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let query: TSQueryData = null;
  const data = new MorphOpaque();
  data.cfg_id = DatumGetObjectId(fcinfo.args[0].value);
  // Passing OP_PHRASE as a qoperator makes tsquery require matching of word
  // positions of a complex morph exactly match the tsvector.  Also, when
  // the complex morphs are given in quotes, we connect all their words into
  // the OP_PHRASE sequence.
  data.qoperator = OP_PHRASE;
  query = parse_tsquery(text_to_cstring(in_), pushval_morph, data, P_TSQ_WEB, null);
  return TSQueryGetDatum(query);
}

export function websearch_to_tsquery(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let cfgId: Oid = 0;
  cfgId = getTSCurrentConfig(true);
  return DirectFunctionCall2Coll(websearch_to_tsquery_byid, 0, ObjectIdGetDatum(cfgId), in_ ?? 0);
}

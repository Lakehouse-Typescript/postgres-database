// tsrank.c
//   rank tsvector by tsquery
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/utils/adt/tsrank.c
import { array_contains_nulls } from './arrayfuncs.ts';
import { ArrayGetNItems } from './arrayutils.ts';
import { TS_execute, tsCompareString } from './tsvector_op.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { pg_detoast_datum } from '../fmgr/fmgr.ts';
import { INT_MAX } from '../../../include/system.ts';
import { MAXENTRYPOS, OP_AND, OP_PHRASE, QI_OPR, QI_VAL, QueryItem, QueryOperand, TSQueryData, TSVectorData, WordEntry, WordEntryPosVector, WordEntryPosVector1 } from '../../../include/tsearch/ts_type.ts';
import { DatumGetTSQuery, DatumGetTSVector } from '../../../include/tsearch/ts_type.inline.ts';
import { TS_EXEC_EMPTY, TS_NO, TS_YES } from '../../../include/tsearch/ts_utils.ts';
import { ArrayType } from '../../../include/utils/array.ts';
import { Arr, Datum, Layout, Ptr, Struct, alignDown, allocObjs, arrAt, arrDiff, elemAt, indexOf, newArray, numbers, ptrOrder, reallocOf, samePtr, setArr, subArr, toBytes, zeroArr } from '../../../runtime/c.ts';
import { DatumGetInt32, DatumGetPointer, Float4GetDatum } from '../../../runtime/datum.ts';
import { ereport } from '../../../runtime/error.ts';
import { abs, exp, log, sqrt } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import { pg_qsort, qsort_arg } from '../../../runtime/sort.ts';
import { check_stack_depth } from '../../../runtime/sys.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { WordEntryPos } from '../../../include/tsearch/ts_type.ts';
import type { ExecPhraseData, TSTernaryValue } from '../../../include/tsearch/ts_utils.ts';

export const RANK_NORM_LOGLENGTH = 1;
export const RANK_NORM_LENGTH = 2;
export const RANK_NORM_UNIQ = 8;
export const RANK_NORM_LOGUNIQ = 16;
export const RANK_NORM_RDIVRPLUS1 = 32;
export const NUM_WEIGHTS = 4;
export const DEF_NORM_METHOD = 0;
export const MAXQROPOS = 16384;
export const RANK_NORM_EXTDIST = 4;

export class DocRepresentation extends Struct {
  data: DocRepresentation_data = new DocRepresentation_data();
  pos: WordEntryPos = 0;
  $copy(s: any): void { this.data.$set(s.data); this.pos = s.pos; }
  $clear(): void { this.data.$zero(); this.pos = 0; }
  static at(p: DocRepresentation, i: number): DocRepresentation { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["data", 0, "obj", 0, () => DocRepresentation_data], ["pos", 16, "u16", 0]];
}

export class DocRepresentation_data extends Struct {
  $query: DocRepresentation_data_query = undefined;
  get query(): DocRepresentation_data_query { return (this.$query ??= new DocRepresentation_data_query()); }
  set query(v: DocRepresentation_data_query) { this.query.$set(v); }
  $map: DocRepresentation_data_map = undefined;
  get map(): DocRepresentation_data_map { return (this.$map ??= new DocRepresentation_data_map()); }
  set map(v: DocRepresentation_data_map) { this.map.$set(v); }
  $copy(s: any): void { if (s.$query !== undefined) this.query.$set(s.$query); if (s.$map !== undefined) this.map.$set(s.$map); }
  $clear(): void { this.$query = undefined; this.$map = undefined; }
  static at(p: DocRepresentation_data, i: number): DocRepresentation_data { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["query", 0, "lazy", 0], ["map", 0, "lazy", 0]];
}

export class DocRepresentation_data_query extends Struct {
  items: Arr<QueryItem> = null;
  nitem: number = 0;
  $copy(s: any): void { this.items = s.items; this.nitem = s.nitem; }
  $clear(): void { this.items = null; this.nitem = 0; }
  static at(p: DocRepresentation_data_query, i: number): DocRepresentation_data_query { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["items", 0, "ptr", 0], ["nitem", 8, "i16", 0]];
}

export class DocRepresentation_data_map extends Struct {
  item: QueryItem = null;
  entry: WordEntry = null;
  $copy(s: any): void { this.item = s.item; this.entry = s.entry; }
  $clear(): void { this.item = null; this.entry = null; }
  static at(p: DocRepresentation_data_map, i: number): DocRepresentation_data_map { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["item", 0, "ptr", 0], ["entry", 8, "ptr", 0]];
}

export class QueryRepresentationOperand extends Struct {
  operandexists: boolean = false;
  reverseinsert: boolean = false;
  npos: number = 0;
  pos: Arr<WordEntryPos> = numbers(Uint16Array, 16384);
  $copy(s: any): void { this.operandexists = s.operandexists; this.reverseinsert = s.reverseinsert; this.npos = s.npos; setArr(this.pos, s.pos, 16384); }
  $clear(): void { this.operandexists = false; this.reverseinsert = false; this.npos = 0; zeroArr(this.pos, "u16", 16384, null); }
  static at(p: QueryRepresentationOperand, i: number): QueryRepresentationOperand { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32776;
  static $layout: Layout = [["operandexists", 0, "bool", 0], ["reverseinsert", 1, "bool", 0], ["npos", 4, "u32", 0], ["pos", 8, "u16[]", 16384]];
}

export class QueryRepresentation extends Struct {
  query: TSQueryData = null;
  operandData: QueryRepresentationOperand = null;
  $copy(s: any): void { this.query = s.query; this.operandData = s.operandData; }
  $clear(): void { this.query = null; this.operandData = null; }
  static at(p: QueryRepresentation, i: number): QueryRepresentation { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["query", 0, "ptr", 0], ["operandData", 8, "ptr", 0]];
}

export class CoverExt extends Struct {
  pos: number = 0;
  p: number = 0;
  q: number = 0;
  begin: DocRepresentation = null;
  end: DocRepresentation = null;
  $copy(s: any): void { this.pos = s.pos; this.p = s.p; this.q = s.q; this.begin = s.begin; this.end = s.end; }
  $clear(): void { this.pos = 0; this.p = 0; this.q = 0; this.begin = null; this.end = null; }
  static at(p: CoverExt, i: number): CoverExt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["pos", 0, "i32", 0], ["p", 4, "i32", 0], ["q", 8, "i32", 0], ["begin", 16, "ptr", 0], ["end", 24, "ptr", 0]];
}

/** For error reports. */
const $c = 'tsrank.c';
export const default_weights: Arr<number> = new Float32Array([0.10000000149011612, 0.20000000298023224, 0.4000000059604645, 1]);

/** Returns a weight of a word collocation */
export function word_distance(w: number): number {
  if (w > 100) {
    return 1.0000000031710769e-30;
  }
  return Math.fround(1 / (1.005 + 0.05 * exp(Math.fround(w) / 1.5 - 2)));
}

export function cnt_length(t: TSVectorData): number {
  let ptr: WordEntry = t.entries;
  const end: WordEntry = WordEntry.of(WordEntry.at(t.entries, t.size));
  let len: number = 0;
  while (ptr.$o < end.$o) {
    const clen: number = ptr.haspos | 0 ? WordEntryPosVector.from(WordEntry.at(t.entries, t.size), alignDown((ptr.pos | 0) + (ptr.len | 0) + 1, 2)).npos : 0;
    if (clen === 0) {
      len += 1;
    } else {
      len += clen;
    }
    ptr = WordEntry.at(ptr, 1);
  }
  return len;
}

/**
 * Returns a pointer to a WordEntry's array corresponding to 'item' from
 * tsvector 't'. 'q' is the TSQuery containing 'item'.
 * Returns NULL if not found.
 */
export function find_wordentry(t: TSVectorData, q: TSQueryData, item: QueryOperand, nitem: Arr<number>): WordEntry {
  let StopLow: WordEntry = t.entries;
  let StopHigh: WordEntry = WordEntry.of(WordEntry.at(t.entries, t.size));
  let StopMiddle: WordEntry = StopHigh;
  let difference: number = 0;
  nitem[0] = 0;
  // Loop invariant: StopLow <= item < StopHigh
  while (StopLow.$o < StopHigh.$o) {
    StopMiddle = WordEntry.at(StopLow, Math.trunc((StopHigh.$o - StopLow.$o) / 4 / 2));
    difference = tsCompareString(QueryItem.from(q, 8).$add((q.size * QueryItem.$size) + (item.distance | 0)), item.length | 0, WordEntry.at(t.entries, t.size).$add(StopMiddle.pos | 0), StopMiddle.len | 0, false);
    if (difference === 0) {
      StopHigh = StopMiddle;
      nitem[0] = 1;
      break;
    } else if (difference > 0) {
      StopLow = WordEntry.at(StopMiddle, 1);
    } else {
      StopHigh = StopMiddle;
    }
  }
  if (item.prefix) {
    if (StopLow.$o >= StopHigh.$o) {
      StopMiddle = StopHigh;
    }
    nitem[0] = 0;
    while (StopMiddle.$o < WordEntry.of(WordEntry.at(t.entries, t.size)).$o && tsCompareString(QueryItem.from(q, 8).$add((q.size * QueryItem.$size) + (item.distance | 0)), item.length | 0, WordEntry.at(t.entries, t.size).$add(StopMiddle.pos | 0), StopMiddle.len | 0, true) === 0) {
      nitem[0]++;
      StopMiddle = WordEntry.at(StopMiddle, 1);
    }
  }
  return nitem[0] > 0 ? StopHigh : null;
}

/** sort QueryOperands by (length, word) */
export function compareQueryOperand(a: any, b: any, arg: any): number {
  const operand: Ptr = toBytes(arg);
  const qa: QueryOperand = a[0];
  const qb: QueryOperand = b[0];
  return tsCompareString(operand.$add(qa.distance | 0), qa.length | 0, operand.$add(qb.distance | 0), qb.length | 0, false);
}

/**
 * Returns a sorted, de-duplicated array of QueryOperands in a query.
 * The returned QueryOperands are pointers to the original QueryOperands
 * in the query.
 *
 * Length of the returned array is stored in *size
 */
export function SortAndUniqItems(q: TSQueryData, size: Arr<number>): Arr<QueryOperand> {
  const operand: Ptr = QueryItem.from(q, 8).$add(q.size * QueryItem.$size);
  let item: QueryItem = QueryItem.from(q, 8);
  let res: Arr<QueryOperand> = null;
  let ptr$: Arr<QueryOperand> = null, ptr = 0;
  let prevptr$: Arr<QueryOperand> = null, prevptr = 0;
  ptr$ = res = newArray(size[0], null), ptr = 0;
  // Collect all operands from the tree to res
  while (size[0]--) {
    if (item.type === QI_VAL) {
      ptr$[ptr] = QueryOperand.of(item);
      ptr++;
    }
    item = QueryItem.at(item, 1);
  }
  size[0] = arrDiff(ptr$, ptr, res, 0) | 0;
  if (size[0] < 2) {
    return res;
  }
  qsort_arg(res, size[0], 8, compareQueryOperand, operand);
  ptr$ = res, ptr = 1;
  prevptr$ = res, prevptr = 0;
  // remove duplicates
  while (arrDiff(ptr$, ptr, res, 0) < size[0]) {
    if (compareQueryOperand(subArr(ptr$, ptr), subArr(prevptr$, prevptr), operand) !== 0) {
      prevptr++;
      prevptr$[prevptr] = ptr$[ptr];
    }
    ptr++;
  }
  size[0] = arrDiff(prevptr$, prevptr + 1, res, 0) | 0;
  return res;
}

export function calc_rank_and(w: Arr<number>, t: TSVectorData, q: TSQueryData): number {
  let pos: Arr<WordEntryPosVector> = null;
  let POSNULL: WordEntryPosVector = null;
  let i: number = 0;
  let k: number = 0;
  let l: number = 0;
  let p: number = 0;
  let entry: WordEntry = null;
  let firstentry: WordEntry = null;
  let post: Arr<WordEntryPos> = null;
  let ct: Arr<WordEntryPos> = null;
  let dimt: number = 0;
  let lenct: number = 0;
  let dist: number = 0;
  const nitem = [0];
  let res: number = Math.fround(-1);
  let item: Arr<QueryOperand> = null;
  const size = [q.size];
  item = SortAndUniqItems(q, size);
  if (size[0] < 2) {
    pfree(item);
    return calc_rank_or(w, t, q);
  }
  pos = newArray(q.size, null);
  const posnull = WordEntryPosVector1.alloc();
  // A dummy WordEntryPos array to use when haspos is false
  posnull.npos = 1;
  posnull.pos$put(0, 0);
  posnull.pos$put(0, (posnull.pos$at(0) & 0xc000 | 16383) & 0xffff);
  POSNULL = WordEntryPosVector.of(posnull);
  for (i = 0; i < size[0]; i++) {
    firstentry = entry = find_wordentry(t, q, item[i], nitem);
    if (entry === null) {
      continue;
    }
    while ((entry.$o - firstentry.$o) / 4 < nitem[0]) {
      if (entry.haspos) {
        pos[i] = WordEntryPosVector.from(WordEntry.at(t.entries, t.size), alignDown((entry.pos | 0) + (entry.len | 0) + 1, 2));
      } else {
        pos[i] = POSNULL;
      }
      dimt = pos[i].npos;
      post = pos[i].pos;
      for (k = 0; k < i; k++) {
        if (pos[k] === null) {
          continue;
        }
        lenct = pos[k].npos;
        ct = pos[k].pos;
        for (l = 0; l < dimt; l++) {
          for (p = 0; p < lenct; p++) {
            dist = abs((post[l] & 0x3fff) - (ct[p] & 0x3fff));
            if (dist !== 0 || dist === 0 && (samePtr(pos[i], POSNULL) || samePtr(pos[k], POSNULL))) {
              let curw: number = 0;
              if (dist === 0) {
                dist = MAXENTRYPOS;
              }
              curw = Math.fround(sqrt(Math.fround(Math.fround(w[post[l] >> 14] * w[ct[p] >> 14]) * word_distance(dist))));
              res = Math.fround(res < Math.fround(0) ? curw : 1 - (1 - res) * (1 - curw));
            }
          }
        }
      }
      entry = WordEntry.at(entry, 1);
    }
  }
  pfree(pos);
  pfree(item);
  return res;
}

export function calc_rank_or(w: Arr<number>, t: TSVectorData, q: TSQueryData): number {
  let entry: WordEntry = null;
  let firstentry: WordEntry = null;
  let post: Arr<WordEntryPos> = null;
  let dimt: number = 0;
  let j: number = 0;
  let i: number = 0;
  const nitem = [0];
  let res: number = Math.fround(0);
  let item: Arr<QueryOperand> = null;
  const size = [q.size];
  const posnull = WordEntryPosVector1.alloc();
  // A dummy WordEntryPos array to use when haspos is false
  posnull.npos = 1;
  posnull.pos$put(0, 0);
  item = SortAndUniqItems(q, size);
  for (i = 0; i < size[0]; i++) {
    let resj: number = 0;
    let wjm: number = 0;
    let jm: number = 0;
    firstentry = entry = find_wordentry(t, q, item[i], nitem);
    if (entry === null) {
      continue;
    }
    while ((entry.$o - firstentry.$o) / 4 < nitem[0]) {
      // Identify the weight data to use
      if (entry.haspos) {
        dimt = entry.haspos | 0 ? WordEntryPosVector.from(WordEntry.at(t.entries, t.size), alignDown((entry.pos | 0) + (entry.len | 0) + 1, 2)).npos : 0;
        post = WordEntryPosVector.from(WordEntry.at(t.entries, t.size), alignDown((entry.pos | 0) + (entry.len | 0) + 1, 2)).pos;
      } else {
        dimt = posnull.npos;
        post = posnull.pos;
      }
      // Compute the score for this term, then add it to "res".
      //
      // The ideal score for a term is the weighted harmonic sum:
      //
      // resj = sum(wi / i^2, i = 1..noccurrences)
      //
      // where wi is the weight of the i-th occurrence and weights are
      // sorted in descending order so that the highest-weight
      // occurrence gets the smallest divisor (i=1) and thus contributes
      // the most.
      //
      // This result should be divided by pi^2/6 ~= 1.64493406685, which
      // is the limit of sum(1/i^2, i=1..inf). This normalizes the score
      // to the [0, 1] range.
      //
      // As an approximation for efficiency, we skip doing a sort and
      // instead just promote the single highest-weight occurrence to
      // position i=1. This is done by taking the raw (unsorted) sum
      // resj, subtracting the maximum weight's actual contribution
      // wjm/(jm+1)^2, and adding back its corrected contribution
      // wjm/1^2 = wjm.
      //
      // The remaining occurrences are left in their original order.
      // calculate harmonic sum without re-ordering
      resj = Math.fround(0);
      wjm = Math.fround(-1);
      jm = 0;
      for (j = 0; j < dimt; j++) {
        resj = Math.fround(resj + Math.fround(w[post[j] >> 14] / Math.fround((j + 1) * (j + 1))));
        if (w[post[j] >> 14] > wjm) {
          wjm = w[post[j] >> 14];
          jm = j;
        }
      }
      // apply correction as explained above, then add to res
      res = Math.fround(res + Math.fround(Math.fround(resj - Math.fround(wjm / Math.fround((jm + 1) * (jm + 1)))) + wjm) / 1.64493406685);
      entry = WordEntry.at(entry, 1);
    }
  }
  if (size[0] > 0) {
    res = Math.fround(res / Math.fround(size[0]));
  }
  pfree(item);
  return res;
}

export function calc_rank(w: Arr<number>, t: TSVectorData, q: TSQueryData, method: number): number {
  const item: QueryItem = QueryItem.from(q, 8);
  let res: number = Math.fround(0);
  let len: number = 0;
  if (t.size === 0 || q.size === 0) {
    return Math.fround(0);
  }
  // XXX: What about NOT?
  res = item.type === QI_OPR && (item.$m.getI8(item.$o + 1 /* qoperator.oper */) === OP_AND || item.$m.getI8(item.$o + 1 /* qoperator.oper */) === OP_PHRASE) ? calc_rank_and(w, t, q) : calc_rank_or(w, t, q);
  if (res < Math.fround(0)) {
    res = 9.999999682655225e-21;
  }
  if ((method & RANK_NORM_LOGLENGTH) !== 0 && t.size > 0) {
    res = Math.fround(res / (log(cnt_length(t) + 1) / log(2)));
  }
  if (method & RANK_NORM_LENGTH) {
    len = cnt_length(t);
    if (len > 0) {
      res = Math.fround(res / Math.fround(len));
    }
  }
  // RANK_NORM_EXTDIST not applicable
  if ((method & RANK_NORM_UNIQ) !== 0 && t.size > 0) {
    res = Math.fround(res / Math.fround(t.size));
  }
  if ((method & RANK_NORM_LOGUNIQ) !== 0 && t.size > 0) {
    res = Math.fround(res / (log(t.size + 1) / log(2)));
  }
  if (method & RANK_NORM_RDIVRPLUS1) {
    res = Math.fround(res / Math.fround(res + Math.fround(1)));
  }
  return res;
}

/**
 * Extract weights from an array. The weights are stored in *ws, which must
 * have space for NUM_WEIGHTS elements.
 */
export function getWeights(win: ArrayType, ws: Arr<number>): void {
  let i: number = 0;
  let arrdata: Arr<number> = null;
  if (win.ndim !== 1) {
    throw ereport(21, $c, 436, 'getWeights')(errcode(352845954), errmsg("array of weight must be one-dimensional"));
  }
  if (ArrayGetNItems(win.ndim, arrAt(win.$add(ArrayType.$size), "i32")) < NUM_WEIGHTS) {
    throw ereport(21, $c, 441, 'getWeights')(errcode(352845954), errmsg("array of weight is too short"));
  }
  if (array_contains_nulls(win)) {
    throw ereport(21, $c, 446, 'getWeights')(errcode(67108994), errmsg("array of weight must not contain nulls"));
  }
  arrdata = arrAt(win.$add(win.dataoffset !== 0 ? win.dataoffset : alignDown(ArrayType.$size + 8 * win.ndim + 7, 8)), "f32");
  for (i = 0; i < NUM_WEIGHTS; i++) {
    ws[i] = arrdata[i] >= Math.fround(0) ? arrdata[i] : default_weights[i];
    if (ws[i] > 1) {
      throw ereport(21, $c, 455, 'getWeights')(errcode(50856066), errmsg("weight out of range"));
    }
  }
}

export function ts_rank_wttf(fcinfo: FunctionCallInfoBaseData): Datum {
  const win: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  const txt: TSVectorData = DatumGetTSVector(fcinfo.args[1].value);
  const query: TSQueryData = DatumGetTSQuery(fcinfo.args[2].value);
  const method: number = DatumGetInt32(fcinfo.args[3].value);
  let res: number = 0;
  const weights = new Float32Array(4);
  getWeights(win, weights);
  res = calc_rank(weights, txt, query, method);
  if (!samePtr(win, ArrayType.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(win);
  }
  if (!samePtr(txt, TSVectorData.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(txt);
  }
  if (!samePtr(query, TSQueryData.of(DatumGetPointer(fcinfo.args[2].value)))) {
    pfree(query);
  }
  return Float4GetDatum(res);
}

export function ts_rank_wtt(fcinfo: FunctionCallInfoBaseData): Datum {
  const win: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  const txt: TSVectorData = DatumGetTSVector(fcinfo.args[1].value);
  const query: TSQueryData = DatumGetTSQuery(fcinfo.args[2].value);
  let res: number = 0;
  const weights = new Float32Array(4);
  getWeights(win, weights);
  res = calc_rank(weights, txt, query, DEF_NORM_METHOD);
  if (!samePtr(win, ArrayType.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(win);
  }
  if (!samePtr(txt, TSVectorData.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(txt);
  }
  if (!samePtr(query, TSQueryData.of(DatumGetPointer(fcinfo.args[2].value)))) {
    pfree(query);
  }
  return Float4GetDatum(res);
}

export function ts_rank_ttf(fcinfo: FunctionCallInfoBaseData): Datum {
  const txt: TSVectorData = DatumGetTSVector(fcinfo.args[0].value);
  const query: TSQueryData = DatumGetTSQuery(fcinfo.args[1].value);
  const method: number = DatumGetInt32(fcinfo.args[2].value);
  let res: number = 0;
  res = calc_rank(default_weights, txt, query, method);
  if (!samePtr(txt, TSVectorData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(txt);
  }
  if (!samePtr(query, TSQueryData.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(query);
  }
  return Float4GetDatum(res);
}

export function ts_rank_tt(fcinfo: FunctionCallInfoBaseData): Datum {
  const txt: TSVectorData = DatumGetTSVector(fcinfo.args[0].value);
  const query: TSQueryData = DatumGetTSQuery(fcinfo.args[1].value);
  let res: number = 0;
  res = calc_rank(default_weights, txt, query, DEF_NORM_METHOD);
  if (!samePtr(txt, TSVectorData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(txt);
  }
  if (!samePtr(query, TSQueryData.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(query);
  }
  return Float4GetDatum(res);
}

// compiled doc representation

/**
 * struct is used for preparing doc
 * representation
 */
export function compareDocR(va: any, vb: any): number {
  const a: DocRepresentation = va;
  const b: DocRepresentation = vb;
  if ((a.pos & 0x3fff) === (b.pos & 0x3fff)) {
    if (a.pos >> 14 === b.pos >> 14) {
      if (samePtr(a.data.map.entry, b.data.map.entry)) {
        return 0;
      }
      return a.data.map.entry.$o > b.data.map.entry.$o ? 1 : -1;
    }
    return a.pos >> 14 > b.pos >> 14 ? 1 : -1;
  }
  return (a.pos & 0x3fff) > (b.pos & 0x3fff) ? 1 : -1;
}

// indicates insert order, true means
// descending order

/** TS_execute callback for matching a tsquery operand to QueryRepresentation */
export function checkcondition_QueryOperand(checkval: any, val: QueryOperand, data: ExecPhraseData): TSTernaryValue {
  const qr: QueryRepresentation = checkval;
  const opData: QueryRepresentationOperand = QueryRepresentationOperand.at(qr.operandData, (QueryItem.of(val).$o - QueryItem.from(qr.query, 8).$o) / 12);
  if (!opData.operandexists) {
    return TS_NO;
  }
  if (data) {
    data.npos = opData.npos | 0;
    data.pos = opData.pos;
    if (opData.reverseinsert) {
      data.pos = subArr(data.pos, (MAXQROPOS - opData.npos) >>> 0);
    }
  }
  return TS_YES;
}

export function resetQueryRepresentation(qr: QueryRepresentation, reverseinsert: boolean): void {
  let i: number = 0;
  for (i = 0; i < qr.query.size; i++) {
    QueryRepresentationOperand.at(qr.operandData, i).operandexists = false;
    QueryRepresentationOperand.at(qr.operandData, i).reverseinsert = reverseinsert;
    QueryRepresentationOperand.at(qr.operandData, i).npos = 0;
  }
}

export function fillQueryRepresentationData(qr: QueryRepresentation, entry: DocRepresentation): void {
  let i: number = 0;
  let lastPos: number = 0;
  let opData: QueryRepresentationOperand = null;
  for (i = 0; i < entry.data.query.nitem; i++) {
    if (entry.data.query.items[i].type !== QI_VAL) {
      continue;
    }
    opData = QueryRepresentationOperand.at(qr.operandData, (entry.data.query.items[i].$o - QueryItem.from(qr.query, 8).$o) / 12);
    opData.operandexists = true;
    if (opData.npos === 0) {
      lastPos = opData.reverseinsert ? MAXQROPOS - 1 : 0;
      opData.pos[lastPos] = entry.pos;
      opData.npos = (opData.npos + 1) >>> 0;
      continue;
    }
    lastPos = (opData.reverseinsert ? (MAXQROPOS - opData.npos) >>> 0 : (opData.npos - 1) >>> 0) | 0;
    if ((opData.pos[lastPos] & 0x3fff) !== (entry.pos & 0x3fff)) {
      lastPos = (opData.reverseinsert ? (MAXQROPOS - 1 - opData.npos) >>> 0 : opData.npos) | 0;
      opData.pos[lastPos] = entry.pos;
      opData.npos = (opData.npos + 1) >>> 0;
    }
  }
}

export function Cover(doc: DocRepresentation, len: number, qr: QueryRepresentation, ext: CoverExt): boolean {
  let ptr: DocRepresentation = null;
  let lastpos: number = ext.pos;
  let found: boolean = false;
  // since this function recurses, it could be driven to stack overflow.
  // (though any decent compiler will optimize away the tail-recursion.
  check_stack_depth();
  resetQueryRepresentation(qr, false);
  ext.p = INT_MAX;
  ext.q = 0;
  ptr = DocRepresentation.at(doc, ext.pos);
  // find upper bound of cover from current position, move up
  while (indexOf(ptr) - indexOf(doc) < len) {
    fillQueryRepresentationData(qr, ptr);
    if (TS_execute(QueryItem.from(qr.query, 8), qr, TS_EXEC_EMPTY, checkcondition_QueryOperand)) {
      if ((ptr.pos & 0x3fff) > ext.q) {
        ext.q = ptr.pos & 0x3fff;
        ext.end = ptr;
        lastpos = indexOf(ptr) - indexOf(doc) | 0;
        found = true;
      }
      break;
    }
    ptr = DocRepresentation.at(ptr, 1);
  }
  if (!found) {
    return false;
  }
  resetQueryRepresentation(qr, true);
  ptr = DocRepresentation.at(doc, lastpos);
  // find lower bound of cover from found upper bound, move down
  while (ptrOrder(ptr, DocRepresentation.at(doc, ext.pos)) >= 0) {
    // we scan doc from right to left, so pos info in reverse order!
    fillQueryRepresentationData(qr, ptr);
    if (TS_execute(QueryItem.from(qr.query, 8), qr, TS_EXEC_EMPTY, checkcondition_QueryOperand)) {
      if ((ptr.pos & 0x3fff) < ext.p) {
        ext.begin = ptr;
        ext.p = ptr.pos & 0x3fff;
      }
      break;
    }
    ptr = DocRepresentation.at(ptr, -1);
  }
  if (ext.p <= ext.q) {
    // set position for next try to next lexeme after beginning of found
    // cover
    ext.pos = indexOf(ptr) - indexOf(doc) + 1 | 0;
    return true;
  }
  ext.pos++;
  return Cover(doc, len, qr, ext);
}

export function get_docrep(txt: TSVectorData, qr: QueryRepresentation, doclen: Arr<number>): DocRepresentation {
  const item: QueryItem = QueryItem.from(qr.query, 8);
  let entry: WordEntry = null;
  let firstentry: WordEntry = null;
  let post: Arr<WordEntryPos> = null;
  let dimt: number = 0;
  let j: number = 0;
  let i: number = 0;
  const nitem = [0];
  // number of 'post' items
  let len: number = qr.query.size * 4;
  let cur: number = 0;
  let doc: DocRepresentation = null;
  doc = allocObjs(DocRepresentation, len);
  // Iterate through query to make DocRepresentation for words and it's
  // entries satisfied by query
  for (i = 0; i < qr.query.size; i++) {
    let curoperand: QueryOperand = null;
    if (QueryItem.at(item, i).type !== QI_VAL) {
      continue;
    }
    curoperand = QueryItem.at(item, i).qoperand;
    firstentry = entry = find_wordentry(txt, qr.query, curoperand, nitem);
    if (entry === null) {
      continue;
    }
    // iterations over entries in tsvector
    while ((entry.$o - firstentry.$o) / 4 < nitem[0]) {
      if (entry.haspos) {
        dimt = entry.haspos | 0 ? WordEntryPosVector.from(WordEntry.at(txt.entries, txt.size), alignDown((entry.pos | 0) + (entry.len | 0) + 1, 2)).npos : 0;
        post = WordEntryPosVector.from(WordEntry.at(txt.entries, txt.size), alignDown((entry.pos | 0) + (entry.len | 0) + 1, 2)).pos;
      } else {
        // ignore words without positions
        entry = WordEntry.at(entry, 1);
        continue;
      }
      while (cur + dimt >= len) {
        len = len * 2;
        doc = reallocOf(doc, DocRepresentation, DocRepresentation.$size * len);
      }
      // iterations over entry's positions
      for (j = 0; j < dimt; j++) {
        if (curoperand.weight === 0 || (curoperand.weight & 1 << (post[j] >> 14)) !== 0) {
          DocRepresentation.at(doc, cur).pos = post[j];
          DocRepresentation.at(doc, cur).data.map.entry = entry;
          DocRepresentation.at(doc, cur).data.map.item = QueryItem.of(curoperand);
          cur++;
        }
      }
      entry = WordEntry.at(entry, 1);
    }
  }
  if (cur > 0) {
    let rptr: DocRepresentation = DocRepresentation.at(doc, 1);
    let wptr: DocRepresentation = doc;
    // Sort representation in ascending order by pos and entry
    pg_qsort(doc, cur, DocRepresentation.$size, compareDocR);
    const storage = new DocRepresentation();
    // Join QueryItem per WordEntry and its position
    storage.pos = doc.pos;
    storage.data.query.items = newArray(qr.query.size, null);
    storage.data.query.items[0] = doc.data.map.item;
    storage.data.query.nitem = 1;
    while (indexOf(rptr) - indexOf(doc) < cur) {
      if (rptr.pos === DocRepresentation.at(rptr, -1).pos && samePtr(rptr.data.map.entry, DocRepresentation.at(rptr, -1).data.map.entry)) {
        // A valid tsvector never lists the same position twice for a
        // lexeme, so a group can't have more than one item per query
        // operand.  But with corrupt data we might see too many
        // entries; if so, drop entries rather than overrunning
        // items[].
        if (storage.data.query.nitem < qr.query.size) {
          storage.data.query.items[storage.data.query.nitem] = rptr.data.map.item;
          storage.data.query.nitem++;
        }
      } else {
        wptr.$set(storage);
        wptr = DocRepresentation.at(wptr, 1);
        storage.pos = rptr.pos;
        storage.data.query.items = newArray(qr.query.size, null);
        storage.data.query.items[0] = rptr.data.map.item;
        storage.data.query.nitem = 1;
      }
      rptr = DocRepresentation.at(rptr, 1);
    }
    wptr.$set(storage);
    wptr = DocRepresentation.at(wptr, 1);
    doclen[0] = indexOf(wptr) - indexOf(doc) | 0;
    return doc;
  }
  pfree(doc);
  return null;
}

export function calc_rank_cd(arrdata: Arr<number>, txt: TSVectorData, query: TSQueryData, method: number): number {
  let doc: DocRepresentation = null;
  let len: number = 0;
  let i: number = 0;
  const doclen = [0];
  let Wdoc: number = 0;
  let SumDist: number = 0;
  let PrevExtPos: number = 0;
  let NExtent: number = 0;
  const invws = [0, 0, 0, 0];
  for (i = 0; i < NUM_WEIGHTS; i++) {
    invws[i] = arrdata[i] >= Math.fround(0) ? arrdata[i] : default_weights[i];
    if (invws[i] > 1) {
      throw ereport(21, $c, 907, 'calc_rank_cd')(errcode(50856066), errmsg("weight out of range"));
    }
    invws[i] = 1 / invws[i];
  }
  const qr = new QueryRepresentation();
  qr.query = query;
  qr.operandData = allocObjs(QueryRepresentationOperand, query.size);
  doc = get_docrep(txt, qr, doclen);
  if (doc === null) {
    pfree(qr.operandData);
    return Math.fround(0);
  }
  const ext = new CoverExt();
  while (Cover(doc, doclen[0], qr, ext)) {
    let Cpos: number = 0;
    let InvSum: number = 0;
    let CurExtPos: number = 0;
    let nNoise: number = 0;
    let ptr: DocRepresentation = ext.begin;
    while (ptrOrder(ptr, ext.end) <= 0) {
      InvSum += invws[ptr.pos >> 14];
      ptr = DocRepresentation.at(ptr, 1);
    }
    Cpos = (indexOf(ext.end) - indexOf(ext.begin) + 1) / InvSum;
    // if doc are big enough then ext.q may be equal to ext.p due to limit
    // of positional information. In this case we approximate number of
    // noise word as half cover's length
    nNoise = ext.q - ext.p - (indexOf(ext.end) - indexOf(ext.begin)) | 0;
    if (nNoise < 0) {
      nNoise = Math.trunc((indexOf(ext.end) - indexOf(ext.begin)) / 2) | 0;
    }
    Wdoc += Cpos / (1 + nNoise);
    CurExtPos = (ext.q + ext.p) / 2;
    if (NExtent > 0 && CurExtPos > PrevExtPos) {
      // prevent division by
      // zero in a case of
      // multiple lexize
      SumDist += 1 / (CurExtPos - PrevExtPos);
    }
    PrevExtPos = CurExtPos;
    NExtent++;
  }
  if ((method & RANK_NORM_LOGLENGTH) !== 0 && txt.size > 0) {
    Wdoc /= log(cnt_length(txt) + 1);
  }
  if (method & RANK_NORM_LENGTH) {
    len = cnt_length(txt);
    if (len > 0) {
      Wdoc /= len;
    }
  }
  if ((method & RANK_NORM_EXTDIST) !== 0 && NExtent > 0 && SumDist > 0) {
    Wdoc /= NExtent / SumDist;
  }
  if ((method & RANK_NORM_UNIQ) !== 0 && txt.size > 0) {
    Wdoc /= txt.size;
  }
  if ((method & RANK_NORM_LOGUNIQ) !== 0 && txt.size > 0) {
    Wdoc /= log(txt.size + 1) / log(2);
  }
  if (method & RANK_NORM_RDIVRPLUS1) {
    Wdoc /= Wdoc + 1;
  }
  pfree(doc);
  pfree(qr.operandData);
  return Math.fround(Wdoc);
}

export function ts_rankcd_wttf(fcinfo: FunctionCallInfoBaseData): Datum {
  const win: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  const txt: TSVectorData = DatumGetTSVector(fcinfo.args[1].value);
  const query: TSQueryData = DatumGetTSQuery(fcinfo.args[2].value);
  const method: number = DatumGetInt32(fcinfo.args[3].value);
  let res: number = 0;
  const weights = new Float32Array(4);
  getWeights(win, weights);
  res = calc_rank_cd(weights, txt, query, method);
  if (!samePtr(win, ArrayType.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(win);
  }
  if (!samePtr(txt, TSVectorData.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(txt);
  }
  if (!samePtr(query, TSQueryData.of(DatumGetPointer(fcinfo.args[2].value)))) {
    pfree(query);
  }
  return Float4GetDatum(res);
}

export function ts_rankcd_wtt(fcinfo: FunctionCallInfoBaseData): Datum {
  const win: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  const txt: TSVectorData = DatumGetTSVector(fcinfo.args[1].value);
  const query: TSQueryData = DatumGetTSQuery(fcinfo.args[2].value);
  let res: number = 0;
  const weights = new Float32Array(4);
  getWeights(win, weights);
  res = calc_rank_cd(weights, txt, query, DEF_NORM_METHOD);
  if (!samePtr(win, ArrayType.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(win);
  }
  if (!samePtr(txt, TSVectorData.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(txt);
  }
  if (!samePtr(query, TSQueryData.of(DatumGetPointer(fcinfo.args[2].value)))) {
    pfree(query);
  }
  return Float4GetDatum(res);
}

export function ts_rankcd_ttf(fcinfo: FunctionCallInfoBaseData): Datum {
  const txt: TSVectorData = DatumGetTSVector(fcinfo.args[0].value);
  const query: TSQueryData = DatumGetTSQuery(fcinfo.args[1].value);
  const method: number = DatumGetInt32(fcinfo.args[2].value);
  let res: number = 0;
  res = calc_rank_cd(default_weights, txt, query, method);
  if (!samePtr(txt, TSVectorData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(txt);
  }
  if (!samePtr(query, TSQueryData.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(query);
  }
  return Float4GetDatum(res);
}

export function ts_rankcd_tt(fcinfo: FunctionCallInfoBaseData): Datum {
  const txt: TSVectorData = DatumGetTSVector(fcinfo.args[0].value);
  const query: TSQueryData = DatumGetTSQuery(fcinfo.args[1].value);
  let res: number = 0;
  res = calc_rank_cd(default_weights, txt, query, DEF_NORM_METHOD);
  if (!samePtr(txt, TSVectorData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(txt);
  }
  if (!samePtr(query, TSQueryData.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(query);
  }
  return Float4GetDatum(res);
}

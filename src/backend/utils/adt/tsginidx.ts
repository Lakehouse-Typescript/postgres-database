// tsginidx.c
//  GIN support functions for tsvector_ops
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/utils/adt/tsginidx.c
import { TS_execute_ternary, tsCompareString, tsquery_requires_match } from './tsvector_op.ts';
import { cstring_to_text_with_len } from './varlena.ts';
import { pg_detoast_datum_packed } from '../fmgr/fmgr.ts';
import { GIN_FALSE, GIN_MAYBE, GIN_SEARCH_MODE_ALL, GIN_SEARCH_MODE_DEFAULT, GIN_TRUE } from '../../../include/access/gin.ts';
import { GinTernaryValueGetDatum } from '../../../include/access/gin.inline.ts';
import { QI_VAL, QueryItem, TSQueryData, TSVectorData, WordEntry } from '../../../include/tsearch/ts_type.ts';
import { DatumGetTSQuery, DatumGetTSVector } from '../../../include/tsearch/ts_type.inline.ts';
import { TS_EXEC_PHRASE_NO_POS, TS_MAYBE, TS_NO, TS_YES } from '../../../include/tsearch/ts_utils.ts';
import { Arr, Datum, Layout, Ptr, Struct, asArr, bytesOf, elemAt, newArray, numbers, samePtr, toInt8, typed } from '../../../runtime/c.ts';
import { BoolGetDatum, DatumGetPointer, Int32GetDatum, VARDATA_ANY, VARSIZE_ANY_EXHDR } from '../../../runtime/datum.ts';
import { elog } from '../../../runtime/error.ts';
import { pfree } from '../../../runtime/memory.ts';
import type { GinTernaryValue } from '../../../include/access/gin.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { QueryOperand } from '../../../include/tsearch/ts_type.ts';
import type { ExecPhraseData, TSTernaryValue } from '../../../include/tsearch/ts_utils.ts';

export class GinChkVal extends Struct {
  first_item: QueryItem = null;
  check: Ptr = null;
  map_item_operand: Arr<number> = null;
  $copy(s: any): void { this.first_item = s.first_item; this.check = s.check; this.map_item_operand = s.map_item_operand; }
  $clear(): void { this.first_item = null; this.check = null; this.map_item_operand = null; }
  static at(p: GinChkVal, i: number): GinChkVal { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["first_item", 0, "ptr", 0], ["check", 8, "ptr", 0], ["map_item_operand", 16, "ptr", 0]];
}

/** For error reports. */
const $c = 'tsginidx.c';

export function gin_cmp_tslexeme(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const b: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let cmp: number = 0;
  cmp = tsCompareString(VARDATA_ANY(a), VARSIZE_ANY_EXHDR(a) | 0, VARDATA_ANY(b), VARSIZE_ANY_EXHDR(b) | 0, false);
  if (!samePtr(a, DatumGetPointer(fcinfo.args[0].value))) {
    pfree(a);
  }
  if (!samePtr(b, DatumGetPointer(fcinfo.args[1].value))) {
    pfree(b);
  }
  return Int32GetDatum(cmp);
}

export function gin_cmp_prefix(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const b: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let cmp: number = 0;
  cmp = tsCompareString(VARDATA_ANY(a), VARSIZE_ANY_EXHDR(a) | 0, VARDATA_ANY(b), VARSIZE_ANY_EXHDR(b) | 0, true);
  if (cmp < 0) {
    cmp = 1; // prevent continue scan
  }
  if (!samePtr(a, DatumGetPointer(fcinfo.args[0].value))) {
    pfree(a);
  }
  if (!samePtr(b, DatumGetPointer(fcinfo.args[1].value))) {
    pfree(b);
  }
  return Int32GetDatum(cmp);
}

export function gin_extract_tsvector(fcinfo: FunctionCallInfoBaseData): Datum {
  const vector: TSVectorData = DatumGetTSVector(fcinfo.args[0].value);
  const nentries: Arr<number> = asArr(DatumGetPointer(fcinfo.args[1].value), "i32");
  let entries: Arr<Datum> = null;
  nentries[0] = vector.size;
  if (vector.size > 0) {
    let i: number = 0;
    let we: WordEntry = vector.entries;
    entries = newArray<Datum>(vector.size, 0);
    for (i = 0; i < vector.size; i++) {
      let txt: Ptr = null;
      txt = cstring_to_text_with_len(WordEntry.at(vector.entries, vector.size).$add(we.pos | 0), we.len | 0);
      entries[i] = txt ?? 0;
      we = WordEntry.at(we, 1);
    }
  }
  if (!samePtr(vector, TSVectorData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(vector);
  }
  return entries ?? 0;
}

export function gin_extract_tsquery(fcinfo: FunctionCallInfoBaseData): Datum {
  const query: TSQueryData = DatumGetTSQuery(fcinfo.args[0].value);
  const nentries: Arr<number> = asArr(DatumGetPointer(fcinfo.args[1].value), "i32");
  const ptr_partialmatch: Arr<Arr<boolean>> = DatumGetPointer(fcinfo.args[3].value);
  const extra_data: Arr<Arr<any>> = DatumGetPointer(fcinfo.args[4].value);
  const searchMode: Arr<number> = asArr(DatumGetPointer(fcinfo.args[6].value), "i32");
  let entries: Arr<Datum> = null;
  nentries[0] = 0;
  if (query.size > 0) {
    const item: QueryItem = QueryItem.from(query, 8);
    let i: number = 0;
    let j: number = 0;
    let partialmatch: Arr<boolean> = null;
    let map_item_operand: Arr<number> = null;
    // If the query doesn't have any required positive matches (for
    // instance, it's something like '! foo'), we have to do a full index
    // scan.
    if (tsquery_requires_match(item)) {
      searchMode[0] = GIN_SEARCH_MODE_DEFAULT;
    } else {
      searchMode[0] = GIN_SEARCH_MODE_ALL;
    }
    // count number of VAL items
    j = 0;
    for (i = 0; i < query.size; i++) {
      if (QueryItem.at(item, i).type === QI_VAL) {
        j++;
      }
    }
    nentries[0] = j;
    entries = newArray<Datum>(j, 0);
    partialmatch = ptr_partialmatch[0] = newArray(j, false);
    // Make map to convert item's number to corresponding operand's (the
    // same, entry's) number. Entry's number is used in check array in
    // consistent method. We use the same map for each entry.
    extra_data[0] = newArray(j, null);
    map_item_operand = numbers(Int32Array, query.size);
    // Now rescan the VAL items and fill in the arrays
    j = 0;
    for (i = 0; i < query.size; i++) {
      if (QueryItem.at(item, i).type === QI_VAL) {
        const val: QueryOperand = QueryItem.at(item, i).qoperand;
        let txt: Ptr = null;
        txt = cstring_to_text_with_len(QueryItem.from(query, 8).$add((query.size * QueryItem.$size) + (val.distance | 0)), val.length | 0);
        entries[j] = txt ?? 0;
        partialmatch[j] = val.prefix;
        extra_data[0][j] = typed(map_item_operand, "i32");
        map_item_operand[i] = j;
        j++;
      }
    }
  }
  if (!samePtr(query, TSQueryData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(query);
  }
  return entries ?? 0;
}

/** TS_execute callback for matching a tsquery operand to GIN index data */
export function checkcondition_gin(checkval: any, val: QueryOperand, data: ExecPhraseData): TSTernaryValue {
  const gcv: GinChkVal = checkval;
  let j: number = 0;
  let result: GinTernaryValue = 0;
  // convert item's number to corresponding entry's (operand's) number
  j = gcv.map_item_operand[(QueryItem.of(val).$o - gcv.first_item.$o) / 12];
  // determine presence of current entry in indexed value
  result = gcv.check.$i8(j);
  // If any val requiring a weight is used or caller needs position
  // information then we must recheck, so replace TRUE with MAYBE.
  if (result === GIN_TRUE) {
    if (val.weight !== 0 || data !== null) {
      result = GIN_MAYBE;
    }
  }
  // We rely on GinTernaryValue and TSTernaryValue using equivalent value
  // assignments.  We could use a switch statement to map the values if that
  // ever stops being true, but it seems unlikely to happen.
  return result >>> 0;
}

export function gin_tsquery_consistent(fcinfo: FunctionCallInfoBaseData): Datum {
  const check: Arr<boolean> = asArr(DatumGetPointer(fcinfo.args[0].value), "bool");
  const query: TSQueryData = DatumGetTSQuery(fcinfo.args[2].value);
  const extra_data: Arr<any> = DatumGetPointer(fcinfo.args[4].value);
  const recheck: Arr<boolean> = asArr(DatumGetPointer(fcinfo.args[5].value), "bool");
  let res: boolean = false;
  // Initially assume query doesn't require recheck
  recheck[0] = false;
  if (query.size > 0) {
    const gcv = new GinChkVal();
    // check-parameter array has one entry for each value (operand) in the
    // query.
    gcv.first_item = QueryItem.from(query, 8);
    gcv.check = bytesOf(check, "bool");
    gcv.map_item_operand = asArr(extra_data[0], "i32");
    switch (TS_execute_ternary(QueryItem.from(query, 8), gcv, TS_EXEC_PHRASE_NO_POS, checkcondition_gin)) {
      case TS_NO:
        res = false;
        break;
      case TS_YES:
        res = true;
        break;
      case TS_MAYBE:
        res = true;
        recheck[0] = true;
        break;
    }
  }
  return BoolGetDatum(res);
}

export function gin_tsquery_triconsistent(fcinfo: FunctionCallInfoBaseData): Datum {
  const check: Ptr = DatumGetPointer(fcinfo.args[0].value);
  const query: TSQueryData = DatumGetTSQuery(fcinfo.args[2].value);
  const extra_data: Arr<any> = DatumGetPointer(fcinfo.args[4].value);
  let res: GinTernaryValue = GIN_FALSE;
  if (query.size > 0) {
    const gcv = new GinChkVal();
    // check-parameter array has one entry for each value (operand) in the
    // query.
    gcv.first_item = QueryItem.from(query, 8);
    gcv.check = check;
    gcv.map_item_operand = asArr(extra_data[0], "i32");
    res = toInt8(TS_execute_ternary(QueryItem.from(query, 8), gcv, TS_EXEC_PHRASE_NO_POS, checkcondition_gin));
  }
  return GinTernaryValueGetDatum(res);
}

/**
 * Formerly, gin_extract_tsvector had only two arguments.  Now it has three,
 * but we still need a pg_proc entry with two args to support reloading
 * pre-9.1 contrib/tsearch2 opclass declarations.  This compatibility
 * function should go away eventually.  (Note: you might say "hey, but the
 * code above is only *using* two args, so let's just declare it that way".
 * If you try that you'll find the opr_sanity regression test complains.)
 */
export function gin_extract_tsvector_2args(fcinfo: FunctionCallInfoBaseData): Datum {
  if (fcinfo.nargs < 3) {
    // should not happen
    throw elog(21, $c, 313, 'gin_extract_tsvector_2args')("gin_extract_tsvector requires three arguments");
  }
  return gin_extract_tsvector(fcinfo);
}

/**
 * Likewise, we need a stub version of gin_extract_tsquery declared with
 * only five arguments.
 */
export function gin_extract_tsquery_5args(fcinfo: FunctionCallInfoBaseData): Datum {
  if (fcinfo.nargs < 7) {
    // should not happen
    throw elog(21, $c, 325, 'gin_extract_tsquery_5args')("gin_extract_tsquery requires seven arguments");
  }
  return gin_extract_tsquery(fcinfo);
}

/**
 * Likewise, we need a stub version of gin_tsquery_consistent declared with
 * only six arguments.
 */
export function gin_tsquery_consistent_6args(fcinfo: FunctionCallInfoBaseData): Datum {
  if (fcinfo.nargs < 8) {
    // should not happen
    throw elog(21, $c, 337, 'gin_tsquery_consistent_6args')("gin_tsquery_consistent requires eight arguments");
  }
  return gin_tsquery_consistent(fcinfo);
}

/**
 * Likewise, a stub version of gin_extract_tsquery declared with argument
 * types that are no longer considered appropriate.
 */
export function gin_extract_tsquery_oldsig(fcinfo: FunctionCallInfoBaseData): Datum {
  return gin_extract_tsquery(fcinfo);
}

/**
 * Likewise, a stub version of gin_tsquery_consistent declared with argument
 * types that are no longer considered appropriate.
 */
export function gin_tsquery_consistent_oldsig(fcinfo: FunctionCallInfoBaseData): Datum {
  return gin_tsquery_consistent(fcinfo);
}

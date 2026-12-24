// wparser.c
//   Standard interface to word parser
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/tsearch/wparser.c
import { get_ts_parser_oid } from '../catalog/namespace.ts';
import { deserialize_deflist } from '../commands/tsearchcmds.ts';
import { BuildTupleFromCStrings, TupleDescGetAttInMetadata } from '../executor/execTuples.ts';
import { generateHeadline, hlparsetext } from './ts_parse.ts';
import { transform_json_string_values, transform_jsonb_string_values } from '../utils/adt/jsonfuncs.ts';
import { textToQualifiedNameList } from '../utils/adt/varlena.ts';
import { getTSCurrentConfig, lookup_ts_config_cache, lookup_ts_parser_cache } from '../utils/cache/ts_cache.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { DirectFunctionCall3Coll, DirectFunctionCall4Coll, FunctionCall1Coll, FunctionCall2Coll, FunctionCall3Coll, OidFunctionCall1Coll, pg_detoast_datum, pg_detoast_datum_packed } from '../utils/fmgr/fmgr.ts';
import { end_MultiFuncCall, get_call_result_type, init_MultiFuncCall, per_MultiFuncCall } from '../utils/fmgr/funcapi.ts';
import { TYPEFUNC_COMPOSITE } from '../../include/funcapi.ts';
import { HeapTupleGetDatum } from '../../include/funcapi.inline.ts';
import { ExprEndResult, ExprMultipleResult } from '../../include/nodes/execnodes.ts';
import { HeadlineParsedText, HeadlineWordEntry, LexDescr } from '../../include/tsearch/ts_public.ts';
import { TSQueryData } from '../../include/tsearch/ts_type.ts';
import { DatumGetTSQuery } from '../../include/tsearch/ts_type.inline.ts';
import { Jsonb } from '../../include/utils/jsonb.ts';
import { DatumGetJsonbP } from '../../include/utils/jsonb.inline.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { Arr, Datum, Layout, Ptr, Struct, allocObjs, elemAt, memcpy, newArray, newBytes, reallocOf, samePtr } from '../../runtime/c.ts';
import { DatumGetInt32, DatumGetObjectId, DatumGetPointer, Int32GetDatum, ObjectIdGetDatum, VARDATA_ANY, VARSIZE_ANY_EXHDR } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { palloc, pfree } from '../../runtime/memory.ts';
import { pg_sprintf } from '../../runtime/printf.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { FuncCallContext } from '../../include/funcapi.ts';
import type { ReturnSetInfo } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { List } from '../../include/nodes/pg_list.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { TSConfigCacheEntry, TSParserCacheEntry } from '../../include/tsearch/ts_cache.ts';
import type { JsonTransformStringValuesAction } from '../../include/utils/jsonfuncs.ts';

export class TSTokenTypeStorage extends Struct {
  cur: number = 0;
  list: LexDescr = null;
  $copy(s: any): void { this.cur = s.cur; this.list = s.list; }
  $clear(): void { this.cur = 0; this.list = null; }
  static at(p: TSTokenTypeStorage, i: number): TSTokenTypeStorage { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["cur", 0, "i32", 0], ["list", 8, "ptr", 0]];
}

/** state for ts_headline_json_* */
export class HeadlineJsonState extends Struct {
  prs: HeadlineParsedText = null;
  cfg: TSConfigCacheEntry = null;
  prsobj: TSParserCacheEntry = null;
  query: TSQueryData = null;
  prsoptions: List = null;
  transformed: boolean = false;
  $copy(s: any): void { this.prs = s.prs; this.cfg = s.cfg; this.prsobj = s.prsobj; this.query = s.query; this.prsoptions = s.prsoptions; this.transformed = s.transformed; }
  $clear(): void { this.prs = null; this.cfg = null; this.prsobj = null; this.query = null; this.prsoptions = null; this.transformed = false; }
  static at(p: HeadlineJsonState, i: number): HeadlineJsonState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["prs", 0, "ptr", 0], ["cfg", 8, "ptr", 0], ["prsobj", 16, "ptr", 0], ["query", 24, "ptr", 0], ["prsoptions", 32, "ptr", 0], ["transformed", 40, "bool", 0]];
}

export class LexemeEntry extends Struct {
  type: number = 0;
  lexeme: Ptr = null;
  $copy(s: any): void { this.type = s.type; this.lexeme = s.lexeme; }
  $clear(): void { this.type = 0; this.lexeme = null; }
  static at(p: LexemeEntry, i: number): LexemeEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["type", 0, "i32", 0], ["lexeme", 8, "ptr", 0]];
}

export class PrsStorage extends Struct {
  cur: number = 0;
  len: number = 0;
  list: LexemeEntry = null;
  $copy(s: any): void { this.cur = s.cur; this.len = s.len; this.list = s.list; }
  $clear(): void { this.cur = 0; this.len = 0; this.list = null; }
  static at(p: PrsStorage, i: number): PrsStorage { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["cur", 0, "i32", 0], ["len", 4, "i32", 0], ["list", 8, "ptr", 0]];
}

/** For error reports. */
const $c = 'wparser.c';

// sql-level interface

/** state for ts_headline_json_* */
export function tt_setup_firstcall(funcctx: FuncCallContext, fcinfo: FunctionCallInfoBaseData, prsid: Oid): void {
  const tupdesc = [null] as Arr<TupleDescData>;
  let oldcontext: MemoryContextData = null;
  let st: TSTokenTypeStorage = null;
  const prs: TSParserCacheEntry = lookup_ts_parser_cache(prsid);
  if (prs.lextypeOid === 0) {
    throw elog(21, $c, 56, 'tt_setup_firstcall')("method lextype isn't defined for text search parser %u", prsid);
  }
  oldcontext = MemoryContextSwitchTo(funcctx.multi_call_memory_ctx);
  st = new TSTokenTypeStorage();
  st.cur = 0;
  // lextype takes one dummy argument
  st.list = DatumGetPointer(OidFunctionCall1Coll(prs.lextypeOid, 0, 0));
  funcctx.user_fctx = st;
  if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
    throw elog(21, $c, 69, 'tt_setup_firstcall')("return type must be a row type");
  }
  funcctx.tuple_desc = tupdesc[0];
  funcctx.attinmeta = TupleDescGetAttInMetadata(tupdesc[0]);
  MemoryContextSwitchTo(oldcontext);
}

export function tt_process_call(funcctx: FuncCallContext): Datum {
  let st: TSTokenTypeStorage = null;
  st = funcctx.user_fctx;
  if (st.list !== null && LexDescr.at(st.list, st.cur).lexid !== 0) {
    let result: Datum = 0;
    let tuple: HeapTupleData = null;
    const txtid = newBytes(16);
    pg_sprintf(txtid, "%d", LexDescr.at(st.list, st.cur).lexid);
    const values: Arr<Ptr> = newArray(3, null);
    values[0] = txtid;
    values[1] = LexDescr.at(st.list, st.cur).alias;
    values[2] = LexDescr.at(st.list, st.cur).descr;
    tuple = BuildTupleFromCStrings(funcctx.attinmeta, values);
    result = HeapTupleGetDatum(tuple);
    pfree(values[1]);
    pfree(values[2]);
    st.cur++;
    return result;
  }
  return 0;
}

export function ts_token_type_byid(fcinfo: FunctionCallInfoBaseData): Datum {
  let funcctx: FuncCallContext = null;
  let result: Datum = 0;
  if (fcinfo.flinfo.fn_extra === null) {
    funcctx = init_MultiFuncCall(fcinfo);
    tt_setup_firstcall(funcctx, fcinfo, DatumGetObjectId(fcinfo.args[0].value));
  }
  funcctx = per_MultiFuncCall(fcinfo);
  if ((result = tt_process_call(funcctx)) !== 0) {
    {
      let rsi: ReturnSetInfo = null;
      funcctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return result;
    }
  }
  {
    let rsi: ReturnSetInfo = null;
    end_MultiFuncCall(fcinfo, funcctx);
    rsi = fcinfo.resultinfo as any as ReturnSetInfo;
    rsi.isDone = ExprEndResult;
    fcinfo.isnull = true;
    return 0;
  }
}

export function ts_token_type_byname(fcinfo: FunctionCallInfoBaseData): Datum {
  let funcctx: FuncCallContext = null;
  let result: Datum = 0;
  if (fcinfo.flinfo.fn_extra === null) {
    const prsname: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
    let prsId: Oid = 0;
    funcctx = init_MultiFuncCall(fcinfo);
    prsId = get_ts_parser_oid(textToQualifiedNameList(prsname), false);
    tt_setup_firstcall(funcctx, fcinfo, prsId);
  }
  funcctx = per_MultiFuncCall(fcinfo);
  if ((result = tt_process_call(funcctx)) !== 0) {
    {
      let rsi: ReturnSetInfo = null;
      funcctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return result;
    }
  }
  {
    let rsi: ReturnSetInfo = null;
    end_MultiFuncCall(fcinfo, funcctx);
    rsi = fcinfo.resultinfo as any as ReturnSetInfo;
    rsi.isDone = ExprEndResult;
    fcinfo.isnull = true;
    return 0;
  }
}

export function prs_setup_firstcall(funcctx: FuncCallContext, fcinfo: FunctionCallInfoBaseData, prsid: Oid, txt: Ptr): void {
  const tupdesc = [null] as Arr<TupleDescData>;
  let oldcontext: MemoryContextData = null;
  let st: PrsStorage = null;
  const prs: TSParserCacheEntry = lookup_ts_parser_cache(prsid);
  const lex = [null] as Arr<Ptr>;
  const llen = [0];
  let type: number = 0;
  let prsdata: any = null;
  oldcontext = MemoryContextSwitchTo(funcctx.multi_call_memory_ctx);
  st = new PrsStorage();
  st.cur = 0;
  st.len = 16;
  st.list = allocObjs(LexemeEntry, st.len);
  prsdata = DatumGetPointer(FunctionCall2Coll(prs.prsstart, 0, VARDATA_ANY(txt) ?? 0, Int32GetDatum(VARSIZE_ANY_EXHDR(txt) | 0)));
  while ((type = DatumGetInt32(FunctionCall3Coll(prs.prstoken, 0, prsdata ?? 0, lex ?? 0, llen ?? 0))) !== 0) {
    if (st.cur >= st.len) {
      st.len = 2 * st.len;
      st.list = reallocOf(st.list, LexemeEntry, LexemeEntry.$size * st.len);
    }
    LexemeEntry.at(st.list, st.cur).lexeme = palloc(llen[0] + 1);
    memcpy(LexemeEntry.at(st.list, st.cur).lexeme, lex[0], llen[0]);
    LexemeEntry.at(st.list, st.cur).lexeme.$put(llen[0], 0 /* \x0 */);
    LexemeEntry.at(st.list, st.cur).type = type;
    st.cur++;
  }
  FunctionCall1Coll(prs.prsend, 0, prsdata ?? 0);
  st.len = st.cur;
  st.cur = 0;
  funcctx.user_fctx = st;
  if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
    throw elog(21, $c, 209, 'prs_setup_firstcall')("return type must be a row type");
  }
  funcctx.tuple_desc = tupdesc[0];
  funcctx.attinmeta = TupleDescGetAttInMetadata(tupdesc[0]);
  MemoryContextSwitchTo(oldcontext);
}

export function prs_process_call(funcctx: FuncCallContext): Datum {
  let st: PrsStorage = null;
  st = funcctx.user_fctx;
  if (st.cur < st.len) {
    let result: Datum = 0;
    let tuple: HeapTupleData = null;
    const tid = newBytes(16);
    const values: Arr<Ptr> = newArray(2, null);
    values[0] = tid;
    pg_sprintf(tid, "%d", LexemeEntry.at(st.list, st.cur).type);
    values[1] = LexemeEntry.at(st.list, st.cur).lexeme;
    tuple = BuildTupleFromCStrings(funcctx.attinmeta, values);
    result = HeapTupleGetDatum(tuple);
    pfree(values[1]);
    st.cur++;
    return result;
  }
  return 0;
}

export function ts_parse_byid(fcinfo: FunctionCallInfoBaseData): Datum {
  let funcctx: FuncCallContext = null;
  let result: Datum = 0;
  if (fcinfo.flinfo.fn_extra === null) {
    const txt: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
    funcctx = init_MultiFuncCall(fcinfo);
    prs_setup_firstcall(funcctx, fcinfo, DatumGetObjectId(fcinfo.args[0].value), txt);
    if (!samePtr(txt, DatumGetPointer(fcinfo.args[1].value))) {
      pfree(txt);
    }
  }
  funcctx = per_MultiFuncCall(fcinfo);
  if ((result = prs_process_call(funcctx)) !== 0) {
    {
      let rsi: ReturnSetInfo = null;
      funcctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return result;
    }
  }
  {
    let rsi: ReturnSetInfo = null;
    end_MultiFuncCall(fcinfo, funcctx);
    rsi = fcinfo.resultinfo as any as ReturnSetInfo;
    rsi.isDone = ExprEndResult;
    fcinfo.isnull = true;
    return 0;
  }
}

export function ts_parse_byname(fcinfo: FunctionCallInfoBaseData): Datum {
  let funcctx: FuncCallContext = null;
  let result: Datum = 0;
  if (fcinfo.flinfo.fn_extra === null) {
    const prsname: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
    const txt: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
    let prsId: Oid = 0;
    funcctx = init_MultiFuncCall(fcinfo);
    prsId = get_ts_parser_oid(textToQualifiedNameList(prsname), false);
    prs_setup_firstcall(funcctx, fcinfo, prsId, txt);
  }
  funcctx = per_MultiFuncCall(fcinfo);
  if ((result = prs_process_call(funcctx)) !== 0) {
    {
      let rsi: ReturnSetInfo = null;
      funcctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return result;
    }
  }
  {
    let rsi: ReturnSetInfo = null;
    end_MultiFuncCall(fcinfo, funcctx);
    rsi = fcinfo.resultinfo as any as ReturnSetInfo;
    rsi.isDone = ExprEndResult;
    fcinfo.isnull = true;
    return 0;
  }
}

export function ts_headline_byid_opt(fcinfo: FunctionCallInfoBaseData): Datum {
  const tsconfig: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const in_: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const query: TSQueryData = DatumGetTSQuery(fcinfo.args[2].value);
  const opt: Ptr = fcinfo.nargs > 3 && DatumGetPointer(fcinfo.args[3].value) !== null ? pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[3].value)) : null;
  let prsoptions: List = null;
  let out: Ptr = null;
  let cfg: TSConfigCacheEntry = null;
  let prsobj: TSParserCacheEntry = null;
  cfg = lookup_ts_config_cache(tsconfig);
  prsobj = lookup_ts_parser_cache(cfg.prsId);
  if (prsobj.headlineOid === 0) {
    throw ereport(21, $c, 304, 'ts_headline_byid_opt')(errcode(1088), errmsg("text search parser does not support headline creation"));
  }
  const prs = new HeadlineParsedText();
  prs.lenwords = 32;
  prs.words = allocObjs(HeadlineWordEntry, prs.lenwords);
  hlparsetext(cfg.cfgId, prs, query, VARDATA_ANY(in_), VARSIZE_ANY_EXHDR(in_) | 0);
  if (opt) {
    prsoptions = deserialize_deflist(opt ?? 0);
  } else {
    prsoptions = null;
  }
  FunctionCall3Coll(prsobj.prsheadline, 0, prs ?? 0, prsoptions ?? 0, query ?? 0);
  out = generateHeadline(prs);
  if (!samePtr(in_, DatumGetPointer(fcinfo.args[1].value))) {
    pfree(in_);
  }
  if (!samePtr(query, TSQueryData.of(DatumGetPointer(fcinfo.args[2].value)))) {
    pfree(query);
  }
  if (opt) {
    if (!samePtr(opt, DatumGetPointer(fcinfo.args[3].value))) {
      pfree(opt);
    }
  }
  pfree(prs.words);
  pfree(prs.startsel);
  pfree(prs.stopsel);
  return out ?? 0;
}

export function ts_headline_byid(fcinfo: FunctionCallInfoBaseData): Datum {
  return DirectFunctionCall3Coll(ts_headline_byid_opt, 0, fcinfo.args[0].value, fcinfo.args[1].value, fcinfo.args[2].value);
}

export function ts_headline(fcinfo: FunctionCallInfoBaseData): Datum {
  return DirectFunctionCall3Coll(ts_headline_byid_opt, 0, ObjectIdGetDatum(getTSCurrentConfig(true)), fcinfo.args[0].value, fcinfo.args[1].value);
}

export function ts_headline_opt(fcinfo: FunctionCallInfoBaseData): Datum {
  return DirectFunctionCall4Coll(ts_headline_byid_opt, 0, ObjectIdGetDatum(getTSCurrentConfig(true)), fcinfo.args[0].value, fcinfo.args[1].value, fcinfo.args[2].value);
}

export function ts_headline_jsonb_byid_opt(fcinfo: FunctionCallInfoBaseData): Datum {
  const tsconfig: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const jb: Jsonb = DatumGetJsonbP(fcinfo.args[1].value);
  const query: TSQueryData = DatumGetTSQuery(fcinfo.args[2].value);
  const opt: Ptr = fcinfo.nargs > 3 && DatumGetPointer(fcinfo.args[3].value) !== null ? pg_detoast_datum(DatumGetPointer(fcinfo.args[3].value)) : null;
  let out: Jsonb = null;
  const action: JsonTransformStringValuesAction = headline_json_value;
  const state_: HeadlineJsonState = new HeadlineJsonState();
  const prs = new HeadlineParsedText();
  prs.lenwords = 32;
  prs.words = allocObjs(HeadlineWordEntry, prs.lenwords);
  state_.prs = prs;
  state_.cfg = lookup_ts_config_cache(tsconfig);
  state_.prsobj = lookup_ts_parser_cache(state_.cfg.prsId);
  state_.query = query;
  if (opt) {
    state_.prsoptions = deserialize_deflist(opt ?? 0);
  } else {
    state_.prsoptions = null;
  }
  if (state_.prsobj.headlineOid === 0) {
    throw ereport(21, $c, 392, 'ts_headline_jsonb_byid_opt')(errcode(1088), errmsg("text search parser does not support headline creation"));
  }
  out = transform_jsonb_string_values(jb, state_, action);
  if (!samePtr(jb, Jsonb.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(jb);
  }
  if (!samePtr(query, TSQueryData.of(DatumGetPointer(fcinfo.args[2].value)))) {
    pfree(query);
  }
  if (opt) {
    if (!samePtr(opt, DatumGetPointer(fcinfo.args[3].value))) {
      pfree(opt);
    }
  }
  pfree(prs.words);
  if (state_.transformed) {
    pfree(prs.startsel);
    pfree(prs.stopsel);
  }
  return out ?? 0;
}

export function ts_headline_jsonb(fcinfo: FunctionCallInfoBaseData): Datum {
  return DirectFunctionCall3Coll(ts_headline_jsonb_byid_opt, 0, ObjectIdGetDatum(getTSCurrentConfig(true)), fcinfo.args[0].value, fcinfo.args[1].value);
}

export function ts_headline_jsonb_byid(fcinfo: FunctionCallInfoBaseData): Datum {
  return DirectFunctionCall3Coll(ts_headline_jsonb_byid_opt, 0, fcinfo.args[0].value, fcinfo.args[1].value, fcinfo.args[2].value);
}

export function ts_headline_jsonb_opt(fcinfo: FunctionCallInfoBaseData): Datum {
  return DirectFunctionCall4Coll(ts_headline_jsonb_byid_opt, 0, ObjectIdGetDatum(getTSCurrentConfig(true)), fcinfo.args[0].value, fcinfo.args[1].value, fcinfo.args[2].value);
}

export function ts_headline_json_byid_opt(fcinfo: FunctionCallInfoBaseData): Datum {
  const tsconfig: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const json: Ptr = pg_detoast_datum(DatumGetPointer(fcinfo.args[1].value));
  const query: TSQueryData = DatumGetTSQuery(fcinfo.args[2].value);
  const opt: Ptr = fcinfo.nargs > 3 && DatumGetPointer(fcinfo.args[3].value) !== null ? pg_detoast_datum(DatumGetPointer(fcinfo.args[3].value)) : null;
  let out: Ptr = null;
  const action: JsonTransformStringValuesAction = headline_json_value;
  const state_: HeadlineJsonState = new HeadlineJsonState();
  const prs = new HeadlineParsedText();
  prs.lenwords = 32;
  prs.words = allocObjs(HeadlineWordEntry, prs.lenwords);
  state_.prs = prs;
  state_.cfg = lookup_ts_config_cache(tsconfig);
  state_.prsobj = lookup_ts_parser_cache(state_.cfg.prsId);
  state_.query = query;
  if (opt) {
    state_.prsoptions = deserialize_deflist(opt ?? 0);
  } else {
    state_.prsoptions = null;
  }
  if (state_.prsobj.headlineOid === 0) {
    throw ereport(21, $c, 469, 'ts_headline_json_byid_opt')(errcode(1088), errmsg("text search parser does not support headline creation"));
  }
  out = transform_json_string_values(json, state_, action);
  if (!samePtr(json, DatumGetPointer(fcinfo.args[1].value))) {
    pfree(json);
  }
  if (!samePtr(query, TSQueryData.of(DatumGetPointer(fcinfo.args[2].value)))) {
    pfree(query);
  }
  if (opt) {
    if (!samePtr(opt, DatumGetPointer(fcinfo.args[3].value))) {
      pfree(opt);
    }
  }
  pfree(prs.words);
  if (state_.transformed) {
    pfree(prs.startsel);
    pfree(prs.stopsel);
  }
  return out ?? 0;
}

export function ts_headline_json(fcinfo: FunctionCallInfoBaseData): Datum {
  return DirectFunctionCall3Coll(ts_headline_json_byid_opt, 0, ObjectIdGetDatum(getTSCurrentConfig(true)), fcinfo.args[0].value, fcinfo.args[1].value);
}

export function ts_headline_json_byid(fcinfo: FunctionCallInfoBaseData): Datum {
  return DirectFunctionCall3Coll(ts_headline_json_byid_opt, 0, fcinfo.args[0].value, fcinfo.args[1].value, fcinfo.args[2].value);
}

export function ts_headline_json_opt(fcinfo: FunctionCallInfoBaseData): Datum {
  return DirectFunctionCall4Coll(ts_headline_json_byid_opt, 0, ObjectIdGetDatum(getTSCurrentConfig(true)), fcinfo.args[0].value, fcinfo.args[1].value, fcinfo.args[2].value);
}

/** Return headline in text from, generated from a json(b) element */
export function headline_json_value(_state: any, elem_value: Ptr, elem_len: number): Ptr {
  const state_: HeadlineJsonState = _state;
  const prs: HeadlineParsedText = state_.prs;
  const cfg: TSConfigCacheEntry = state_.cfg;
  const prsobj: TSParserCacheEntry = state_.prsobj;
  const query: TSQueryData = state_.query;
  const prsoptions: List = state_.prsoptions;
  prs.curwords = 0;
  hlparsetext(cfg.cfgId, prs, query, elem_value, elem_len);
  FunctionCall3Coll(prsobj.prsheadline, 0, prs ?? 0, prsoptions ?? 0, query ?? 0);
  state_.transformed = true;
  return generateHeadline(prs);
}

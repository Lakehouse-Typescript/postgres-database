// ginfuncs.c
//   Functions to investigate the content of GIN indexes
//
// Copyright (c) 2014-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   contrib/pageinspect/ginfuncs.c
import { heap_form_tuple } from '../../backend/access/common/heaptuple.ts';
import { ginPostingListDecode } from '../../backend/access/gin/ginpostinglist.ts';
import { construct_array_builtin } from '../../backend/utils/adt/arrayfuncs.ts';
import { cstring_to_text, to_hex32 } from '../../backend/utils/adt/varlena.ts';
import { errcode, errdetail, errmsg } from '../../backend/utils/error/elog.ts';
import { DirectFunctionCall1Coll, pg_detoast_datum } from '../../backend/utils/fmgr/fmgr.ts';
import { end_MultiFuncCall, get_call_result_type, init_MultiFuncCall, per_MultiFuncCall } from '../../backend/utils/fmgr/funcapi.ts';
import { superuser } from '../../backend/utils/misc/superuser.ts';
import { GIN_COMPRESSED, GIN_DATA, GIN_DELETED, GIN_INCOMPLETE_SPLIT, GIN_LEAF, GIN_LIST, GIN_LIST_FULLROW, GIN_META, GinMetaPageData, GinPageOpaqueData, GinPostingList } from '../../include/access/ginblock.ts';
import { Pg_finfo_record } from '../../include/fmgr.ts';
import { TYPEFUNC_COMPOSITE } from '../../include/funcapi.ts';
import { HeapTupleGetDatum } from '../../include/funcapi.inline.ts';
import { ExprEndResult, ExprMultipleResult } from '../../include/nodes/execnodes.ts';
import { PageHeaderData } from '../../include/storage/bufpage.ts';
import { PageGetContents, PageGetSpecialSize, PageIsNew, PageValidateSpecialPointer } from '../../include/storage/bufpage.inline.ts';
import { ItemPointerData } from '../../include/storage/itemptr.ts';
import { ItemPointerGetDatum } from '../../include/storage/itemptr.inline.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, alignDown, elemAt, fillAs, newArray, samePtr, sizeof, struct } from '../../runtime/c.ts';
import { DatumGetPointer, Int32GetDatum, Int64GetDatum, UInt16GetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { pfree } from '../../runtime/memory.ts';
import { get_page_from_raw } from './rawpage.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { FuncCallContext } from '../../include/funcapi.ts';
import type { ReturnSetInfo } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';

export class gin_leafpage_items_state extends Struct {
  tupd: TupleDescData = null;
  seg: GinPostingList = null;
  lastseg: GinPostingList = null;
  $copy(s: any): void { this.tupd = s.tupd; this.seg = s.seg; this.lastseg = s.lastseg; }
  $clear(): void { this.tupd = null; this.seg = null; this.lastseg = null; }
  static at(p: gin_leafpage_items_state, i: number): gin_leafpage_items_state { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["tupd", 0, "ptr", 0], ["seg", 8, "ptr", 0], ["lastseg", 16, "ptr", 0]];
}

/** For error reports. */
const $c = 'ginfuncs.c';

let pg_finfo_gin_metapage_info$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_gin_metapage_info(): Pg_finfo_record {
  return pg_finfo_gin_metapage_info$my_finfo;
}

let pg_finfo_gin_page_opaque_info$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_gin_page_opaque_info(): Pg_finfo_record {
  return pg_finfo_gin_page_opaque_info$my_finfo;
}

let pg_finfo_gin_leafpage_items$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_gin_leafpage_items(): Pg_finfo_record {
  return pg_finfo_gin_leafpage_items$my_finfo;
}

export function gin_metapage_info(fcinfo: FunctionCallInfoBaseData): Datum {
  const raw_page: Ptr = pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value));
  const tupdesc = [null] as Arr<TupleDescData>;
  let page: Ptr = null;
  let opaq: GinPageOpaqueData = null;
  let metadata: GinMetaPageData = null;
  let resultTuple: HeapTupleData = null;
  if (!superuser()) {
    throw ereport(21, $c, 40, 'gin_metapage_info')(errcode(16797828), errmsg("must be superuser to use raw page functions"));
  }
  page = get_page_from_raw(raw_page);
  if (PageIsNew(page)) {
    fcinfo.isnull = true;
    return 0;
  }
  if (PageGetSpecialSize(page) !== 8) {
    throw ereport(21, $c, 50, 'gin_metapage_info')(errcode(50856066), errmsg("input page is not a valid GIN metapage"), errdetail("Expected special size %d, got %d.", 8, PageGetSpecialSize(page)));
  }
  opaq = GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
  if (opaq.flags !== GIN_META) {
    throw ereport(21, $c, 60, 'gin_metapage_info')(errcode(50856066), errmsg("input page is not a GIN metapage"), errdetail("Flags %04X, expected %04X", opaq.flags, 8));
  }
  // Build a tuple descriptor for our result type
  if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
    throw elog(21, $c, 68, 'gin_metapage_info')("return type must be a row type");
  }
  metadata = GinMetaPageData.of(PageGetContents(page));
  const nulls = newArray(10, false);
  fillAs(nulls, "bool", 0, 10);
  const values = newArray<Datum>(10, 0);
  values[0] = Int64GetDatum(BigInt(metadata.head));
  values[1] = Int64GetDatum(BigInt(metadata.tail));
  values[2] = Int32GetDatum(metadata.tailFreeSize | 0);
  values[3] = Int64GetDatum(BigInt(metadata.nPendingPages));
  values[4] = Int64GetDatum(metadata.nPendingHeapTuples);
  // statistics, updated by VACUUM
  values[5] = Int64GetDatum(BigInt(metadata.nTotalPages));
  values[6] = Int64GetDatum(BigInt(metadata.nEntryPages));
  values[7] = Int64GetDatum(BigInt(metadata.nDataPages));
  values[8] = Int64GetDatum(metadata.nEntries);
  values[9] = Int32GetDatum(metadata.ginVersion);
  // Build and return the result tuple.
  resultTuple = heap_form_tuple(tupdesc[0], values, nulls);
  return HeapTupleGetDatum(resultTuple);
}

export function gin_page_opaque_info(fcinfo: FunctionCallInfoBaseData): Datum {
  const raw_page: Ptr = pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value));
  const tupdesc = [null] as Arr<TupleDescData>;
  let page: Ptr = null;
  let opaq: GinPageOpaqueData = null;
  let resultTuple: HeapTupleData = null;
  let nflags: number = 0;
  let flagbits: number = 0;
  if (!superuser()) {
    throw ereport(21, $c, 110, 'gin_page_opaque_info')(errcode(16797828), errmsg("must be superuser to use raw page functions"));
  }
  page = get_page_from_raw(raw_page);
  if (PageIsNew(page)) {
    fcinfo.isnull = true;
    return 0;
  }
  if (PageGetSpecialSize(page) !== 8) {
    throw ereport(21, $c, 120, 'gin_page_opaque_info')(errcode(50856066), errmsg("input page is not a valid GIN data leaf page"), errdetail("Expected special size %d, got %d.", 8, PageGetSpecialSize(page)));
  }
  opaq = GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
  // Build a tuple descriptor for our result type
  if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
    throw elog(21, $c, 131, 'gin_page_opaque_info')("return type must be a row type");
  }
  // Convert the flags bitmask to an array of human-readable names
  flagbits = opaq.flags;
  const flags = newArray<Datum>(16, 0);
  if (flagbits & GIN_DATA) {
    flags[nflags++] = cstring_to_text($("data")) ?? 0;
  }
  if (flagbits & GIN_LEAF) {
    flags[nflags++] = cstring_to_text($("leaf")) ?? 0;
  }
  if (flagbits & GIN_DELETED) {
    flags[nflags++] = cstring_to_text($("deleted")) ?? 0;
  }
  if (flagbits & GIN_META) {
    flags[nflags++] = cstring_to_text($("meta")) ?? 0;
  }
  if (flagbits & GIN_LIST) {
    flags[nflags++] = cstring_to_text($("list")) ?? 0;
  }
  if (flagbits & GIN_LIST_FULLROW) {
    flags[nflags++] = cstring_to_text($("list_fullrow")) ?? 0;
  }
  if (flagbits & GIN_INCOMPLETE_SPLIT) {
    flags[nflags++] = cstring_to_text($("incomplete_split")) ?? 0;
  }
  if (flagbits & GIN_COMPRESSED) {
    flags[nflags++] = cstring_to_text($("compressed")) ?? 0;
  }
  flagbits &= -256;
  if (flagbits) {
    // any flags we don't recognize are printed in hex
    flags[nflags++] = DirectFunctionCall1Coll(to_hex32, 0, Int32GetDatum(flagbits));
  }
  const nulls = newArray(3, false);
  fillAs(nulls, "bool", 0, 3);
  const values = newArray<Datum>(3, 0);
  values[0] = Int64GetDatum(BigInt(opaq.rightlink));
  values[1] = Int32GetDatum(opaq.maxoff);
  values[2] = construct_array_builtin(flags, nflags, 25) ?? 0;
  // Build and return the result tuple.
  resultTuple = heap_form_tuple(tupdesc[0], values, nulls);
  return HeapTupleGetDatum(resultTuple);
}

export function gin_leafpage_items(fcinfo: FunctionCallInfoBaseData): Datum {
  const raw_page: Ptr = pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value));
  let fctx: FuncCallContext = null;
  let inter_call_data: gin_leafpage_items_state = null;
  if (!superuser()) {
    throw ereport(21, $c, 186, 'gin_leafpage_items')(errcode(16797828), errmsg("must be superuser to use raw page functions"));
  }
  if (fcinfo.flinfo.fn_extra === null) {
    const tupdesc = [null] as Arr<TupleDescData>;
    let mctx: MemoryContextData = null;
    let page: Ptr = null;
    let opaq: GinPageOpaqueData = null;
    fctx = init_MultiFuncCall(fcinfo);
    mctx = MemoryContextSwitchTo(fctx.multi_call_memory_ctx);
    page = get_page_from_raw(raw_page);
    if (PageIsNew(page)) {
      MemoryContextSwitchTo(mctx);
      fcinfo.isnull = true;
      return 0;
    }
    if (PageGetSpecialSize(page) !== 8) {
      throw ereport(21, $c, 209, 'gin_leafpage_items')(errcode(50856066), errmsg("input page is not a valid GIN data leaf page"), errdetail("Expected special size %d, got %d.", 8, PageGetSpecialSize(page)));
    }
    opaq = GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
    if (opaq.flags !== (GIN_DATA | GIN_LEAF | GIN_COMPRESSED)) {
      throw ereport(21, $c, 218, 'gin_leafpage_items')(errcode(50856066), errmsg("input page is not a compressed GIN data leaf page"), errdetail("Flags %04X, expected %04X", opaq.flags, 131));
    }
    inter_call_data = new gin_leafpage_items_state();
    // Build a tuple descriptor for our result type
    if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
      throw elog(21, $c, 229, 'gin_leafpage_items')("return type must be a row type");
    }
    inter_call_data.tupd = tupdesc[0];
    inter_call_data.seg = GinPostingList.from(PageGetContents(page), 8);
    inter_call_data.lastseg = GinPostingList.from(inter_call_data.seg, PageHeaderData.of(page).pd_lower - 24 - 8);
    fctx.user_fctx = inter_call_data;
    MemoryContextSwitchTo(mctx);
  }
  fctx = per_MultiFuncCall(fcinfo);
  inter_call_data = fctx.user_fctx;
  if (!samePtr(inter_call_data.seg, inter_call_data.lastseg)) {
    const cur: GinPostingList = inter_call_data.seg;
    let resultTuple: HeapTupleData = null;
    let result: Datum = 0;
    const ndecoded = [0];
    let i: number = 0;
    let tids: ItemPointerData = null;
    let tids_datum: Arr<Datum> = null;
    const nulls = newArray(3, false);
    fillAs(nulls, "bool", 0, 3);
    const values = newArray<Datum>(3, 0);
    values[0] = ItemPointerGetDatum(cur);
    values[1] = UInt16GetDatum(cur.nbytes);
    // build an array of decoded item pointers
    tids = ginPostingListDecode(cur, ndecoded);
    tids_datum = newArray<Datum>(ndecoded[0], 0);
    for (i = 0; i < ndecoded[0]; i++) {
      tids_datum[i] = ItemPointerGetDatum(ItemPointerData.at(tids, i));
    }
    values[2] = construct_array_builtin(tids_datum, ndecoded[0], 27) ?? 0;
    pfree(tids_datum);
    pfree(tids);
    // Build and return the result tuple.
    resultTuple = heap_form_tuple(inter_call_data.tupd, values, nulls);
    result = HeapTupleGetDatum(resultTuple);
    inter_call_data.seg = GinPostingList.from(cur, 8 /* bytes */ + alignDown(cur.nbytes + 1, 2));
    {
      let rsi: ReturnSetInfo = null;
      fctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return result;
    }
  }
  {
    let rsi: ReturnSetInfo = null;
    end_MultiFuncCall(fcinfo, fctx);
    rsi = fcinfo.resultinfo as any as ReturnSetInfo;
    rsi.isDone = ExprEndResult;
    fcinfo.isnull = true;
    return 0;
  }
}

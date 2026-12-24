// brinfuncs.c
//   Functions to investigate BRIN indexes
//
// Copyright (c) 2014-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   contrib/pageinspect/brinfuncs.c
import { brin_build_desc, brin_free_desc } from '../../backend/access/brin/brin.ts';
import { brin_deform_tuple } from '../../backend/access/brin/brin_tuple.ts';
import { heap_form_tuple } from '../../backend/access/common/heaptuple.ts';
import { index_close, index_open } from '../../backend/access/index/indexam.ts';
import { BlessTupleDesc } from '../../backend/executor/execTuples.ts';
import { cstring_to_text } from '../../backend/utils/adt/varlena.ts';
import { getTypeOutputInfo } from '../../backend/utils/cache/lsyscache.ts';
import { errcode, errdetail, errhint, errmsg } from '../../backend/utils/error/elog.ts';
import { OutputFunctionCall, fmgr_info, pg_detoast_datum } from '../../backend/utils/fmgr/fmgr.ts';
import { InitMaterializedSRF, end_MultiFuncCall, get_call_result_type, init_MultiFuncCall, per_MultiFuncCall } from '../../backend/utils/fmgr/funcapi.ts';
import { superuser } from '../../backend/utils/misc/superuser.ts';
import { tuplestore_putvalues } from '../../backend/utils/sort/tuplestore.ts';
import { psprintf } from '../../common/psprintf.ts';
import { appendStringInfoChar, appendStringInfoString, initStringInfo } from '../../common/stringinfo.ts';
import { BRIN_PAGETYPE_META, BRIN_PAGETYPE_REGULAR, BRIN_PAGETYPE_REVMAP, BrinMetaPageData, BrinSpecialSpace, REVMAP_PAGE_MAXITEMS, RevmapContents } from '../../include/access/brin_page.ts';
import { BrinTuple } from '../../include/access/brin_tuple.ts';
import { TupleDescAttr } from '../../include/access/tupdesc.inline.ts';
import { INT4OID, INT8OID } from '../../include/catalog/pg_type_d.ts';
import { FmgrInfo, Pg_finfo_record } from '../../include/fmgr.ts';
import { TYPEFUNC_COMPOSITE } from '../../include/funcapi.ts';
import { HeapTupleGetDatum } from '../../include/funcapi.inline.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { ExprEndResult, ExprMultipleResult } from '../../include/nodes/execnodes.ts';
import { PageHeaderData } from '../../include/storage/bufpage.ts';
import { PageGetContents, PageGetItem, PageGetItemId, PageGetMaxOffsetNumber, PageGetSpecialSize, PageIsNew, PageValidateSpecialPointer } from '../../include/storage/bufpage.inline.ts';
import { ItemPointerData } from '../../include/storage/itemptr.ts';
import { AccessShareLock } from '../../include/storage/lockdefs.ts';
import { FirstOffsetNumber } from '../../include/storage/off.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, allocOf, elemAt, newArray, padArray, struct } from '../../runtime/c.ts';
import { BoolGetDatum, DatumGetObjectId, DatumGetPointer, Int32GetDatum, Int64GetDatum, UInt16GetDatum, UInt32GetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { pfree } from '../../runtime/memory.ts';
import { get_page_from_raw } from './rawpage.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { BrinDesc, BrinOpcInfo } from '../../include/access/brin_internal.ts';
import type { BrinMemTuple, BrinValues } from '../../include/access/brin_tuple.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { FuncCallContext } from '../../include/funcapi.ts';
import type { ReturnSetInfo } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { ItemIdData } from '../../include/storage/itemid.ts';
import type { OffsetNumber } from '../../include/storage/off.ts';
import type { RelationData } from '../../include/utils/rel.ts';

export const BRIN_PAGE_ITEMS_V1_12 = 8;

export class brin_column_state extends Struct {
  nstored: number = 0;
  outputFn: FmgrInfo[] = null;
  $copy(s: any): void { this.nstored = s.nstored; }
  $clear(): void { this.nstored = 0; }
  static at(p: brin_column_state, i: number): brin_column_state { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["nstored", 0, "i32", 0], ["outputFn", 8, "obj[]", -1, () => FmgrInfo]];
}

export class Anon_brinfuncs_c_387 extends Struct {
  tids: ItemPointerData = null;
  idx: number = 0;
  $copy(s: any): void { this.tids = s.tids; this.idx = s.idx; }
  $clear(): void { this.tids = null; this.idx = 0; }
  static at(p: Anon_brinfuncs_c_387, i: number): Anon_brinfuncs_c_387 { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["tids", 0, "ptr", 0], ["idx", 8, "i32", 0]];
}

/** For error reports. */
const $c = 'brinfuncs.c';

let pg_finfo_brin_page_type$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_brin_page_type(): Pg_finfo_record {
  return pg_finfo_brin_page_type$my_finfo;
}

let pg_finfo_brin_page_items$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_brin_page_items(): Pg_finfo_record {
  return pg_finfo_brin_page_items$my_finfo;
}

let pg_finfo_brin_metapage_info$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_brin_metapage_info(): Pg_finfo_record {
  return pg_finfo_brin_metapage_info$my_finfo;
}

let pg_finfo_brin_revmap_data$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_brin_revmap_data(): Pg_finfo_record {
  return pg_finfo_brin_revmap_data$my_finfo;
}

export function brin_page_type(fcinfo: FunctionCallInfoBaseData): Datum {
  const raw_page: Ptr = pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value));
  let page: Ptr = null;
  let type: Ptr = null;
  if (!superuser()) {
    throw ereport(21, $c, 52, 'brin_page_type')(errcode(16797828), errmsg("must be superuser to use raw page functions"));
  }
  page = get_page_from_raw(raw_page);
  if (PageIsNew(page)) {
    fcinfo.isnull = true;
    return 0;
  }
  // verify the special space has the expected size
  if (PageGetSpecialSize(page) !== 8) {
    throw ereport(21, $c, 63, 'brin_page_type')(errcode(50856066), errmsg("input page is not a valid %s page", "BRIN"), errdetail("Expected special size %d, got %d.", 8, PageGetSpecialSize(page)));
  }
  switch (BrinSpecialSpace.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).vector$at(3)) {
    case BRIN_PAGETYPE_META:
      type = $("meta");
      break;
    case BRIN_PAGETYPE_REVMAP:
      type = $("revmap");
      break;
    case BRIN_PAGETYPE_REGULAR:
      type = $("regular");
      break;
    default:
      type = psprintf("unknown (%02x)", BrinSpecialSpace.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).vector$at(3));
      break;
  }
  return cstring_to_text(type) ?? 0;
}

/**
 * Verify that the given bytea contains a BRIN page of the indicated page
 * type, or die in the attempt.  A pointer to the page is returned.
 */
export function verify_brin_page(raw_page: Ptr, type: number, strtype: Ptr): Ptr {
  const page: Ptr = get_page_from_raw(raw_page);
  if (PageIsNew(page)) {
    return page;
  }
  // verify the special space has the expected size
  if (PageGetSpecialSize(page) !== 8) {
    throw ereport(21, $c, 103, 'verify_brin_page')(errcode(50856066), errmsg("input page is not a valid %s page", "BRIN"), errdetail("Expected special size %d, got %d.", 8, PageGetSpecialSize(page)));
  }
  // verify the special space says this page is what we want
  if (BrinSpecialSpace.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).vector$at(3) !== type) {
    throw ereport(21, $c, 112, 'verify_brin_page')(errcode(50856066), errmsg("page is not a BRIN page of type \"%s\"", strtype), errdetail("Expected special type %08x, got %08x.", type, BrinSpecialSpace.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).vector$at(3)));
  }
  return page;
}

// Number of output arguments (columns) for brin_page_items()

/**
 * Extract all item values from a BRIN index page
 *
 * Usage: SELECT * FROM brin_page_items(get_raw_page('idx', 1), 'idx'::regclass);
 */
export function brin_page_items(fcinfo: FunctionCallInfoBaseData): Datum {
  const raw_page: Ptr = pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value));
  const indexRelid: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const rsinfo: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  let indexRel: RelationData = null;
  let columns: Arr<brin_column_state> = null;
  let bdesc: BrinDesc = null;
  let dtup: BrinMemTuple = null;
  let page: Ptr = null;
  let offset: OffsetNumber = 0;
  let attno: AttrNumber = 0;
  let unusedItem: boolean = false;
  if (!superuser()) {
    throw ereport(21, $c, 145, 'brin_page_items')(errcode(16797828), errmsg("must be superuser to use raw page functions"));
  }
  InitMaterializedSRF(fcinfo, 0);
  // Version 1.12 added a new output column for the empty range flag. But as
  // it was added in the middle, it may cause crashes with function
  // definitions from older versions of the extension.
  //
  // There is no way to reliably avoid the problems created by the old
  // function definition at this point, so insist that the user update the
  // extension.
  if (rsinfo.setDesc.natts < BRIN_PAGE_ITEMS_V1_12) {
    throw ereport(21, $c, 161, 'brin_page_items')(errcode(50724996), errmsg("function has wrong number of declared columns"), errhint("To resolve the problem, update the \"pageinspect\" extension to the latest version."));
  }
  indexRel = index_open(indexRelid, AccessShareLock);
  if (indexRel.rd_rel.relam !== 3580) {
    throw ereport(21, $c, 169, 'brin_page_items')(errcode(151027844), errmsg("\"%s\" is not a %s index", indexRel.rd_rel.relname.data, "BRIN"));
  }
  bdesc = brin_build_desc(indexRel);
  // minimally verify the page we got
  page = verify_brin_page(raw_page, BRIN_PAGETYPE_REGULAR, $("regular"));
  if (PageIsNew(page)) {
    brin_free_desc(bdesc);
    index_close(indexRel, AccessShareLock);
    fcinfo.isnull = true;
    return 0;
  }
  // Initialize output functions for all indexed datatypes; simplifies
  // calling them later.
  columns = newArray(indexRel.rd_att.natts, null);
  for (attno = 1; attno <= bdesc.bd_tupdesc.natts; attno++) {
    const output = [0];
    const isVarlena = [false];
    let opcinfo: BrinOpcInfo = null;
    let i: number = 0;
    let column: brin_column_state = null;
    opcinfo = bdesc.bd_info[attno - 1];
    column = allocOf(brin_column_state, 8 /* outputFn */ + FmgrInfo.$size * opcinfo.oi_nstored);
    column.nstored = opcinfo.oi_nstored;
    for (i = 0; i < opcinfo.oi_nstored; i++) {
      getTypeOutputInfo(opcinfo.oi_typcache[i].type_id, output, isVarlena);
      fmgr_info(output[0], column.outputFn[i]);
    }
    columns[attno - 1] = column;
  }
  offset = FirstOffsetNumber;
  unusedItem = false;
  dtup = null;
  for (;;) {
    // This loop is called once for every attribute of every tuple in the
    // page.  At the start of a tuple, we get a NULL dtup; that's our
    // signal for obtaining and decoding the next one.  If that's not the
    // case, we output the next attribute.
    if (dtup === null) {
      let itemId: ItemIdData = null;
      // verify item status: if there's no data, we can't decode
      itemId = PageGetItemId(page, offset);
      if ((itemId.lp_flags | 0) !== 0) {
        dtup = brin_deform_tuple(bdesc, BrinTuple.of(PageGetItem(page, itemId)), null);
        attno = 1;
        unusedItem = false;
      } else {
        unusedItem = true;
      }
    } else {
      attno++;
    }
    const nulls = padArray(newArray(8, false), [false]);
    const values = newArray<Datum>(8, 0);
    if (unusedItem) {
      values[0] = UInt16GetDatum(offset);
      nulls[1] = true;
      nulls[2] = true;
      nulls[3] = true;
      nulls[4] = true;
      nulls[5] = true;
      nulls[6] = true;
      nulls[7] = true;
    } else {
      const att: number = attno - 1;
      values[0] = UInt16GetDatum(offset);
      switch (TupleDescAttr(rsinfo.setDesc, 1).atttypid) {
        case INT8OID:
          values[1] = Int64GetDatum(BigInt(dtup.bt_blkno));
          break;
        case INT4OID:
          // support for old extension version
          values[1] = UInt32GetDatum(dtup.bt_blkno);
          break;
        default:
          throw elog(21, $c, 273, 'brin_page_items')("incorrect output types");
      }
      values[2] = UInt16GetDatum(attno & 0xffff);
      values[3] = BoolGetDatum(dtup.bt_columns[att].bv_allnulls);
      values[4] = BoolGetDatum(dtup.bt_columns[att].bv_hasnulls);
      values[5] = BoolGetDatum(dtup.bt_placeholder);
      values[6] = BoolGetDatum(dtup.bt_empty_range);
      if (!dtup.bt_columns[att].bv_allnulls) {
        const bvalues: BrinValues = dtup.bt_columns[att];
        let first: boolean = false;
        let i: number = 0;
        const s = new StringInfoData();
        initStringInfo(s);
        appendStringInfoChar(s, 123 /* '{' */);
        first = true;
        for (i = 0; i < columns[att].nstored; i++) {
          let val: Ptr = null;
          if (!first) {
            appendStringInfoString(s, $(" .. "));
          }
          first = false;
          val = OutputFunctionCall(columns[att].outputFn[i], bvalues.bv_values[i]);
          appendStringInfoString(s, val);
          pfree(val);
        }
        appendStringInfoChar(s, 125 /* '}' */);
        values[7] = cstring_to_text(s.data) ?? 0;
        pfree(s.data);
      } else {
        nulls[7] = true;
      }
    }
    tuplestore_putvalues(rsinfo.setResult, rsinfo.setDesc, values, nulls);
    // If the item was unused, jump straight to the next one; otherwise,
    // the only cleanup needed here is to set our signal to go to the next
    // tuple in the following iteration, by freeing the current one.
    if (unusedItem) {
      offset = 1 + offset & 0xffff;
    } else if (attno >= bdesc.bd_tupdesc.natts) {
      pfree(dtup);
      dtup = null;
      offset = 1 + offset & 0xffff;
    }
    // If we're beyond the end of the page, we're done.
    if (offset > PageGetMaxOffsetNumber(page)) {
      break;
    }
  }
  brin_free_desc(bdesc);
  index_close(indexRel, AccessShareLock);
  return 0;
}

export function brin_metapage_info(fcinfo: FunctionCallInfoBaseData): Datum {
  const raw_page: Ptr = pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value));
  let page: Ptr = null;
  let meta: BrinMetaPageData = null;
  const tupdesc = [null] as Arr<TupleDescData>;
  let htup: HeapTupleData = null;
  if (!superuser()) {
    throw ereport(21, $c, 355, 'brin_metapage_info')(errcode(16797828), errmsg("must be superuser to use raw page functions"));
  }
  page = verify_brin_page(raw_page, BRIN_PAGETYPE_META, $("metapage"));
  if (PageIsNew(page)) {
    fcinfo.isnull = true;
    return 0;
  }
  // Build a tuple descriptor for our result type
  if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
    throw elog(21, $c, 366, 'brin_metapage_info')("return type must be a row type");
  }
  tupdesc[0] = BlessTupleDesc(tupdesc[0]);
  // Extract values from the metapage
  meta = BrinMetaPageData.of(PageGetContents(page));
  const values = newArray<Datum>(4, 0);
  values[0] = cstring_to_text(psprintf("0x%08X", meta.brinMagic)) ?? 0;
  values[1] = Int32GetDatum(meta.brinVersion | 0);
  values[2] = Int32GetDatum(meta.pagesPerRange | 0);
  values[3] = Int64GetDatum(BigInt(meta.lastRevmapPage));
  const nulls = padArray(newArray(4, false), [false]);
  htup = heap_form_tuple(tupdesc[0], values, nulls);
  return HeapTupleGetDatum(htup);
}

/** Return the TID array stored in a BRIN revmap page */
export function brin_revmap_data(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: Anon_brinfuncs_c_387 = null;
  let fctx: FuncCallContext = null;
  if (!superuser()) {
    throw ereport(21, $c, 395, 'brin_revmap_data')(errcode(16797828), errmsg("must be superuser to use raw page functions"));
  }
  if (fcinfo.flinfo.fn_extra === null) {
    const raw_page: Ptr = pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value));
    let mctx: MemoryContextData = null;
    let page: Ptr = null;
    // create a function context for cross-call persistence
    fctx = init_MultiFuncCall(fcinfo);
    // switch to memory context appropriate for multiple function calls
    mctx = MemoryContextSwitchTo(fctx.multi_call_memory_ctx);
    // minimally verify the page we got
    page = verify_brin_page(raw_page, BRIN_PAGETYPE_REVMAP, $("revmap"));
    if (PageIsNew(page)) {
      MemoryContextSwitchTo(mctx);
      fcinfo.isnull = true;
      return 0;
    }
    state_ = new Anon_brinfuncs_c_387();
    state_.tids = RevmapContents.of(PageGetContents(page)).rm_tids;
    state_.idx = 0;
    fctx.user_fctx = state_;
    MemoryContextSwitchTo(mctx);
  }
  fctx = per_MultiFuncCall(fcinfo);
  state_ = fctx.user_fctx;
  if (state_.idx < REVMAP_PAGE_MAXITEMS) {
    {
      let rsi: ReturnSetInfo = null;
      fctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return ItemPointerData.at(state_.tids, state_.idx++) ?? 0;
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

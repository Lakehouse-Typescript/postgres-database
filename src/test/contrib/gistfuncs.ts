// gistfuncs.c
//   Functions to investigate the content of GiST indexes
//
// Copyright (c) 2014-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   contrib/pageinspect/gistfuncs.c
import { heap_form_tuple } from '../../backend/access/common/heaptuple.ts';
import { index_deform_tuple } from '../../backend/access/common/indextuple.ts';
import { CreateTupleDescTruncatedCopy } from '../../backend/access/common/tupdesc.ts';
import { index_close, index_open } from '../../backend/access/index/indexam.ts';
import { construct_array_builtin } from '../../backend/utils/adt/arrayfuncs.ts';
import { pg_get_indexdef_columns_extended } from '../../backend/utils/adt/ruleutils.ts';
import { cstring_to_text, to_hex32 } from '../../backend/utils/adt/varlena.ts';
import { getTypeOutputInfo } from '../../backend/utils/cache/lsyscache.ts';
import { errcode, errdetail, errmsg } from '../../backend/utils/error/elog.ts';
import { DirectFunctionCall1Coll, OidOutputFunctionCall, pg_detoast_datum } from '../../backend/utils/fmgr/fmgr.ts';
import { InitMaterializedSRF, get_call_result_type } from '../../backend/utils/fmgr/funcapi.ts';
import { superuser } from '../../backend/utils/misc/superuser.ts';
import { tuplestore_putvalues } from '../../backend/utils/sort/tuplestore.ts';
import { appendStringInfo, appendStringInfoChar, appendStringInfoString, initStringInfo } from '../../common/stringinfo.ts';
import { F_DELETED, F_FOLLOW_RIGHT, F_HAS_GARBAGE, F_LEAF, F_TUPLES_DELETED, GISTPageOpaqueData, GIST_PAGE_ID } from '../../include/access/gist.ts';
import { IndexTupleData } from '../../include/access/itup.ts';
import { IndexTupleSize } from '../../include/access/itup.inline.ts';
import { TupleDescAttr } from '../../include/access/tupdesc.inline.ts';
import { VARHDRSZ } from '../../include/c.ts';
import { Pg_finfo_record } from '../../include/fmgr.ts';
import { TYPEFUNC_COMPOSITE } from '../../include/funcapi.ts';
import { HeapTupleGetDatum } from '../../include/funcapi.inline.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { PageHeaderData } from '../../include/storage/bufpage.ts';
import { PageGetItem, PageGetItemId, PageGetLSN, PageGetMaxOffsetNumber, PageGetSpecialSize, PageIsNew, PageValidateSpecialPointer, PageXLogRecPtrGet } from '../../include/storage/bufpage.inline.ts';
import { ItemPointerGetDatum } from '../../include/storage/itemptr.inline.ts';
import { AccessShareLock } from '../../include/storage/lockdefs.ts';
import { FirstOffsetNumber, InvalidOffsetNumber } from '../../include/storage/off.ts';
import { _ISspace } from '../../include/system.ts';
import { LSNGetDatum } from '../../include/utils/pg_lsn.inline.ts';
import { RULE_INDEXDEF_KEYS_ONLY, RULE_INDEXDEF_PRETTY } from '../../include/utils/ruleutils.ts';
import { $, Arr, Datum, Mem, Ptr, fillAs, memOf, memcpy, newArray, offOf, ptrTo, sizeof, struct, toInt16 } from '../../runtime/c.ts';
import { BoolGetDatum, DatumGetObjectId, DatumGetPointer, Int16GetDatum, Int32GetDatum, Int64GetDatum, SET_VARSIZE, VARDATA } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { __ctype_b_loc } from '../../runtime/libc.ts';
import { palloc } from '../../runtime/memory.ts';
import { get_page_from_raw } from './rawpage.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { ReturnSetInfo } from '../../include/nodes/execnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { ItemIdData } from '../../include/storage/itemid.ts';
import type { OffsetNumber } from '../../include/storage/off.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** For error reports. */
const $c = 'gistfuncs.c';

let pg_finfo_gist_page_opaque_info$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_gist_page_opaque_info(): Pg_finfo_record {
  return pg_finfo_gist_page_opaque_info$my_finfo;
}

let pg_finfo_gist_page_items$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_gist_page_items(): Pg_finfo_record {
  return pg_finfo_gist_page_items$my_finfo;
}

let pg_finfo_gist_page_items_bytea$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_gist_page_items_bytea(): Pg_finfo_record {
  return pg_finfo_gist_page_items_bytea$my_finfo;
}

/**
 * Verify that the given bytea contains a GIST page or die in the attempt.
 * A pointer to the page is returned.
 */
export function verify_gist_page(raw_page: Ptr): Ptr {
  const page: Ptr = get_page_from_raw(raw_page);
  let opaq: GISTPageOpaqueData = null;
  if (PageIsNew(page)) {
    return page;
  }
  // verify the special space has the expected size
  if (PageGetSpecialSize(page) !== 16) {
    throw ereport(21, $c, 54, 'verify_gist_page')(errcode(50856066), errmsg("input page is not a valid %s page", "GiST"), errdetail("Expected special size %d, got %d.", 16, PageGetSpecialSize(page)));
  }
  opaq = GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
  if (opaq.gist_page_id !== GIST_PAGE_ID) {
    throw ereport(21, $c, 63, 'verify_gist_page')(errcode(50856066), errmsg("input page is not a valid %s page", "GiST"), errdetail("Expected %08x, got %08x.", 0xff81, opaq.gist_page_id));
  }
  return page;
}

export function gist_page_opaque_info(fcinfo: FunctionCallInfoBaseData): Datum {
  const raw_page: Ptr = pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value));
  const tupdesc = [null] as Arr<TupleDescData>;
  let page: Ptr = null;
  let resultTuple: HeapTupleData = null;
  let nflags: number = 0;
  let flagbits: number = 0;
  if (!superuser()) {
    throw ereport(21, $c, 87, 'gist_page_opaque_info')(errcode(16797828), errmsg("must be superuser to use raw page functions"));
  }
  page = verify_gist_page(raw_page);
  if (PageIsNew(page)) {
    fcinfo.isnull = true;
    return 0;
  }
  // Build a tuple descriptor for our result type
  if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
    throw elog(21, $c, 98, 'gist_page_opaque_info')("return type must be a row type");
  }
  // Convert the flags bitmask to an array of human-readable names
  flagbits = GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags;
  const flags = newArray<Datum>(16, 0);
  if (flagbits & F_LEAF) {
    flags[nflags++] = cstring_to_text($("leaf")) ?? 0;
  }
  if (flagbits & F_DELETED) {
    flags[nflags++] = cstring_to_text($("deleted")) ?? 0;
  }
  if (flagbits & F_TUPLES_DELETED) {
    flags[nflags++] = cstring_to_text($("tuples_deleted")) ?? 0;
  }
  if (flagbits & F_FOLLOW_RIGHT) {
    flags[nflags++] = cstring_to_text($("follow_right")) ?? 0;
  }
  if (flagbits & F_HAS_GARBAGE) {
    flags[nflags++] = cstring_to_text($("has_garbage")) ?? 0;
  }
  flagbits &= -32;
  if (flagbits) {
    // any flags we don't recognize are printed in hex
    flags[nflags++] = DirectFunctionCall1Coll(to_hex32, 0, Int32GetDatum(flagbits));
  }
  const nulls = newArray(4, false);
  fillAs(nulls, "bool", 0, 4);
  const values = newArray<Datum>(4, 0);
  values[0] = LSNGetDatum(PageGetLSN(page));
  values[1] = LSNGetDatum(PageXLogRecPtrGet(GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)))));
  values[2] = Int64GetDatum(BigInt(GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).rightlink));
  values[3] = construct_array_builtin(flags, nflags, 25) ?? 0;
  // Build and return the result tuple.
  resultTuple = heap_form_tuple(tupdesc[0], values, nulls);
  return HeapTupleGetDatum(resultTuple);
}

export function gist_page_items_bytea(fcinfo: FunctionCallInfoBaseData): Datum {
  const raw_page: Ptr = pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value));
  const rsinfo: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  let page: Ptr = null;
  let offset: OffsetNumber = 0;
  let maxoff: OffsetNumber = InvalidOffsetNumber;
  if (!superuser()) {
    throw ereport(21, $c, 142, 'gist_page_items_bytea')(errcode(16797828), errmsg("must be superuser to use raw page functions"));
  }
  InitMaterializedSRF(fcinfo, 0);
  page = verify_gist_page(raw_page);
  if (PageIsNew(page)) {
    fcinfo.isnull = true;
    return 0;
  }
  // Avoid bogus PageGetMaxOffsetNumber() call with deleted pages
  if (GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 2) {
    elog(18, $c, 155, 'gist_page_items_bytea')?.("page is deleted");
  } else {
    maxoff = PageGetMaxOffsetNumber(page);
  }
  for (offset = FirstOffsetNumber; offset <= maxoff; offset++) {
    let id: ItemIdData = null;
    let itup: IndexTupleData = null;
    let tuple_bytea: Ptr = null;
    let tuple_len: number = 0;
    id = PageGetItemId(page, offset);
    if (id === null) {
      throw elog(21, $c, 173, 'gist_page_items_bytea')("invalid ItemId");
    }
    itup = IndexTupleData.of(PageGetItem(page, id));
    tuple_len = IndexTupleSize(itup) | 0;
    const nulls = newArray(5, false);
    fillAs(nulls, "bool", 0, 5);
    const values = newArray<Datum>(5, 0);
    values[0] = Int16GetDatum(toInt16(offset));
    values[1] = ItemPointerGetDatum(itup);
    values[2] = Int32GetDatum(IndexTupleSize(itup) | 0);
    tuple_bytea = palloc(tuple_len + VARHDRSZ);
    SET_VARSIZE(tuple_bytea, tuple_len + VARHDRSZ);
    memcpy(VARDATA(tuple_bytea), itup, tuple_len);
    values[3] = BoolGetDatum((id.lp_flags | 0) === 3);
    values[4] = tuple_bytea ?? 0;
    tuplestore_putvalues(rsinfo.setResult, rsinfo.setDesc, values, nulls);
  }
  return 0;
}

export function gist_page_items(fcinfo: FunctionCallInfoBaseData): Datum {
  const raw_page: Ptr = pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value));
  const indexRelid: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const rsinfo: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  let indexRel: RelationData = null;
  let tupdesc: TupleDescData = null;
  let page: Ptr = null;
  let flagbits: number = 0;
  let printflags: number = 0;
  let offset: OffsetNumber = 0;
  let maxoff: OffsetNumber = InvalidOffsetNumber;
  let index_columns: Ptr = null;
  if (!superuser()) {
    throw ereport(21, $c, 212, 'gist_page_items')(errcode(16797828), errmsg("must be superuser to use raw page functions"));
  }
  InitMaterializedSRF(fcinfo, 0);
  // Open the relation
  indexRel = index_open(indexRelid, AccessShareLock);
  if (indexRel.rd_rel.relam !== 783) {
    throw ereport(21, $c, 222, 'gist_page_items')(errcode(151027844), errmsg("\"%s\" is not a %s index", indexRel.rd_rel.relname.data, "GiST"));
  }
  page = verify_gist_page(raw_page);
  if (PageIsNew(page)) {
    index_close(indexRel, AccessShareLock);
    fcinfo.isnull = true;
    return 0;
  }
  flagbits = GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags;
  // Included attributes are added when dealing with leaf pages, discarded
  // for non-leaf pages as these include only data for key attributes.
  printflags |= RULE_INDEXDEF_PRETTY;
  if (flagbits & F_LEAF) {
    tupdesc = indexRel.rd_att;
  } else {
    tupdesc = CreateTupleDescTruncatedCopy(indexRel.rd_att, indexRel.rd_index.indnkeyatts);
    printflags |= RULE_INDEXDEF_KEYS_ONLY;
  }
  index_columns = pg_get_indexdef_columns_extended(indexRelid, printflags);
  // Avoid bogus PageGetMaxOffsetNumber() call with deleted pages
  if (GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 2) {
    elog(18, $c, 258, 'gist_page_items')?.("page is deleted");
  } else {
    maxoff = PageGetMaxOffsetNumber(page);
  }
  for (offset = FirstOffsetNumber; offset <= maxoff; offset++) {
    let id: ItemIdData = null;
    let itup: IndexTupleData = null;
    let i: number = 0;
    id = PageGetItemId(page, offset);
    if (id === null) {
      throw elog(21, $c, 278, 'gist_page_items')("invalid ItemId");
    }
    itup = IndexTupleData.of(PageGetItem(page, id));
    const itup_isnull = newArray(32, false);
    const itup_values = newArray<Datum>(32, 0);
    index_deform_tuple(itup, tupdesc, itup_values, itup_isnull);
    const nulls = newArray(5, false);
    fillAs(nulls, "bool", 0, 5);
    const values = newArray<Datum>(5, 0);
    values[0] = Int16GetDatum(toInt16(offset));
    values[1] = ItemPointerGetDatum(itup);
    values[2] = Int32GetDatum(IndexTupleSize(itup) | 0);
    values[3] = BoolGetDatum((id.lp_flags | 0) === 3);
    if (index_columns) {
      const buf = new StringInfoData();
      initStringInfo(buf);
      appendStringInfo(buf, "(%s)=(", index_columns);
      // Most of this is copied from record_out().
      for (i = 0; i < tupdesc.natts; i++) {
        let value: Ptr = null;
        let tmp$: Mem = null, tmp = 0;
        let nq: boolean = false;
        if (itup_isnull[i]) {
          value = $("null");
        } else {
          const foutoid = [0];
          const typisvarlena = [false];
          let typoid: Oid = 0;
          typoid = TupleDescAttr(tupdesc, i).atttypid;
          getTypeOutputInfo(typoid, foutoid, typisvarlena);
          value = OidOutputFunctionCall(foutoid[0], itup_values[i]);
        }
        if (i === indexRel.rd_index.indnkeyatts) {
          appendStringInfoString(buf, $(") INCLUDE ("));
        } else if (i > 0) {
          appendStringInfoString(buf, $(", "));
        }
        // Check whether we need double quotes for this value
        nq = value.$m.i8[value.$o] === 0 /* \x0 */; // force quotes for empty string
        for (tmp$ = memOf(value), tmp = offOf(value); tmp$.i8[tmp]; ptrTo(tmp$, tmp++)) {
          const ch: number = tmp$.i8[tmp];
          if (ch === 34 /* '"' */ || ch === 92 /* '\' */ || ch === 40 /* '(' */ || ch === 41 /* ')' */ || ch === 44 /* ',' */ || (__ctype_b_loc()[0][ch & 0xff] & _ISspace) !== 0) {
            nq = true;
            break;
          }
        }
        // And emit the string
        if (nq) {
          buf.len + 1 >= buf.maxlen ? appendStringInfoChar(buf, 34 /* '"' */) : (buf.data.$put(buf.len, 34 /* '"' */), buf.data.$put(++buf.len, 0 /* \x0 */));
        }
        for (tmp$ = memOf(value), tmp = offOf(value); tmp$.i8[tmp]; ptrTo(tmp$, tmp++)) {
          const ch: number = tmp$.i8[tmp];
          if (ch === 34 /* '"' */ || ch === 92 /* '\' */) {
            buf.len + 1 >= buf.maxlen ? appendStringInfoChar(buf, ch) : (buf.data.$put(buf.len, ch), buf.data.$put(++buf.len, 0 /* \x0 */));
          }
          buf.len + 1 >= buf.maxlen ? appendStringInfoChar(buf, ch) : (buf.data.$put(buf.len, ch), buf.data.$put(++buf.len, 0 /* \x0 */));
        }
        if (nq) {
          buf.len + 1 >= buf.maxlen ? appendStringInfoChar(buf, 34 /* '"' */) : (buf.data.$put(buf.len, 34 /* '"' */), buf.data.$put(++buf.len, 0 /* \x0 */));
        }
      }
      appendStringInfoChar(buf, 41 /* ')' */);
      values[4] = cstring_to_text(buf.data) ?? 0;
      nulls[4] = false;
    } else {
      values[4] = 0;
      nulls[4] = true;
    }
    tuplestore_putvalues(rsinfo.setResult, rsinfo.setDesc, values, nulls);
  }
  index_close(indexRel, AccessShareLock);
  return 0;
}

// heapfuncs.c
//   Functions to investigate heap pages
//
// We check the input to these functions for corrupt pointers etc. that
// might cause crashes, but at the same time we try to print out as much
// information as possible, even if it's nonsense. That's because if a
// page is corrupt, we don't know why and how exactly it is corrupt, so we
// let the user judge it.
//
// These functions are restricted to superusers for the fear of introducing
// security holes if the input checking isn't as water-tight as it should be.
// You'd need to be superuser to obtain a raw page image anyway, so
// there's hardly any use case for using these without superuser-rights
// anyway.
//
// Copyright (c) 2007-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   contrib/pageinspect/heapfuncs.c
import { heap_form_tuple } from '../../backend/access/common/heaptuple.ts';
import { relation_close, relation_open } from '../../backend/access/common/relation.ts';
import { accumArrayResult, construct_array_builtin, construct_empty_array, initArrayResult, makeArrayResult } from '../../backend/utils/adt/arrayfuncs.ts';
import { cstring_to_text, text_to_cstring } from '../../backend/utils/adt/varlena.ts';
import { errcode, errmsg } from '../../backend/utils/error/elog.ts';
import { pg_detoast_datum, pg_detoast_datum_copy, pg_detoast_datum_packed } from '../../backend/utils/fmgr/fmgr.ts';
import { end_MultiFuncCall, get_call_result_type, init_MultiFuncCall, per_MultiFuncCall } from '../../backend/utils/fmgr/funcapi.ts';
import { pg_mblen_cstr } from '../../backend/utils/mb/mbutils.ts';
import { superuser } from '../../backend/utils/misc/superuser.ts';
import { CurrentMemoryContext } from '../../backend/utils/mmgr/mcxt.ts';
import { HEAP_COMBOCID, HEAP_HASEXTERNAL, HEAP_HASNULL, HEAP_HASOID_OLD, HEAP_HASVARWIDTH, HEAP_HOT_UPDATED, HEAP_KEYS_UPDATED, HEAP_MOVED, HEAP_MOVED_IN, HEAP_MOVED_OFF, HEAP_NATTS_MASK, HEAP_ONLY_TUPLE, HEAP_UPDATED, HEAP_XMAX_COMMITTED, HEAP_XMAX_EXCL_LOCK, HEAP_XMAX_INVALID, HEAP_XMAX_IS_MULTI, HEAP_XMAX_KEYSHR_LOCK, HEAP_XMAX_LOCK_ONLY, HEAP_XMAX_SHR_LOCK, HEAP_XMIN_COMMITTED, HEAP_XMIN_FROZEN, HEAP_XMIN_INVALID, HeapTupleHeaderData, MinHeapTupleSize, SizeofHeapTupleHeader } from '../../include/access/htup_details.ts';
import { BITMAPLEN, HeapTupleHeaderGetRawCommandId, HeapTupleHeaderGetRawXmax, HeapTupleHeaderGetRawXmin } from '../../include/access/htup_details.inline.ts';
import { TupleDescCompactAttr } from '../../include/access/tupdesc.inline.ts';
import { VARHDRSZ } from '../../include/c.ts';
import { HEAP_TABLE_AM_OID } from '../../include/catalog/pg_am_d.ts';
import { RELKIND_SEQUENCE } from '../../include/catalog/pg_class_d.ts';
import { BYTEAOID, TEXTOID } from '../../include/catalog/pg_type_d.ts';
import { Pg_finfo_record } from '../../include/fmgr.ts';
import { TYPEFUNC_COMPOSITE } from '../../include/funcapi.ts';
import { HeapTupleGetDatum } from '../../include/funcapi.inline.ts';
import { ExprEndResult, ExprMultipleResult } from '../../include/nodes/execnodes.ts';
import { BLCKSZ } from '../../include/pg_config.ts';
import { BITS_PER_BYTE } from '../../include/pg_config_manual.ts';
import { pg_popcount } from '../../include/port/pg_bitutils.inline.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { PageGetItem, PageGetItemId, PageGetMaxOffsetNumber } from '../../include/storage/bufpage.inline.ts';
import { AccessShareLock } from '../../include/storage/lockdefs.ts';
import { FirstOffsetNumber } from '../../include/storage/off.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, alignDown, arrAt, bytesOf, elemAt, fillAs, memcpy, newArray, padArray, readU32, scalarBox, struct, toInt8 } from '../../runtime/c.ts';
import { DatumGetBool, DatumGetInt16, DatumGetObjectId, DatumGetPointer, ObjectIdGetDatum, SET_VARSIZE, UInt16GetDatum, UInt32GetDatum, UInt8GetDatum, VARATT_IS_EXTERNAL, VARATT_IS_EXTERNAL_INDIRECT, VARATT_IS_EXTERNAL_ONDISK, VARDATA, VARSIZE, VARSIZE_ANY, att_isnull } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strlen } from '../../runtime/libc.ts';
import { palloc, pfree } from '../../runtime/memory.ts';
import { get_page_from_raw } from './rawpage.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { CompactAttribute, TupleDescData } from '../../include/access/tupdesc.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { FuncCallContext } from '../../include/funcapi.ts';
import type { ReturnSetInfo } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { ItemIdData } from '../../include/storage/itemid.ts';
import type { ArrayBuildState, ArrayType } from '../../include/utils/array.ts';
import type { RelationData } from '../../include/utils/rel.ts';

export class heap_page_items_state extends Struct {
  tupd: TupleDescData = null;
  page: Ptr = null;
  offset: number = 0;
  $copy(s: any): void { this.tupd = s.tupd; this.page = s.page; this.offset = s.offset; }
  $clear(): void { this.tupd = null; this.page = null; this.offset = 0; }
  static at(p: heap_page_items_state, i: number): heap_page_items_state { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["tupd", 0, "ptr", 0], ["page", 8, "ptr", 0], ["offset", 16, "u16", 0]];
}

/** For error reports. */
const $c = 'heapfuncs.c';

/**
 * It's not supported to create tuples with oids anymore, but when pg_upgrade
 * was used to upgrade from an older version, tuples might still have an
 * oid. Seems worthwhile to display that.
 */
export function HeapTupleHeaderGetOidOld(tup: HeapTupleHeaderData): Oid {
  if (tup.t_infomask & HEAP_HASOID_OLD) {
    return readU32(tup.$add(tup.t_hoff + -4));
  } else {
    return InvalidOid;
  }
}

/**
 * bits_to_text
 *
 * Converts a uint8-array of 'len' bits to a human-readable
 * c-string representation.
 */
export function bits_to_text(bits: Ptr, len: number): Ptr {
  let i: number = 0;
  let str: Ptr = null;
  str = palloc(len + 1);
  for (i = 0; i < len; i++) {
    str.$m.i8[str.$o + i] = toInt8(bits.$m.u8[bits.$o + Math.trunc(i / 8)] & 1 << i % 8 ? 49 /* '1' */ : 48 /* '0' */);
  }
  str.$m.i8[str.$o + i] = 0 /* \x0 */;
  return str;
}

/**
 * text_to_bits
 *
 * Converts a c-string representation of bits into a uint8-array. This is
 * the reverse operation of previous routine.
 */
export function text_to_bits(str: Ptr, len: number): Ptr {
  let bits: Ptr = null;
  let off: number = 0;
  let byte: number = 0;
  bits = palloc(len + 1);
  while (off < len) {
    if (off % 8 === 0) {
      byte = 0;
    }
    if (str.$m.i8[str.$o + off] === 48 /* '0' */ || str.$m.i8[str.$o + off] === 49 /* '1' */) {
      byte = toInt8(byte | str.$m.i8[str.$o + off] - 48 /* '0' */ << off % 8);
    } else {
      throw ereport(21, $c, 102, 'text_to_bits')(errcode(16779816), errmsg("invalid character \"%.*s\" in t_bits string", pg_mblen_cstr(str.$add(off)), str.$add(off)));
    }
    if (off % 8 === 7) {
      bits.$m.u8[bits.$o + Math.trunc(off / 8)] = byte & 0xff;
    }
    off++;
  }
  return bits;
}

/**
 * heap_page_items
 *
 * Allows inspection of line pointers and tuple headers of a heap page.
 */
let pg_finfo_heap_page_items$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_heap_page_items(): Pg_finfo_record {
  return pg_finfo_heap_page_items$my_finfo;
}

export function heap_page_items(fcinfo: FunctionCallInfoBaseData): Datum {
  const raw_page: Ptr = pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value));
  let inter_call_data: heap_page_items_state = null;
  let fctx: FuncCallContext = null;
  if (!superuser()) {
    throw ereport(21, $c, 138, 'heap_page_items')(errcode(16797828), errmsg("must be superuser to use raw page functions"));
  }
  if (fcinfo.flinfo.fn_extra === null) {
    const tupdesc = [null] as Arr<TupleDescData>;
    let mctx: MemoryContextData = null;
    fctx = init_MultiFuncCall(fcinfo);
    mctx = MemoryContextSwitchTo(fctx.multi_call_memory_ctx);
    inter_call_data = new heap_page_items_state();
    // Build a tuple descriptor for our result type
    if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
      throw elog(21, $c, 154, 'heap_page_items')("return type must be a row type");
    }
    inter_call_data.tupd = tupdesc[0];
    inter_call_data.offset = FirstOffsetNumber;
    inter_call_data.page = get_page_from_raw(raw_page);
    fctx.max_calls = BigInt(PageGetMaxOffsetNumber(inter_call_data.page));
    fctx.user_fctx = inter_call_data;
    MemoryContextSwitchTo(mctx);
  }
  fctx = per_MultiFuncCall(fcinfo);
  inter_call_data = fctx.user_fctx;
  if (fctx.call_cntr < fctx.max_calls) {
    const page: Ptr = inter_call_data.page;
    let resultTuple: HeapTupleData = null;
    let result: Datum = 0;
    let id: ItemIdData = null;
    let lp_offset: number = 0;
    let lp_flags: number = 0;
    let lp_len: number = 0;
    const nulls = newArray(14, false);
    fillAs(nulls, "bool", 0, 14);
    // Extract information from the line pointer
    id = PageGetItemId(page, inter_call_data.offset);
    lp_offset = id.lp_off & 0xffff;
    lp_flags = id.lp_flags & 0xffff;
    lp_len = id.lp_len & 0xffff;
    const values = newArray<Datum>(14, 0);
    values[0] = UInt16GetDatum(inter_call_data.offset);
    values[1] = UInt16GetDatum(lp_offset);
    values[2] = UInt16GetDatum(lp_flags);
    values[3] = UInt16GetDatum(lp_len);
    // We do just enough validity checking to make sure we don't reference
    // data outside the page passed to us. The page could be corrupt in
    // many other ways, but at least we won't crash.
    if ((id.lp_len | 0) !== 0 && lp_len >= MinHeapTupleSize && lp_offset === alignDown(lp_offset + 7, 8) && lp_offset + lp_len <= BLCKSZ) {
      let tuphdr: HeapTupleHeaderData = null;
      // Extract information from the tuple header
      tuphdr = HeapTupleHeaderData.of(PageGetItem(page, id));
      values[4] = UInt32GetDatum(HeapTupleHeaderGetRawXmin(tuphdr));
      values[5] = UInt32GetDatum(HeapTupleHeaderGetRawXmax(tuphdr));
      // shared with xvac
      values[6] = UInt32GetDatum(HeapTupleHeaderGetRawCommandId(tuphdr));
      values[7] = tuphdr.t_ctid ?? 0;
      values[8] = UInt32GetDatum(tuphdr.t_infomask2);
      values[9] = UInt32GetDatum(tuphdr.t_infomask);
      values[10] = UInt8GetDatum(tuphdr.t_hoff);
      // We already checked that the item is completely within the raw
      // page passed to us, with the length given in the line pointer.
      // But t_hoff could be out of range, so check it before relying on
      // it to fetch additional info.
      if (tuphdr.t_hoff >= SizeofHeapTupleHeader && tuphdr.t_hoff <= lp_len && tuphdr.t_hoff === alignDown(tuphdr.t_hoff + 7, 8)) {
        let tuple_data_len: number = 0;
        let tuple_data_bytea: Ptr = null;
        // Copy null bitmask and OID, if present
        if (tuphdr.t_infomask & HEAP_HASNULL) {
          let bitmaplen: number = 0;
          bitmaplen = BITMAPLEN(tuphdr.t_infomask2 & 0x7ff);
          // better range-check the attribute count, too
          if (bitmaplen <= tuphdr.t_hoff - SizeofHeapTupleHeader) {
            values[11] = cstring_to_text(bits_to_text(tuphdr.t_bits, bitmaplen * 8)) ?? 0;
          } else {
            nulls[11] = true;
          }
        } else {
          nulls[11] = true;
        }
        if (tuphdr.t_infomask & HEAP_HASOID_OLD) {
          values[12] = ObjectIdGetDatum(HeapTupleHeaderGetOidOld(tuphdr));
        } else {
          nulls[12] = true;
        }
        // Copy raw tuple data into bytea attribute
        tuple_data_len = lp_len - tuphdr.t_hoff;
        tuple_data_bytea = palloc(tuple_data_len + VARHDRSZ);
        SET_VARSIZE(tuple_data_bytea, tuple_data_len + VARHDRSZ);
        if (tuple_data_len > 0) {
          memcpy(VARDATA(tuple_data_bytea), tuphdr.$add(tuphdr.t_hoff), tuple_data_len);
        }
        values[13] = tuple_data_bytea ?? 0;
      } else {
        nulls[11] = true;
        nulls[12] = true;
        nulls[13] = true;
      }
    } else {
      // The line pointer is not used, or it's invalid. Set the rest of
      // the fields to NULL
      let i: number = 0;
      for (i = 4; i <= 13; i++) {
        nulls[i] = true;
      }
    }
    // Build and return the result tuple.
    resultTuple = heap_form_tuple(inter_call_data.tupd, values, nulls);
    result = HeapTupleGetDatum(resultTuple);
    inter_call_data.offset = inter_call_data.offset + 1;
    {
      let rsi: ReturnSetInfo = null;
      fctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return result;
    }
  } else {
    {
      let rsi: ReturnSetInfo = null;
      end_MultiFuncCall(fcinfo, fctx);
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprEndResult;
      fcinfo.isnull = true;
      return 0;
    }
  }
}

/**
 * tuple_data_split_internal
 *
 * Split raw tuple data taken directly from a page into an array of bytea
 * elements. This routine does a lookup on NULL values and creates array
 * elements accordingly. This is a reimplementation of nocachegetattr()
 * in heaptuple.c simplified for educational purposes.
 */
export function tuple_data_split_internal(relid: Oid, tupdata: Ptr, tupdata_len: number, t_infomask: number, t_infomask2: number, t_bits: Ptr, do_detoast: boolean): Datum {
  let raw_attrs: ArrayBuildState = null;
  let nattrs: number = 0;
  let i: number = 0;
  let off: number = 0;
  let rel: RelationData = null;
  let tupdesc: TupleDescData = null;
  // Get tuple descriptor from relation OID
  rel = relation_open(relid, AccessShareLock);
  tupdesc = rel.rd_att;
  raw_attrs = initArrayResult(BYTEAOID, CurrentMemoryContext, false);
  nattrs = tupdesc.natts;
  // Sequences always use heap AM, but they don't show that in the catalogs.
  if (rel.rd_rel.relkind !== RELKIND_SEQUENCE && rel.rd_rel.relam !== HEAP_TABLE_AM_OID) {
    throw ereport(21, $c, 330, 'tuple_data_split_internal')(errcode(1088), errmsg("only heap AM is supported"));
  }
  if (nattrs < (t_infomask2 & HEAP_NATTS_MASK)) {
    throw ereport(21, $c, 334, 'tuple_data_split_internal')(errcode(16779816), errmsg("number of attributes in tuple header is greater than number of attributes in tuple descriptor"));
  }
  for (i = 0; i < nattrs; i++) {
    let attr: CompactAttribute = null;
    let is_null: boolean = false;
    let attr_data: Ptr = null;
    attr = TupleDescCompactAttr(tupdesc, i);
    // Tuple header can specify fewer attributes than tuple descriptor as
    // ALTER TABLE ADD COLUMN without DEFAULT keyword does not actually
    // change tuples in pages, so attributes with numbers greater than
    // (t_infomask2 & HEAP_NATTS_MASK) should be treated as NULL.
    if (i >= (t_infomask2 & HEAP_NATTS_MASK)) {
      is_null = true;
    } else {
      is_null = (t_infomask & HEAP_HASNULL) !== 0 && att_isnull(i, t_bits);
    }
    if (!is_null) {
      let len: number = 0;
      if (attr.attlen === -1) {
        off = (tupdata.$add(off).$u8(0) !== 0 ? off : alignDown(off + (attr.attalignby - 1), attr.attalignby)) | 0;
        // As VARSIZE_ANY throws an exception if it can't properly
        // detect the type of external storage in macros VARTAG_SIZE,
        // this check is repeated to have a nicer error handling.
        if (VARATT_IS_EXTERNAL(tupdata.$add(off)) && !VARATT_IS_EXTERNAL_ONDISK(tupdata.$add(off)) && !VARATT_IS_EXTERNAL_INDIRECT(tupdata.$add(off))) {
          throw ereport(21, $c, 374, 'tuple_data_split_internal')(errcode(16779816), errmsg("first byte of varlena attribute is incorrect for attribute %d", i));
        }
        len = VARSIZE_ANY(tupdata.$add(off)) | 0;
      } else {
        off = alignDown(off + (attr.attalignby - 1), attr.attalignby) | 0;
        len = attr.attlen;
      }
      if (tupdata_len < off + len) {
        throw ereport(21, $c, 387, 'tuple_data_split_internal')(errcode(16779816), errmsg("unexpected end of tuple data"));
      }
      if (attr.attlen === -1 && do_detoast) {
        attr_data = pg_detoast_datum_copy(tupdata.$add(off));
      } else {
        attr_data = palloc(len + VARHDRSZ);
        SET_VARSIZE(attr_data, len + VARHDRSZ);
        memcpy(VARDATA(attr_data), tupdata.$add(off), len);
      }
      off = (attr.attlen > 0 ? off + attr.attlen : attr.attlen === -1 ? off + VARSIZE_ANY(tupdata.$add(off)) : off + (strlen(tupdata.$add(off)) + 1)) | 0;
    }
    raw_attrs = accumArrayResult(raw_attrs, attr_data ?? 0, is_null, BYTEAOID, CurrentMemoryContext);
    if (attr_data) {
      pfree(attr_data);
    }
  }
  if (tupdata_len !== off) {
    throw ereport(21, $c, 411, 'tuple_data_split_internal')(errcode(16779816), errmsg("end of tuple reached without looking at all its data"));
  }
  relation_close(rel, AccessShareLock);
  return makeArrayResult(raw_attrs, CurrentMemoryContext);
}

/**
 * tuple_data_split
 *
 * Split raw tuple data taken directly from page into distinct elements
 * taking into account null values.
 */
let pg_finfo_tuple_data_split$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_tuple_data_split(): Pg_finfo_record {
  return pg_finfo_tuple_data_split$my_finfo;
}

export function tuple_data_split(fcinfo: FunctionCallInfoBaseData): Datum {
  let relid: Oid = 0;
  let raw_data: Ptr = null;
  let t_infomask: number = 0;
  let t_infomask2: number = 0;
  let t_bits_str: Ptr = null;
  let do_detoast: boolean = false;
  let t_bits: Ptr = null;
  let res: Datum = 0;
  relid = DatumGetObjectId(fcinfo.args[0].value);
  raw_data = fcinfo.args[1].isnull ? null : pg_detoast_datum(DatumGetPointer(fcinfo.args[1].value));
  t_infomask = DatumGetInt16(fcinfo.args[2].value) & 0xffff;
  t_infomask2 = DatumGetInt16(fcinfo.args[3].value) & 0xffff;
  t_bits_str = fcinfo.args[4].isnull ? null : text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[4].value)));
  if (fcinfo.nargs >= 6) {
    do_detoast = DatumGetBool(fcinfo.args[5].value);
  }
  if (!superuser()) {
    throw ereport(21, $c, 451, 'tuple_data_split')(errcode(16797828), errmsg("must be superuser to use raw page functions"));
  }
  if (raw_data === null) {
    fcinfo.isnull = true;
    return 0;
  }
  // Convert t_bits string back to the uint8 array as represented in the
  // tuple header.
  if (t_infomask & HEAP_HASNULL) {
    let bits_str_len: number = 0;
    let bits_len: number = 0;
    bits_len = BITMAPLEN(t_infomask2 & HEAP_NATTS_MASK) * BITS_PER_BYTE;
    if (t_bits_str === null) {
      throw ereport(21, $c, 469, 'tuple_data_split')(errcode(16779816), errmsg("t_bits string must not be NULL"));
    }
    bits_str_len = strlen(t_bits_str);
    if (bits_len !== bits_str_len) {
      throw ereport(21, $c, 475, 'tuple_data_split')(errcode(16779816), errmsg("unexpected length of t_bits string: %zu, expected %zu", bits_str_len, bits_len));
    }
    // do the conversion
    t_bits = text_to_bits(t_bits_str, bits_str_len | 0);
  } else {
    if (t_bits_str) {
      throw ereport(21, $c, 486, 'tuple_data_split')(errcode(16779816), errmsg("t_bits string is expected to be NULL, but instead it is %zu bytes long", strlen(t_bits_str)));
    }
  }
  // Split tuple data
  res = tuple_data_split_internal(relid, raw_data.$add(VARHDRSZ), VARSIZE(raw_data) - VARHDRSZ & 0xffff, t_infomask, t_infomask2, t_bits, do_detoast);
  if (t_bits) {
    pfree(t_bits);
  }
  return res;
}

/**
 * heap_tuple_infomask_flags
 *
 * Decode into a human-readable format t_infomask and t_infomask2 associated
 * to a tuple.  All the flags are described in access/htup_details.h.
 */
let pg_finfo_heap_tuple_infomask_flags$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_heap_tuple_infomask_flags(): Pg_finfo_record {
  return pg_finfo_heap_tuple_infomask_flags$my_finfo;
}

export function heap_tuple_infomask_flags(fcinfo: FunctionCallInfoBaseData): Datum {
  const t_infomask = scalarBox("u16", DatumGetInt16(fcinfo.args[0].value) & 0xffff);
  const t_infomask2 = scalarBox("u16", DatumGetInt16(fcinfo.args[1].value) & 0xffff);
  let cnt: number = 0;
  let a: ArrayType = null;
  let bitcnt: number = 0;
  let flags: Arr<Datum> = null;
  const tupdesc = [null] as Arr<TupleDescData>;
  let tuple: HeapTupleData = null;
  if (!superuser()) {
    throw ereport(21, $c, 528, 'heap_tuple_infomask_flags')(errcode(16797828), errmsg("must be superuser to use raw page functions"));
  }
  // Build a tuple descriptor for our result type
  if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
    throw elog(21, $c, 534, 'heap_tuple_infomask_flags')("return type must be a row type");
  }
  bitcnt = Number(BigInt.asIntN(32, BigInt.asUintN(64, pg_popcount(bytesOf(t_infomask, "u16"), 2) + pg_popcount(bytesOf(t_infomask2, "u16"), 2))));
  const nulls = padArray(newArray(2, false), [false]);
  const values = padArray(newArray<Datum>(2, 0), [0]);
  // If no flags, return a set of empty arrays
  if (bitcnt <= 0) {
    values[0] = construct_empty_array(25) ?? 0;
    values[1] = construct_empty_array(25) ?? 0;
    tuple = heap_form_tuple(tupdesc[0], values, nulls);
    return HeapTupleGetDatum(tuple);
  }
  // build set of raw flags
  flags = newArray<Datum>(bitcnt, 0);
  // decode t_infomask
  if ((t_infomask[0] & HEAP_HASNULL) !== 0) {
    flags[cnt++] = cstring_to_text($("HEAP_HASNULL")) ?? 0;
  }
  if ((t_infomask[0] & HEAP_HASVARWIDTH) !== 0) {
    flags[cnt++] = cstring_to_text($("HEAP_HASVARWIDTH")) ?? 0;
  }
  if ((t_infomask[0] & HEAP_HASEXTERNAL) !== 0) {
    flags[cnt++] = cstring_to_text($("HEAP_HASEXTERNAL")) ?? 0;
  }
  if ((t_infomask[0] & HEAP_HASOID_OLD) !== 0) {
    flags[cnt++] = cstring_to_text($("HEAP_HASOID_OLD")) ?? 0;
  }
  if ((t_infomask[0] & HEAP_XMAX_KEYSHR_LOCK) !== 0) {
    flags[cnt++] = cstring_to_text($("HEAP_XMAX_KEYSHR_LOCK")) ?? 0;
  }
  if ((t_infomask[0] & HEAP_COMBOCID) !== 0) {
    flags[cnt++] = cstring_to_text($("HEAP_COMBOCID")) ?? 0;
  }
  if ((t_infomask[0] & HEAP_XMAX_EXCL_LOCK) !== 0) {
    flags[cnt++] = cstring_to_text($("HEAP_XMAX_EXCL_LOCK")) ?? 0;
  }
  if ((t_infomask[0] & HEAP_XMAX_LOCK_ONLY) !== 0) {
    flags[cnt++] = cstring_to_text($("HEAP_XMAX_LOCK_ONLY")) ?? 0;
  }
  if ((t_infomask[0] & HEAP_XMIN_COMMITTED) !== 0) {
    flags[cnt++] = cstring_to_text($("HEAP_XMIN_COMMITTED")) ?? 0;
  }
  if ((t_infomask[0] & HEAP_XMIN_INVALID) !== 0) {
    flags[cnt++] = cstring_to_text($("HEAP_XMIN_INVALID")) ?? 0;
  }
  if ((t_infomask[0] & HEAP_XMAX_COMMITTED) !== 0) {
    flags[cnt++] = cstring_to_text($("HEAP_XMAX_COMMITTED")) ?? 0;
  }
  if ((t_infomask[0] & HEAP_XMAX_INVALID) !== 0) {
    flags[cnt++] = cstring_to_text($("HEAP_XMAX_INVALID")) ?? 0;
  }
  if ((t_infomask[0] & HEAP_XMAX_IS_MULTI) !== 0) {
    flags[cnt++] = cstring_to_text($("HEAP_XMAX_IS_MULTI")) ?? 0;
  }
  if ((t_infomask[0] & HEAP_UPDATED) !== 0) {
    flags[cnt++] = cstring_to_text($("HEAP_UPDATED")) ?? 0;
  }
  if ((t_infomask[0] & HEAP_MOVED_OFF) !== 0) {
    flags[cnt++] = cstring_to_text($("HEAP_MOVED_OFF")) ?? 0;
  }
  if ((t_infomask[0] & HEAP_MOVED_IN) !== 0) {
    flags[cnt++] = cstring_to_text($("HEAP_MOVED_IN")) ?? 0;
  }
  // decode t_infomask2
  if ((t_infomask2[0] & HEAP_KEYS_UPDATED) !== 0) {
    flags[cnt++] = cstring_to_text($("HEAP_KEYS_UPDATED")) ?? 0;
  }
  if ((t_infomask2[0] & HEAP_HOT_UPDATED) !== 0) {
    flags[cnt++] = cstring_to_text($("HEAP_HOT_UPDATED")) ?? 0;
  }
  if ((t_infomask2[0] & HEAP_ONLY_TUPLE) !== 0) {
    flags[cnt++] = cstring_to_text($("HEAP_ONLY_TUPLE")) ?? 0;
  }
  // build value
  a = construct_array_builtin(flags, cnt, TEXTOID);
  values[0] = a ?? 0;
  // Build set of combined flags.  Use the same array as previously, this
  // keeps the code simple.
  cnt = 0;
  fillAs(flags, "datum", 0, 8 * bitcnt);
  // decode combined masks of t_infomask
  if ((t_infomask[0] & HEAP_XMAX_SHR_LOCK) === HEAP_XMAX_SHR_LOCK) {
    flags[cnt++] = cstring_to_text($("HEAP_XMAX_SHR_LOCK")) ?? 0;
  }
  if ((t_infomask[0] & HEAP_XMIN_FROZEN) === HEAP_XMIN_FROZEN) {
    flags[cnt++] = cstring_to_text($("HEAP_XMIN_FROZEN")) ?? 0;
  }
  if ((t_infomask[0] & HEAP_MOVED) === HEAP_MOVED) {
    flags[cnt++] = cstring_to_text($("HEAP_MOVED")) ?? 0;
  }
  // Build an empty array if there are no combined flags
  if (cnt === 0) {
    a = construct_empty_array(TEXTOID);
  } else {
    a = construct_array_builtin(flags, cnt, TEXTOID);
  }
  pfree(flags);
  values[1] = a ?? 0;
  // Returns the record as Datum
  tuple = heap_form_tuple(tupdesc[0], values, nulls);
  return HeapTupleGetDatum(tuple);
}

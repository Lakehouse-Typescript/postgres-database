// heaptuple.c
//   This file contains heap tuple accessor and mutator routines, as well
//   as various tuple utilities.
//
// Some notes about varlenas and this code:
//
// Before Postgres 8.3 varlenas always had a 4-byte length header, and
// therefore always needed 4-byte alignment (at least).  This wasted space
// for short varlenas, for example CHAR(1) took 5 bytes and could need up to
// 3 additional padding bytes for alignment.
//
// Now, a short varlena (up to 126 data bytes) is reduced to a 1-byte header
// and we don't align it.  To hide this from datatype-specific functions that
// don't want to deal with it, such a datum is considered "toasted" and will
// be expanded back to the normal 4-byte-header format by pg_detoast_datum.
// (In performance-critical code paths we can use pg_detoast_datum_packed
// and the appropriate access macros to avoid that overhead.)  Note that this
// conversion is performed directly in heap_form_tuple, without invoking
// heaptoast.c.
//
// This change will break any code that assumes it needn't detoast values
// that have been put into a tuple but never sent to disk.  Hopefully there
// are few such places.
//
// Varlenas still have alignment INT (or DOUBLE) in pg_type/pg_attribute, since
// that's the normal requirement for the untoasted format.  But we ignore that
// for the 1-byte-header format.  This means that the actual start position
// of a varlena datum may vary depending on which format it has.  To determine
// what is stored, we have to require that alignment padding bytes be zero.
// (Postgres actually has always zeroed them, but now it's required!)  Since
// the first byte of a 1-byte-header varlena can never be zero, we can examine
// the first byte after the previous datum to tell if it's a pad byte or the
// start of a 1-byte-header varlena.
//
// Note that while formerly we could rely on the first varlena column of a
// system catalog to be at the offset suggested by the C struct for the
// catalog, this is now risky: it's only safe if the preceding field is
// word-aligned, so that there will never be any padding.
//
// We don't pack varlenas whose attstorage is PLAIN, since the data type
// isn't expecting to have to detoast values.  This is used in particular
// by oidvector and int2vector, which are used in the system catalogs
// and we'd like to still refer to them via C struct offsets.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/common/heaptuple.c
import { DecrTupleDescRefCount, TupleDescGetAttrVersion, TupleDescGetVersion } from './tupdesc.ts';
import { toast_flatten_tuple_to_datum } from '../heap/heaptoast.ts';
import { datumCopy } from '../../utils/adt/datum.ts';
import { DatumGetEOHP, EOH_flatten_into, EOH_get_flat_size } from '../../utils/adt/expandeddatum.ts';
import { format_type_be } from '../../utils/adt/format_type.ts';
import { lookup_rowtype_tupdesc } from '../../utils/cache/typcache.ts';
import { errcode, errhint, errhint_internal, errmsg, errmsg_internal } from '../../utils/error/elog.ts';
import { pg_detoast_datum, pg_detoast_datum_copy } from '../../utils/fmgr/fmgr.ts';
import { CurTransactionContext, TopMemoryContext } from '../../utils/mmgr/mcxt.ts';
import { HEAPTUPLESIZE, HeapTupleData } from '../../../include/access/htup.ts';
import { COMPOSITE_TYPE_MISMATCH_DISABLED, COMPOSITE_TYPE_MISMATCH_ERROR, COMPOSITE_TYPE_MISMATCH_WARN, HEAP_HASEXTERNAL, HEAP_HASNULL, HEAP_HASVARWIDTH, HEAP_IS_DATUM, HEAP_NATTS_MASK, HeapTupleHeaderData, MINIMAL_TUPLE_OFFSET, MaxTupleAttributeNumber, MinimalTupleData, SizeofMinimalTupleHeader } from '../../../include/access/htup_details.ts';
import { BITMAPLEN, HeapTupleHasExternal, HeapTupleHasNulls, HeapTupleHasVarWidth, HeapTupleHeaderGetDatumLength, HeapTupleHeaderGetRawCommandId, HeapTupleHeaderGetRawXmax, HeapTupleHeaderGetRawXmin, HeapTupleHeaderGetTypMod, HeapTupleHeaderGetTypeId, HeapTupleHeaderGetVersion, HeapTupleHeaderIsDatum, HeapTupleHeaderIsVersionedDatum, HeapTupleHeaderReallyIsDatum, HeapTupleHeaderSetDatum, HeapTupleHeaderSetDatumLength, HeapTupleHeaderSetTypMod, HeapTupleHeaderSetTypeId, HeapTupleHeaderSetVersion, HeapTupleNoNulls } from '../../../include/access/htup_details.inline.ts';
import { MaxCommandIdAttributeNumber, MaxTransactionIdAttributeNumber, MinCommandIdAttributeNumber, MinTransactionIdAttributeNumber, SelfItemPointerAttributeNumber, TableOidAttributeNumber } from '../../../include/access/sysattr.ts';
import { TupleDescAttr, TupleDescCompactAttr } from '../../../include/access/tupdesc.inline.ts';
import { AttrMissing } from '../../../include/access/tupdesc_details.ts';
import { att_addlength_pointer_overflow } from '../../../include/access/tupmacs.inline.ts';
import { InvalidXLogRecPtr } from '../../../include/access/xlogdefs.ts';
import { HIGHBIT } from '../../../include/c.ts';
import { RECORDOID } from '../../../include/catalog/pg_type_d.ts';
import { pg_add_size_overflow } from '../../../include/common/int.inline.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { ItemPointerSetInvalid } from '../../../include/storage/itemptr.inline.ts';
import { ERROR, WARNING } from '../../../include/utils/elog.ts';
import { HASHCTL, HASH_COMPARE, HASH_CONTEXT, HASH_ELEM, HASH_ENTER, HASH_FUNCTION } from '../../../include/utils/hsearch.ts';
import { MaxAllocSize } from '../../../include/utils/memutils.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, addrOf, alignDown, alignPtr, allocOf, compareAs, copyAs, elemAt, memOf, memcpy, memset, newArray, offOf, ptrTo, rawOf, refAt, samePtr, setPlain, shr64, subArr, toInt16, typed } from '../../../runtime/c.ts';
import { CommandIdGetDatum, DatumGetCString, DatumGetPointer, ObjectIdGetDatum, SET_VARSIZE_SHORT, TransactionIdGetDatum, VARATT_CAN_MAKE_SHORT, VARATT_CONVERTED_SHORT_SIZE, VARATT_IS_EXTERNAL, VARATT_IS_EXTERNAL_EXPANDED, VARATT_IS_SHORT, VARDATA, VARSIZE, VARSIZE_ANY, VARSIZE_EXTERNAL, VARSIZE_SHORT, align_fetch_then_add, att_isnull, fetch_att, fetch_att_noerr, first_null_attr, store_att_byval } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { hash_create, hash_search } from '../../../runtime/hash.ts';
import { strlen } from '../../../runtime/libc.ts';
import { palloc, palloc0, pfree } from '../../../runtime/memory.ts';
import { hash_bytes } from '../../../runtime/sums.ts';
import { dataSize, deformAll, formMinimal, heap_fill_tuple, minimalStart } from '../../../runtime/tuple.ts';
import type { CompactAttribute, TupleDescData } from '../../../include/access/tupdesc.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { ExpandedObjectHeader } from '../../../include/utils/expandeddatum.ts';
import type { HTAB } from '../../../runtime/hash.ts';

export class missing_cache_key extends Struct {
  len: number = 0;
  value: Datum = 0;
  $copy(s: any): void { this.len = s.len; this.value = s.value; }
  $clear(): void { this.len = 0; this.value = 0; }
  static at(p: missing_cache_key, i: number): missing_cache_key { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["len", 0, "i32", 0], ["value", 8, "datum", 0]];
}

/** For error reports. */
const $c = 'heaptuple.c';

// Does att's datatype allow packing into the 1-byte-header varlena format?
// While functions that use TupleDescAttr() and assign attstorage =
// TYPSTORAGE_PLAIN cannot use packed varlena headers, functions that call
// TupleDescInitEntry() use typeForm->typstorage (TYPSTORAGE_EXTENDED) and
// can use packed varlena headers, e.g.:
//     CREATE TABLE test(a VARCHAR(10000) STORAGE PLAIN);
//     INSERT INTO test VALUES (repeat('A',10));
// This can be verified with pageinspect.
// Use this if it's already known varlena
// FormData_pg_attribute.attstorage != TYPSTORAGE_PLAIN and an attlen of -1
// GUC variable
export let composite_type_mismatch: number = COMPOSITE_TYPE_MISMATCH_ERROR;
export function set_composite_type_mismatch(v: number): number { return (composite_type_mismatch = v); }

// Setup for caching pass-by-ref missing attributes in a way that survives
// tupleDesc destruction.
export let missing_cache: HTAB = null;
export function set_missing_cache(v: HTAB): HTAB { return (missing_cache = v); }

export function missing_hash(key: any, keysize: number): number {
  const entry: missing_cache_key = key;
  return hash_bytes(DatumGetPointer(entry.value), entry.len);
}

export function missing_match(key1: any, key2: any, keysize: number): number {
  const entry1: missing_cache_key = key1;
  const entry2: missing_cache_key = key2;
  if (entry1.len !== entry2.len) {
    return entry1.len > entry2.len ? 1 : -1;
  }
  return compareAs(DatumGetPointer(entry1.value), "any", DatumGetPointer(entry2.value), "any", entry1.len);
}

export function init_missing_cache(): void {
  const hash_ctl = new HASHCTL();
  hash_ctl.keysize = missing_cache_key.$size;
  hash_ctl.entrysize = missing_cache_key.$size, hash_ctl.$entry = missing_cache_key;
  hash_ctl.hcxt = TopMemoryContext;
  hash_ctl.hash = missing_hash;
  hash_ctl.match = missing_match;
  missing_cache = hash_create($("Missing Values Cache"), 32n, hash_ctl, HASH_ELEM | HASH_CONTEXT | HASH_FUNCTION | HASH_COMPARE);
}

// misc support routines

/** Return the missing value of an attribute, or NULL if there isn't one. */
export function getmissingattr(tupleDesc: TupleDescData, attnum: number, isnull: Arr<boolean>): Datum {
  let att: CompactAttribute = null;
  att = TupleDescCompactAttr(tupleDesc, attnum - 1);
  if (att.atthasmissing) {
    let attrmiss: AttrMissing = null;
    attrmiss = AttrMissing.at(tupleDesc.constr.missing, attnum - 1);
    if (attrmiss.am_present) {
      let entry: missing_cache_key = null;
      const found = [false];
      let oldctx: MemoryContextData = null;
      isnull[0] = false;
      // no  need to cache by-value attributes
      if (att.attbyval) {
        return attrmiss.am_value;
      }
      // set up cache if required
      if (missing_cache === null) {
        init_missing_cache();
      }
      // check if there's a cache entry
      const key = new missing_cache_key();
      if (att.attlen > 0) {
        key.len = att.attlen;
      } else {
        key.len = VARSIZE_ANY(DatumGetPointer(attrmiss.am_value)) | 0;
      }
      key.value = attrmiss.am_value;
      entry = hash_search(missing_cache, key, HASH_ENTER, found);
      if (!found[0]) {
        // cache miss, so we need a non-transient copy of the datum
        oldctx = MemoryContextSwitchTo(TopMemoryContext);
        entry.value = datumCopy(attrmiss.am_value, false, att.attlen);
        MemoryContextSwitchTo(oldctx);
      }
      return entry.value;
    }
  }
  isnull[0] = true;
  return 0;
}

/**
 * heap_compute_data_size
 *   Determine size of the data area of a tuple to be constructed
 */
export function heap_compute_data_size(tupleDesc: TupleDescData, values: Arr<Datum>, isnull: Arr<boolean>): number {
  return heap_compute_data_size_ext(tupleDesc, values, isnull, false);
}

/**
 * heap_compute_data_size_ext
 *   Determine size of the data area of a tuple to be constructed,
 *   potentially over MaxAllocSize
 *
 * If allow_huge is false, then we raise an error if any intermediate
 * result goes beyond MaxAllocSize; in 32-bit architectures we also
 * do that when the result of an addition overflows Size (which is 32-bit)
 */
export function heap_compute_data_size_ext(tupleDesc: TupleDescData, values: Arr<Datum>, isnull: Arr<boolean>, allow_huge: boolean): number {
  const size = dataSize(tupleDesc, values, isnull);
  // Unless caller allows huge values, prevent going beyond the palloc
  // limit.
  if (!allow_huge && size > MaxAllocSize) {
    throw ereport(21, $c, 307, 'heap_compute_data_size_ext')(errcode(261), errmsg("tuple is too big"));
  }
  return size;
}

/**
 * Per-attribute helper for heap_fill_tuple and other routines building tuples.
 *
 * Fill in either a data value or a bit in the null bitmask
 */
export function fill_val(att: CompactAttribute, bit: Arr<Ptr>, bitmask: Arr<number>, dataP: Arr<Ptr>, infomask: Arr<number>, datum: Datum, isnull: boolean): void {
  let $tmp: Ptr;
  let data_length: number = 0;
  let data$: Mem = memOf($tmp = dataP[0]), data = offOf($tmp);
  // If we're building a null bitmap, set the appropriate bit for the
  // current column value here.
  if (bit !== null) {
    if (bitmask[0] !== HIGHBIT) {
      bitmask[0] <<= 1;
    } else {
      bit[0] = bit[0].$add(1);
      bit[0].$put(0, 0x0);
      bitmask[0] = 1;
    }
    if (isnull) {
      infomask[0] |= HEAP_HASNULL;
      return;
    }
    bit[0].$put(0, (bit[0].$u8(0) | bitmask[0]) & 0xff);
  }
  // XXX we use the att_nominal_alignby macro on the pointer value itself,
  // not on an offset.  This is a bit of a hack.
  if (att.attbyval) {
    // pass-by-value
    data$ = memOf($tmp = alignPtr(ptrTo(data$, data), att.attalignby)), data = offOf($tmp);
    store_att_byval(ptrTo(data$, data), datum, att.attlen);
    data_length = att.attlen;
  } else if (att.attlen === -1) {
    // varlena
    const val: any = DatumGetPointer(datum);
    infomask[0] |= HEAP_HASVARWIDTH;
    if (VARATT_IS_EXTERNAL(val)) {
      if (VARATT_IS_EXTERNAL_EXPANDED(val)) {
        // we want to flatten the expanded value so that the
        // constructed tuple doesn't depend on it
        const eoh: ExpandedObjectHeader = DatumGetEOHP(datum);
        data$ = memOf($tmp = alignPtr(ptrTo(data$, data), att.attalignby)), data = offOf($tmp);
        data_length = EOH_get_flat_size(eoh);
        EOH_flatten_into(eoh, ptrTo(data$, data), data_length);
      } else {
        infomask[0] |= HEAP_HASEXTERNAL;
        // no alignment, since it's short by definition
        data_length = VARSIZE_EXTERNAL(val);
        copyAs(ptrTo(data$, data), "mem", val, "any", data_length);
      }
    } else if (VARATT_IS_SHORT(val)) {
      // no alignment for short varlenas
      data_length = VARSIZE_SHORT(val);
      copyAs(ptrTo(data$, data), "mem", val, "any", data_length);
    } else if (att.attispackable && VARATT_CAN_MAKE_SHORT(val)) {
      // convert to short varlena -- no alignment
      data_length = VARATT_CONVERTED_SHORT_SIZE(val);
      SET_VARSIZE_SHORT(ptrTo(data$, data), data_length);
      memcpy(ptrTo(data$, data + 1), VARDATA(val), data_length - 1);
    } else {
      // full 4-byte header varlena
      data$ = memOf($tmp = alignPtr(ptrTo(data$, data), att.attalignby)), data = offOf($tmp);
      data_length = VARSIZE(val);
      copyAs(ptrTo(data$, data), "mem", val, "any", data_length);
    }
  } else if (att.attlen === -2) {
    // cstring ... never needs alignment
    infomask[0] |= HEAP_HASVARWIDTH;
    data_length = strlen(DatumGetCString(datum)) + 1;
    copyAs(ptrTo(data$, data), "mem", DatumGetPointer(datum), "any", data_length);
  } else {
    // fixed-length pass-by-reference
    data$ = memOf($tmp = alignPtr(ptrTo(data$, data), att.attalignby)), data = offOf($tmp);
    data_length = att.attlen;
    copyAs(ptrTo(data$, data), "mem", DatumGetPointer(datum), "any", data_length);
  }
  data += data_length;
  dataP[0] = ptrTo(data$, data);
}

// heap_fill_tuple
//   Load data portion of a tuple from values/isnull arrays
//
// We also fill the null bitmap (if any) and set the infomask bits
// that reflect the tuple's data contents.
//
// NOTE: it is now REQUIRED that the caller have pre-zeroed the data area.

// just to keep compiler quiet

// heap tuple interface

/** heap_attisnull  - returns true iff tuple attribute is not present */
export function heap_attisnull(tup: HeapTupleData, attnum: number, tupleDesc: TupleDescData): boolean {
  // We allow a NULL tupledesc for relations not expected to have missing
  // values, such as catalog relations and indexes.
  if (attnum > (tup.t_data.t_infomask2 & 0x7ff)) {
    if (tupleDesc !== null && TupleDescCompactAttr(tupleDesc, attnum - 1).atthasmissing) {
      return false;
    } else {
      return true;
    }
  }
  if (attnum > 0) {
    if (HeapTupleNoNulls(tup)) {
      return false;
    }
    return att_isnull(attnum - 1, tup.t_data.t_bits);
  }
  switch (attnum) {
    case TableOidAttributeNumber:
    case SelfItemPointerAttributeNumber:
    case MinTransactionIdAttributeNumber:
    case MinCommandIdAttributeNumber:
    case MaxTransactionIdAttributeNumber:
    case MaxCommandIdAttributeNumber:
      // these are never null
      break;
    default:
      throw elog(21, $c, 537, 'heap_attisnull')("invalid attnum: %d", attnum);
  }
  return false;
}

/**
 *   nocachegetattr
 *
 *   This only gets called from fastgetattr(), in cases where we
 *   can't use the attcacheoff and the value is not null.
 *
 *   NOTE: if you need to change this code, see also heap_deform_tuple.
 *   Also see nocache_index_getattr, which is the same code for index
 *   tuples.
 */
export function nocachegetattr(tup: HeapTupleData, attnum: number, tupleDesc: TupleDescData): Datum {
  let cattr: CompactAttribute = null;
  const td: HeapTupleHeaderData = tup.t_data;
  let tp: Ptr = null; // ptr to data part of tuple
  const bp: Ptr = td.t_bits; // ptr to null bitmap in tuple
  let off: number = 0; // current offset within data
  let startAttr: number = 0;
  let firstNullAttr: number = 0;
  let i: number = 0;
  const hasnulls: boolean = HeapTupleHasNulls(tup);
  // It shouldn't be possible to allocate overlength tuples, so it's not
  // possible to get in wraparound problems in the arithmetic below.
  // Did someone forget to call TupleDescFinalize()?
  attnum--;
  // To minimize the number of attributes we need to look at, start walking
  // the tuple at the attribute with the highest attcacheoff prior to attnum
  // or the first NULL attribute prior to attnum, whichever comes first.
  if (hasnulls) {
    firstNullAttr = first_null_attr(bp, attnum);
  } else {
    firstNullAttr = attnum;
  }
  if (tupleDesc.firstNonCachedOffsetAttr > 0 && firstNullAttr > 0) {
    // Try to start with the highest attribute with an attcacheoff that's
    // prior to the one we're looking for, or with the attribute prior to
    // the first NULL attribute, if there is one.
    startAttr = tupleDesc.firstNonCachedOffsetAttr - 1 < firstNullAttr - 1 ? tupleDesc.firstNonCachedOffsetAttr - 1 : firstNullAttr - 1;
    off = TupleDescCompactAttr(tupleDesc, startAttr).attcacheoff;
  } else {
    // Otherwise, start at the beginning...
    startAttr = 0;
    off = 0;
  }
  tp = td.$add(td.t_hoff);
  // Calculate 'off' up to the first NULL attr.  We use two cheaper loops
  // when the tuple has no variable-width columns.  When variable-width
  // columns exists, we use att_addlength_pointer() to move the offset
  // beyond the current attribute.
  if (!HeapTupleHasVarWidth(tup)) {
    for (i = startAttr; i < firstNullAttr; i++) {
      cattr = TupleDescCompactAttr(tupleDesc, i);
      off = alignDown(off + (cattr.attalignby - 1), cattr.attalignby);
      off += cattr.attlen;
    }
    for (; i < attnum; i++) {
      if (att_isnull(i, bp)) {
        continue;
      }
      cattr = TupleDescCompactAttr(tupleDesc, i);
      off = alignDown(off + (cattr.attalignby - 1), cattr.attalignby);
      off += cattr.attlen;
    }
  } else {
    for (i = startAttr; i < firstNullAttr; i++) {
      let attlen: number = 0;
      cattr = TupleDescCompactAttr(tupleDesc, i);
      attlen = cattr.attlen;
      off = attlen === -1 && tp.$add(off).$u8(0) !== 0 ? off : alignDown(off + (cattr.attalignby - 1), cattr.attalignby);
      off = attlen > 0 ? off + attlen : attlen === -1 ? off + VARSIZE_ANY(tp.$add(off)) : off + (strlen(tp.$add(off)) + 1);
    }
    for (; i < attnum; i++) {
      let attlen: number = 0;
      if (att_isnull(i, bp)) {
        continue;
      }
      cattr = TupleDescCompactAttr(tupleDesc, i);
      attlen = cattr.attlen;
      off = attlen === -1 && tp.$add(off).$u8(0) !== 0 ? off : alignDown(off + (cattr.attalignby - 1), cattr.attalignby);
      off = attlen > 0 ? off + attlen : attlen === -1 ? off + VARSIZE_ANY(tp.$add(off)) : off + (strlen(tp.$add(off)) + 1);
    }
  }
  cattr = TupleDescCompactAttr(tupleDesc, attnum);
  off = cattr.attlen === -1 && tp.$add(off).$u8(0) !== 0 ? off : alignDown(off + (cattr.attalignby - 1), cattr.attalignby);
  return fetch_att(tp.$add(off), cattr.attbyval, cattr.attlen);
}

/**
 *   heap_getsysattr
 *
 *   Fetch the value of a system attribute for a tuple.
 *
 * This is a support routine for heap_getattr().  The function has already
 * determined that the attnum refers to a system attribute.
 */
export function heap_getsysattr(tup: HeapTupleData, attnum: number, tupleDesc: TupleDescData, isnull: Arr<boolean>): Datum {
  let result: Datum = 0;
  // Currently, no sys attribute ever reads as NULL.
  isnull[0] = false;
  switch (attnum) {
    case SelfItemPointerAttributeNumber:
      // pass-by-reference datatype
      result = tup.t_self ?? 0;
      break;
    case MinTransactionIdAttributeNumber:
      result = TransactionIdGetDatum(HeapTupleHeaderGetRawXmin(tup.t_data));
      break;
    case MaxTransactionIdAttributeNumber:
      result = TransactionIdGetDatum(HeapTupleHeaderGetRawXmax(tup.t_data));
      break;
    case MinCommandIdAttributeNumber:
    case MaxCommandIdAttributeNumber:
      // cmin and cmax are now both aliases for the same field, which
      // can in fact also be a combo command id.  XXX perhaps we should
      // return the "real" cmin or cmax if possible, that is if we are
      // inside the originating transaction?
      result = CommandIdGetDatum(HeapTupleHeaderGetRawCommandId(tup.t_data));
      break;
    case TableOidAttributeNumber:
      result = ObjectIdGetDatum(tup.t_tableOid);
      break;
    default:
      throw elog(21, $c, 721, 'heap_getsysattr')("invalid attnum: %d", attnum);
      result = 0; // keep compiler quiet
      break;
  }
  return result;
}

/**
 *   heap_copytuple
 *
 *   returns a copy of an entire tuple
 *
 * The HeapTuple struct, tuple header, and tuple data are all allocated
 * as a single palloc() block.
 */
export function heap_copytuple(tuple: HeapTupleData): HeapTupleData {
  let newTuple: HeapTupleData = null;
  if (tuple === null || tuple.t_data === null) {
    return null;
  }
  newTuple = new HeapTupleData();
  newTuple.t_len = tuple.t_len;
  setPlain(newTuple.t_self, tuple.t_self, 6);
  newTuple.t_tableOid = tuple.t_tableOid;
  newTuple.t_data = HeapTupleHeaderData.palloc(tuple.t_len);
  memcpy(newTuple.t_data, tuple.t_data, tuple.t_len);
  return newTuple;
}

/**
 *   heap_copytuple_with_tuple
 *
 *   copy a tuple into a caller-supplied HeapTuple management struct
 *
 * Note that after calling this function, the "dest" HeapTuple will not be
 * allocated as a single palloc() block (unlike with heap_copytuple()).
 */
export function heap_copytuple_with_tuple(src: HeapTupleData, dest: HeapTupleData): void {
  if (src === null || src.t_data === null) {
    dest.t_data = null;
    return;
  }
  dest.t_len = src.t_len;
  setPlain(dest.t_self, src.t_self, 6);
  dest.t_tableOid = src.t_tableOid;
  dest.t_data = HeapTupleHeaderData.palloc(src.t_len);
  memcpy(dest.t_data, src.t_data, src.t_len);
}

/**
 * Expand a tuple which has fewer attributes than required. For each attribute
 * not present in the sourceTuple, if there is a missing value that will be
 * used. Otherwise the attribute will be set to NULL.
 *
 * The source tuple must have fewer attributes than the required number.
 *
 * Only one of targetHeapTuple and targetMinimalTuple may be supplied. The
 * other argument must be NULL.
 */
export function expand_tuple(targetHeapTuple: Arr<HeapTupleData>, targetMinimalTuple: Arr<MinimalTupleData>, sourceTuple: HeapTupleData, tupleDesc: TupleDescData): void {
  let attrmiss: AttrMissing = null;
  let attnum: number = 0;
  let firstmissingnum: number = 0;
  let hasNulls: boolean = HeapTupleHasNulls(sourceTuple);
  let targetTHeader: HeapTupleHeaderData = null;
  const sourceTHeader: HeapTupleHeaderData = sourceTuple.t_data;
  const sourceNatts: number = sourceTHeader.t_infomask2 & 0x7ff;
  const natts: number = tupleDesc.natts;
  let sourceNullLen: number = 0;
  let targetNullLen: number = 0;
  const sourceDataLen: number = (sourceTuple.t_len - sourceTHeader.t_hoff) >>> 0;
  let targetDataLen: number = 0;
  let len: number = 0;
  let hoff: number = 0;
  const nullBits = [null] as Arr<Ptr>;
  const bitMask = [0];
  const targetData = [null] as Arr<Ptr>;
  let infoMask: Arr<number> = null;
  if (HeapTupleHeaderIsVersionedDatum(sourceTHeader)) {
    heap_datum_check(sourceTHeader, tupleDesc);
  }
  sourceNullLen = hasNulls ? BITMAPLEN(sourceNatts) : 0;
  targetDataLen = sourceDataLen;
  if (tupleDesc.constr !== null && tupleDesc.constr.missing !== null) {
    // If there are missing values we want to put them into the tuple.
    // Before that we have to compute the extra length for the values
    // array and the variable length data.
    attrmiss = tupleDesc.constr.missing;
    // Find the first item in attrmiss for which we don't have a value in
    // the source. We can ignore all the missing entries before that.
    for (firstmissingnum = sourceNatts; firstmissingnum < natts; firstmissingnum++) {
      if (AttrMissing.at(attrmiss, firstmissingnum).am_present) {
        break;
      } else {
        hasNulls = true;
      }
    }
    // Now walk the missing attributes. If there is a missing value make
    // space for it. Otherwise, it's going to be NULL.
    for (attnum = firstmissingnum; attnum < natts; attnum++) {
      if (AttrMissing.at(attrmiss, attnum).am_present) {
        const att: CompactAttribute = TupleDescCompactAttr(tupleDesc, attnum);
        targetDataLen = att.attlen === -1 && VARATT_IS_SHORT(DatumGetPointer(AttrMissing.at(attrmiss, attnum).am_value)) ? targetDataLen : alignDown(targetDataLen + (att.attalignby - 1), att.attalignby);
        targetDataLen = att.attlen > 0 ? targetDataLen + att.attlen : att.attlen === -1 ? targetDataLen + VARSIZE_ANY(DatumGetPointer(AttrMissing.at(attrmiss, attnum).am_value)) : targetDataLen + (strlen(DatumGetPointer(AttrMissing.at(attrmiss, attnum).am_value)) + 1);
        if (!(targetDataLen <= 0x3fffffff)) {
          throw ereport(21, $c, 872, 'expand_tuple')(errcode(261), errmsg("tuple is too big"));
        }
      } else {
        // no missing value, so it must be null
        hasNulls = true;
      }
    }
  } else {
    // end if have missing values
    // If there are no missing values at all then NULLS must be allowed,
    // since some of the attributes are known to be absent.
    hasNulls = true;
  }
  len = 0;
  if (hasNulls) {
    targetNullLen = BITMAPLEN(natts);
    len += targetNullLen;
  } else {
    targetNullLen = 0;
  }
  // Allocate and zero the space needed.  Note that the tuple body and
  // HeapTupleData management structure are allocated in one chunk.
  if (targetHeapTuple) {
    len += 23;
    hoff = (len = alignDown(len + 7, 8)) | 0; // align user data safely
    len += targetDataLen;
    targetHeapTuple[0] = new HeapTupleData();
    targetHeapTuple[0].t_data = targetTHeader = HeapTupleHeaderData.palloc(len);
    targetHeapTuple[0].t_len = len >>> 0;
    targetHeapTuple[0].t_tableOid = sourceTuple.t_tableOid;
    setPlain(targetHeapTuple[0].t_self, sourceTuple.t_self, 6);
    targetTHeader.t_infomask = sourceTHeader.t_infomask;
    targetTHeader.t_hoff = hoff & 0xff;
    targetTHeader.t_infomask2 = (targetTHeader.t_infomask2 & -2048 | natts) & 0xffff;
    // invalidates t_ctid
    heap_tuple_set_datum(targetTHeader, tupleDesc, len >>> 0);
    if (targetNullLen > 0) {
      nullBits[0] = targetHeapTuple[0].t_data.$add(23 /* t_bits */);
    }
    targetData[0] = targetHeapTuple[0].t_data.$add(hoff);
    infoMask = refAt(targetTHeader, 20, "u16");
  } else {
    len += 15;
    hoff = (len = alignDown(len + 7, 8)) | 0; // align user data safely
    len += targetDataLen;
    targetMinimalTuple[0] = MinimalTupleData.palloc(len);
    targetMinimalTuple[0].t_len = len >>> 0;
    targetMinimalTuple[0].t_hoff = hoff + MINIMAL_TUPLE_OFFSET & 0xff;
    targetMinimalTuple[0].t_infomask = sourceTHeader.t_infomask;
    // Same macro works for MinimalTuples
    targetMinimalTuple[0].t_infomask2 = (targetMinimalTuple[0].t_infomask2 & -2048 | natts) & 0xffff;
    // like HeapTupleHeaderClearDatum()
    targetMinimalTuple[0].t_infomask &= ~HEAP_IS_DATUM;
    if (targetNullLen > 0) {
      nullBits[0] = targetMinimalTuple[0].$add(15 /* t_bits */);
    }
    targetData[0] = targetMinimalTuple[0].$add(hoff);
    infoMask = refAt(targetMinimalTuple[0], 12, "u16");
  }
  if (targetNullLen > 0) {
    if (sourceNullLen > 0) {
      // if bitmap pre-existed copy in - all is set
      memcpy(nullBits[0], sourceTHeader.$add(23 /* t_bits */), sourceNullLen);
      nullBits[0] = nullBits[0].$add(sourceNullLen - 1);
    } else {
      sourceNullLen = BITMAPLEN(sourceNatts);
      // Set NOT NULL for all existing attributes
      memset(nullBits[0], 0xff, sourceNullLen);
      nullBits[0] = nullBits[0].$add(sourceNullLen - 1);
      if (sourceNatts & 0x7) {
        // build the mask (inverted!)
        bitMask[0] = 0xff << (sourceNatts & 0x7);
        // Voila
        nullBits[0].$put(0, ~bitMask[0] & 0xff);
      }
    }
    bitMask[0] = 1 << (sourceNatts - 1 & 0x7);
  }
  // End if have null bitmap
  memcpy(targetData[0], sourceTuple.t_data.$add(sourceTHeader.t_hoff), sourceDataLen);
  targetData[0] = targetData[0].$add(sourceDataLen);
  // Now fill in the missing values
  for (attnum = sourceNatts; attnum < natts; attnum++) {
    const attr: CompactAttribute = TupleDescCompactAttr(tupleDesc, attnum);
    if (attrmiss !== null && AttrMissing.at(attrmiss, attnum).am_present) {
      fill_val(attr, nullBits[0] ? nullBits : null, bitMask, targetData, infoMask, AttrMissing.at(attrmiss, attnum).am_value, false);
    } else {
      fill_val(attr, nullBits, bitMask, targetData, infoMask, 0, true);
    }
  }
  // end loop over missing attributes
}

/** Fill in the missing values for a minimal HeapTuple */
export function minimal_expand_tuple(sourceTuple: HeapTupleData, tupleDesc: TupleDescData): MinimalTupleData {
  const minimalTuple = [null] as Arr<MinimalTupleData>;
  expand_tuple(null, minimalTuple, sourceTuple, tupleDesc);
  return minimalTuple[0];
}

/** Fill in the missing values for an ordinary HeapTuple */
export function heap_expand_tuple(sourceTuple: HeapTupleData, tupleDesc: TupleDescData): HeapTupleData {
  const heapTuple = [null] as Arr<HeapTupleData>;
  expand_tuple(heapTuple, null, sourceTuple, tupleDesc);
  return heapTuple[0];
}

/**
 *   heap_copy_tuple_as_datum
 *
 *   copy a tuple as a composite-type Datum
 */
export function heap_copy_tuple_as_datum(tuple: HeapTupleData, tupleDesc: TupleDescData): Datum {
  let td: HeapTupleHeaderData = null;
  // If the tuple contains any external TOAST pointers, we have to inline
  // those fields to meet the conventions for composite-type Datums.
  if (HeapTupleHasExternal(tuple)) {
    return toast_flatten_tuple_to_datum(tuple.t_data, tuple.t_len, tupleDesc);
  }
  // Fast path for easy case: just make a palloc'd copy and insert the
  // correct composite-Datum header fields (since those may not be set if
  // the given tuple came from disk, rather than from heap_form_tuple).
  td = HeapTupleHeaderData.palloc(tuple.t_len);
  memcpy(td, tuple.t_data, tuple.t_len);
  // if wrongly marked, set the type from scratch
  if (HeapTupleHeaderReallyIsDatum(td)) {
    heap_datum_update_type(td, tupleDesc);
  } else {
    heap_tuple_set_datum(td, tupleDesc, tuple.t_len);
  }
  return td ?? 0;
}

/**
 * heap_form_tuple
 *   construct a tuple from the given values[] and isnull[] arrays,
 *   which are of the length indicated by tupleDescriptor->natts
 *
 * The result is allocated in the current memory context.
 */
export function heap_form_tuple(tupleDescriptor: TupleDescData, values: Arr<Datum>, isnull: Arr<boolean>): HeapTupleData {
  let tuple: HeapTupleData = null; // return tuple
  let td: HeapTupleHeaderData = null; // tuple data
  let len: number = 0;
  let data_len: number = 0;
  let hoff: number = 0;
  let hasnull: boolean = false;
  const numberOfAttributes: number = tupleDescriptor.natts;
  let i: number = 0;
  if (numberOfAttributes > MaxTupleAttributeNumber) {
    throw ereport(21, $c, 1103, 'heap_form_tuple')(errcode(17039621), errmsg("number of columns (%d) exceeds limit (%d)", numberOfAttributes, 1664));
  }
  // Check for nulls
  for (i = 0; i < numberOfAttributes; i++) {
    if (isnull[i]) {
      hasnull = true;
      break;
    }
  }
  // Determine total space needed
  len = 23 /* t_bits */;
  if (hasnull) {
    len += BITMAPLEN(numberOfAttributes);
  }
  hoff = (len = alignDown(len + 7, 8)) | 0; // align user data safely
  data_len = heap_compute_data_size(tupleDescriptor, values, isnull);
  len += data_len;
  // Allocate and zero the space needed.  Note that the tuple body and
  // HeapTupleData management structure are allocated in one chunk.
  tuple = new HeapTupleData();
  tuple.t_data = td = HeapTupleHeaderData.palloc(len);
  // And fill in the information.  Note we fill the Datum fields even though
  // this tuple may never become a Datum.  This lets HeapTupleHeaderGetDatum
  // identify the tuple type if needed.
  tuple.t_len = len >>> 0;
  ItemPointerSetInvalid(tuple.t_self);
  tuple.t_tableOid = InvalidOid;
  // Mark the tuple as a datum-style tuple. This is safe even if we
  // eventually use it as a row type tuple, as e.g. inserting it into a
  // table will reset the relevant state.
  //
  // The reason we always set the datum fields is that there are a lot of
  // callers to heap_form_tuple() and the vast majority should have the
  // datum information. It's easier to call HeapTupleHeaderClearDatum() in
  // the few other cases.
  td.t_infomask2 = (td.t_infomask2 & -2048 | numberOfAttributes) & 0xffff;
  td.t_hoff = hoff & 0xff;
  heap_tuple_set_datum(td, tupleDescriptor, len >>> 0);
  heap_fill_tuple(tupleDescriptor, values, isnull, td.$add(hoff), data_len, refAt(td, 20, "u16"), hasnull ? td.t_bits : null);
  return tuple;
}

/**
 * heap_modify_tuple
 *   form a new tuple from an old tuple and a set of replacement values.
 *
 * The replValues, replIsnull, and doReplace arrays must be of the length
 * indicated by tupleDesc->natts.  The new tuple is constructed using the data
 * from replValues/replIsnull at columns where doReplace is true, and using
 * the data from the old tuple at columns where doReplace is false.
 *
 * The result is allocated in the current memory context.
 */
export function heap_modify_tuple(tuple: HeapTupleData, tupleDesc: TupleDescData, replValues: Arr<Datum>, replIsnull: Arr<boolean>, doReplace: Arr<boolean>): HeapTupleData {
  const numberOfAttributes: number = tupleDesc.natts;
  let attoff: number = 0;
  let values: Arr<Datum> = null;
  let isnull: Arr<boolean> = null;
  let newTuple: HeapTupleData = null;
  // allocate and fill values and isnull arrays from either the tuple or the
  // repl information, as appropriate.
  //
  // NOTE: it's debatable whether to use heap_deform_tuple() here or just
  // heap_getattr() only the non-replaced columns.  The latter could win if
  // there are many replaced columns and few non-replaced ones. However,
  // heap_deform_tuple costs only O(N) while the heap_getattr way would cost
  // O(N^2) if there are many non-replaced columns, so it seems better to
  // err on the side of linear cost.
  values = newArray<Datum>(numberOfAttributes, 0);
  isnull = newArray(numberOfAttributes, false);
  heap_deform_tuple(tuple, tupleDesc, values, isnull);
  for (attoff = 0; attoff < numberOfAttributes; attoff++) {
    if (doReplace[attoff]) {
      values[attoff] = replValues[attoff];
      isnull[attoff] = replIsnull[attoff];
    }
  }
  // create a new tuple from the values and isnull arrays
  newTuple = heap_form_tuple(tupleDesc, values, isnull);
  pfree(values);
  pfree(typed(isnull, "bool"));
  // copy the identification info of the old tuple: t_self, t_tableOid.
  //
  // We used to also set t_data->t_ctid here, but that would invalidate the
  // version included in datum tuples. There are no known callers that need
  // t_ctid copied.
  setPlain(newTuple.t_self, tuple.t_self, 6);
  newTuple.t_tableOid = tuple.t_tableOid;
  return newTuple;
}

/**
 * heap_modify_tuple_by_cols
 *   form a new tuple from an old tuple and a set of replacement values.
 *
 * This is like heap_modify_tuple, except that instead of specifying which
 * column(s) to replace by a boolean map, an array of target column numbers
 * is used.  This is often more convenient when a fixed number of columns
 * are to be replaced.  The replCols, replValues, and replIsnull arrays must
 * be of length nCols.  Target column numbers are indexed from 1.
 *
 * The result is allocated in the current memory context.
 */
export function heap_modify_tuple_by_cols(tuple: HeapTupleData, tupleDesc: TupleDescData, nCols: number, replCols: Arr<number>, replValues: Arr<Datum>, replIsnull: Arr<boolean>): HeapTupleData {
  const numberOfAttributes: number = tupleDesc.natts;
  let values: Arr<Datum> = null;
  let isnull: Arr<boolean> = null;
  let newTuple: HeapTupleData = null;
  let i: number = 0;
  // allocate and fill values and isnull arrays from the tuple, then replace
  // selected columns from the input arrays.
  values = newArray<Datum>(numberOfAttributes, 0);
  isnull = newArray(numberOfAttributes, false);
  heap_deform_tuple(tuple, tupleDesc, values, isnull);
  for (i = 0; i < nCols; i++) {
    const attnum: number = replCols[i];
    if (attnum <= 0 || attnum > numberOfAttributes) {
      throw elog(21, $c, 1286, 'heap_modify_tuple_by_cols')("invalid column number %d", attnum);
    }
    values[attnum - 1] = replValues[i];
    isnull[attnum - 1] = replIsnull[i];
  }
  // create a new tuple from the values and isnull arrays
  newTuple = heap_form_tuple(tupleDesc, values, isnull);
  pfree(values);
  pfree(typed(isnull, "bool"));
  // see equivalent code in heap_modify_tuple()
  setPlain(newTuple.t_self, tuple.t_self, 6);
  newTuple.t_tableOid = tuple.t_tableOid;
  return newTuple;
}

/**
 * Mark the tuple as a datum-style tuple.
 *
 * This includes setting the datum's length, typeid and version information.
 *
 * The caller already needs to have done HeapTupleHeaderSetNatts().
 *
 * Note that the caller needs to be sure that it is safe to use tupleDesc to
 * deform tup, since this function may remove information that could otherwise
 * have been used to detect unsafe deforming.
 *
 * See also src/backend/catalog/README.attver.md
 */
export function heap_tuple_set_datum(tup: HeapTupleHeaderData, tupleDesc: TupleDescData, len: number): void {
  HeapTupleHeaderSetDatumLength(tup, len);
  HeapTupleHeaderSetTypeId(tup, tupleDesc.tdtypeid);
  HeapTupleHeaderSetDatum(tup);
  if (tupleDesc.tdtypeid === RECORDOID) {
    // RECORDOID tuples are not protected by versioning (and do not need
    // to be).
    HeapTupleHeaderSetTypMod(tup, tupleDesc.tdtypmod);
    // Invalidating t_ctid makes the tuple an unversioned datum, even if
    // it previously was a versioned one.
    ItemPointerSetInvalid(tup.t_ctid);
  } else {
    const natts: number = tup.t_infomask2 & 0x7ff;
    let version: XLogRecPtr = 0;
    // Stamp the datum with the version of the last attribute it actually
    // contains, not the version of the last attribute in the tuple desc.
    // That is important in case the tuple has fewer attributes than the
    // descriptor.
    //
    // A zero-attribute tuple contains no data to decode, so it is always
    // safe to deform; give it an explicit version of InvalidXLogRecPtr,
    // so it can be deformed if columns are added later (as the version is
    // stored in pg_attribute, a rowtype without columns has no version).
    //
    // It is never valid to have fewer attributes in the descriptor than
    // the tuple when forming a tuple, so error out in that case.
    // Hopefully unreachable.
    if (natts === 0) {
      version = InvalidXLogRecPtr;
    } else if (natts === tupleDesc.natts) {
      version = TupleDescGetVersion(tupleDesc);
    } else if (natts < tupleDesc.natts) {
      version = TupleDescGetAttrVersion(tupleDesc, toInt16(natts));
    } else {
      throw elog(21, $c, 1367, 'heap_tuple_set_datum')("datum's descriptor has fewer (%d) attributes than tuple (%d)", tupleDesc.natts, natts);
    }
    HeapTupleHeaderSetVersion(tup, version);
  }
}

/**
 * Update the type of a datum tuple to the type of tupleDesc.
 *
 * If the tuple already is a versioned datum, it is verified to be compatible
 * with tupleDesc first, as relabeling it would otherwise hide a
 * mismatch.
 *
 * Additionally, if the current type and the target type differ, the types are
 * verified to be compatible (if possible).
 */
export function heap_datum_update_type(tup: HeapTupleHeaderData, tupleDesc: TupleDescData): void {
  heap_datum_check_coercion(tup, tupleDesc);
  heap_tuple_set_datum(tup, tupleDesc, HeapTupleHeaderGetDatumLength(tup));
}

/**
 * Verify that the datum tuple "tup" can be deformed with "deformingDesc",
 * the descriptor the caller wants to use.
 *
 * "datumDesc" is the descriptor of the datum's own row type, against which
 * the datum's version has already been checked (if it is versioned).  Only
 * the attributes present in the tuple are compared, so this does not
 * establish that the two descriptors are interchangeable for other tuples.
 */
export function verify_tupledesc_compatibility(tup: HeapTupleHeaderData, datumDesc: TupleDescData, deformingDesc: TupleDescData): void {
  const datum_natts: number = tup.t_infomask2 & 0x7ff;
  const error_level: number = composite_type_mismatch === COMPOSITE_TYPE_MISMATCH_WARN ? WARNING : ERROR;
  // Should never get here with a datumDesc that has insufficient
  // attributes.
  if (datumDesc.natts < datum_natts) {
    elog(error_level, $c, 1419, 'verify_tupledesc_compatibility')?.("datum's descriptor has fewer (%d) attributes than tuple (%d)", datumDesc.natts, datum_natts);
    return;
  }
  // We sometimes may get called with a deformingDesc that has extra
  // attributes for resjunk columns. That's safe iff the tuple itself does
  // not have those columns (the expected case). But we can't accept cases
  // where the datum has more attributes than deformingDesc.
  if (deformingDesc.natts < datum_natts) {
    ereport(error_level, $c, 1432, 'verify_tupledesc_compatibility')?.(errcode(67141764), errmsg("tuple descriptor has fewer (%d) attributes than tuple (%d)", deformingDesc.natts, datum_natts));
    return;
  }
  // The message isn't translatable, due to the interpolated format strings.
  // That's OK, as this is just a defensive layer that shouldn't be reached.
  //
  // With composite_type_mismatch = warn, only the first mismatch is
  // reported.
  for (let i: number = 0; i < datum_natts; i++) {
    const attr_datum: FormData_pg_attribute = TupleDescAttr(datumDesc, i);
    const attr_deform: FormData_pg_attribute = TupleDescAttr(deformingDesc, i);
    // don't care about the attribute's name being the same
    if (attr_datum.attisdropped !== attr_deform.attisdropped) {
      // Targetlists can represent dropped columns as NULL::int4.  A
      // NULL attribute consumes neither bytes nor alignment, so its
      // type and storage metadata need not match for deforming to be
      // safe.
      //
      // See eval-plan-qual-dropped-column.spec for a test exercising
      // this path.
      const isnull: boolean = (tup.t_infomask & HEAP_HASNULL) !== 0 && att_isnull(i, tup.t_bits);
      // XXX: At some point in the future we should also check that
      // attr_deform's NOT NULLness matches, due to the optimized
      // deforming slots can use for NOT NULL columns. But right now we
      // don't know if that's guaranteed here (and the constraints
      // applying to the tuple might not yet have been validated). We
      // also, at the moment, won't get here for slots with that
      // optimization. Therefore delay this for later.
      if (isnull) {
        continue;
      }
    }
    // Other dropped-column mismatches require explicit conversion.
    if (attr_datum.attisdropped !== attr_deform.attisdropped) {
      ereport(error_level, $c, 1495, 'verify_tupledesc_compatibility')?.(errcode(67141764), errmsg_internal("datum attribute \"%s\" at position %d does not match deforming descriptor's %s (%u vs %u)", attr_datum.attname.data, i + 1, "attisdropped", attr_datum.attisdropped, attr_deform.attisdropped));
      return;
    }
    // While, with an atttypid mismatch, the types could be binary
    // coercible, we can't know that here, and in any case, it should have
    // led to attribute mapping being used.
    if (!attr_datum.attisdropped) {
      if (attr_datum.atttypid !== attr_deform.atttypid) {
        ereport(error_level, $c, 1503, 'verify_tupledesc_compatibility')?.(errcode(67141764), errmsg_internal("datum attribute \"%s\" at position %d does not match deforming descriptor's %s (%u vs %u)", attr_datum.attname.data, i + 1, "atttypid", attr_datum.atttypid, attr_deform.atttypid));
        return;
      }
    }
    if (attr_datum.attlen !== attr_deform.attlen) {
      ereport(error_level, $c, 1504, 'verify_tupledesc_compatibility')?.(errcode(67141764), errmsg_internal("datum attribute \"%s\" at position %d does not match deforming descriptor's %s (%d vs %d)", attr_datum.attname.data, i + 1, "attlen", attr_datum.attlen, attr_deform.attlen));
      return;
    }
    if (attr_datum.attalign !== attr_deform.attalign) {
      ereport(error_level, $c, 1505, 'verify_tupledesc_compatibility')?.(errcode(67141764), errmsg_internal("datum attribute \"%s\" at position %d does not match deforming descriptor's %s (%c vs %c)", attr_datum.attname.data, i + 1, "attalign", attr_datum.attalign, attr_deform.attalign));
      return;
    }
    // If the attribute is dropped, byval does not matter. It'd generally
    // be correct to check byval regardless, but check_attrmap_match()
    // doesn't currently, so that could cause spurious errors.
    if (!attr_datum.attisdropped) {
      // Theoretically bool could be wider than char, so I'm using %u
      // here.
      if (attr_datum.attbyval !== attr_deform.attbyval) {
        ereport(error_level, $c, 1518, 'verify_tupledesc_compatibility')?.(errcode(67141764), errmsg_internal("datum attribute \"%s\" at position %d does not match deforming descriptor's %s (%u vs %u)", attr_datum.attname.data, i + 1, "attbyval", attr_datum.attbyval, attr_deform.attbyval));
        return;
      }
    }
    // It does not seem necessary to compare atttypmod, attcollation, etc,
    // they are not required to match for correct deforming.
  }
}

/**
 * Report accessing a tuple with an incompatible tuple descriptor, due to a
 * version mismatch.  descVersion is the version the tuple was compared with,
 * see datum_attribute_version_ok().  This is out-of-line because it can be
 * reached via several paths.
 */
export function heap_datum_version_mismatch_error(tupTypeid: Oid, descTypeid: Oid, tupVersion: XLogRecPtr, descVersion: XLogRecPtr): void {
  const error_level: number = composite_type_mismatch === COMPOSITE_TYPE_MISMATCH_WARN ? WARNING : ERROR;
  // NB: We can't embed the versions in the primary message without making
  // test output unstable. Putting them into DETAIL would require the tests
  // to use \set VERBOSITY terse, which would also hide the other DETAIL and
  // CONTEXT lines that many of them benefit from. Therefore the versions
  // are only reported in the server log. That's not pretty, but ...
  // log details about the mismatch
  ereport(16, $c, 1552, 'heap_datum_version_mismatch_error')?.(errcode(117571714), errmsg("tuple descriptor for type %s (OID %u), version %X/%X is incompatible with tuple type %s (OID %u), version %X/%X", format_type_be(descTypeid), descTypeid, shr64(descVersion, 32) >>> 0, descVersion >>> 0, format_type_be(tupTypeid), tupTypeid, shr64(tupVersion, 32) >>> 0, tupVersion >>> 0));
  // raise the actual error / warning
  ereport(error_level, $c, 1561, 'heap_datum_version_mismatch_error')?.(errcode(117571714), tupVersion < descVersion ? errmsg("row type of datum tuple was altered after the datum's creation") : errmsg("using outdated tuple descriptor when deforming row type"), errhint("See server log for additional details."));
}

/**
 * Check if the tuple can be safely decoded, despite a mismatch between the
 * descriptor's version and the tuple's, due to the tuple having fewer
 * attributes and that subset having a matching version.
 *
 * This can happen legitimately if the tuple has fewer attributes than the
 * descriptor, and only attributes not included in the tuple have been
 * altered.  To handle that case, we just need to compare the tuple's version
 * with the version number of attribute tupNatts in the tuple descriptor.
 *
 * *cmpVersion is set to the version the tuple was compared with, for the
 * caller to report a mismatch.
 */
export function datum_attribute_version_ok(tupleDesc: TupleDescData, tupNatts: number, tupVersion: XLogRecPtr, cmpVersion: Arr<XLogRecPtr>): boolean {
  cmpVersion[0] = TupleDescGetVersion(tupleDesc);
  // should only be called if the aggregate version does not match
  // always safe to deform no columns
  if (tupNatts === 0) {
    return true;
  }
  // Iff the tuple is lacking columns in the descriptor, we can check the
  // version of the last column present.
  //
  // We do not allow cases where the tuple descriptor has fewer columns than
  // the tuple, as that indicates using a too old descriptor. It might be
  // safe to allow that in some cases, but there don't seem to be any
  // convincing cases that'd benefit.
  if (tupleDesc.natts > tupNatts) {
    cmpVersion[0] = TupleDescGetAttrVersion(tupleDesc, toInt16(tupNatts));
    return tupVersion === cmpVersion[0];
  }
  return false;
}

/**
 * Fetch and return a pinned TupleDesc for the type/typmod combination.
 *
 * This switches to CurTransactionContext during the fetch, in case we get
 * called from within something like a tuplesort with a bump context (which
 * does not support freeing), which could be a problem during a syscache
 * miss. Because syscache misses can leak some memory, it should be a context
 * with a somewhat bounded lifetime. Using the current transaction context
 * seems like the most obvious choice.
 */
export function heap_datum_fetch_tupledesc(tupTypeid: Oid, tupTypmod: number): TupleDescData {
  const oldContext: MemoryContextData = MemoryContextSwitchTo(CurTransactionContext);
  const descForTuple: TupleDescData = lookup_rowtype_tupdesc(tupTypeid, tupTypmod);
  MemoryContextSwitchTo(oldContext);
  return descForTuple;
}

/**
 * Fetch the tuple descriptor for the tuple using the tuple's typeid, check
 * that the tuple has the same version as that fetched descriptor and finally
 * verify that the callerDesc is compatible with that fetched TupleDesc.
 *
 * Normally this should not be needed, but we have a few codepaths that use
 * tuple descriptors that are verified to be compatible, with mismatching
 * typeids. In the places this function is used, we can't be sure that the
 * mismatch is harmless, so we re-verify compatibility.
 *
 * NB: This is not cheap, so it's worth making sure that this path is only
 * reached for cases with significant per-row costs.
 */
export function heap_datum_fetch_compare_tupledesc(tup: HeapTupleHeaderData, tupTypeid: Oid, tupTypmod: number, callerDesc: TupleDescData): void {
  const tupNatts: number = tup.t_infomask2 & 0x7ff;
  const descForTuple: TupleDescData = heap_datum_fetch_tupledesc(tupTypeid, tupTypmod);
  const descForTupleVersion: XLogRecPtr = TupleDescGetVersion(descForTuple);
  // First check if the tuple descriptor we just looked up has a compatible
  // version. It's possible there have been incompatible alterations since
  // the tuple was formed.
  if (HeapTupleHeaderIsVersionedDatum(tup)) {
    const tupVersion: XLogRecPtr = HeapTupleHeaderGetVersion(tup);
    const cmpVersion = [0];
    if (descForTupleVersion !== tupVersion && !datum_attribute_version_ok(descForTuple, tupNatts, tupVersion, cmpVersion)) {
      heap_datum_version_mismatch_error(tupTypeid, descForTuple.tdtypeid, tupVersion, cmpVersion[0]);
    }
  }
  // Now check that the caller's descriptor can decode this particular
  // tuple, including any physically NULL dropped-column placeholders.
  verify_tupledesc_compatibility(tup, descForTuple, callerDesc);
  if (descForTuple.tdrefcount >= 0) {
    DecrTupleDescRefCount(descForTuple);
  }
}

/**
 * Try to verify that it is safe to coerce tup to have targetDesc's type.
 *
 * This will often be used when the types don't actually differ, so we try to
 * avoid unnecessary checks.
 */
export function heap_datum_check_coercion(tup: HeapTupleHeaderData, targetDesc: TupleDescData): void {
  const tupTypeid: Oid = HeapTupleHeaderGetTypeId(tup);
  const tupTypmod: number = HeapTupleHeaderGetTypMod(tup);
  if (composite_type_mismatch === COMPOSITE_TYPE_MISMATCH_DISABLED) {
    return;
  }
  // can't check if this is wrongly marked as a datum tuple
  if (!HeapTupleHeaderReallyIsDatum(tup)) {
    return;
  }
  // Source tuple has an ephemeral row type, so we can't fetch the tuple's
  // desc to cross-check against.
  if (tupTypeid === RECORDOID && tupTypmod === -1) {
    return;
  }
  if (tupTypeid !== targetDesc.tdtypeid || targetDesc.tdtypeid === RECORDOID && tupTypmod !== targetDesc.tdtypmod) {
    // The tuple's type and the target type differ, cross check the tuple
    // descriptors against each other.
    heap_datum_fetch_compare_tupledesc(tup, tupTypeid, tupTypmod, targetDesc);
  } else if (HeapTupleHeaderIsVersionedDatum(tup) && TupleDescGetVersion(targetDesc) !== HeapTupleHeaderGetVersion(tup)) {
    // While the tuple's type and the target type are the same, their
    // versions differ. Make sure that's OK.
    heap_datum_check(tup, targetDesc);
  }
}

/**
 * Check that a versioned datum tuple can be safely decoded with the
 * tupleDesc, raise an error if not.
 *
 * It is an error to call this for an unversioned datum, callers need to check
 * HeapTupleHeaderIsVersionedDatum() first.
 *
 * This function implements the attribute versioning checks described in
 * src/backend/catalog/README.attver.md.  For partially historical reasons, it
 * needs to handle some corner cases, described below.
 *
 * In addition to the versioning checks, this also, if the descriptor and the
 * tuple are for different types, tries to check that the datum's and the
 * descriptor's types are compatible.  We should work towards making such
 * mismatches errors, but until then the additional checks are helpful.
 */
export function heap_datum_check(tup: HeapTupleHeaderData, tupleDesc: TupleDescData): void {
  const descVersion: XLogRecPtr = TupleDescGetVersion(tupleDesc);
  const tupTypeid: Oid = HeapTupleHeaderGetTypeId(tup);
  const tupTypmod: number = HeapTupleHeaderGetTypMod(tup);
  let tupVersion: XLogRecPtr = 0;
  if (composite_type_mismatch === COMPOSITE_TYPE_MISMATCH_DISABLED) {
    return;
  }
  // This should not be reachable, but given this is new infrastructure and
  // out-of-tree code might be doing unexpected things, it seems better to
  // verify with a runtime check than just an Assert().
  if (!HeapTupleHeaderIsVersionedDatum(tup)) {
    throw elog(21, $c, 1765, 'heap_datum_check')("heap_datum_check() called on an unversioned datum");
  }
  // can't check if this is wrongly marked as a datum tuple
  if (!HeapTupleHeaderReallyIsDatum(tup)) {
    return;
  }
  tupVersion = HeapTupleHeaderGetVersion(tup);
  if (tupleDesc.tdtypeid === 2249) {
    // It's possible that we will get called with a RECORDOID tupledesc
    // but the datum has a different type, e.g. because some function just
    // updated the descriptor's type to RECORDOID.  In that case it's
    // really the caller's responsibility to have made sure that the type
    // is right. But we better make sure anyway.
    //
    // While it's not cheap, we can make sure this is safe by first
    // fetching the tuple descriptor for the tuple, verifying that its
    // version matches, and then checking that the two tuple descriptors
    // are compatible.
    //
    // The known paths reaching here involve per-row triggers, and
    // EvalPlanQual rechecks of whole-row references to function scans,
    // where the cost of the additional checking is acceptable.
    heap_datum_fetch_compare_tupledesc(tup, tupTypeid, tupTypmod, tupleDesc);
  } else if (tupTypeid === 0) {
    // This could happen if code does a heap_form_tuple() and then
    // overwrites typeid etc with invalid fields. However most such code
    // is already handled via the HeapTupleHeaderReallyIsDatum() above.
    //
    // NB: In contrast to some other paths in this function, we can't
    // fetch the tuple's "real" tuple descriptor, we lack a valid type
    // oid.
    throw ereport(21, $c, 1805, 'heap_datum_check')(errmsg_internal("datum tuple without type information"), errhint_internal("An extension may need to be updated."));
  } else if (tupTypeid === 2249) {
    // The tupledesc has a version number, but the tuple is a record
    // tuple, for which we do not store a version number (since it has to
    // be a blessed tupledesc that can never change and there are no
    // catalog entries to associate the version with either).
    //
    // This should not be reached, we don't mark a datum as versioned for
    // RECORDOID, but could be reached if some caller relabels a versioned
    // datum as RECORDOID without going through heap_tuple_set_datum().
    throw elog(21, $c, 1821, 'heap_datum_check')("processing record datum (%u, %d) with rowtype tupdesc (%u, %d, %X/%X)", tupTypeid, tupTypmod, tupleDesc.tdtypeid, tupleDesc.tdtypmod, shr64(descVersion, 32) >>> 0, descVersion >>> 0);
  } else if (tupleDesc.tdtypeid !== tupTypeid) {
    // In some partitioned workloads, we currently use the parent
    // tupledesc to deform a child tuple, or vice versa. Typically the
    // caller will have verified that no conversion is necessary (c.f.
    // build_attrmap_by_name_if_req()), but we can't verify that that
    // happened here.
    //
    // XXX: This code pattern seems problematic, but it's probably not
    // feasible to fix this in the back branches. Medium term I think the
    // tuple conversion paths should update the tuple's typeid even when
    // otherwise no conversion is needed.
    //
    // To make sure this cannot lead to unsafe deforming, we check that
    // the tuple descriptor for the tuple (identified by typeid and
    // version) and the one used by the caller are compatible.
    //
    // The known cases leading here are DML with triggers and/or ON
    // CONFLICT, where the per-row cost of this check is acceptable.
    heap_datum_fetch_compare_tupledesc(tup, tupTypeid, tupTypmod, tupleDesc);
  } else if (tupVersion !== descVersion) {
    const cmpVersion = [0];
    // The tuple's version does not match the tuple descriptor's.
    //
    // Check if that's solely because the tuple is shorter (i.e. only new
    // columns have been added since the tuple was formed).
    //
    // Otherwise report the mismatch.
    if (!datum_attribute_version_ok(tupleDesc, tup.t_infomask2 & 0x7ff, tupVersion, cmpVersion)) {
      heap_datum_version_mismatch_error(tupTypeid, tupleDesc.tdtypeid, tupVersion, cmpVersion[0]);
    }
  }
}

/**
 * Helper for DatumGetHeapTupleHeader / DatumGetHeapTupleHeaderCopy.
 *
 * This implements the "Upgrading from pre-versioning composite datums" logic
 * in src/backend/catalog/README.attver.md.
 *
 * Due to requiring a copy of the input tuple, this isn't exactly cheap, but
 * there should be fewer and fewer unversioned tuples in clusters over time, as
 * such datums get re-formed or deleted. We unfortunately can't just fix them
 * in-place without causing larger issues.
 */
export function DatumGetHeapTupleHeaderImpl(t: Datum, copy: boolean, was_datum: Arr<boolean>): HeapTupleHeaderData {
  const tpr: Ptr = DatumGetPointer(t);
  let tp: HeapTupleHeaderData = null;
  let tupTypeid: Oid = 0;
  if (copy) {
    tp = HeapTupleHeaderData.of(pg_detoast_datum_copy(tpr));
  } else {
    tp = HeapTupleHeaderData.of(pg_detoast_datum(tpr));
    copy = !samePtr(tp, tpr);
  }
  tupTypeid = HeapTupleHeaderGetTypeId(tp);
  if (was_datum) {
    was_datum[0] = true;
  }
  if (!HeapTupleHeaderIsDatum(tp)) {
    if (was_datum) {
      was_datum[0] = false;
    }
    // We need to modify the tuple header but it hasn't been copied yet
    // (not detoasted, not called by DatumGetHeapTupleHeaderCopy), copy it
    // now.
    if (!copy) {
      const sz: number = HeapTupleHeaderGetDatumLength(tp);
      let tp2: HeapTupleHeaderData = null;
      copy = true;
      tp2 = HeapTupleHeaderData.palloc(sz);
      memcpy(tp2, tp, sz);
      tp = tp2;
    }
    // Mark as a datum tuple, versioned at version InvalidXLogRecPtr
    // unless it's a RECORDOID style datum.
    HeapTupleHeaderSetDatum(tp);
    if (tupTypeid !== RECORDOID) {
      HeapTupleHeaderSetVersion(tp, InvalidXLogRecPtr);
    }
  }
  return tp;
}

export function DatumGetHeapTupleHeader(t: Datum): HeapTupleHeaderData {
  return DatumGetHeapTupleHeaderImpl(t, false, null);
}

/**
 * Like DatumGetHeapTupleHeader but returns whether the datum was already
 * marked as a datum in *was_datum.
 */
export function DatumGetHeapTupleHeaderExt(t: Datum, was_datum: Arr<boolean>): HeapTupleHeaderData {
  return DatumGetHeapTupleHeaderImpl(t, false, was_datum);
}

export function DatumGetHeapTupleHeaderCopy(t: Datum): HeapTupleHeaderData {
  return DatumGetHeapTupleHeaderImpl(t, true, null);
}

/**
 * heap_deform_tuple
 *   Given a tuple, extract data into values/isnull arrays; this is
 *   the inverse of heap_form_tuple.
 *
 *   Storage for the values/isnull arrays is provided by the caller;
 *   it should be sized according to tupleDesc->natts not
 *   HeapTupleHeaderGetNatts(tuple->t_data).
 *
 *   Note that for pass-by-reference datatypes, the pointer placed
 *   in the Datum will point into the given tuple.
 *
 *   When all or most of a tuple's fields need to be extracted,
 *   this routine will be significantly quicker than a loop around
 *   heap_getattr; the loop will become O(N^2) as soon as any
 *   noncacheable attribute offsets are involved.
 */
export function heap_deform_tuple(tuple: HeapTupleData, tupleDesc: TupleDescData, values: Arr<Datum>, isnull: Arr<boolean>): void {
  const tup: HeapTupleHeaderData = tuple.t_data;
  // Ensure that the tuple is still what the descriptor says
  if (HeapTupleHeaderIsVersionedDatum(tup)) {
    heap_datum_check(tup, tupleDesc);
  }
  const want: number = tupleDesc.natts, has: number = tup.t_infomask2 & HEAP_NATTS_MASK, natts = has < want ? has : want;
  deformAll(tup.$m, tup.$o + tup.t_hoff, HeapTupleHasNulls(tuple) ? tup.$o + 23 : -1, tupleDesc.compact_attrs, values, isnull, natts);
  // If tuple doesn't have all the atts indicated by tupleDesc, read the rest
  // as nulls or missing values as appropriate.
  for (let attnum = natts; attnum < want; attnum++) {
    values[attnum] = getmissingattr(tupleDesc, attnum + 1, subArr(isnull, attnum));
  }
}

/** heap_freetuple */
export function heap_freetuple(htup: HeapTupleData): void {
  pfree(htup);
}

/**
 * heap_form_minimal_tuple
 *   construct a MinimalTuple from the given values[] and isnull[] arrays,
 *   which are of the length indicated by tupleDescriptor->natts
 *
 * This is exactly like heap_form_tuple() except that the result is a
 * "minimal" tuple lacking a HeapTupleData header as well as room for system
 * columns.
 *
 * The result is allocated in the current memory context.
 */
export function heap_form_minimal_tuple(tupleDescriptor: TupleDescData, values: Arr<Datum>, isnull: Arr<boolean>, extra: number): MinimalTupleData {
  if (tupleDescriptor.natts <= MaxTupleAttributeNumber) {
    const start = minimalStart(tupleDescriptor.natts, isnull), len = start + heap_compute_data_size(tupleDescriptor, values, isnull);
    // the padding between values has to be zero
    const at = palloc0(len + extra);
    formMinimal(at.$m, at.$o + extra, tupleDescriptor, values, isnull, start, len);
    return MinimalTupleData.from(at, extra);
  }
  let tuple: MinimalTupleData = null; // return tuple
  let mem: Ptr = null;
  let len: number = 0;
  let data_len: number = 0;
  let hoff: number = 0;
  let hasnull: boolean = false;
  const numberOfAttributes: number = tupleDescriptor.natts;
  let i: number = 0;
  if (numberOfAttributes > MaxTupleAttributeNumber) {
    throw ereport(21, $c, 2134, 'heap_form_minimal_tuple')(errcode(17039621), errmsg("number of columns (%d) exceeds limit (%d)", numberOfAttributes, 1664));
  }
  // Check for nulls
  for (i = 0; i < numberOfAttributes; i++) {
    if (isnull[i]) {
      hasnull = true;
      break;
    }
  }
  // Determine total space needed
  len = SizeofMinimalTupleHeader;
  if (hasnull) {
    len += BITMAPLEN(numberOfAttributes);
  }
  hoff = (len = alignDown(len + 7, 8)) | 0; // align user data safely
  data_len = heap_compute_data_size(tupleDescriptor, values, isnull);
  len += data_len;
  // Allocate and zero the space needed.
  mem = palloc0(len + extra);
  tuple = MinimalTupleData.from(mem, extra);
  // And fill in the information.
  tuple.t_len = len >>> 0;
  tuple.t_infomask2 = (tuple.t_infomask2 & -2048 | numberOfAttributes) & 0xffff;
  tuple.t_hoff = hoff + MINIMAL_TUPLE_OFFSET & 0xff;
  heap_fill_tuple(tupleDescriptor, values, isnull, tuple.$add(hoff), data_len, refAt(tuple, 12, "u16"), hasnull ? tuple.t_bits : null);
  return tuple;
}

/** heap_free_minimal_tuple */
export function heap_free_minimal_tuple(mtup: MinimalTupleData): void {
  pfree(mtup);
}

/**
 * heap_copy_minimal_tuple
 *   copy a MinimalTuple
 *
 * The result is allocated in the current memory context.
 */
export function heap_copy_minimal_tuple(mtup: MinimalTupleData, extra: number): MinimalTupleData {
  let result: MinimalTupleData = null;
  let mem: Ptr = null;
  mem = palloc(mtup.t_len + extra);
  memset(mem, 0, extra);
  result = MinimalTupleData.from(mem, extra);
  memcpy(result, mtup, mtup.t_len);
  return result;
}

/**
 * heap_tuple_from_minimal_tuple
 *   create a HeapTuple by copying from a MinimalTuple;
 *   system columns are filled with zeroes
 *
 * The result is allocated in the current memory context.
 * The HeapTuple struct, tuple header, and tuple data are all allocated
 * as a single palloc() block.
 */
export function heap_tuple_from_minimal_tuple(mtup: MinimalTupleData): HeapTupleData {
  let result: HeapTupleData = null;
  const len: number = mtup.t_len + MINIMAL_TUPLE_OFFSET >>> 0;
  result = new HeapTupleData();
  result.t_len = len;
  ItemPointerSetInvalid(result.t_self);
  result.t_tableOid = InvalidOid;
  result.t_data = HeapTupleHeaderData.palloc(len);
  memcpy(result.t_data.$add(MINIMAL_TUPLE_OFFSET), mtup, mtup.t_len);
  memset(result.t_data, 0, 18 /* t_infomask2 */);
  return result;
}

/**
 * minimal_tuple_from_heap_tuple
 *   create a MinimalTuple by copying from a HeapTuple
 *
 * The result is allocated in the current memory context.
 */
export function minimal_tuple_from_heap_tuple(htup: HeapTupleData, extra: number): MinimalTupleData {
  let result: MinimalTupleData = null;
  let mem: Ptr = null;
  let len: number = 0;
  len = htup.t_len - MINIMAL_TUPLE_OFFSET >>> 0;
  mem = palloc(len + extra);
  memset(mem, 0, extra);
  result = MinimalTupleData.from(mem, extra);
  memcpy(result, htup.t_data.$add(MINIMAL_TUPLE_OFFSET), len);
  // A minimal tuple won't have the necessary fields to be treated as a
  // datum tuple, so we better reset those fields lest they trigger assert
  // failures at a later point.
  //
  // XXX: It'd be good to call heap_datum_check() before losing the ability
  // to do so, but we don't have the tupledesc, so we can't trivially do so.
  // We could try to fetch the tupledesc from typeid and verify that way?
  // But that's not cheap.
  if (HeapTupleHeaderIsDatum(htup.t_data)) {
    // like HeapTupleHeaderClearDatum()
    result.t_infomask &= ~HEAP_IS_DATUM;
  }
  result.t_len = len;
  return result;
}

/**
 * This mainly exists so JIT can inline the definition, but it's also
 * sometimes useful in debugging sessions.
 */
export function varsize_any(p: any): number {
  return VARSIZE_ANY(p);
}

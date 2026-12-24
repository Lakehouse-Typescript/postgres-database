// indextuple.c
//    This file contains index tuple accessor and mutator routines,
//    as well as various tuple utilities.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/common/indextuple.c
import { detoast_external_attr } from './detoast.ts';
import { heap_compute_data_size } from './heaptuple.ts';
import { toast_compress_datum } from './toast_internals.ts';
import { CreateTupleDescTruncatedCopy } from './tupdesc.ts';
import { errcode, errmsg } from '../../utils/error/elog.ts';
import { CurrentMemoryContext } from '../../utils/mmgr/mcxt.ts';
import { TOAST_INDEX_TARGET } from '../../../include/access/heaptoast.ts';
import { HEAP_HASVARWIDTH } from '../../../include/access/htup_details.ts';
import { INDEX_NULL_MASK, INDEX_SIZE_MASK, INDEX_VAR_MASK, IndexTupleData } from '../../../include/access/itup.ts';
import { IndexInfoFindDataOffset, IndexTupleHasNulls, IndexTupleHasVarwidths, IndexTupleSize } from '../../../include/access/itup.inline.ts';
import { TupleDescAttr, TupleDescCompactAttr } from '../../../include/access/tupdesc.inline.ts';
import { TYPSTORAGE_EXTENDED, TYPSTORAGE_MAIN } from '../../../include/catalog/pg_type_d.ts';
import { INDEX_MAX_KEYS } from '../../../include/pg_config_manual.ts';
import { Arr, Datum, Ptr, alignDown, memcpy, newArray, or64, padArray, setPlain, sizeof } from '../../../runtime/c.ts';
import { DatumGetPointer, VARATT_IS_EXTENDED, VARATT_IS_EXTERNAL, VARSIZE, VARSIZE_ANY, align_fetch_then_add, att_isnull, fetch_att, fetch_att_noerr, first_null_attr } from '../../../runtime/datum.ts';
import { ereport } from '../../../runtime/error.ts';
import { strlen } from '../../../runtime/libc.ts';
import { MemoryContextAllocZero, pfree } from '../../../runtime/memory.ts';
import { deformAll, heap_fill_tuple } from '../../../runtime/tuple.ts';
import type { CompactAttribute, TupleDescData } from '../../../include/access/tupdesc.ts';
import type { FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';

/** For error reports. */
const $c = 'indextuple.c';

// This enables de-toasting of index entries.  Needed until VACUUM is
// smart enough to rebuild indexes from scratch.

// index_ tuple interface routines

/**
 *   index_form_tuple
 *
 *   As index_form_tuple_context, but allocates the returned tuple in the
 *   CurrentMemoryContext.
 */
export function index_form_tuple(tupleDescriptor: TupleDescData, values: Arr<Datum>, isnull: Arr<boolean>): IndexTupleData {
  return index_form_tuple_context(tupleDescriptor, values, isnull, CurrentMemoryContext);
}

/**
 *   index_form_tuple_context
 *
 *   This shouldn't leak any memory; otherwise, callers such as
 *   tuplesort_putindextuplevalues() will be very unhappy.
 *
 *   This shouldn't perform external table access provided caller
 *   does not pass values that are stored EXTERNAL.
 *
 *   Allocates returned tuple in provided 'context'.
 */
export function index_form_tuple_context(tupleDescriptor: TupleDescData, values: Arr<Datum>, isnull: Arr<boolean>, context: MemoryContextData): IndexTupleData {
  let tp: Ptr = null; // tuple pointer
  let tuple: IndexTupleData = null; // return tuple
  let size: number = 0;
  let data_size: number = 0;
  let hoff: number = 0;
  let i: number = 0;
  let infomask: number = 0;
  let hasnull: boolean = false;
  const tupmask = [0];
  const numberOfAttributes: number = tupleDescriptor.natts;
  if (numberOfAttributes > INDEX_MAX_KEYS) {
    throw ereport(21, $c, 87, 'index_form_tuple_context')(errcode(17039621), errmsg("number of index columns (%d) exceeds limit (%d)", numberOfAttributes, 32));
  }
  const untoasted_free = padArray(newArray(32, false), [false]);
  const untoasted_values = padArray(newArray<Datum>(32, 0), [0]);
  for (i = 0; i < numberOfAttributes; i++) {
    const att: FormData_pg_attribute = TupleDescAttr(tupleDescriptor, i);
    untoasted_values[i] = values[i];
    untoasted_free[i] = false;
    // Do nothing if value is NULL or not of varlena type
    if (isnull[i] || att.attlen !== -1) {
      continue;
    }
    // If value is stored EXTERNAL, must fetch it so we are not depending
    // on outside storage.  This should be improved someday.
    if (VARATT_IS_EXTERNAL(DatumGetPointer(values[i]))) {
      untoasted_values[i] = detoast_external_attr(DatumGetPointer(values[i])) ?? 0;
      untoasted_free[i] = true;
    }
    // If value is above size target, and is of a compressible datatype,
    // try to compress it in-line.
    if (!VARATT_IS_EXTENDED(DatumGetPointer(untoasted_values[i])) && VARSIZE(DatumGetPointer(untoasted_values[i])) > TOAST_INDEX_TARGET && (att.attstorage === TYPSTORAGE_EXTENDED || att.attstorage === TYPSTORAGE_MAIN)) {
      let cvalue: Datum = 0;
      cvalue = toast_compress_datum(untoasted_values[i], att.attcompression);
      if (DatumGetPointer(cvalue) !== null) {
        // successful compression
        if (untoasted_free[i]) {
          pfree(DatumGetPointer(untoasted_values[i]));
        }
        untoasted_values[i] = cvalue;
        untoasted_free[i] = true;
      }
    }
  }
  for (i = 0; i < numberOfAttributes; i++) {
    if (isnull[i]) {
      hasnull = true;
      break;
    }
  }
  if (hasnull) {
    infomask |= INDEX_NULL_MASK;
  }
  hoff = IndexInfoFindDataOffset(infomask);
  data_size = heap_compute_data_size(tupleDescriptor, untoasted_values, isnull);
  size = hoff + data_size;
  size = alignDown(size + 7, 8); // be conservative
  tp = MemoryContextAllocZero(context, size);
  tuple = IndexTupleData.of(tp);
  heap_fill_tuple(tupleDescriptor, untoasted_values, isnull, tp.$add(hoff), data_size, tupmask, hasnull ? tp.$add(sizeof(IndexTupleData)) : null);
  for (i = 0; i < numberOfAttributes; i++) {
    if (untoasted_free[i]) {
      pfree(DatumGetPointer(untoasted_values[i]));
    }
  }
  // We do this because heap_fill_tuple wants to initialize a "tupmask"
  // which is used for HeapTuples, but we want an indextuple infomask. The
  // only relevant info is the "has variable attributes" field. We have
  // already set the hasnull bit above.
  if (tupmask[0] & HEAP_HASVARWIDTH) {
    infomask |= INDEX_VAR_MASK;
  }
  // Also assert we got rid of external attributes
  // Here we make sure that the size will fit in the field reserved for it
  // in t_info.
  if ((size & INDEX_SIZE_MASK) !== size) {
    throw ereport(21, $c, 207, 'index_form_tuple_context')(errcode(261), errmsg("index row requires %zu bytes, maximum size is %zu", size, 0x1fff));
  }
  infomask = or64(infomask, size) & 0xffff;
  // initialize metadata
  tuple.t_info = infomask;
  return tuple;
}

/**
 *   nocache_index_getattr
 *
 *   This gets called from index_getattr() macro, and only in cases
 *   where we can't use attcacheoff and the value is not null.
 */
export function nocache_index_getattr(tup: IndexTupleData, attnum: number, tupleDesc: TupleDescData): Datum {
  let cattr: CompactAttribute = null;
  let tp: Ptr = null; // ptr to data part of tuple
  let bp: Ptr = null; // ptr to null bitmap in tuple
  let data_off: number = 0; // tuple data offset
  let off: number = 0; // current offset within data
  let startAttr: number = 0;
  let firstNullAttr: number = 0;
  const hasnulls: boolean = IndexTupleHasNulls(tup);
  let i: number = 0;
  // Did someone forget to call TupleDescFinalize()?
  attnum--;
  data_off = IndexInfoFindDataOffset(tup.t_info) | 0;
  tp = tup.$add(data_off);
  // To minimize the number of attributes we need to look at, start walking
  // the tuple at the attribute with the highest attcacheoff prior to attnum
  // or the first NULL attribute prior to attnum, whichever comes first.
  if (hasnulls) {
    bp = tup.$add(sizeof(IndexTupleData));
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
  // Calculate 'off' up to the first NULL attr.  We use two cheaper loops
  // when the tuple has no variable-width columns.  When variable-width
  // columns exists, we use att_addlength_pointer() to move the offset
  // beyond the current attribute.
  if (IndexTupleHasVarwidths(tup)) {
    // Calculate the offset up until the first NULL
    for (i = startAttr; i < firstNullAttr; i++) {
      cattr = TupleDescCompactAttr(tupleDesc, i);
      off = (cattr.attlen === -1 && tp.$add(off).$u8(0) !== 0 ? off : alignDown(off + (cattr.attalignby - 1), cattr.attalignby)) | 0;
      off = (cattr.attlen > 0 ? off + cattr.attlen : cattr.attlen === -1 ? off + VARSIZE_ANY(tp.$add(off)) : off + (strlen(tp.$add(off)) + 1)) | 0;
    }
    // Calculate the offset for any remaining columns.
    for (; i < attnum; i++) {
      if (att_isnull(i, bp)) {
        continue;
      }
      cattr = TupleDescCompactAttr(tupleDesc, i);
      off = (cattr.attlen === -1 && tp.$add(off).$u8(0) !== 0 ? off : alignDown(off + (cattr.attalignby - 1), cattr.attalignby)) | 0;
      off = (cattr.attlen > 0 ? off + cattr.attlen : cattr.attlen === -1 ? off + VARSIZE_ANY(tp.$add(off)) : off + (strlen(tp.$add(off)) + 1)) | 0;
    }
  } else {
    // Handle tuples with only fixed-width attributes
    // Calculate the offset up until the first NULL
    for (i = startAttr; i < firstNullAttr; i++) {
      cattr = TupleDescCompactAttr(tupleDesc, i);
      off = alignDown(off + (cattr.attalignby - 1), cattr.attalignby) | 0;
      off += cattr.attlen;
    }
    // Calculate the offset for any remaining columns.
    for (; i < attnum; i++) {
      if (att_isnull(i, bp)) {
        continue;
      }
      cattr = TupleDescCompactAttr(tupleDesc, i);
      off = alignDown(off + (cattr.attalignby - 1), cattr.attalignby) | 0;
      off += cattr.attlen;
    }
  }
  cattr = TupleDescCompactAttr(tupleDesc, attnum);
  off = (cattr.attlen === -1 && tp.$add(off).$u8(0) !== 0 ? off : alignDown(off + (cattr.attalignby - 1), cattr.attalignby)) | 0;
  return fetch_att(tp.$add(off), cattr.attbyval, cattr.attlen);
}

/**
 * Convert an index tuple into Datum/isnull arrays.
 *
 * The caller must allocate sufficient storage for the output arrays.
 * (INDEX_MAX_KEYS entries should be enough.)
 *
 * This is nearly the same as heap_deform_tuple(), but for IndexTuples.
 * One difference is that the tuple should never have any missing columns.
 */
export function index_deform_tuple(tup: IndexTupleData, tupleDescriptor: TupleDescData, values: Arr<Datum>, isnull: Arr<boolean>): void {
  let tp: Ptr = null; // ptr to tuple data
  let bp: Ptr = null; // ptr to null bitmap in tuple
  // XXX "knows" t_bits are just after fixed tuple header!
  bp = tup.$add(sizeof(IndexTupleData));
  tp = tup.$add(IndexInfoFindDataOffset(tup.t_info));
  index_deform_tuple_internal(tupleDescriptor, values, isnull, tp, bp, +IndexTupleHasNulls(tup));
}

/**
 * Convert an index tuple into Datum/isnull arrays,
 * without assuming any specific layout of the index tuple header.
 *
 * Caller must supply pointer to data area, pointer to nulls bitmap
 * (which can be NULL if !hasnulls), and hasnulls flag.
 */
export function index_deform_tuple_internal(tupleDescriptor: TupleDescData, values: Arr<Datum>, isnull: Arr<boolean>, tp: Ptr, bp: Ptr, hasnulls: number): void {
  deformAll(tp.$m, tp.$o, hasnulls ? bp.$o : -1, tupleDescriptor.compact_attrs, values, isnull, tupleDescriptor.natts);
}

/** Create a palloc'd copy of an index tuple. */
export function CopyIndexTuple(source: IndexTupleData): IndexTupleData {
  let result: IndexTupleData = null;
  let size: number = 0;
  size = IndexTupleSize(source);
  result = IndexTupleData.palloc(size);
  memcpy(result, source, size);
  return result;
}

/**
 * Create a palloc'd copy of an index tuple, leaving only the first
 * leavenatts attributes remaining.
 *
 * Truncation is guaranteed to result in an index tuple that is no
 * larger than the original.  It is safe to use the IndexTuple with
 * the original tuple descriptor, but caller must avoid actually
 * accessing truncated attributes from returned tuple!  In practice
 * this means that index_getattr() must be called with special care,
 * and that the truncated tuple should only ever be accessed by code
 * under caller's direct control.
 *
 * It's safe to call this function with a buffer lock held, since it
 * never performs external table access.  If it ever became possible
 * for index tuples to contain EXTERNAL TOAST values, then this would
 * have to be revisited.
 */
export function index_truncate_tuple(sourceDescriptor: TupleDescData, source: IndexTupleData, leavenatts: number): IndexTupleData {
  let truncdesc: TupleDescData = null;
  let truncated: IndexTupleData = null;
  // Easy case: no truncation actually required
  if (leavenatts === sourceDescriptor.natts) {
    return CopyIndexTuple(source);
  }
  // Create temporary truncated tuple descriptor
  truncdesc = CreateTupleDescTruncatedCopy(sourceDescriptor, leavenatts);
  const isnull = newArray(32, false);
  const values = newArray<Datum>(32, 0);
  // Deform, form copy of tuple with fewer attributes
  index_deform_tuple(source, truncdesc, values, isnull);
  truncated = index_form_tuple(truncdesc, values, isnull);
  setPlain(truncated, source, 6);
  // Cannot leak memory here, CreateTupleDescTruncatedCopy() doesn't
  // allocate any inner structure, so, plain pfree() should clean all
  // allocated memory
  pfree(truncdesc);
  return truncated;
}

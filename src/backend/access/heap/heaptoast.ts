// heaptoast.c
//   Heap-specific definitions for external and compressed storage
//   of variable size attributes.
//
// Copyright (c) 2000-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/access/heap/heaptoast.c
//
//
// INTERFACE ROUTINES
//   heap_toast_insert_or_update -
//     Try to make a given tuple fit into one page by compressing
//     or moving off attributes
//
//   heap_toast_delete -
//     Reclaim toast storage when a tuple is deleted
import { detoast_attr, detoast_external_attr } from '../common/detoast.ts';
import { heap_compute_data_size, heap_compute_data_size_ext, heap_deform_tuple, heap_form_tuple, heap_tuple_set_datum } from '../common/heaptuple.ts';
import { ScanKeyInit } from '../common/scankey.ts';
import { get_toast_snapshot, toast_close_indexes, toast_open_indexes } from '../common/toast_internals.ts';
import { systable_beginscan_ordered, systable_endscan_ordered, systable_getnext_ordered } from '../index/genam.ts';
import { toast_delete_external, toast_tuple_cleanup, toast_tuple_externalize, toast_tuple_find_biggest_attribute, toast_tuple_init, toast_tuple_try_compression } from '../table/toast_helper.ts';
import { errcode, errmsg_internal } from '../../utils/error/elog.ts';
import { HEAP_INSERT_SPECULATIVE } from '../../../include/access/heapam.ts';
import { TOAST_MAX_CHUNK_SIZE, TOAST_TUPLE_TARGET_MAIN } from '../../../include/access/heaptoast.ts';
import { HEAPTUPLESIZE, HeapTupleData } from '../../../include/access/htup.ts';
import { HEAP2_XACT_MASK, HEAP_XACT_MASK, HeapTupleHeaderData, SizeofHeapTupleHeader } from '../../../include/access/htup_details.ts';
import { BITMAPLEN, HeapTupleHeaderIsDatum, fastgetattr } from '../../../include/access/htup_details.inline.ts';
import { ForwardScanDirection } from '../../../include/access/sdir.ts';
import { ScanKeyData } from '../../../include/access/skey.ts';
import { BTEqualStrategyNumber, BTGreaterEqualStrategyNumber, BTLessEqualStrategyNumber } from '../../../include/access/stratnum.ts';
import { TOASTCOL_INCOMPRESSIBLE, TOAST_HAS_NULLS, TOAST_NEEDS_CHANGE, ToastAttrInfo, ToastTupleContext } from '../../../include/access/toast_helper.ts';
import { TupleDescAttr, TupleDescCompactAttr } from '../../../include/access/tupdesc.inline.ts';
import { VARHDRSZ } from '../../../include/c.ts';
import { TYPSTORAGE_EXTENDED } from '../../../include/catalog/pg_type_d.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { ItemIdData } from '../../../include/storage/itemid.ts';
import { ItemPointerSetInvalid } from '../../../include/storage/itemptr.inline.ts';
import { AccessShareLock } from '../../../include/storage/lockdefs.ts';
import { F_INT4EQ, F_INT4GE, F_INT4LE, F_OIDEQ } from '../../../include/utils/fmgroids.ts';
import { StdRdOptions } from '../../../include/utils/rel.ts';
import { VARHDRSZ_SHORT } from '../../../include/varatt.ts';
import { Arr, Datum, Ptr, alignDown, allocArray, allocOf, copyAs, fillAs, firstOf, memcpy, newArray, rawOf, refAt, setPlain } from '../../../runtime/c.ts';
import { DatumGetInt32, DatumGetPointer, Int32GetDatum, ObjectIdGetDatum, VARATT_IS_COMPRESSED, VARATT_IS_EXTENDED, VARATT_IS_EXTERNAL, VARATT_IS_SHORT, VARDATA, VARDATA_SHORT, VARSIZE, VARSIZE_SHORT } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { pfree } from '../../../runtime/memory.ts';
import { heap_fill_tuple } from '../../../runtime/tuple.ts';
import type { SysScanDescData } from '../../../include/access/relscan.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

/** For error reports. */
const $c = 'heaptoast.c';

/**
 * heap_toast_delete -
 *
 * Cascaded delete toast-entries on DELETE
 */
export function heap_toast_delete(rel: RelationData, oldtup: HeapTupleData, is_speculative: boolean): void {
  let tupleDesc: TupleDescData = null;
  // We should only ever be called for tuples of plain relations or
  // materialized views --- recursing on a toast rel is bad news.
  // Get the tuple descriptor and break down the tuple into fields.
  //
  // NOTE: it's debatable whether to use heap_deform_tuple() here or just
  // heap_getattr() only the varlena columns.  The latter could win if there
  // are few varlena columns and many non-varlena ones. However,
  // heap_deform_tuple costs only O(N) while the heap_getattr way would cost
  // O(N^2) if there are many varlena columns, so it seems better to err on
  // the side of linear cost.  (We won't even be here unless there's at
  // least one varlena column, by the way.)
  tupleDesc = rel.rd_att;
  const toast_isnull = newArray(tupleDesc.natts, false);
  const toast_values = newArray<Datum>(tupleDesc.natts, 0);
  heap_deform_tuple(oldtup, tupleDesc, toast_values, toast_isnull);
  // Do the real work.
  toast_delete_external(rel, toast_values, toast_isnull, is_speculative);
}

/**
 * heap_toast_insert_or_update -
 *
 * Delete no-longer-used toast-entries and create new ones to
 * make the new tuple fit on INSERT or UPDATE
 *
 * Inputs:
 * newtup: the candidate new tuple to be inserted
 * oldtup: the old row version for UPDATE, or NULL for INSERT
 * options: options to be passed to heap_insert() for toast rows
 * Result:
 * either newtup if no toasting is needed, or a palloc'd modified tuple
 * that is what should actually get stored
 *
 * NOTE: neither newtup nor oldtup will be modified.  This is a change
 * from the pre-8.1 API of this routine.
 */
let heap_toast_insert_or_update$toast_attr: ToastAttrInfo[] = null;

export function heap_toast_insert_or_update(rel: RelationData, newtup: HeapTupleData, oldtup: HeapTupleData, options: number): HeapTupleData {
  let result_tuple: HeapTupleData = null;
  let tupleDesc: TupleDescData = null;
  let numAttrs: number = 0;
  let maxDataLen: number = 0;
  let hoff: number = 0;
  const toast_attr = heap_toast_insert_or_update$toast_attr ??= allocArray(ToastAttrInfo, 1600);
  // Ignore the INSERT_SPECULATIVE option. Speculative insertions/super
  // deletions just normally insert/delete the toast values. It seems
  // easiest to deal with that here, instead on, potentially, multiple
  // callers.
  options = (options & 4294967279) >>> 0;
  // We should only ever be called for tuples of plain relations or
  // materialized views --- recursing on a toast rel is bad news.
  // Get the tuple descriptor and break down the tuple(s) into fields.
  tupleDesc = rel.rd_att;
  numAttrs = tupleDesc.natts;
  const toast_values = newArray<Datum>(tupleDesc.natts, 0);
  const toast_isnull = newArray(tupleDesc.natts, false);
  heap_deform_tuple(newtup, tupleDesc, toast_values, toast_isnull);
  const toast_oldvalues = newArray<Datum>(tupleDesc.natts, 0);
  const toast_oldisnull = newArray(tupleDesc.natts, false);
  if (oldtup !== null) {
    heap_deform_tuple(oldtup, tupleDesc, toast_oldvalues, toast_oldisnull);
  }
  const ttc = new ToastTupleContext();
  // Prepare for toasting
  ttc.ttc_rel = rel;
  ttc.ttc_values = toast_values;
  ttc.ttc_isnull = toast_isnull;
  if (oldtup === null) {
    ttc.ttc_oldvalues = null;
    ttc.ttc_oldisnull = null;
  } else {
    ttc.ttc_oldvalues = toast_oldvalues;
    ttc.ttc_oldisnull = toast_oldisnull;
  }
  ttc.ttc_attr = firstOf(toast_attr);
  toast_tuple_init(ttc);
  // Compress and/or save external until data fits into target length
  //
  // 1: Inline compress attributes with attstorage EXTENDED, and store very
  //    large attributes with attstorage EXTENDED or EXTERNAL external
  //    immediately
  // 2: Store attributes with attstorage EXTENDED or EXTERNAL external
  // 3: Inline compress attributes with attstorage MAIN
  // 4: Store attributes with attstorage MAIN external
  // compute header overhead --- this should match heap_form_tuple()
  hoff = SizeofHeapTupleHeader;
  if ((ttc.ttc_flags & TOAST_HAS_NULLS) !== 0) {
    hoff += BITMAPLEN(numAttrs);
  }
  hoff = alignDown(hoff + 7, 8);
  // now convert to a limit on the tuple data size
  maxDataLen = (rel.rd_options ? StdRdOptions.of(rel.rd_options).toast_tuple_target : 2032) - hoff;
  // Look for attributes with attstorage EXTENDED to compress.  Also find
  // large attributes with attstorage EXTENDED or EXTERNAL, and store them
  // external.
  while (heap_compute_data_size_ext(tupleDesc, toast_values, toast_isnull, true) > maxDataLen) {
    let biggest_attno: number = 0;
    biggest_attno = toast_tuple_find_biggest_attribute(ttc, true, false);
    if (biggest_attno < 0) {
      break;
    }
    // Attempt to compress it inline, if it has attstorage EXTENDED
    if (TupleDescAttr(tupleDesc, biggest_attno).attstorage === TYPSTORAGE_EXTENDED) {
      toast_tuple_try_compression(ttc, biggest_attno);
    } else {
      // has attstorage EXTERNAL, ignore on subsequent compression
      // passes
      toast_attr[biggest_attno].tai_colflags |= TOASTCOL_INCOMPRESSIBLE;
    }
    // If this value is by itself more than maxDataLen (after compression
    // if any), push it out to the toast table immediately, if possible.
    // This avoids uselessly compressing other fields in the common case
    // where we have one long field and several short ones.
    //
    // XXX maybe the threshold should be less than maxDataLen?
    if (toast_attr[biggest_attno].tai_size > maxDataLen && rel.rd_rel.reltoastrelid !== InvalidOid) {
      toast_tuple_externalize(ttc, biggest_attno, options);
    }
  }
  // Second we look for attributes of attstorage EXTENDED or EXTERNAL that
  // are still inline, and make them external.  But skip this if there's no
  // toast table to push them to.
  while (heap_compute_data_size_ext(tupleDesc, toast_values, toast_isnull, true) > maxDataLen && rel.rd_rel.reltoastrelid !== InvalidOid) {
    let biggest_attno: number = 0;
    biggest_attno = toast_tuple_find_biggest_attribute(ttc, false, false);
    if (biggest_attno < 0) {
      break;
    }
    toast_tuple_externalize(ttc, biggest_attno, options);
  }
  // Round 3 - this time we take attributes with storage MAIN into
  // compression
  while (heap_compute_data_size_ext(tupleDesc, toast_values, toast_isnull, true) > maxDataLen) {
    let biggest_attno: number = 0;
    biggest_attno = toast_tuple_find_biggest_attribute(ttc, true, true);
    if (biggest_attno < 0) {
      break;
    }
    toast_tuple_try_compression(ttc, biggest_attno);
  }
  // Finally we store attributes of type MAIN externally.  At this point we
  // increase the target tuple size, so that MAIN attributes aren't stored
  // externally unless really necessary.
  maxDataLen = TOAST_TUPLE_TARGET_MAIN - hoff;
  while (heap_compute_data_size_ext(tupleDesc, toast_values, toast_isnull, true) > maxDataLen && rel.rd_rel.reltoastrelid !== InvalidOid) {
    let biggest_attno: number = 0;
    biggest_attno = toast_tuple_find_biggest_attribute(ttc, false, true);
    if (biggest_attno < 0) {
      break;
    }
    toast_tuple_externalize(ttc, biggest_attno, options);
  }
  // In the case we toasted any values, we need to build a new heap tuple
  // with the changed values.
  if ((ttc.ttc_flags & TOAST_NEEDS_CHANGE) !== 0) {
    const olddata: HeapTupleHeaderData = newtup.t_data;
    let new_data: HeapTupleHeaderData = null;
    let new_header_len: number = 0;
    let new_data_len: number = 0;
    let new_tuple_len: number = 0;
    // Calculate the new size of the tuple.
    //
    // Note: we used to assume here that the old tuple's t_hoff must equal
    // the new_header_len value, but that was incorrect.  The old tuple
    // might have a smaller-than-current natts, if there's been an ALTER
    // TABLE ADD COLUMN since it was stored; and that would lead to a
    // different conclusion about the size of the null bitmap, or even
    // whether there needs to be one at all.
    new_header_len = SizeofHeapTupleHeader;
    if ((ttc.ttc_flags & TOAST_HAS_NULLS) !== 0) {
      new_header_len += BITMAPLEN(numAttrs);
    }
    new_header_len = alignDown(new_header_len + 7, 8) | 0;
    new_data_len = heap_compute_data_size(tupleDesc, toast_values, toast_isnull) | 0;
    new_tuple_len = new_header_len + new_data_len;
    // Allocate and zero the space needed, and fill HeapTupleData fields.
    result_tuple = new HeapTupleData();
    result_tuple.t_len = new_tuple_len >>> 0;
    setPlain(result_tuple.t_self, newtup.t_self, 6);
    result_tuple.t_tableOid = newtup.t_tableOid;
    new_data = HeapTupleHeaderData.palloc(new_tuple_len);
    result_tuple.t_data = new_data;
    // Copy the existing tuple header, but adjust natts and t_hoff.
    memcpy(new_data, olddata, SizeofHeapTupleHeader);
    new_data.t_infomask2 = (new_data.t_infomask2 & -2048 | numAttrs) & 0xffff;
    new_data.t_hoff = new_header_len & 0xff;
    // Copy over the data, and fill the null bitmap if needed
    heap_fill_tuple(tupleDesc, toast_values, toast_isnull, new_data.$add(new_header_len), new_data_len, refAt(new_data, 20, "u16"), (ttc.ttc_flags & TOAST_HAS_NULLS) !== 0 ? new_data.t_bits : null);
  } else {
    result_tuple = newtup;
  }
  toast_tuple_cleanup(ttc);
  return result_tuple;
}

/**
 * toast_flatten_tuple -
 *
 * "Flatten" a tuple to contain no out-of-line toasted fields.
 * (This does not eliminate compressed or short-header datums.)
 *
 * Note: we expect the caller already checked HeapTupleHasExternal(tup),
 * so there is no need for a short-circuit path.
 */
export function toast_flatten_tuple(tup: HeapTupleData, tupleDesc: TupleDescData): HeapTupleData {
  let new_tuple: HeapTupleData = null;
  const numAttrs: number = tupleDesc.natts;
  let i: number = 0;
  // Break down the tuple into fields.
  const toast_isnull = newArray(tupleDesc.natts, false);
  const toast_values = newArray<Datum>(tupleDesc.natts, 0);
  heap_deform_tuple(tup, tupleDesc, toast_values, toast_isnull);
  const toast_free = newArray(tupleDesc.natts, false);
  fillAs(toast_free, "bool", 0, numAttrs * 1);
  for (i = 0; i < numAttrs; i++) {
    // Look at non-null varlena attributes
    if (!toast_isnull[i] && TupleDescCompactAttr(tupleDesc, i).attlen === -1) {
      let new_value: Ptr = null;
      new_value = DatumGetPointer(toast_values[i]);
      if (VARATT_IS_EXTERNAL(new_value)) {
        new_value = detoast_external_attr(new_value);
        toast_values[i] = new_value ?? 0;
        toast_free[i] = true;
      }
    }
  }
  // Form the reconfigured tuple.
  new_tuple = heap_form_tuple(tupleDesc, toast_values, toast_isnull);
  // Be sure to copy the tuple's identity fields.  We also make a point of
  // copying visibility info, just in case anybody looks at those fields in
  // a syscache entry.
  setPlain(new_tuple.t_self, tup.t_self, 6);
  new_tuple.t_tableOid = tup.t_tableOid;
  setPlain(new_tuple.t_data.t_choice, tup.t_data.t_choice, 12);
  setPlain(new_tuple.t_data.t_ctid, tup.t_data.t_ctid, 6);
  new_tuple.t_data.t_infomask &= ~HEAP_XACT_MASK;
  new_tuple.t_data.t_infomask |= tup.t_data.t_infomask & HEAP_XACT_MASK;
  new_tuple.t_data.t_infomask2 &= ~HEAP2_XACT_MASK;
  new_tuple.t_data.t_infomask2 |= tup.t_data.t_infomask2 & HEAP2_XACT_MASK;
  // If the input tuple is a datum tuple, need to set its length (which was
  // reset by the t_choice assignment above).
  //
  // If it was versioned and had fewer attributes than the descriptor, it
  // will now be full-width and as part of that might have a different
  // version.
  if (HeapTupleHeaderIsDatum(tup.t_data)) {
    heap_tuple_set_datum(new_tuple.t_data, tupleDesc, new_tuple.t_len);
  }
  // Free allocated temp values
  for (i = 0; i < numAttrs; i++) {
    if (toast_free[i]) {
      pfree(DatumGetPointer(toast_values[i]));
    }
  }
  return new_tuple;
}

/**
 * toast_flatten_tuple_to_datum -
 *
 * "Flatten" a tuple containing out-of-line toasted fields into a Datum.
 * The result is always palloc'd in the current memory context.
 *
 * We have a general rule that Datums of container types (rows, arrays,
 * ranges, etc) must not contain any external TOAST pointers.  Without
 * this rule, we'd have to look inside each Datum when preparing a tuple
 * for storage, which would be expensive and would fail to extend cleanly
 * to new sorts of container types.
 *
 * However, we don't want to say that tuples represented as HeapTuples
 * can't contain toasted fields, so instead this routine should be called
 * when such a HeapTuple is being converted into a Datum.
 *
 * While we're at it, we decompress any compressed fields too.  This is not
 * necessary for correctness, but reflects an expectation that compression
 * will be more effective if applied to the whole tuple not individual
 * fields.  We are not so concerned about that that we want to deconstruct
 * and reconstruct tuples just to get rid of compressed fields, however.
 * So callers typically won't call this unless they see that the tuple has
 * at least one external field.
 *
 * On the other hand, in-line short-header varlena fields are left alone.
 * If we "untoasted" them here, they'd just get changed back to short-header
 * format anyway within heap_fill_tuple.
 */
export function toast_flatten_tuple_to_datum(tup: HeapTupleHeaderData, tup_len: number, tupleDesc: TupleDescData): Datum {
  let new_data: HeapTupleHeaderData = null;
  let new_header_len: number = 0;
  let new_data_len: number = 0;
  let new_tuple_len: number = 0;
  const numAttrs: number = tupleDesc.natts;
  let i: number = 0;
  let has_nulls: boolean = false;
  const tmptup = new HeapTupleData();
  // Build a temporary HeapTuple control structure
  tmptup.t_len = tup_len;
  ItemPointerSetInvalid(tmptup.t_self);
  tmptup.t_tableOid = InvalidOid;
  tmptup.t_data = tup;
  // Break down the tuple into fields.
  const toast_isnull = newArray(tupleDesc.natts, false);
  const toast_values = newArray<Datum>(tupleDesc.natts, 0);
  heap_deform_tuple(tmptup, tupleDesc, toast_values, toast_isnull);
  const toast_free = newArray(tupleDesc.natts, false);
  fillAs(toast_free, "bool", 0, numAttrs * 1);
  for (i = 0; i < numAttrs; i++) {
    // Look at non-null varlena attributes
    if (toast_isnull[i]) {
      has_nulls = true;
    } else if (TupleDescCompactAttr(tupleDesc, i).attlen === -1) {
      let new_value: Ptr = null;
      new_value = DatumGetPointer(toast_values[i]);
      if (VARATT_IS_EXTERNAL(new_value) || VARATT_IS_COMPRESSED(new_value)) {
        new_value = detoast_attr(new_value);
        toast_values[i] = new_value ?? 0;
        toast_free[i] = true;
      }
    }
  }
  // Calculate the new size of the tuple.
  //
  // This should match the reconstruction code in
  // heap_toast_insert_or_update.
  new_header_len = SizeofHeapTupleHeader;
  if (has_nulls) {
    new_header_len += BITMAPLEN(numAttrs);
  }
  new_header_len = alignDown(new_header_len + 7, 8) | 0;
  new_data_len = heap_compute_data_size(tupleDesc, toast_values, toast_isnull) | 0;
  new_tuple_len = new_header_len + new_data_len;
  new_data = HeapTupleHeaderData.palloc(new_tuple_len);
  // Copy the existing tuple header, but adjust natts and t_hoff.
  memcpy(new_data, tup, SizeofHeapTupleHeader);
  new_data.t_infomask2 = (new_data.t_infomask2 & -2048 | numAttrs) & 0xffff;
  new_data.t_hoff = new_header_len & 0xff;
  // Set the composite-Datum header fields correctly
  heap_tuple_set_datum(new_data, tupleDesc, new_tuple_len >>> 0);
  // Copy over the data, and fill the null bitmap if needed
  heap_fill_tuple(tupleDesc, toast_values, toast_isnull, new_data.$add(new_header_len), new_data_len, refAt(new_data, 20, "u16"), has_nulls ? new_data.t_bits : null);
  // Free allocated temp values
  for (i = 0; i < numAttrs; i++) {
    if (toast_free[i]) {
      pfree(DatumGetPointer(toast_values[i]));
    }
  }
  return new_data ?? 0;
}

/**
 * toast_build_flattened_tuple -
 *
 * Build a tuple containing no out-of-line toasted fields.
 * (This does not eliminate compressed or short-header datums.)
 *
 * This is essentially just like heap_form_tuple, except that it will
 * expand any external-data pointers beforehand.
 *
 * It's not very clear whether it would be preferable to decompress
 * in-line compressed datums while at it.  For now, we don't.
 */
export function toast_build_flattened_tuple(tupleDesc: TupleDescData, values: Arr<Datum>, isnull: Arr<boolean>): HeapTupleData {
  let new_tuple: HeapTupleData = null;
  const numAttrs: number = tupleDesc.natts;
  let num_to_free: number = 0;
  let i: number = 0;
  // We can pass the caller's isnull array directly to heap_form_tuple, but
  // we potentially need to modify the values array.
  const new_values = newArray<Datum>(tupleDesc.natts, 0);
  copyAs(new_values, "datum", values, "datum", numAttrs * 8);
  num_to_free = 0;
  const freeable_values: Arr<any> = newArray(tupleDesc.natts, null);
  for (i = 0; i < numAttrs; i++) {
    // Look at non-null varlena attributes
    if (!isnull[i] && TupleDescCompactAttr(tupleDesc, i).attlen === -1) {
      let new_value: Ptr = null;
      new_value = DatumGetPointer(new_values[i]);
      if (VARATT_IS_EXTERNAL(new_value)) {
        new_value = detoast_external_attr(new_value);
        new_values[i] = new_value ?? 0;
        freeable_values[num_to_free++] = new_value;
      }
    }
  }
  // Form the reconfigured tuple.
  new_tuple = heap_form_tuple(tupleDesc, new_values, isnull);
  // Free allocated temp values
  for (i = 0; i < num_to_free; i++) {
    pfree(freeable_values[i]);
  }
  return new_tuple;
}

/**
 * Fetch a TOAST slice from a heap table.
 *
 * toastrel is the relation from which chunks are to be fetched.
 * valueid identifies the TOAST value from which chunks are being fetched.
 * attrsize is the total size of the TOAST value.
 * sliceoffset is the byte offset within the TOAST value from which to fetch.
 * slicelength is the number of bytes to be fetched from the TOAST value.
 * result is the varlena into which the results should be written.
 */
export function heap_fetch_toast_slice(toastrel: RelationData, valueid: Oid, attrsize: number, sliceoffset: number, slicelength: number, result: Ptr): void {
  const toastidxs = [null] as Arr<Arr<RelationData>>;
  const toasttupDesc: TupleDescData = toastrel.rd_att;
  let nscankeys: number = 0;
  let toastscan: SysScanDescData = null;
  let ttup: HeapTupleData = null;
  let expectedchunk: number = 0;
  const totalchunks: number = Math.trunc((attrsize - 1) / TOAST_MAX_CHUNK_SIZE) + 1 | 0;
  let startchunk: number = 0;
  let endchunk: number = 0;
  const num_indexes = [0];
  let validIndex: number = 0;
  // Look for the valid index of toast relation
  validIndex = toast_open_indexes(toastrel, AccessShareLock, toastidxs, num_indexes);
  startchunk = Math.trunc(sliceoffset / TOAST_MAX_CHUNK_SIZE) | 0;
  endchunk = Math.trunc((sliceoffset + slicelength - 1) / TOAST_MAX_CHUNK_SIZE) | 0;
  const toastkey = allocArray(ScanKeyData, 3);
  // Set up a scan key to fetch from the index.
  ScanKeyInit(toastkey[0], 1, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(valueid));
  // No additional condition if fetching all chunks. Otherwise, use an
  // equality condition for one chunk, and a range condition otherwise.
  if (startchunk === 0 && endchunk === totalchunks - 1) {
    nscankeys = 1;
  } else if (startchunk === endchunk) {
    ScanKeyInit(toastkey[1], 2, BTEqualStrategyNumber, F_INT4EQ, Int32GetDatum(startchunk));
    nscankeys = 2;
  } else {
    ScanKeyInit(toastkey[1], 2, BTGreaterEqualStrategyNumber, F_INT4GE, Int32GetDatum(startchunk));
    ScanKeyInit(toastkey[2], 2, BTLessEqualStrategyNumber, F_INT4LE, Int32GetDatum(endchunk));
    nscankeys = 3;
  }
  // Prepare for scan
  toastscan = systable_beginscan_ordered(toastrel, toastidxs[0][validIndex], get_toast_snapshot(), nscankeys, firstOf(toastkey));
  // Read the chunks by index
  //
  // The index is on (valueid, chunkidx) so they will come in order
  expectedchunk = startchunk;
  while ((ttup = systable_getnext_ordered(toastscan, ForwardScanDirection)) !== null) {
    let curchunk: number = 0;
    let chunk: any = null;
    const isnull = [false];
    let chunkdata: Ptr = null;
    let chunksize: number = 0;
    let expected_size: number = 0;
    let chcpystrt: number = 0;
    let chcpyend: number = 0;
    // Have a chunk, extract the sequence number and the data
    curchunk = DatumGetInt32(fastgetattr(ttup, 2, toasttupDesc, isnull));
    chunk = DatumGetPointer(fastgetattr(ttup, 3, toasttupDesc, isnull));
    if (!VARATT_IS_EXTENDED(chunk)) {
      chunksize = VARSIZE(chunk) - VARHDRSZ | 0;
      chunkdata = VARDATA(chunk);
    } else if (VARATT_IS_SHORT(chunk)) {
      // could happen due to heap_form_tuple doing its thing
      chunksize = VARSIZE_SHORT(chunk) - VARHDRSZ_SHORT | 0;
      chunkdata = VARDATA_SHORT(chunk);
    } else {
      // should never happen
      throw elog(21, $c, 741, 'heap_fetch_toast_slice')("found toasted toast chunk for toast value %u in %s", valueid, toastrel.rd_rel.relname.data);
      chunksize = 0; // keep compiler quiet
      chunkdata = null;
    }
    // Some checks on the data we've found
    if (curchunk !== expectedchunk) {
      throw ereport(21, $c, 751, 'heap_fetch_toast_slice')(errcode(16779816), errmsg_internal("unexpected chunk number %d (expected %d) for toast value %u in %s", curchunk, expectedchunk, valueid, toastrel.rd_rel.relname.data));
    }
    if (curchunk > endchunk) {
      throw ereport(21, $c, 757, 'heap_fetch_toast_slice')(errcode(16779816), errmsg_internal("unexpected chunk number %d (out of range %d..%d) for toast value %u in %s", curchunk, startchunk, endchunk, valueid, toastrel.rd_rel.relname.data));
    }
    expected_size = (curchunk < totalchunks - 1 ? TOAST_MAX_CHUNK_SIZE : attrsize - (totalchunks - 1) * TOAST_MAX_CHUNK_SIZE) | 0;
    if (chunksize !== expected_size) {
      throw ereport(21, $c, 766, 'heap_fetch_toast_slice')(errcode(16779816), errmsg_internal("unexpected chunk size %d (expected %d) in chunk %d of %d for toast value %u in %s", chunksize, expected_size, curchunk, totalchunks, valueid, toastrel.rd_rel.relname.data));
    }
    // Copy the data into proper place in our result
    chcpystrt = 0;
    chcpyend = chunksize - 1;
    if (curchunk === startchunk) {
      chcpystrt = sliceoffset % TOAST_MAX_CHUNK_SIZE | 0;
    }
    if (curchunk === endchunk) {
      chcpyend = (sliceoffset + slicelength - 1) % TOAST_MAX_CHUNK_SIZE | 0;
    }
    memcpy(VARDATA(result).$add(((curchunk * TOAST_MAX_CHUNK_SIZE) + -sliceoffset) + chcpystrt), chunkdata.$add(chcpystrt), chcpyend - chcpystrt + 1);
    expectedchunk++;
  }
  // Final checks that we successfully fetched the datum
  if (expectedchunk !== endchunk + 1) {
    throw ereport(21, $c, 795, 'heap_fetch_toast_slice')(errcode(16779816), errmsg_internal("missing chunk number %d for toast value %u in %s", expectedchunk, valueid, toastrel.rd_rel.relname.data));
  }
  // End scan and close indexes.
  systable_endscan_ordered(toastscan);
  toast_close_indexes(toastidxs[0], num_indexes[0], AccessShareLock);
}

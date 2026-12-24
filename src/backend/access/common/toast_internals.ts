// toast_internals.c
//   Functions for internal use by the TOAST system.
//
// Copyright (c) 2000-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/access/common/toast_internals.c
import { heap_form_tuple, heap_freetuple } from './heaptuple.ts';
import { ScanKeyInit } from './scankey.ts';
import { default_toast_compression, lz4_compress_datum, pglz_compress_datum } from './toast_compression.ts';
import { heap_abort_speculative, heap_insert, simple_heap_delete } from '../heap/heapam.ts';
import { systable_beginscan, systable_beginscan_ordered, systable_endscan, systable_endscan_ordered, systable_getnext, systable_getnext_ordered } from '../index/genam.ts';
import { index_close, index_insert, index_open } from '../index/indexam.ts';
import { table_close, table_open } from '../table/table.ts';
import { GetCurrentCommandId } from '../transam/xact.ts';
import { GetNewOidWithIndex } from '../../catalog/catalog.ts';
import { list_free } from '../../nodes/list.ts';
import { RelationGetIndexList } from '../../utils/cache/relcache.ts';
import { InjectionPointRun } from '../../utils/misc/injection_point.ts';
import { HaveRegisteredOrActiveSnapshot, SnapshotAnyData, SnapshotToastData } from '../../utils/time/snapmgr.ts';
import { TOAST_POINTER_SIZE } from '../../../include/access/detoast.ts';
import { UNIQUE_CHECK_NO, UNIQUE_CHECK_YES } from '../../../include/access/genam.ts';
import { ForwardScanDirection } from '../../../include/access/sdir.ts';
import { ScanKeyData } from '../../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../../include/access/stratnum.ts';
import { TOAST_INVALID_COMPRESSION_ID, TOAST_LZ4_COMPRESSION, TOAST_LZ4_COMPRESSION_ID, TOAST_PGLZ_COMPRESSION, TOAST_PGLZ_COMPRESSION_ID } from '../../../include/access/toast_compression.ts';
import { toast_compress_header } from '../../../include/access/toast_internals.ts';
import { VARHDRSZ } from '../../../include/c.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_length } from '../../../include/nodes/pg_list.inline.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { ItemIdData } from '../../../include/storage/itemid.ts';
import { AccessShareLock, NoLock, RowExclusiveLock } from '../../../include/storage/lockdefs.ts';
import { F_OIDEQ } from '../../../include/utils/fmgroids.ts';
import { VARHDRSZ_SHORT, VARTAG_ONDISK, varatt_external } from '../../../include/varatt.ts';
import { VARDATA_COMPRESSED_GET_COMPRESS_METHOD, VARDATA_COMPRESSED_GET_EXTSIZE } from '../../../include/varatt.inline.ts';
import { $, Arr, Datum, Mem, Ptr, View, allocator, asView, memOf, memcpy, newArray, offOf, padArray, ptrTo, reserve, reserved, setArr, toInt8 } from '../../../runtime/c.ts';
import { DatumGetPointer, Int32GetDatum, ObjectIdGetDatum, SET_VARSIZE, SET_VARTAG_EXTERNAL, VARATT_IS_COMPRESSED, VARATT_IS_EXTERNAL_ONDISK, VARATT_IS_SHORT, VARDATA, VARDATA_EXTERNAL, VARDATA_SHORT, VARSIZE, VARSIZE_ANY_EXHDR, VARSIZE_SHORT } from '../../../runtime/datum.ts';
import { elog } from '../../../runtime/error.ts';
import { palloc, pfree } from '../../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../../runtime/process.ts';
import { testing } from '../../../runtime/testing.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { SysScanDescData } from '../../../include/access/relscan.ts';
import type { ToastCompressionId } from '../../../include/access/toast_compression.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { CommandId } from '../../../include/c.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { LOCKMODE } from '../../../include/storage/lockdefs.ts';
import type { RelationData } from '../../../include/utils/rel.ts';
import type { SnapshotData } from '../../../include/utils/snapshot.ts';

export class Anon_toast_internals_c_291 extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get hdr(): Ptr { return new Ptr(this.$m, this.$o); }
  data$at(i: number): number { return this.$m.getI8(this.$o + i); }
  data$put(i: number, v: number): number { this.$m.setI8(this.$o + i, v); return v; }
  get data(): Ptr { return new Ptr(this.$m, this.$o); }
  set data(v: Ptr) { setArr(this.data, v, 2000); }
  static of(p: any): Anon_toast_internals_c_291 { return p === null || p.constructor === Anon_toast_internals_c_291 ? p : p.$m !== undefined ? new Anon_toast_internals_c_291(p.$m, p.$o) : asView(Anon_toast_internals_c_291, p); }
  static at(p: Ptr, i: number): Anon_toast_internals_c_291 { return new Anon_toast_internals_c_291(p.$m, p.$o + i * 2000); }
  static from(p: Ptr, n: number): Anon_toast_internals_c_291 { return new Anon_toast_internals_c_291(p.$m, p.$o + n); }
  static alloc(n: number = 2000): Anon_toast_internals_c_291 { const o = reserve(n); return new Anon_toast_internals_c_291(reserved, o); }
  static palloc(n: number = 2000): Anon_toast_internals_c_291 { const o = allocator.take(allocator.current(), n); return new Anon_toast_internals_c_291(reserved, o); }
  static $size = 2000;
}

/** For error reports. */
const $c = 'toast_internals.c';

/**
 * toast_compress_datum -
 *
 * Create a compressed version of a varlena datum
 *
 * If we fail (ie, compressed result is actually bigger than original)
 * then return NULL.  We must not use compressed data if it'd expand
 * the tuple!
 *
 * We use VAR{SIZE,DATA}_ANY so we can handle short varlenas here without
 * copying them.  But we can't handle external or compressed datums.
 */
export function toast_compress_datum(value: Datum, cmethod: number): Datum {
  let tmp: Ptr = null;
  let valsize: number = 0;
  let cmid: ToastCompressionId = TOAST_INVALID_COMPRESSION_ID;
  valsize = VARSIZE_ANY_EXHDR(DatumGetPointer(value)) | 0;
  // If the compression method is not valid, use the current default
  if (cmethod === 0 /* \x0 */) {
    cmethod = toInt8(default_toast_compression);
  }
  // Call appropriate compression routine for the compression method.
  switch (cmethod) {
    case TOAST_PGLZ_COMPRESSION:
      tmp = pglz_compress_datum(DatumGetPointer(value));
      cmid = TOAST_PGLZ_COMPRESSION_ID;
      break;
    case TOAST_LZ4_COMPRESSION:
      tmp = lz4_compress_datum(DatumGetPointer(value));
      cmid = TOAST_LZ4_COMPRESSION_ID;
      break;
    default:
      throw elog(21, $c, 76, 'toast_compress_datum')("invalid compression method %c", cmethod);
  }
  if (tmp === null) {
    return 0;
  }
  // We recheck the actual size even if compression reports success, because
  // it might be satisfied with having saved as little as one byte in the
  // compressed data --- which could turn into a net loss once you consider
  // header and alignment padding.  Worst case, the compressed format might
  // require three padding bytes (plus header, which is included in
  // VARSIZE(tmp)), whereas the uncompressed format would take only one
  // header byte and no padding if the value is short enough.  So we insist
  // on a savings of more than 2 bytes to ensure we have a gain.
  if (VARSIZE(tmp) < valsize - 2) {
    // successful compression
    toast_compress_header.of(tmp).tcinfo = (valsize >>> 0 | (cmid << 30) >>> 0) >>> 0;
    return tmp ?? 0;
  } else {
    // incompressible data
    pfree(tmp);
    return 0;
  }
}

/**
 * toast_save_datum -
 *
 * Save one single datum into the secondary relation and return
 * a Datum reference for it.
 *
 * rel: the main relation we're working with (not the toast rel!)
 * value: datum to be pushed to toast storage
 * oldexternal: if not NULL, toast pointer previously representing the datum
 * options: options to be passed to heap_insert() for toast rows
 */
export function toast_save_datum(rel: RelationData, value: Datum, oldexternal: Ptr, options: number): Datum {
  let $tmp: Ptr;
  let toastrel: RelationData = null;
  const toastidxs = [null] as Arr<Arr<RelationData>>;
  let toasttupDesc: TupleDescData = null;
  const mycid: CommandId = GetCurrentCommandId(true);
  let result: Ptr = null;
  let chunk_seq: number = 0;
  let data_p$: Mem = null, data_p = 0;
  let data_todo: number = 0;
  const dval: any = DatumGetPointer(value);
  const num_indexes = [0];
  let validIndex: number = 0;
  // Open the toast relation and its indexes.  We can use the index to check
  // uniqueness of the OID we assign to the toasted item, even though it has
  // additional columns besides OID.
  toastrel = table_open(rel.rd_rel.reltoastrelid, RowExclusiveLock);
  toasttupDesc = toastrel.rd_att;
  // Open all the toast indexes and look for the valid one
  validIndex = toast_open_indexes(toastrel, RowExclusiveLock, toastidxs, num_indexes);
  if (testing) {
    InjectionPointRun($("toast-save-datum-indexes-opened"), null);
  }
  const toast_pointer = varatt_external.alloc();
  // Get the data pointer and length, and compute va_rawsize and va_extinfo.
  //
  // va_rawsize is the size of the equivalent fully uncompressed datum, so
  // we have to adjust for short headers.
  //
  // va_extinfo stored the actual size of the data payload in the toast
  // records and the compression method in first 2 bits if data is
  // compressed.
  if (VARATT_IS_SHORT(dval)) {
    data_p$ = memOf($tmp = VARDATA_SHORT(dval)), data_p = offOf($tmp);
    data_todo = VARSIZE_SHORT(dval) - VARHDRSZ_SHORT | 0;
    toast_pointer.va_rawsize = data_todo + VARHDRSZ; // as if not short
    toast_pointer.va_extinfo = data_todo >>> 0;
  } else if (VARATT_IS_COMPRESSED(dval)) {
    data_p$ = memOf($tmp = VARDATA(dval)), data_p = offOf($tmp);
    data_todo = VARSIZE(dval) - VARHDRSZ | 0;
    // rawsize in a compressed datum is just the size of the payload
    toast_pointer.va_rawsize = VARDATA_COMPRESSED_GET_EXTSIZE(dval) + VARHDRSZ | 0;
    // set external size and compression method
    toast_pointer.va_extinfo = (data_todo >>> 0 | (VARDATA_COMPRESSED_GET_COMPRESS_METHOD(dval) << 30) >>> 0) >>> 0;
    // Assert that the numbers look like it's compressed
  } else {
    data_p$ = memOf($tmp = VARDATA(dval)), data_p = offOf($tmp);
    data_todo = VARSIZE(dval) - VARHDRSZ | 0;
    toast_pointer.va_rawsize = VARSIZE(dval) | 0;
    toast_pointer.va_extinfo = data_todo >>> 0;
  }
  // Insert the correct table OID into the result TOAST pointer.
  //
  // Normally this is the actual OID of the target toast table, but during
  // table-rewriting operations such as CLUSTER, we have to insert the OID
  // of the table's real permanent toast table instead.  rd_toastoid is set
  // if we have to substitute such an OID.
  if (rel.rd_toastoid !== 0) {
    toast_pointer.va_toastrelid = rel.rd_toastoid;
  } else {
    toast_pointer.va_toastrelid = toastrel.rd_id;
  }
  // Choose an OID to use as the value ID for this toast value.
  //
  // Normally we just choose an unused OID within the toast table.  But
  // during table-rewriting operations where we are preserving an existing
  // toast table OID, we want to preserve toast value OIDs too.  So, if
  // rd_toastoid is set and we had a prior external value from that same
  // toast table, re-use its value ID.  If we didn't have a prior external
  // value (which is a corner case, but possible if the table's attstorage
  // options have been changed), we have to pick a value ID that doesn't
  // conflict with either new or existing toast value OIDs.
  if (rel.rd_toastoid === 0) {
    // normal case: just choose an unused OID
    toast_pointer.va_valueid = GetNewOidWithIndex(toastrel, toastidxs[0][validIndex].rd_id, 1);
  } else {
    // rewrite case: check to see if value was in old toast table
    toast_pointer.va_valueid = InvalidOid;
    if (oldexternal !== null) {
      const old_toast_pointer = varatt_external.alloc();
      // Must copy to access aligned fields
      {
        const attre: Ptr = oldexternal;
        memcpy(old_toast_pointer, VARDATA_EXTERNAL(attre), varatt_external.$size);
      }
      if (old_toast_pointer.va_toastrelid === rel.rd_toastoid) {
        // This value came from the old toast table; reuse its OID
        toast_pointer.va_valueid = old_toast_pointer.va_valueid;
        // There is a corner case here: the table rewrite might have
        // to copy both live and recently-dead versions of a row, and
        // those versions could easily reference the same toast value.
        // When we copy the second or later version of such a row,
        // reusing the OID will mean we select an OID that's already
        // in the new toast table.  Check for that, and if so, just
        // fall through without writing the data again.
        //
        // While annoying and ugly-looking, this is a good thing
        // because it ensures that we wind up with only one copy of
        // the toast value when there is only one copy in the old
        // toast table.  Before we detected this case, we'd have made
        // multiple copies, wasting space; and what's worse, the
        // copies belonging to already-deleted heap tuples would not
        // be reclaimed by VACUUM.
        if (toastrel_valueid_exists(toastrel, toast_pointer.va_valueid)) {
          // Match, so short-circuit the data storage loop below
          data_todo = 0;
        }
      }
    }
    if (toast_pointer.va_valueid === InvalidOid) {
      // new value; must choose an OID that doesn't conflict in either
      // old or new toast table
      do {
        toast_pointer.va_valueid = GetNewOidWithIndex(toastrel, toastidxs[0][validIndex].rd_id, 1);
      } while (toastid_valueid_exists(rel.rd_toastoid, toast_pointer.va_valueid));
    }
  }
  // Split up the item into chunks
  while (data_todo > 0) {
    let toasttup: HeapTupleData = null;
    // this is to make the union big enough for a chunk:
    let chunk_size: number = 0;
    CHECK_FOR_INTERRUPTS();
    // Calculate the size of this chunk
    chunk_size = (1996 < data_todo ? 1996 : data_todo) | 0;
    const t_values = newArray<Datum>(3, 0);
    // Build a tuple and store it
    t_values[0] = ObjectIdGetDatum(toast_pointer.va_valueid);
    t_values[1] = Int32GetDatum(chunk_seq++);
    const chunk_data = Anon_toast_internals_c_291.alloc();
    SET_VARSIZE(chunk_data, chunk_size + VARHDRSZ);
    memcpy(VARDATA(chunk_data), ptrTo(data_p$, data_p), chunk_size);
    t_values[2] = chunk_data ?? 0;
    const t_isnull = padArray(newArray(3, false), [false]);
    toasttup = heap_form_tuple(toasttupDesc, t_values, t_isnull);
    heap_insert(toastrel, toasttup, mycid, options, null);
    // Create the index entry.  We cheat a little here by not using
    // FormIndexDatum: this relies on the knowledge that the index columns
    // are the same as the initial columns of the table for all the
    // indexes.  We also cheat by not providing an IndexInfo: this is okay
    // for now because btree doesn't need one, but we might have to be
    // more honest someday.
    //
    // Note also that there had better not be any user-created index on
    // the TOAST table, since we don't bother to update anything else.
    for (let i: number = 0; i < num_indexes[0]; i++) {
      // Only index relations marked as ready can be updated
      if (toastidxs[0][i].rd_index.indisready) {
        index_insert(toastidxs[0][i], t_values, t_isnull, toasttup.t_self, toastrel, (toastidxs[0][i].rd_index.indisunique ? UNIQUE_CHECK_YES : UNIQUE_CHECK_NO) >>> 0, false, null);
      }
    }
    // Free memory
    heap_freetuple(toasttup);
    // Move on to next chunk
    data_todo -= chunk_size;
    data_p += chunk_size;
  }
  // Done - close toast relation and its indexes but keep the lock until
  // commit, so as a concurrent reindex done directly on the toast relation
  // would be able to wait for this transaction.
  toast_close_indexes(toastidxs[0], num_indexes[0], NoLock);
  table_close(toastrel, NoLock);
  // Create the TOAST pointer value that we'll return
  result = palloc(TOAST_POINTER_SIZE);
  SET_VARTAG_EXTERNAL(result, VARTAG_ONDISK);
  memcpy(VARDATA_EXTERNAL(result), toast_pointer, varatt_external.$size);
  return result ?? 0;
}

/**
 * toast_delete_datum -
 *
 * Delete a single external stored value.
 */
export function toast_delete_datum(rel: RelationData, value: Datum, is_speculative: boolean): void {
  const attr: Ptr = DatumGetPointer(value);
  let toastrel: RelationData = null;
  const toastidxs = [null] as Arr<Arr<RelationData>>;
  let toastscan: SysScanDescData = null;
  let toasttup: HeapTupleData = null;
  const num_indexes = [0];
  let validIndex: number = 0;
  if (!VARATT_IS_EXTERNAL_ONDISK(attr)) {
    return;
  }
  const toast_pointer = varatt_external.alloc();
  // Must copy to access aligned fields
  {
    const attre: Ptr = attr;
    memcpy(toast_pointer, VARDATA_EXTERNAL(attre), varatt_external.$size);
  }
  // Open the toast relation and its indexes
  toastrel = table_open(toast_pointer.va_toastrelid, RowExclusiveLock);
  // Fetch valid relation used for process
  validIndex = toast_open_indexes(toastrel, RowExclusiveLock, toastidxs, num_indexes);
  const toastkey = new ScanKeyData();
  // Setup a scan key to find chunks with matching va_valueid
  ScanKeyInit(toastkey, 1, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(toast_pointer.va_valueid));
  // Find all the chunks.  (We don't actually care whether we see them in
  // sequence or not, but since we've already locked the index we might as
  // well use systable_beginscan_ordered.)
  toastscan = systable_beginscan_ordered(toastrel, toastidxs[0][validIndex], get_toast_snapshot(), 1, toastkey);
  while ((toasttup = systable_getnext_ordered(toastscan, ForwardScanDirection)) !== null) {
    // Have a chunk, delete it
    if (is_speculative) {
      heap_abort_speculative(toastrel, toasttup.t_self);
    } else {
      simple_heap_delete(toastrel, toasttup.t_self);
    }
  }
  // End scan and close relations but keep the lock until commit, so as a
  // concurrent reindex done directly on the toast relation would be able to
  // wait for this transaction.
  systable_endscan_ordered(toastscan);
  toast_close_indexes(toastidxs[0], num_indexes[0], NoLock);
  table_close(toastrel, NoLock);
}

/**
 * toastrel_valueid_exists -
 *
 * Test whether a toast value with the given ID exists in the toast relation.
 * For safety, we consider a value to exist if there are either live or dead
 * toast rows with that ID; see notes for GetNewOidWithIndex().
 */
export function toastrel_valueid_exists(toastrel: RelationData, valueid: Oid): boolean {
  let result: boolean = false;
  let toastscan: SysScanDescData = null;
  const num_indexes = [0];
  let validIndex: number = 0;
  const toastidxs = [null] as Arr<Arr<RelationData>>;
  // Fetch a valid index relation
  validIndex = toast_open_indexes(toastrel, RowExclusiveLock, toastidxs, num_indexes);
  const toastkey = new ScanKeyData();
  // Setup a scan key to find chunks with matching va_valueid
  ScanKeyInit(toastkey, 1, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(valueid));
  // Is there any such chunk?
  toastscan = systable_beginscan(toastrel, toastidxs[0][validIndex].rd_id, true, SnapshotAnyData, 1, toastkey);
  if (systable_getnext(toastscan) !== null) {
    result = true;
  }
  systable_endscan(toastscan);
  // Clean up
  toast_close_indexes(toastidxs[0], num_indexes[0], RowExclusiveLock);
  return result;
}

/**
 * toastid_valueid_exists -
 *
 * As above, but work from toast rel's OID not an open relation
 */
export function toastid_valueid_exists(toastrelid: Oid, valueid: Oid): boolean {
  let result: boolean = false;
  let toastrel: RelationData = null;
  toastrel = table_open(toastrelid, AccessShareLock);
  result = toastrel_valueid_exists(toastrel, valueid);
  table_close(toastrel, AccessShareLock);
  return result;
}

/**
 * toast_get_valid_index
 *
 * Get OID of valid index associated to given toast relation. A toast
 * relation can have only one valid index at the same time.
 */
export function toast_get_valid_index(toastoid: Oid, lock: LOCKMODE): Oid {
  const num_indexes = [0];
  let validIndex: number = 0;
  let validIndexOid: Oid = 0;
  const toastidxs = [null] as Arr<Arr<RelationData>>;
  let toastrel: RelationData = null;
  // Open the toast relation
  toastrel = table_open(toastoid, lock);
  // Look for the valid index of the toast relation
  validIndex = toast_open_indexes(toastrel, lock, toastidxs, num_indexes);
  validIndexOid = toastidxs[0][validIndex].rd_id;
  // Close the toast relation and all its indexes
  toast_close_indexes(toastidxs[0], num_indexes[0], NoLock);
  table_close(toastrel, NoLock);
  return validIndexOid;
}

/**
 * toast_open_indexes
 *
 * Get an array of the indexes associated to the given toast relation
 * and return as well the position of the valid index used by the toast
 * relation in this array. It is the responsibility of the caller of this
 * function to close the indexes as well as free them.
 */
export function toast_open_indexes(toastrel: RelationData, lock: LOCKMODE, toastidxs: Arr<Arr<RelationData>>, num_indexes: Arr<number>): number {
  let i: number = 0;
  let res: number = 0;
  let found: boolean = false;
  let indexlist: List = null;
  let lc: ListCell = null;
  // Get index list of the toast relation
  indexlist = RelationGetIndexList(toastrel);
  num_indexes[0] = list_length(indexlist);
  // Open all the index relations
  toastidxs[0] = newArray(num_indexes[0], null);
  for (let lc__state = { l: indexlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    toastidxs[0][i++] = index_open(lc.oid_value, lock);
  }
  // Fetch the first valid index in list
  for (i = 0; i < num_indexes[0]; i++) {
    const toastidx: RelationData = toastidxs[0][i];
    if (toastidx.rd_index.indisvalid) {
      res = i;
      found = true;
      break;
    }
  }
  // Free index list, not necessary anymore as relations are opened and a
  // valid index has been found.
  list_free(indexlist);
  // The toast relation should have one valid index, so something is going
  // wrong if there is nothing.
  if (!found) {
    throw elog(21, $c, 602, 'toast_open_indexes')("no valid index found for toast relation with Oid %u", toastrel.rd_id);
  }
  return res;
}

/**
 * toast_close_indexes
 *
 * Close an array of indexes for a toast relation and free it. This should
 * be called for a set of indexes opened previously with toast_open_indexes.
 */
export function toast_close_indexes(toastidxs: Arr<RelationData>, num_indexes: number, lock: LOCKMODE): void {
  let i: number = 0;
  // Close relations and clean up things
  for (i = 0; i < num_indexes; i++) {
    index_close(toastidxs[i], lock);
  }
  pfree(toastidxs);
}

/**
 * get_toast_snapshot
 *
 * Return the TOAST snapshot. Detoasting *must* happen in the same
 * transaction that originally fetched the toast pointer.
 */
export function get_toast_snapshot(): SnapshotData {
  // We cannot directly check that detoasting happens in the same
  // transaction that originally fetched the toast pointer, but at least
  // check that the session has some active snapshots. It might not if, for
  // example, a procedure fetches a toasted value into a local variable,
  // commits, and then tries to detoast the value. Such coding is unsafe,
  // because once we commit there is nothing to prevent the toast data from
  // being deleted. (This is not very much protection, because in many
  // scenarios the procedure would have already created a new transaction
  // snapshot, preventing us from detecting the problem. But it's better
  // than nothing.)
  if (!HaveRegisteredOrActiveSnapshot()) {
    throw elog(21, $c, 647, 'get_toast_snapshot')("cannot fetch toast data without an active snapshot");
  }
  return SnapshotToastData;
}

// execTuples.c
//   Routines dealing with TupleTableSlots.  These are used for resource
//   management associated with tuples (eg, releasing buffer pins for
//   tuples in disk buffers, or freeing the memory occupied by transient
//   tuples).  Slots also provide access abstraction that lets us implement
//   "virtual" tuples to reduce data-copying overhead.
//
//   Routines dealing with the type information for tuples. Currently,
//   the type information for a tuple is an array of FormData_pg_attribute.
//   This information is needed by routines manipulating tuples
//   (getattribute, formtuple, etc.).
//
//
//  EXAMPLE OF HOW TABLE ROUTINES WORK
//   Suppose we have a query such as SELECT emp.name FROM emp and we have
//   a single SeqScan node in the query plan.
//
//   At ExecutorStart()
//   ----------------
//
//   - ExecInitSeqScan() calls ExecInitScanTupleSlot() to construct a
//     TupleTableSlots for the tuples returned by the access method, and
//     ExecInitResultTypeTL() to define the node's return
//     type. ExecAssignScanProjectionInfo() will, if necessary, create
//     another TupleTableSlot for the tuples resulting from performing
//     target list projections.
//
//   During ExecutorRun()
//   ----------------
//   - SeqNext() calls ExecStoreBufferHeapTuple() to place the tuple
//     returned by the access method into the scan tuple slot.
//
//   - ExecSeqScan() (via ExecScan), if necessary, calls ExecProject(),
//     putting the result of the projection in the result tuple slot. If
//     not necessary, it directly returns the slot returned by SeqNext().
//
//   - ExecutePlan() calls the output function.
//
//   The important thing to watch in the executor code is how pointers
//   to the slots containing tuples are passed instead of the tuples
//   themselves.  This facilitates the communication of related information
//   (such as whether or not a tuple should be pfreed, what buffer contains
//   this tuple, the tuple's tuple descriptor, etc).  It also allows us
//   to avoid physically constructing projection tuples in many cases.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/executor/execTuples.c
import { DatumGetHeapTupleHeaderExt, heap_copy_minimal_tuple, heap_copy_tuple_as_datum, heap_copytuple, heap_datum_check, heap_deform_tuple, heap_form_minimal_tuple, heap_form_tuple, heap_free_minimal_tuple, heap_freetuple, heap_getsysattr, heap_tuple_from_minimal_tuple, minimal_tuple_from_heap_tuple } from '../access/common/heaptuple.ts';
import { CreateTemplateTupleDesc, DecrTupleDescRefCount, IncrTupleDescRefCount, TupleDescFinalize, TupleDescInitEntry, TupleDescInitEntryCollation } from '../access/common/tupdesc.ts';
import { toast_flatten_tuple_to_datum } from '../access/heap/heaptoast.ts';
import { TransactionIdIsCurrentTransactionId } from '../access/transam/xact.ts';
import { ExecCleanTargetListLength, ExecTargetListLength } from './execUtils.ts';
import { lappend, list_free } from '../nodes/list.ts';
import { exprCollation, exprType, exprTypmod } from '../nodes/nodeFuncs.ts';
import { IncrBufferRefCount, ReleaseBuffer } from '../storage/buffer/bufmgr.ts';
import { DatumGetEOHP, EOH_flatten_into, EOH_get_flat_size } from '../utils/adt/expandeddatum.ts';
import { namestrcpy } from '../utils/adt/name.ts';
import { cstring_to_text_with_len } from '../utils/adt/varlena.ts';
import { getTypeInputInfo } from '../utils/cache/lsyscache.ts';
import { assign_record_type_typmod, lookup_rowtype_tupdesc } from '../utils/cache/typcache.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { InputFunctionCall, fmgr_info } from '../utils/fmgr/fmgr.ts';
import { CurrentMemoryContext } from '../utils/mmgr/mcxt.ts';
import { HeapTupleData } from '../../include/access/htup.ts';
import { HEAP_HASNULL, HEAP_NATTS_MASK, HeapTupleHeaderData, MINIMAL_TUPLE_OFFSET } from '../../include/access/htup_details.ts';
import { BITMAPLEN, HeapTupleHasNulls, HeapTupleHeaderGetDatumLength, HeapTupleHeaderGetRawXmin, HeapTupleHeaderGetTypMod, HeapTupleHeaderGetTypeId, HeapTupleHeaderIsVersionedDatum } from '../../include/access/htup_details.inline.ts';
import { CompactAttribute } from '../../include/access/tupdesc.ts';
import { TupleDescAttr, TupleDescCompactAttr } from '../../include/access/tupdesc.inline.ts';
import { AttrMissing } from '../../include/access/tupdesc_details.ts';
import { RECORDOID } from '../../include/catalog/pg_type_d.ts';
import { TupOutputState } from '../../include/executor/executor.ts';
import { BufferHeapTupleTableSlot, HeapTupleTableSlot, MinimalTupleTableSlot, TTS_FLAGS_TRANSIENT, TTS_FLAG_EMPTY, TTS_FLAG_FIXED, TTS_FLAG_OBEYS_NOT_NULL_CONSTRAINTS, TTS_FLAG_SHOULDFREE, TupleTableSlot, TupleTableSlotOps, VirtualTupleTableSlot } from '../../include/executor/tuptable.ts';
import { ExecClearTuple, ExecCopySlotHeapTuple, ExecCopySlotMinimalTuple, ExecMaterializeSlot, slot_getallattrs } from '../../include/executor/tuptable.inline.ts';
import { FmgrInfo } from '../../include/fmgr.ts';
import { AttInMetadata } from '../../include/funcapi.ts';
import { CMD_SELECT, T_TupleTableSlot } from '../../include/nodes/nodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length } from '../../include/nodes/pg_list.inline.ts';
import { InvalidBuffer } from '../../include/storage/buf.ts';
import { BufferIsValid } from '../../include/storage/bufmgr.inline.ts';
import { ItemPointerSetInvalid } from '../../include/storage/itemptr.inline.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { Arr, Datum, Mem, Ptr, addrOf, alignDown, alignPtr, allocArr, allocObjs, allocSome, arrAt, copyAs, fillAs, firstOf, memOf, newArray, numbers, offOf, ptrTo, rawOf, setPlain, sizeof, struct, subArr, toInt16, typed } from '../../runtime/c.ts';
import { DatumGetPointer, VARATT_IS_EXTERNAL_EXPANDED, VARSIZE_ANY, align_fetch_then_add, fetch_att_noerr, first_null_attr, populate_isnull_array } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strchr, strlen } from '../../runtime/libc.ts';
import { MemoryContextAlloc, pfree } from '../../runtime/memory.ts';
import { SlotReader } from '../../runtime/reader.ts';
import { deformColumns } from '../../runtime/tuple.ts';
import type { MinimalTupleData } from '../../include/access/htup_details.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { TransactionId } from '../../include/c.ts';
import type { FormData_pg_attribute } from '../../include/catalog/pg_attribute.ts';
import type { EState, PlanState, ScanState } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { TargetEntry } from '../../include/nodes/primnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { Buffer } from '../../include/storage/buf.ts';
import type { DestReceiver } from '../../include/tcop/dest.ts';
import type { ExpandedObjectHeader } from '../../include/utils/expandeddatum.ts';

/** For error reports. */
const $c = 'execTuples.c';

// TupleTableSlotOps implementations.

/** TupleTableSlotOps implementation for VirtualTupleTableSlot. */
export function tts_virtual_init(slot: TupleTableSlot): void {

}

export function tts_virtual_release(slot: TupleTableSlot): void {

}

export function tts_virtual_clear(slot: TupleTableSlot): void {
  if ((slot.tts_flags & 4) !== 0) {
    const vslot: VirtualTupleTableSlot = slot as any as VirtualTupleTableSlot;
    pfree(vslot.data);
    vslot.data = null;
    slot.tts_flags &= ~TTS_FLAG_SHOULDFREE;
  }
  slot.tts_nvalid = 0;
  slot.tts_flags |= TTS_FLAG_EMPTY;
  ItemPointerSetInvalid(slot.tts_tid);
}

/**
 * VirtualTupleTableSlots always have fully populated tts_values and
 * tts_isnull arrays.  So this function should never be called.
 */
export function tts_virtual_getsomeattrs(slot: TupleTableSlot, natts: number): void {
  throw elog(21, $c, 132, 'tts_virtual_getsomeattrs')("getsomeattrs is not required to be called on a virtual tuple table slot");
}

/**
 * VirtualTupleTableSlots never provide system attributes (except those
 * handled generically, such as tableoid).  We generally shouldn't get
 * here, but provide a user-friendly message if we do.
 */
export function tts_virtual_getsysattr(slot: TupleTableSlot, attnum: number, isnull: Arr<boolean>): Datum {
  throw ereport(21, $c, 145, 'tts_virtual_getsysattr')(errcode(1088), errmsg("cannot retrieve a system column in this context"));
  return 0; // silence compiler warnings
}

/**
 * VirtualTupleTableSlots never have storage tuples.  We generally
 * shouldn't get here, but provide a user-friendly message if we do.
 */
export function tts_virtual_is_current_xact_tuple(slot: TupleTableSlot): boolean {
  throw ereport(21, $c, 161, 'tts_virtual_is_current_xact_tuple')(errcode(1088), errmsg("don't have transaction information for this type of tuple"));
  return false; // silence compiler warnings
}

/**
 * To materialize a virtual slot all the datums that aren't passed by value
 * have to be copied into the slot's memory context.  To do so, compute the
 * required size, and allocate enough memory to store all attributes.  That's
 * good for cache hit ratio, but more importantly requires only memory
 * allocation/deallocation.
 */
export function tts_virtual_materialize(slot: TupleTableSlot): void {
  let $tmp: Ptr;
  const vslot: VirtualTupleTableSlot = slot as any as VirtualTupleTableSlot;
  const desc: TupleDescData = slot.tts_tupleDescriptor;
  let sz: number = 0;
  let data$: Mem = null, data = 0;
  // already materialized
  if ((slot.tts_flags & 4) !== 0) {
    return;
  }
  // compute size of memory required
  for (let natt: number = 0; natt < desc.natts; natt++) {
    const att: CompactAttribute = TupleDescCompactAttr(desc, natt);
    let val: Datum = 0;
    if (att.attbyval || slot.tts_isnull[natt]) {
      continue;
    }
    val = slot.tts_values[natt];
    if (att.attlen === -1 && VARATT_IS_EXTERNAL_EXPANDED(DatumGetPointer(val))) {
      // We want to flatten the expanded value so that the materialized
      // slot doesn't depend on it.
      sz = alignDown(sz + (att.attalignby - 1), att.attalignby);
      sz += EOH_get_flat_size(DatumGetEOHP(val));
    } else {
      sz = alignDown(sz + (att.attalignby - 1), att.attalignby);
      sz = att.attlen > 0 ? sz + att.attlen : att.attlen === -1 ? sz + VARSIZE_ANY(DatumGetPointer(val)) : sz + (strlen(DatumGetPointer(val)) + 1);
    }
    if (!(sz <= 0x3fffffff)) {
      throw ereport(21, $c, 215, 'tts_virtual_materialize')(errcode(261), errmsg("tuple is too big"));
    }
  }
  // all data is byval
  if (sz === 0) {
    return;
  }
  // allocate memory
  vslot.data = (data$ = memOf($tmp = MemoryContextAlloc(slot.tts_mcxt, sz)), data = offOf($tmp), $tmp);
  slot.tts_flags |= TTS_FLAG_SHOULDFREE;
  // and copy all attributes into the pre-allocated space
  for (let natt: number = 0; natt < desc.natts; natt++) {
    const att: CompactAttribute = TupleDescCompactAttr(desc, natt);
    let val: Datum = 0;
    if (att.attbyval || slot.tts_isnull[natt]) {
      continue;
    }
    val = slot.tts_values[natt];
    if (att.attlen === -1 && VARATT_IS_EXTERNAL_EXPANDED(DatumGetPointer(val))) {
      let data_length: number = 0;
      // We want to flatten the expanded value so that the materialized
      // slot doesn't depend on it.
      const eoh: ExpandedObjectHeader = DatumGetEOHP(val);
      data$ = memOf($tmp = alignPtr(ptrTo(data$, data), att.attalignby)), data = offOf($tmp);
      data_length = EOH_get_flat_size(eoh);
      EOH_flatten_into(eoh, ptrTo(data$, data), data_length);
      slot.tts_values[natt] = ptrTo(data$, data) ?? 0;
      data += data_length;
    } else {
      let data_length: number = 0;
      data$ = memOf($tmp = alignPtr(ptrTo(data$, data), att.attalignby)), data = offOf($tmp);
      data_length = att.attlen > 0 ? data_length + att.attlen : att.attlen === -1 ? data_length + VARSIZE_ANY(DatumGetPointer(val)) : data_length + (strlen(DatumGetPointer(val)) + 1);
      copyAs(ptrTo(data$, data), "mem", DatumGetPointer(val), "any", data_length);
      slot.tts_values[natt] = ptrTo(data$, data) ?? 0;
      data += data_length;
    }
  }
}

export function tts_virtual_copyslot(dstslot: TupleTableSlot, srcslot: TupleTableSlot): void {
  const srcdesc: TupleDescData = srcslot.tts_tupleDescriptor;
  tts_virtual_clear(dstslot);
  slot_getallattrs(srcslot);
  for (let natt: number = 0; natt < srcdesc.natts; natt++) {
    dstslot.tts_values[natt] = srcslot.tts_values[natt];
    dstslot.tts_isnull[natt] = srcslot.tts_isnull[natt];
  }
  dstslot.tts_nvalid = toInt16(srcdesc.natts);
  dstslot.tts_flags &= ~TTS_FLAG_EMPTY;
  // make sure storage doesn't depend on external memory
  tts_virtual_materialize(dstslot);
}

export function tts_virtual_copy_heap_tuple(slot: TupleTableSlot): HeapTupleData {
  return heap_form_tuple(slot.tts_tupleDescriptor, slot.tts_values, slot.tts_isnull);
}

export function tts_virtual_copy_minimal_tuple(slot: TupleTableSlot, extra: number): MinimalTupleData {
  return heap_form_minimal_tuple(slot.tts_tupleDescriptor, slot.tts_values, slot.tts_isnull, extra);
}

/** TupleTableSlotOps implementation for HeapTupleTableSlot. */
export function tts_heap_init(slot: TupleTableSlot): void {

}

export function tts_heap_release(slot: TupleTableSlot): void {

}

export function tts_heap_clear(slot: TupleTableSlot): void {
  const hslot: HeapTupleTableSlot = slot as any as HeapTupleTableSlot;
  // Free the memory for the heap tuple if it's allowed.
  if ((slot.tts_flags & 4) !== 0) {
    heap_freetuple(hslot.tuple);
    slot.tts_flags &= ~TTS_FLAG_SHOULDFREE;
  }
  slot.tts_nvalid = 0;
  slot.tts_flags |= TTS_FLAG_EMPTY;
  ItemPointerSetInvalid(slot.tts_tid);
  hslot.off = 0;
  hslot.tuple = null;
}

export function tts_heap_getsomeattrs(slot: TupleTableSlot, natts: number): void {
  const hslot: HeapTupleTableSlot = slot as any as HeapTupleTableSlot;
  slot_deform_heap_tuple(slot, hslot.tuple, hslot.off$, natts, false);
}

export function tts_heap_getsysattr(slot: TupleTableSlot, attnum: number, isnull: Arr<boolean>): Datum {
  const hslot: HeapTupleTableSlot = slot as any as HeapTupleTableSlot;
  // In some code paths it's possible to get here with a non-materialized
  // slot, in which case we can't retrieve system columns.
  if (hslot.tuple === null) {
    throw ereport(21, $c, 372, 'tts_heap_getsysattr')(errcode(1088), errmsg("cannot retrieve a system column in this context"));
  }
  return heap_getsysattr(hslot.tuple, attnum, slot.tts_tupleDescriptor, isnull);
}

export function tts_heap_is_current_xact_tuple(slot: TupleTableSlot): boolean {
  const hslot: HeapTupleTableSlot = slot as any as HeapTupleTableSlot;
  let xmin: TransactionId = 0;
  // In some code paths it's possible to get here with a non-materialized
  // slot, in which case we can't check if tuple is created by the current
  // transaction.
  if (hslot.tuple === null) {
    throw ereport(21, $c, 394, 'tts_heap_is_current_xact_tuple')(errcode(1088), errmsg("don't have a storage tuple in this context"));
  }
  xmin = HeapTupleHeaderGetRawXmin(hslot.tuple.t_data);
  return TransactionIdIsCurrentTransactionId(xmin);
}

export function tts_heap_materialize(slot: TupleTableSlot): void {
  const hslot: HeapTupleTableSlot = slot as any as HeapTupleTableSlot;
  let oldContext: MemoryContextData = null;
  // If slot has its tuple already materialized, nothing to do.
  if ((slot.tts_flags & 4) !== 0) {
    return;
  }
  oldContext = MemoryContextSwitchTo(slot.tts_mcxt);
  // Have to deform from scratch, otherwise tts_values[] entries could point
  // into the non-materialized tuple (which might be gone when accessed).
  slot.tts_nvalid = 0;
  hslot.off = 0;
  if (hslot.tuple === null) {
    hslot.tuple = heap_form_tuple(slot.tts_tupleDescriptor, slot.tts_values, slot.tts_isnull);
  } else {
    // The tuple contained in this slot is not allocated in the memory
    // context of the given slot (else it would have TTS_FLAG_SHOULDFREE
    // set).  Copy the tuple into the given slot's memory context.
    hslot.tuple = heap_copytuple(hslot.tuple);
  }
  slot.tts_flags |= TTS_FLAG_SHOULDFREE;
  MemoryContextSwitchTo(oldContext);
}

export function tts_heap_copyslot(dstslot: TupleTableSlot, srcslot: TupleTableSlot): void {
  let tuple: HeapTupleData = null;
  let oldcontext: MemoryContextData = null;
  oldcontext = MemoryContextSwitchTo(dstslot.tts_mcxt);
  tuple = ExecCopySlotHeapTuple(srcslot);
  MemoryContextSwitchTo(oldcontext);
  ExecStoreHeapTuple(tuple, dstslot, true);
}

export function tts_heap_get_heap_tuple(slot: TupleTableSlot): HeapTupleData {
  const hslot: HeapTupleTableSlot = slot as any as HeapTupleTableSlot;
  if (hslot.tuple === null) {
    tts_heap_materialize(slot);
  }
  return hslot.tuple;
}

export function tts_heap_copy_heap_tuple(slot: TupleTableSlot): HeapTupleData {
  const hslot: HeapTupleTableSlot = slot as any as HeapTupleTableSlot;
  if (hslot.tuple === null) {
    tts_heap_materialize(slot);
  }
  return heap_copytuple(hslot.tuple);
}

export function tts_heap_copy_minimal_tuple(slot: TupleTableSlot, extra: number): MinimalTupleData {
  const hslot: HeapTupleTableSlot = slot as any as HeapTupleTableSlot;
  if (hslot.tuple === null) {
    tts_heap_materialize(slot);
  }
  return minimal_tuple_from_heap_tuple(hslot.tuple, extra);
}

export function tts_heap_store_tuple(slot: TupleTableSlot, tuple: HeapTupleData, shouldFree: boolean): void {
  const hslot: HeapTupleTableSlot = slot as any as HeapTupleTableSlot;
  // The tuple later will likely get deformed and/or copied. Validate a
  // versioned datum once when it enters the slot, rather than having to
  // check on every copy and each incremental deformation.
  if (HeapTupleHeaderIsVersionedDatum(tuple.t_data)) {
    heap_datum_check(tuple.t_data, slot.tts_tupleDescriptor);
  }
  tts_heap_clear(slot);
  slot.tts_nvalid = 0;
  hslot.tuple = tuple;
  hslot.off = 0;
  slot.tts_flags &= -7;
  setPlain(slot.tts_tid, tuple.t_self, 6);
  if (shouldFree) {
    slot.tts_flags |= TTS_FLAG_SHOULDFREE;
  }
}

/** TupleTableSlotOps implementation for MinimalTupleTableSlot. */
export function tts_minimal_init(slot: TupleTableSlot): void {
  const mslot: MinimalTupleTableSlot = slot as any as MinimalTupleTableSlot;
  // Initialize the heap tuple pointer to access attributes of the minimal
  // tuple contained in the slot as if it's a heap tuple.
  mslot.tuple = mslot.minhdr;
}

export function tts_minimal_release(slot: TupleTableSlot): void {

}

export function tts_minimal_clear(slot: TupleTableSlot): void {
  const mslot: MinimalTupleTableSlot = slot as any as MinimalTupleTableSlot;
  if ((slot.tts_flags & 4) !== 0) {
    heap_free_minimal_tuple(mslot.mintuple);
    slot.tts_flags &= ~TTS_FLAG_SHOULDFREE;
  }
  slot.tts_nvalid = 0;
  slot.tts_flags |= TTS_FLAG_EMPTY;
  ItemPointerSetInvalid(slot.tts_tid);
  mslot.off = 0;
  mslot.mintuple = null;
}

export function tts_minimal_getsomeattrs(slot: TupleTableSlot, natts: number): void {
  const mslot: MinimalTupleTableSlot = slot as any as MinimalTupleTableSlot;
  slot_deform_heap_tuple(slot, mslot.tuple, mslot.off$, natts, true);
}

/**
 * MinimalTupleTableSlots never provide system attributes. We generally
 * shouldn't get here, but provide a user-friendly message if we do.
 */
export function tts_minimal_getsysattr(slot: TupleTableSlot, attnum: number, isnull: Arr<boolean>): Datum {
  throw ereport(21, $c, 575, 'tts_minimal_getsysattr')(errcode(1088), errmsg("cannot retrieve a system column in this context"));
  return 0; // silence compiler warnings
}

/**
 * Within MinimalTuple abstraction transaction information is unavailable.
 * We generally shouldn't get here, but provide a user-friendly message if
 * we do.
 */
export function tts_minimal_is_current_xact_tuple(slot: TupleTableSlot): boolean {
  throw ereport(21, $c, 592, 'tts_minimal_is_current_xact_tuple')(errcode(1088), errmsg("don't have transaction information for this type of tuple"));
  return false; // silence compiler warnings
}

export function tts_minimal_materialize(slot: TupleTableSlot): void {
  const mslot: MinimalTupleTableSlot = slot as any as MinimalTupleTableSlot;
  let oldContext: MemoryContextData = null;
  // If slot has its tuple already materialized, nothing to do.
  if ((slot.tts_flags & 4) !== 0) {
    return;
  }
  oldContext = MemoryContextSwitchTo(slot.tts_mcxt);
  // Have to deform from scratch, otherwise tts_values[] entries could point
  // into the non-materialized tuple (which might be gone when accessed).
  slot.tts_nvalid = 0;
  mslot.off = 0;
  if (mslot.mintuple === null) {
    mslot.mintuple = heap_form_minimal_tuple(slot.tts_tupleDescriptor, slot.tts_values, slot.tts_isnull, 0);
  } else {
    // The minimal tuple contained in this slot is not allocated in the
    // memory context of the given slot (else it would have
    // TTS_FLAG_SHOULDFREE set).  Copy the minimal tuple into the given
    // slot's memory context.
    mslot.mintuple = heap_copy_minimal_tuple(mslot.mintuple, 0);
  }
  slot.tts_flags |= TTS_FLAG_SHOULDFREE;
  mslot.minhdr.t_len = mslot.mintuple.t_len + MINIMAL_TUPLE_OFFSET >>> 0;
  mslot.minhdr.t_data = HeapTupleHeaderData.from(mslot.mintuple, -MINIMAL_TUPLE_OFFSET);
  MemoryContextSwitchTo(oldContext);
}

export function tts_minimal_copyslot(dstslot: TupleTableSlot, srcslot: TupleTableSlot): void {
  let oldcontext: MemoryContextData = null;
  let mintuple: MinimalTupleData = null;
  oldcontext = MemoryContextSwitchTo(dstslot.tts_mcxt);
  mintuple = ExecCopySlotMinimalTuple(srcslot);
  MemoryContextSwitchTo(oldcontext);
  ExecStoreMinimalTuple(mintuple, dstslot, true);
}

export function tts_minimal_get_minimal_tuple(slot: TupleTableSlot): MinimalTupleData {
  const mslot: MinimalTupleTableSlot = slot as any as MinimalTupleTableSlot;
  if (mslot.mintuple === null) {
    tts_minimal_materialize(slot);
  }
  return mslot.mintuple;
}

export function tts_minimal_copy_heap_tuple(slot: TupleTableSlot): HeapTupleData {
  const mslot: MinimalTupleTableSlot = slot as any as MinimalTupleTableSlot;
  if (mslot.mintuple === null) {
    tts_minimal_materialize(slot);
  }
  return heap_tuple_from_minimal_tuple(mslot.mintuple);
}

export function tts_minimal_copy_minimal_tuple(slot: TupleTableSlot, extra: number): MinimalTupleData {
  const mslot: MinimalTupleTableSlot = slot as any as MinimalTupleTableSlot;
  if (mslot.mintuple === null) {
    tts_minimal_materialize(slot);
  }
  return heap_copy_minimal_tuple(mslot.mintuple, extra);
}

export function tts_minimal_store_tuple(slot: TupleTableSlot, mtup: MinimalTupleData, shouldFree: boolean): void {
  const mslot: MinimalTupleTableSlot = slot as any as MinimalTupleTableSlot;
  tts_minimal_clear(slot);
  slot.tts_flags &= ~TTS_FLAG_EMPTY;
  slot.tts_nvalid = 0;
  mslot.off = 0;
  mslot.mintuple = mtup;
  mslot.minhdr.t_len = mtup.t_len + MINIMAL_TUPLE_OFFSET >>> 0;
  mslot.minhdr.t_data = HeapTupleHeaderData.from(mtup, -MINIMAL_TUPLE_OFFSET);
  // no need to set t_self or t_tableOid since we won't allow access
  if (shouldFree) {
    slot.tts_flags |= TTS_FLAG_SHOULDFREE;
  }
}

/** TupleTableSlotOps implementation for BufferHeapTupleTableSlot. */
export function tts_buffer_heap_init(slot: TupleTableSlot): void {

}

export function tts_buffer_heap_release(slot: TupleTableSlot): void {

}

export function tts_buffer_heap_clear(slot: TupleTableSlot): void {
  const bslot: BufferHeapTupleTableSlot = slot as any as BufferHeapTupleTableSlot;
  // Free the memory for heap tuple if allowed. A tuple coming from buffer
  // can never be freed. But we may have materialized a tuple from buffer.
  // Such a tuple can be freed.
  if ((slot.tts_flags & 4) !== 0) {
    // We should have unpinned the buffer while materializing the tuple.
    heap_freetuple(bslot.tuple);
    slot.tts_flags &= ~TTS_FLAG_SHOULDFREE;
  }
  if (BufferIsValid(bslot.buffer)) {
    ReleaseBuffer(bslot.buffer);
  }
  slot.tts_nvalid = 0;
  slot.tts_flags |= TTS_FLAG_EMPTY;
  ItemPointerSetInvalid(slot.tts_tid);
  bslot.tuple = null;
  bslot.off = 0;
  bslot.buffer = InvalidBuffer;
}

export function tts_buffer_heap_getsomeattrs(slot: TupleTableSlot, natts: number): void {
  const bslot: BufferHeapTupleTableSlot = slot as any as BufferHeapTupleTableSlot;
  slot_deform_heap_tuple(slot, bslot.tuple, bslot.off$, natts, false);
}

export function tts_buffer_heap_getsysattr(slot: TupleTableSlot, attnum: number, isnull: Arr<boolean>): Datum {
  const bslot: BufferHeapTupleTableSlot = slot as any as BufferHeapTupleTableSlot;
  // In some code paths it's possible to get here with a non-materialized
  // slot, in which case we can't retrieve system columns.
  if (bslot.tuple === null) {
    throw ereport(21, $c, 785, 'tts_buffer_heap_getsysattr')(errcode(1088), errmsg("cannot retrieve a system column in this context"));
  }
  return heap_getsysattr(bslot.tuple, attnum, slot.tts_tupleDescriptor, isnull);
}

export function tts_buffer_is_current_xact_tuple(slot: TupleTableSlot): boolean {
  const bslot: BufferHeapTupleTableSlot = slot as any as BufferHeapTupleTableSlot;
  let xmin: TransactionId = 0;
  // In some code paths it's possible to get here with a non-materialized
  // slot, in which case we can't check if tuple is created by the current
  // transaction.
  if (bslot.tuple === null) {
    throw ereport(21, $c, 807, 'tts_buffer_is_current_xact_tuple')(errcode(1088), errmsg("don't have a storage tuple in this context"));
  }
  xmin = HeapTupleHeaderGetRawXmin(bslot.tuple.t_data);
  return TransactionIdIsCurrentTransactionId(xmin);
}

export function tts_buffer_heap_materialize(slot: TupleTableSlot): void {
  const bslot: BufferHeapTupleTableSlot = slot as any as BufferHeapTupleTableSlot;
  let oldContext: MemoryContextData = null;
  // If slot has its tuple already materialized, nothing to do.
  if ((slot.tts_flags & 4) !== 0) {
    return;
  }
  oldContext = MemoryContextSwitchTo(slot.tts_mcxt);
  // Have to deform from scratch, otherwise tts_values[] entries could point
  // into the non-materialized tuple (which might be gone when accessed).
  bslot.off = 0;
  slot.tts_nvalid = 0;
  if (bslot.tuple === null) {
    // Normally BufferHeapTupleTableSlot should have a tuple + buffer
    // associated with it, unless it's materialized (which would've
    // returned above). But when it's useful to allow storing virtual
    // tuples in a buffer slot, which then also needs to be
    // materializable.
    bslot.tuple = heap_form_tuple(slot.tts_tupleDescriptor, slot.tts_values, slot.tts_isnull);
  } else {
    bslot.tuple = heap_copytuple(bslot.tuple);
    // A heap tuple stored in a BufferHeapTupleTableSlot should have a
    // buffer associated with it, unless it's materialized or virtual.
    if (BufferIsValid(bslot.buffer)) {
      ReleaseBuffer(bslot.buffer);
    }
    bslot.buffer = InvalidBuffer;
  }
  // We don't set TTS_FLAG_SHOULDFREE until after releasing the buffer, if
  // any.  This avoids having a transient state that would fall foul of our
  // assertions that a slot with TTS_FLAG_SHOULDFREE doesn't own a buffer.
  // In the unlikely event that ReleaseBuffer() above errors out, we'd
  // effectively leak the copied tuple, but that seems fairly harmless.
  slot.tts_flags |= TTS_FLAG_SHOULDFREE;
  MemoryContextSwitchTo(oldContext);
}

export function tts_buffer_heap_copyslot(dstslot: TupleTableSlot, srcslot: TupleTableSlot): void {
  const bsrcslot: BufferHeapTupleTableSlot = srcslot as any as BufferHeapTupleTableSlot;
  const bdstslot: BufferHeapTupleTableSlot = dstslot as any as BufferHeapTupleTableSlot;
  // ---
  // If the source slot is of a different kind, or is a buffer slot that has
  // been materialized / is virtual, make a new copy of the tuple. Otherwise
  // make a new reference to the in-buffer tuple.
  //
  // There's no need to call heap_datum_check() here:
  //
  // - If the source is a buffer slot with a tuple in a buffer, the table
  //   locking protects (and the tuple is not marked as versioned)
  //
  // - If the source is a buffer slot with an allocated tuple or a heap slot,
  //   the tuple was checked when stored into the slot
  //
  // - If the source is a virtual slot, the heap tuple acquired below was
  //   just formed and thus will match the source slot's descriptor
  //
  // - Minimal slots do not carry composite tuples
  //
  // In all cases the planner / executor startup needs to have made sure the
  // slot's descriptors are compatible. It might make sense to verify that,
  // but that'd need to be done regardless of the tuple being a composite
  // tuple or a row tuple.
  // ---
  if (dstslot.tts_ops !== srcslot.tts_ops || (srcslot.tts_flags & 4) !== 0 || bsrcslot.tuple === null) {
    let oldContext: MemoryContextData = null;
    ExecClearTuple(dstslot);
    dstslot.tts_flags &= ~TTS_FLAG_EMPTY;
    oldContext = MemoryContextSwitchTo(dstslot.tts_mcxt);
    bdstslot.tuple = ExecCopySlotHeapTuple(srcslot);
    dstslot.tts_flags |= TTS_FLAG_SHOULDFREE;
    MemoryContextSwitchTo(oldContext);
  } else {
    tts_buffer_heap_store_tuple(dstslot, bsrcslot.tuple, bsrcslot.buffer, false);
    // The HeapTupleData portion of the source tuple might be shorter
    // lived than the destination slot. Therefore copy the HeapTuple into
    // our slot's tupdata, which is guaranteed to live long enough (but
    // will still point into the buffer).
    bdstslot.tupdata.$set(bdstslot.tuple);
    bdstslot.tuple = bdstslot.tupdata;
  }
}

export function tts_buffer_heap_get_heap_tuple(slot: TupleTableSlot): HeapTupleData {
  const bslot: BufferHeapTupleTableSlot = slot as any as BufferHeapTupleTableSlot;
  if (bslot.tuple === null) {
    tts_buffer_heap_materialize(slot);
  }
  return bslot.tuple;
}

export function tts_buffer_heap_copy_heap_tuple(slot: TupleTableSlot): HeapTupleData {
  const bslot: BufferHeapTupleTableSlot = slot as any as BufferHeapTupleTableSlot;
  if (bslot.tuple === null) {
    tts_buffer_heap_materialize(slot);
  }
  return heap_copytuple(bslot.tuple);
}

export function tts_buffer_heap_copy_minimal_tuple(slot: TupleTableSlot, extra: number): MinimalTupleData {
  const bslot: BufferHeapTupleTableSlot = slot as any as BufferHeapTupleTableSlot;
  if (bslot.tuple === null) {
    tts_buffer_heap_materialize(slot);
  }
  return minimal_tuple_from_heap_tuple(bslot.tuple, extra);
}

export function tts_buffer_heap_store_tuple(slot: TupleTableSlot, tuple: HeapTupleData, buffer: Buffer, transfer_pin: boolean): void {
  const bslot: BufferHeapTupleTableSlot = slot as any as BufferHeapTupleTableSlot;
  // NB: We don't check the tuple version here, as this is an on-disk tuple
  // that is protected otherwise (and will not be marked as versioned).
  if ((slot.tts_flags & 4) !== 0) {
    // materialized slot shouldn't have a buffer to release
    heap_freetuple(bslot.tuple);
    slot.tts_flags &= ~TTS_FLAG_SHOULDFREE;
  }
  slot.tts_flags &= ~TTS_FLAG_EMPTY;
  slot.tts_nvalid = 0;
  bslot.tuple = tuple;
  bslot.off = 0;
  setPlain(slot.tts_tid, tuple.t_self, 6);
  // If tuple is on a disk page, keep the page pinned as long as we hold a
  // pointer into it.  We assume the caller already has such a pin.  If
  // transfer_pin is true, we'll transfer that pin to this slot, if not
  // we'll pin it again ourselves.
  //
  // This is coded to optimize the case where the slot previously held a
  // tuple on the same disk page: in that case releasing and re-acquiring
  // the pin is a waste of cycles.  This is a common situation during
  // seqscans, so it's worth troubling over.
  if (bslot.buffer !== buffer) {
    if (BufferIsValid(bslot.buffer)) {
      ReleaseBuffer(bslot.buffer);
    }
    bslot.buffer = buffer;
    if (!transfer_pin && BufferIsValid(buffer)) {
      IncrBufferRefCount(buffer);
    }
  } else if (transfer_pin && BufferIsValid(buffer)) {
    // In transfer_pin mode the caller won't know about the same-page
    // optimization, so we gotta release its pin.
    ReleaseBuffer(buffer);
  }
}

/**
 * slot_deform_heap_tuple
 *   Given a TupleTableSlot, extract data from the slot's physical tuple
 *   into its Datum/isnull arrays.  Data is extracted up through the
 *   reqnatts'th column.  If there are insufficient attributes in the given
 *   tuple, then slot_getmissingattrs() is called to populate the
 *   remainder.  If reqnatts is above the number of attributes in the
 *   slot's TupleDesc, an error is raised.
 *
 *   This is essentially an incremental version of heap_deform_tuple:
 *   on each call we extract attributes up to the one needed, without
 *   re-computing information about previously extracted attributes.
 *   slot->tts_nvalid is the number of attributes already extracted.
 *
 * This is marked as always inline, so the different offp for different types
 * of slots gets optimized away.
 *
 * support_cstring should be passed as a const to allow the compiler only
 * emit code during inlining for cstring deforming when it's required.
 * cstrings can exist in MinimalTuples, but not in HeapTuples.
 */
export function slot_deform_heap_tuple(slot: TupleTableSlot, tuple: HeapTupleData, offp: Arr<number>, reqnatts: number, support_cstring: boolean): void {
  const tup = tuple.t_data, m = tup.$m, dv = m.dv, values = slot.tts_values, isnull = slot.tts_isnull, attrs = slot.tts_tupleDescriptor.compact_attrs;
  const has = dv.getUint16(tup.$o + 18, true) & HEAP_NATTS_MASK;
  // these need no look at the bitmap or at the number of columns in the tuple
  const sure = reqnatts < slot.tts_first_nonguaranteed ? reqnatts : slot.tts_first_nonguaranteed;
  let natts = reqnatts, tp = tup.$o + 24, attnum = slot.tts_nvalid;
  let firstNull: number;
  const nulls = (dv.getUint16(tup.$o + 20, true) & HEAP_HASNULL) !== 0;
  if (nulls) tp = tup.$o + ((23 + ((has + 7) >> 3) + 7) & ~7);
  const reader = attnum === 0 ? (slot.first$ ??= new SlotReader()) : (slot.rest$ ??= new SlotReader());
  if (reader.attrs === attrs && reader.from === attnum && reader.to === reqnatts && has >= reqnatts) {
    const read = nulls && reqnatts > sure ? reader.nulls : reader.plain;
    if (read !== null) {
      slot.tts_nvalid = reqnatts;
      offp[0] = read(m, tp, attnum === 0 ? 0 : offp[0], values, isnull, tup.$o + 23);
      return;
    }
  }
  reader.count(attrs, attnum, reqnatts);
  if (nulls) {
    natts = has < reqnatts ? has : reqnatts;
    firstNull = natts;
    if (natts > sure) {
      // Find the first NULL, and fill isnull for all of the columns that are read
      const bp: Ptr = tup.t_bits;
      firstNull = first_null_attr(bp, natts);
      populate_isnull_array(bp, natts, isnull);
    }
  } else {
    // the number of columns only matters when some may be missing
    if (reqnatts > sure && has < reqnatts) {
      natts = has;
    }
    firstNull = natts;
  }
  slot.tts_nvalid = reqnatts;
  // go on where the last call stopped
  let off = attnum === 0 ? 0 : offp[0];
  if (attnum < firstNull) {
    off = deformColumns(m, tp, attrs, values, isnull, attnum, firstNull, off);
    attnum = firstNull;
  }
  for (; attnum < natts; attnum++) {
    if (isnull[attnum]) {
      values[attnum] = 0;
    } else {
      off = deformColumns(m, tp, attrs, values, isnull, attnum, attnum + 1, off);
    }
  }
  offp[0] = off;
  // Fetch any missing attrs and fill in the rest
  if (attnum < reqnatts) {
    slot_getmissingattrs(slot, has, reqnatts);
  }
}

export const TTSOpsVirtual: TupleTableSlotOps = struct(TupleTableSlotOps, { base_slot_size: sizeof(VirtualTupleTableSlot), init: tts_virtual_init, release: tts_virtual_release, clear: tts_virtual_clear, getsomeattrs: tts_virtual_getsomeattrs, getsysattr: tts_virtual_getsysattr, is_current_xact_tuple: tts_virtual_is_current_xact_tuple, materialize: tts_virtual_materialize, copyslot: tts_virtual_copyslot, get_heap_tuple: null, get_minimal_tuple: null, copy_heap_tuple: tts_virtual_copy_heap_tuple, copy_minimal_tuple: tts_virtual_copy_minimal_tuple });

// A virtual tuple table slot can not "own" a heap tuple or a minimal
// tuple.
export const TTSOpsHeapTuple: TupleTableSlotOps = struct(TupleTableSlotOps, { base_slot_size: sizeof(HeapTupleTableSlot), init: tts_heap_init, release: tts_heap_release, clear: tts_heap_clear, getsomeattrs: tts_heap_getsomeattrs, getsysattr: tts_heap_getsysattr, is_current_xact_tuple: tts_heap_is_current_xact_tuple, materialize: tts_heap_materialize, copyslot: tts_heap_copyslot, get_heap_tuple: tts_heap_get_heap_tuple, get_minimal_tuple: null, copy_heap_tuple: tts_heap_copy_heap_tuple, copy_minimal_tuple: tts_heap_copy_minimal_tuple });

// A heap tuple table slot can not "own" a minimal tuple.
export const TTSOpsMinimalTuple: TupleTableSlotOps = struct(TupleTableSlotOps, { base_slot_size: sizeof(MinimalTupleTableSlot), init: tts_minimal_init, release: tts_minimal_release, clear: tts_minimal_clear, getsomeattrs: tts_minimal_getsomeattrs, getsysattr: tts_minimal_getsysattr, is_current_xact_tuple: tts_minimal_is_current_xact_tuple, materialize: tts_minimal_materialize, copyslot: tts_minimal_copyslot, get_heap_tuple: null, get_minimal_tuple: tts_minimal_get_minimal_tuple, copy_heap_tuple: tts_minimal_copy_heap_tuple, copy_minimal_tuple: tts_minimal_copy_minimal_tuple });

// A minimal tuple table slot can not "own" a heap tuple.
export const TTSOpsBufferHeapTuple: TupleTableSlotOps = struct(TupleTableSlotOps, { base_slot_size: sizeof(BufferHeapTupleTableSlot), init: tts_buffer_heap_init, release: tts_buffer_heap_release, clear: tts_buffer_heap_clear, getsomeattrs: tts_buffer_heap_getsomeattrs, getsysattr: tts_buffer_heap_getsysattr, is_current_xact_tuple: tts_buffer_is_current_xact_tuple, materialize: tts_buffer_heap_materialize, copyslot: tts_buffer_heap_copyslot, get_heap_tuple: tts_buffer_heap_get_heap_tuple, get_minimal_tuple: null, copy_heap_tuple: tts_buffer_heap_copy_heap_tuple, copy_minimal_tuple: tts_buffer_heap_copy_minimal_tuple });

// A buffer heap tuple table slot can not "own" a minimal tuple.

// tuple table create/delete functions

/**
 *   MakeTupleTableSlot
 *
 *   Basic routine to make an empty TupleTableSlot of given
 *   TupleTableSlotType. If tupleDesc is specified the slot's descriptor is
 *   fixed for its lifetime, gaining some efficiency. If that's
 *   undesirable, pass NULL.  'flags' allows any of non-TTS_FLAGS_TRANSIENT
 *   flags to be set in tts_flags.
 */
export function MakeTupleTableSlot(tupleDesc: TupleDescData, tts_ops: TupleTableSlotOps, flags: number): TupleTableSlot {
  let slot: TupleTableSlot = null;
  // Ensure callers don't have any way to set transient flags permanently
  flags &= ~TTS_FLAGS_TRANSIENT;
  slot = tts_ops === TTSOpsVirtual ? new VirtualTupleTableSlot() : tts_ops === TTSOpsHeapTuple ? new HeapTupleTableSlot() : tts_ops === TTSOpsMinimalTuple ? new MinimalTupleTableSlot() : new BufferHeapTupleTableSlot();
  // const for optimization purposes, OK to modify at allocation time
  slot.tts_ops$[0] = tts_ops;
  slot.type = T_TupleTableSlot;
  slot.tts_flags = (TTS_FLAG_EMPTY | flags) & 0xffff;
  if (tupleDesc !== null) {
    slot.tts_flags |= TTS_FLAG_FIXED;
  }
  slot.tts_tupleDescriptor = tupleDesc;
  slot.tts_mcxt = CurrentMemoryContext;
  slot.tts_nvalid = 0;
  if (tupleDesc !== null) {
    slot.tts_values = newArray<Datum>(tupleDesc.natts, 0);
    slot.tts_isnull = newArray(tupleDesc.natts, false);
    if (tupleDesc.tdrefcount >= 0) {
      IncrTupleDescRefCount(tupleDesc);
    }
    // Precalculate the maximum guaranteed attribute that has to exist in
    // every tuple which gets deformed into this slot.  When the
    // TTS_FLAG_OBEYS_NOT_NULL_CONSTRAINTS flag is enabled, we simply take
    // the pre-calculated value from the tupleDesc, otherwise the
    // optimization is disabled, and we set the value to 0.
    if ((flags & TTS_FLAG_OBEYS_NOT_NULL_CONSTRAINTS) !== 0) {
      slot.tts_first_nonguaranteed = tupleDesc.firstNonGuaranteedAttr;
    } else {
      slot.tts_first_nonguaranteed = 0;
    }
  }
  // And allow slot type specific initialization.
  slot.tts_ops.init(slot);
  return slot;
}

/**
 *   ExecAllocTableSlot
 *
 *   Create a tuple table slot within a tuple table (which is just a List).
 */
export function ExecAllocTableSlot(tupleTable: Arr<List>, desc: TupleDescData, tts_ops: TupleTableSlotOps, flags: number): TupleTableSlot {
  const slot: TupleTableSlot = MakeTupleTableSlot(desc, tts_ops, flags);
  tupleTable[0] = lappend(tupleTable[0], slot);
  return slot;
}

/**
 *   ExecResetTupleTable
 *
 *   This releases any resources (buffer pins, tupdesc refcounts)
 *   held by the tuple table, and optionally releases the memory
 *   occupied by the tuple table data structure.
 *   It is expected that this routine be called by ExecEndPlan().
 */
export function ExecResetTupleTable(tupleTable: List, shouldFree: boolean): void {
  let lc: ListCell = null;
  for (let lc__state = { l: tupleTable, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const slot: TupleTableSlot = lc.ptr_value;
    // Always release resources and reset the slot to empty
    ExecClearTuple(slot);
    slot.tts_ops.release(slot);
    if (slot.tts_tupleDescriptor) {
      if (slot.tts_tupleDescriptor.tdrefcount >= 0) {
        DecrTupleDescRefCount(slot.tts_tupleDescriptor);
      }
      slot.tts_tupleDescriptor = null;
    }
    // If shouldFree, release memory occupied by the slot itself
    if (shouldFree) {
      if (!((slot.tts_flags & 16) !== 0)) {
        if (slot.tts_values) {
          pfree(slot.tts_values);
        }
        if (slot.tts_isnull) {
          pfree(typed(slot.tts_isnull, "bool"));
        }
      }
      pfree(slot);
    }
  }
  // If shouldFree, release the list structure
  if (shouldFree) {
    list_free(tupleTable);
  }
}

/**
 *   MakeSingleTupleTableSlot
 *
 *   This is a convenience routine for operations that need a standalone
 *   TupleTableSlot not gotten from the main executor tuple table.  It makes
 *   a single slot of given TupleTableSlotType and initializes it to use the
 *   given tuple descriptor.
 */
export function MakeSingleTupleTableSlot(tupdesc: TupleDescData, tts_ops: TupleTableSlotOps): TupleTableSlot {
  const slot: TupleTableSlot = MakeTupleTableSlot(tupdesc, tts_ops, 0);
  return slot;
}

/**
 *   ExecDropSingleTupleTableSlot
 *
 *   Release a TupleTableSlot made with MakeSingleTupleTableSlot.
 *   DON'T use this on a slot that's part of a tuple table list!
 */
export function ExecDropSingleTupleTableSlot(slot: TupleTableSlot): void {
  // This should match ExecResetTupleTable's processing of one slot
  ExecClearTuple(slot);
  slot.tts_ops.release(slot);
  if (slot.tts_tupleDescriptor) {
    if (slot.tts_tupleDescriptor.tdrefcount >= 0) {
      DecrTupleDescRefCount(slot.tts_tupleDescriptor);
    }
  }
  if (!((slot.tts_flags & 16) !== 0)) {
    if (slot.tts_values) {
      pfree(slot.tts_values);
    }
    if (slot.tts_isnull) {
      pfree(typed(slot.tts_isnull, "bool"));
    }
  }
  pfree(slot);
}

// tuple table slot accessor functions

/**
 *   ExecSetSlotDescriptor
 *
 *   This function is used to set the tuple descriptor associated
 *   with the slot's tuple.  The passed descriptor must have lifespan
 *   at least equal to the slot's.  If it is a reference-counted descriptor
 *   then the reference count is incremented for as long as the slot holds
 *   a reference.
 */
export function ExecSetSlotDescriptor(slot: TupleTableSlot, tupdesc: TupleDescData): void {
  // For safety, make sure slot is empty before changing it
  ExecClearTuple(slot);
  // Release any old descriptor.  Also release old Datum/isnull arrays if
  // present (we don't bother to check if they could be re-used).
  if (slot.tts_tupleDescriptor) {
    if (slot.tts_tupleDescriptor.tdrefcount >= 0) {
      DecrTupleDescRefCount(slot.tts_tupleDescriptor);
    }
  }
  if (slot.tts_values) {
    pfree(slot.tts_values);
  }
  if (slot.tts_isnull) {
    pfree(typed(slot.tts_isnull, "bool"));
  }
  // Install the new descriptor; if it's refcounted, bump its refcount.
  slot.tts_tupleDescriptor = tupdesc;
  if (tupdesc.tdrefcount >= 0) {
    IncrTupleDescRefCount(tupdesc);
  }
  // Allocate Datum/isnull arrays of the appropriate size.  These must have
  // the same lifetime as the slot, so allocate in the slot's own context.
  slot.tts_values = newArray<Datum>(tupdesc.natts, 0);
  // We round the size of tts_isnull up to the next highest multiple of 8.
  // This is needed as populate_isnull_array() operates on 8 elements at a
  // time when converting a tuple's NULL bitmap into a boolean array.
  slot.tts_isnull = allocArr("bool", alignDown(tupdesc.natts * 1 + 7, 8));
}

/**
 *   ExecStoreHeapTuple
 *
 *   This function is used to store an on-the-fly physical tuple into a specified
 *   slot in the tuple table.
 *
 *   tuple:  tuple to store
 *   slot:  TTSOpsHeapTuple type slot to store it in
 *   shouldFree: true if ExecClearTuple should pfree() the tuple
 *         when done with it
 *
 * shouldFree is normally set 'true' for tuples constructed on-the-fly.  But it
 * can be 'false' when the referenced tuple is held in a tuple table slot
 * belonging to a lower-level executor Proc node.  In this case the lower-level
 * slot retains ownership and responsibility for eventually releasing the
 * tuple.  When this method is used, we must be certain that the upper-level
 * Proc node will lose interest in the tuple sooner than the lower-level one
 * does!  If you're not certain, copy the lower-level tuple with heap_copytuple
 * and let the upper-level table slot assume ownership of the copy!
 *
 * Return value is just the passed-in slot pointer.
 *
 * If the target slot is not guaranteed to be TTSOpsHeapTuple type slot, use
 * the, more expensive, ExecForceStoreHeapTuple().
 */
export function ExecStoreHeapTuple(tuple: HeapTupleData, slot: TupleTableSlot, shouldFree: boolean): TupleTableSlot {
  // sanity checks
  if (slot.tts_ops !== TTSOpsHeapTuple) {
    throw elog(21, $c, 1683, 'ExecStoreHeapTuple')("trying to store a heap tuple into wrong type of slot");
  }
  tts_heap_store_tuple(slot, tuple, shouldFree);
  slot.tts_tableOid = tuple.t_tableOid;
  return slot;
}

/**
 *   ExecStoreBufferHeapTuple
 *
 *   This function is used to store an on-disk physical tuple from a buffer
 *   into a specified slot in the tuple table.
 *
 *   tuple:  tuple to store
 *   slot:  TTSOpsBufferHeapTuple type slot to store it in
 *   buffer: disk buffer if tuple is in a disk page, else InvalidBuffer
 *
 * The tuple table code acquires a pin on the buffer which is held until the
 * slot is cleared, so that the tuple won't go away on us.
 *
 * Return value is just the passed-in slot pointer.
 *
 * If the target slot is not guaranteed to be TTSOpsBufferHeapTuple type slot,
 * use the, more expensive, ExecForceStoreHeapTuple().
 */
export function ExecStoreBufferHeapTuple(tuple: HeapTupleData, slot: TupleTableSlot, buffer: Buffer): TupleTableSlot {
  // sanity checks
  if (slot.tts_ops !== TTSOpsBufferHeapTuple) {
    throw elog(21, $c, 1724, 'ExecStoreBufferHeapTuple')("trying to store an on-disk heap tuple into wrong type of slot");
  }
  tts_buffer_heap_store_tuple(slot, tuple, buffer, false);
  slot.tts_tableOid = tuple.t_tableOid;
  return slot;
}

/**
 * Like ExecStoreBufferHeapTuple, but transfer an existing pin from the caller
 * to the slot, i.e. the caller doesn't need to, and may not, release the pin.
 */
export function ExecStorePinnedBufferHeapTuple(tuple: HeapTupleData, slot: TupleTableSlot, buffer: Buffer): TupleTableSlot {
  // sanity checks
  if (slot.tts_ops !== TTSOpsBufferHeapTuple) {
    throw elog(21, $c, 1750, 'ExecStorePinnedBufferHeapTuple')("trying to store an on-disk heap tuple into wrong type of slot");
  }
  tts_buffer_heap_store_tuple(slot, tuple, buffer, true);
  slot.tts_tableOid = tuple.t_tableOid;
  return slot;
}

/**
 * Store a minimal tuple into TTSOpsMinimalTuple type slot.
 *
 * If the target slot is not guaranteed to be TTSOpsMinimalTuple type slot,
 * use the, more expensive, ExecForceStoreMinimalTuple().
 */
export function ExecStoreMinimalTuple(mtup: MinimalTupleData, slot: TupleTableSlot, shouldFree: boolean): TupleTableSlot {
  // sanity checks
  if (slot.tts_ops !== TTSOpsMinimalTuple) {
    throw elog(21, $c, 1777, 'ExecStoreMinimalTuple')("trying to store a minimal tuple into wrong type of slot");
  }
  tts_minimal_store_tuple(slot, mtup, shouldFree);
  return slot;
}

/**
 * Store a HeapTuple into any kind of slot, performing conversion if
 * necessary.
 */
export function ExecForceStoreHeapTuple(tuple: HeapTupleData, slot: TupleTableSlot, shouldFree: boolean): void {
  if (slot.tts_ops === TTSOpsHeapTuple) {
    ExecStoreHeapTuple(tuple, slot, shouldFree);
  } else if (slot.tts_ops === TTSOpsBufferHeapTuple) {
    let oldContext: MemoryContextData = null;
    const bslot: BufferHeapTupleTableSlot = slot as any as BufferHeapTupleTableSlot;
    // Normally buffer slots don't need checking, because the data should
    // come from an on-disk relation, which always should be protected
    // against concurrent modifications. But in this path that's not
    // really guaranteed to be the case - so better be paranoid.
    if (HeapTupleHeaderIsVersionedDatum(tuple.t_data)) {
      heap_datum_check(tuple.t_data, slot.tts_tupleDescriptor);
    }
    ExecClearTuple(slot);
    slot.tts_flags &= ~TTS_FLAG_EMPTY;
    oldContext = MemoryContextSwitchTo(slot.tts_mcxt);
    bslot.tuple = heap_copytuple(tuple);
    slot.tts_flags |= TTS_FLAG_SHOULDFREE;
    setPlain(slot.tts_tid, tuple.t_self, 6);
    MemoryContextSwitchTo(oldContext);
    if (shouldFree) {
      pfree(tuple);
    }
  } else {
    ExecClearTuple(slot);
    heap_deform_tuple(tuple, slot.tts_tupleDescriptor, slot.tts_values, slot.tts_isnull);
    ExecStoreVirtualTuple(slot);
    setPlain(slot.tts_tid, tuple.t_self, 6);
    if (shouldFree) {
      ExecMaterializeSlot(slot);
      pfree(tuple);
    }
  }
}

/**
 * Store a MinimalTuple into any kind of slot, performing conversion if
 * necessary.
 */
export function ExecForceStoreMinimalTuple(mtup: MinimalTupleData, slot: TupleTableSlot, shouldFree: boolean): void {
  if (slot.tts_ops === TTSOpsMinimalTuple) {
    tts_minimal_store_tuple(slot, mtup, shouldFree);
  } else {
    ExecClearTuple(slot);
    const htup = new HeapTupleData();
    htup.t_len = mtup.t_len + MINIMAL_TUPLE_OFFSET >>> 0;
    htup.t_data = HeapTupleHeaderData.from(mtup, -MINIMAL_TUPLE_OFFSET);
    heap_deform_tuple(htup, slot.tts_tupleDescriptor, slot.tts_values, slot.tts_isnull);
    ExecStoreVirtualTuple(slot);
    if (shouldFree) {
      ExecMaterializeSlot(slot);
      pfree(mtup);
    }
  }
}

/**
 *   ExecStoreVirtualTuple
 *     Mark a slot as containing a virtual tuple.
 *
 * The protocol for loading a slot with virtual tuple data is:
 *   * Call ExecClearTuple to mark the slot empty.
 *   * Store data into the Datum/isnull arrays.
 *   * Call ExecStoreVirtualTuple to mark the slot valid.
 * This is a bit unclean but it avoids one round of data copying.
 */
export function ExecStoreVirtualTuple(slot: TupleTableSlot): TupleTableSlot {
  // sanity checks
  slot.tts_flags &= ~TTS_FLAG_EMPTY;
  slot.tts_nvalid = toInt16(slot.tts_tupleDescriptor.natts);
  return slot;
}

/**
 *   ExecStoreAllNullTuple
 *     Set up the slot to contain a null in every column.
 *
 * At first glance this might sound just like ExecClearTuple, but it's
 * entirely different: the slot ends up full, not empty.
 */
export function ExecStoreAllNullTuple(slot: TupleTableSlot): TupleTableSlot {
  // sanity checks
  // Clear any old contents
  ExecClearTuple(slot);
  // Fill all the columns of the virtual tuple with nulls
  fillAs(slot.tts_values, "datum", 0, slot.tts_tupleDescriptor.natts * 8);
  fillAs(slot.tts_isnull, "bool", 1, slot.tts_tupleDescriptor.natts * 1);
  return ExecStoreVirtualTuple(slot);
}

/**
 * Store a HeapTuple in datum form, into a slot. That always requires
 * deforming it and storing it in virtual form.
 *
 * Until the slot is materialized, the contents of the slot depend on the
 * datum.
 */
export function ExecStoreHeapTupleDatum(data: Datum, slot: TupleTableSlot): void {
  let td: HeapTupleHeaderData = null;
  const was_datum = [false];
  td = DatumGetHeapTupleHeaderExt(data, was_datum);
  // No known path (be it core or pgxn extensions) gets here with
  // pre-upgrade tuples, so it seems better to be paranoid and assert that
  // we are passed a versioned tuple.
  const tuple = new HeapTupleData();
  tuple.t_len = HeapTupleHeaderGetDatumLength(td);
  tuple.t_data = td;
  ExecClearTuple(slot);
  // Datum tuples do not have valid ctids, so there's no point in copying
  // them. Historically there was some code that pretended to do so, but it
  // never actually did anything.  The only current user of this function is
  // ROW_MARK_COPY, which forms a wholerow attribute via
  // ExecEvalWholeRowVar(), which does not maintain ctid.
  heap_deform_tuple(tuple, slot.tts_tupleDescriptor, slot.tts_values, slot.tts_isnull);
  ExecStoreVirtualTuple(slot);
}

/**
 * ExecFetchSlotHeapTuple - fetch HeapTuple representing the slot's content
 *
 * The returned HeapTuple represents the slot's content as closely as
 * possible.
 *
 * If materialize is true, the contents of the slots will be made independent
 * from the underlying storage (i.e. all buffer pins are released, memory is
 * allocated in the slot's context).
 *
 * If shouldFree is not-NULL it'll be set to true if the returned tuple has
 * been allocated in the calling memory context, and must be freed by the
 * caller (via explicit pfree() or a memory context reset).
 *
 * NB: If materialize is true, modifications of the returned tuple are
 * allowed. But it depends on the type of the slot whether such modifications
 * will also affect the slot's contents. While that is not the nicest
 * behaviour, all such modifications are in the process of being removed.
 */
export function ExecFetchSlotHeapTuple(slot: TupleTableSlot, materialize: boolean, shouldFree: Arr<boolean>): HeapTupleData {
  // sanity checks
  // Materialize the tuple so that the slot "owns" it, if requested.
  if (materialize) {
    slot.tts_ops.materialize(slot);
  }
  if (slot.tts_ops.get_heap_tuple === null) {
    if (shouldFree) {
      shouldFree[0] = true;
    }
    return slot.tts_ops.copy_heap_tuple(slot);
  } else {
    if (shouldFree) {
      shouldFree[0] = false;
    }
    return slot.tts_ops.get_heap_tuple(slot);
  }
}

/**
 *   ExecFetchSlotMinimalTuple
 *     Fetch the slot's minimal physical tuple.
 *
 *   If the given tuple table slot can hold a minimal tuple, indicated by a
 *   non-NULL get_minimal_tuple callback, the function returns the minimal
 *   tuple returned by that callback. It assumes that the minimal tuple
 *   returned by the callback is "owned" by the slot i.e. the slot is
 *   responsible for freeing the memory consumed by the tuple. Hence it sets
 *   *shouldFree to false, indicating that the caller should not free the
 *   memory consumed by the minimal tuple. In this case the returned minimal
 *   tuple should be considered as read-only.
 *
 *   If that callback is not supported, it calls copy_minimal_tuple callback
 *   which is expected to return a copy of minimal tuple representing the
 *   contents of the slot. In this case *shouldFree is set to true,
 *   indicating the caller that it should free the memory consumed by the
 *   minimal tuple. In this case the returned minimal tuple may be written
 *   up.
 */
export function ExecFetchSlotMinimalTuple(slot: TupleTableSlot, shouldFree: Arr<boolean>): MinimalTupleData {
  // sanity checks
  if (slot.tts_ops.get_minimal_tuple) {
    if (shouldFree) {
      shouldFree[0] = false;
    }
    return slot.tts_ops.get_minimal_tuple(slot);
  } else {
    if (shouldFree) {
      shouldFree[0] = true;
    }
    return slot.tts_ops.copy_minimal_tuple(slot, 0);
  }
}

/**
 *   ExecFetchSlotHeapTupleDatum
 *     Fetch the slot's tuple as a composite-type Datum.
 *
 *   The result is always freshly palloc'd in the caller's memory context.
 */
export function ExecFetchSlotHeapTupleDatum(slot: TupleTableSlot): Datum {
  let tup: HeapTupleData = null;
  let tupdesc: TupleDescData = null;
  const shouldFree = [false];
  let ret: Datum = 0;
  // Fetch slot's contents in regular-physical-tuple form
  tup = ExecFetchSlotHeapTuple(slot, false, shouldFree);
  tupdesc = slot.tts_tupleDescriptor;
  // Convert to Datum form
  ret = heap_copy_tuple_as_datum(tup, tupdesc);
  if (shouldFree[0]) {
    pfree(tup);
  }
  return ret;
}

// convenience initialization routines

/**
 *   ExecInitResultTypeTL
 *
 *   Initialize result type, using the plan node's targetlist.
 */
export function ExecInitResultTypeTL(planstate: PlanState): void {
  const tupDesc: TupleDescData = ExecTypeFromTL(planstate.plan.targetlist);
  planstate.ps_ResultTupleDesc = tupDesc;
}

//   ExecInit{Result,Scan,Extra}TupleSlot[TL]
//
//   These are convenience routines to initialize the specified slot
//   in nodes inheriting the appropriate state.  ExecInitExtraTupleSlot
//   is used for initializing special-purpose slots.

/**
 *   ExecInitResultTupleSlotTL
 *
 *   Initialize result tuple slot, using the tuple descriptor previously
 *   computed with ExecInitResultTypeTL().
 */
export function ExecInitResultSlot(planstate: PlanState, tts_ops: TupleTableSlotOps): void {
  let slot: TupleTableSlot = null;
  slot = ExecAllocTableSlot(planstate.state.es_tupleTable$, planstate.ps_ResultTupleDesc, tts_ops, 0);
  planstate.ps_ResultTupleSlot = slot;
  planstate.resultopsfixed = planstate.ps_ResultTupleDesc !== null;
  planstate.resultops = tts_ops;
  planstate.resultopsset = true;
}

/**
 *   ExecInitResultTupleSlotTL
 *
 *   Initialize result tuple slot, using the plan node's targetlist.
 */
export function ExecInitResultTupleSlotTL(planstate: PlanState, tts_ops: TupleTableSlotOps): void {
  ExecInitResultTypeTL(planstate);
  ExecInitResultSlot(planstate, tts_ops);
}

/** ExecInitScanTupleSlot */
export function ExecInitScanTupleSlot(estate: EState, scanstate: ScanState, tupledesc: TupleDescData, tts_ops: TupleTableSlotOps, flags: number): void {
  scanstate.ss_ScanTupleSlot = ExecAllocTableSlot(estate.es_tupleTable$, tupledesc, tts_ops, flags);
  scanstate.scandesc = tupledesc;
  scanstate.scanopsfixed = tupledesc !== null;
  scanstate.scanops = tts_ops;
  scanstate.scanopsset = true;
}

/**
 *   ExecInitExtraTupleSlot
 *
 * Return a newly created slot. If tupledesc is non-NULL the slot will have
 * that as its fixed tupledesc. Otherwise the caller needs to use
 * ExecSetSlotDescriptor() to set the descriptor before use.
 */
export function ExecInitExtraTupleSlot(estate: EState, tupledesc: TupleDescData, tts_ops: TupleTableSlotOps): TupleTableSlot {
  return ExecAllocTableSlot(estate.es_tupleTable$, tupledesc, tts_ops, 0);
}

/**
 *   ExecInitNullTupleSlot
 *
 * Build a slot containing an all-nulls tuple of the given type.
 * This is used as a substitute for an input tuple when performing an
 * outer join.
 */
export function ExecInitNullTupleSlot(estate: EState, tupType: TupleDescData, tts_ops: TupleTableSlotOps): TupleTableSlot {
  const slot: TupleTableSlot = ExecInitExtraTupleSlot(estate, tupType, tts_ops);
  return ExecStoreAllNullTuple(slot);
}

// Routines for setting/accessing attributes in a slot.

/**
 * Fill in missing values for a TupleTableSlot.
 *
 * This is only exposed because it's needed for JIT compiled tuple
 * deforming. That exception aside, there should be no callers outside of this
 * file.
 */
export function slot_getmissingattrs(slot: TupleTableSlot, startAttNum: number, lastAttNum: number): void {
  let attrmiss: AttrMissing = null;
  // Check for invalid attnums
  if (lastAttNum > slot.tts_tupleDescriptor.natts) {
    throw elog(21, $c, 2222, 'slot_getmissingattrs')("invalid attribute number %d", lastAttNum);
  }
  if (slot.tts_tupleDescriptor.constr) {
    attrmiss = slot.tts_tupleDescriptor.constr.missing;
  }
  if (attrmiss === null) {
    // no missing values array at all, so just fill everything in as NULL
    for (let attnum: number = startAttNum; attnum < lastAttNum; attnum++) {
      slot.tts_values[attnum] = 0;
      slot.tts_isnull[attnum] = true;
    }
  } else {
    // use attrmiss to set the missing values
    for (let attnum: number = startAttNum; attnum < lastAttNum; attnum++) {
      slot.tts_values[attnum] = AttrMissing.at(attrmiss, attnum).am_value;
      slot.tts_isnull[attnum] = !AttrMissing.at(attrmiss, attnum).am_present;
    }
  }
}

/**
 * slot_getsomeattrs_int
 *   external function to call getsomeattrs() for use in JIT
 */
export function slot_getsomeattrs_int(slot: TupleTableSlot, attnum: number): void {
  // Check for caller errors // checked in slot_getsomeattrs
  // Fetch as many attributes as possible from the underlying tuple.
  slot.tts_ops.getsomeattrs(slot, attnum);
  // Avoid putting new code here as that would prevent the compiler from
  // using the sibling call optimization for the above function.
}

/**
 *   ExecTypeFromTL
 *
 *   Generate a tuple descriptor for the result tuple of a targetlist.
 *   (A parse/plan tlist must be passed, not an ExprState tlist.)
 *   Note that resjunk columns, if any, are included in the result.
 *
 *   Currently there are about 4 different places where we create
 *   TupleDescriptors.  They should all be merged, or perhaps
 *   be rewritten to call BuildDesc().
 */
export function ExecTypeFromTL(targetList: List): TupleDescData {
  return ExecTypeFromTLInternal(targetList, false);
}

/**
 *   ExecCleanTypeFromTL
 *
 *   Same as above, but resjunk columns are omitted from the result.
 */
export function ExecCleanTypeFromTL(targetList: List): TupleDescData {
  return ExecTypeFromTLInternal(targetList, true);
}

export function ExecTypeFromTLInternal(targetList: List, skipjunk: boolean): TupleDescData {
  let typeInfo: TupleDescData = null;
  let l: ListCell = null;
  let len: number = 0;
  let cur_resno: number = 1;
  if (skipjunk) {
    len = ExecCleanTargetListLength(targetList);
  } else {
    len = ExecTargetListLength(targetList);
  }
  typeInfo = CreateTemplateTupleDesc(len);
  for (let l__state = { l: targetList, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const tle: TargetEntry = l.ptr_value;
    if (skipjunk && tle.resjunk) {
      continue;
    }
    TupleDescInitEntry(typeInfo, toInt16(cur_resno), tle.resname, exprType(tle.expr as any as Node), exprTypmod(tle.expr as any as Node), 0);
    TupleDescInitEntryCollation(typeInfo, toInt16(cur_resno), exprCollation(tle.expr as any as Node));
    cur_resno++;
  }
  TupleDescFinalize(typeInfo);
  return typeInfo;
}

/**
 * ExecTypeFromExprList - build a tuple descriptor from a list of Exprs
 *
 * This is roughly like ExecTypeFromTL, but we work from bare expressions
 * not TargetEntrys.  No names are attached to the tupledesc's columns.
 */
export function ExecTypeFromExprList(exprList: List): TupleDescData {
  let typeInfo: TupleDescData = null;
  let lc: ListCell = null;
  let cur_resno: number = 1;
  typeInfo = CreateTemplateTupleDesc(list_length(exprList));
  for (let lc__state = { l: exprList, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const e: Node = lc.ptr_value;
    TupleDescInitEntry(typeInfo, toInt16(cur_resno), null, exprType(e), exprTypmod(e), 0);
    TupleDescInitEntryCollation(typeInfo, toInt16(cur_resno), exprCollation(e));
    cur_resno++;
  }
  TupleDescFinalize(typeInfo);
  return typeInfo;
}

/**
 * ExecTypeSetColNames - set column names in a RECORD TupleDesc
 *
 * Column names must be provided as an alias list (list of String nodes).
 */
export function ExecTypeSetColNames(typeInfo: TupleDescData, namesList: List): void {
  let colno: number = 0;
  let lc: ListCell = null;
  // It's only OK to change col names in a not-yet-blessed RECORD type
  for (let lc__state = { l: namesList, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const cname_: Ptr = lc.ptr_value.sval;
    let attr: FormData_pg_attribute = null;
    // Guard against too-long names list (probably can't happen)
    if (colno >= typeInfo.natts) {
      break;
    }
    attr = TupleDescAttr(typeInfo, colno);
    colno++;
    // Do nothing for empty aliases or dropped columns (these cases
    // probably can't arise in RECORD types, either)
    if (cname_.$m.i8[cname_.$o] === 0 /* \x0 */ || attr.attisdropped) {
      continue;
    }
    // OK, assign the column name
    namestrcpy(attr.attname, cname_);
  }
}

/**
 * BlessTupleDesc - make a completed tuple descriptor useful for SRFs
 *
 * Rowtype Datums returned by a function must contain valid type information.
 * This happens "for free" if the tupdesc came from a relcache entry, but
 * not if we have manufactured a tupdesc for a transient RECORD datatype.
 * In that case we have to notify typcache.c of the existence of the type.
 *
 * TupleDescFinalize() must be called on the TupleDesc before calling this
 * function.
 */
export function BlessTupleDesc(tupdesc: TupleDescData): TupleDescData {
  // Did someone forget to call TupleDescFinalize()?
  if (tupdesc.tdtypeid === RECORDOID && tupdesc.tdtypmod < 0) {
    assign_record_type_typmod(tupdesc);
  }
  return tupdesc; // just for notational convenience
}

/**
 * TupleDescGetAttInMetadata - Build an AttInMetadata structure based on the
 * supplied TupleDesc. AttInMetadata can be used in conjunction with C strings
 * to produce a properly formed tuple.
 */
export function TupleDescGetAttInMetadata(tupdesc: TupleDescData): AttInMetadata {
  const natts: number = tupdesc.natts;
  let i: number = 0;
  let atttypeid: Oid = 0;
  const attinfuncid = [0];
  let attinfuncinfo: FmgrInfo = null;
  let attioparams: Arr<Oid> = null;
  let atttypmods: Arr<number> = null;
  let attinmeta: AttInMetadata = null;
  attinmeta = new AttInMetadata();
  // "Bless" the tupledesc so that we can make rowtype datums with it
  attinmeta.tupdesc = BlessTupleDesc(tupdesc);
  // Gather info needed later to call the "in" function for each attribute
  attinfuncinfo = allocObjs(FmgrInfo, natts);
  attioparams = numbers(Uint32Array, natts);
  atttypmods = numbers(Int32Array, natts);
  for (i = 0; i < natts; i++) {
    const att: FormData_pg_attribute = TupleDescAttr(tupdesc, i);
    // Ignore dropped attributes
    if (!att.attisdropped) {
      atttypeid = att.atttypid;
      getTypeInputInfo(atttypeid, attinfuncid, subArr(attioparams, i));
      fmgr_info(attinfuncid[0], FmgrInfo.at(attinfuncinfo, i));
      atttypmods[i] = att.atttypmod;
    }
  }
  attinmeta.attinfuncs = attinfuncinfo;
  attinmeta.attioparams = attioparams;
  attinmeta.atttypmods = atttypmods;
  return attinmeta;
}

/**
 * BuildTupleFromCStrings - build a HeapTuple given user data in C string form.
 * values is an array of C strings, one for each attribute of the return tuple.
 * A NULL string pointer indicates we want to create a NULL field.
 */
export function BuildTupleFromCStrings(attinmeta: AttInMetadata, values: Arr<Ptr>): HeapTupleData {
  const tupdesc: TupleDescData = attinmeta.tupdesc;
  const natts: number = tupdesc.natts;
  let dvalues: Arr<Datum> = null;
  let nulls: Arr<boolean> = null;
  let i: number = 0;
  let tuple: HeapTupleData = null;
  dvalues = newArray<Datum>(natts, 0);
  nulls = newArray(natts, false);
  // Call the "in" function for each non-dropped attribute, even for nulls,
  // to support domains.
  for (i = 0; i < natts; i++) {
    if (!TupleDescCompactAttr(tupdesc, i).attisdropped) {
      // Non-dropped attributes
      dvalues[i] = InputFunctionCall(FmgrInfo.at(attinmeta.attinfuncs, i), values[i], attinmeta.attioparams[i], attinmeta.atttypmods[i]);
      if (values[i] !== null) {
        nulls[i] = false;
      } else {
        nulls[i] = true;
      }
    } else {
      // Handle dropped attributes by setting to NULL
      dvalues[i] = 0;
      nulls[i] = true;
    }
  }
  // Form a tuple
  tuple = heap_form_tuple(tupdesc, dvalues, nulls);
  // Release locally palloc'd space.  XXX would probably be good to pfree
  // values of pass-by-reference datums, as well.
  pfree(dvalues);
  pfree(typed(nulls, "bool"));
  return tuple;
}

/**
 * HeapTupleHeaderGetDatum - convert a HeapTupleHeader pointer to a Datum.
 *
 * This must *not* get applied to an on-disk tuple; the tuple should be
 * freshly made by heap_form_tuple or some wrapper routine for it (such as
 * BuildTupleFromCStrings).  Be sure also that the tupledesc used to build
 * the tuple has a properly "blessed" rowtype.
 *
 * Formerly this was a macro equivalent to PointerGetDatum, relying on the
 * fact that heap_form_tuple fills in the appropriate tuple header fields
 * for a composite Datum.  However, we now require that composite Datums not
 * contain any external TOAST pointers.  We do not want heap_form_tuple itself
 * to enforce that; more specifically, the rule applies only to actual Datums
 * and not to HeapTuple structures.  Therefore, HeapTupleHeaderGetDatum is
 * now a function that detects whether there are externally-toasted fields
 * and constructs a new tuple with inlined fields if so.  We still need
 * heap_form_tuple to insert the Datum header fields, because otherwise this
 * code would have no way to obtain a tupledesc for the tuple.
 *
 * Note that if we do build a new tuple, it's palloc'd in the current
 * memory context.  Beware of code that changes context between the initial
 * heap_form_tuple/etc call and calling HeapTuple(Header)GetDatum.
 *
 * For performance-critical callers, it could be worthwhile to take extra
 * steps to ensure that there aren't TOAST pointers in the output of
 * heap_form_tuple to begin with.  It's likely however that the costs of the
 * typcache lookup and tuple disassembly/reassembly are swamped by TOAST
 * dereference costs, so that the benefits of such extra effort would be
 * minimal.
 *
 * XXX it would likely be better to create wrapper functions that produce
 * a composite Datum from the field values in one step.  However, there's
 * enough code using the existing APIs that we couldn't get rid of this
 * hack anytime soon.
 */
export function HeapTupleHeaderGetDatum(tuple: HeapTupleHeaderData): Datum {
  let result: Datum = 0;
  let tupDesc: TupleDescData = null;
  // No work if there are no external TOAST pointers in the tuple
  if (!((tuple.t_infomask & 0x4) !== 0)) {
    return tuple ?? 0;
  }
  // Use the type data saved by heap_form_tuple to look up the rowtype
  tupDesc = lookup_rowtype_tupdesc(HeapTupleHeaderGetTypeId(tuple), HeapTupleHeaderGetTypMod(tuple));
  // And do the flattening
  result = toast_flatten_tuple_to_datum(tuple, HeapTupleHeaderGetDatumLength(tuple), tupDesc);
  if (tupDesc.tdrefcount >= 0) {
    DecrTupleDescRefCount(tupDesc);
  }
  return result;
}

/**
 * Functions for sending tuples to the frontend (or other specified destination)
 * as though it is a SELECT result. These are used by utility commands that
 * need to project directly to the destination and don't need or want full
 * table function capability. Currently used by EXPLAIN and SHOW ALL.
 */
export function begin_tup_output_tupdesc(dest: DestReceiver, tupdesc: TupleDescData, tts_ops: TupleTableSlotOps): TupOutputState {
  let tstate: TupOutputState = null;
  tstate = new TupOutputState();
  tstate.slot = MakeSingleTupleTableSlot(tupdesc, tts_ops);
  tstate.dest = dest;
  tstate.dest.rStartup(tstate.dest, CMD_SELECT, tupdesc);
  return tstate;
}

/** write a single tuple */
export function do_tup_output(tstate: TupOutputState, values: Arr<Datum>, isnull: Arr<boolean>): void {
  const slot: TupleTableSlot = tstate.slot;
  const natts: number = slot.tts_tupleDescriptor.natts;
  // make sure the slot is clear
  ExecClearTuple(slot);
  // insert data
  copyAs(slot.tts_values, "datum", values, "datum", natts * 8);
  copyAs(slot.tts_isnull, "bool", isnull, "bool", natts * 1);
  // mark slot as containing a virtual tuple
  ExecStoreVirtualTuple(slot);
  // send the tuple to the receiver
  tstate.dest.receiveSlot(slot, tstate.dest);
  // clean up
  ExecClearTuple(slot);
}

/**
 * write a chunk of text, breaking at newline characters
 *
 * Should only be used with a single-TEXT-attribute tupdesc.
 */
export function do_text_output_multiline(tstate: TupOutputState, txt: Ptr): void {
  let $tmp: Ptr;
  const isnull = [false];
  const values = newArray<Datum>(1, 0);
  while (txt.$m.i8[txt.$o]) {
    let eol$: Mem = null, eol = 0;
    let len: number = 0;
    eol$ = memOf($tmp = strchr(txt, 10 /* \xa */)), eol = offOf($tmp);
    if (eol$ !== null) {
      len = eol - txt.$o | 0;
      eol++;
    } else {
      len = strlen(txt) | 0;
      eol$ = memOf($tmp = txt.$add(len)), eol = offOf($tmp);
    }
    values[0] = cstring_to_text_with_len(txt, len) ?? 0;
    do_tup_output(tstate, values, isnull);
    pfree(DatumGetPointer(values[0]));
    txt = ptrTo(eol$, eol);
  }
}

export function end_tup_output(tstate: TupOutputState): void {
  tstate.dest.rShutdown(tstate.dest);
  // note that destroying the dest is not ours to do
  ExecDropSingleTupleTableSlot(tstate.slot);
  pfree(tstate);
}

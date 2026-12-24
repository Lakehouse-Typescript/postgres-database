import { SelfItemPointerAttributeNumber, TableOidAttributeNumber } from '../access/sysattr.ts';
import { Arr, Datum } from '../../runtime/c.ts';
import { ObjectIdGetDatum } from '../../runtime/datum.ts';
import type { HeapTupleData } from '../access/htup.ts';
import type { MinimalTupleData } from '../access/htup_details.ts';
import type { TupleTableSlot } from './tuptable.ts';

/**
 * This function forces the entries of the slot's Datum/isnull arrays to be
 * valid at least up through the attnum'th entry.
 */
export function slot_getsomeattrs(slot: TupleTableSlot, attnum: number): void {
  if (slot.tts_nvalid < attnum) {
    slot.tts_ops.getsomeattrs(slot, attnum);
  }
}

/**
 * slot_getallattrs
 *   This function forces all the entries of the slot's Datum/isnull
 *   arrays to be valid.  The caller may then extract data directly
 *   from those arrays instead of using slot_getattr.
 */
export function slot_getallattrs(slot: TupleTableSlot): void {
  slot_getsomeattrs(slot, slot.tts_tupleDescriptor.natts);
}

/**
 * slot_attisnull
 *
 * Detect whether an attribute of the slot is null, without actually fetching
 * it.
 */
export function slot_attisnull(slot: TupleTableSlot, attnum: number): boolean {
  if (attnum > slot.tts_nvalid) {
    slot_getsomeattrs(slot, attnum);
  }
  return slot.tts_isnull[attnum - 1];
}

/** slot_getattr - fetch one attribute of the slot's contents. */
export function slot_getattr(slot: TupleTableSlot, attnum: number, isnull: Arr<boolean>): Datum {
  if (attnum > slot.tts_nvalid) {
    slot_getsomeattrs(slot, attnum);
  }
  isnull[0] = slot.tts_isnull[attnum - 1];
  return slot.tts_values[attnum - 1];
}

/**
 * slot_getsysattr - fetch a system attribute of the slot's current tuple.
 *
 *  If the slot type does not contain system attributes, this will throw an
 *  error.  Hence before calling this function, callers should make sure that
 *  the slot type is the one that supports system attributes.
 */
export function slot_getsysattr(slot: TupleTableSlot, attnum: number, isnull: Arr<boolean>): Datum {
  if (attnum === TableOidAttributeNumber) {
    isnull[0] = false;
    return ObjectIdGetDatum(slot.tts_tableOid);
  } else if (attnum === SelfItemPointerAttributeNumber) {
    isnull[0] = false;
    return slot.tts_tid ?? 0;
  }
  return slot.tts_ops.getsysattr(slot, attnum, isnull);
}

/**
 * slot_is_current_xact_tuple - check if the slot's current tuple is created
 *               by the current transaction.
 *
 *  If the slot does not contain a storage tuple, this will throw an error.
 *  Hence before calling this function, callers should make sure that the
 *  slot type supports storage tuples and that there is currently one inside
 *  the slot.
 */
export function slot_is_current_xact_tuple(slot: TupleTableSlot): boolean {
  return slot.tts_ops.is_current_xact_tuple(slot);
}

/** ExecClearTuple - clear the slot's contents */
export function ExecClearTuple(slot: TupleTableSlot): TupleTableSlot {
  slot.tts_ops.clear(slot);
  return slot;
}

/**
 * ExecMaterializeSlot - force a slot into the "materialized" state.
 *
 * This causes the slot's tuple to be a local copy not dependent on any
 * external storage (i.e. pointing into a Buffer, or having allocations in
 * another memory context).
 *
 * A typical use for this operation is to prepare a computed tuple for being
 * stored on disk.  The original data may or may not be virtual, but in any
 * case we need a private copy for heap_insert to scribble on.
 */
export function ExecMaterializeSlot(slot: TupleTableSlot): void {
  slot.tts_ops.materialize(slot);
}

/** ExecCopySlotHeapTuple - return HeapTuple allocated in caller's context */
export function ExecCopySlotHeapTuple(slot: TupleTableSlot): HeapTupleData {
  return slot.tts_ops.copy_heap_tuple(slot);
}

/** ExecCopySlotMinimalTuple - return MinimalTuple allocated in caller's context */
export function ExecCopySlotMinimalTuple(slot: TupleTableSlot): MinimalTupleData {
  return slot.tts_ops.copy_minimal_tuple(slot, 0);
}

/**
 * ExecCopySlot - copy one slot's contents into another.
 *
 * If a source's system attributes are supposed to be accessed in the target
 * slot, the target slot and source slot types need to match.
 *
 * Currently, 'dstslot' and 'srcslot' must have the same number of attributes.
 * Future work could see this relaxed to allow the source to contain
 * additional attributes and have the code here only copy over the leading
 * attributes.
 */
export function ExecCopySlot(dstslot: TupleTableSlot, srcslot: TupleTableSlot): TupleTableSlot {
  dstslot.tts_ops.copyslot(dstslot, srcslot);
  return dstslot;
}

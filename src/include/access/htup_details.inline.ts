import { getmissingattr, heap_datum_check, heap_getsysattr, nocachegetattr } from '../../backend/access/common/heaptuple.ts';
import { HeapTupleGetUpdateXid } from '../../backend/access/heap/heapam.ts';
import { HEAP_COMBOCID, HEAP_HASEXTERNAL, HEAP_HASNULL, HEAP_HASVARWIDTH, HEAP_HOT_UPDATED, HEAP_IS_DATUM, HEAP_LOCK_MASK, HEAP_MOVED, HEAP_ONLY_TUPLE, HEAP_TUPLE_HAS_MATCH, HEAP_XMAX_EXCL_LOCK, HEAP_XMAX_INVALID, HEAP_XMAX_IS_MULTI, HEAP_XMAX_KEYSHR_LOCK, HEAP_XMAX_LOCK_ONLY, HEAP_XMAX_SHR_LOCK, HEAP_XMIN_COMMITTED, HEAP_XMIN_FROZEN, HEAP_XMIN_INVALID } from './htup_details.ts';
import { FrozenTransactionId, InvalidTransactionId } from './transam.ts';
import { TupleDescCompactAttr } from './tupdesc.inline.ts';
import { RECORDOID } from '../catalog/pg_type_d.ts';
import { SpecTokenOffsetNumber, VersionedDatumOffsetNumber } from '../storage/itemptr.ts';
import { ItemPointerGetBlockNumber, ItemPointerGetBlockNumberNoCheck, ItemPointerGetOffsetNumberNoCheck, ItemPointerIndicatesMovedPartitions, ItemPointerSet, ItemPointerSetBlockNumber, ItemPointerSetMovedPartitions, ItemPointerSetOffsetNumber } from '../storage/itemptr.inline.ts';
import { Arr, Datum, shr64 } from '../../runtime/c.ts';
import { SET_VARSIZE, VARSIZE, att_isnull, fetch_att } from '../../runtime/datum.ts';
import type { HeapTupleData } from './htup.ts';
import type { HeapTupleHeaderData, MinimalTupleData } from './htup_details.ts';
import type { CompactAttribute, TupleDescData } from './tupdesc.ts';
import type { XLogRecPtr } from './xlogdefs.ts';
import type { CommandId, TransactionId } from '../c.ts';
import type { Oid } from '../postgres_ext.ts';
import type { BlockNumber } from '../storage/block.ts';

/**
 * A tuple is only locked (i.e. not updated by its Xmax) if the
 * HEAP_XMAX_LOCK_ONLY bit is set; or, for pg_upgrade's sake, if the Xmax is
 * not a multi and the EXCL_LOCK bit is set.
 *
 * See also HeapTupleHeaderIsOnlyLocked, which also checks for a possible
 * aborted updater transaction.
 */
export function HEAP_XMAX_IS_LOCKED_ONLY(infomask: number): boolean {
  return (infomask & HEAP_XMAX_LOCK_ONLY) !== 0 || (infomask & (HEAP_XMAX_IS_MULTI | HEAP_LOCK_MASK)) === HEAP_XMAX_EXCL_LOCK;
}

/**
 * A tuple that has HEAP_XMAX_IS_MULTI and HEAP_XMAX_LOCK_ONLY but neither of
 * HEAP_XMAX_EXCL_LOCK and HEAP_XMAX_KEYSHR_LOCK must come from a tuple that was
 * share-locked in 9.2 or earlier and then pg_upgrade'd.
 *
 * In 9.2 and prior, HEAP_XMAX_IS_MULTI was only set when there were multiple
 * FOR SHARE lockers of that tuple.  That set HEAP_XMAX_LOCK_ONLY (with a
 * different name back then) but neither of HEAP_XMAX_EXCL_LOCK and
 * HEAP_XMAX_KEYSHR_LOCK.  That combination is no longer possible in 9.3 and
 * up, so if we see that combination we know for certain that the tuple was
 * locked in an earlier release; since all such lockers are gone (they cannot
 * survive through pg_upgrade), such tuples can safely be considered not
 * locked.
 *
 * We must not resolve such multixacts locally, because the result would be
 * bogus, regardless of where they stand with respect to the current valid
 * multixact range.
 */
export function HEAP_LOCKED_UPGRADED(infomask: number): boolean {
  return (infomask & HEAP_XMAX_IS_MULTI) !== 0 && (infomask & HEAP_XMAX_LOCK_ONLY) !== 0 && (infomask & (HEAP_XMAX_EXCL_LOCK | HEAP_XMAX_KEYSHR_LOCK)) === 0;
}

/** Use these to test whether a particular lock is applied to a tuple */
export function HEAP_XMAX_IS_SHR_LOCKED(infomask: number): boolean {
  return (infomask & HEAP_LOCK_MASK) === HEAP_XMAX_SHR_LOCK;
}

export function HEAP_XMAX_IS_EXCL_LOCKED(infomask: number): boolean {
  return (infomask & HEAP_LOCK_MASK) === HEAP_XMAX_EXCL_LOCK;
}

export function HEAP_XMAX_IS_KEYSHR_LOCKED(infomask: number): boolean {
  return (infomask & HEAP_LOCK_MASK) === HEAP_XMAX_KEYSHR_LOCK;
}

/**
 * HeapTupleHeaderGetRawXmin returns the "raw" xmin field, which is the xid
 * originally used to insert the tuple.  However, the tuple might actually
 * be frozen (via HeapTupleHeaderSetXminFrozen) in which case the tuple's xmin
 * is visible to every snapshot.  Prior to PostgreSQL 9.4, we actually changed
 * the xmin to FrozenTransactionId, and that value may still be encountered
 * on disk.
 */
export function HeapTupleHeaderGetRawXmin(tup: HeapTupleHeaderData): TransactionId {
  return tup.$m.getU32(tup.$o /* t_choice.t_heap.t_xmin */);
}

export function HeapTupleHeaderGetXmin(tup: HeapTupleHeaderData): TransactionId {
  return HeapTupleHeaderXminFrozen(tup) ? FrozenTransactionId : HeapTupleHeaderGetRawXmin(tup);
}

export function HeapTupleHeaderSetXmin(tup: HeapTupleHeaderData, xid: TransactionId): void {
  tup.$m.setU32(tup.$o /* t_choice.t_heap.t_xmin */, xid);
}

export function HeapTupleHeaderXminCommitted(tup: HeapTupleHeaderData): boolean {
  return (tup.t_infomask & HEAP_XMIN_COMMITTED) !== 0;
}

export function HeapTupleHeaderXminInvalid(tup: HeapTupleHeaderData): boolean {
  return (tup.t_infomask & (HEAP_XMIN_COMMITTED | HEAP_XMIN_INVALID)) === HEAP_XMIN_INVALID;
}

export function HeapTupleHeaderXminFrozen(tup: HeapTupleHeaderData): boolean {
  return (tup.t_infomask & HEAP_XMIN_FROZEN) === HEAP_XMIN_FROZEN;
}

export function HeapTupleHeaderSetXminFrozen(tup: HeapTupleHeaderData): void {
  tup.t_infomask |= HEAP_XMIN_FROZEN;
}

export function HeapTupleHeaderGetRawXmax(tup: HeapTupleHeaderData): TransactionId {
  return tup.$m.getU32(tup.$o + 4 /* t_choice.t_heap.t_xmax */);
}

export function HeapTupleHeaderSetXmax(tup: HeapTupleHeaderData, xid: TransactionId): void {
  tup.$m.setU32(tup.$o + 4 /* t_choice.t_heap.t_xmax */, xid);
}

/**
 * HeapTupleHeaderGetRawXmax gets you the raw Xmax field.  To find out the Xid
 * that updated a tuple, you might need to resolve the MultiXactId if certain
 * bits are set.  HeapTupleHeaderGetUpdateXid checks those bits and takes care
 * to resolve the MultiXactId if necessary.  This might involve multixact I/O,
 * so it should only be used if absolutely necessary.
 */
export function HeapTupleHeaderGetUpdateXid(tup: HeapTupleHeaderData): TransactionId {
  if ((tup.t_infomask & HEAP_XMAX_INVALID) === 0 && (tup.t_infomask & HEAP_XMAX_IS_MULTI) !== 0 && (tup.t_infomask & HEAP_XMAX_LOCK_ONLY) === 0) {
    return HeapTupleGetUpdateXid(tup);
  } else {
    return HeapTupleHeaderGetRawXmax(tup);
  }
}

/**
 * HeapTupleHeaderGetRawCommandId will give you what's in the header whether
 * it is useful or not.  Most code should use HeapTupleHeaderGetCmin or
 * HeapTupleHeaderGetCmax instead, but note that those Assert that you can
 * get a legitimate result, ie you are in the originating transaction!
 */
export function HeapTupleHeaderGetRawCommandId(tup: HeapTupleHeaderData): CommandId {
  return tup.$m.getU32(tup.$o + 8 /* t_choice.t_heap.t_field3.t_cid */);
}

/** SetCmin is reasonably simple since we never need a combo CID */
export function HeapTupleHeaderSetCmin(tup: HeapTupleHeaderData, cid: CommandId): void {
  tup.$m.setU32(tup.$o + 8 /* t_choice.t_heap.t_field3.t_cid */, cid);
  tup.t_infomask &= ~HEAP_COMBOCID;
}

/** SetCmax must be used after HeapTupleHeaderAdjustCmax; see combocid.c */
export function HeapTupleHeaderSetCmax(tup: HeapTupleHeaderData, cid: CommandId, iscombo: boolean): void {
  tup.$m.setU32(tup.$o + 8 /* t_choice.t_heap.t_field3.t_cid */, cid);
  if (iscombo) {
    tup.t_infomask |= HEAP_COMBOCID;
  } else {
    tup.t_infomask &= ~HEAP_COMBOCID;
  }
}

export function HeapTupleHeaderGetXvac(tup: HeapTupleHeaderData): TransactionId {
  if (tup.t_infomask & HEAP_MOVED) {
    return tup.$m.getU32(tup.$o + 8 /* t_choice.t_heap.t_field3.t_xvac */);
  } else {
    return InvalidTransactionId;
  }
}

export function HeapTupleHeaderSetXvac(tup: HeapTupleHeaderData, xid: TransactionId): void {
  tup.$m.setU32(tup.$o + 8 /* t_choice.t_heap.t_field3.t_xvac */, xid);
}

export function HeapTupleHeaderIsSpeculative(tup: HeapTupleHeaderData): boolean {
  return ItemPointerGetOffsetNumberNoCheck(tup.t_ctid) === SpecTokenOffsetNumber;
}

export function HeapTupleHeaderGetSpeculativeToken(tup: HeapTupleHeaderData): BlockNumber {
  return ItemPointerGetBlockNumber(tup.t_ctid);
}

export function HeapTupleHeaderSetSpeculativeToken(tup: HeapTupleHeaderData, token: BlockNumber): void {
  ItemPointerSet(tup.t_ctid, token, SpecTokenOffsetNumber);
}

export function HeapTupleHeaderIndicatesMovedPartitions(tup: HeapTupleHeaderData): boolean {
  return ItemPointerIndicatesMovedPartitions(tup.t_ctid);
}

export function HeapTupleHeaderSetMovedPartitions(tup: HeapTupleHeaderData): void {
  ItemPointerSetMovedPartitions(tup.t_ctid);
}

/**
 * Is the tuple a datum tuple, i.e. are the t_choice.t_datum fields valid?
 *
 * Datum tuples created before HEAP_IS_DATUM was introduced (e.g. pg_upgrade'd
 * ones, or ones from an older minor version) are not marked as such on-disk,
 * but DatumGetHeapTupleHeader() returns a marked copy whenever such a Datum is
 * converted to a HeapTupleHeader. DatumGetHeapTupleHeader() is expected to be
 * called at least once in the path towards tuple deformation.
 *
 * See also HeapTupleHeaderReallyIsDatum().
 */
export function HeapTupleHeaderIsDatum(tup: HeapTupleHeaderData): boolean {
  return (tup.t_infomask & HEAP_IS_DATUM) === HEAP_IS_DATUM;
}

export function HeapTupleHeaderSetDatum(tup: HeapTupleHeaderData): void {
  tup.t_infomask |= HEAP_IS_DATUM;
}

export function HeapTupleHeaderClearDatum(tup: HeapTupleHeaderData): void {
  tup.t_infomask &= ~HEAP_IS_DATUM;
}

export function HeapTupleHeaderGetDatumLength(tup: HeapTupleHeaderData): number {
  return VARSIZE(tup) >>> 0;
}

export function HeapTupleHeaderSetDatumLength(tup: HeapTupleHeaderData, len: number): void {
  SET_VARSIZE(tup, len);
}

export function HeapTupleHeaderGetTypeId(tup: HeapTupleHeaderData): Oid {
  return tup.$m.getU32(tup.$o + 8 /* t_choice.t_datum.datum_typeid */);
}

export function HeapTupleHeaderSetTypeId(tup: HeapTupleHeaderData, datum_typeid: Oid): void {
  tup.$m.setU32(tup.$o + 8 /* t_choice.t_datum.datum_typeid */, datum_typeid);
}

export function HeapTupleHeaderGetTypMod(tup: HeapTupleHeaderData): number {
  if (HeapTupleHeaderGetTypeId(tup) !== RECORDOID) {
    return -1;
  }
  return tup.$m.getI32(tup.$o + 4 /* t_choice.t_datum.datum_typmod */);
}

export function HeapTupleHeaderSetTypMod(tup: HeapTupleHeaderData, typmod: number): void {
  tup.$m.setI32(tup.$o + 4 /* t_choice.t_datum.datum_typmod */, typmod);
}

/**
 * Is this really a datum tuple?
 *
 * postgres_fdw has historically overwritten xmin/xmax/cmin/ctid, several
 * out-of-tree extensions have copied that pattern. That clears the length,
 * typmod, ... of a datum tuple. Because those extensions were written before
 * versioned datums were a thing, they are not calling
 * HeapTupleHeaderClearDatum(), resulting in the possibility of getting here
 * with partially overwritten version information.
 *
 * We can detect this by checking if the length of the datum has been zeroed
 * out. No real datum tuple can have a zero length, so this does not weaken
 * protections.
 *
 * Other FDWs overwrite just t_ctid, which makes the datum unversioned (a real
 * TID's ip_posid is never VersionedDatumOffsetNumber), which will cause
 * HeapTupleHeaderIsVersionedDatum() to return false.
 *
 * It's typically OK to not check a "falsely marked" datum tuple, because
 * other protections, e.g. locking of foreign tables against DDL, should
 * protect until the tuple is converted to a "real" datum tuple.
 *
 * NB: This should only be used when relying on the length/typeid/typmod. For
 * other cases, e.g. whether HEAP_IS_DATUM is to be cleared,
 * HeapTupleHeaderIsDatum() needs to be used.
 */
export function HeapTupleHeaderReallyIsDatum(tup: HeapTupleHeaderData): boolean {
  return HeapTupleHeaderIsDatum(tup) && tup.$m.getI32(tup.$o /* t_choice.t_datum.datum_len_ */) !== 0;
}

/**
 * Is the tuple a versioned datum tuple?
 *
 * RECORDOID datums are never versioned.  Neither are datums whose t_ctid has
 * been overwritten, e.g. by FDWs storing a real TID there.
 */
export function HeapTupleHeaderIsVersionedDatum(tup: HeapTupleHeaderData): boolean {
  return HeapTupleHeaderIsDatum(tup) && ItemPointerGetOffsetNumberNoCheck(tup.t_ctid) === VersionedDatumOffsetNumber;
}

export function HeapTupleHeaderSetVersion(tup: HeapTupleHeaderData, version: XLogRecPtr): void {
  const version_high: number = shr64(version, 32) >>> 0;
  const version_low: number = version >>> 0;
  tup.$m.setI32(tup.$o + 4 /* t_choice.t_datum.datum_typmod */, version_low | 0);
  ItemPointerSetBlockNumber(tup.t_ctid, version_high);
  ItemPointerSetOffsetNumber(tup.t_ctid, VersionedDatumOffsetNumber);
}

export function HeapTupleHeaderGetVersion(tup: HeapTupleHeaderData): XLogRecPtr {
  let version: XLogRecPtr = 0;
  let version_low: number = 0;
  let version_high: number = 0;
  version_low = tup.$m.getI32(tup.$o + 4 /* t_choice.t_datum.datum_typmod */) >>> 0;
  version_high = ItemPointerGetBlockNumberNoCheck(tup.t_ctid);
  version = Number(BigInt.asUintN(64, BigInt(version_high) << 32n) | BigInt(version_low));
  return version;
}

/**
 * Note that we stop considering a tuple HOT-updated as soon as it is known
 * aborted or the would-be updating transaction is known aborted.  For best
 * efficiency, check tuple visibility before using this function, so that the
 * INVALID bits will be as up to date as possible.
 */
export function HeapTupleHeaderIsHotUpdated(tup: HeapTupleHeaderData): boolean {
  return (tup.t_infomask2 & HEAP_HOT_UPDATED) !== 0 && (tup.t_infomask & HEAP_XMAX_INVALID) === 0 && !HeapTupleHeaderXminInvalid(tup);
}

export function HeapTupleHeaderSetHotUpdated(tup: HeapTupleHeaderData): void {
  tup.t_infomask2 |= HEAP_HOT_UPDATED;
}

export function HeapTupleHeaderClearHotUpdated(tup: HeapTupleHeaderData): void {
  tup.t_infomask2 &= ~HEAP_HOT_UPDATED;
}

export function HeapTupleHeaderIsHeapOnly(tup: HeapTupleHeaderData): boolean {
  return (tup.t_infomask2 & HEAP_ONLY_TUPLE) !== 0;
}

export function HeapTupleHeaderSetHeapOnly(tup: HeapTupleHeaderData): void {
  tup.t_infomask2 |= HEAP_ONLY_TUPLE;
}

export function HeapTupleHeaderClearHeapOnly(tup: HeapTupleHeaderData): void {
  tup.t_infomask2 &= ~HEAP_ONLY_TUPLE;
}

/**
 * BITMAPLEN(NATTS) -
 *   Computes size of null bitmap given number of data columns.
 */
export function BITMAPLEN(NATTS: number): number {
  return Math.trunc((NATTS + 7) / 8);
}

export function HeapTupleHeaderHasMatch(tup: MinimalTupleData): boolean {
  return (tup.t_infomask2 & HEAP_TUPLE_HAS_MATCH) !== 0;
}

export function HeapTupleHeaderSetMatch(tup: MinimalTupleData): void {
  tup.t_infomask2 |= HEAP_TUPLE_HAS_MATCH;
}

export function HeapTupleHeaderClearMatch(tup: MinimalTupleData): void {
  tup.t_infomask2 &= ~HEAP_TUPLE_HAS_MATCH;
}

/** GETSTRUCT - given a HeapTuple pointer, return address of the user data */
export function GETSTRUCT(tuple: HeapTupleData): any {
  return tuple.t_data.$add(tuple.t_data.t_hoff);
}

export function HeapTupleHasNulls(tuple: HeapTupleData): boolean {
  return (tuple.t_data.t_infomask & HEAP_HASNULL) !== 0;
}

export function HeapTupleNoNulls(tuple: HeapTupleData): boolean {
  return !HeapTupleHasNulls(tuple);
}

export function HeapTupleHasVarWidth(tuple: HeapTupleData): boolean {
  return (tuple.t_data.t_infomask & HEAP_HASVARWIDTH) !== 0;
}

export function HeapTupleHasExternal(tuple: HeapTupleData): boolean {
  return (tuple.t_data.t_infomask & HEAP_HASEXTERNAL) !== 0;
}

export function HeapTupleIsHotUpdated(tuple: HeapTupleData): boolean {
  return HeapTupleHeaderIsHotUpdated(tuple.t_data);
}

export function HeapTupleSetHotUpdated(tuple: HeapTupleData): void {
  HeapTupleHeaderSetHotUpdated(tuple.t_data);
}

export function HeapTupleClearHotUpdated(tuple: HeapTupleData): void {
  HeapTupleHeaderClearHotUpdated(tuple.t_data);
}

export function HeapTupleIsHeapOnly(tuple: HeapTupleData): boolean {
  return HeapTupleHeaderIsHeapOnly(tuple.t_data);
}

export function HeapTupleSetHeapOnly(tuple: HeapTupleData): void {
  HeapTupleHeaderSetHeapOnly(tuple.t_data);
}

export function HeapTupleClearHeapOnly(tuple: HeapTupleData): void {
  HeapTupleHeaderClearHeapOnly(tuple.t_data);
}

/**
 * fastgetattr
 *   Fetch a user attribute's value as a Datum (might be either a
 *   value, or a pointer into the data area of the tuple).
 *
 *   This must not be used when a system attribute might be requested.
 *   Furthermore, the passed attnum MUST be valid.  Use heap_getattr()
 *   instead, if in doubt.
 *
 *   This gets called many times, so we macro the cacheable and NULL
 *   lookups, and call nocachegetattr() for the rest.
 */
export function fastgetattr(tup: HeapTupleData, attnum: number, tupleDesc: TupleDescData, isnull: Arr<boolean>): Datum {
  isnull[0] = false;
  if (HeapTupleNoNulls(tup)) {
    let att: CompactAttribute = null;
    att = TupleDescCompactAttr(tupleDesc, attnum - 1);
    if (att.attcacheoff >= 0) {
      return fetch_att(tup.t_data.$add(tup.t_data.t_hoff + att.attcacheoff), att.attbyval, att.attlen);
    } else {
      return nocachegetattr(tup, attnum, tupleDesc);
    }
  } else {
    if (att_isnull(attnum - 1, tup.t_data.t_bits)) {
      isnull[0] = true;
      return 0;
    } else {
      return nocachegetattr(tup, attnum, tupleDesc);
    }
  }
}

/**
 * heap_getattr
 *   Extract an attribute of a heap tuple and return it as a Datum.
 *   This works for either system or user attributes.  The given attnum
 *   is properly range-checked.
 *
 *   If the field in question has a NULL value, we return a zero Datum
 *   and set *isnull == true.  Otherwise, we set *isnull == false.
 *
 *   <tup> is the pointer to the heap tuple.  <attnum> is the attribute
 *   number of the column (field) caller wants.  <tupleDesc> is a
 *   pointer to the structure describing the row and all its fields.
 */
export function heap_getattr(tup: HeapTupleData, attnum: number, tupleDesc: TupleDescData, isnull: Arr<boolean>): Datum {
  if (HeapTupleHeaderIsVersionedDatum(tup.t_data)) {
    heap_datum_check(tup.t_data, tupleDesc);
  }
  if (attnum > 0) {
    if (attnum > (tup.t_data.t_infomask2 & 0x7ff)) {
      return getmissingattr(tupleDesc, attnum, isnull);
    } else {
      return fastgetattr(tup, attnum, tupleDesc, isnull);
    }
  } else {
    return heap_getsysattr(tup, attnum, tupleDesc, isnull);
  }
}

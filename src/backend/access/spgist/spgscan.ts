// spgscan.c
//   routines for scanning SP-GiST indexes
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//     src/backend/access/spgist/spgscan.c
import { heap_form_tuple } from '../common/heaptuple.ts';
import { FreeTupleDesc } from '../common/tupdesc.ts';
import { RelationGetIndexScan } from '../index/genam.ts';
import { index_getprocinfo, index_store_float8_orderby_distances } from '../index/indexam.ts';
import { getSpGistTupleDesc, initSpGistState, spgDeformLeafTuple, spgExtractNodeLabels, spgGetCache } from './spgutils.ts';
import { pairingheap_add, pairingheap_allocate, pairingheap_remove_first } from '../../lib/pairingheap.ts';
import { tbm_add_tuples } from '../../nodes/tidbitmap.ts';
import { BufferGetBlockNumber, ReadBuffer, UnlockReleaseBuffer } from '../../storage/buffer/bufmgr.ts';
import { pgstat_assoc_relation } from '../../utils/activity/pgstat_relation.ts';
import { datumCopy } from '../../utils/adt/datum.ts';
import { get_func_rettype } from '../../utils/cache/lsyscache.ts';
import { FunctionCall2Coll, fmgr_info_copy } from '../../utils/fmgr/fmgr.ts';
import { CurrentMemoryContext, MemoryContextDelete, MemoryContextReset } from '../../utils/mmgr/mcxt.ts';
import { IndexOrderByDistance } from '../../../include/access/genam.ts';
import { IndexAttributeBitMapData, IndexTupleData } from '../../../include/access/itup.ts';
import { IndexTupleSize } from '../../../include/access/itup.inline.ts';
import { ForwardScanDirection } from '../../../include/access/sdir.ts';
import { SK_ISNULL, SK_SEARCHNOTNULL, SK_SEARCHNULL, ScanKeyData } from '../../../include/access/skey.ts';
import { SPGIST_INNER_CONSISTENT_PROC, SPGIST_LEAF_CONSISTENT_PROC, spgInnerConsistentIn, spgInnerConsistentOut, spgLeafConsistentIn, spgLeafConsistentOut } from '../../../include/access/spgist.ts';
import { SPGIST_DEAD, SPGIST_LIVE, SPGIST_NULL_BLKNO, SPGIST_REDIRECT, SPGIST_ROOT_BLKNO, SpGistDeadTupleData, SpGistInnerTupleData, SpGistLeafTupleData, SpGistPageOpaqueData, SpGistScanOpaqueData, SpGistSearchItem, spgKeyColumn } from '../../../include/access/spgist_private.ts';
import { InvalidBuffer } from '../../../include/storage/buf.ts';
import { BUFFER_LOCK_SHARE } from '../../../include/storage/bufmgr.ts';
import { BufferGetPage, LockBuffer } from '../../../include/storage/bufmgr.inline.ts';
import { PageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageGetItem, PageGetItemId, PageGetMaxOffsetNumber, PageValidateSpecialPointer } from '../../../include/storage/bufpage.inline.ts';
import { ItemPointerData } from '../../../include/storage/itemptr.ts';
import { ItemPointerGetBlockNumber, ItemPointerGetOffsetNumber, ItemPointerIsValid, ItemPointerSet } from '../../../include/storage/itemptr.inline.ts';
import { FirstOffsetNumber, InvalidOffsetNumber } from '../../../include/storage/off.ts';
import { get_float8_infinity } from '../../../include/utils/float.inline.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Ptr, allocObjs, allocOf, arrAt, containerOf, copyAs, copyNumbers, fillAs, memcpy, newArray, numbers, setPlain, sizeof, typed } from '../../../runtime/c.ts';
import { DatumGetBool, DatumGetPointer, fetch_att, getDatum8 } from '../../../runtime/datum.ts';
import { elog } from '../../../runtime/error.ts';
import { AllocSetContextCreateInternal, pfree } from '../../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../../runtime/process.ts';
import type { TIDBitmap } from '../../nodes/tidbitmap.ts';
import type { IndexScanDescData } from '../../../include/access/relscan.ts';
import type { ScanDirection } from '../../../include/access/sdir.ts';
import type { SpGistCache } from '../../../include/access/spgist_private.ts';
import type { pairingheap_node } from '../../../include/lib/pairingheap.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

export type SpGistSpecialOffsetNumbers = number;
export const SpGistBreakOffsetNumber: number = 0;
export const SpGistRedirectOffsetNumber: number = 2049;
export const SpGistErrorOffsetNumber: number = 2050;

export type storeRes_func = (a0: SpGistScanOpaqueData, a1: ItemPointerData, a2: Datum, a3: boolean, a4: SpGistLeafTupleData, a5: boolean, a6: boolean, a7: Arr<number>) => void;

/** For error reports. */
const $c = 'spgscan.c';

/**
 * Pairing heap comparison function for the SpGistSearchItem queue.
 * KNN-searches currently only support NULLS LAST.  So, preserve this logic
 * here.
 */
export function pairingheap_SpGistSearchItem_cmp(a: pairingheap_node, b: pairingheap_node, arg: any): number {
  const sa: SpGistSearchItem = containerOf(a, SpGistSearchItem, 0);
  const sb: SpGistSearchItem = containerOf(b, SpGistSearchItem, 0);
  const so: SpGistScanOpaqueData = arg;
  let i: number = 0;
  if (sa.isNull) {
    if (!sb.isNull) {
      return -1;
    }
  } else if (sb.isNull) {
    return 1;
  } else {
    // Order according to distance comparison
    for (i = 0; i < so.numberOfNonNullOrderBys; i++) {
      if (Number.isNaN(sa.distances[i]) && Number.isNaN(sb.distances[i])) {
        continue;
      }
      // NaN == NaN
      if (Number.isNaN(sa.distances[i])) {
        return -1; // NaN > number
      }
      if (Number.isNaN(sb.distances[i])) {
        return 1; // number < NaN
      }
      if (sa.distances[i] !== sb.distances[i]) {
        return sa.distances[i] < sb.distances[i] ? 1 : -1;
      }
    }
  }
  // Leaf items go before inner pages, to ensure a depth-first search
  if (sa.isLeaf && !sb.isLeaf) {
    return 1;
  }
  if (!sa.isLeaf && sb.isLeaf) {
    return -1;
  }
  return 0;
}

export function spgFreeSearchItem(so: SpGistScanOpaqueData, item: SpGistSearchItem): void {
  // value is of type attType if isLeaf, else of type attLeafType
  // (no, that is not backwards; yes, it's confusing)
  if (!(item.isLeaf ? so.attType.attbyval : so.attLeafType.attbyval) && DatumGetPointer(item.value) !== null) {
    pfree(DatumGetPointer(item.value));
  }
  if (item.leafTuple) {
    pfree(item.leafTuple);
  }
  if (item.traversalValue) {
    pfree(item.traversalValue);
  }
  pfree(item);
}

/**
 * Add SpGistSearchItem to queue
 *
 * Called in queue context
 */
export function spgAddSearchItemToQueue(so: SpGistScanOpaqueData, item: SpGistSearchItem): void {
  pairingheap_add(so.scanQueue, item.phNode);
}

export function spgAllocSearchItem(so: SpGistScanOpaqueData, isnull: boolean, distances: Arr<number>): SpGistSearchItem {
  // allocate distance array only for non-NULL items
  const item: SpGistSearchItem = allocOf(SpGistSearchItem, 64 /* distances */ + 8 * (isnull ? 0 : so.numberOfNonNullOrderBys));
  item.isNull = isnull;
  if (!isnull && so.numberOfNonNullOrderBys > 0) {
    copyNumbers(item.distances, 0, distances, 0, "f64", 8 * so.numberOfNonNullOrderBys);
  }
  return item;
}

export function spgAddStartItem(so: SpGistScanOpaqueData, isnull: boolean): void {
  const startEntry: SpGistSearchItem = spgAllocSearchItem(so, isnull, so.zeroDistances);
  ItemPointerSet(startEntry.heapPtr, (isnull ? SPGIST_NULL_BLKNO : SPGIST_ROOT_BLKNO) >>> 0, FirstOffsetNumber);
  startEntry.isLeaf = false;
  startEntry.level = 0;
  startEntry.value = 0;
  startEntry.leafTuple = null;
  startEntry.traversalValue = null;
  startEntry.recheck = false;
  startEntry.recheckDistances = false;
  spgAddSearchItemToQueue(so, startEntry);
}

/**
 * Initialize queue to search the root page, resetting
 * any previously active scan
 */
export function resetSpGistScanOpaque(so: SpGistScanOpaqueData): void {
  let oldCtx: MemoryContextData = null;
  MemoryContextReset(so.traversalCxt);
  oldCtx = MemoryContextSwitchTo(so.traversalCxt);
  // initialize queue only for distance-ordered scans
  so.scanQueue = pairingheap_allocate(pairingheap_SpGistSearchItem_cmp, so);
  if (so.searchNulls) {
    // Add a work item to scan the null index entries
    spgAddStartItem(so, true);
  }
  if (so.searchNonNulls) {
    // Add a work item to scan the non-null index entries
    spgAddStartItem(so, false);
  }
  MemoryContextSwitchTo(oldCtx);
  if (so.numberOfOrderBys > 0) {
    // Must pfree distances to avoid memory leak
    let i: number = 0;
    for (i = 0; i < so.nPtrs; i++) {
      if (so.distances[i]) {
        pfree(so.distances[i]);
      }
    }
  }
  if (so.want_itup) {
    // Must pfree reconstructed tuples to avoid memory leak
    let i: number = 0;
    for (i = 0; i < so.nPtrs; i++) {
      pfree(so.reconTups[i]);
    }
  }
  so.iPtr = so.nPtrs = 0;
}

/**
 * Prepare scan keys in SpGistScanOpaque from caller-given scan keys
 *
 * Sets searchNulls, searchNonNulls, numberOfKeys, keyData fields of *so.
 *
 * The point here is to eliminate null-related considerations from what the
 * opclass consistent functions need to deal with.  We assume all SPGiST-
 * indexable operators are strict, so any null RHS value makes the scan
 * condition unsatisfiable.  We also pull out any IS NULL/IS NOT NULL
 * conditions; their effect is reflected into searchNulls/searchNonNulls.
 */
export function spgPrepareScanKeys(scan: IndexScanDescData): void {
  const so: SpGistScanOpaqueData = scan.opaque;
  let qual_ok: boolean = false;
  let haveIsNull: boolean = false;
  let haveNotNull: boolean = false;
  let nkeys: number = 0;
  let i: number = 0;
  so.numberOfOrderBys = scan.numberOfOrderBys;
  so.orderByData = scan.orderByData;
  if (so.numberOfOrderBys <= 0) {
    so.numberOfNonNullOrderBys = 0;
  } else {
    let j: number = 0;
    // Remove all NULL keys, but remember their offsets in the original
    // array.
    for (i = 0; i < scan.numberOfOrderBys; i++) {
      const skey: ScanKeyData = ScanKeyData.at(so.orderByData, i);
      if (skey.sk_flags & SK_ISNULL) {
        so.nonNullOrderByOffsets[i] = -1;
      } else {
        if (i !== j) {
          ScanKeyData.at(so.orderByData, j).$set(skey);
        }
        so.nonNullOrderByOffsets[i] = j++;
      }
    }
    so.numberOfNonNullOrderBys = j;
  }
  if (scan.numberOfKeys <= 0) {
    // If no quals, whole-index scan is required
    so.searchNulls = true;
    so.searchNonNulls = true;
    so.numberOfKeys = 0;
    return;
  }
  // Examine the given quals
  qual_ok = true;
  haveIsNull = haveNotNull = false;
  nkeys = 0;
  for (i = 0; i < scan.numberOfKeys; i++) {
    const skey: ScanKeyData = ScanKeyData.at(scan.keyData, i);
    if (skey.sk_flags & SK_SEARCHNULL) {
      haveIsNull = true;
    } else if (skey.sk_flags & SK_SEARCHNOTNULL) {
      haveNotNull = true;
    } else if (skey.sk_flags & SK_ISNULL) {
      // ordinary qual with null argument - unsatisfiable
      qual_ok = false;
      break;
    } else {
      // ordinary qual, propagate into so->keyData
      ScanKeyData.at(so.keyData, nkeys++).$set(skey);
      // this effectively creates a not-null requirement
      haveNotNull = true;
    }
  }
  // IS NULL in combination with something else is unsatisfiable
  if (haveIsNull && haveNotNull) {
    qual_ok = false;
  }
  // Emit results
  if (qual_ok) {
    so.searchNulls = haveIsNull;
    so.searchNonNulls = haveNotNull;
    so.numberOfKeys = nkeys;
  } else {
    so.searchNulls = false;
    so.searchNonNulls = false;
    so.numberOfKeys = 0;
  }
}

export function spgbeginscan(rel: RelationData, keysz: number, orderbysz: number): IndexScanDescData {
  let scan: IndexScanDescData = null;
  let so: SpGistScanOpaqueData = null;
  let i: number = 0;
  scan = RelationGetIndexScan(rel, keysz, orderbysz);
  so = new SpGistScanOpaqueData();
  if (keysz > 0) {
    so.keyData = allocObjs(ScanKeyData, keysz);
  } else {
    so.keyData = null;
  }
  initSpGistState(so, scan.indexRelation);
  so.tempCxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("SP-GiST search temporary context"), 0, 8192, 8388608);
  so.traversalCxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("SP-GiST traversal-value context"), 0, 8192, 8388608);
  // Set up reconTupDesc and xs_hitupdesc in case it's an index-only scan,
  // making sure that the key column is shown as being of type attType.
  // (It's rather annoying to do this work when it might be wasted, but for
  // most opclasses we can re-use the index reldesc instead of making one.)
  so.reconTupDesc = scan.xs_hitupdesc = getSpGistTupleDesc(rel, so.attType);
  // Allocate various arrays needed for order-by scans
  if (scan.numberOfOrderBys > 0) {
    // This will be filled in spgrescan, but allocate the space here
    so.orderByTypes = numbers(Uint32Array, scan.numberOfOrderBys);
    so.nonNullOrderByOffsets = numbers(Int32Array, scan.numberOfOrderBys);
    // These arrays have constant contents, so we can fill them now
    so.zeroDistances = numbers(Float64Array, scan.numberOfOrderBys);
    so.infDistances = numbers(Float64Array, scan.numberOfOrderBys);
    for (i = 0; i < scan.numberOfOrderBys; i++) {
      so.zeroDistances[i] = 0;
      so.infDistances[i] = get_float8_infinity();
    }
    scan.xs_orderbyvals = newArray<Datum>(scan.numberOfOrderBys, 0);
    scan.xs_orderbynulls = newArray(scan.numberOfOrderBys, false);
    fillAs(scan.xs_orderbynulls, "bool", 1, 1 * scan.numberOfOrderBys);
  }
  fmgr_info_copy(so.innerConsistentFn, index_getprocinfo(rel, 1, SPGIST_INNER_CONSISTENT_PROC), CurrentMemoryContext);
  fmgr_info_copy(so.leafConsistentFn, index_getprocinfo(rel, 1, SPGIST_LEAF_CONSISTENT_PROC), CurrentMemoryContext);
  so.indexCollation = rel.rd_indcollation[0];
  scan.opaque = so;
  return scan;
}

export function spgrescan(scan: IndexScanDescData, scankey: ScanKeyData, nscankeys: number, orderbys: ScanKeyData, norderbys: number): void {
  const so: SpGistScanOpaqueData = scan.opaque;
  // copy scankeys into local storage
  if (scankey !== null && scan.numberOfKeys > 0) {
    copyAs(scan.keyData, "obj", scankey, "obj", scan.numberOfKeys * ScanKeyData.$size);
  }
  // initialize order-by data if needed
  if (orderbys !== null && scan.numberOfOrderBys > 0) {
    let i: number = 0;
    copyAs(scan.orderByData, "obj", orderbys, "obj", scan.numberOfOrderBys * ScanKeyData.$size);
    for (i = 0; i < scan.numberOfOrderBys; i++) {
      const skey: ScanKeyData = ScanKeyData.at(scan.orderByData, i);
      // Look up the datatype returned by the original ordering
      // operator. SP-GiST always uses a float8 for the distance
      // function, but the ordering operator could be anything else.
      //
      // XXX: The distance function is only allowed to be lossy if the
      // ordering operator's result type is float4 or float8.  Otherwise
      // we don't know how to return the distance to the executor.  But
      // we cannot check that here, as we won't know if the distance
      // function is lossy until it returns *recheck = true for the
      // first time.
      so.orderByTypes[i] = get_func_rettype(skey.sk_func.fn_oid);
    }
  }
  // preprocess scankeys, set up the representation in *so
  spgPrepareScanKeys(scan);
  // set up starting queue entries
  resetSpGistScanOpaque(so);
  // count an indexscan for stats
  if (scan.indexRelation.pgstat_info !== null ? 1 : scan.indexRelation.pgstat_enabled ? (pgstat_assoc_relation(scan.indexRelation), 1) : 0) {
    scan.indexRelation.pgstat_info.counts.numscans++;
  }
  if (scan.instrument) {
    scan.instrument.nsearches++;
  }
}

export function spgendscan(scan: IndexScanDescData): void {
  const so: SpGistScanOpaqueData = scan.opaque;
  MemoryContextDelete(so.tempCxt);
  MemoryContextDelete(so.traversalCxt);
  if (so.keyData) {
    pfree(so.keyData);
  }
  if (so.leafTupDesc !== null && so.leafTupDesc !== so.index.rd_att) {
    FreeTupleDesc(so.leafTupDesc);
  }
  if (so.deadTupleStorage) {
    pfree(so.deadTupleStorage);
  }
  if (scan.numberOfOrderBys > 0) {
    pfree(typed(so.orderByTypes, "u32"));
    pfree(typed(so.nonNullOrderByOffsets, "i32"));
    pfree(typed(so.zeroDistances, "f64"));
    pfree(typed(so.infDistances, "f64"));
    pfree(scan.xs_orderbyvals);
    pfree(typed(scan.xs_orderbynulls, "bool"));
  }
  pfree(so);
}

/** Leaf SpGistSearchItem constructor, called in queue context */
export function spgNewHeapItem(so: SpGistScanOpaqueData, level: number, leafTuple: SpGistLeafTupleData, leafValue: Datum, recheck: boolean, recheckDistances: boolean, isnull: boolean, distances: Arr<number>): SpGistSearchItem {
  const item: SpGistSearchItem = spgAllocSearchItem(so, isnull, distances);
  item.level = level;
  setPlain(item.heapPtr, leafTuple.heapPtr, 6);
  // If we need the reconstructed value, copy it to queue cxt out of tmp
  // cxt.  Caution: the leaf_consistent method may not have supplied a value
  // if we didn't ask it to, and mildly-broken methods might supply one of
  // the wrong type.  The correct leafValue type is attType not leafType.
  if (so.want_itup) {
    item.value = isnull ? 0 : datumCopy(leafValue, so.attType.attbyval, so.attType.attlen);
    // If we're going to need to reconstruct INCLUDE attributes, store the
    // whole leaf tuple so we can get the INCLUDE attributes out of it.
    if (so.leafTupDesc.natts > 1) {
      item.leafTuple = SpGistLeafTupleData.palloc(leafTuple.size);
      memcpy(item.leafTuple, leafTuple, leafTuple.size);
    } else {
      item.leafTuple = null;
    }
  } else {
    item.value = 0;
    item.leafTuple = null;
  }
  item.traversalValue = null;
  item.isLeaf = true;
  item.recheck = recheck;
  item.recheckDistances = recheckDistances;
  return item;
}

/**
 * Test whether a leaf tuple satisfies all the scan keys
 *
 * *reportedSome is set to true if:
 *   the scan is not ordered AND the item satisfies the scankeys
 */
export function spgLeafTest(so: SpGistScanOpaqueData, item: SpGistSearchItem, leafTuple: SpGistLeafTupleData, isnull: boolean, reportedSome: Arr<boolean>, storeRes: (a0: SpGistScanOpaqueData, a1: ItemPointerData, a2: Datum, a3: boolean, a4: SpGistLeafTupleData, a5: boolean, a6: boolean, a7: Arr<number>) => void): boolean {
  let leafValue: Datum = 0;
  let distances: Arr<number> = null;
  let result: boolean = false;
  let recheck: boolean = false;
  let recheckDistances: boolean = false;
  if (isnull) {
    // Should not have arrived on a nulls page unless nulls are wanted
    leafValue = 0;
    distances = null;
    recheck = false;
    recheckDistances = false;
    result = true;
  } else {
    // use temp context for calling leaf_consistent
    const oldCxt: MemoryContextData = MemoryContextSwitchTo(so.tempCxt);
    const in_ = new spgLeafConsistentIn();
    in_.scankeys = so.keyData;
    in_.nkeys = so.numberOfKeys;
    in_.orderbys = so.orderByData;
    in_.norderbys = so.numberOfNonNullOrderBys; // else reconstructedValue would be wrong type
    in_.reconstructedValue = item.value;
    in_.traversalValue = item.traversalValue;
    in_.level = item.level;
    in_.returnData = so.want_itup;
    in_.leafDatum = fetch_att(leafTuple.$add((leafTuple.t_info & 0x8000 ? 1 : 0) ? 16 : 16), so.attLeafType.attbyval, so.attLeafType.attlen);
    const out = new spgLeafConsistentOut();
    out.leafValue = 0;
    out.recheck = false;
    out.distances = null;
    out.recheckDistances = false;
    result = DatumGetBool(FunctionCall2Coll(so.leafConsistentFn, so.indexCollation, in_ ?? 0, out ?? 0));
    recheck = out.recheck;
    recheckDistances = out.recheckDistances;
    leafValue = out.leafValue;
    distances = out.distances;
    MemoryContextSwitchTo(oldCxt);
  }
  if (result) {
    // item passes the scankeys
    if (so.numberOfNonNullOrderBys > 0) {
      // the scan is ordered -> add the item to the queue
      const oldCxt: MemoryContextData = MemoryContextSwitchTo(so.traversalCxt);
      const heapItem: SpGistSearchItem = spgNewHeapItem(so, item.level, leafTuple, leafValue, recheck, recheckDistances, isnull, distances);
      spgAddSearchItemToQueue(so, heapItem);
      MemoryContextSwitchTo(oldCxt);
    } else {
      // non-ordered scan, so report the item right away
      storeRes(so, leafTuple.heapPtr, leafValue, isnull, leafTuple, recheck, false, null);
      reportedSome[0] = true;
    }
  }
  return result;
}

/** A bundle initializer for inner_consistent methods */
export function spgInitInnerConsistentIn(in_: spgInnerConsistentIn, so: SpGistScanOpaqueData, item: SpGistSearchItem, innerTuple: SpGistInnerTupleData): void {
  in_.scankeys = so.keyData;
  in_.orderbys = so.orderByData;
  in_.nkeys = so.numberOfKeys;
  in_.norderbys = so.numberOfNonNullOrderBys; // else reconstructedValue would be wrong type
  in_.reconstructedValue = item.value;
  in_.traversalMemoryContext = so.traversalCxt;
  in_.traversalValue = item.traversalValue;
  in_.level = item.level;
  in_.returnData = so.want_itup;
  in_.allTheSame = innerTuple.allTheSame !== 0;
  in_.hasPrefix = (innerTuple.prefixSize | 0) > 0;
  in_.prefixDatum = innerTuple.prefixSize | 0 ? so.attPrefixType.attbyval ? getDatum8(innerTuple.$add(8), so.attPrefixType.attlen) : innerTuple.$add(8) : 0;
  in_.nNodes = innerTuple.nNodes | 0;
  in_.nodeLabels = spgExtractNodeLabels(so, innerTuple);
}

export function spgMakeInnerItem(so: SpGistScanOpaqueData, parentItem: SpGistSearchItem, tuple: IndexTupleData, out: spgInnerConsistentOut, i: number, isnull: boolean, distances: Arr<number>): SpGistSearchItem {
  const item: SpGistSearchItem = spgAllocSearchItem(so, isnull, distances);
  setPlain(item.heapPtr, tuple, 6);
  item.level = out.levelAdds ? parentItem.level + out.levelAdds[i] : parentItem.level;
  // Must copy value out of temp context
  // (recall that reconstructed values are of type leafType)
  item.value = out.reconstructedValues ? datumCopy(out.reconstructedValues[i], so.attLeafType.attbyval, so.attLeafType.attlen) : 0;
  item.leafTuple = null;
  // Elements of out.traversalValues should be allocated in
  // in.traversalMemoryContext, which is actually a long lived context of
  // index scan.
  item.traversalValue = out.traversalValues ? out.traversalValues[i] : null;
  item.isLeaf = false;
  item.recheck = false;
  item.recheckDistances = false;
  return item;
}

export function spgInnerTest(so: SpGistScanOpaqueData, item: SpGistSearchItem, innerTuple: SpGistInnerTupleData, isnull: boolean): void {
  const oldCxt: MemoryContextData = MemoryContextSwitchTo(so.tempCxt);
  const nNodes: number = innerTuple.nNodes | 0;
  let i: number = 0;
  const out = new spgInnerConsistentOut();
  if (!isnull) {
    const in_ = new spgInnerConsistentIn();
    spgInitInnerConsistentIn(in_, so, item, innerTuple);
    // use user-defined inner consistent method
    FunctionCall2Coll(so.innerConsistentFn, so.indexCollation, in_ ?? 0, out ?? 0);
  } else {
    // force all children to be visited
    out.nNodes = nNodes;
    out.nodeNumbers = numbers(Int32Array, nNodes);
    for (i = 0; i < nNodes; i++) {
      out.nodeNumbers[i] = i;
    }
  }
  // If allTheSame, they should all or none of them match
  if ((innerTuple.allTheSame | 0) !== 0 && out.nNodes !== 0 && out.nNodes !== nNodes) {
    throw elog(21, $c, 695, 'spgInnerTest')("inconsistent inner_consistent results for allTheSame inner tuple");
  }
  if (out.nNodes) {
    // collect node pointers
    let node: IndexTupleData = null;
    const nodes: Arr<IndexTupleData> = newArray(nNodes, null);
    for (i = 0, node = IndexTupleData.from(innerTuple, 8 + (innerTuple.prefixSize | 0)); i < (innerTuple.nNodes | 0); i++, node = IndexTupleData.from(node, IndexTupleSize(node))) {
      nodes[i] = node;
    }
    MemoryContextSwitchTo(so.traversalCxt);
    for (i = 0; i < out.nNodes; i++) {
      const nodeN: number = out.nodeNumbers[i];
      let innerItem: SpGistSearchItem = null;
      let distances: Arr<number> = null;
      node = nodes[nodeN];
      if (!ItemPointerIsValid(node)) {
        continue;
      }
      // Use infinity distances if innerConsistentFn() failed to return
      // them or if is a NULL item (their distances are really unused).
      distances = out.distances ? out.distances[i] : so.infDistances;
      innerItem = spgMakeInnerItem(so, item, node, out, i, isnull, distances);
      spgAddSearchItemToQueue(so, innerItem);
    }
  }
  MemoryContextSwitchTo(oldCxt);
}

/** Returns a next item in an (ordered) scan or null if the index is exhausted */
export function spgGetNextQueueItem(so: SpGistScanOpaqueData): SpGistSearchItem {
  if (so.scanQueue.ph_root === null) {
    return null; // Done when both heaps are empty
  }
  // Return item; caller is responsible to pfree it
  return containerOf(pairingheap_remove_first(so.scanQueue), SpGistSearchItem, 0);
}

export function spgTestLeafTuple(so: SpGistScanOpaqueData, item: SpGistSearchItem, page: Ptr, offset: OffsetNumber, isnull: boolean, isroot: boolean, reportedSome: Arr<boolean>, storeRes: (a0: SpGistScanOpaqueData, a1: ItemPointerData, a2: Datum, a3: boolean, a4: SpGistLeafTupleData, a5: boolean, a6: boolean, a7: Arr<number>) => void): OffsetNumber {
  const leafTuple: SpGistLeafTupleData = SpGistLeafTupleData.of(PageGetItem(page, PageGetItemId(page, offset)));
  if ((leafTuple.tupstate | 0) !== SPGIST_LIVE) {
    if (!isroot) { // all tuples on root should be live
      if ((leafTuple.tupstate | 0) === SPGIST_REDIRECT) {
        // redirection tuple should be first in chain
        // transfer attention to redirect point
        setPlain(item.heapPtr, SpGistDeadTupleData.of(leafTuple).pointer, 6);
        return SpGistRedirectOffsetNumber;
      }
      if ((leafTuple.tupstate | 0) === SPGIST_DEAD) {
        // dead tuple should be first in chain
        // No live entries on this page
        return SpGistBreakOffsetNumber;
      }
    }
    // We should not arrive at a placeholder
    throw elog(21, $c, 793, 'spgTestLeafTuple')("unexpected SPGiST tuple state: %d", leafTuple.tupstate | 0);
    return SpGistErrorOffsetNumber;
  }
  spgLeafTest(so, item, leafTuple, isnull, reportedSome, storeRes);
  return (leafTuple.t_info & 0x3fff) & 0xffff;
}

/**
 * Walk the tree and report all tuples passing the scan quals to the storeRes
 * subroutine.
 *
 * If scanWholeIndex is true, we'll do just that.  If not, we'll stop at the
 * next page boundary once we have reported at least one tuple.
 */
export function spgWalk(index: RelationData, so: SpGistScanOpaqueData, scanWholeIndex: boolean, storeRes: (a0: SpGistScanOpaqueData, a1: ItemPointerData, a2: Datum, a3: boolean, a4: SpGistLeafTupleData, a5: boolean, a6: boolean, a7: Arr<number>) => void): void {
  let item: SpGistSearchItem = null;
  let buffer: Buffer = InvalidBuffer;
  const reportedSome = [false];
  while (scanWholeIndex || !reportedSome[0]) {
    item = spgGetNextQueueItem(so);
    if (item === null) {
      break;
    }
    redirect$again: for (;;) {
      // No more items in queue -> done
      // Check for interrupts, just in case of infinite loop
      CHECK_FOR_INTERRUPTS();
      if (item.isLeaf) {
        // We store heap items in the queue only in case of ordered search
        storeRes(so, item.heapPtr, item.value, item.isNull, item.leafTuple, item.recheck, item.recheckDistances, item.distances);
        reportedSome[0] = true;
      } else {
        const blkno: BlockNumber = ItemPointerGetBlockNumber(item.heapPtr);
        let offset: OffsetNumber = ItemPointerGetOffsetNumber(item.heapPtr);
        let page: Ptr = null;
        let isnull: boolean = false;
        if (buffer === InvalidBuffer) {
          buffer = ReadBuffer(index, blkno);
          LockBuffer(buffer, BUFFER_LOCK_SHARE);
        } else if (blkno !== BufferGetBlockNumber(buffer)) {
          UnlockReleaseBuffer(buffer);
          buffer = ReadBuffer(index, blkno);
          LockBuffer(buffer, BUFFER_LOCK_SHARE);
        }
        // else new pointer points to the same page, no work needed
        page = BufferGetPage(buffer);
        isnull = SpGistPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 8 ? true : false;
        if (SpGistPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 4) {
          // Page is a leaf - that is, all its tuples are heap items
          const max: OffsetNumber = PageGetMaxOffsetNumber(page);
          if (blkno === 1 || blkno === 2) {
            // When root is a leaf, examine all its tuples
            for (offset = FirstOffsetNumber; offset <= max; offset++) {
              spgTestLeafTuple(so, item, page, offset, isnull, true, reportedSome, storeRes);
            }
          } else {
            // Normal case: just examine the chain we arrived at
            while (offset !== InvalidOffsetNumber) {
              offset = spgTestLeafTuple(so, item, page, offset, isnull, false, reportedSome, storeRes);
              if (offset === SpGistRedirectOffsetNumber) {
                continue redirect$again;
              }
            }
          }
        } else {
          // page is inner
          const innerTuple: SpGistInnerTupleData = SpGistInnerTupleData.of(PageGetItem(page, PageGetItemId(page, offset)));
          if ((innerTuple.tupstate | 0) !== SPGIST_LIVE) {
            if ((innerTuple.tupstate | 0) === SPGIST_REDIRECT) {
              // transfer attention to redirect point
              setPlain(item.heapPtr, SpGistDeadTupleData.of(innerTuple).pointer, 6);
              continue redirect$again;
            }
            throw elog(21, $c, 905, 'spgWalk')("unexpected SPGiST tuple state: %d", innerTuple.tupstate | 0);
          }
          spgInnerTest(so, item, innerTuple, isnull);
        }
      }
      // done with this scan item
      spgFreeSearchItem(so, item);
      // clear temp context before proceeding to the next one
      MemoryContextReset(so.tempCxt);
      break;
    }
  }
  if (buffer !== InvalidBuffer) {
    UnlockReleaseBuffer(buffer);
  }
}

/** storeRes subroutine for getbitmap case */
export function storeBitmap(so: SpGistScanOpaqueData, heapPtr: ItemPointerData, leafValue: Datum, isnull: boolean, leafTuple: SpGistLeafTupleData, recheck: boolean, recheckDistances: boolean, distances: Arr<number>): void {
  tbm_add_tuples(so.tbm, heapPtr, 1, recheck);
  so.ntids++;
}

export function spggetbitmap(scan: IndexScanDescData, tbm: TIDBitmap): bigint {
  const so: SpGistScanOpaqueData = scan.opaque;
  // Copy want_itup to *so so we don't need to pass it around separately
  so.want_itup = false;
  so.tbm = tbm;
  so.ntids = 0n;
  spgWalk(scan.indexRelation, so, true, storeBitmap);
  return so.ntids;
}

/** storeRes subroutine for gettuple case */
export function storeGettuple(so: SpGistScanOpaqueData, heapPtr: ItemPointerData, leafValue: Datum, isnull: boolean, leafTuple: SpGistLeafTupleData, recheck: boolean, recheckDistances: boolean, nonNullDistances: Arr<number>): void {
  setPlain(ItemPointerData.at(so.heapPtrs, so.nPtrs), heapPtr, 6);
  so.recheck[so.nPtrs] = recheck;
  so.recheckDistances[so.nPtrs] = recheckDistances;
  if (so.numberOfOrderBys > 0) {
    if (isnull || so.numberOfNonNullOrderBys <= 0) {
      so.distances[so.nPtrs] = null;
    } else {
      const distances: IndexOrderByDistance = allocObjs(IndexOrderByDistance, so.numberOfOrderBys);
      let i: number = 0;
      for (i = 0; i < so.numberOfOrderBys; i++) {
        const offset: number = so.nonNullOrderByOffsets[i];
        if (offset >= 0) {
          // Copy non-NULL distance value
          IndexOrderByDistance.at(distances, i).value = nonNullDistances[offset];
          IndexOrderByDistance.at(distances, i).isnull = false;
        } else {
          // Set distance's NULL flag.
          IndexOrderByDistance.at(distances, i).value = 0;
          IndexOrderByDistance.at(distances, i).isnull = true;
        }
      }
      so.distances[so.nPtrs] = distances;
    }
  }
  if (so.want_itup) {
    // Reconstruct index data.  We have to copy the datum out of the temp
    // context anyway, so we may as well create the tuple here.
    const leafIsnulls = newArray(32, false);
    const leafDatums = newArray<Datum>(32, 0);
    // We only need to deform the old tuple if it has INCLUDE attributes
    if (so.leafTupDesc.natts > 1) {
      spgDeformLeafTuple(leafTuple, so.leafTupDesc, leafDatums, leafIsnulls, isnull);
    }
    leafDatums[spgKeyColumn] = leafValue;
    leafIsnulls[spgKeyColumn] = isnull;
    so.reconTups[so.nPtrs] = heap_form_tuple(so.reconTupDesc, leafDatums, leafIsnulls);
  }
  so.nPtrs++;
}

export function spggettuple(scan: IndexScanDescData, dir: ScanDirection): boolean {
  const so: SpGistScanOpaqueData = scan.opaque;
  if ((dir | 0) !== ForwardScanDirection) {
    throw elog(21, $c, 1026, 'spggettuple')("SP-GiST only supports forward scan direction");
  }
  // Copy want_itup to *so so we don't need to pass it around separately
  so.want_itup = scan.xs_want_itup;
  for (;;) {
    if (so.iPtr < so.nPtrs) {
      // continuing to return reported tuples
      setPlain(scan.xs_heaptid, ItemPointerData.at(so.heapPtrs, so.iPtr), 6);
      scan.xs_recheck = so.recheck[so.iPtr];
      scan.xs_hitup = so.reconTups[so.iPtr];
      if (so.numberOfOrderBys > 0) {
        index_store_float8_orderby_distances(scan, so.orderByTypes, so.distances[so.iPtr], so.recheckDistances[so.iPtr]);
      }
      so.iPtr++;
      return true;
    }
    if (so.numberOfOrderBys > 0) {
      // Must pfree distances to avoid memory leak
      let i: number = 0;
      for (i = 0; i < so.nPtrs; i++) {
        if (so.distances[i]) {
          pfree(so.distances[i]);
        }
      }
    }
    if (so.want_itup) {
      // Must pfree reconstructed tuples to avoid memory leak
      let i: number = 0;
      for (i = 0; i < so.nPtrs; i++) {
        pfree(so.reconTups[i]);
      }
    }
    so.iPtr = so.nPtrs = 0;
    spgWalk(scan.indexRelation, so, false, storeGettuple);
    if (so.nPtrs === 0) {
      break;
    }
    // must have completed scan
  }
  return false;
}

export function spgcanreturn(index: RelationData, attno: number): boolean {
  let cache: SpGistCache = null;
  // INCLUDE attributes can always be fetched for index-only scans
  if (attno > 1) {
    return true;
  }
  // We can do it if the opclass config function says so
  cache = spgGetCache(index);
  return cache.canReturnData;
}

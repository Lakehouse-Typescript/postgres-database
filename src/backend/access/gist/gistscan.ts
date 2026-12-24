// gistscan.c
//   routines to manage scans on GiST index relations
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/access/gist/gistscan.c
import { CreateTemplateTupleDesc, TupleDescFinalize, TupleDescInitEntry } from '../common/tupdesc.ts';
import { createTempGistContext, freeGISTstate, initGISTstate } from './gist.ts';
import { RelationGetIndexScan } from '../index/genam.ts';
import { pairingheap_allocate } from '../../lib/pairingheap.ts';
import { float8_cmp_internal } from '../../utils/adt/float.ts';
import { get_func_rettype } from '../../utils/cache/lsyscache.ts';
import { fmgr_info_copy } from '../../utils/fmgr/fmgr.ts';
import { MemoryContextReset } from '../../utils/mmgr/mcxt.ts';
import { IndexOrderByDistance } from '../../../include/access/genam.ts';
import { GISTScanOpaqueData, GISTSearchItem } from '../../../include/access/gist_private.ts';
import { SK_ISNULL, SK_SEARCHNOTNULL, SK_SEARCHNULL, ScanKeyData } from '../../../include/access/skey.ts';
import { TupleDescAttr } from '../../../include/access/tupdesc.inline.ts';
import { InvalidXLogRecPtr } from '../../../include/access/xlogdefs.ts';
import { InvalidBlockNumber } from '../../../include/storage/block.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, allocObjs, containerOf, copyAs, fillAs, newArray, numbers, toInt16 } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import { AllocSetContextCreateInternal, pfree } from '../../../runtime/memory.ts';
import type { GISTSTATE } from '../../../include/access/gist_private.ts';
import type { IndexScanDescData } from '../../../include/access/relscan.ts';
import type { FmgrInfo } from '../../../include/fmgr.ts';
import type { pairingheap_node } from '../../../include/lib/pairingheap.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

/** For error reports. */
const $c = 'gistscan.c';

/** Pairing heap comparison function for the GISTSearchItem queue */
export function pairingheap_GISTSearchItem_cmp(a: pairingheap_node, b: pairingheap_node, arg: any): number {
  const sa: GISTSearchItem = containerOf(a, GISTSearchItem, 0);
  const sb: GISTSearchItem = containerOf(b, GISTSearchItem, 0);
  const scan: IndexScanDescData = arg;
  let i: number = 0;
  // Order according to distance comparison
  for (i = 0; i < scan.numberOfOrderBys; i++) {
    if (sa.distances[i].isnull) {
      if (!sb.distances[i].isnull) {
        return -1;
      }
    } else if (sb.distances[i].isnull) {
      return 1;
    } else {
      const cmp: number = -float8_cmp_internal(sa.distances[i].value, sb.distances[i].value);
      if (cmp !== 0) {
        return cmp;
      }
    }
  }
  // Heap items go before inner pages, to ensure a depth-first search
  if (sa.blkno === 0xffffffff && sb.blkno !== 0xffffffff) {
    return 1;
  }
  if (sa.blkno !== 0xffffffff && sb.blkno === 0xffffffff) {
    return -1;
  }
  return 0;
}

/** Index AM API functions for scanning GiST indexes */
export function gistbeginscan(r: RelationData, nkeys: number, norderbys: number): IndexScanDescData {
  let scan: IndexScanDescData = null;
  let giststate: GISTSTATE = null;
  let so: GISTScanOpaqueData = null;
  let oldCxt: MemoryContextData = null;
  scan = RelationGetIndexScan(r, nkeys, norderbys);
  // First, set up a GISTSTATE with a scan-lifespan memory context
  giststate = initGISTstate(scan.indexRelation);
  // Everything made below is in the scanCxt, or is a child of the scanCxt,
  // so it'll all go away automatically in gistendscan.
  oldCxt = MemoryContextSwitchTo(giststate.scanCxt);
  // initialize opaque data
  so = new GISTScanOpaqueData();
  so.giststate = giststate;
  giststate.tempCxt = createTempGistContext();
  so.queue = null;
  so.queueCxt = giststate.scanCxt; // see gistrescan
  // workspaces with size dependent on numberOfOrderBys:
  so.distances = allocObjs(IndexOrderByDistance, scan.numberOfOrderBys);
  so.qual_ok = true; // in case there are zero keys
  if (scan.numberOfOrderBys > 0) {
    scan.xs_orderbyvals = newArray<Datum>(scan.numberOfOrderBys, 0);
    scan.xs_orderbynulls = newArray(scan.numberOfOrderBys, false);
    fillAs(scan.xs_orderbynulls, "bool", 1, 1 * scan.numberOfOrderBys);
  }
  so.killedItems = null; // until needed
  so.numKilled = 0;
  so.curBlkno = InvalidBlockNumber;
  so.curPageLSN = InvalidXLogRecPtr;
  scan.opaque = so;
  // All fields required for index-only scans are initialized in gistrescan,
  // as we don't know yet if we're doing an index-only scan or not.
  MemoryContextSwitchTo(oldCxt);
  return scan;
}

export function gistrescan(scan: IndexScanDescData, key: ScanKeyData, nkeys: number, orderbys: ScanKeyData, norderbys: number): void {
  // nkeys and norderbys arguments are ignored
  const so: GISTScanOpaqueData = scan.opaque;
  let first_time: boolean = false;
  let i: number = 0;
  let oldCxt: MemoryContextData = null;
  // invalidate any killed items still pending
  so.numKilled = 0;
  // rescan an existing indexscan --- reset state
  so.curBlkno = InvalidBlockNumber;
  so.curPageLSN = InvalidXLogRecPtr;
  // The first time through, we create the search queue in the scanCxt.
  // Subsequent times through, we create the queue in a separate queueCxt,
  // which is created on the second call and reset on later calls.  Thus, in
  // the common case where a scan is only rescan'd once, we just put the
  // queue in scanCxt and don't pay the overhead of making a second memory
  // context.  If we do rescan more than once, the first queue is just left
  // for dead until end of scan; this small wastage seems worth the savings
  // in the common case.
  if (so.queue === null) {
    // first time through
    first_time = true;
  } else if (so.queueCxt === so.giststate.scanCxt) {
    // second time through
    so.queueCxt = AllocSetContextCreateInternal(so.giststate.scanCxt, $("GiST queue context"), 0, 8192, 8388608);
    first_time = false;
  } else {
    // third or later time through
    MemoryContextReset(so.queueCxt);
    first_time = false;
  }
  // If we're doing an index-only scan, on the first call, also initialize a
  // tuple descriptor to represent the returned index tuples and create a
  // memory context to hold them during the scan.
  if (scan.xs_want_itup && scan.xs_hitupdesc === null) {
    let natts: number = 0;
    let nkeyatts: number = 0;
    let attno: number = 0;
    // The storage type of the index can be different from the original
    // datatype being indexed, so we cannot just grab the index's tuple
    // descriptor. Instead, construct a descriptor with the original data
    // types.
    natts = scan.indexRelation.rd_rel.relnatts;
    nkeyatts = scan.indexRelation.rd_index.indnkeyatts;
    so.giststate.fetchTupdesc = CreateTemplateTupleDesc(natts);
    for (attno = 1; attno <= nkeyatts; attno++) {
      TupleDescInitEntry(so.giststate.fetchTupdesc, toInt16(attno), null, scan.indexRelation.rd_opcintype[attno - 1], -1, 0);
    }
    for (; attno <= natts; attno++) {
      // taking opcintype from giststate->tupdesc
      TupleDescInitEntry(so.giststate.fetchTupdesc, toInt16(attno), null, TupleDescAttr(so.giststate.leafTupdesc, attno - 1).atttypid, -1, 0);
    }
    TupleDescFinalize(so.giststate.fetchTupdesc);
    scan.xs_hitupdesc = so.giststate.fetchTupdesc;
    // Also create a memory context that will hold the returned tuples
    so.pageDataCxt = AllocSetContextCreateInternal(so.giststate.scanCxt, $("GiST page data context"), 0, 8192, 8388608);
  }
  // create new, empty pairing heap for search queue
  oldCxt = MemoryContextSwitchTo(so.queueCxt);
  so.queue = pairingheap_allocate(pairingheap_GISTSearchItem_cmp, scan);
  MemoryContextSwitchTo(oldCxt);
  so.firstCall = true;
  // Update scan key, if a new one is given
  if (key !== null && scan.numberOfKeys > 0) {
    let fn_extras: Arr<any> = null;
    // If this isn't the first time through, preserve the fn_extra
    // pointers, so that if the consistentFns are using them to cache
    // data, that data is not leaked across a rescan.
    if (!first_time) {
      fn_extras = newArray(scan.numberOfKeys, null);
      for (i = 0; i < scan.numberOfKeys; i++) {
        fn_extras[i] = ScanKeyData.at(scan.keyData, i).sk_func.fn_extra;
      }
    }
    copyAs(scan.keyData, "obj", key, "obj", scan.numberOfKeys * ScanKeyData.$size);
    // Modify the scan key so that the Consistent method is called for all
    // comparisons. The original operator is passed to the Consistent
    // function in the form of its strategy number, which is available
    // from the sk_strategy field, and its subtype from the sk_subtype
    // field.
    //
    // Next, if any of keys is a NULL and that key is not marked with
    // SK_SEARCHNULL/SK_SEARCHNOTNULL then nothing can be found (ie, we
    // assume all indexable operators are strict).
    so.qual_ok = true;
    for (i = 0; i < scan.numberOfKeys; i++) {
      const skey: ScanKeyData = ScanKeyData.at(scan.keyData, i);
      // Copy consistent support function to ScanKey structure instead
      // of function implementing filtering operator.
      fmgr_info_copy(skey.sk_func, so.giststate.consistentFn[skey.sk_attno - 1], so.giststate.scanCxt);
      // Restore prior fn_extra pointers, if not first time
      if (!first_time) {
        skey.sk_func.fn_extra = fn_extras[i];
      }
      if (skey.sk_flags & SK_ISNULL) {
        if ((skey.sk_flags & (SK_SEARCHNULL | SK_SEARCHNOTNULL)) === 0) {
          so.qual_ok = false;
        }
      }
    }
    if (!first_time) {
      pfree(fn_extras);
    }
  }
  // Update order-by key, if a new one is given
  if (orderbys !== null && scan.numberOfOrderBys > 0) {
    let fn_extras: Arr<any> = null;
    // As above, preserve fn_extra if not first time through
    if (!first_time) {
      fn_extras = newArray(scan.numberOfOrderBys, null);
      for (i = 0; i < scan.numberOfOrderBys; i++) {
        fn_extras[i] = ScanKeyData.at(scan.orderByData, i).sk_func.fn_extra;
      }
    }
    copyAs(scan.orderByData, "obj", orderbys, "obj", scan.numberOfOrderBys * ScanKeyData.$size);
    so.orderByTypes = numbers(Uint32Array, scan.numberOfOrderBys);
    // Modify the order-by key so that the Distance method is called for
    // all comparisons. The original operator is passed to the Distance
    // function in the form of its strategy number, which is available
    // from the sk_strategy field, and its subtype from the sk_subtype
    // field.
    for (i = 0; i < scan.numberOfOrderBys; i++) {
      const skey: ScanKeyData = ScanKeyData.at(scan.orderByData, i);
      const finfo: FmgrInfo = so.giststate.distanceFn[skey.sk_attno - 1];
      // Check we actually have a distance function ...
      if (finfo.fn_oid === 0) {
        throw elog(21, $c, 315, 'gistrescan')("missing support function %d for attribute %d of index \"%s\"", 8, skey.sk_attno, scan.indexRelation.rd_rel.relname.data);
      }
      // Look up the datatype returned by the original ordering
      // operator. GiST always uses a float8 for the distance function,
      // but the ordering operator could be anything else.
      //
      // XXX: The distance function is only allowed to be lossy if the
      // ordering operator's result type is float4 or float8.  Otherwise
      // we don't know how to return the distance to the executor.  But
      // we cannot check that here, as we won't know if the distance
      // function is lossy until it returns *recheck = true for the
      // first time.
      so.orderByTypes[i] = get_func_rettype(skey.sk_func.fn_oid);
      // Copy distance support function to ScanKey structure instead of
      // function implementing ordering operator.
      fmgr_info_copy(skey.sk_func, finfo, so.giststate.scanCxt);
      // Restore prior fn_extra pointers, if not first time
      if (!first_time) {
        skey.sk_func.fn_extra = fn_extras[i];
      }
    }
    if (!first_time) {
      pfree(fn_extras);
    }
  }
  // any previous xs_hitup will have been pfree'd in context resets above
  scan.xs_hitup = null;
}

export function gistendscan(scan: IndexScanDescData): void {
  const so: GISTScanOpaqueData = scan.opaque;
  // invalidate any killed items still pending
  so.numKilled = 0;
  // freeGISTstate is enough to clean up everything made by gistbeginscan,
  // as well as the queueCxt if there is a separate context for it.
  freeGISTstate(so.giststate);
}

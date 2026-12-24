// indexing.c
//   This file contains routines to support indexes defined on system
//   catalogs.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/catalog/indexing.c
import { heap_freetuple } from '../access/common/heaptuple.ts';
import { heap_multi_insert, simple_heap_delete, simple_heap_insert, simple_heap_update } from '../access/heap/heapam.ts';
import { index_insert } from '../access/index/indexam.ts';
import { GetCurrentCommandId } from '../access/transam/xact.ts';
import { FormIndexDatum } from './index.ts';
import { ExecCloseIndices, ExecOpenIndices } from '../executor/execIndexing.ts';
import { ExecDropSingleTupleTableSlot, ExecFetchSlotHeapTuple, ExecStoreHeapTuple, MakeSingleTupleTableSlot, TTSOpsHeapTuple } from '../executor/execTuples.ts';
import { UNIQUE_CHECK_NO, UNIQUE_CHECK_YES } from '../../include/access/genam.ts';
import { HeapTupleIsHeapOnly } from '../../include/access/htup_details.inline.ts';
import { TU_All, TU_Summarizing } from '../../include/access/tableam.ts';
import { ResultRelInfo } from '../../include/nodes/execnodes.ts';
import { T_ResultRelInfo } from '../../include/nodes/nodes.ts';
import { Arr, Datum, makeNode, newArray } from '../../runtime/c.ts';
import { pfree } from '../../runtime/memory.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { TU_UpdateIndexes } from '../../include/access/tableam.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { IndexInfo } from '../../include/nodes/execnodes.ts';
import type { ItemPointerData } from '../../include/storage/itemptr.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/**
 * CatalogOpenIndexes - open the indexes on a system catalog.
 *
 * When inserting or updating tuples in a system catalog, call this
 * to prepare to update the indexes for the catalog.
 *
 * In the current implementation, we share code for opening/closing the
 * indexes with execUtils.c.  But we do not use ExecInsertIndexTuples,
 * because we don't want to create an EState.  This implies that we
 * do not support partial or expressional indexes on system catalogs,
 * nor can we support generalized exclusion constraints.
 * This could be fixed with localized changes here if we wanted to pay
 * the extra overhead of building an EState.
 */
export function CatalogOpenIndexes(heapRel: RelationData): ResultRelInfo {
  let resultRelInfo: ResultRelInfo = null;
  resultRelInfo = makeNode(ResultRelInfo, T_ResultRelInfo);
  resultRelInfo.ri_RangeTableIndex = 0; // dummy
  resultRelInfo.ri_RelationDesc = heapRel;
  resultRelInfo.ri_TrigDesc = null; // we don't fire triggers
  ExecOpenIndices(resultRelInfo, false);
  return resultRelInfo;
}

/** CatalogCloseIndexes - clean up resources allocated by CatalogOpenIndexes */
export function CatalogCloseIndexes(indstate: ResultRelInfo): void {
  ExecCloseIndices(indstate);
  pfree(indstate);
}

/**
 * CatalogIndexInsert - insert index entries for one catalog tuple
 *
 * This should be called for each inserted or updated catalog tuple.
 *
 * This is effectively a cut-down version of ExecInsertIndexTuples.
 */
export function CatalogIndexInsert(indstate: ResultRelInfo, heapTuple: HeapTupleData, updateIndexes: TU_UpdateIndexes): void {
  let i: number = 0;
  let numIndexes: number = 0;
  let relationDescs: Arr<RelationData> = null;
  let heapRelation: RelationData = null;
  let slot: TupleTableSlot = null;
  let indexInfoArray: Arr<IndexInfo> = null;
  const onlySummarized: boolean = updateIndexes === TU_Summarizing;
  // HOT update does not require index inserts. But with asserts enabled we
  // want to check that it'd be legal to currently insert into the
  // table/index.
  if (HeapTupleIsHeapOnly(heapTuple) && !onlySummarized) {
    return;
  }
  // When only updating summarized indexes, the tuple has to be HOT.
  // Get information from the state structure.  Fall out if nothing to do.
  numIndexes = indstate.ri_NumIndices;
  if (numIndexes === 0) {
    return;
  }
  relationDescs = indstate.ri_IndexRelationDescs;
  indexInfoArray = indstate.ri_IndexRelationInfo;
  heapRelation = indstate.ri_RelationDesc;
  // Need a slot to hold the tuple being examined
  slot = MakeSingleTupleTableSlot(heapRelation.rd_att, TTSOpsHeapTuple);
  ExecStoreHeapTuple(heapTuple, slot, false);
  const isnull = newArray(32, false);
  const values = newArray<Datum>(32, 0);
  // for each index, form and insert the index tuple
  for (i = 0; i < numIndexes; i++) {
    let indexInfo: IndexInfo = null;
    let index: RelationData = null;
    indexInfo = indexInfoArray[i];
    index = relationDescs[i];
    // If the index is marked as read-only, ignore it
    if (!indexInfo.ii_ReadyForInserts) {
      continue;
    }
    // Expressional and partial indexes on system catalogs are not
    // supported, nor exclusion constraints, nor deferred uniqueness
    // see earlier check above
    // USE_ASSERT_CHECKING
    // Skip insertions into non-summarizing indexes if we only need to
    // update summarizing indexes.
    if (onlySummarized && !indexInfo.ii_Summarizing) {
      continue;
    }
    // FormIndexDatum fills in its values and isnull parameters with the
    // appropriate values for the column(s) of the index.
    FormIndexDatum(indexInfo, slot, null, values, isnull);
    // no expression eval to do
    // The index AM does the rest.
    index_insert(index, values, isnull, heapTuple.t_self, heapRelation, (index.rd_index.indisunique ? UNIQUE_CHECK_YES : UNIQUE_CHECK_NO) >>> 0, false, indexInfo);
    // index relation
    // array of index Datums
    // is-null flags
    // tid of heap tuple
  }
  ExecDropSingleTupleTableSlot(slot);
}

// Subroutine to verify that catalog constraints are honored.
//
// Tuples inserted via CatalogTupleInsert/CatalogTupleUpdate are generally
// "hand made", so that it's possible that they fail to satisfy constraints
// that would be checked if they were being inserted by the executor.  That's
// a coding error, so we only bother to check for it in assert-enabled builds.

// !USE_ASSERT_CHECKING

// USE_ASSERT_CHECKING

/**
 * CatalogTupleInsert - do heap and indexing work for a new catalog tuple
 *
 * Insert the tuple data in "tup" into the specified catalog relation.
 *
 * This is a convenience routine for the common case of inserting a single
 * tuple in a system catalog; it inserts a new heap tuple, keeping indexes
 * current.  Avoid using it for multiple tuples, since opening the indexes
 * and building the index info structures is moderately expensive.
 * (Use CatalogTupleInsertWithInfo in such cases.)
 */
export function CatalogTupleInsert(heapRel: RelationData, tup: HeapTupleData): void {
  let indstate: ResultRelInfo = null;
  indstate = CatalogOpenIndexes(heapRel);
  simple_heap_insert(heapRel, tup);
  CatalogIndexInsert(indstate, tup, TU_All);
  CatalogCloseIndexes(indstate);
}

/**
 * CatalogTupleInsertWithInfo - as above, but with caller-supplied index info
 *
 * This should be used when it's important to amortize CatalogOpenIndexes/
 * CatalogCloseIndexes work across multiple insertions.  At some point we
 * might cache the CatalogIndexState data somewhere (perhaps in the relcache)
 * so that callers needn't trouble over this ... but we don't do so today.
 */
export function CatalogTupleInsertWithInfo(heapRel: RelationData, tup: HeapTupleData, indstate: ResultRelInfo): void {
  simple_heap_insert(heapRel, tup);
  CatalogIndexInsert(indstate, tup, TU_All);
}

/**
 * CatalogTuplesMultiInsertWithInfo - as above, but for multiple tuples
 *
 * Insert multiple tuples into the given catalog relation at once, with an
 * amortized cost of CatalogOpenIndexes.
 */
export function CatalogTuplesMultiInsertWithInfo(heapRel: RelationData, slot: Arr<TupleTableSlot>, ntuples: number, indstate: ResultRelInfo): void {
  // Nothing to do
  if (ntuples <= 0) {
    return;
  }
  heap_multi_insert(heapRel, slot, ntuples, GetCurrentCommandId(true), 0, null);
  // There is no equivalent to heap_multi_insert for the catalog indexes, so
  // we must loop over and insert individually.
  for (let i: number = 0; i < ntuples; i++) {
    const should_free = [false];
    let tuple: HeapTupleData = null;
    tuple = ExecFetchSlotHeapTuple(slot[i], true, should_free);
    tuple.t_tableOid = slot[i].tts_tableOid;
    CatalogIndexInsert(indstate, tuple, TU_All);
    if (should_free[0]) {
      heap_freetuple(tuple);
    }
  }
}

/**
 * CatalogTupleUpdate - do heap and indexing work for updating a catalog tuple
 *
 * Update the tuple identified by "otid", replacing it with the data in "tup".
 *
 * This is a convenience routine for the common case of updating a single
 * tuple in a system catalog; it updates one heap tuple, keeping indexes
 * current.  Avoid using it for multiple tuples, since opening the indexes
 * and building the index info structures is moderately expensive.
 * (Use CatalogTupleUpdateWithInfo in such cases.)
 */
export function CatalogTupleUpdate(heapRel: RelationData, otid: ItemPointerData, tup: HeapTupleData): void {
  let indstate: ResultRelInfo = null;
  const updateIndexes = [TU_All];
  indstate = CatalogOpenIndexes(heapRel);
  simple_heap_update(heapRel, otid, tup, updateIndexes);
  CatalogIndexInsert(indstate, tup, updateIndexes[0]);
  CatalogCloseIndexes(indstate);
}

/**
 * CatalogTupleUpdateWithInfo - as above, but with caller-supplied index info
 *
 * This should be used when it's important to amortize CatalogOpenIndexes/
 * CatalogCloseIndexes work across multiple updates.  At some point we
 * might cache the CatalogIndexState data somewhere (perhaps in the relcache)
 * so that callers needn't trouble over this ... but we don't do so today.
 */
export function CatalogTupleUpdateWithInfo(heapRel: RelationData, otid: ItemPointerData, tup: HeapTupleData, indstate: ResultRelInfo): void {
  const updateIndexes = [TU_All];
  simple_heap_update(heapRel, otid, tup, updateIndexes);
  CatalogIndexInsert(indstate, tup, updateIndexes[0]);
}

/**
 * CatalogTupleDelete - do heap and indexing work for deleting a catalog tuple
 *
 * Delete the tuple identified by "tid" in the specified catalog.
 *
 * With Postgres heaps, there is no index work to do at deletion time;
 * cleanup will be done later by VACUUM.  However, callers of this function
 * shouldn't have to know that; we'd like a uniform abstraction for all
 * catalog tuple changes.  Hence, provide this currently-trivial wrapper.
 *
 * The abstraction is a bit leaky in that we don't provide an optimized
 * CatalogTupleDeleteWithInfo version, because there is currently nothing to
 * optimize.  If we ever need that, rather than touching a lot of call sites,
 * it might be better to do something about caching CatalogIndexState.
 */
export function CatalogTupleDelete(heapRel: RelationData, tid: ItemPointerData): void {
  simple_heap_delete(heapRel, tid);
}

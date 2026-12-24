// indexam.c
//   general index access method routines
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/index/indexam.c
//
// INTERFACE ROUTINES
//   index_open    - open an index relation by relation OID
//   index_close    - close an index relation
//   index_beginscan - start a scan of an index with amgettuple
//   index_beginscan_bitmap - start a scan of an index with amgetbitmap
//   index_rescan  - restart a scan of an index
//   index_endscan  - end a scan
//   index_insert  - insert an index tuple into a relation
//   index_markpos  - mark a scan position
//   index_restrpos  - restore a scan position
//   index_parallelscan_estimate - estimate shared memory for parallel scan
//   index_parallelscan_initialize - initialize parallel scan
//   index_parallelrescan  - (re)start a parallel scan of an index
//   index_beginscan_parallel - join parallel index scan
//   index_getnext_tid  - get the next TID from a scan
//   index_fetch_heap    - get the scan's next heap tuple
//   index_getnext_slot  - get the next tuple from a scan
//   index_getbitmap - get all tuples from a scan
//   index_bulk_delete  - bulk deletion of index tuples
//   index_vacuum_cleanup  - post-deletion cleanup of an index
//   index_can_return  - does index support index-only scans?
//   index_getprocid - get a support procedure OID
//   index_getprocinfo - get a support procedure's lookup info
//
// NOTES
//   This file contains the index_ routines which used
//   to be a scattered collection of stuff in access/genam.
import { relation_open, try_relation_open } from '../common/relation.ts';
import { build_local_reloptions, init_local_reloptions } from '../common/reloptions.ts';
import { IndexScanEnd } from './genam.ts';
import { wal_level } from '../transam/xlog.ts';
import { IsCatalogRelation } from '../../catalog/catalog.ts';
import { ReindexIsProcessingIndex } from '../../catalog/index.ts';
import { XLogLogicalInfo } from '../../replication/logical/logicalctl.ts';
import { UnlockRelationId } from '../../storage/lmgr/lmgr.ts';
import { CheckForSerializableConflictIn, PredicateLockRelation } from '../../storage/lmgr/predicate.ts';
import { pgstat_assoc_relation } from '../../utils/activity/pgstat_relation.ts';
import { generate_opclass_name } from '../../utils/adt/ruleutils.ts';
import { RelationClose, RelationDecrementReferenceCount, RelationGetIndexAttOptions, RelationIncrementReferenceCount } from '../../utils/cache/relcache.ts';
import { SysCacheGetAttrNotNull } from '../../utils/cache/syscache.ts';
import { errcode, errmsg } from '../../utils/error/elog.ts';
import { FunctionCall1Coll, fmgr_info_cxt, set_fn_opclass_options } from '../../utils/fmgr/fmgr.ts';
import { add_size } from '../../utils/mmgr/mcxt.ts';
import { EstimateSnapshotSpace, RegisterSnapshot, RestoreSnapshot, SerializeSnapshot, UnregisterSnapshot } from '../../utils/time/snapmgr.ts';
import { IndexOrderByDistance } from '../../../include/access/genam.ts';
import { local_relopts } from '../../../include/access/reloptions.ts';
import { table_index_fetch_begin, table_index_fetch_end, table_index_fetch_reset, table_index_fetch_tuple } from '../../../include/access/tableam.inline.ts';
import { WAL_LEVEL_LOGICAL, WAL_LEVEL_REPLICA } from '../../../include/access/xlog.ts';
import { oidvector } from '../../../include/c.ts';
import { RELKIND_INDEX, RELKIND_PARTITIONED_INDEX } from '../../../include/catalog/pg_class_d.ts';
import { Anum_pg_index_indclass } from '../../../include/catalog/pg_index_d.ts';
import { FLOAT4OID, FLOAT8OID } from '../../../include/catalog/pg_type_d.ts';
import { INDEXRELID } from '../../../include/catalog/syscache_ids.ts';
import { FmgrInfo } from '../../../include/fmgr.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { InvalidBlockNumber } from '../../../include/storage/block.ts';
import { NoLock } from '../../../include/storage/lockdefs.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { LockRelId, StdRdOptions } from '../../../include/utils/rel.ts';
import { SNAPSHOT_HISTORIC_MVCC } from '../../../include/utils/snapshot.ts';
import { Arr, Datum, Ptr, alignDown, setPlain } from '../../../runtime/c.ts';
import { DatumGetPointer, Float4GetDatum, Float8GetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import type { TIDBitmap } from '../../nodes/tidbitmap.ts';
import type { AttrNumber } from '../../../include/access/attnum.ts';
import type { IndexBulkDeleteCallback, IndexBulkDeleteResult, IndexUniqueCheck, IndexVacuumInfo } from '../../../include/access/genam.ts';
import type { IndexScanDescData, ParallelIndexScanDescData } from '../../../include/access/relscan.ts';
import type { ScanDirection } from '../../../include/access/sdir.ts';
import type { ScanKeyData } from '../../../include/access/skey.ts';
import type { RegProcedure } from '../../../include/c.ts';
import type { IndexScanInstrumentation } from '../../../include/executor/instrument_node.ts';
import type { TupleTableSlot } from '../../../include/executor/tuptable.ts';
import type { IndexInfo } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { ItemPointerData } from '../../../include/storage/itemptr.ts';
import type { LOCKMODE } from '../../../include/storage/lockdefs.ts';
import type { RelationData } from '../../../include/utils/rel.ts';
import type { SnapshotData } from '../../../include/utils/snapshot.ts';

/** For error reports. */
const $c = 'indexam.c';

//         macros used in index_ routines
//
// Note: the ReindexIsProcessingIndex() check in RELATION_CHECKS is there
// to check that we don't try to scan or do retail insertions into an index
// that is currently being rebuilt or pending rebuild.  This helps to catch
// things that don't work when reindexing system catalogs, as well as prevent
// user errors like index expressions that access their own tables.  The check
// doesn't prevent the actual rebuild because we don't use RELATION_CHECKS
// when calling the index AM's ambuild routine, and there is no reason for
// ambuild to call its subsidiary routines through this file.

// index_ interface functions

/**
 *   index_open - open an index relation by relation OID
 *
 *   If lockmode is not "NoLock", the specified kind of lock is
 *   obtained on the index.  (Generally, NoLock should only be
 *   used if the caller knows it has some appropriate lock on the
 *   index already.)
 *
 *   An error is raised if the index does not exist.
 *
 *   This is a convenience routine adapted for indexscan use.
 *   Some callers may prefer to use relation_open directly.
 */
export function index_open(relationId: Oid, lockmode: LOCKMODE): RelationData {
  let r: RelationData = null;
  r = relation_open(relationId, lockmode);
  validate_relation_as_index(r);
  return r;
}

/**
 *   try_index_open - open an index relation by relation OID
 *
 *   Same as index_open, except return NULL instead of failing
 *   if the relation does not exist.
 */
export function try_index_open(relationId: Oid, lockmode: LOCKMODE): RelationData {
  let r: RelationData = null;
  r = try_relation_open(relationId, lockmode);
  // leave if index does not exist
  if (r === null) {
    return null;
  }
  validate_relation_as_index(r);
  return r;
}

/**
 *   index_close - close an index relation
 *
 *   If lockmode is not "NoLock", we then release the specified lock.
 *
 *   Note that it is often sensible to hold a lock beyond index_close;
 *   in that case, the lock is released automatically at xact end.
 */
export function index_close(relation: RelationData, lockmode: LOCKMODE): void {
  const relid = setPlain(LockRelId.alloc(), relation.rd_lockInfo.lockRelId, 8);
  // The relcache does the real work...
  RelationClose(relation);
  if (lockmode !== NoLock) {
    UnlockRelationId(relid, lockmode);
  }
}

/**
 *   validate_relation_as_index
 *
 *   Make sure relkind is an index or a partitioned index.
 */
export function validate_relation_as_index(r: RelationData): void {
  if (r.rd_rel.relkind !== RELKIND_INDEX && r.rd_rel.relkind !== RELKIND_PARTITIONED_INDEX) {
    throw ereport(21, $c, 202, 'validate_relation_as_index')(errcode(151027844), errmsg("\"%s\" is not an index", r.rd_rel.relname.data));
  }
}

/** index_insert - insert an index tuple into a relation */
export function index_insert(indexRelation: RelationData, values: Arr<Datum>, isnull: Arr<boolean>, heap_t_ctid: ItemPointerData, heapRelation: RelationData, checkUnique: IndexUniqueCheck, indexUnchanged: boolean, indexInfo: IndexInfo): boolean {
  if (ReindexIsProcessingIndex(indexRelation.rd_id)) {
    throw ereport(21, $c, 223, 'index_insert')(errcode(1088), errmsg("cannot access index \"%s\" while it is being reindexed", indexRelation.rd_rel.relname.data));
  }
  if (indexRelation.rd_indam.aminsert === null) {
    throw elog(21, $c, 224, 'index_insert')("function \"%s\" is not defined for index \"%s\"", "aminsert", indexRelation.rd_rel.relname.data);
  }
  if (!indexRelation.rd_indam.ampredlocks) {
    CheckForSerializableConflictIn(indexRelation, null, InvalidBlockNumber);
  }
  return indexRelation.rd_indam.aminsert(indexRelation, values, isnull, heap_t_ctid, heapRelation, checkUnique, indexUnchanged, indexInfo);
}

/** index_insert_cleanup - clean up after all index inserts are done */
export function index_insert_cleanup(indexRelation: RelationData, indexInfo: IndexInfo): void {
  if (ReindexIsProcessingIndex(indexRelation.rd_id)) {
    throw ereport(21, $c, 245, 'index_insert_cleanup')(errcode(1088), errmsg("cannot access index \"%s\" while it is being reindexed", indexRelation.rd_rel.relname.data));
  }
  if (indexRelation.rd_indam.aminsertcleanup) {
    indexRelation.rd_indam.aminsertcleanup(indexRelation, indexInfo);
  }
}

/**
 * index_beginscan - start a scan of an index with amgettuple
 *
 * Caller must be holding suitable locks on the heap and the index.
 */
export function index_beginscan(heapRelation: RelationData, indexRelation: RelationData, snapshot: SnapshotData, instrument: IndexScanInstrumentation, nkeys: number, norderbys: number, flags: number): IndexScanDescData {
  let scan: IndexScanDescData = null;
  // Check that a historic snapshot is not used for non-catalog tables
  if (snapshot.snapshot_type === SNAPSHOT_HISTORIC_MVCC && !((wal_level >= WAL_LEVEL_LOGICAL || XLogLogicalInfo) && (heapRelation.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || heapRelation.rd_createSubid === 0 && heapRelation.rd_firstRelfilelocatorSubid === 0)) && (IsCatalogRelation(heapRelation) || (heapRelation.rd_options !== null && (heapRelation.rd_rel.relkind === 114 /* 'r' */ || heapRelation.rd_rel.relkind === 109 /* 'm' */) ? +StdRdOptions.of(heapRelation.rd_options).user_catalog_table : 0) !== 0))) {
    throw ereport(21, $c, 272, 'index_beginscan')(errcode(322), errmsg("cannot query non-catalog table \"%s\" during logical decoding", heapRelation.rd_rel.relname.data));
  }
  scan = index_beginscan_internal(indexRelation, nkeys, norderbys, snapshot, null, false);
  // Save additional parameters into the scandesc.  Everything else was set
  // up by RelationGetIndexScan.
  scan.heapRelation = heapRelation;
  scan.xs_snapshot = snapshot;
  scan.instrument = instrument;
  // prepare to fetch index matches from table
  scan.xs_heapfetch = table_index_fetch_begin(heapRelation, flags);
  return scan;
}

/**
 * index_beginscan_bitmap - start a scan of an index with amgetbitmap
 *
 * As above, caller had better be holding some lock on the parent heap
 * relation, even though it's not explicitly mentioned here.
 */
export function index_beginscan_bitmap(indexRelation: RelationData, snapshot: SnapshotData, instrument: IndexScanInstrumentation, nkeys: number): IndexScanDescData {
  let scan: IndexScanDescData = null;
  scan = index_beginscan_internal(indexRelation, nkeys, 0, snapshot, null, false);
  // Save additional parameters into the scandesc.  Everything else was set
  // up by RelationGetIndexScan.
  scan.xs_snapshot = snapshot;
  scan.instrument = instrument;
  return scan;
}

/** index_beginscan_internal --- common code for index_beginscan variants */
export function index_beginscan_internal(indexRelation: RelationData, nkeys: number, norderbys: number, snapshot: SnapshotData, pscan: ParallelIndexScanDescData, temp_snap: boolean): IndexScanDescData {
  let scan: IndexScanDescData = null;
  if (ReindexIsProcessingIndex(indexRelation.rd_id)) {
    throw ereport(21, $c, 332, 'index_beginscan_internal')(errcode(1088), errmsg("cannot access index \"%s\" while it is being reindexed", indexRelation.rd_rel.relname.data));
  }
  if (indexRelation.rd_indam.ambeginscan === null) {
    throw elog(21, $c, 333, 'index_beginscan_internal')("function \"%s\" is not defined for index \"%s\"", "ambeginscan", indexRelation.rd_rel.relname.data);
  }
  if (!indexRelation.rd_indam.ampredlocks) {
    PredicateLockRelation(indexRelation, snapshot);
  }
  // We hold a reference count to the relcache entry throughout the scan.
  RelationIncrementReferenceCount(indexRelation);
  // Tell the AM to open a scan.
  scan = indexRelation.rd_indam.ambeginscan(indexRelation, nkeys, norderbys);
  // Initialize information for parallel scan.
  scan.parallel_scan = pscan;
  scan.xs_temp_snap = temp_snap;
  return scan;
}

/**
 *   index_rescan  - (re)start a scan of an index
 *
 * During a restart, the caller may specify a new set of scankeys and/or
 * orderbykeys; but the number of keys cannot differ from what index_beginscan
 * was told.  (Later we might relax that to "must not exceed", but currently
 * the index AMs tend to assume that scan->numberOfKeys is what to believe.)
 * To restart the scan without changing keys, pass NULL for the key arrays.
 * (Of course, keys *must* be passed on the first call, unless
 * scan->numberOfKeys is zero.)
 */
export function index_rescan(scan: IndexScanDescData, keys: ScanKeyData, nkeys: number, orderbys: ScanKeyData, norderbys: number): void {
  if (scan.indexRelation.rd_indam.amrescan === null) {
    throw elog(21, $c, 373, 'index_rescan')("function \"%s\" is not defined for index \"%s\"", "amrescan", scan.indexRelation.rd_rel.relname.data);
  }
  // reset table AM state for rescan
  if (scan.xs_heapfetch) {
    table_index_fetch_reset(scan.xs_heapfetch);
  }
  scan.kill_prior_tuple = false; // for safety
  scan.xs_heap_continue = false;
  scan.indexRelation.rd_indam.amrescan(scan, keys, nkeys, orderbys, norderbys);
}

/** index_endscan - end a scan */
export function index_endscan(scan: IndexScanDescData): void {
  if (scan.indexRelation.rd_indam.amendscan === null) {
    throw elog(21, $c, 397, 'index_endscan')("function \"%s\" is not defined for index \"%s\"", "amendscan", scan.indexRelation.rd_rel.relname.data);
  }
  // Release resources (like buffer pins) from table accesses
  if (scan.xs_heapfetch) {
    table_index_fetch_end(scan.xs_heapfetch);
    scan.xs_heapfetch = null;
  }
  // End the AM's scan
  scan.indexRelation.rd_indam.amendscan(scan);
  // Release index refcount acquired by index_beginscan
  RelationDecrementReferenceCount(scan.indexRelation);
  if (scan.xs_temp_snap) {
    UnregisterSnapshot(scan.xs_snapshot);
  }
  // Release the scan data structure itself
  IndexScanEnd(scan);
}

/** index_markpos  - mark a scan position */
export function index_markpos(scan: IndexScanDescData): void {
  if (scan.indexRelation.rd_indam.ammarkpos === null) {
    throw elog(21, $c, 427, 'index_markpos')("function \"%s\" is not defined for index \"%s\"", "ammarkpos", scan.indexRelation.rd_rel.relname.data);
  }
  scan.indexRelation.rd_indam.ammarkpos(scan);
}

/**
 *   index_restrpos  - restore a scan position
 *
 * NOTE: this only restores the internal scan state of the index AM.  See
 * comments for ExecRestrPos().
 *
 * NOTE: For heap, in the presence of HOT chains, mark/restore only works
 * correctly if the scan's snapshot is MVCC-safe; that ensures that there's at
 * most one returnable tuple in each HOT chain, and so restoring the prior
 * state at the granularity of the index AM is sufficient.  Since the only
 * current user of mark/restore functionality is nodeMergejoin.c, this
 * effectively means that merge-join plans only work for MVCC snapshots.  This
 * could be fixed if necessary, but for now it seems unimportant.
 */
export function index_restrpos(scan: IndexScanDescData): void {
  if (scan.indexRelation.rd_indam.amrestrpos === null) {
    throw elog(21, $c, 453, 'index_restrpos')("function \"%s\" is not defined for index \"%s\"", "amrestrpos", scan.indexRelation.rd_rel.relname.data);
  }
  // reset table AM state for restoring the marked position
  if (scan.xs_heapfetch) {
    table_index_fetch_reset(scan.xs_heapfetch);
  }
  scan.kill_prior_tuple = false; // for safety
  scan.xs_heap_continue = false;
  scan.indexRelation.rd_indam.amrestrpos(scan);
}

/**
 * Estimates the shared memory needed for parallel scan, including any
 * AM-specific parallel scan state.
 */
export function index_parallelscan_estimate(indexRelation: RelationData, nkeys: number, norderbys: number, snapshot: SnapshotData): number {
  let nbytes: number = 0;
  if (ReindexIsProcessingIndex(indexRelation.rd_id)) {
    throw ereport(21, $c, 475, 'index_parallelscan_estimate')(errcode(1088), errmsg("cannot access index \"%s\" while it is being reindexed", indexRelation.rd_rel.relname.data));
  }
  nbytes = 32 /* ps_snapshot_data */;
  nbytes = add_size(nbytes, EstimateSnapshotSpace(snapshot));
  nbytes = alignDown(nbytes + 7, 8);
  // If parallel scan index AM interface can't be used (or index AM provides
  // no such interface), assume there is no AM-specific data needed
  if (indexRelation.rd_indam.amestimateparallelscan !== null) {
    nbytes = add_size(nbytes, indexRelation.rd_indam.amestimateparallelscan(indexRelation, nkeys, norderbys));
  }
  return nbytes;
}

/**
 * index_parallelscan_initialize - initialize parallel scan
 *
 * We initialize both the ParallelIndexScanDesc proper and the AM-specific
 * information which follows it.
 *
 * This function calls access method specific initialization routine to
 * initialize am specific information.  Call this just once in the leader
 * process; then, individual workers attach via index_beginscan_parallel.
 */
export function index_parallelscan_initialize(heapRelation: RelationData, indexRelation: RelationData, snapshot: SnapshotData, target: ParallelIndexScanDescData): void {
  let offset: number = 0;
  if (ReindexIsProcessingIndex(indexRelation.rd_id)) {
    throw ereport(21, $c, 511, 'index_parallelscan_initialize')(errcode(1088), errmsg("cannot access index \"%s\" while it is being reindexed", indexRelation.rd_rel.relname.data));
  }
  offset = add_size(32 /* ps_snapshot_data */, EstimateSnapshotSpace(snapshot));
  offset = alignDown(offset + 7, 8);
  setPlain(target, heapRelation.rd_locator, 12);
  setPlain(target.ps_indexlocator, indexRelation.rd_locator, 12);
  target.ps_offset_am = 0;
  SerializeSnapshot(snapshot, target.ps_snapshot_data);
  // aminitparallelscan is optional; assume no-op if not provided by AM
  if (indexRelation.rd_indam.aminitparallelscan !== null) {
    let amtarget: any = null;
    target.ps_offset_am = offset;
    amtarget = target.$add(target.ps_offset_am);
    indexRelation.rd_indam.aminitparallelscan(amtarget);
  }
}

/** index_parallelrescan  - (re)start a parallel scan of an index */
export function index_parallelrescan(scan: IndexScanDescData): void {
  // reset table AM state for rescan
  if (scan.xs_heapfetch) {
    table_index_fetch_reset(scan.xs_heapfetch);
  }
  // amparallelrescan is optional; assume no-op if not provided by AM
  if (scan.indexRelation.rd_indam.amparallelrescan !== null) {
    scan.indexRelation.rd_indam.amparallelrescan(scan);
  }
}

/**
 * index_beginscan_parallel - join parallel index scan
 *
 * flags is a bitmask of ScanOptions affecting the underlying table scan. No
 * SO_INTERNAL_FLAGS are permitted.
 *
 * Caller must be holding suitable locks on the heap and the index.
 */
export function index_beginscan_parallel(heaprel: RelationData, indexrel: RelationData, instrument: IndexScanInstrumentation, nkeys: number, norderbys: number, pscan: ParallelIndexScanDescData, flags: number): IndexScanDescData {
  let snapshot: SnapshotData = null;
  let scan: IndexScanDescData = null;
  snapshot = RestoreSnapshot(pscan.ps_snapshot_data);
  RegisterSnapshot(snapshot);
  scan = index_beginscan_internal(indexrel, nkeys, norderbys, snapshot, pscan, true);
  // Save additional parameters into the scandesc.  Everything else was set
  // up by index_beginscan_internal.
  scan.heapRelation = heaprel;
  scan.xs_snapshot = snapshot;
  scan.instrument = instrument;
  // prepare to fetch index matches from table
  scan.xs_heapfetch = table_index_fetch_begin(heaprel, flags);
  return scan;
}

/**
 * index_getnext_tid - get the next TID from a scan
 *
 * The result is the next TID satisfying the scan keys,
 * or NULL if no more matching tuples exist.
 */
export function index_getnext_tid(scan: IndexScanDescData, direction: ScanDirection): ItemPointerData {
  let found: boolean = false;
  if (scan.indexRelation.rd_indam.amgettuple === null) {
    throw elog(21, $c, 604, 'index_getnext_tid')("function \"%s\" is not defined for index \"%s\"", "amgettuple", scan.indexRelation.rd_rel.relname.data);
  }
  // XXX: we should assert that a snapshot is pushed or registered
  // The AM's amgettuple proc finds the next index entry matching the scan
  // keys, and puts the TID into scan->xs_heaptid.  It should also set
  // scan->xs_recheck and possibly scan->xs_itup/scan->xs_hitup, though we
  // pay no attention to those fields here.
  found = scan.indexRelation.rd_indam.amgettuple(scan, direction);
  // Reset kill flag immediately for safety
  scan.kill_prior_tuple = false;
  scan.xs_heap_continue = false;
  // If we're out of index entries, we're done
  if (!found) {
    // reset table AM state
    if (scan.xs_heapfetch) {
      table_index_fetch_reset(scan.xs_heapfetch);
    }
    return null;
  }
  if (scan.indexRelation.pgstat_info !== null ? 1 : scan.indexRelation.pgstat_enabled ? (pgstat_assoc_relation(scan.indexRelation), 1) : 0) {
    scan.indexRelation.pgstat_info.counts.tuples_returned += 1;
  }
  // Return the TID of the tuple we found.
  return scan.xs_heaptid;
}

/**
 *   index_fetch_heap - get the scan's next heap tuple
 *
 * The result is a visible heap tuple associated with the index TID most
 * recently fetched by index_getnext_tid, or NULL if no more matching tuples
 * exist.  (There can be more than one matching tuple because of HOT chains,
 * although when using an MVCC snapshot it should be impossible for more than
 * one such tuple to exist.)
 *
 * On success, the buffer containing the heap tup is pinned (the pin will be
 * dropped in a future index_getnext_tid, index_fetch_heap or index_endscan
 * call).
 *
 * Note: caller must check scan->xs_recheck, and perform rechecking of the
 * scan keys if required.  We do not do that here because we don't have
 * enough information to do it efficiently in the general case.
 */
export function index_fetch_heap(scan: IndexScanDescData, slot: TupleTableSlot): boolean {
  const all_dead = [false];
  let found: boolean = false;
  found = table_index_fetch_tuple(scan.xs_heapfetch, scan.xs_heaptid, scan.xs_snapshot, slot, scan.xs_heap_continue$, all_dead);
  if (found) {
    if (scan.indexRelation.pgstat_info !== null ? 1 : scan.indexRelation.pgstat_enabled ? (pgstat_assoc_relation(scan.indexRelation), 1) : 0) {
      scan.indexRelation.pgstat_info.counts.tuples_fetched++;
    }
  }
  // If we scanned a whole HOT chain and found only dead tuples, tell index
  // AM to kill its entry for that TID (this will take effect in the next
  // amgettuple call, in index_getnext_tid).  We do not do this when in
  // recovery because it may violate MVCC to do so.  See comments in
  // RelationGetIndexScan().
  if (!scan.xactStartedInRecovery) {
    scan.kill_prior_tuple = all_dead[0];
  }
  return found;
}

/**
 *   index_getnext_slot - get the next tuple from a scan
 *
 * The result is true if a tuple satisfying the scan keys and the snapshot was
 * found, false otherwise.  The tuple is stored in the specified slot.
 *
 * On success, resources (like buffer pins) are likely to be held, and will be
 * dropped by a future index_getnext_tid, index_fetch_heap or index_endscan
 * call).
 *
 * Note: caller must check scan->xs_recheck, and perform rechecking of the
 * scan keys if required.  We do not do that here because we don't have
 * enough information to do it efficiently in the general case.
 */
export function index_getnext_slot(scan: IndexScanDescData, direction: ScanDirection, slot: TupleTableSlot): boolean {
  for (;;) {
    if (!scan.xs_heap_continue) {
      let tid: ItemPointerData = null;
      // Time to fetch the next TID from the index
      tid = index_getnext_tid(scan, direction);
      // If we're out of index entries, we're done
      if (tid === null) {
        break;
      }
    }
    // Fetch the next (or only) visible heap tuple for this index entry.
    // If we don't find anything, loop around and grab the next TID from
    // the index.
    if (index_fetch_heap(scan, slot)) {
      return true;
    }
  }
  return false;
}

/**
 *   index_getbitmap - get all tuples at once from an index scan
 *
 * Adds the TIDs of all heap tuples satisfying the scan keys to a bitmap.
 * Since there's no interlock between the index scan and the eventual heap
 * access, this is only safe to use with MVCC-based snapshots: the heap
 * item slot could have been replaced by a newer tuple by the time we get
 * to it.
 *
 * Returns the number of matching tuples found.  (Note: this might be only
 * approximate, so it should only be used for statistical purposes.)
 */
export function index_getbitmap(scan: IndexScanDescData, bitmap: TIDBitmap): bigint {
  let ntids: bigint = 0n;
  if (scan.indexRelation.rd_indam.amgetbitmap === null) {
    throw elog(21, $c, 748, 'index_getbitmap')("function \"%s\" is not defined for index \"%s\"", "amgetbitmap", scan.indexRelation.rd_rel.relname.data);
  }
  // just make sure this is false...
  scan.kill_prior_tuple = false;
  // have the am's getbitmap proc do all the work.
  ntids = scan.indexRelation.rd_indam.amgetbitmap(scan, bitmap);
  if (scan.indexRelation.pgstat_info !== null ? 1 : scan.indexRelation.pgstat_enabled ? (pgstat_assoc_relation(scan.indexRelation), 1) : 0) {
    scan.indexRelation.pgstat_info.counts.tuples_returned += Number(ntids);
  }
  return ntids;
}

/**
 *   index_bulk_delete - do mass deletion of index entries
 *
 *   callback routine tells whether a given main-heap tuple is
 *   to be deleted
 *
 *   return value is an optional palloc'd struct of statistics
 */
export function index_bulk_delete(info: IndexVacuumInfo, istat: IndexBulkDeleteResult, callback: IndexBulkDeleteCallback, callback_state: any): IndexBulkDeleteResult {
  const indexRelation: RelationData = info.index;
  if (ReindexIsProcessingIndex(indexRelation.rd_id)) {
    throw ereport(21, $c, 780, 'index_bulk_delete')(errcode(1088), errmsg("cannot access index \"%s\" while it is being reindexed", indexRelation.rd_rel.relname.data));
  }
  if (indexRelation.rd_indam.ambulkdelete === null) {
    throw elog(21, $c, 781, 'index_bulk_delete')("function \"%s\" is not defined for index \"%s\"", "ambulkdelete", indexRelation.rd_rel.relname.data);
  }
  return indexRelation.rd_indam.ambulkdelete(info, istat, callback, callback_state);
}

/**
 *   index_vacuum_cleanup - do post-deletion cleanup of an index
 *
 *   return value is an optional palloc'd struct of statistics
 */
export function index_vacuum_cleanup(info: IndexVacuumInfo, istat: IndexBulkDeleteResult): IndexBulkDeleteResult {
  const indexRelation: RelationData = info.index;
  if (ReindexIsProcessingIndex(indexRelation.rd_id)) {
    throw ereport(21, $c, 799, 'index_vacuum_cleanup')(errcode(1088), errmsg("cannot access index \"%s\" while it is being reindexed", indexRelation.rd_rel.relname.data));
  }
  if (indexRelation.rd_indam.amvacuumcleanup === null) {
    throw elog(21, $c, 800, 'index_vacuum_cleanup')("function \"%s\" is not defined for index \"%s\"", "amvacuumcleanup", indexRelation.rd_rel.relname.data);
  }
  return indexRelation.rd_indam.amvacuumcleanup(info, istat);
}

/**
 *   index_can_return
 *
 *   Does the index access method support index-only scans for the given
 *   column?
 */
export function index_can_return(indexRelation: RelationData, attno: number): boolean {
  if (ReindexIsProcessingIndex(indexRelation.rd_id)) {
    throw ereport(21, $c, 815, 'index_can_return')(errcode(1088), errmsg("cannot access index \"%s\" while it is being reindexed", indexRelation.rd_rel.relname.data));
  }
  // amcanreturn is optional; assume false if not provided by AM
  if (indexRelation.rd_indam.amcanreturn === null) {
    return false;
  }
  return indexRelation.rd_indam.amcanreturn(indexRelation, attno);
}

/**
 *   index_getprocid
 *
 *   Index access methods typically require support routines that are
 *   not directly the implementation of any WHERE-clause query operator
 *   and so cannot be kept in pg_amop.  Instead, such routines are kept
 *   in pg_amproc.  These registered procedure OIDs are assigned numbers
 *   according to a convention established by the access method.
 *   The general index code doesn't know anything about the routines
 *   involved; it just builds an ordered list of them for
 *   each attribute on which an index is defined.
 *
 *   As of Postgres 8.3, support routines within an operator family
 *   are further subdivided by the "left type" and "right type" of the
 *   query operator(s) that they support.  The "default" functions for a
 *   particular indexed attribute are those with both types equal to
 *   the index opclass' opcintype (note that this is subtly different
 *   from the indexed attribute's own type: it may be a binary-compatible
 *   type instead).  Only the default functions are stored in relcache
 *   entries --- access methods can use the syscache to look up non-default
 *   functions.
 *
 *   This routine returns the requested default procedure OID for a
 *   particular indexed attribute.
 */
export function index_getprocid(irel: RelationData, attnum: AttrNumber, procnum: number): RegProcedure {
  let loc: Arr<RegProcedure> = null;
  let nproc: number = 0;
  let procindex: number = 0;
  nproc = irel.rd_indam.amsupport;
  procindex = nproc * (attnum - 1) + (procnum - 1);
  loc = irel.rd_support;
  return loc[procindex];
}

/**
 *   index_getprocinfo
 *
 *   This routine allows index AMs to keep fmgr lookup info for
 *   support procs in the relcache.  As above, only the "default"
 *   functions for any particular indexed attribute are cached.
 *
 * Note: the return value points into cached data that will be lost during
 * any relcache rebuild!  Therefore, either use the callinfo right away,
 * or save it only after having acquired some type of lock on the index rel.
 */
export function index_getprocinfo(irel: RelationData, attnum: AttrNumber, procnum: number): FmgrInfo {
  let locinfo: FmgrInfo = null;
  let nproc: number = 0;
  let optsproc: number = 0;
  let procindex: number = 0;
  nproc = irel.rd_indam.amsupport;
  optsproc = irel.rd_indam.amoptsprocnum;
  procindex = nproc * (attnum - 1) + (procnum - 1);
  locinfo = irel.rd_supportinfo;
  locinfo = FmgrInfo.at(locinfo, procindex);
  // Initialize the lookup info if first time through
  if (locinfo.fn_oid === InvalidOid) {
    const loc: Arr<RegProcedure> = irel.rd_support;
    let procId: RegProcedure = 0;
    procId = loc[procindex];
    // Complain if function was not found during IndexSupportInitialize.
    // This should not happen unless the system tables contain bogus
    // entries for the index opclass.  (If an AM wants to allow a support
    // function to be optional, it can use index_getprocid.)
    if (procId === 0) {
      throw elog(21, $c, 924, 'index_getprocinfo')("missing support function %d for attribute %d of index \"%s\"", procnum, attnum, irel.rd_rel.relname.data);
    }
    fmgr_info_cxt(procId, locinfo, irel.rd_indexcxt);
    if (procnum !== optsproc) {
      // Initialize locinfo->fn_expr with opclass options Const
      const attoptions: Arr<Ptr> = RelationGetIndexAttOptions(irel, false);
      const oldcxt: MemoryContextData = MemoryContextSwitchTo(irel.rd_indexcxt);
      set_fn_opclass_options(locinfo, attoptions[attnum - 1]);
      MemoryContextSwitchTo(oldcxt);
    }
  }
  return locinfo;
}

/**
 *   index_store_float8_orderby_distances
 *
 *   Convert AM distance function's results (that can be inexact)
 *   to ORDER BY types and save them into xs_orderbyvals/xs_orderbynulls
 *   for a possible recheck.
 */
export function index_store_float8_orderby_distances(scan: IndexScanDescData, orderByTypes: Arr<Oid>, distances: IndexOrderByDistance, recheckOrderBy: boolean): void {
  let i: number = 0;
  scan.xs_recheckorderby = recheckOrderBy;
  for (i = 0; i < scan.numberOfOrderBys; i++) {
    if (orderByTypes[i] === FLOAT8OID) {
      if (distances !== null && !IndexOrderByDistance.at(distances, i).isnull) {
        scan.xs_orderbyvals[i] = Float8GetDatum(IndexOrderByDistance.at(distances, i).value);
        scan.xs_orderbynulls[i] = false;
      } else {
        scan.xs_orderbyvals[i] = 0;
        scan.xs_orderbynulls[i] = true;
      }
    } else if (orderByTypes[i] === FLOAT4OID) {
      // convert distance function's result to ORDER BY type
      if (distances !== null && !IndexOrderByDistance.at(distances, i).isnull) {
        scan.xs_orderbyvals[i] = Float4GetDatum(Math.fround(IndexOrderByDistance.at(distances, i).value));
        scan.xs_orderbynulls[i] = false;
      } else {
        scan.xs_orderbyvals[i] = 0;
        scan.xs_orderbynulls[i] = true;
      }
    } else {
      // If the ordering operator's return value is anything else, we
      // don't know how to convert the float8 bound calculated by the
      // distance function to that.  The executor won't actually need
      // the order by values we return here, if there are no lossy
      // results, so only insist on converting if the *recheck flag is
      // set.
      if (scan.xs_recheckorderby) {
        throw elog(21, $c, 1003, 'index_store_float8_orderby_distances')("ORDER BY operator must return float8 or float4 if the distance function is lossy");
      }
      scan.xs_orderbynulls[i] = true;
    }
  }
}

/**
 *      index_opclass_options
 *
 *      Parse opclass-specific options for index column.
 */
export function index_opclass_options(indrel: RelationData, attnum: AttrNumber, attoptions: Datum, validate: boolean): Ptr {
  const amoptsprocnum: number = indrel.rd_indam.amoptsprocnum;
  let procid: Oid = InvalidOid;
  let procinfo: FmgrInfo = null;
  // fetch options support procedure if specified
  if (amoptsprocnum !== 0) {
    procid = index_getprocid(indrel, attnum, amoptsprocnum & 0xffff);
  }
  if (procid === 0) {
    let opclass: Oid = 0;
    let indclassDatum: Datum = 0;
    let indclass: oidvector = null;
    if (DatumGetPointer(attoptions) === null) {
      return null; // ok, no options, no procedure
    }
    // Report an error if the opclass's options-parsing procedure does not
    // exist but the opclass options are specified.
    indclassDatum = SysCacheGetAttrNotNull(INDEXRELID, indrel.rd_indextuple, Anum_pg_index_indclass);
    indclass = oidvector.of(DatumGetPointer(indclassDatum));
    opclass = indclass.values$at(attnum - 1);
    throw ereport(21, $c, 1046, 'index_opclass_options')(errcode(50856066), errmsg("operator class %s has no options", generate_opclass_name(opclass)));
  }
  const relopts = new local_relopts();
  init_local_reloptions(relopts, 0);
  procinfo = index_getprocinfo(indrel, attnum, amoptsprocnum & 0xffff);
  FunctionCall1Coll(procinfo, 0, relopts ?? 0);
  return build_local_reloptions(relopts, attoptions, validate);
}

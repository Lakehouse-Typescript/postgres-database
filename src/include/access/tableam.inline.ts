import { CheckXidAlive, bsysscan } from '../../backend/access/transam/xact.ts';
import { SO_ALLOW_PAGEMODE, SO_ALLOW_STRAT, SO_ALLOW_SYNC, SO_NONE, SO_TYPE_ANALYZE, SO_TYPE_BITMAPSCAN, SO_TYPE_SAMPLESCAN, SO_TYPE_SEQSCAN, SO_TYPE_TIDRANGESCAN, SO_TYPE_TIDSCAN } from './tableam.ts';
import { InvalidBlockNumber } from '../storage/block.ts';
import { Arr, Ptr } from '../../runtime/c.ts';
import { elog } from '../../runtime/error.ts';
import type { ReadStream } from '../../backend/storage/aio/read_stream.ts';
import type { BufferAccessStrategyData } from '../../backend/storage/buffer/freelist.ts';
import type { BulkInsertStateData } from './hio.ts';
import type { IndexFetchTableData, ParallelTableScanDescData, TableScanDescData } from './relscan.ts';
import type { ScanDirection } from './sdir.ts';
import type { ScanKeyData } from './skey.ts';
import type { IndexBuildCallback, TM_FailureData, TM_IndexDeleteOp, TM_Result, TU_UpdateIndexes } from './tableam.ts';
import type { CommandId, MultiXactId, TransactionId } from '../c.ts';
import type { ValidateIndexState } from '../catalog/index.ts';
import type { VacuumParams } from '../commands/vacuum.ts';
import type { ForkNumber } from '../common/relpath.ts';
import type { TupleTableSlot } from '../executor/tuptable.ts';
import type { IndexInfo, SampleScanState } from '../nodes/execnodes.ts';
import type { LockTupleMode, LockWaitPolicy } from '../nodes/lockoptions.ts';
import type { Oid } from '../postgres_ext.ts';
import type { BlockNumber } from '../storage/block.ts';
import type { ItemPointerData } from '../storage/itemptr.ts';
import type { RelFileLocator } from '../storage/relfilelocator.ts';
import type { RelationData } from '../utils/rel.ts';
import type { SnapshotData } from '../utils/snapshot.ts';

/**
 * A wrapper around the Table Access Method scan_begin callback, to centralize
 * error checking. All calls to ->scan_begin() should go through this
 * function.
 *
 * The caller-provided user_flags are validated against SO_INTERNAL_FLAGS to
 * catch callers that accidentally pass scan-type or other internal flags.
 */
export function table_beginscan_common(rel: RelationData, snapshot: SnapshotData, nkeys: number, key: ScanKeyData, pscan: ParallelTableScanDescData, flags: number, user_flags: number): TableScanDescData {
  flags = (flags | user_flags) >>> 0;
  if (CheckXidAlive !== 0 && !bsysscan) {
    throw elog(21, 'tableam.h', 931, 'table_beginscan_common')("scan started during logical decoding");
  }
  return rel.rd_tableam.scan_begin(rel, snapshot, nkeys, key, pscan, flags);
}

/**
 * Start a scan of `rel`. Returned tuples pass a visibility test of
 * `snapshot`, and if nkeys != 0, the results are filtered by those scan keys.
 *
 * flags is a bitmask of ScanOptions. No SO_INTERNAL_FLAGS are permitted.
 */
export function table_beginscan(rel: RelationData, snapshot: SnapshotData, nkeys: number, key: ScanKeyData, flags: number): TableScanDescData {
  const internal_flags: number = SO_TYPE_SEQSCAN | SO_ALLOW_STRAT | SO_ALLOW_SYNC | SO_ALLOW_PAGEMODE;
  return table_beginscan_common(rel, snapshot, nkeys, key, null, internal_flags, flags);
}

/**
 * Like table_beginscan(), but table_beginscan_strat() offers an extended API
 * that lets the caller control whether a nondefault buffer access strategy
 * can be used, and whether syncscan can be chosen (possibly resulting in the
 * scan not starting from block zero).  Both of these default to true with
 * plain table_beginscan.
 */
export function table_beginscan_strat(rel: RelationData, snapshot: SnapshotData, nkeys: number, key: ScanKeyData, allow_strat: boolean, allow_sync: boolean): TableScanDescData {
  let flags: number = SO_TYPE_SEQSCAN | SO_ALLOW_PAGEMODE;
  if (allow_strat) {
    flags = (flags | SO_ALLOW_STRAT) >>> 0;
  }
  if (allow_sync) {
    flags = (flags | SO_ALLOW_SYNC) >>> 0;
  }
  return table_beginscan_common(rel, snapshot, nkeys, key, null, flags, SO_NONE);
}

/**
 * table_beginscan_bm is an alternative entry point for setting up a
 * TableScanDesc for a bitmap heap scan.  Although that scan technology is
 * really quite unlike a standard seqscan, there is just enough commonality to
 * make it worth using the same data structure.
 *
 * flags is a bitmask of ScanOptions. No SO_INTERNAL_FLAGS are permitted.
 */
export function table_beginscan_bm(rel: RelationData, snapshot: SnapshotData, nkeys: number, key: ScanKeyData, flags: number): TableScanDescData {
  const internal_flags: number = SO_TYPE_BITMAPSCAN | SO_ALLOW_PAGEMODE;
  return table_beginscan_common(rel, snapshot, nkeys, key, null, internal_flags, flags);
}

/**
 * table_beginscan_sampling is an alternative entry point for setting up a
 * TableScanDesc for a TABLESAMPLE scan.  As with bitmap scans, it's worth
 * using the same data structure although the behavior is rather different.
 * In addition to the options offered by table_beginscan_strat, this call
 * also allows control of whether page-mode visibility checking is used.
 *
 * flags is a bitmask of ScanOptions. No SO_INTERNAL_FLAGS are permitted.
 */
export function table_beginscan_sampling(rel: RelationData, snapshot: SnapshotData, nkeys: number, key: ScanKeyData, allow_strat: boolean, allow_sync: boolean, allow_pagemode: boolean, flags: number): TableScanDescData {
  let internal_flags: number = SO_TYPE_SAMPLESCAN;
  if (allow_strat) {
    internal_flags = (internal_flags | SO_ALLOW_STRAT) >>> 0;
  }
  if (allow_sync) {
    internal_flags = (internal_flags | SO_ALLOW_SYNC) >>> 0;
  }
  if (allow_pagemode) {
    internal_flags = (internal_flags | SO_ALLOW_PAGEMODE) >>> 0;
  }
  return table_beginscan_common(rel, snapshot, nkeys, key, null, internal_flags, flags);
}

/**
 * table_beginscan_tid is an alternative entry point for setting up a
 * TableScanDesc for a Tid scan. As with bitmap scans, it's worth using
 * the same data structure although the behavior is rather different.
 */
export function table_beginscan_tid(rel: RelationData, snapshot: SnapshotData): TableScanDescData {
  const flags: number = SO_TYPE_TIDSCAN;
  return table_beginscan_common(rel, snapshot, 0, null, null, flags, SO_NONE);
}

/**
 * table_beginscan_analyze is an alternative entry point for setting up a
 * TableScanDesc for an ANALYZE scan.  As with bitmap scans, it's worth using
 * the same data structure although the behavior is rather different.
 */
export function table_beginscan_analyze(rel: RelationData): TableScanDescData {
  const flags: number = SO_TYPE_ANALYZE;
  return table_beginscan_common(rel, null, 0, null, null, flags, SO_NONE);
}

/** End relation scan. */
export function table_endscan(scan: TableScanDescData): void {
  scan.rs_rd.rd_tableam.scan_end(scan);
}

/** Restart a relation scan. */
export function table_rescan(scan: TableScanDescData, key: ScanKeyData): void {
  scan.rs_rd.rd_tableam.scan_rescan(scan, key, false, false, false, false);
}

/**
 * Restart a relation scan after changing params.
 *
 * This call allows changing the buffer strategy, syncscan, and pagemode
 * options before starting a fresh scan.  Note that although the actual use of
 * syncscan might change (effectively, enabling or disabling reporting), the
 * previously selected startblock will be kept.
 */
export function table_rescan_set_params(scan: TableScanDescData, key: ScanKeyData, allow_strat: boolean, allow_sync: boolean, allow_pagemode: boolean): void {
  scan.rs_rd.rd_tableam.scan_rescan(scan, key, true, allow_strat, allow_sync, allow_pagemode);
}

/** Return next tuple from `scan`, store in slot. */
export function table_scan_getnextslot(sscan: TableScanDescData, direction: ScanDirection, slot: TupleTableSlot): boolean {
  slot.tts_tableOid = sscan.rs_rd.rd_id;
  return sscan.rs_rd.rd_tableam.scan_getnextslot(sscan, direction, slot);
}

/**
 * table_beginscan_tidrange is the entry point for setting up a TableScanDesc
 * for a TID range scan.
 *
 * flags is a bitmask of ScanOptions. No SO_INTERNAL_FLAGS are permitted.
 */
export function table_beginscan_tidrange(rel: RelationData, snapshot: SnapshotData, mintid: ItemPointerData, maxtid: ItemPointerData, flags: number): TableScanDescData {
  let sscan: TableScanDescData = null;
  const internal_flags: number = SO_TYPE_TIDRANGESCAN | SO_ALLOW_PAGEMODE;
  sscan = table_beginscan_common(rel, snapshot, 0, null, null, internal_flags, flags);
  sscan.rs_rd.rd_tableam.scan_set_tidrange(sscan, mintid, maxtid);
  return sscan;
}

/**
 * table_rescan_tidrange resets the scan position and sets the minimum and
 * maximum TID range to scan for a TableScanDesc created by
 * table_beginscan_tidrange.
 */
export function table_rescan_tidrange(sscan: TableScanDescData, mintid: ItemPointerData, maxtid: ItemPointerData): void {
  sscan.rs_rd.rd_tableam.scan_rescan(sscan, null, false, false, false, false);
  sscan.rs_rd.rd_tableam.scan_set_tidrange(sscan, mintid, maxtid);
}

/**
 * Fetch the next tuple from `sscan` for a TID range scan created by
 * table_beginscan_tidrange().  Stores the tuple in `slot` and returns true,
 * or returns false if no more tuples exist in the range.
 */
export function table_scan_getnextslot_tidrange(sscan: TableScanDescData, direction: ScanDirection, slot: TupleTableSlot): boolean {
  return sscan.rs_rd.rd_tableam.scan_getnextslot_tidrange(sscan, direction, slot);
}

/**
 * Restart a parallel scan.  Call this in the leader process.  Caller is
 * responsible for making sure that all workers have finished the scan
 * beforehand.
 */
export function table_parallelscan_reinitialize(rel: RelationData, pscan: ParallelTableScanDescData): void {
  rel.rd_tableam.parallelscan_reinitialize(rel, pscan);
}

/**
 * Prepare to fetch tuples from the relation, as needed when fetching tuples
 * for an index scan.
 *
 * flags is a bitmask of ScanOptions. No SO_INTERNAL_FLAGS are permitted.
 *
 * Tuples for an index scan can then be fetched via table_index_fetch_tuple().
 */
export function table_index_fetch_begin(rel: RelationData, flags: number): IndexFetchTableData {
  if (CheckXidAlive !== 0 && !bsysscan) {
    throw elog(21, 'tableam.h', 1256, 'table_index_fetch_begin')("scan started during logical decoding");
  }
  return rel.rd_tableam.index_fetch_begin(rel, flags);
}

/**
 * Reset index fetch. Typically this will release cross index fetch resources
 * held in IndexFetchTableData.
 */
export function table_index_fetch_reset(scan: IndexFetchTableData): void {
  scan.rel.rd_tableam.index_fetch_reset(scan);
}

/** Release resources and deallocate index fetch. */
export function table_index_fetch_end(scan: IndexFetchTableData): void {
  scan.rel.rd_tableam.index_fetch_end(scan);
}

/**
 * Fetches, as part of an index scan, tuple at `tid` into `slot`, after doing
 * a visibility test according to `snapshot`. If a tuple was found and passed
 * the visibility test, returns true, false otherwise. Note that *tid may be
 * modified when we return true (see later remarks on multiple row versions
 * reachable via a single index entry).
 *
 * *call_again needs to be false on the first call to table_index_fetch_tuple() for
 * a tid. If there potentially is another tuple matching the tid, *call_again
 * will be set to true, signaling that table_index_fetch_tuple() should be called
 * again for the same tid.
 *
 * *all_dead, if all_dead is not NULL, will be set to true by
 * table_index_fetch_tuple() iff it is guaranteed that no backend needs to see
 * that tuple. Index AMs can use that to avoid returning that tid in future
 * searches.
 *
 * The difference between this function and table_tuple_fetch_row_version()
 * is that this function returns the currently visible version of a row if
 * the AM supports storing multiple row versions reachable via a single index
 * entry (like heap's HOT). Whereas table_tuple_fetch_row_version() only
 * evaluates the tuple exactly at `tid`. Outside of index entry ->table tuple
 * lookups, table_tuple_fetch_row_version() is what's usually needed.
 */
export function table_index_fetch_tuple(scan: IndexFetchTableData, tid: ItemPointerData, snapshot: SnapshotData, slot: TupleTableSlot, call_again: Arr<boolean>, all_dead: Arr<boolean>): boolean {
  return scan.rel.rd_tableam.index_fetch_tuple(scan, tid, snapshot, slot, call_again, all_dead);
}

/**
 * Fetch tuple at `tid` into `slot`, after doing a visibility test according to
 * `snapshot`. If a tuple was found and passed the visibility test, returns
 * true, false otherwise.
 *
 * See table_index_fetch_tuple's comment about what the difference between
 * these functions is. It is correct to use this function outside of index
 * entry->table tuple lookups.
 */
export function table_tuple_fetch_row_version(rel: RelationData, tid: ItemPointerData, snapshot: SnapshotData, slot: TupleTableSlot): boolean {
  if (CheckXidAlive !== 0 && !bsysscan) {
    throw elog(21, 'tableam.h', 1355, 'table_tuple_fetch_row_version')("unexpected table_tuple_fetch_row_version call during logical decoding");
  }
  return rel.rd_tableam.tuple_fetch_row_version(rel, tid, snapshot, slot);
}

/**
 * Verify that `tid` is a potentially valid tuple identifier. That doesn't
 * mean that the pointed to row needs to exist or be visible, but that
 * attempting to fetch the row (e.g. with table_tuple_get_latest_tid() or
 * table_tuple_fetch_row_version()) should not error out if called with that
 * tid.
 *
 * `scan` needs to have been started via table_beginscan().
 */
export function table_tuple_tid_valid(scan: TableScanDescData, tid: ItemPointerData): boolean {
  return scan.rs_rd.rd_tableam.tuple_tid_valid(scan, tid);
}

/**
 * Return true iff tuple in slot satisfies the snapshot.
 *
 * This assumes the slot's tuple is valid, and of the appropriate type for the
 * AM.
 *
 * Some AMs might modify the data underlying the tuple as a side-effect. If so
 * they ought to mark the relevant buffer dirty.
 */
export function table_tuple_satisfies_snapshot(rel: RelationData, slot: TupleTableSlot, snapshot: SnapshotData): boolean {
  return rel.rd_tableam.tuple_satisfies_snapshot(rel, slot, snapshot);
}

/**
 * Determine which index tuples are safe to delete based on their table TID.
 *
 * Determines which entries from index AM caller's TM_IndexDeleteOp state
 * point to vacuumable table tuples.  Entries that are found by tableam to be
 * vacuumable are naturally safe for index AM to delete, and so get directly
 * marked as deletable.  See comments above TM_IndexDelete and comments above
 * TM_IndexDeleteOp for full details.
 *
 * Returns a snapshotConflictHorizon transaction ID that caller places in
 * its index deletion WAL record.  This might be used during subsequent REDO
 * of the WAL record when in Hot Standby mode -- a recovery conflict for the
 * index deletion operation might be required on the standby.
 */
export function table_index_delete_tuples(rel: RelationData, delstate: TM_IndexDeleteOp): TransactionId {
  return rel.rd_tableam.index_delete_tuples(rel, delstate);
}

/**
 * Insert a tuple from a slot into table AM routine.
 *
 * The options bitmask allows the caller to specify options that may change the
 * behaviour of the AM. The AM will ignore options that it does not support.
 *
 * If the TABLE_INSERT_SKIP_FSM option is specified, AMs are free to not reuse
 * free space in the relation. This can save some cycles when we know the
 * relation is new and doesn't contain useful amounts of free space.
 * TABLE_INSERT_SKIP_FSM is commonly passed directly to
 * RelationGetBufferForTuple. See that method for more information.
 *
 * TABLE_INSERT_FROZEN should only be specified for inserts into
 * relation storage created during the current subtransaction and when
 * there are no prior snapshots or pre-existing portals open.
 * This causes rows to be frozen, which is an MVCC violation and
 * requires explicit options chosen by user.
 *
 * TABLE_INSERT_NO_LOGICAL force-disables the emitting of logical decoding
 * information for the tuple. This should solely be used during table rewrites
 * where RelationIsLogicallyLogged(relation) is not yet accurate for the new
 * relation.
 *
 * Note that most of these options will be applied when inserting into the
 * heap's TOAST table, too, if the tuple requires any out-of-line data.
 *
 * The BulkInsertState object (if any; bistate can be NULL for default
 * behavior) is also just passed through to RelationGetBufferForTuple. If
 * `bistate` is provided, table_finish_bulk_insert() needs to be called.
 *
 * On return the slot's tts_tid and tts_tableOid are updated to reflect the
 * insertion. But note that any toasting of fields within the slot is NOT
 * reflected in the slots contents.
 */
export function table_tuple_insert(rel: RelationData, slot: TupleTableSlot, cid: CommandId, options: number, bistate: BulkInsertStateData): void {
  rel.rd_tableam.tuple_insert(rel, slot, cid, options, bistate);
}

/**
 * Perform a "speculative insertion". These can be backed out afterwards
 * without aborting the whole transaction.  Other sessions can wait for the
 * speculative insertion to be confirmed, turning it into a regular tuple, or
 * aborted, as if it never existed.  Speculatively inserted tuples behave as
 * "value locks" of short duration, used to implement INSERT .. ON CONFLICT.
 *
 * A transaction having performed a speculative insertion has to either abort,
 * or finish the speculative insertion with
 * table_tuple_complete_speculative(succeeded = ...).
 */
export function table_tuple_insert_speculative(rel: RelationData, slot: TupleTableSlot, cid: CommandId, options: number, bistate: BulkInsertStateData, specToken: number): void {
  rel.rd_tableam.tuple_insert_speculative(rel, slot, cid, options, bistate, specToken);
}

/**
 * Complete "speculative insertion" started in the same transaction. If
 * succeeded is true, the tuple is fully inserted, if false, it's removed.
 */
export function table_tuple_complete_speculative(rel: RelationData, slot: TupleTableSlot, specToken: number, succeeded: boolean): void {
  rel.rd_tableam.tuple_complete_speculative(rel, slot, specToken, succeeded);
}

/**
 * Insert multiple tuples into a table.
 *
 * This is like table_tuple_insert(), but inserts multiple tuples in one
 * operation. That's often faster than calling table_tuple_insert() in a loop,
 * because e.g. the AM can reduce WAL logging and page locking overhead.
 *
 * Except for taking `nslots` tuples as input, and an array of TupleTableSlots
 * in `slots`, the parameters for table_multi_insert() are the same as for
 * table_tuple_insert().
 *
 * Note: this leaks memory into the current memory context. You can create a
 * temporary context before calling this, if that's a problem.
 */
export function table_multi_insert(rel: RelationData, slots: Arr<TupleTableSlot>, nslots: number, cid: CommandId, options: number, bistate: BulkInsertStateData): void {
  rel.rd_tableam.multi_insert(rel, slots, nslots, cid, options, bistate);
}

/**
 * Delete a tuple.
 *
 * NB: do not call this directly unless prepared to deal with
 * concurrent-update conditions.  Use simple_table_tuple_delete instead.
 *
 * Input parameters:
 * rel - table to be modified (caller must hold suitable lock)
 * tid - TID of tuple to be deleted
 * cid - delete command ID (used for visibility test, and stored into
 *   cmax if successful)
 * options - bitmask of options.  Supported values:
 *   TABLE_DELETE_CHANGING_PARTITION: the tuple is being moved to another
 *   partition table due to an update of the partition key.
 *   TABLE_DELETE_NO_LOGICAL: force-disables the emitting of logical
 *   decoding information for the tuple.  This should solely be used
 *   during table rewrites where RelationIsLogicallyLogged(rel) is not
 *   yet accurate for the new relation.
 * crosscheck - if not InvalidSnapshot, also check tuple against this
 * wait - true if should wait for any conflicting update to commit/abort
 *
 * Output parameters:
 * tmfd - filled in failure cases (see below)
 *
 * Normal, successful return value is TM_Ok, which means we did actually
 * delete it.  Failure return codes are TM_SelfModified, TM_Updated, and
 * TM_BeingModified (the last only possible if wait == false).
 *
 * In the failure cases, the routine fills *tmfd with the tuple's t_ctid,
 * t_xmax, and, if possible, t_cmax.  See comments for struct
 * TM_FailureData for additional info.
 */
export function table_tuple_delete(rel: RelationData, tid: ItemPointerData, cid: CommandId, options: number, snapshot: SnapshotData, crosscheck: SnapshotData, wait: boolean, tmfd: TM_FailureData): TM_Result {
  return rel.rd_tableam.tuple_delete(rel, tid, cid, options, snapshot, crosscheck, wait, tmfd);
}

/**
 * Update a tuple.
 *
 * NB: do not call this directly unless you are prepared to deal with
 * concurrent-update conditions.  Use simple_table_tuple_update instead.
 *
 * Input parameters:
 * rel - table to be modified (caller must hold suitable lock)
 * otid - TID of old tuple to be replaced
 * cid - update command ID (used for visibility test, and stored into
 *   cmax/cmin if successful)
 * options - bitmask of options.  Supported values:
 *   TABLE_UPDATE_NO_LOGICAL: force-disables the emitting of logical
 *   decoding information for the tuple.  This should solely be used
 *   during table rewrites where RelationIsLogicallyLogged(rel) is not
 *   yet accurate for the new relation.
 * crosscheck - if not InvalidSnapshot, also check old tuple against this
 *
 * Output parameters:
 * slot - newly constructed tuple data to store
 * tmfd - filled in failure cases (see below)
 * lockmode - filled with lock mode acquired on tuple
 * update_indexes - in success cases this is set if new index entries
 *   are required for this tuple; see TU_UpdateIndexes
 *
 * Normal, successful return value is TM_Ok, which means we did actually
 * update it.  Failure return codes are TM_SelfModified, TM_Updated, and
 * TM_BeingModified (the last only possible if wait == false).
 *
 * On success, the slot's tts_tid and tts_tableOid are updated to match the new
 * stored tuple; in particular, slot->tts_tid is set to the TID where the
 * new tuple was inserted, and its HEAP_ONLY_TUPLE flag is set iff a HOT
 * update was done.  However, any TOAST changes in the new tuple's
 * data are not reflected into *newtup.
 *
 * In the failure cases, the routine fills *tmfd with the tuple's t_ctid,
 * t_xmax, and, if possible, t_cmax.  See comments for struct TM_FailureData
 * for additional info.
 */
export function table_tuple_update(rel: RelationData, otid: ItemPointerData, slot: TupleTableSlot, cid: CommandId, options: number, snapshot: SnapshotData, crosscheck: SnapshotData, wait: boolean, tmfd: TM_FailureData, lockmode: Arr<LockTupleMode>, update_indexes: Arr<TU_UpdateIndexes>): TM_Result {
  return rel.rd_tableam.tuple_update(rel, otid, slot, cid, options, snapshot, crosscheck, wait, tmfd, lockmode, update_indexes);
}

/**
 * Lock a tuple in the specified mode.
 *
 * Input parameters:
 * rel: relation containing tuple (caller must hold suitable lock)
 * tid: TID of tuple to lock (updated if an update chain was followed)
 * snapshot: snapshot to use for visibility determinations
 * cid: current command ID (used for visibility test, and stored into
 *   tuple's cmax if lock is successful)
 * mode: lock mode desired
 * wait_policy: what to do if tuple lock is not available
 * flags:
 *   If TUPLE_LOCK_FLAG_LOCK_UPDATE_IN_PROGRESS, follow the update chain to
 *   also lock descendant tuples if lock modes don't conflict.
 *   If TUPLE_LOCK_FLAG_FIND_LAST_VERSION, follow the update chain and lock
 *   latest version.
 *
 * Output parameters:
 * *slot: contains the target tuple
 * *tmfd: filled in failure cases (see below)
 *
 * Function result may be:
 * TM_Ok: lock was successfully acquired
 * TM_Invisible: lock failed because tuple was never visible to us
 * TM_SelfModified: lock failed because tuple updated by self
 * TM_Updated: lock failed because tuple updated by other xact
 * TM_Deleted: lock failed because tuple deleted by other xact
 * TM_WouldBlock: lock couldn't be acquired and wait_policy is skip
 *
 * In the failure cases other than TM_Invisible and TM_Deleted, the routine
 * fills *tmfd with the tuple's t_ctid, t_xmax, and, if possible, t_cmax.
 * Additionally, in both success and failure cases, tmfd->traversed is set if
 * an update chain was followed.  See comments for struct TM_FailureData for
 * additional info.
 */
export function table_tuple_lock(rel: RelationData, tid: ItemPointerData, snapshot: SnapshotData, slot: TupleTableSlot, cid: CommandId, mode: LockTupleMode, wait_policy: LockWaitPolicy, flags: number, tmfd: TM_FailureData): TM_Result {
  return rel.rd_tableam.tuple_lock(rel, tid, snapshot, slot, cid, mode, wait_policy, flags, tmfd);
}

/**
 * Perform operations necessary to complete insertions made via
 * tuple_insert and multi_insert with a BulkInsertState specified.
 */
export function table_finish_bulk_insert(rel: RelationData, options: number): void {
  if (rel.rd_tableam !== null && rel.rd_tableam.finish_bulk_insert !== null) {
    rel.rd_tableam.finish_bulk_insert(rel, options);
  }
}

/**
 * Create storage for `rel` in `newrlocator`, with persistence set to
 * `persistence`.
 *
 * This is used both during relation creation and various DDL operations to
 * create new rel storage that can be filled from scratch.  When creating
 * new storage for an existing relfilelocator, this should be called before the
 * relcache entry has been updated.
 *
 * *freezeXid, *minmulti are set to the xid / multixact horizon for the table
 * that pg_class.{relfrozenxid, relminmxid} have to be set to.
 */
export function table_relation_set_new_filelocator(rel: RelationData, newrlocator: RelFileLocator, persistence: number, freezeXid: Arr<TransactionId>, minmulti: Arr<MultiXactId>): void {
  rel.rd_tableam.relation_set_new_filelocator(rel, newrlocator, persistence, freezeXid, minmulti);
}

/**
 * Remove all table contents from `rel`, in a non-transactional manner.
 * Non-transactional meaning that there's no need to support rollbacks. This
 * commonly only is used to perform truncations for relation storage created in
 * the current transaction.
 */
export function table_relation_nontransactional_truncate(rel: RelationData): void {
  rel.rd_tableam.relation_nontransactional_truncate(rel);
}

/**
 * Copy data from `rel` into the new relfilelocator `newrlocator`. The new
 * relfilelocator may not have storage associated before this function is
 * called. This is only supposed to be used for low level operations like
 * changing a relation's tablespace.
 */
export function table_relation_copy_data(rel: RelationData, newrlocator: RelFileLocator): void {
  rel.rd_tableam.relation_copy_data(rel, newrlocator);
}

/**
 * Copy data from `OldTable` into `NewTable`, as part of a CLUSTER or VACUUM
 * FULL.
 *
 * Additional Input parameters:
 * - use_sort - if true, the table contents are sorted appropriate for
 *   `OldIndex`; if false and OldIndex is not InvalidOid, the data is copied
 *   in that index's order; if false and OldIndex is InvalidOid, no sorting is
 *   performed
 * - OldIndex - see use_sort
 * - OldestXmin - computed by vacuum_get_cutoffs(), even when
 *   not needed for the relation's AM
 * - *xid_cutoff - ditto
 * - *multi_cutoff - ditto
 * - snapshot - if != NULL, ignore data changes done by transactions that this
 *  (MVCC) snapshot considers still in-progress or in the future.
 *
 * Output parameters:
 * - *xid_cutoff - rel's new relfrozenxid value, may be invalid
 * - *multi_cutoff - rel's new relminmxid value, may be invalid
 * - *tups_vacuumed - stats, for logging, if appropriate for AM
 * - *tups_recently_dead - stats, for logging, if appropriate for AM
 */
export function table_relation_copy_for_cluster(OldTable: RelationData, NewTable: RelationData, OldIndex: RelationData, use_sort: boolean, OldestXmin: TransactionId, snapshot: SnapshotData, xid_cutoff: Arr<TransactionId>, multi_cutoff: Arr<MultiXactId>, num_tuples: Arr<number>, tups_vacuumed: Arr<number>, tups_recently_dead: Arr<number>): void {
  OldTable.rd_tableam.relation_copy_for_cluster(OldTable, NewTable, OldIndex, use_sort, OldestXmin, snapshot, xid_cutoff, multi_cutoff, num_tuples, tups_vacuumed, tups_recently_dead);
}

/**
 * Perform VACUUM on the relation. The VACUUM can be triggered by a user or by
 * autovacuum. The specific actions performed by the AM will depend heavily on
 * the individual AM.
 *
 * On entry a transaction needs to already been established, and the
 * table is locked with a ShareUpdateExclusive lock.
 *
 * Note that neither VACUUM FULL (and CLUSTER), nor ANALYZE go through this
 * routine, even if (for ANALYZE) it is part of the same VACUUM command.
 */
export function table_relation_vacuum(rel: RelationData, params: VacuumParams, bstrategy: BufferAccessStrategyData): void {
  rel.rd_tableam.relation_vacuum(rel, params, bstrategy);
}

/**
 * Prepare to analyze the next block in the read stream. The scan needs to
 * have been  started with table_beginscan_analyze().  Note that this routine
 * might acquire resources like locks that are held until
 * table_scan_analyze_next_tuple() returns false.
 *
 * Returns false if block is unsuitable for sampling, true otherwise.
 */
export function table_scan_analyze_next_block(scan: TableScanDescData, stream: ReadStream): boolean {
  return scan.rs_rd.rd_tableam.scan_analyze_next_block(scan, stream);
}

/**
 * Iterate over tuples in the block selected with
 * table_scan_analyze_next_block() (which needs to have returned true, and
 * this routine may not have returned false for the same block before). If a
 * tuple that's suitable for sampling is found, true is returned and a tuple
 * is stored in `slot`.
 *
 * *liverows and *deadrows are incremented according to the encountered
 * tuples.
 */
export function table_scan_analyze_next_tuple(scan: TableScanDescData, liverows: Arr<number>, deadrows: Arr<number>, slot: TupleTableSlot): boolean {
  return scan.rs_rd.rd_tableam.scan_analyze_next_tuple(scan, liverows, deadrows, slot);
}

/**
 * table_index_build_scan - scan the table to find tuples to be indexed
 *
 * This is called back from an access-method-specific index build procedure
 * after the AM has done whatever setup it needs.  The parent table relation
 * is scanned to find tuples that should be entered into the index.  Each
 * such tuple is passed to the AM's callback routine, which does the right
 * things to add it to the new index.  After we return, the AM's index
 * build procedure does whatever cleanup it needs.
 *
 * The total count of live tuples is returned.  This is for updating pg_class
 * statistics.  (It's annoying not to be able to do that here, but we want to
 * merge that update with others; see index_update_stats.)  Note that the
 * index AM itself must keep track of the number of index tuples; we don't do
 * so here because the AM might reject some of the tuples for its own reasons,
 * such as being unable to store NULLs.
 *
 * If 'progress', the PROGRESS_SCAN_BLOCKS_TOTAL counter is updated when
 * starting the scan, and PROGRESS_SCAN_BLOCKS_DONE is updated as we go along.
 *
 * A side effect is to set indexInfo->ii_BrokenHotChain to true if we detect
 * any potentially broken HOT chains.  Currently, we set this if there are any
 * RECENTLY_DEAD or DELETE_IN_PROGRESS entries in a HOT chain, without trying
 * very hard to detect whether they're really incompatible with the chain tip.
 * This only really makes sense for heap AM, it might need to be generalized
 * for other AMs later.
 */
export function table_index_build_scan(table_rel: RelationData, index_rel: RelationData, index_info: IndexInfo, allow_sync: boolean, progress: boolean, callback: IndexBuildCallback, callback_state: any, scan: TableScanDescData): number {
  return table_rel.rd_tableam.index_build_range_scan(table_rel, index_rel, index_info, allow_sync, false, progress, 0, InvalidBlockNumber, callback, callback_state, scan);
}

/**
 * As table_index_build_scan(), except that instead of scanning the complete
 * table, only the given number of blocks are scanned.  Scan to end-of-rel can
 * be signaled by passing InvalidBlockNumber as numblocks.  Note that
 * restricting the range to scan cannot be done when requesting syncscan.
 *
 * When "anyvisible" mode is requested, all tuples visible to any transaction
 * are indexed and counted as live, including those inserted or deleted by
 * transactions that are still in progress.
 */
export function table_index_build_range_scan(table_rel: RelationData, index_rel: RelationData, index_info: IndexInfo, allow_sync: boolean, anyvisible: boolean, progress: boolean, start_blockno: BlockNumber, numblocks: BlockNumber, callback: IndexBuildCallback, callback_state: any, scan: TableScanDescData): number {
  return table_rel.rd_tableam.index_build_range_scan(table_rel, index_rel, index_info, allow_sync, anyvisible, progress, start_blockno, numblocks, callback, callback_state, scan);
}

/**
 * table_index_validate_scan - second table scan for concurrent index build
 *
 * See validate_index() for an explanation.
 */
export function table_index_validate_scan(table_rel: RelationData, index_rel: RelationData, index_info: IndexInfo, snapshot: SnapshotData, state_: ValidateIndexState): void {
  table_rel.rd_tableam.index_validate_scan(table_rel, index_rel, index_info, snapshot, state_);
}

/**
 * Return the current size of `rel` in bytes. If `forkNumber` is
 * InvalidForkNumber, return the relation's overall size, otherwise the size
 * for the indicated fork.
 *
 * Note that the overall size might not be the equivalent of the sum of sizes
 * for the individual forks for some AMs, e.g. because the AMs storage does
 * not neatly map onto the builtin types of forks.
 */
export function table_relation_size(rel: RelationData, forkNumber: ForkNumber): bigint {
  return rel.rd_tableam.relation_size(rel, forkNumber);
}

/** table_relation_needs_toast_table - does this relation need a toast table? */
export function table_relation_needs_toast_table(rel: RelationData): boolean {
  return rel.rd_tableam.relation_needs_toast_table(rel);
}

/**
 * Return the OID of the AM that should be used to implement the TOAST table
 * for this relation.
 */
export function table_relation_toast_am(rel: RelationData): Oid {
  return rel.rd_tableam.relation_toast_am(rel);
}

/**
 * Fetch all or part of a TOAST value from a TOAST table.
 *
 * If this AM is never used to implement a TOAST table, then this callback
 * is not needed. But, if toasted values are ever stored in a table of this
 * type, then you will need this callback.
 *
 * toastrel is the relation in which the toasted value is stored.
 *
 * valueid identifies which toast value is to be fetched. For the heap,
 * this corresponds to the values stored in the chunk_id column.
 *
 * attrsize is the total size of the toast value to be fetched.
 *
 * sliceoffset is the offset within the toast value of the first byte that
 * should be fetched.
 *
 * slicelength is the number of bytes from the toast value that should be
 * fetched.
 *
 * result is caller-allocated space into which the fetched bytes should be
 * stored.
 */
export function table_relation_fetch_toast_slice(toastrel: RelationData, valueid: Oid, attrsize: number, sliceoffset: number, slicelength: number, result: Ptr): void {
  if (attrsize < 0 || sliceoffset < 0 || slicelength < 0) {
    throw elog(21, 'tableam.h', 1995, 'table_relation_fetch_toast_slice')("invalid toast slice: offset %d, length %d, value size %d", sliceoffset, slicelength, attrsize);
  }
  if (slicelength > attrsize - sliceoffset) {
    throw elog(21, 'tableam.h', 1998, 'table_relation_fetch_toast_slice')("slice length is too big");
  }
  toastrel.rd_tableam.relation_fetch_toast_slice(toastrel, valueid, attrsize, sliceoffset, slicelength, result);
}

/**
 * Estimate the current size of the relation, as an AM specific workhorse for
 * estimate_rel_size(). Look there for an explanation of the parameters.
 */
export function table_relation_estimate_size(rel: RelationData, attr_widths: Arr<number>, pages: Arr<BlockNumber>, tuples: Arr<number>, allvisfrac: Arr<number>): void {
  rel.rd_tableam.relation_estimate_size(rel, attr_widths, pages, tuples, allvisfrac);
}

/**
 * Fetch / check / return tuples as part of a bitmap table scan. `scan` needs
 * to have been started via table_beginscan_bm(). Fetch the next tuple of a
 * bitmap table scan into `slot` and return true if a visible tuple was found,
 * false otherwise.
 *
 * `recheck` is set by the table AM to indicate whether or not the tuple in
 * `slot` should be rechecked. Tuples from lossy pages will always need to be
 * rechecked, but some non-lossy pages' tuples may also require recheck.
 *
 * `lossy_pages` is incremented if the block's representation in the bitmap is
 * lossy; otherwise, `exact_pages` is incremented.
 */
export function table_scan_bitmap_next_tuple(scan: TableScanDescData, slot: TupleTableSlot, recheck: Arr<boolean>, lossy_pages: Arr<bigint>, exact_pages: Arr<bigint>): boolean {
  return scan.rs_rd.rd_tableam.scan_bitmap_next_tuple(scan, slot, recheck, lossy_pages, exact_pages);
}

/**
 * Prepare to fetch tuples from the next block in a sample scan. Returns false
 * if the sample scan is finished, true otherwise. `scan` needs to have been
 * started via table_beginscan_sampling().
 *
 * This will call the TsmRoutine's NextSampleBlock() callback if necessary
 * (i.e. NextSampleBlock is not NULL), or perform a sequential scan over the
 * underlying relation.
 */
export function table_scan_sample_next_block(scan: TableScanDescData, scanstate: SampleScanState): boolean {
  return scan.rs_rd.rd_tableam.scan_sample_next_block(scan, scanstate);
}

/**
 * Fetch the next sample tuple into `slot` and return true if a visible tuple
 * was found, false otherwise. table_scan_sample_next_block() needs to
 * previously have selected a block (i.e. returned true), and no previous
 * table_scan_sample_next_tuple() for the same block may have returned false.
 *
 * This will call the TsmRoutine's NextSampleTuple() callback.
 */
export function table_scan_sample_next_tuple(scan: TableScanDescData, scanstate: SampleScanState, slot: TupleTableSlot): boolean {
  return scan.rs_rd.rd_tableam.scan_sample_next_tuple(scan, scanstate, slot);
}

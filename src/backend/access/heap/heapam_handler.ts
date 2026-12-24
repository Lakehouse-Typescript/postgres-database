// heapam_handler.c
//   heap table access method code
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/heap/heapam_handler.c
//
//
// NOTES
//   This files wires up the lower level heapam.c et al routines with the
//   tableam abstraction.
import { heap_attisnull, heap_copytuple, heap_deform_tuple, heap_form_tuple, heap_freetuple } from '../common/heaptuple.ts';
import { ss_report_location } from '../common/syncscan.ts';
import { FreeBulkInsertState, GetBulkInsertState, HeapCheckForSerializableConflictOut, heap_abort_speculative, heap_beginscan, heap_delete, heap_endscan, heap_fetch, heap_finish_speculative, heap_get_latest_tid, heap_getnext, heap_getnextslot, heap_getnextslot_tidrange, heap_index_delete_tuples, heap_insert, heap_lock_tuple, heap_multi_insert, heap_prepare_pagescan, heap_rescan, heap_set_tidrange, heap_setscanlimits, heap_update } from './heapam.ts';
import { heap_hot_search_buffer, heapam_index_fetch_begin, heapam_index_fetch_end, heapam_index_fetch_reset, heapam_index_fetch_tuple } from './heapam_indexscan.ts';
import { HeapTupleSatisfiesVacuum, HeapTupleSatisfiesVacuumHorizon, HeapTupleSatisfiesVisibility } from './heapam_visibility.ts';
import { heap_fetch_toast_slice } from './heaptoast.ts';
import { heap_get_root_tuples, heap_page_prune_opt } from './pruneheap.ts';
import { begin_heap_rewrite, end_heap_rewrite, rewrite_heap_dead_tuple, rewrite_heap_tuple } from './rewriteheap.ts';
import { heap_vacuum_rel } from './vacuumlazy.ts';
import { index_beginscan, index_endscan, index_getnext_slot, index_insert, index_rescan } from '../index/indexam.ts';
import { table_block_parallelscan_estimate, table_block_parallelscan_initialize, table_block_parallelscan_reinitialize, table_block_relation_estimate_size, table_block_relation_size, table_slot_create } from '../table/tableam.ts';
import { GetOldestMultiXactId } from '../transam/multixact.ts';
import { GetCurrentCommandId, TransactionIdIsCurrentTransactionId } from '../transam/xact.ts';
import { IsSystemRelation } from '../../catalog/catalog.ts';
import { FormIndexDatum } from '../../catalog/index.ts';
import { RelationCopyStorage, RelationCreateStorage, RelationDropStorage, RelationTruncate, log_smgrcreate } from '../../catalog/storage.ts';
import { ExecPrepareQual } from '../../executor/execExpr.ts';
import { ExecDropSingleTupleTableSlot, ExecFetchSlotHeapTuple, ExecStoreBufferHeapTuple, ExecStoreHeapTuple, ExecStorePinnedBufferHeapTuple, MakeSingleTupleTableSlot, TTSOpsBufferHeapTuple, TTSOpsHeapTuple } from '../../executor/execTuples.ts';
import { CreateExecutorState, FreeExecutorState, MakePerTupleExprContext } from '../../executor/execUtils.ts';
import { tbm_extract_page_tuple } from '../../nodes/tidbitmap.ts';
import { read_stream_next_buffer } from '../../storage/aio/read_stream.ts';
import { BufferGetBlockNumber, FlushRelationBuffers, ReadBufferExtended, ReleaseBuffer, UnlockReleaseBuffer } from '../../storage/buffer/bufmgr.ts';
import { GetOldestNonRemovableTransactionId } from '../../storage/ipc/procarray.ts';
import { ConditionalXactLockTableWait, XactLockTableWait } from '../../storage/lmgr/lmgr.ts';
import { log_lock_failures } from '../../storage/lmgr/lock.ts';
import { PredicateLockTID } from '../../storage/lmgr/predicate.ts';
import { ItemPointerCompare, ItemPointerEquals } from '../../storage/page/itemptr.ts';
import { smgrclose, smgrcreate, smgrexists } from '../../storage/smgr/smgr.ts';
import { pgstat_progress_update_multi_param, pgstat_progress_update_param } from '../../utils/activity/backend_progress.ts';
import { pgstat_assoc_relation } from '../../utils/activity/pgstat_relation.ts';
import { type_maximum_size } from '../../utils/adt/format_type.ts';
import { errcode, errmsg, errmsg_internal } from '../../utils/error/elog.ts';
import { maintenance_work_mem } from '../../utils/init/globals.ts';
import { Mode } from '../../utils/init/miscinit.ts';
import { MemoryContextReset } from '../../utils/mmgr/mcxt.ts';
import { tuplesort_end, tuplesort_performsort } from '../../utils/sort/tuplesort.ts';
import { tuplesort_begin_cluster, tuplesort_getdatum, tuplesort_getheaptuple, tuplesort_putheaptuple } from '../../utils/sort/tuplesortvariants.ts';
import { HeapTupleHeaderGetCmin } from '../../utils/time/combocid.ts';
import { GetTransactionSnapshot, RecentXmin, RegisterSnapshot, SnapshotAnyData, UnregisterSnapshot } from '../../utils/time/snapmgr.ts';
import { UNIQUE_CHECK_NO, UNIQUE_CHECK_YES } from '../../../include/access/genam.ts';
import { HEAPTUPLE_DEAD, HEAPTUPLE_DELETE_IN_PROGRESS, HEAPTUPLE_INSERT_IN_PROGRESS, HEAPTUPLE_LIVE, HEAPTUPLE_RECENTLY_DEAD, HEAP_INSERT_NO_LOGICAL, HEAP_INSERT_SPECULATIVE } from '../../../include/access/heapam.ts';
import { TOAST_TUPLE_THRESHOLD } from '../../../include/access/heaptoast.ts';
import { HeapTupleData } from '../../../include/access/htup.ts';
import { HeapTupleHeaderData } from '../../../include/access/htup_details.ts';
import { BITMAPLEN, HeapTupleHeaderGetUpdateXid, HeapTupleHeaderGetXmin, HeapTupleHeaderSetSpeculativeToken, HeapTupleIsHeapOnly, HeapTupleIsHotUpdated } from '../../../include/access/htup_details.inline.ts';
import { ParallelBlockTableScanDescData } from '../../../include/access/relscan.ts';
import { ForwardScanDirection } from '../../../include/access/sdir.ts';
import { SO_ALLOW_PAGEMODE, SO_ALLOW_SYNC, SO_HINT_REL_READ_ONLY, SO_NONE, TM_Deleted, TM_Ok, TM_SelfModified, TM_Updated, TM_WouldBlock, TUPLE_LOCK_FLAG_FIND_LAST_VERSION, TUPLE_LOCK_FLAG_LOCK_UPDATE_IN_PROGRESS, TU_None, TableAmRoutine } from '../../../include/access/tableam.ts';
import { table_beginscan, table_beginscan_strat, table_endscan, table_scan_getnextslot } from '../../../include/access/tableam.inline.ts';
import { InvalidTransactionId } from '../../../include/access/transam.ts';
import { TupleDescAttr, TupleDescCompactAttr } from '../../../include/access/tupdesc.inline.ts';
import { typalign_to_alignby } from '../../../include/access/tupmacs.inline.ts';
import { itemptr_decode } from '../../../include/catalog/index.inline.ts';
import { ATTRIBUTE_GENERATED_VIRTUAL } from '../../../include/catalog/pg_attribute_d.ts';
import { RELPERSISTENCE_UNLOGGED } from '../../../include/catalog/pg_class_d.ts';
import { TYPSTORAGE_PLAIN } from '../../../include/catalog/pg_type_d.ts';
import { PROGRESS_REPACK_HEAP_BLKS_SCANNED, PROGRESS_REPACK_HEAP_TUPLES_INSERTED, PROGRESS_REPACK_HEAP_TUPLES_SCANNED, PROGRESS_REPACK_PHASE, PROGRESS_REPACK_PHASE_INDEX_SCAN_HEAP, PROGRESS_REPACK_PHASE_SEQ_SCAN_HEAP, PROGRESS_REPACK_PHASE_SORT_TUPLES, PROGRESS_REPACK_PHASE_WRITE_NEW_HEAP, PROGRESS_REPACK_TOTAL_HEAP_BLKS, PROGRESS_SCAN_BLOCKS_DONE, PROGRESS_SCAN_BLOCKS_TOTAL } from '../../../include/commands/progress.ts';
import { INIT_FORKNUM, MAIN_FORKNUM, MAX_FORKNUM } from '../../../include/common/relpath.ts';
import { ExecQual } from '../../../include/executor/executor.inline.ts';
import { ExecClearTuple } from '../../../include/executor/tuptable.inline.ts';
import { BootstrapProcessing } from '../../../include/miscadmin.ts';
import { LockWaitBlock, LockWaitError, LockWaitSkip } from '../../../include/nodes/lockoptions.ts';
import { T_TableAmRoutine } from '../../../include/nodes/nodes.ts';
import { TBMIterateResult, TBM_MAX_TUPLES_PER_PAGE } from '../../../include/nodes/tidbitmap.ts';
import { InvalidBlockNumber } from '../../../include/storage/block.ts';
import { BlockNumberIsValid } from '../../../include/storage/block.inline.ts';
import { InvalidBuffer } from '../../../include/storage/buf.ts';
import { BUFFER_LOCK_EXCLUSIVE, BUFFER_LOCK_SHARE, BUFFER_LOCK_UNLOCK, RBM_NORMAL } from '../../../include/storage/bufmgr.ts';
import { BufferGetPage, BufferIsValid, LockBuffer } from '../../../include/storage/bufmgr.inline.ts';
import { PageGetItem, PageGetItemId, PageGetMaxOffsetNumber, PageIsAllVisible } from '../../../include/storage/bufpage.inline.ts';
import { ItemIdData } from '../../../include/storage/itemid.ts';
import { ItemPointerData } from '../../../include/storage/itemptr.ts';
import { ItemPointerCopy, ItemPointerGetBlockNumber, ItemPointerGetOffsetNumber, ItemPointerIndicatesMovedPartitions, ItemPointerIsValid, ItemPointerSet, ItemPointerSetOffsetNumber } from '../../../include/storage/itemptr.inline.ts';
import { XLTW_FetchUpdated, XLTW_InsertIndexUnique } from '../../../include/storage/lmgr.ts';
import { FirstOffsetNumber, InvalidOffsetNumber } from '../../../include/storage/off.ts';
import { RelFileLocator } from '../../../include/storage/relfilelocator.ts';
import { RelationGetSmgr } from '../../../include/utils/rel.inline.ts';
import { SNAPSHOT_DIRTY, SnapshotData } from '../../../include/utils/snapshot.ts';
import { TUPLESORT_NONE } from '../../../include/utils/tuplesort.ts';
import { Arr, Datum, Ptr, alignDown, fillAs, newArray, numbers, setPlain, struct, typed } from '../../../runtime/c.ts';
import { DatumGetInt64 } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { pfree } from '../../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../../runtime/process.ts';
import type { RewriteStateData } from './rewriteheap.ts';
import type { ReadStream } from '../../storage/aio/read_stream.ts';
import type { Tuplesortstate } from '../../utils/sort/tuplesort.ts';
import type { BitmapHeapScanDescData, HeapScanDescData } from '../../../include/access/heapam.ts';
import type { BulkInsertStateData } from '../../../include/access/hio.ts';
import type { IndexScanDescData, TableScanDescData } from '../../../include/access/relscan.ts';
import type { IndexBuildCallback, TM_FailureData, TM_Result, TU_UpdateIndexes } from '../../../include/access/tableam.ts';
import type { TsmRoutine } from '../../../include/access/tsmapi.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { CommandId, MultiXactId, TransactionId } from '../../../include/c.ts';
import type { ValidateIndexState } from '../../../include/catalog/index.ts';
import type { FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import type { ForkNumber } from '../../../include/common/relpath.ts';
import type { BufferHeapTupleTableSlot, TupleTableSlot, TupleTableSlotOps } from '../../../include/executor/tuptable.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { EState, ExprContext, ExprState, IndexInfo, SampleScanState } from '../../../include/nodes/execnodes.ts';
import type { LockTupleMode, LockWaitPolicy } from '../../../include/nodes/lockoptions.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { SMgrRelationData } from '../../../include/storage/smgr.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

export const HEAP_OVERHEAD_BYTES_PER_TUPLE = 28;
export const HEAP_USABLE_BYTES_PER_PAGE = 8168;

/** For error reports. */
const $c = 'heapam_handler.c';

/** Slot related callbacks for heap AM */
export function heapam_slot_callbacks(relation: RelationData): TupleTableSlotOps {
  return TTSOpsBufferHeapTuple;
}

/** Callbacks for non-modifying operations on individual tuples for heap AM */
export function heapam_fetch_row_version(relation: RelationData, tid: ItemPointerData, snapshot: SnapshotData, slot: TupleTableSlot): boolean {
  const bslot: BufferHeapTupleTableSlot = slot as any as BufferHeapTupleTableSlot;
  const buffer = [0];
  setPlain(bslot.tupdata.t_self, tid, 6);
  if (heap_fetch(relation, snapshot, bslot.tupdata, buffer, false)) {
    // store in slot, transferring existing pin
    ExecStorePinnedBufferHeapTuple(bslot.tupdata, slot, buffer[0]);
    slot.tts_tableOid = relation.rd_id;
    return true;
  }
  return false;
}

export function heapam_tuple_tid_valid(scan: TableScanDescData, tid: ItemPointerData): boolean {
  const hscan: HeapScanDescData = scan as any as HeapScanDescData;
  return ItemPointerIsValid(tid) && ItemPointerGetBlockNumber(tid) < hscan.rs_nblocks;
}

export function heapam_tuple_satisfies_snapshot(rel: RelationData, slot: TupleTableSlot, snapshot: SnapshotData): boolean {
  const bslot: BufferHeapTupleTableSlot = slot as any as BufferHeapTupleTableSlot;
  let res: boolean = false;
  // We need buffer pin and lock to call HeapTupleSatisfiesVisibility.
  // Caller should be holding pin, but not lock.
  LockBuffer(bslot.buffer, BUFFER_LOCK_SHARE);
  res = HeapTupleSatisfiesVisibility(bslot.tuple, snapshot, bslot.buffer);
  LockBuffer(bslot.buffer, BUFFER_LOCK_UNLOCK);
  return res;
}

/** Functions for manipulations of physical tuples for heap AM. */
export function heapam_tuple_insert(relation: RelationData, slot: TupleTableSlot, cid: CommandId, options: number, bistate: BulkInsertStateData): void {
  const shouldFree = [true];
  const tuple: HeapTupleData = ExecFetchSlotHeapTuple(slot, true, shouldFree);
  // Update the tuple with table oid
  slot.tts_tableOid = relation.rd_id;
  tuple.t_tableOid = slot.tts_tableOid;
  // Perform the insertion, and copy the resulting ItemPointer
  heap_insert(relation, tuple, cid, options, bistate);
  ItemPointerCopy(tuple.t_self, slot.tts_tid);
  if (shouldFree[0]) {
    pfree(tuple);
  }
}

export function heapam_tuple_insert_speculative(relation: RelationData, slot: TupleTableSlot, cid: CommandId, options: number, bistate: BulkInsertStateData, specToken: number): void {
  const shouldFree = [true];
  const tuple: HeapTupleData = ExecFetchSlotHeapTuple(slot, true, shouldFree);
  // Update the tuple with table oid
  slot.tts_tableOid = relation.rd_id;
  tuple.t_tableOid = slot.tts_tableOid;
  HeapTupleHeaderSetSpeculativeToken(tuple.t_data, specToken);
  options = (options | HEAP_INSERT_SPECULATIVE) >>> 0;
  // Perform the insertion, and copy the resulting ItemPointer
  heap_insert(relation, tuple, cid, options, bistate);
  ItemPointerCopy(tuple.t_self, slot.tts_tid);
  if (shouldFree[0]) {
    pfree(tuple);
  }
}

export function heapam_tuple_complete_speculative(relation: RelationData, slot: TupleTableSlot, specToken: number, succeeded: boolean): void {
  const shouldFree = [true];
  const tuple: HeapTupleData = ExecFetchSlotHeapTuple(slot, true, shouldFree);
  // adjust the tuple's state accordingly
  if (succeeded) {
    heap_finish_speculative(relation, slot.tts_tid);
  } else {
    heap_abort_speculative(relation, slot.tts_tid);
  }
  if (shouldFree[0]) {
    pfree(tuple);
  }
}

export function heapam_tuple_delete(relation: RelationData, tid: ItemPointerData, cid: CommandId, options: number, snapshot: SnapshotData, crosscheck: SnapshotData, wait: boolean, tmfd: TM_FailureData): TM_Result {
  // Currently Deleting of index tuples are handled at vacuum, in case if
  // the storage itself is cleaning the dead tuples by itself, it is the
  // time to call the index tuple deletion also.
  return heap_delete(relation, tid, cid, options, crosscheck, wait, tmfd);
}

export function heapam_tuple_update(relation: RelationData, otid: ItemPointerData, slot: TupleTableSlot, cid: CommandId, options: number, snapshot: SnapshotData, crosscheck: SnapshotData, wait: boolean, tmfd: TM_FailureData, lockmode: Arr<LockTupleMode>, update_indexes: Arr<TU_UpdateIndexes>): TM_Result {
  const shouldFree = [true];
  const tuple: HeapTupleData = ExecFetchSlotHeapTuple(slot, true, shouldFree);
  let result: TM_Result = 0;
  // Update the tuple with table oid
  slot.tts_tableOid = relation.rd_id;
  tuple.t_tableOid = slot.tts_tableOid;
  result = heap_update(relation, otid, tuple, cid, options, crosscheck, wait, tmfd, lockmode, update_indexes);
  ItemPointerCopy(tuple.t_self, slot.tts_tid);
  // Decide whether new index entries are needed for the tuple
  //
  // Note: heap_update returns the tid (location) of the new tuple in the
  // t_self field.
  //
  // If the update is not HOT, we must update all indexes. If the update is
  // HOT, it could be that we updated summarized columns, so we either
  // update only summarized indexes, or none at all.
  if (result !== TM_Ok) {
    update_indexes[0] = TU_None;
  } else if (!HeapTupleIsHeapOnly(tuple)) {
  } else {
  }
  if (shouldFree[0]) {
    pfree(tuple);
  }
  return result;
}

export function heapam_tuple_lock(relation: RelationData, tid: ItemPointerData, snapshot: SnapshotData, slot: TupleTableSlot, cid: CommandId, mode: LockTupleMode, wait_policy: LockWaitPolicy, flags: number, tmfd: TM_FailureData): TM_Result {
  let bslot: BufferHeapTupleTableSlot = null;
  let result: TM_Result = 0;
  let buffer = [0];
  let tuple: HeapTupleData = null;
  let follow_updates: boolean = false;
  bslot = slot as any as BufferHeapTupleTableSlot;
  tuple = bslot.tupdata;
  follow_updates = (flags & TUPLE_LOCK_FLAG_LOCK_UPDATE_IN_PROGRESS) !== 0;
  tmfd.traversed = false;
  tuple_lock_retry$again: for (;;) {
    setPlain(tuple.t_self, tid, 6);
    result = heap_lock_tuple(relation, tuple, cid, mode, wait_policy, follow_updates, buffer, tmfd);
    if (result === TM_Updated && (flags & TUPLE_LOCK_FLAG_FIND_LAST_VERSION) !== 0) {
      // Should not encounter speculative tuple on recheck
      ReleaseBuffer(buffer[0]);
      if (!ItemPointerEquals(tmfd.ctid, tuple.t_self)) {
        let priorXmax: TransactionId = 0;
        // it was updated, so look at the updated version
        setPlain(tid, tmfd.ctid, 6);
        // updated row should have xmin matching this xmax
        priorXmax = tmfd.xmax;
        // signal that a tuple later in the chain is getting locked
        tmfd.traversed = true;
        const SnapshotDirty = new SnapshotData();
        // fetch target tuple
        //
        // Loop here to deal with updated or busy tuples
        SnapshotDirty.snapshot_type = SNAPSHOT_DIRTY;
        for (;;) {
          if (ItemPointerIndicatesMovedPartitions(tid)) {
            throw ereport(21, $c, 322, 'heapam_tuple_lock')(errcode(16777220), errmsg("tuple to be locked was already moved to another partition due to concurrent update"));
          }
          setPlain(tuple.t_self, tid, 6);
          if (heap_fetch(relation, SnapshotDirty, tuple, buffer, true)) {
            // If xmin isn't what we're expecting, the slot must have
            // been recycled and reused for an unrelated tuple.  This
            // implies that the latest version of the row was deleted,
            // so we need do nothing.  (Should be safe to examine xmin
            // without getting buffer's content lock.  We assume
            // reading a TransactionId to be atomic, and Xmin never
            // changes in an existing tuple, except to invalid or
            // frozen, and neither of those can match priorXmax.)
            if (HeapTupleHeaderGetXmin(tuple.t_data) !== priorXmax) {
              ReleaseBuffer(buffer[0]);
              return TM_Deleted;
            }
            // otherwise xmin should not be dirty...
            if (SnapshotDirty.xmin !== 0) {
              throw ereport(21, $c, 348, 'heapam_tuple_lock')(errcode(16779816), errmsg_internal("t_xmin %u is uncommitted in tuple (%u,%u) to be updated in table \"%s\"", SnapshotDirty.xmin, ItemPointerGetBlockNumber(tuple.t_self), ItemPointerGetOffsetNumber(tuple.t_self), relation.rd_rel.relname.data));
            }
            // If tuple is being updated by other transaction then we
            // have to wait for its commit/abort, or die trying.
            if (SnapshotDirty.xmax !== 0) {
              ReleaseBuffer(buffer[0]);
              switch (wait_policy) {
                case LockWaitBlock:
                  XactLockTableWait(SnapshotDirty.xmax, relation, tuple.t_self, XLTW_FetchUpdated);
                  break;
                case LockWaitSkip:
                  if (!ConditionalXactLockTableWait(SnapshotDirty.xmax, false)) {
                    // skip instead of waiting
                    return TM_WouldBlock;
                  }
                  break;
                case LockWaitError:
                  if (!ConditionalXactLockTableWait(SnapshotDirty.xmax, log_lock_failures)) {
                    throw ereport(21, $c, 377, 'heapam_tuple_lock')(errcode(50463045), errmsg("could not obtain lock on row in relation \"%s\"", relation.rd_rel.relname.data));
                  }
                  break;
              }
              continue;
              // loop back to repeat heap_fetch
            }
            // If tuple was inserted by our own transaction, we have
            // to check cmin against cid: cmin >= current CID means
            // our command cannot see the tuple, so we should ignore
            // it. Otherwise heap_lock_tuple() will throw an error,
            // and so would any later attempt to update or delete the
            // tuple.  (We need not check cmax because
            // HeapTupleSatisfiesDirty will consider a tuple deleted
            // by our transaction dead, regardless of cmax.)  We just
            // checked that priorXmax == xmin, so we can test that
            // variable instead of doing HeapTupleHeaderGetXmin again.
            if (TransactionIdIsCurrentTransactionId(priorXmax) && HeapTupleHeaderGetCmin(tuple.t_data) >= cid) {
              tmfd.xmax = priorXmax;
              // Cmin is the problematic value, so store that. See
              // above.
              tmfd.cmax = HeapTupleHeaderGetCmin(tuple.t_data);
              ReleaseBuffer(buffer[0]);
              return TM_SelfModified;
            }
            // This is a live tuple, so try to lock it again.
            ReleaseBuffer(buffer[0]);
            continue tuple_lock_retry$again;
          }
          // If the referenced slot was actually empty, the latest
          // version of the row must have been deleted, so we need do
          // nothing.
          if (tuple.t_data === null) {
            return TM_Deleted;
          }
          // As above, if xmin isn't what we're expecting, do nothing.
          if (HeapTupleHeaderGetXmin(tuple.t_data) !== priorXmax) {
            ReleaseBuffer(buffer[0]);
            return TM_Deleted;
          }
          // If we get here, the tuple was found but failed
          // SnapshotDirty. Assuming the xmin is either a committed xact
          // or our own xact (as it certainly should be if we're trying
          // to modify the tuple), this must mean that the row was
          // updated or deleted by either a committed xact or our own
          // xact.  If it was deleted, we can ignore it; if it was
          // updated then chain up to the next version and repeat the
          // whole process.
          //
          // As above, it should be safe to examine xmax and t_ctid
          // without the buffer content lock, because they can't be
          // changing.  We'd better hold a buffer pin though.
          if (ItemPointerEquals(tuple.t_self, tuple.t_data.t_ctid)) {
            // deleted, so forget about it
            ReleaseBuffer(buffer[0]);
            return TM_Deleted;
          }
          // updated, so look at the updated row
          setPlain(tid, tuple.t_data.t_ctid, 6);
          // updated row should have xmin matching this xmax
          priorXmax = HeapTupleHeaderGetUpdateXid(tuple.t_data);
          ReleaseBuffer(buffer[0]);
          // loop back to fetch next in chain
        }
      } else {
        // tuple was deleted, so give up
        return TM_Deleted;
      }
    }
    slot.tts_tableOid = relation.rd_id;
    tuple.t_tableOid = slot.tts_tableOid;
    // store in slot, transferring existing pin
    ExecStorePinnedBufferHeapTuple(tuple, slot, buffer[0]);
    return result;
  }
}

/** DDL related callbacks for heap AM. */
export function heapam_relation_set_new_filelocator(rel: RelationData, newrlocator: RelFileLocator, persistence: number, freezeXid: Arr<TransactionId>, minmulti: Arr<MultiXactId>): void {
  let srel: SMgrRelationData = null;
  // Initialize to the minimum XID that could put tuples in the table. We
  // know that no xacts older than RecentXmin are still running, so that
  // will do.
  freezeXid[0] = RecentXmin;
  // Similarly, initialize the minimum Multixact to the first value that
  // could possibly be stored in tuples in the table.  Running transactions
  // could reuse values from their local cache, so we are careful to
  // consider all currently running multis.
  //
  // XXX this could be refined further, but is it worth the hassle?
  minmulti[0] = GetOldestMultiXactId();
  srel = RelationCreateStorage(setPlain(RelFileLocator.alloc(), newrlocator, 12), persistence, true);
  // If required, set up an init fork for an unlogged table so that it can
  // be correctly reinitialized on restart.
  if (persistence === RELPERSISTENCE_UNLOGGED) {
    smgrcreate(srel, INIT_FORKNUM, false);
    log_smgrcreate(newrlocator, INIT_FORKNUM);
  }
  smgrclose(srel);
}

export function heapam_relation_nontransactional_truncate(rel: RelationData): void {
  RelationTruncate(rel, 0);
}

export function heapam_relation_copy_data(rel: RelationData, newrlocator: RelFileLocator): void {
  let dstrel: SMgrRelationData = null;
  // Since we copy the file directly without looking at the shared buffers,
  // we'd better first flush out any pages of the source relation that are
  // in shared buffers.  We assume no new changes will be made while we are
  // holding exclusive lock on the rel.
  FlushRelationBuffers(rel);
  // Create and copy all forks of the relation, and schedule unlinking of
  // old physical files.
  //
  // NOTE: any conflict in relfilenumber value will be caught in
  // RelationCreateStorage().
  dstrel = RelationCreateStorage(setPlain(RelFileLocator.alloc(), newrlocator, 12), rel.rd_rel.relpersistence, true);
  // copy main fork
  RelationCopyStorage(RelationGetSmgr(rel), dstrel, MAIN_FORKNUM, rel.rd_rel.relpersistence);
  // copy those extra forks that exist
  for (let forkNum: ForkNumber = MAIN_FORKNUM + 1; (forkNum | 0) <= MAX_FORKNUM; forkNum++) {
    if (smgrexists(RelationGetSmgr(rel), forkNum)) {
      smgrcreate(dstrel, forkNum, false);
      // WAL log creation if the relation is persistent, or this is the
      // init fork of an unlogged relation.
      if (rel.rd_rel.relpersistence === 112 /* 'p' */ || rel.rd_rel.relpersistence === RELPERSISTENCE_UNLOGGED && (forkNum | 0) === INIT_FORKNUM) {
        log_smgrcreate(newrlocator, forkNum);
      }
      RelationCopyStorage(RelationGetSmgr(rel), dstrel, forkNum, rel.rd_rel.relpersistence);
    }
  }
  // drop old relation, and close new one
  RelationDropStorage(rel);
  smgrclose(dstrel);
}

export function heapam_relation_copy_for_cluster(OldHeap: RelationData, NewHeap: RelationData, OldIndex: RelationData, use_sort: boolean, OldestXmin: TransactionId, snapshot: SnapshotData, xid_cutoff: Arr<TransactionId>, multi_cutoff: Arr<MultiXactId>, num_tuples: Arr<number>, tups_vacuumed: Arr<number>, tups_recently_dead: Arr<number>): void {
  let rwstate: RewriteStateData = null;
  let bistate: BulkInsertStateData = null;
  let indexScan: IndexScanDescData = null;
  let tableScan: TableScanDescData = null;
  let heapScan: HeapScanDescData = null;
  let is_system_catalog: boolean = false;
  let tuplesort: Tuplesortstate = null;
  const oldTupDesc: TupleDescData = OldHeap.rd_att;
  const newTupDesc: TupleDescData = NewHeap.rd_att;
  let slot: TupleTableSlot = null;
  let natts: number = 0;
  let values: Arr<Datum> = null;
  let isnull: Arr<boolean> = null;
  let hslot: BufferHeapTupleTableSlot = null;
  let prev_cblock: BlockNumber = InvalidBlockNumber;
  const concurrent: boolean = snapshot !== null;
  // Remember if it's a system catalog
  is_system_catalog = IsSystemRelation(OldHeap);
  // Valid smgr_targblock implies something already wrote to the relation.
  // This may be harmless, but this function hasn't planned for it.
  // Preallocate values/isnull arrays
  natts = newTupDesc.natts;
  values = newArray<Datum>(natts, 0);
  isnull = newArray(natts, false);
  // In non-concurrent mode, initialize the rewrite operation.  This is not
  // needed in concurrent mode.
  if (!concurrent) {
    rwstate = begin_heap_rewrite(OldHeap, NewHeap, OldestXmin, xid_cutoff[0], multi_cutoff[0]);
  } else {
    rwstate = null;
  }
  // In concurrent mode, prepare for bulk-insert operation.
  if (concurrent) {
    bistate = GetBulkInsertState();
  } else {
    bistate = null;
  }
  // Set up sorting if wanted
  if (use_sort) {
    tuplesort = tuplesort_begin_cluster(oldTupDesc, OldIndex, maintenance_work_mem, null, TUPLESORT_NONE);
  } else {
    tuplesort = null;
  }
  // Prepare to scan the OldHeap.  To ensure we see recently-dead tuples
  // that still need to be copied, we scan with SnapshotAny and use
  // HeapTupleSatisfiesVacuum for the visibility test.
  //
  // In the CONCURRENTLY case, we do regular MVCC visibility tests, using
  // the snapshot passed by the caller.
  if (OldIndex !== null && !use_sort) {
    pgstat_progress_update_param(PROGRESS_REPACK_PHASE, 2n);
    tableScan = null;
    heapScan = null;
    indexScan = index_beginscan(OldHeap, OldIndex, snapshot ? snapshot : SnapshotAnyData, null, 0, 0, SO_NONE);
    index_rescan(indexScan, null, 0, null, 0);
  } else {
    // In scan-and-sort mode and also VACUUM FULL, set phase
    pgstat_progress_update_param(PROGRESS_REPACK_PHASE, 1n);
    tableScan = table_beginscan(OldHeap, snapshot ? snapshot : SnapshotAnyData, 0, null, SO_NONE);
    heapScan = tableScan as any as HeapScanDescData;
    indexScan = null;
    // Set total heap blocks
    pgstat_progress_update_param(PROGRESS_REPACK_TOTAL_HEAP_BLKS, BigInt(heapScan.rs_nblocks));
  }
  slot = table_slot_create(OldHeap, null);
  hslot = slot as any as BufferHeapTupleTableSlot;
  // Scan through the OldHeap, either in OldIndex order or sequentially;
  // copy each tuple into the NewHeap, or transiently to the tuplesort
  // module.  Note that we don't bother sorting dead tuples (they won't get
  // to the new table anyway).
  for (;;) {
    let tuple: HeapTupleData = null;
    let buf: Buffer = 0;
    let isdead: boolean = false;
    CHECK_FOR_INTERRUPTS();
    if (indexScan !== null) {
      if (!index_getnext_slot(indexScan, ForwardScanDirection, slot)) {
        break;
      }
      // Since we used no scan keys, should never need to recheck
      if (indexScan.xs_recheck) {
        throw elog(21, $c, 722, 'heapam_relation_copy_for_cluster')("CLUSTER does not support lossy index conditions");
      }
    } else {
      if (!table_scan_getnextslot(tableScan, ForwardScanDirection, slot)) {
        // If the last pages of the scan were empty, we would go to
        // the next phase while heap_blks_scanned != heap_blks_total.
        // Instead, to ensure that heap_blks_scanned is equivalent to
        // heap_blks_total after the table scan phase, this parameter
        // is manually updated to the correct value when the table
        // scan finishes.
        pgstat_progress_update_param(PROGRESS_REPACK_HEAP_BLKS_SCANNED, BigInt(heapScan.rs_nblocks));
        break;
      }
      // In scan-and-sort mode and also VACUUM FULL, set heap blocks
      // scanned
      //
      // Note that heapScan may start at an offset and wrap around, i.e.
      // rs_startblock may be >0, and rs_cblock may end with a number
      // below rs_startblock. To prevent showing this wraparound to the
      // user, we offset rs_cblock by rs_startblock (modulo rs_nblocks).
      if (prev_cblock !== heapScan.rs_cblock) {
        pgstat_progress_update_param(PROGRESS_REPACK_HEAP_BLKS_SCANNED, BigInt((((((heapScan.rs_cblock + heapScan.rs_nblocks) >>> 0) - heapScan.rs_startblock) >>> 0) % heapScan.rs_nblocks + 1) >>> 0));
        prev_cblock = heapScan.rs_cblock;
      }
    }
    tuple = ExecFetchSlotHeapTuple(slot, false, null);
    buf = hslot.buffer;
    // In concurrent mode, our table or index scan has used regular MVCC
    // visibility test against a snapshot passed by caller; therefore we
    // don't need another visibility test.  In non-concurrent mode
    // however, we must test the visibility of each tuple we read.
    if (!concurrent) {
      // To be able to guarantee that we can set the hint bit, acquire
      // an exclusive lock on the old buffer. We need the hint bits, set
      // in heapam_relation_copy_for_cluster() ->
      // HeapTupleSatisfiesVacuum(), to be set, as otherwise
      // reform_and_rewrite_tuple() -> rewrite_heap_tuple() will get
      // confused. Specifically, rewrite_heap_tuple() checks for
      // HEAP_XMAX_INVALID in the old tuple to determine whether to
      // check the old-to-new mapping hash table.
      //
      // It'd be better if we somehow could avoid setting hint bits on
      // the old page. One reason to use VACUUM FULL are very bloated
      // tables - rewriting most of the old table during VACUUM FULL
      // doesn't exactly help...
      LockBuffer(buf, BUFFER_LOCK_EXCLUSIVE);
      switch (HeapTupleSatisfiesVacuum(tuple, OldestXmin, buf)) {
        case HEAPTUPLE_DEAD:
          // Definitely dead
          isdead = true;
          break;
        case HEAPTUPLE_RECENTLY_DEAD:
          tups_recently_dead[0] += 1;
        case HEAPTUPLE_LIVE:
          // Live or recently dead, must copy it
          isdead = false;
          break;
        case HEAPTUPLE_INSERT_IN_PROGRESS:
          // As long as we hold exclusive lock on the relation,
          // normally the only way to see this is if it was inserted
          // earlier in our own transaction.  However, it can happen
          // in system catalogs, since we tend to release write lock
          // before commit there. Give a warning if neither case
          // applies; but in any case we had better copy it.
          if (!is_system_catalog && !TransactionIdIsCurrentTransactionId(HeapTupleHeaderGetXmin(tuple.t_data))) {
            elog(19, $c, 814, 'heapam_relation_copy_for_cluster')?.("concurrent insert in progress within table \"%s\"", OldHeap.rd_rel.relname.data);
          }
          // treat as live
          isdead = false;
          break;
        case HEAPTUPLE_DELETE_IN_PROGRESS:
          // Similar situation to INSERT_IN_PROGRESS case.
          if (!is_system_catalog && !TransactionIdIsCurrentTransactionId(HeapTupleHeaderGetUpdateXid(tuple.t_data))) {
            elog(19, $c, 826, 'heapam_relation_copy_for_cluster')?.("concurrent delete in progress within table \"%s\"", OldHeap.rd_rel.relname.data);
          }
          // treat as recently dead
          tups_recently_dead[0] += 1;
          isdead = false;
          break;
        default:
          throw elog(21, $c, 833, 'heapam_relation_copy_for_cluster')("unexpected HeapTupleSatisfiesVacuum result");
          isdead = false; // keep compiler quiet
          break;
      }
      LockBuffer(buf, BUFFER_LOCK_UNLOCK);
      if (isdead) {
        tups_vacuumed[0] += 1;
        // heap rewrite module still needs to see it...
        if (rewrite_heap_dead_tuple(rwstate, tuple)) {
          // A previous recently-dead tuple is now known dead
          tups_vacuumed[0] += 1;
          tups_recently_dead[0] -= 1;
        }
        continue;
      }
    }
    num_tuples[0] += 1;
    if (tuplesort !== null) {
      tuplesort_putheaptuple(tuplesort, tuple);
      // In scan-and-sort mode, report increase in number of tuples
      // scanned
      pgstat_progress_update_param(PROGRESS_REPACK_HEAP_TUPLES_SCANNED, BigInt(Math.trunc(num_tuples[0])));
    } else {
      if (!concurrent) {
        reform_and_rewrite_tuple(tuple, OldHeap, NewHeap, values, isnull, rwstate);
      } else {
        heap_insert_for_repack(tuple, OldHeap, NewHeap, values, isnull, bistate);
      }
      const ct_val = new BigInt64Array(2);
      // In indexscan mode and also VACUUM FULL, report increase in
      // number of tuples scanned and written
      ct_val[0] = BigInt(Math.trunc(num_tuples[0]));
      ct_val[1] = BigInt(Math.trunc(num_tuples[0]));
      const ct_index = new Int32Array([PROGRESS_REPACK_HEAP_TUPLES_SCANNED, PROGRESS_REPACK_HEAP_TUPLES_INSERTED]);
      pgstat_progress_update_multi_param(2, ct_index, ct_val);
    }
  }
  if (indexScan !== null) {
    index_endscan(indexScan);
  }
  if (tableScan !== null) {
    table_endscan(tableScan);
  }
  if (slot) {
    ExecDropSingleTupleTableSlot(slot);
  }
  // In scan-and-sort mode, complete the sort, then read out all live tuples
  // from the tuplestore and write them to the new relation.
  if (tuplesort !== null) {
    let n_tuples: number = 0;
    // Report that we are now sorting tuples
    pgstat_progress_update_param(PROGRESS_REPACK_PHASE, 3n);
    tuplesort_performsort(tuplesort);
    // Report that we are now writing new heap
    pgstat_progress_update_param(PROGRESS_REPACK_PHASE, 4n);
    for (;;) {
      let tuple: HeapTupleData = null;
      CHECK_FOR_INTERRUPTS();
      tuple = tuplesort_getheaptuple(tuplesort, true);
      if (tuple === null) {
        break;
      }
      n_tuples += 1;
      if (!concurrent) {
        reform_and_rewrite_tuple(tuple, OldHeap, NewHeap, values, isnull, rwstate);
      } else {
        heap_insert_for_repack(tuple, OldHeap, NewHeap, values, isnull, bistate);
      }
      // Report n_tuples
      pgstat_progress_update_param(PROGRESS_REPACK_HEAP_TUPLES_INSERTED, BigInt(Math.trunc(n_tuples)));
    }
    tuplesort_end(tuplesort);
  }
  // Write out any remaining tuples, and fsync if needed
  if (rwstate) {
    end_heap_rewrite(rwstate);
  }
  if (bistate) {
    FreeBulkInsertState(bistate);
  }
  // Clean up
  pfree(values);
  pfree(typed(isnull, "bool"));
}

/**
 * Prepare to analyze the next block in the read stream.  Returns false if
 * the stream is exhausted and true otherwise. The scan must have been started
 * with SO_TYPE_ANALYZE option.
 *
 * This routine holds a buffer pin and lock on the heap page.  They are held
 * until heapam_scan_analyze_next_tuple() returns false.  That is until all the
 * items of the heap page are analyzed.
 */
export function heapam_scan_analyze_next_block(scan: TableScanDescData, stream: ReadStream): boolean {
  const hscan: HeapScanDescData = scan as any as HeapScanDescData;
  // We must maintain a pin on the target page's buffer to ensure that
  // concurrent activity - e.g. HOT pruning - doesn't delete tuples out from
  // under us.  It comes from the stream already pinned.   We also choose to
  // hold sharelock on the buffer throughout --- we could release and
  // re-acquire sharelock for each tuple, but since we aren't doing much
  // work per tuple, the extra lock traffic is probably better avoided.
  hscan.rs_cbuf = read_stream_next_buffer(stream, null);
  if (!BufferIsValid(hscan.rs_cbuf)) {
    return false;
  }
  LockBuffer(hscan.rs_cbuf, BUFFER_LOCK_SHARE);
  hscan.rs_cblock = BufferGetBlockNumber(hscan.rs_cbuf);
  hscan.rs_cindex = FirstOffsetNumber;
  return true;
}

export function heapam_scan_analyze_next_tuple(scan: TableScanDescData, liverows: Arr<number>, deadrows: Arr<number>, slot: TupleTableSlot): boolean {
  const hscan: HeapScanDescData = scan as any as HeapScanDescData;
  let targpage: Ptr = null;
  let maxoffset: OffsetNumber = 0;
  let hslot: BufferHeapTupleTableSlot = null;
  hslot = slot as any as BufferHeapTupleTableSlot;
  targpage = BufferGetPage(hscan.rs_cbuf);
  maxoffset = PageGetMaxOffsetNumber(targpage);
  // Inner loop over all tuples on the selected page
  for (; hscan.rs_cindex <= maxoffset; hscan.rs_cindex++) {
    let itemid: ItemIdData = null;
    const targtuple: HeapTupleData = hslot.tupdata;
    let sample_it: boolean = false;
    const dead_after = [0];
    itemid = PageGetItemId(targpage, hscan.rs_cindex & 0xffff);
    // We ignore unused and redirect line pointers.  DEAD line pointers
    // should be counted as dead, because we need vacuum to run to get rid
    // of them.  Note that this rule agrees with the way that
    // heap_page_prune_and_freeze() counts things.
    if (!((itemid.lp_flags | 0) === 1)) {
      if ((itemid.lp_flags | 0) === 3) {
        deadrows[0] += 1;
      }
      continue;
    }
    ItemPointerSet(targtuple.t_self, hscan.rs_cblock, hscan.rs_cindex & 0xffff);
    targtuple.t_tableOid = scan.rs_rd.rd_id;
    targtuple.t_data = HeapTupleHeaderData.of(PageGetItem(targpage, itemid));
    targtuple.t_len = itemid.lp_len;
    switch (HeapTupleSatisfiesVacuumHorizon(targtuple, hscan.rs_cbuf, dead_after)) {
      case HEAPTUPLE_LIVE:
        sample_it = true;
        liverows[0] += 1;
        break;
      case HEAPTUPLE_DEAD:
      case HEAPTUPLE_RECENTLY_DEAD:
        // Count dead and recently-dead rows
        deadrows[0] += 1;
        break;
      case HEAPTUPLE_INSERT_IN_PROGRESS:
        // Insert-in-progress rows are not counted.  We assume that
        // when the inserting transaction commits or aborts, it will
        // send a stats message to increment the proper count.  This
        // works right only if that transaction ends after we finish
        // analyzing the table; if things happen in the other order,
        // its stats update will be overwritten by ours.  However, the
        // error will be large only if the other transaction runs long
        // enough to insert many tuples, so assuming it will finish
        // after us is the safer option.
        //
        // A special case is that the inserting transaction might be
        // our own.  In this case we should count and sample the row,
        // to accommodate users who load a table and analyze it in one
        // transaction.  (pgstat_report_analyze has to adjust the
        // numbers we report to the cumulative stats system to make
        // this come out right.)
        if (TransactionIdIsCurrentTransactionId(HeapTupleHeaderGetXmin(targtuple.t_data))) {
          sample_it = true;
          liverows[0] += 1;
        }
        break;
      case HEAPTUPLE_DELETE_IN_PROGRESS:
        // We count and sample delete-in-progress rows the same as
        // live ones, so that the stats counters come out right if the
        // deleting transaction commits after us, per the same
        // reasoning given above.
        //
        // If the delete was done by our own transaction, however, we
        // must count the row as dead to make pgstat_report_analyze's
        // stats adjustments come out right.  (Note: this works out
        // properly when the row was both inserted and deleted in our
        // xact.)
        //
        // The net effect of these choices is that we act as though an
        // IN_PROGRESS transaction hasn't happened yet, except if it
        // is our own transaction, which we assume has happened.
        //
        // This approach ensures that we behave sanely if we see both
        // the pre-image and post-image rows for a row being updated
        // by a concurrent transaction: we will sample the pre-image
        // but not the post-image.  We also get sane results if the
        // concurrent transaction never commits.
        if (TransactionIdIsCurrentTransactionId(HeapTupleHeaderGetUpdateXid(targtuple.t_data))) {
          deadrows[0] += 1;
        } else {
          sample_it = true;
          liverows[0] += 1;
        }
        break;
      default:
        throw elog(21, $c, 1110, 'heapam_scan_analyze_next_tuple')("unexpected HeapTupleSatisfiesVacuum result");
        break;
    }
    if (sample_it) {
      ExecStoreBufferHeapTuple(targtuple, slot, hscan.rs_cbuf);
      hscan.rs_cindex = (hscan.rs_cindex + 1) >>> 0;
      // note that we leave the buffer locked here!
      return true;
    }
  }
  // Now release the lock and pin on the page
  UnlockReleaseBuffer(hscan.rs_cbuf);
  hscan.rs_cbuf = InvalidBuffer;
  // also prevent old slot contents from having pin on page
  ExecClearTuple(slot);
  return false;
}

export function heapam_index_build_range_scan(heapRelation: RelationData, indexRelation: RelationData, indexInfo: IndexInfo, allow_sync: boolean, anyvisible: boolean, progress: boolean, start_blockno: BlockNumber, numblocks: BlockNumber, callback: IndexBuildCallback, callback_state: any, scan: TableScanDescData): number {
  let indexIt: boolean = false;
  let xwait: TransactionId = 0;
  let hscan: HeapScanDescData = null;
  let is_system_catalog: boolean = false;
  let checking_uniqueness: boolean = false;
  let heapTuple: HeapTupleData = null;
  let reltuples: number = 0;
  let predicate: ExprState = null;
  let slot: TupleTableSlot = null;
  let estate: EState = null;
  let econtext: ExprContext = null;
  let snapshot: SnapshotData = null;
  let need_unregister_snapshot: boolean = false;
  let OldestXmin: TransactionId = 0;
  let previous_blkno: BlockNumber = InvalidBlockNumber;
  let root_blkno: BlockNumber = InvalidBlockNumber;
  // sanity checks
  // Remember if it's a system catalog
  is_system_catalog = IsSystemRelation(heapRelation);
  // See whether we're verifying uniqueness/exclusion properties
  checking_uniqueness = indexInfo.ii_Unique || indexInfo.ii_ExclusionOps !== null;
  // "Any visible" mode is not compatible with uniqueness checks; make sure
  // only one of those is requested.
  // Need an EState for evaluation of index expressions and partial-index
  // predicates.  Also a slot to hold the current tuple.
  estate = CreateExecutorState();
  econtext = estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate);
  slot = table_slot_create(heapRelation, null);
  // Arrange for econtext's scan tuple to be the tuple under test
  econtext.ecxt_scantuple = slot;
  // Set up execution state for predicate, if any.
  predicate = ExecPrepareQual(indexInfo.ii_Predicate, estate);
  // Prepare for scan of the base relation.  In a normal index build, we use
  // SnapshotAny because we must retrieve all tuples and do our own time
  // qual checks (because we have to index RECENTLY_DEAD tuples). In a
  // concurrent build, or during bootstrap, we take a regular MVCC snapshot
  // and index whatever's live according to that.
  OldestXmin = InvalidTransactionId;
  // okay to ignore lazy VACUUMs here
  if (Mode !== BootstrapProcessing && !indexInfo.ii_Concurrent) {
    OldestXmin = GetOldestNonRemovableTransactionId(heapRelation);
  }
  if (scan === null) {
    // Serial index build.
    //
    // Must begin our own heap scan in this case.  We may also need to
    // register a snapshot whose lifetime is under our direct control.
    if (OldestXmin === 0) {
      snapshot = RegisterSnapshot(GetTransactionSnapshot());
      need_unregister_snapshot = true;
    } else {
      snapshot = SnapshotAnyData;
    }
    scan = table_beginscan_strat(heapRelation, snapshot, 0, null, true, allow_sync);
    // relation
    // snapshot
    // number of keys
    // scan key
    // buffer access strategy OK
    // syncscan OK?
  } else {
    // Parallel index build.
    //
    // Parallel case never registers/unregisters own snapshot.  Snapshot
    // is taken from parallel heap scan, and is SnapshotAny or an MVCC
    // snapshot, based on same criteria as serial case.
    snapshot = scan.rs_snapshot;
  }
  hscan = scan as any as HeapScanDescData;
  // Must have called GetOldestNonRemovableTransactionId() if using
  // SnapshotAny.  Shouldn't have for an MVCC snapshot. (It's especially
  // worth checking this for parallel builds, since ambuild routines that
  // support parallel builds must work these details out for themselves.)
  // Publish number of blocks to scan
  if (progress) {
    let nblocks: BlockNumber = 0;
    if (hscan.rs_parallel !== null) {
      let pbscan: ParallelBlockTableScanDescData = null;
      pbscan = ParallelBlockTableScanDescData.of(hscan.rs_parallel);
      nblocks = pbscan.phs_nblocks;
    } else {
      nblocks = hscan.rs_nblocks;
    }
    pgstat_progress_update_param(PROGRESS_SCAN_BLOCKS_TOTAL, BigInt(nblocks));
  }
  // set our scan endpoints
  if (!allow_sync) {
    heap_setscanlimits(scan, start_blockno, numblocks);
  } else {
    // syncscan can only be requested on whole relation
  }
  reltuples = 0;
  const root_offsets = numbers(Uint16Array, 291);
  const isnull = newArray(32, false);
  const values = newArray<Datum>(32, 0);
  // Scan all tuples in the base relation.
  loop: while ((heapTuple = heap_getnext(scan, ForwardScanDirection)) !== null) {
    let tupleIsAlive: boolean = false;
    CHECK_FOR_INTERRUPTS();
    // Report scan progress, if asked to.
    if (progress) {
      const blocks_done: BlockNumber = heapam_scan_get_blocks_done(hscan);
      if (blocks_done !== previous_blkno) {
        pgstat_progress_update_param(PROGRESS_SCAN_BLOCKS_DONE, BigInt(blocks_done));
        previous_blkno = blocks_done;
      }
    }
    // When dealing with a HOT-chain of updated tuples, we want to index
    // the values of the live tuple (if any), but index it under the TID
    // of the chain's root tuple.  This approach is necessary to preserve
    // the HOT-chain structure in the heap. So we need to be able to find
    // the root item offset for every tuple that's in a HOT-chain.  When
    // first reaching a new page of the relation, call
    // heap_get_root_tuples() to build a map of root item offsets on the
    // page.
    //
    // It might look unsafe to use this information across buffer
    // lock/unlock.  However, we hold ShareLock on the table so no
    // ordinary insert/update/delete should occur; and we hold pin on the
    // buffer continuously while visiting the page, so no pruning
    // operation can occur either.
    //
    // In cases with only ShareUpdateExclusiveLock on the table, it's
    // possible for some HOT tuples to appear that we didn't know about
    // when we first read the page.  To handle that case, we re-obtain the
    // list of root offsets when a HOT tuple points to a root item that we
    // don't know about.
    //
    // Also, although our opinions about tuple liveness could change while
    // we scan the page (due to concurrent transaction commits/aborts),
    // the chain root locations won't, so this info doesn't need to be
    // rebuilt after waiting for another transaction.
    //
    // Note the implied assumption that there is no more than one live
    // tuple per HOT-chain --- else we could create more than one index
    // entry pointing to the same root tuple.
    if (hscan.rs_cblock !== root_blkno) {
      const page: Ptr = BufferGetPage(hscan.rs_cbuf);
      LockBuffer(hscan.rs_cbuf, BUFFER_LOCK_SHARE);
      heap_get_root_tuples(page, root_offsets);
      LockBuffer(hscan.rs_cbuf, BUFFER_LOCK_UNLOCK);
      root_blkno = hscan.rs_cblock;
    }
    if (snapshot === SnapshotAnyData) {
      // do our own time qual check
      recheck$again: for (;;) {
        // We could possibly get away with not locking the buffer here,
        // since caller should hold ShareLock on the relation, but let's
        // be conservative about it.  (This remark is still correct even
        // with HOT-pruning: our pin on the buffer prevents pruning.)
        LockBuffer(hscan.rs_cbuf, BUFFER_LOCK_SHARE);
        // The criteria for counting a tuple as live in this block need to
        // match what analyze.c's heapam_scan_analyze_next_tuple() does,
        // otherwise CREATE INDEX and ANALYZE may produce wildly different
        // reltuples values, e.g. when there are many recently-dead
        // tuples.
        switch (HeapTupleSatisfiesVacuum(heapTuple, OldestXmin, hscan.rs_cbuf)) {
          case HEAPTUPLE_DEAD:
            // Definitely dead, we can ignore it
            indexIt = false;
            tupleIsAlive = false;
            break;
          case HEAPTUPLE_LIVE:
            // Normal case, index and unique-check it
            indexIt = true;
            tupleIsAlive = true;
            // Count it as live, too
            reltuples += 1;
            break;
          case HEAPTUPLE_RECENTLY_DEAD:
            // If tuple is recently deleted then we must index it
            // anyway to preserve MVCC semantics.  (Pre-existing
            // transactions could try to use the index after we finish
            // building it, and may need to see such tuples.)
            //
            // However, if it was HOT-updated then we must only index
            // the live tuple at the end of the HOT-chain.  Since this
            // breaks semantics for pre-existing snapshots, mark the
            // index as unusable for them.
            //
            // We don't count recently-dead tuples in reltuples, even
            // if we index them; see heapam_scan_analyze_next_tuple().
            if (HeapTupleIsHotUpdated(heapTuple)) {
              indexIt = false;
              // mark the index as unsafe for old snapshots
              indexInfo.ii_BrokenHotChain = true;
            } else {
              indexIt = true;
            }
            // In any case, exclude the tuple from unique-checking
            tupleIsAlive = false;
            break;
          case HEAPTUPLE_INSERT_IN_PROGRESS:
            // In "anyvisible" mode, this tuple is visible and we
            // don't need any further checks.
            if (anyvisible) {
              indexIt = true;
              tupleIsAlive = true;
              reltuples += 1;
              break;
            }
            // Since caller should hold ShareLock or better, normally
            // the only way to see this is if it was inserted earlier
            // in our own transaction.  However, it can happen in
            // system catalogs, since we tend to release write lock
            // before commit there.  Give a warning if neither case
            // applies.
            xwait = HeapTupleHeaderGetXmin(heapTuple.t_data);
            if (!TransactionIdIsCurrentTransactionId(xwait)) {
              if (!is_system_catalog) {
                elog(19, $c, 1446, 'heapam_index_build_range_scan')?.("concurrent insert in progress within table \"%s\"", heapRelation.rd_rel.relname.data);
              }
              // If we are performing uniqueness checks, indexing
              // such a tuple could lead to a bogus uniqueness
              // failure.  In that case we wait for the inserting
              // transaction to finish and check again.
              if (checking_uniqueness) {
                // Must drop the lock on the buffer before we wait
                LockBuffer(hscan.rs_cbuf, BUFFER_LOCK_UNLOCK);
                XactLockTableWait(xwait, heapRelation, heapTuple.t_self, XLTW_InsertIndexUnique);
                CHECK_FOR_INTERRUPTS();
                continue recheck$again;
              }
            } else {
              // For consistency with
              // heapam_scan_analyze_next_tuple(), count
              // HEAPTUPLE_INSERT_IN_PROGRESS tuples as live only
              // when inserted by our own transaction.
              reltuples += 1;
            }
            // We must index such tuples, since if the index build
            // commits then they're good.
            indexIt = true;
            tupleIsAlive = true;
            break;
          case HEAPTUPLE_DELETE_IN_PROGRESS:
            // As with INSERT_IN_PROGRESS case, this is unexpected
            // unless it's our own deletion or a system catalog; but
            // in anyvisible mode, this tuple is visible.
            if (anyvisible) {
              indexIt = true;
              tupleIsAlive = false;
              reltuples += 1;
              break;
            }
            xwait = HeapTupleHeaderGetUpdateXid(heapTuple.t_data);
            if (!TransactionIdIsCurrentTransactionId(xwait)) {
              if (!is_system_catalog) {
                elog(19, $c, 1505, 'heapam_index_build_range_scan')?.("concurrent delete in progress within table \"%s\"", heapRelation.rd_rel.relname.data);
              }
              // If we are performing uniqueness checks, assuming
              // the tuple is dead could lead to missing a
              // uniqueness violation.  In that case we wait for the
              // deleting transaction to finish and check again.
              //
              // Also, if it's a HOT-updated tuple, we should not
              // index it but rather the live tuple at the end of
              // the HOT-chain.  However, the deleting transaction
              // could abort, possibly leaving this tuple as live
              // after all, in which case it has to be indexed. The
              // only way to know what to do is to wait for the
              // deleting transaction to finish and check again.
              if (checking_uniqueness || HeapTupleIsHotUpdated(heapTuple)) {
                // Must drop the lock on the buffer before we wait
                LockBuffer(hscan.rs_cbuf, BUFFER_LOCK_UNLOCK);
                XactLockTableWait(xwait, heapRelation, heapTuple.t_self, XLTW_InsertIndexUnique);
                CHECK_FOR_INTERRUPTS();
                continue recheck$again;
              }
              // Otherwise index it but don't check for uniqueness,
              // the same as a RECENTLY_DEAD tuple.
              indexIt = true;
              // Count HEAPTUPLE_DELETE_IN_PROGRESS tuples as live,
              // if they were not deleted by the current
              // transaction.  That's what
              // heapam_scan_analyze_next_tuple() does, and we want
              // the behavior to be consistent.
              reltuples += 1;
            } else if (HeapTupleIsHotUpdated(heapTuple)) {
              // It's a HOT-updated tuple deleted by our own xact.
              // We can assume the deletion will commit (else the
              // index contents don't matter), so treat the same as
              // RECENTLY_DEAD HOT-updated tuples.
              indexIt = false;
              // mark the index as unsafe for old snapshots
              indexInfo.ii_BrokenHotChain = true;
            } else {
              // It's a regular tuple deleted by our own xact. Index
              // it, but don't check for uniqueness nor count in
              // reltuples, the same as a RECENTLY_DEAD tuple.
              indexIt = true;
            }
            // In any case, exclude the tuple from unique-checking
            tupleIsAlive = false;
            break;
          default:
            throw elog(21, $c, 1576, 'heapam_index_build_range_scan')("unexpected HeapTupleSatisfiesVacuum result");
            indexIt = tupleIsAlive = false; // keep compiler quiet
            break;
        }
        LockBuffer(hscan.rs_cbuf, BUFFER_LOCK_UNLOCK);
        if (!indexIt) {
          continue loop;
        }
        break;
      }
    } else {
      // heap_getnext did the time qual check
      tupleIsAlive = true;
      reltuples += 1;
    }
    MemoryContextReset(econtext.ecxt_per_tuple_memory);
    // Set up for predicate or expression evaluation
    ExecStoreBufferHeapTuple(heapTuple, slot, hscan.rs_cbuf);
    // In a partial index, discard tuples that don't satisfy the
    // predicate.
    if (predicate !== null) {
      if (!ExecQual(predicate, econtext)) {
        continue;
      }
    }
    // For the current heap tuple, extract all the attributes we use in
    // this index, and note which are null.  This also performs evaluation
    // of any expressions needed.
    FormIndexDatum(indexInfo, slot, estate, values, isnull);
    // You'd think we should go ahead and build the index tuple here, but
    // some index AMs want to do further processing on the data first.  So
    // pass the values[] and isnull[] arrays, instead.
    if (HeapTupleIsHeapOnly(heapTuple)) {
      // For a heap-only tuple, pretend its TID is that of the root. See
      // src/backend/access/heap/README.HOT for discussion.
      let offnum: OffsetNumber = 0;
      offnum = ItemPointerGetOffsetNumber(heapTuple.t_self);
      // If a HOT tuple points to a root that we don't know about,
      // obtain root items afresh.  If that still fails, report it as
      // corruption.
      if (root_offsets[offnum - 1] === InvalidOffsetNumber) {
        const page: Ptr = BufferGetPage(hscan.rs_cbuf);
        LockBuffer(hscan.rs_cbuf, BUFFER_LOCK_SHARE);
        heap_get_root_tuples(page, root_offsets);
        LockBuffer(hscan.rs_cbuf, BUFFER_LOCK_UNLOCK);
      }
      if (!(root_offsets[offnum - 1] !== 0 && root_offsets[offnum - 1] <= 2048)) {
        throw ereport(21, $c, 1651, 'heapam_index_build_range_scan')(errcode(16779816), errmsg_internal("failed to find parent tuple for heap-only tuple at (%u,%u) in table \"%s\"", ItemPointerGetBlockNumber(heapTuple.t_self), offnum, heapRelation.rd_rel.relname.data));
      }
      const tid = ItemPointerData.alloc();
      ItemPointerSet(tid, ItemPointerGetBlockNumber(heapTuple.t_self), root_offsets[offnum - 1]);
      // Call the AM's callback routine to process the tuple
      callback(indexRelation, tid, values, isnull, tupleIsAlive, callback_state);
    } else {
      // Call the AM's callback routine to process the tuple
      callback(indexRelation, heapTuple.t_self, values, isnull, tupleIsAlive, callback_state);
    }
  }
  // Report scan progress one last time.
  if (progress) {
    let blks_done: BlockNumber = 0;
    if (hscan.rs_parallel !== null) {
      let pbscan: ParallelBlockTableScanDescData = null;
      pbscan = ParallelBlockTableScanDescData.of(hscan.rs_parallel);
      blks_done = pbscan.phs_nblocks;
    } else {
      blks_done = hscan.rs_nblocks;
    }
    pgstat_progress_update_param(PROGRESS_SCAN_BLOCKS_DONE, BigInt(blks_done));
  }
  table_endscan(scan);
  // we can now forget our snapshot, if set and registered by us
  if (need_unregister_snapshot) {
    UnregisterSnapshot(snapshot);
  }
  ExecDropSingleTupleTableSlot(slot);
  FreeExecutorState(estate);
  // These may have been pointing to the now-gone estate
  indexInfo.ii_ExpressionsState = null;
  indexInfo.ii_PredicateState = null;
  return reltuples;
}

export function heapam_index_validate_scan(heapRelation: RelationData, indexRelation: RelationData, indexInfo: IndexInfo, snapshot: SnapshotData, state_: ValidateIndexState): void {
  let scan: TableScanDescData = null;
  let hscan: HeapScanDescData = null;
  let heapTuple: HeapTupleData = null;
  let predicate: ExprState = null;
  let slot: TupleTableSlot = null;
  let estate: EState = null;
  let econtext: ExprContext = null;
  let root_blkno: BlockNumber = InvalidBlockNumber;
  let previous_blkno: BlockNumber = InvalidBlockNumber;
  // state variables for the merge
  let indexcursor: ItemPointerData = null;
  let tuplesort_empty: boolean = false;
  // sanity checks
  // Need an EState for evaluation of index expressions and partial-index
  // predicates.  Also a slot to hold the current tuple.
  estate = CreateExecutorState();
  econtext = estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate);
  slot = MakeSingleTupleTableSlot(heapRelation.rd_att, TTSOpsHeapTuple);
  // Arrange for econtext's scan tuple to be the tuple under test
  econtext.ecxt_scantuple = slot;
  // Set up execution state for predicate, if any.
  predicate = ExecPrepareQual(indexInfo.ii_Predicate, estate);
  // Prepare for scan of the base relation.  We need just those tuples
  // satisfying the passed-in reference snapshot.  We must disable syncscan
  // here, because it's critical that we read from block zero forward to
  // match the sorted TIDs.
  scan = table_beginscan_strat(heapRelation, snapshot, 0, null, true, false);
  // relation
  // snapshot
  // number of keys
  // scan key
  // buffer access strategy OK
  // syncscan not OK
  hscan = scan as any as HeapScanDescData;
  pgstat_progress_update_param(PROGRESS_SCAN_BLOCKS_TOTAL, BigInt(hscan.rs_nblocks));
  const decoded = ItemPointerData.alloc();
  const in_index = newArray(291, false);
  const root_offsets = numbers(Uint16Array, 291);
  const isnull = newArray(32, false);
  const values = newArray<Datum>(32, 0);
  // Scan all tuples matching the snapshot.
  while ((heapTuple = heap_getnext(scan, ForwardScanDirection)) !== null) {
    const heapcursor: ItemPointerData = heapTuple.t_self;
    let root_offnum: OffsetNumber = 0;
    CHECK_FOR_INTERRUPTS();
    state_.htups += 1;
    if (previous_blkno === InvalidBlockNumber || hscan.rs_cblock !== previous_blkno) {
      pgstat_progress_update_param(PROGRESS_SCAN_BLOCKS_DONE, BigInt(hscan.rs_cblock));
      previous_blkno = hscan.rs_cblock;
    }
    // As commented in table_index_build_scan, we should index heap-only
    // tuples under the TIDs of their root tuples; so when we advance onto
    // a new heap page, build a map of root item offsets on the page.
    //
    // This complicates merging against the tuplesort output: we will
    // visit the live tuples in order by their offsets, but the root
    // offsets that we need to compare against the index contents might be
    // ordered differently.  So we might have to "look back" within the
    // tuplesort output, but only within the current page.  We handle that
    // by keeping a bool array in_index[] showing all the
    // already-passed-over tuplesort output TIDs of the current page. We
    // clear that array here, when advancing onto a new heap page.
    if (hscan.rs_cblock !== root_blkno) {
      const page: Ptr = BufferGetPage(hscan.rs_cbuf);
      LockBuffer(hscan.rs_cbuf, BUFFER_LOCK_SHARE);
      heap_get_root_tuples(page, root_offsets);
      LockBuffer(hscan.rs_cbuf, BUFFER_LOCK_UNLOCK);
      fillAs(in_index, "bool", 0, 291);
      root_blkno = hscan.rs_cblock;
    }
    let rootTuple = ItemPointerData.alloc();
    // Convert actual tuple TID to root TID
    setPlain(rootTuple, heapcursor, 6);
    root_offnum = ItemPointerGetOffsetNumber(heapcursor);
    if (HeapTupleIsHeapOnly(heapTuple)) {
      root_offnum = root_offsets[root_offnum - 1];
      if (!(root_offnum !== 0 && root_offnum <= 2048)) {
        throw ereport(21, $c, 1828, 'heapam_index_validate_scan')(errcode(16779816), errmsg_internal("failed to find parent tuple for heap-only tuple at (%u,%u) in table \"%s\"", ItemPointerGetBlockNumber(heapcursor), ItemPointerGetOffsetNumber(heapcursor), heapRelation.rd_rel.relname.data));
      }
      ItemPointerSetOffsetNumber(rootTuple, root_offnum);
    }
    // "merge" by skipping through the index tuples until we find or pass
    // the current root tuple.
    while (!tuplesort_empty && (indexcursor === null || ItemPointerCompare(indexcursor, rootTuple) < 0)) {
      const ts_val: Datum[] = [0];
      const ts_isnull = [false];
      if (indexcursor) {
        // Remember index items seen earlier on the current heap page
        if (ItemPointerGetBlockNumber(indexcursor) === root_blkno) {
          in_index[ItemPointerGetOffsetNumber(indexcursor) - 1] = true;
        }
      }
      tuplesort_empty = !tuplesort_getdatum(state_.tuplesort, true, false, ts_val, ts_isnull, null);
      if (!tuplesort_empty) {
        itemptr_decode(decoded, DatumGetInt64(ts_val[0]));
        indexcursor = decoded;
      } else {
        // Be tidy
        indexcursor = null;
      }
    }
    // If the tuplesort has overshot *and* we didn't see a match earlier,
    // then this tuple is missing from the index, so insert it.
    if ((tuplesort_empty || ItemPointerCompare(indexcursor, rootTuple) > 0) && !in_index[root_offnum - 1]) {
      MemoryContextReset(econtext.ecxt_per_tuple_memory);
      // Set up for predicate or expression evaluation
      ExecStoreHeapTuple(heapTuple, slot, false);
      // In a partial index, discard tuples that don't satisfy the
      // predicate.
      if (predicate !== null) {
        if (!ExecQual(predicate, econtext)) {
          continue;
        }
      }
      // For the current heap tuple, extract all the attributes we use
      // in this index, and note which are null.  This also performs
      // evaluation of any expressions needed.
      FormIndexDatum(indexInfo, slot, estate, values, isnull);
      // You'd think we should go ahead and build the index tuple here,
      // but some index AMs want to do further processing on the data
      // first. So pass the values[] and isnull[] arrays, instead.
      // If the tuple is already committed dead, you might think we
      // could suppress uniqueness checking, but this is no longer true
      // in the presence of HOT, because the insert is actually a proxy
      // for a uniqueness check on the whole HOT-chain.  That is, the
      // tuple we have here could be dead because it was already
      // HOT-updated, and if so the updating transaction will not have
      // thought it should insert index entries.  The index AM will
      // check the whole HOT-chain and correctly detect a conflict if
      // there is one.
      index_insert(indexRelation, values, isnull, rootTuple, heapRelation, (indexInfo.ii_Unique ? UNIQUE_CHECK_YES : UNIQUE_CHECK_NO) >>> 0, false, indexInfo);
      state_.tups_inserted += 1;
    }
  }
  table_endscan(scan);
  ExecDropSingleTupleTableSlot(slot);
  FreeExecutorState(estate);
  // These may have been pointing to the now-gone estate
  indexInfo.ii_ExpressionsState = null;
  indexInfo.ii_PredicateState = null;
}

/**
 * Return the number of blocks that have been read by this scan since
 * starting.  This is meant for progress reporting rather than be fully
 * accurate: in a parallel scan, workers can be concurrently reading blocks
 * further ahead than what we report.
 */
export function heapam_scan_get_blocks_done(hscan: HeapScanDescData): BlockNumber {
  let bpscan: ParallelBlockTableScanDescData = null;
  let startblock: BlockNumber = 0;
  let blocks_done: BlockNumber = 0;
  if (hscan.rs_parallel !== null) {
    bpscan = ParallelBlockTableScanDescData.of(hscan.rs_parallel);
    startblock = bpscan.phs_startblock;
  } else {
    startblock = hscan.rs_startblock;
  }
  // Might have wrapped around the end of the relation, if startblock was
  // not zero.
  if (hscan.rs_cblock > startblock) {
    blocks_done = (hscan.rs_cblock - startblock) >>> 0;
  } else {
    let nblocks: BlockNumber = 0;
    nblocks = bpscan !== null ? bpscan.phs_nblocks : hscan.rs_nblocks;
    blocks_done = (((nblocks - startblock) >>> 0) + hscan.rs_cblock) >>> 0;
  }
  return blocks_done;
}

// Miscellaneous callbacks for the heap AM

/**
 * Check to see whether the table needs a TOAST table.  It does only if
 * (1) there are any toastable attributes, and (2) the maximum length
 * of a tuple could exceed TOAST_TUPLE_THRESHOLD.  (We don't want to
 * create a toast table for something like "f1 varchar(20)".)
 */
export function heapam_relation_needs_toast_table(rel: RelationData): boolean {
  let data_length: number = 0;
  let maxlength_unknown: boolean = false;
  let has_toastable_attrs: boolean = false;
  const tupdesc: TupleDescData = rel.rd_att;
  let tuple_length: number = 0;
  let i: number = 0;
  for (i = 0; i < tupdesc.natts; i++) {
    const att: FormData_pg_attribute = TupleDescAttr(tupdesc, i);
    if (att.attisdropped) {
      continue;
    }
    if (att.attgenerated === ATTRIBUTE_GENERATED_VIRTUAL) {
      continue;
    }
    data_length = alignDown(data_length + (typalign_to_alignby(att.attalign) - 1), typalign_to_alignby(att.attalign)) | 0;
    if (att.attlen > 0) {
      // Fixed-length types are never toastable
      data_length += att.attlen;
    } else {
      const maxlen: number = type_maximum_size(att.atttypid, att.atttypmod);
      if (maxlen < 0) {
        maxlength_unknown = true;
      } else {
        data_length += maxlen;
      }
      if (att.attstorage !== TYPSTORAGE_PLAIN) {
        has_toastable_attrs = true;
      }
    }
  }
  if (!has_toastable_attrs) {
    return false; // nothing to toast?
  }
  if (maxlength_unknown) {
    return true; // any unlimited-length attrs?
  }
  tuple_length = alignDown(23 /* t_bits */ + BITMAPLEN(tupdesc.natts) + 7, 8) + alignDown(data_length + 7, 8) | 0;
  return tuple_length > TOAST_TUPLE_THRESHOLD;
}

/** TOAST tables for heap relations are just heap relations. */
export function heapam_relation_toast_am(rel: RelationData): Oid {
  return rel.rd_rel.relam;
}

/** Planner related callbacks for the heap AM */
export function heapam_estimate_rel_size(rel: RelationData, attr_widths: Arr<number>, pages: Arr<BlockNumber>, tuples: Arr<number>, allvisfrac: Arr<number>): void {
  table_block_relation_estimate_size(rel, attr_widths, pages, tuples, allvisfrac, HEAP_OVERHEAD_BYTES_PER_TUPLE, HEAP_USABLE_BYTES_PER_PAGE);
}

/** Executor related callbacks for the heap AM */
export function heapam_scan_bitmap_next_tuple(scan: TableScanDescData, slot: TupleTableSlot, recheck: Arr<boolean>, lossy_pages: Arr<bigint>, exact_pages: Arr<bigint>): boolean {
  const bscan: BitmapHeapScanDescData = scan as any as BitmapHeapScanDescData;
  const hscan: HeapScanDescData = bscan;
  let targoffset: OffsetNumber = 0;
  let page: Ptr = null;
  let lp: ItemIdData = null;
  // Out of range?  If so, nothing more to look at on this page
  while (hscan.rs_cindex >= hscan.rs_ntuples) {
    // Returns false if the bitmap is exhausted and there are no further
    // blocks we need to scan.
    if (!BitmapHeapScanNextBlock(scan, recheck, lossy_pages, exact_pages)) {
      return false;
    }
  }
  targoffset = hscan.rs_vistuples[hscan.rs_cindex];
  page = BufferGetPage(hscan.rs_cbuf);
  lp = PageGetItemId(page, targoffset);
  hscan.rs_ctup.t_data = HeapTupleHeaderData.of(PageGetItem(page, lp));
  hscan.rs_ctup.t_len = lp.lp_len;
  hscan.rs_ctup.t_tableOid = scan.rs_rd.rd_id;
  ItemPointerSet(hscan.rs_ctup.t_self, hscan.rs_cblock, targoffset);
  if (scan.rs_rd.pgstat_info !== null ? 1 : scan.rs_rd.pgstat_enabled ? (pgstat_assoc_relation(scan.rs_rd), 1) : 0) {
    scan.rs_rd.pgstat_info.counts.tuples_fetched++;
  }
  // Set up the result slot to point to this tuple.  Note that the slot
  // acquires a pin on the buffer.
  ExecStoreBufferHeapTuple(hscan.rs_ctup, slot, hscan.rs_cbuf);
  hscan.rs_cindex = (hscan.rs_cindex + 1) >>> 0;
  return true;
}

export function heapam_scan_sample_next_block(scan: TableScanDescData, scanstate: SampleScanState): boolean {
  const hscan: HeapScanDescData = scan as any as HeapScanDescData;
  const tsm: TsmRoutine = scanstate.tsmroutine;
  let blockno: BlockNumber = 0;
  // return false immediately if relation is empty
  if (hscan.rs_nblocks === 0) {
    return false;
  }
  // release previous scan buffer, if any
  if (BufferIsValid(hscan.rs_cbuf)) {
    ReleaseBuffer(hscan.rs_cbuf);
    hscan.rs_cbuf = InvalidBuffer;
  }
  if (tsm.NextSampleBlock) {
    blockno = tsm.NextSampleBlock(scanstate, hscan.rs_nblocks);
  } else {
    // scanning table sequentially
    if (hscan.rs_cblock === InvalidBlockNumber) {
      blockno = hscan.rs_startblock;
    } else {
      blockno = (hscan.rs_cblock + 1) >>> 0;
      if (blockno >= hscan.rs_nblocks) {
        // wrap to beginning of rel, might not have started at 0
        blockno = 0;
      }
      // Report our new scan position for synchronization purposes.
      //
      // Note: we do this before checking for end of scan so that the
      // final state of the position hint is back at the start of the
      // rel.  That's not strictly necessary, but otherwise when you run
      // the same query multiple times the starting position would shift
      // a little bit backwards on every invocation, which is confusing.
      // We don't guarantee any specific ordering in general, though.
      if (scan.rs_flags & SO_ALLOW_SYNC) {
        ss_report_location(scan.rs_rd, blockno);
      }
      if (blockno === hscan.rs_startblock) {
        blockno = InvalidBlockNumber;
      }
    }
  }
  hscan.rs_cblock = blockno;
  if (!BlockNumberIsValid(blockno)) {
    hscan.rs_inited = false;
    return false;
  }
  // Be sure to check for interrupts at least once per page.  Checks at
  // higher code levels won't be able to stop a sample scan that encounters
  // many pages' worth of consecutive dead tuples.
  CHECK_FOR_INTERRUPTS();
  // Read page using selected strategy
  hscan.rs_cbuf = ReadBufferExtended(hscan.rs_rd, MAIN_FORKNUM, blockno, RBM_NORMAL, hscan.rs_strategy);
  // in pagemode, prune the page and determine visible tuple offsets
  if (hscan.rs_flags & SO_ALLOW_PAGEMODE) {
    heap_prepare_pagescan(scan);
  }
  hscan.rs_inited = true;
  return true;
}

export function heapam_scan_sample_next_tuple(scan: TableScanDescData, scanstate: SampleScanState, slot: TupleTableSlot): boolean {
  const hscan: HeapScanDescData = scan as any as HeapScanDescData;
  const tsm: TsmRoutine = scanstate.tsmroutine;
  const blockno: BlockNumber = hscan.rs_cblock;
  const pagemode: boolean = (scan.rs_flags & SO_ALLOW_PAGEMODE) !== 0;
  let page: Ptr = null;
  let all_visible: boolean = false;
  let maxoffset: OffsetNumber = 0;
  // When not using pagemode, we must lock the buffer during tuple
  // visibility checks.
  if (!pagemode) {
    LockBuffer(hscan.rs_cbuf, BUFFER_LOCK_SHARE);
  }
  page = BufferGetPage(hscan.rs_cbuf);
  all_visible = PageIsAllVisible(page) && !scan.rs_snapshot.takenDuringRecovery;
  maxoffset = PageGetMaxOffsetNumber(page);
  for (;;) {
    let tupoffset: OffsetNumber = 0;
    CHECK_FOR_INTERRUPTS();
    // Ask the tablesample method which tuples to check on this page.
    tupoffset = tsm.NextSampleTuple(scanstate, blockno, maxoffset);
    if (tupoffset !== 0 && tupoffset <= 2048) {
      let itemid: ItemIdData = null;
      let visible: boolean = false;
      const tuple: HeapTupleData = hscan.rs_ctup;
      // Skip invalid tuple pointers.
      itemid = PageGetItemId(page, tupoffset);
      if (!((itemid.lp_flags | 0) === 1)) {
        continue;
      }
      tuple.t_data = HeapTupleHeaderData.of(PageGetItem(page, itemid));
      tuple.t_len = itemid.lp_len;
      ItemPointerSet(tuple.t_self, blockno, tupoffset);
      if (all_visible) {
        visible = true;
      } else {
        visible = SampleHeapTupleVisible(scan, hscan.rs_cbuf, tuple, tupoffset);
      }
      // in pagemode, heap_prepare_pagescan did this for us
      if (!pagemode) {
        HeapCheckForSerializableConflictOut(visible, scan.rs_rd, tuple, hscan.rs_cbuf, scan.rs_snapshot);
      }
      // Try next tuple from same page.
      if (!visible) {
        continue;
      }
      // Found visible tuple, return it.
      if (!pagemode) {
        LockBuffer(hscan.rs_cbuf, BUFFER_LOCK_UNLOCK);
      }
      ExecStoreBufferHeapTuple(tuple, slot, hscan.rs_cbuf);
      // Count successfully-fetched tuples as heap fetches
      if (scan.rs_rd.pgstat_info !== null ? 1 : scan.rs_rd.pgstat_enabled ? (pgstat_assoc_relation(scan.rs_rd), 1) : 0) {
        scan.rs_rd.pgstat_info.counts.tuples_returned++;
      }
      return true;
    } else {
      // If we get here, it means we've exhausted the items on this page
      // and it's time to move to the next.
      if (!pagemode) {
        LockBuffer(hscan.rs_cbuf, BUFFER_LOCK_UNLOCK);
      }
      ExecClearTuple(slot);
      return false;
    }
  }
}

// Helper functions for the above.

/**
 * Reconstruct and rewrite the given tuple
 *
 * We cannot simply copy the tuple as-is, for several reasons:
 *
 * 1. We'd like to squeeze out the values of any dropped columns, both
 * to save space and to ensure we have no corner-case failures. (It's
 * possible for example that the new table hasn't got a TOAST table
 * and so is unable to store any large values of dropped cols.)
 *
 * 2. The tuple might not even be legal for the new table; this is
 * currently only known to happen as an after-effect of ALTER TABLE
 * SET WITHOUT OIDS.
 *
 * So, we must reconstruct the tuple from component Datums.
 */
export function reform_and_rewrite_tuple(tuple: HeapTupleData, OldHeap: RelationData, NewHeap: RelationData, values: Arr<Datum>, isnull: Arr<boolean>, rwstate: RewriteStateData): void {
  let newtuple: HeapTupleData = null;
  newtuple = reform_tuple(tuple, OldHeap, NewHeap, values, isnull);
  // The heap rewrite module does the rest
  rewrite_heap_tuple(rwstate, tuple, newtuple);
  heap_freetuple(newtuple);
}

/**
 * Insert tuple when processing REPACK CONCURRENTLY.
 *
 * rewriteheap.c is not used in the CONCURRENTLY case because it'd be
 * difficult to do the same in the catch-up phase (as the logical
 * decoding does not provide us with sufficient visibility
 * information). Thus we must use heap_insert() both during the
 * catch-up and here.
 *
 * We pass the NO_LOGICAL flag to heap_insert() in order to skip logical
 * decoding: as soon as REPACK CONCURRENTLY swaps the relation files, it drops
 * this relation, so no logical replication subscription should need the data.
 *
 * BulkInsertState is used because many tuples are inserted in the typical
 * case.
 */
export function heap_insert_for_repack(tuple: HeapTupleData, OldHeap: RelationData, NewHeap: RelationData, values: Arr<Datum>, isnull: Arr<boolean>, bistate: BulkInsertStateData): void {
  let newtuple: HeapTupleData = null;
  newtuple = reform_tuple(tuple, OldHeap, NewHeap, values, isnull);
  heap_insert(NewHeap, newtuple, GetCurrentCommandId(true), HEAP_INSERT_NO_LOGICAL, bistate);
  heap_freetuple(newtuple);
}

/**
 * Subroutine for reform_and_rewrite_tuple and heap_insert_for_repack.
 *
 * Deform the given tuple, set values of dropped columns to NULL, and fill in
 * any values from attmissingval; then form a new tuple and return it.  If no
 * attributes need to be changed, a copy of the original tuple is returned.
 * Caller is responsible for freeing the returned tuple.
 *
 * XXX this coding assumes that both relations have the same tupledesc.
 */
export function reform_tuple(tuple: HeapTupleData, OldHeap: RelationData, NewHeap: RelationData, values: Arr<Datum>, isnull: Arr<boolean>): HeapTupleData {
  const oldTupDesc: TupleDescData = OldHeap.rd_att;
  const newTupDesc: TupleDescData = NewHeap.rd_att;
  let needs_reform: boolean = false;
  // A short tuple might require values from attmissing val, so activate the
  // coding unconditionally in that case.  The value might legitimally be
  // NULL otherwise, so this is slightly wasteful, but it probably beats
  // having to test each attribute for presence of attmissingval each time.
  if ((tuple.t_data.t_infomask2 & 0x7ff) < newTupDesc.natts) {
    needs_reform = true;
  }
  // If the column has been dropped but a value is still present, we can
  // optimize storage now by getting rid of it.
  if (!needs_reform) {
    for (let i: number = 0; i < newTupDesc.natts; i++) {
      if (TupleDescCompactAttr(newTupDesc, i).attisdropped && !heap_attisnull(tuple, i + 1, newTupDesc)) {
        needs_reform = true;
        break;
      }
    }
  }
  // Skip work if no changes are needed
  if (!needs_reform) {
    return heap_copytuple(tuple);
  }
  heap_deform_tuple(tuple, oldTupDesc, values, isnull);
  for (let i: number = 0; i < newTupDesc.natts; i++) {
    if (TupleDescCompactAttr(newTupDesc, i).attisdropped) {
      isnull[i] = true;
    }
  }
  return heap_form_tuple(newTupDesc, values, isnull);
}

/** Check visibility of the tuple. */
export function SampleHeapTupleVisible(scan: TableScanDescData, buffer: Buffer, tuple: HeapTupleData, tupoffset: OffsetNumber): boolean {
  const hscan: HeapScanDescData = scan as any as HeapScanDescData;
  if (scan.rs_flags & SO_ALLOW_PAGEMODE) {
    let start: number = 0;
    let end: number = hscan.rs_ntuples;
    // In pageatatime mode, heap_prepare_pagescan() already did visibility
    // checks, so just look at the info it left in rs_vistuples[].
    //
    // We use a binary search over the known-sorted array.  Note: we could
    // save some effort if we insisted that NextSampleTuple select tuples
    // in increasing order, but it's not clear that there would be enough
    // gain to justify the restriction.
    while (start < end) {
      const mid: number = (start + ((((end - start) >>> 0) / 2) >>> 0)) >>> 0;
      const curoffset: OffsetNumber = hscan.rs_vistuples[mid];
      if (tupoffset === curoffset) {
        return true;
      } else if (tupoffset < curoffset) {
        end = mid;
      } else {
        start = (mid + 1) >>> 0;
      }
    }
    return false;
  } else {
    // Otherwise, we have to check the tuple individually.
    return HeapTupleSatisfiesVisibility(tuple, scan.rs_snapshot, buffer);
  }
}

/**
 * Helper function get the next block of a bitmap heap scan. Returns true when
 * it got the next block and saved it in the scan descriptor and false when
 * the bitmap and or relation are exhausted.
 */
export function BitmapHeapScanNextBlock(scan: TableScanDescData, recheck: Arr<boolean>, lossy_pages: Arr<bigint>, exact_pages: Arr<bigint>): boolean {
  const bscan: BitmapHeapScanDescData = scan as any as BitmapHeapScanDescData;
  const hscan: HeapScanDescData = bscan;
  let block: BlockNumber = 0;
  const per_buffer_data = [null] as Arr<any>;
  let buffer: Buffer = 0;
  let snapshot: SnapshotData = null;
  let ntup: number = 0;
  let tbmres: TBMIterateResult = null;
  let noffsets: number = -1;
  hscan.rs_cindex = 0;
  hscan.rs_ntuples = 0;
  // Release buffer containing previous block.
  if (BufferIsValid(hscan.rs_cbuf)) {
    ReleaseBuffer(hscan.rs_cbuf);
    hscan.rs_cbuf = InvalidBuffer;
  }
  hscan.rs_cbuf = read_stream_next_buffer(hscan.rs_read_stream, per_buffer_data);
  if (hscan.rs_cbuf === 0) {
    // the bitmap is exhausted
    return false;
  }
  tbmres = TBMIterateResult.of(per_buffer_data[0]);
  const offsets = numbers(Uint16Array, 291);
  // Exact pages need their tuple offsets extracted.
  if (!tbmres.lossy) {
    noffsets = tbm_extract_page_tuple(tbmres, offsets, TBM_MAX_TUPLES_PER_PAGE);
  }
  recheck[0] = tbmres.recheck;
  block = hscan.rs_cblock = tbmres.blockno;
  buffer = hscan.rs_cbuf;
  snapshot = scan.rs_snapshot;
  ntup = 0;
  // Prune and repair fragmentation for the whole page, if possible.
  heap_page_prune_opt(scan.rs_rd, buffer, hscan.rs_vmbuffer$, (scan.rs_flags & SO_HINT_REL_READ_ONLY) !== 0);
  // We must hold share lock on the buffer content while examining tuple
  // visibility.  Afterwards, however, the tuples we have found to be
  // visible are guaranteed good as long as we hold the buffer pin.
  LockBuffer(buffer, BUFFER_LOCK_SHARE);
  // We need two separate strategies for lossy and non-lossy cases.
  if (!tbmres.lossy) {
    // Bitmap is non-lossy, so we just look through the offsets listed in
    // tbmres; but we have to follow any HOT chain starting at each such
    // offset.
    let curslot: number = 0;
    // We must have extracted the tuple offsets by now
    for (curslot = 0; curslot < noffsets; curslot++) {
      const offnum: OffsetNumber = offsets[curslot];
      const tid = ItemPointerData.alloc();
      ItemPointerSet(tid, block, offnum);
      const heapTuple = new HeapTupleData();
      if (heap_hot_search_buffer(tid, scan.rs_rd, buffer, snapshot, heapTuple, null, true)) {
        hscan.rs_vistuples[ntup++] = ItemPointerGetOffsetNumber(tid);
      }
    }
  } else {
    // Bitmap is lossy, so we must examine each line pointer on the page.
    // But we can ignore HOT chains, since we'll check each tuple anyway.
    const page: Ptr = BufferGetPage(buffer);
    const maxoff: OffsetNumber = PageGetMaxOffsetNumber(page);
    let offnum: OffsetNumber = 0;
    for (offnum = FirstOffsetNumber; offnum <= maxoff; offnum = 1 + offnum & 0xffff) {
      let lp: ItemIdData = null;
      let valid: boolean = false;
      lp = PageGetItemId(page, offnum);
      if (!((lp.lp_flags | 0) === 1)) {
        continue;
      }
      const loctup = new HeapTupleData();
      loctup.t_data = HeapTupleHeaderData.of(PageGetItem(page, lp));
      loctup.t_len = lp.lp_len;
      loctup.t_tableOid = scan.rs_rd.rd_id;
      ItemPointerSet(loctup.t_self, block, offnum);
      valid = HeapTupleSatisfiesVisibility(loctup, snapshot, buffer);
      if (valid) {
        hscan.rs_vistuples[ntup++] = offnum;
        PredicateLockTID(scan.rs_rd, loctup.t_self, snapshot, HeapTupleHeaderGetXmin(loctup.t_data));
      }
      HeapCheckForSerializableConflictOut(valid, scan.rs_rd, loctup, buffer, snapshot);
    }
  }
  LockBuffer(buffer, BUFFER_LOCK_UNLOCK);
  hscan.rs_ntuples = ntup >>> 0;
  if (tbmres.lossy) {
    lossy_pages[0]++;
  } else {
    exact_pages[0]++;
  }
  // Return true to indicate that a valid block was found and the bitmap is
  // not exhausted. If there are no visible tuples on this page,
  // hscan->rs_ntuples will be 0 and heapam_scan_bitmap_next_tuple() will
  // return false returning control to this function to advance to the next
  // block in the bitmap.
  return true;
}

// Definition of the heap table access method.
export const heapam_methods: TableAmRoutine = struct(TableAmRoutine, { type: T_TableAmRoutine, slot_callbacks: heapam_slot_callbacks, scan_begin: heap_beginscan, scan_end: heap_endscan, scan_rescan: heap_rescan, scan_getnextslot: heap_getnextslot, scan_set_tidrange: heap_set_tidrange, scan_getnextslot_tidrange: heap_getnextslot_tidrange, parallelscan_estimate: table_block_parallelscan_estimate, parallelscan_initialize: table_block_parallelscan_initialize, parallelscan_reinitialize: table_block_parallelscan_reinitialize, index_fetch_begin: heapam_index_fetch_begin, index_fetch_reset: heapam_index_fetch_reset, index_fetch_end: heapam_index_fetch_end, index_fetch_tuple: heapam_index_fetch_tuple, tuple_fetch_row_version: heapam_fetch_row_version, tuple_tid_valid: heapam_tuple_tid_valid, tuple_get_latest_tid: heap_get_latest_tid, tuple_satisfies_snapshot: heapam_tuple_satisfies_snapshot, index_delete_tuples: heap_index_delete_tuples, tuple_insert: heapam_tuple_insert, tuple_insert_speculative: heapam_tuple_insert_speculative, tuple_complete_speculative: heapam_tuple_complete_speculative, multi_insert: heap_multi_insert, tuple_delete: heapam_tuple_delete, tuple_update: heapam_tuple_update, tuple_lock: heapam_tuple_lock, relation_set_new_filelocator: heapam_relation_set_new_filelocator, relation_nontransactional_truncate: heapam_relation_nontransactional_truncate, relation_copy_data: heapam_relation_copy_data, relation_copy_for_cluster: heapam_relation_copy_for_cluster, relation_vacuum: heap_vacuum_rel, scan_analyze_next_block: heapam_scan_analyze_next_block, scan_analyze_next_tuple: heapam_scan_analyze_next_tuple, index_build_range_scan: heapam_index_build_range_scan, index_validate_scan: heapam_index_validate_scan, relation_size: table_block_relation_size, relation_needs_toast_table: heapam_relation_needs_toast_table, relation_toast_am: heapam_relation_toast_am, relation_fetch_toast_slice: heap_fetch_toast_slice, relation_estimate_size: heapam_estimate_rel_size, scan_bitmap_next_tuple: heapam_scan_bitmap_next_tuple, scan_sample_next_block: heapam_scan_sample_next_block, scan_sample_next_tuple: heapam_scan_sample_next_tuple });

export function GetHeapamTableAmRoutine(): TableAmRoutine {
  return heapam_methods;
}

export function heap_tableam_handler(fcinfo: FunctionCallInfoBaseData): Datum {
  return heapam_methods ?? 0;
}

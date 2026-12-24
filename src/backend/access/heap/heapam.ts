// heapam.c
//   heap access method code
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/heap/heapam.c
//
//
// INTERFACE ROUTINES
//   heap_beginscan  - begin relation scan
//   heap_rescan    - restart a relation scan
//   heap_endscan  - end relation scan
//   heap_getnext  - retrieve next tuple in scan
//   heap_fetch    - retrieve tuple with given tid
//   heap_insert    - insert tuple into a relation
//   heap_multi_insert - insert multiple tuples into a relation
//   heap_delete    - delete a tuple from a relation
//   heap_update    - replace a tuple in a relation with another tuple
//
// NOTES
//   This file contains the heap_ routines which implement
//   the POSTGRES heap access method used for all POSTGRES
//   relations.
import { heap_deform_tuple, heap_form_tuple, heap_freetuple } from '../common/heaptuple.ts';
import { ss_get_location, ss_report_location } from '../common/syncscan.ts';
import { GetHeapamTableAmRoutine } from './heapam_handler.ts';
import { heap_hot_search_buffer } from './heapam_indexscan.ts';
import { HeapTupleHeaderIsOnlyLocked, HeapTupleSatisfiesMVCC, HeapTupleSatisfiesMVCCBatch, HeapTupleSatisfiesUpdate, HeapTupleSatisfiesVacuum, HeapTupleSatisfiesVisibility, HeapTupleSetHintBits, SHB_ENABLED, SHB_INITIAL } from './heapam_visibility.ts';
import { heap_toast_delete, heap_toast_insert_or_update, toast_flatten_tuple } from './heaptoast.ts';
import { RelationGetBufferForTuple, RelationPutHeapTuple } from './hio.ts';
import { heap_page_prune_opt } from './pruneheap.ts';
import { visibilitymap_clear, visibilitymap_pin, visibilitymap_set } from './visibilitymap.ts';
import { synchronize_seqscans, table_block_parallelscan_nextpage, table_block_parallelscan_startblock_init } from '../table/tableam.ts';
import { GetMultiXactIdMembers, MultiXactIdCreate, MultiXactIdCreateFromMembers, MultiXactIdExpand, MultiXactIdIsRunning, MultiXactIdSetOldestMember } from '../transam/multixact.ts';
import { ParallelWorkerNumber } from '../transam/parallel.ts';
import { SubTransGetTopmostTransaction } from '../transam/subtrans.ts';
import { TransactionIdDidAbort, TransactionIdDidCommit } from '../transam/transam.ts';
import { GetCurrentCommandId, GetCurrentTransactionId, GetTopTransactionId, GetTopTransactionIdIfAny, IsInParallelMode, TransactionIdIsCurrentTransactionId, XactIsoLevel } from '../transam/xact.ts';
import { wal_level } from '../transam/xlog.ts';
import { XLogBeginInsert, XLogCheckBufferNeedsBackup, XLogInsert, XLogRegisterBlock, XLogRegisterBufData, XLogRegisterBuffer, XLogRegisterData, XLogSetRecordFlags } from '../transam/xloginsert.ts';
import { IsCatalogRelation, IsToastRelation } from '../../catalog/catalog.ts';
import { ExecFetchSlotHeapTuple, ExecStoreBufferHeapTuple } from '../../executor/execTuples.ts';
import { bms_add_member, bms_add_members, bms_free, bms_is_member, bms_next_member, bms_overlap } from '../../nodes/bitmapset.ts';
import { tbm_iterate } from '../../nodes/tidbitmap.ts';
import { XLogLogicalInfo } from '../../replication/logical/logicalctl.ts';
import { read_stream_begin_relation, read_stream_enable_stats, read_stream_end, read_stream_next_buffer, read_stream_reset } from '../../storage/aio/read_stream.ts';
import { BufferFinishSetHintBits, BufferGetBlockNumber, BufferGetTag, MarkBufferDirty, ReadBuffer, RelationGetNumberOfBlocksInFork, ReleaseBuffer, UnlockReleaseBuffer } from '../../storage/buffer/bufmgr.ts';
import { FreeAccessStrategy, GetAccessStrategy } from '../../storage/buffer/freelist.ts';
import { GlobalVisTestFor, TransactionIdIsInProgress } from '../../storage/ipc/procarray.ts';
import { ConditionalLockTuple, ConditionalXactLockTableWait, LockTuple, UnlockTuple, XactLockTableWait } from '../../storage/lmgr/lmgr.ts';
import { DoLockModesConflict, log_lock_failures } from '../../storage/lmgr/lock.ts';
import { CheckForSerializableConflictIn, CheckForSerializableConflictOut, CheckForSerializableConflictOutNeeded, PredicateLockRelation, PredicateLockTID } from '../../storage/lmgr/predicate.ts';
import { PageGetHeapFreeSpace } from '../../storage/page/bufpage.ts';
import { ItemPointerCompare, ItemPointerEquals } from '../../storage/page/itemptr.ts';
import { pgstat_assoc_relation, pgstat_count_heap_delete, pgstat_count_heap_insert, pgstat_count_heap_update } from '../../utils/activity/pgstat_relation.ts';
import { datumIsEqual } from '../../utils/adt/datum.ts';
import { AcceptInvalidationMessages, AtInplace_Inval, CacheInvalidateHeapTuple, CacheInvalidateHeapTupleInplace, ForgetInplace_Inval, PreInplace_Inval, inplaceGetInvalidationMessages } from '../../utils/cache/inval.ts';
import { RelationDecrementReferenceCount, RelationGetIndexAttrBitmap, RelationIncrementReferenceCount } from '../../utils/cache/relcache.ts';
import { errcode, errdetail_internal, errmsg, errmsg_internal } from '../../utils/error/elog.ts';
import { CritSectionCount, MyDatabaseId, MyDatabaseTableSpace, NBuffers, set_CritSectionCount } from '../../utils/init/globals.ts';
import { Mode } from '../../utils/init/miscinit.ts';
import { InjectionPointRun } from '../../utils/misc/injection_point.ts';
import { HeapTupleHeaderAdjustCmax, HeapTupleHeaderGetCmax, HeapTupleHeaderGetCmin } from '../../utils/time/combocid.ts';
import { InvalidateCatalogSnapshot, SnapshotAnyData, TransactionXmin, UnregisterSnapshot } from '../../utils/time/snapmgr.ts';
import { BatchMVCCState, BitmapHeapScanDescData, HEAPTUPLE_DEAD, HEAPTUPLE_DELETE_IN_PROGRESS, HEAPTUPLE_INSERT_IN_PROGRESS, HEAPTUPLE_LIVE, HEAPTUPLE_RECENTLY_DEAD, HEAP_FREEZE_CHECK_XMAX_ABORTED, HEAP_FREEZE_CHECK_XMIN_COMMITTED, HEAP_INSERT_FROZEN, HEAP_INSERT_NO_LOGICAL, HEAP_INSERT_SPECULATIVE, HeapPageFreeze, HeapScanDescData, HeapTupleFreeze } from '../../../include/access/heapam.ts';
import { heap_execute_freeze_tuple } from '../../../include/access/heapam.inline.ts';
import { HEAP_DELETE_BLKREF_HEAP, HEAP_DELETE_BLKREF_VM, HEAP_INSERT_BLKREF_HEAP, HEAP_INSERT_BLKREF_VM, HEAP_LOCK_BLKREF_HEAP, HEAP_LOCK_BLKREF_VM, HEAP_MULTI_INSERT_BLKREF_HEAP, HEAP_MULTI_INSERT_BLKREF_VM, HEAP_UPDATE_BLKREF_HEAP_NEW, HEAP_UPDATE_BLKREF_HEAP_OLD, HEAP_UPDATE_BLKREF_VM_NEW, HEAP_UPDATE_BLKREF_VM_OLD, MinSizeOfHeapInplace, SizeOfHeapConfirm, SizeOfHeapDelete, SizeOfHeapHeader, SizeOfHeapInsert, SizeOfHeapLock, SizeOfHeapLockUpdated, SizeOfHeapMultiInsert, SizeOfHeapNewCid, SizeOfHeapUpdate, SizeOfMultiInsertTuple, XLHL_KEYS_UPDATED, XLHL_XMAX_EXCL_LOCK, XLHL_XMAX_IS_MULTI, XLHL_XMAX_KEYSHR_LOCK, XLHL_XMAX_LOCK_ONLY, XLH_DELETE_ALL_VISIBLE_CLEARED, XLH_DELETE_CONTAINS_OLD_KEY, XLH_DELETE_CONTAINS_OLD_TUPLE, XLH_DELETE_IS_PARTITION_MOVE, XLH_DELETE_IS_SUPER, XLH_DELETE_NO_LOGICAL, XLH_FREEZE_XVAC, XLH_INSERT_ALL_FROZEN_SET, XLH_INSERT_ALL_VISIBLE_CLEARED, XLH_INSERT_CONTAINS_NEW_TUPLE, XLH_INSERT_IS_SPECULATIVE, XLH_INSERT_LAST_IN_MULTI, XLH_INSERT_ON_TOAST_RELATION, XLH_INVALID_XVAC, XLH_LOCK_ALL_FROZEN_CLEARED, XLH_UPDATE_CONTAINS_NEW_TUPLE, XLH_UPDATE_CONTAINS_OLD_KEY, XLH_UPDATE_CONTAINS_OLD_TUPLE, XLH_UPDATE_NEW_ALL_VISIBLE_CLEARED, XLH_UPDATE_OLD_ALL_VISIBLE_CLEARED, XLH_UPDATE_PREFIX_FROM_OLD, XLH_UPDATE_SUFFIX_FROM_OLD, XLOG_HEAP2_LOCK_UPDATED, XLOG_HEAP2_MULTI_INSERT, XLOG_HEAP2_NEW_CID, XLOG_HEAP_CONFIRM, XLOG_HEAP_DELETE, XLOG_HEAP_HOT_UPDATE, XLOG_HEAP_INIT_PAGE, XLOG_HEAP_INPLACE, XLOG_HEAP_INSERT, XLOG_HEAP_LOCK, XLOG_HEAP_UPDATE, xl_heap_confirm, xl_heap_delete, xl_heap_header, xl_heap_inplace, xl_heap_insert, xl_heap_lock, xl_heap_lock_updated, xl_heap_multi_insert, xl_heap_new_cid, xl_heap_update, xl_multi_insert_tuple } from '../../../include/access/heapam_xlog.ts';
import { TOAST_TUPLE_THRESHOLD } from '../../../include/access/heaptoast.ts';
import { BulkInsertStateData } from '../../../include/access/hio.ts';
import { HeapTupleData } from '../../../include/access/htup.ts';
import { HEAP2_XACT_MASK, HEAP_COMBOCID, HEAP_HOT_UPDATED, HEAP_KEYS_UPDATED, HEAP_LOCK_MASK, HEAP_MOVED, HEAP_MOVED_OFF, HEAP_UPDATED, HEAP_XACT_MASK, HEAP_XMAX_BITS, HEAP_XMAX_COMMITTED, HEAP_XMAX_EXCL_LOCK, HEAP_XMAX_INVALID, HEAP_XMAX_IS_MULTI, HEAP_XMAX_KEYSHR_LOCK, HEAP_XMAX_LOCK_ONLY, HEAP_XMAX_SHR_LOCK, HEAP_XMIN_FROZEN, HeapTupleHeaderData, SizeofHeapTupleHeader } from '../../../include/access/htup_details.ts';
import { HEAP_LOCKED_UPGRADED, HEAP_XMAX_IS_EXCL_LOCKED, HEAP_XMAX_IS_KEYSHR_LOCKED, HEAP_XMAX_IS_LOCKED_ONLY, HEAP_XMAX_IS_SHR_LOCKED, HeapTupleClearHeapOnly, HeapTupleClearHotUpdated, HeapTupleHasExternal, HeapTupleHeaderClearDatum, HeapTupleHeaderClearHotUpdated, HeapTupleHeaderGetRawCommandId, HeapTupleHeaderGetRawXmax, HeapTupleHeaderGetRawXmin, HeapTupleHeaderGetUpdateXid, HeapTupleHeaderGetXmin, HeapTupleHeaderGetXvac, HeapTupleHeaderIndicatesMovedPartitions, HeapTupleHeaderIsHeapOnly, HeapTupleHeaderIsHotUpdated, HeapTupleHeaderIsSpeculative, HeapTupleHeaderSetCmax, HeapTupleHeaderSetCmin, HeapTupleHeaderSetMovedPartitions, HeapTupleHeaderSetXmax, HeapTupleHeaderSetXmin, HeapTupleHeaderSetXminFrozen, HeapTupleHeaderXminCommitted, HeapTupleHeaderXminInvalid, HeapTupleIsHeapOnly, HeapTupleSetHeapOnly, HeapTupleSetHotUpdated, heap_getattr } from '../../../include/access/htup_details.inline.ts';
import { InvalidMultiXactId, MultiXactMember, MultiXactStatusForKeyShare, MultiXactStatusForNoKeyUpdate, MultiXactStatusForShare, MultiXactStatusForUpdate, MultiXactStatusNoKeyUpdate, MultiXactStatusUpdate } from '../../../include/access/multixact.ts';
import { MultiXactIdPrecedes } from '../../../include/access/multixact.inline.ts';
import { ParallelBlockTableScanDescData, ParallelBlockTableScanWorkerData } from '../../../include/access/relscan.ts';
import { RM_HEAP2_ID, RM_HEAP_ID } from '../../../include/access/rmgr.ts';
import { BackwardScanDirection, ForwardScanDirection } from '../../../include/access/sdir.ts';
import { ScanKeyData } from '../../../include/access/skey.ts';
import { FirstLowInvalidHeapAttributeNumber, TableOidAttributeNumber } from '../../../include/access/sysattr.ts';
import { SO_ALLOW_PAGEMODE, SO_ALLOW_STRAT, SO_ALLOW_SYNC, SO_HINT_REL_READ_ONLY, SO_SCAN_INSTRUMENT, SO_TEMP_SNAPSHOT, SO_TYPE_BITMAPSCAN, SO_TYPE_SAMPLESCAN, SO_TYPE_SEQSCAN, SO_TYPE_TIDRANGESCAN, TABLE_DELETE_CHANGING_PARTITION, TABLE_DELETE_NO_LOGICAL, TABLE_UPDATE_NO_LOGICAL, TM_BeingModified, TM_Deleted, TM_FailureData, TM_IndexDelete, TM_IndexStatus, TM_Invisible, TM_Ok, TM_SelfModified, TM_Updated, TM_WouldBlock, TU_All, TU_None, TU_Summarizing } from '../../../include/access/tableam.ts';
import { InvalidTransactionId } from '../../../include/access/transam.ts';
import { TransactionIdFollows, TransactionIdPrecedes } from '../../../include/access/transam.inline.ts';
import { TupleDescCompactAttr } from '../../../include/access/tupdesc.inline.ts';
import { HeapKeyTest } from '../../../include/access/valid.inline.ts';
import { VISIBILITYMAP_ALL_FROZEN, VISIBILITYMAP_ALL_VISIBLE, VISIBILITYMAP_VALID_BITS } from '../../../include/access/visibilitymapdefs.ts';
import { WAL_LEVEL_LOGICAL, WAL_LEVEL_REPLICA, XLOG_INCLUDE_ORIGIN } from '../../../include/access/xlog.ts';
import { REGBUF_KEEP_DATA, REGBUF_STANDARD, REGBUF_WILL_INIT } from '../../../include/access/xloginsert.ts';
import { InvalidCommandId, PGAlignedBlock } from '../../../include/c.ts';
import { RELKIND_MATVIEW, RELKIND_RELATION, REPLICA_IDENTITY_FULL, REPLICA_IDENTITY_NOTHING } from '../../../include/catalog/pg_class_d.ts';
import { VacuumCutoffs } from '../../../include/commands/vacuum.ts';
import { MAIN_FORKNUM } from '../../../include/common/relpath.ts';
import { TableScanInstrumentation } from '../../../include/executor/instrument_node.ts';
import { ExecClearTuple } from '../../../include/executor/tuptable.inline.ts';
import { BootstrapProcessing } from '../../../include/miscadmin.ts';
import { LockTupleExclusive, LockTupleKeyShare, LockTupleNoKeyExclusive, LockTupleShare, LockWaitBlock, LockWaitError, LockWaitSkip } from '../../../include/nodes/lockoptions.ts';
import { TBMIterateResult } from '../../../include/nodes/tidbitmap.ts';
import { BLCKSZ } from '../../../include/pg_config.ts';
import { pg_nextpower2_32 } from '../../../include/port/pg_bitutils.inline.ts';
import { InvalidBlockNumber } from '../../../include/storage/block.ts';
import { InvalidBuffer } from '../../../include/storage/buf.ts';
import { BAS_BULKREAD, BAS_BULKWRITE, BUFFER_LOCK_EXCLUSIVE, BUFFER_LOCK_SHARE, BUFFER_LOCK_UNLOCK } from '../../../include/storage/bufmgr.ts';
import { BufferGetBlock, BufferGetPage, BufferIsValid, LockBuffer } from '../../../include/storage/bufmgr.inline.ts';
import { PageHeaderData, SizeOfPageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageClearAllVisible, PageGetItem, PageGetItemId, PageGetMaxOffsetNumber, PageIsAllVisible, PageSetAllVisible, PageSetFull, PageSetLSN } from '../../../include/storage/bufpage.inline.ts';
import { ItemIdData } from '../../../include/storage/itemid.ts';
import { ItemPointerData } from '../../../include/storage/itemptr.ts';
import { ItemPointerCopy, ItemPointerGetBlockNumber, ItemPointerGetBlockNumberNoCheck, ItemPointerGetOffsetNumber, ItemPointerIndicatesMovedPartitions, ItemPointerSet, ItemPointerSetBlockNumber, ItemPointerSetInvalid, ItemPointerSetOffsetNumber } from '../../../include/storage/itemptr.inline.ts';
import { XLTW_Delete, XLTW_Lock, XLTW_LockUpdated, XLTW_None, XLTW_Update } from '../../../include/storage/lmgr.ts';
import { AccessExclusiveLock, AccessShareLock, ExclusiveLock, InplaceUpdateTupleLock, RowShareLock } from '../../../include/storage/lockdefs.ts';
import { FirstOffsetNumber, InvalidOffsetNumber, MaxOffsetNumber } from '../../../include/storage/off.ts';
import { READ_STREAM_DEFAULT, READ_STREAM_SEQUENTIAL, READ_STREAM_USE_BATCHING } from '../../../include/storage/read_stream.ts';
import { RelFileLocator } from '../../../include/storage/relfilelocator.ts';
import { SharedInvalidationMessage } from '../../../include/storage/sinval.ts';
import { StdRdOptions } from '../../../include/utils/rel.ts';
import { INDEX_ATTR_BITMAP_HOT_BLOCKING, INDEX_ATTR_BITMAP_IDENTITY_KEY, INDEX_ATTR_BITMAP_KEY, INDEX_ATTR_BITMAP_SUMMARIZED } from '../../../include/utils/relcache.ts';
import { SNAPSHOT_HISTORIC_MVCC, SNAPSHOT_MVCC, SNAPSHOT_NON_VACUUMABLE, SnapshotData } from '../../../include/utils/snapshot.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, addrOf, alignDown, alignPtr, allocObjs, copyAs, elemAt, lazyObjs, memOf, memcpy, newArray, offOf, ptrTo, reorder, scalarBox, setPlain, sizeof, structArray, toInt16, typed } from '../../../runtime/c.ts';
import { DatumGetObjectId, DatumGetPointer, VARATT_IS_EXTERNAL } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { pfree } from '../../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS, abort } from '../../../runtime/process.ts';
import { pg_qsort } from '../../../runtime/sort.ts';
import { testing } from '../../../runtime/testing.ts';
import type { ReadStream } from '../../storage/aio/read_stream.ts';
import type { AttrNumber } from '../../../include/access/attnum.ts';
import type { HTSV_Result } from '../../../include/access/heapam.ts';
import type { MultiXactStatus } from '../../../include/access/multixact.ts';
import type { ParallelTableScanDescData, TableScanDescData } from '../../../include/access/relscan.ts';
import type { ScanDirection } from '../../../include/access/sdir.ts';
import type { TM_IndexDeleteOp, TM_Result, TU_UpdateIndexes } from '../../../include/access/tableam.ts';
import type { CompactAttribute, TupleDescData } from '../../../include/access/tupdesc.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { CommandId, MultiXactId, TransactionId } from '../../../include/c.ts';
import type { ForkNumber } from '../../../include/common/relpath.ts';
import type { TupleTableSlot } from '../../../include/executor/tuptable.ts';
import type { Bitmapset } from '../../../include/nodes/bitmapset.ts';
import type { LockTupleMode, LockWaitPolicy } from '../../../include/nodes/lockoptions.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { XLTW_Oper } from '../../../include/storage/lmgr.ts';
import type { LOCKMODE } from '../../../include/storage/lockdefs.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { ReadStreamBlockNumberCB } from '../../../include/storage/read_stream.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

export const FRM_INVALIDATE_XMAX = 2;
export const FRM_RETURN_IS_XID = 4;
export const FRM_NOOP = 1;
export const FRM_MARK_COMMITTED = 16;
export const FRM_RETURN_IS_MULTI = 8;
export const BOTTOMUP_TOLERANCE_NBLOCKS = 3;

/**
 * This table lists the heavyweight lock mode that corresponds to each tuple
 * lock mode, as well as one or two corresponding MultiXactStatus values:
 * .lockstatus to merely lock tuples, and .updstatus to update them.  The
 * latter is set to -1 if the corresponding tuple lock mode does not allow
 * updating tuples -- see get_mxact_status_for_lock().
 *
 * These interact with InplaceUpdateTupleLock, an alias for ExclusiveLock.
 *
 * Don't look at lockstatus/updstatus directly!  Use get_mxact_status_for_lock
 * instead.
 */
export class Anon_heapam_c_129 extends Struct {
  hwlock: LOCKMODE = 0;
  lockstatus: number = 0;
  updstatus: number = 0;
  $copy(s: any): void { this.hwlock = s.hwlock; this.lockstatus = s.lockstatus; this.updstatus = s.updstatus; }
  $clear(): void { this.hwlock = 0; this.lockstatus = 0; this.updstatus = 0; }
  static at(p: Anon_heapam_c_129, i: number): Anon_heapam_c_129 { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 12;
  static $layout: Layout = [["hwlock", 0, "i32", 0], ["lockstatus", 4, "i32", 0], ["updstatus", 8, "i32", 0]];
}

/**
 * heap_index_delete_tuples uses this when determining which heap blocks it
 * must visit to help its bottom-up index deletion caller
 */
export class IndexDeleteCounts extends Struct {
  /** Number of "promising" TIDs in group */
  npromisingtids: number = 0;
  /** Number of TIDs in group */
  ntids: number = 0;
  /** Offset to group's first deltid */
  ifirsttid: number = 0;
  $copy(s: any): void { this.npromisingtids = s.npromisingtids; this.ntids = s.ntids; this.ifirsttid = s.ifirsttid; }
  $clear(): void { this.npromisingtids = 0; this.ntids = 0; this.ifirsttid = 0; }
  static at(p: IndexDeleteCounts, i: number): IndexDeleteCounts { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 6;
  static $layout: Layout = [["npromisingtids", 0, "i16", 0], ["ntids", 2, "i16", 0], ["ifirsttid", 4, "i16", 0]];
}

/** For error reports. */
const $c = 'heapam.c';

// This table lists the heavyweight lock mode that corresponds to each tuple
// lock mode, as well as one or two corresponding MultiXactStatus values:
// .lockstatus to merely lock tuples, and .updstatus to update them.  The
// latter is set to -1 if the corresponding tuple lock mode does not allow
// updating tuples -- see get_mxact_status_for_lock().
//
// These interact with InplaceUpdateTupleLock, an alias for ExclusiveLock.
//
// Don't look at lockstatus/updstatus directly!  Use get_mxact_status_for_lock
// instead.
export const tupleLockExtraInfo: Anon_heapam_c_129[] = structArray(Anon_heapam_c_129, 4, [{ hwlock: AccessShareLock, lockstatus: MultiXactStatusForKeyShare, updstatus: -1 }, { hwlock: RowShareLock, lockstatus: MultiXactStatusForShare, updstatus: -1 }, { hwlock: ExclusiveLock, lockstatus: MultiXactStatusForNoKeyUpdate, updstatus: MultiXactStatusNoKeyUpdate }, { hwlock: AccessExclusiveLock, lockstatus: MultiXactStatusForUpdate, updstatus: MultiXactStatusUpdate }]);

// KeyShare does not allow updating tuples
// Share does not allow updating tuples
// Get the LOCKMODE for a given MultiXactStatus
// Acquire heavyweight locks on tuples, using a LockTupleMode strength value.
// This is more readable than having every caller translate it to lock.h's
// LOCKMODE.
// heap_index_delete_tuples bottom-up index deletion costing constants
// heap_index_delete_tuples uses this when determining which heap blocks it
// must visit to help its bottom-up index deletion caller
// Number of "promising" TIDs in group
// Number of TIDs in group
// Offset to group's first deltid
// This table maps tuple lock strength values for each particular
// MultiXactStatus value.
export const MultiXactStatusLock: Arr<number> = new Int32Array([LockTupleKeyShare, LockTupleShare, LockTupleNoKeyExclusive, LockTupleExclusive, LockTupleNoKeyExclusive, LockTupleExclusive]);

// ForKeyShare

// ForShare

// ForNoKeyUpdate

// ForUpdate

// NoKeyUpdate

// Update

// Get the LockTupleMode for a given MultiXactStatus

/** Check that we have a valid snapshot if we might need TOAST access. */
export function AssertHasSnapshotForToast(rel: RelationData): void {
  // USE_ASSERT_CHECKING
}

// heap support routines

/**
 * Streaming read API callback for parallel sequential scans. Returns the next
 * block the caller wants from the read stream or InvalidBlockNumber when done.
 */
export function heap_scan_stream_read_next_parallel(stream: ReadStream, callback_private_data: any, per_buffer_data: any): BlockNumber {
  const scan: HeapScanDescData = callback_private_data;
  if (!scan.rs_inited) {
    // parallel scan
    table_block_parallelscan_startblock_init(scan.rs_rd, scan.rs_parallelworkerdata, ParallelBlockTableScanDescData.of(scan.rs_parallel), scan.rs_startblock, scan.rs_numblocks);
    // may return InvalidBlockNumber if there are no more blocks
    scan.rs_prefetch_block = table_block_parallelscan_nextpage(scan.rs_rd, scan.rs_parallelworkerdata, ParallelBlockTableScanDescData.of(scan.rs_parallel));
    scan.rs_inited = true;
  } else {
    scan.rs_prefetch_block = table_block_parallelscan_nextpage(scan.rs_rd, scan.rs_parallelworkerdata, ParallelBlockTableScanDescData.of(scan.rs_parallel));
  }
  return scan.rs_prefetch_block;
}

/**
 * Streaming read API callback for serial sequential and TID range scans.
 * Returns the next block the caller wants from the read stream or
 * InvalidBlockNumber when done.
 */
export function heap_scan_stream_read_next_serial(stream: ReadStream, callback_private_data: any, per_buffer_data: any): BlockNumber {
  const scan: HeapScanDescData = callback_private_data;
  if (!scan.rs_inited) {
    scan.rs_prefetch_block = heapgettup_initial_block(scan, scan.rs_dir);
    scan.rs_inited = true;
  } else {
    scan.rs_prefetch_block = heapgettup_advance_block(scan, scan.rs_prefetch_block, scan.rs_dir);
  }
  return scan.rs_prefetch_block;
}

/**
 * Read stream API callback for bitmap heap scans.
 * Returns the next block the caller wants from the read stream or
 * InvalidBlockNumber when done.
 */
export function bitmapheap_stream_read_next(pgsr: ReadStream, private_data: any, per_buffer_data: any): BlockNumber {
  const tbmres: TBMIterateResult = TBMIterateResult.of(per_buffer_data);
  const bscan: BitmapHeapScanDescData = private_data;
  const hscan: HeapScanDescData = bscan;
  const sscan: TableScanDescData = hscan;
  for (;;) {
    CHECK_FOR_INTERRUPTS();
    // no more entries in the bitmap
    if (!tbm_iterate(sscan.st, tbmres)) {
      return InvalidBlockNumber;
    }
    // Ignore any claimed entries past what we think is the end of the
    // relation. It may have been extended after the start of our scan (we
    // only hold an AccessShareLock, and it could be inserts from this
    // backend).  We don't take this optimization in SERIALIZABLE
    // isolation though, as we need to examine all invisible tuples
    // reachable by the index.
    if (XactIsoLevel !== 3 && tbmres.blockno >= hscan.rs_nblocks) {
      continue;
    }
    return tbmres.blockno;
  }
  // not reachable
}

/** initscan - scan code common to heap_beginscan and heap_rescan */
export function initscan(scan: HeapScanDescData, key: ScanKeyData, keep_startblock: boolean): void {
  let bpscan: ParallelBlockTableScanDescData = null;
  let allow_strat: boolean = false;
  let allow_sync: boolean = false;
  // Determine the number of blocks we have to scan.
  //
  // It is sufficient to do this once at scan start, since any tuples added
  // while the scan is in progress will be invisible to my snapshot anyway.
  // (That is not true when using a non-MVCC snapshot.  However, we couldn't
  // guarantee to return tuples added after scan start anyway, since they
  // might go into pages we already scanned.  To guarantee consistent
  // results for a non-MVCC snapshot, the caller must hold some higher-level
  // lock that ensures the interesting tuple(s) won't change.)
  if (scan.rs_parallel !== null) {
    bpscan = ParallelBlockTableScanDescData.of(scan.rs_parallel);
    scan.rs_nblocks = bpscan.phs_nblocks;
  } else {
    scan.rs_nblocks = RelationGetNumberOfBlocksInFork(scan.rs_rd, MAIN_FORKNUM);
  }
  // If the table is large relative to NBuffers, use a bulk-read access
  // strategy and enable synchronized scanning (see syncscan.c).  Although
  // the thresholds for these features could be different, we make them the
  // same so that there are only two behaviors to tune rather than four.
  // (However, some callers need to be able to disable one or both of these
  // behaviors, independently of the size of the table; also there is a GUC
  // variable that can disable synchronized scanning.)
  //
  // Note that table_block_parallelscan_initialize has a very similar test;
  // if you change this, consider changing that one, too.
  if (scan.rs_rd.rd_rel.relpersistence !== 116 /* 't' */ && scan.rs_nblocks > Math.trunc(NBuffers / 4) >>> 0) {
    allow_strat = (scan.rs_flags & SO_ALLOW_STRAT) !== 0;
    allow_sync = (scan.rs_flags & SO_ALLOW_SYNC) !== 0;
  } else {
    allow_strat = allow_sync = false;
  }
  if (allow_strat) {
    // During a rescan, keep the previous strategy object.
    if (scan.rs_strategy === null) {
      scan.rs_strategy = GetAccessStrategy(BAS_BULKREAD);
    }
  } else {
    if (scan.rs_strategy !== null) {
      FreeAccessStrategy(scan.rs_strategy);
    }
    scan.rs_strategy = null;
  }
  if (scan.rs_parallel !== null) {
    // For parallel scan, believe whatever ParallelTableScanDesc says.
    if (scan.rs_parallel.phs_syncscan) {
      scan.rs_flags = (scan.rs_flags | SO_ALLOW_SYNC) >>> 0;
    } else {
      scan.rs_flags = (scan.rs_flags & 4294967167) >>> 0;
    }
    // If not rescanning, initialize the startblock.  Finding the actual
    // start location is done in table_block_parallelscan_startblock_init,
    // based on whether an alternative start location has been set with
    // heap_setscanlimits, or using the syncscan location, when syncscan
    // is enabled.
    if (!keep_startblock) {
      scan.rs_startblock = InvalidBlockNumber;
    }
  } else {
    if (keep_startblock) {
      // When rescanning, we want to keep the previous startblock
      // setting, so that rewinding a cursor doesn't generate surprising
      // results.  Reset the active syncscan setting, though.
      if (allow_sync && synchronize_seqscans) {
        scan.rs_flags = (scan.rs_flags | SO_ALLOW_SYNC) >>> 0;
      } else {
        scan.rs_flags = (scan.rs_flags & 4294967167) >>> 0;
      }
    } else if (allow_sync && synchronize_seqscans) {
      scan.rs_flags = (scan.rs_flags | SO_ALLOW_SYNC) >>> 0;
      scan.rs_startblock = ss_get_location(scan.rs_rd, scan.rs_nblocks);
    } else {
      scan.rs_flags = (scan.rs_flags & 4294967167) >>> 0;
      scan.rs_startblock = 0;
    }
  }
  scan.rs_numblocks = InvalidBlockNumber;
  scan.rs_inited = false;
  scan.rs_ctup.t_data = null;
  ItemPointerSetInvalid(scan.rs_ctup.t_self);
  scan.rs_cbuf = InvalidBuffer;
  scan.rs_cblock = InvalidBlockNumber;
  scan.rs_ntuples = 0;
  scan.rs_cindex = 0;
  // Initialize to ForwardScanDirection because it is most common and
  // because heap scans go forward before going backward (e.g. CURSORs).
  scan.rs_dir = ForwardScanDirection;
  scan.rs_prefetch_block = InvalidBlockNumber;
  // page-at-a-time fields are always invalid when not rs_inited
  // copy the scan key, if appropriate
  if (key !== null && scan.rs_nkeys > 0) {
    copyAs(scan.rs_key, "obj", key, "obj", scan.rs_nkeys * ScanKeyData.$size);
  }
  // Currently, we only have a stats counter for sequential heap scans (but
  // e.g for bitmap scans the underlying bitmap index scans will be counted,
  // and for sample scans we update stats for tuple fetches).
  if (scan.rs_flags & SO_TYPE_SEQSCAN) {
    if (scan.rs_rd.pgstat_info !== null ? 1 : scan.rs_rd.pgstat_enabled ? (pgstat_assoc_relation(scan.rs_rd), 1) : 0) {
      scan.rs_rd.pgstat_info.counts.numscans++;
    }
  }
}

/**
 * heap_setscanlimits - restrict range of a heapscan
 *
 * startBlk is the page to start at
 * numBlks is number of pages to scan (InvalidBlockNumber means "all")
 */
export function heap_setscanlimits(sscan: TableScanDescData, startBlk: BlockNumber, numBlks: BlockNumber): void {
  const scan: HeapScanDescData = sscan as any as HeapScanDescData; // else too late to change
  // else rs_startblock is significant
  // Check startBlk is valid (but allow case of zero blocks...)
  scan.rs_startblock = startBlk;
  scan.rs_numblocks = numBlks;
}

/**
 * Per-tuple loop for heap_prepare_pagescan(). Pulled out so it can be called
 * multiple times, with constant arguments for all_visible,
 * check_serializable.
 */
let page_collect_tuples$batchmvcc: BatchMVCCState = null;

export function page_collect_tuples(scan: HeapScanDescData, snapshot: SnapshotData, page: Ptr, buffer: Buffer, block: BlockNumber, lines: number, all_visible: boolean, check_serializable: boolean): number {
  const batchmvcc = page_collect_tuples$batchmvcc ??= new BatchMVCCState(), relid: Oid = scan.rs_rd.rd_id, seen = scan.rs_vistuples;
  const dv = page.$m.dv, state_ = [SHB_INITIAL];
  let ntup: number = 0, nvis: number = 0;
  // page at a time should have been disabled otherwise
  for (let lineoff: OffsetNumber = FirstOffsetNumber, at = page.$o + 24; lineoff <= lines; lineoff++, at += 4) {
    // a line pointer: 15 bits of offset, 2 of flags, 15 of length
    const lp = dv.getUint32(at, true);
    if ((lp & 0x18000) !== 0x8000) {
      continue;
    }
    if (!all_visible || check_serializable) {
      const t = page.$o + (lp & 0x7fff);
      if (!check_serializable) {
        // xmin is known as committed and there is no xmax: only a snapshot older than xmin does not see the tuple
        const mask = dv.getUint16(t + 20, true);
        if ((mask & 0x900) === 0x900 && ((mask & 0x200) !== 0 || TransactionIdPrecedes(dv.getUint32(t, true), snapshot.xmin))) {
          seen[nvis++] = lineoff;
          continue;
        }
      }
      const tup: HeapTupleData = batchmvcc.tuples[ntup];
      tup.t_data = new HeapTupleHeaderData(page.$m, t);
      tup.t_len = lp >>> 17;
      tup.t_tableOid = relid;
      ItemPointerSet(tup.t_self, block, lineoff);
      const valid = all_visible || HeapTupleSatisfiesMVCC(tup, snapshot, buffer, state_);
      if (check_serializable) {
        batchmvcc.visible[ntup++] = valid;
      }
      if (!valid) {
        continue;
      }
    }
    seen[nvis++] = lineoff;
  }
  if (state_[0] === SHB_ENABLED) {
    BufferFinishSetHintBits(buffer, true, true);
  }
  // So far we don't have batch API for testing serializabilty, so do so
  // one-by-one.
  for (let i: number = 0; i < ntup; i++) {
    HeapCheckForSerializableConflictOut(batchmvcc.visible[i], scan.rs_rd, batchmvcc.tuples[i], buffer, snapshot);
  }
  return nvis;
}

/**
 * heap_prepare_pagescan - Prepare current scan page to be scanned in pagemode
 *
 * Preparation currently consists of 1. prune the scan's rs_cbuf page, and 2.
 * fill the rs_vistuples[] array with the OffsetNumbers of visible tuples.
 */
export function heap_prepare_pagescan(sscan: TableScanDescData): void {
  const scan: HeapScanDescData = sscan as any as HeapScanDescData;
  const buffer: Buffer = scan.rs_cbuf;
  const block: BlockNumber = scan.rs_cblock;
  let snapshot: SnapshotData = null;
  let page: Ptr = null;
  let lines: number = 0;
  let all_visible: boolean = false;
  let check_serializable: boolean = false;
  // ensure we're not accidentally being used when not in pagemode
  snapshot = scan.rs_snapshot;
  // Prune and repair fragmentation for the whole page, if possible.
  heap_page_prune_opt(scan.rs_rd, buffer, scan.rs_vmbuffer$, (sscan.rs_flags & SO_HINT_REL_READ_ONLY) !== 0);
  // We must hold share lock on the buffer content while examining tuple
  // visibility.  Afterwards, however, the tuples we have found to be
  // visible are guaranteed good as long as we hold the buffer pin.
  LockBuffer(buffer, BUFFER_LOCK_SHARE);
  page = BufferGetPage(buffer);
  lines = PageGetMaxOffsetNumber(page);
  // If the all-visible flag indicates that all tuples on the page are
  // visible to everyone, we can skip the per-tuple visibility tests.
  //
  // Note: In hot standby, a tuple that's already visible to all
  // transactions on the primary might still be invisible to a read-only
  // transaction in the standby. We partly handle this problem by tracking
  // the minimum xmin of visible tuples as the cut-off XID while marking a
  // page all-visible on the primary and WAL log that along with the
  // visibility map SET operation. In hot standby, we wait for (or abort)
  // all transactions that can potentially may not see one or more tuples on
  // the page. That's how index-only scans work fine in hot standby. A
  // crucial difference between index-only scans and heap scans is that the
  // index-only scan completely relies on the visibility map where as heap
  // scan looks at the page-level PD_ALL_VISIBLE flag. We are not sure if
  // the page-level flag can be trusted in the same way, because it might
  // get propagated somehow without being explicitly WAL-logged, e.g. via a
  // full page write. Until we can prove that beyond doubt, let's check each
  // tuple for visibility the hard way.
  all_visible = PageIsAllVisible(page) && !snapshot.takenDuringRecovery;
  check_serializable = CheckForSerializableConflictOutNeeded(scan.rs_rd, snapshot);
  // We call page_collect_tuples() with constant arguments, to get the
  // compiler to constant fold the constant arguments. Separate calls with
  // constant arguments, rather than variables, are needed on several
  // compilers to actually perform constant folding.
  if (all_visible) {
    if (!check_serializable) {
      scan.rs_ntuples = page_collect_tuples(scan, snapshot, page, buffer, block, lines, true, false) >>> 0;
    } else {
      scan.rs_ntuples = page_collect_tuples(scan, snapshot, page, buffer, block, lines, true, true) >>> 0;
    }
  } else {
    if (!check_serializable) {
      scan.rs_ntuples = page_collect_tuples(scan, snapshot, page, buffer, block, lines, false, false) >>> 0;
    } else {
      scan.rs_ntuples = page_collect_tuples(scan, snapshot, page, buffer, block, lines, false, true) >>> 0;
    }
  }
  LockBuffer(buffer, BUFFER_LOCK_UNLOCK);
}

/**
 * heap_fetch_next_buffer - read and pin the next block from MAIN_FORKNUM.
 *
 * Read the next block of the scan relation from the read stream and save it
 * in the scan descriptor.  It is already pinned.
 */
export function heap_fetch_next_buffer(scan: HeapScanDescData, dir: ScanDirection): void {
  // release previous scan buffer, if any
  if (BufferIsValid(scan.rs_cbuf)) {
    ReleaseBuffer(scan.rs_cbuf);
    scan.rs_cbuf = InvalidBuffer;
  }
  // Be sure to check for interrupts at least once per page.  Checks at
  // higher code levels won't be able to stop a seqscan that encounters many
  // pages' worth of consecutive dead tuples.
  CHECK_FOR_INTERRUPTS();
  // If the scan direction is changing, reset the prefetch block to the
  // current block. Otherwise, we will incorrectly prefetch the blocks
  // between the prefetch block and the current block again before
  // prefetching blocks in the new, correct scan direction.
  if ((scan.rs_dir | 0) !== (dir | 0)) {
    scan.rs_prefetch_block = scan.rs_cblock;
    read_stream_reset(scan.rs_read_stream);
  }
  scan.rs_dir = dir;
  scan.rs_cbuf = read_stream_next_buffer(scan.rs_read_stream, null);
  if (BufferIsValid(scan.rs_cbuf)) {
    scan.rs_cblock = BufferGetBlockNumber(scan.rs_cbuf);
  }
}

/**
 * heapgettup_initial_block - return the first BlockNumber to scan
 *
 * Returns InvalidBlockNumber when there are no blocks to scan.  This can
 * occur with empty tables and in parallel scans when parallel workers get all
 * of the pages before we can get a chance to get our first page.
 */
export function heapgettup_initial_block(scan: HeapScanDescData, dir: ScanDirection): BlockNumber {
  // When there are no pages to scan, return InvalidBlockNumber
  if (scan.rs_nblocks === 0 || scan.rs_numblocks === 0) {
    return InvalidBlockNumber;
  }
  if ((dir | 0) === ForwardScanDirection) {
    return scan.rs_startblock;
  } else {
    // Disable reporting to syncscan logic in a backwards scan; it's not
    // very likely anyone else is doing the same thing at the same time,
    // and much more likely that we'll just bollix things for forward
    // scanners.
    scan.rs_flags = (scan.rs_flags & 4294967167) >>> 0;
    // Start from last page of the scan.  Ensure we take into account
    // rs_numblocks if it's been adjusted by heap_setscanlimits().
    if (scan.rs_numblocks !== InvalidBlockNumber) {
      return ((((scan.rs_startblock + scan.rs_numblocks) >>> 0) - 1) >>> 0) % scan.rs_nblocks;
    }
    if (scan.rs_startblock > 0) {
      return (scan.rs_startblock - 1) >>> 0;
    }
    return (scan.rs_nblocks - 1) >>> 0;
  }
}

/**
 * heapgettup_start_page - helper function for heapgettup()
 *
 * Return the next page to scan based on the scan->rs_cbuf and set *linesleft
 * to the number of tuples on this page.  Also set *lineoff to the first
 * offset to scan with forward scans getting the first offset and backward
 * getting the final offset on the page.
 */
export function heapgettup_start_page(scan: HeapScanDescData, dir: ScanDirection, linesleft: Arr<number>, lineoff: Arr<OffsetNumber>): Ptr {
  let page: Ptr = null;
  // Caller is responsible for ensuring buffer is locked if needed
  page = BufferGetPage(scan.rs_cbuf);
  linesleft[0] = PageGetMaxOffsetNumber(page) - FirstOffsetNumber + 1;
  if ((dir | 0) === ForwardScanDirection) {
    lineoff[0] = FirstOffsetNumber;
  } else {
    lineoff[0] = linesleft[0] & 0xffff;
  }
  // lineoff now references the physically previous or next tid
  return page;
}

/**
 * heapgettup_continue_page - helper function for heapgettup()
 *
 * Return the next page to scan based on the scan->rs_cbuf and set *linesleft
 * to the number of tuples left to scan on this page.  Also set *lineoff to
 * the next offset to scan according to the ScanDirection in 'dir'.
 */
export function heapgettup_continue_page(scan: HeapScanDescData, dir: ScanDirection, linesleft: Arr<number>, lineoff: Arr<OffsetNumber>): Ptr {
  let page: Ptr = null;
  // Caller is responsible for ensuring buffer is locked if needed
  page = BufferGetPage(scan.rs_cbuf);
  if ((dir | 0) === ForwardScanDirection) {
    lineoff[0] = 1 + scan.rs_coffset & 0xffff;
    linesleft[0] = PageGetMaxOffsetNumber(page) - lineoff[0] + 1;
  } else {
    // The previous returned tuple may have been vacuumed since the
    // previous scan when we use a non-MVCC snapshot, so we must
    // re-establish the lineoff <= PageGetMaxOffsetNumber(page) invariant
    lineoff[0] = (PageGetMaxOffsetNumber(page) < (-1 + scan.rs_coffset & 0xffff) ? PageGetMaxOffsetNumber(page) : -1 + scan.rs_coffset & 0xffff) & 0xffff;
    linesleft[0] = lineoff[0];
  }
  // lineoff now references the physically previous or next tid
  return page;
}

/**
 * heapgettup_advance_block - helper for heap_fetch_next_buffer()
 *
 * Given the current block number, the scan direction, and various information
 * contained in the scan descriptor, calculate the BlockNumber to scan next
 * and return it.  If there are no further blocks to scan, return
 * InvalidBlockNumber to indicate this fact to the caller.
 *
 * This should not be called to determine the initial block number -- only for
 * subsequent blocks.
 *
 * This also adjusts rs_numblocks when a limit has been imposed by
 * heap_setscanlimits().
 */
export function heapgettup_advance_block(scan: HeapScanDescData, block: BlockNumber, dir: ScanDirection): BlockNumber {
  if ((dir | 0) === ForwardScanDirection) {
    block = (block + 1) >>> 0;
    // wrap back to the start of the heap
    if (block >= scan.rs_nblocks) {
      block = 0;
    }
    // Report our new scan position for synchronization purposes. We don't
    // do that when moving backwards, however. That would just mess up any
    // other forward-moving scanners.
    //
    // Note: we do this before checking for end of scan so that the final
    // state of the position hint is back at the start of the rel.  That's
    // not strictly necessary, but otherwise when you run the same query
    // multiple times the starting position would shift a little bit
    // backwards on every invocation, which is confusing. We don't
    // guarantee any specific ordering in general, though.
    if (scan.rs_flags & SO_ALLOW_SYNC) {
      ss_report_location(scan.rs_rd, block);
    }
    // we're done if we're back at where we started
    if (block === scan.rs_startblock) {
      return InvalidBlockNumber;
    }
    // check if the limit imposed by heap_setscanlimits() is met
    if (scan.rs_numblocks !== InvalidBlockNumber) {
      let endblock: BlockNumber = 0;
      endblock = ((scan.rs_startblock + scan.rs_numblocks) >>> 0) % scan.rs_nblocks;
      if (block === endblock) {
        return InvalidBlockNumber;
      }
    }
    return block;
  } else {
    // We're done if the last block is the start position.  No need to
    // check if rs_numblocks was set by heap_setscanlimits() as that only
    // changes the end block.  The start block is the same with or without
    // scan limits.
    if (block === scan.rs_startblock) {
      return InvalidBlockNumber;
    }
    // wrap to the end of the heap when the last page was page 0
    if (block === 0) {
      block = scan.rs_nblocks;
    }
    block = (block - 1) >>> 0;
    return block;
  }
}

/**
 *   heapgettup - fetch next heap tuple
 *
 *   Initialize the scan if not already done; then advance to the next
 *   tuple as indicated by "dir"; return the next tuple in scan->rs_ctup,
 *   or set scan->rs_ctup.t_data = NULL if no more tuples.
 *
 * Note: the reason nkeys/key are passed separately, even though they are
 * kept in the scan descriptor, is that the caller may not want us to check
 * the scankeys.
 *
 * Note: when we fall off the end of the scan in either direction, we
 * reset rs_inited.  This means that a further request with the same
 * scan direction will restart the scan, which is a bit odd, but a
 * request with the opposite scan direction will start a fresh scan
 * in the proper direction.  The latter is required behavior for cursors,
 * while the former case is generally undefined behavior in Postgres
 * so we don't care too much.
 */
export function heapgettup(scan: HeapScanDescData, dir: ScanDirection, nkeys: number, key: ScanKeyData): void {
  const tuple: HeapTupleData = scan.rs_ctup;
  let page: Ptr = null;
  const lineoff = [0];
  const linesleft = [0];
  let resume: boolean = scan.rs_inited;
  if (resume) {
    // continue from previously returned page/tuple
    LockBuffer(scan.rs_cbuf, BUFFER_LOCK_SHARE);
    page = heapgettup_continue_page(scan, dir, linesleft, lineoff);
  }
  // advance the scan until we find a qualifying tuple or run out of stuff
  // to scan
  while (true) {
    if (!resume) {
      heap_fetch_next_buffer(scan, dir);
      // did we run out of blocks to scan?
      if (!BufferIsValid(scan.rs_cbuf)) {
        break;
      }
      LockBuffer(scan.rs_cbuf, BUFFER_LOCK_SHARE);
      page = heapgettup_start_page(scan, dir, linesleft, lineoff);
    }
    resume = false;
    // Only continue scanning the page while we have lines left.
    //
    // Note that this protects us from accessing line pointers past
    // PageGetMaxOffsetNumber(); both for forward scans when we resume the
    // table scan, and for when we start scanning a new page.
    for (; linesleft[0] > 0; linesleft[0]--, lineoff[0] = lineoff[0] + (dir | 0) & 0xffff) {
      let visible: boolean = false;
      const lpp: ItemIdData = PageGetItemId(page, lineoff[0]);
      if (!((lpp.lp_flags | 0) === 1)) {
        continue;
      }
      tuple.t_data = HeapTupleHeaderData.of(PageGetItem(page, lpp));
      tuple.t_len = lpp.lp_len;
      ItemPointerSet(tuple.t_self, scan.rs_cblock, lineoff[0]);
      visible = HeapTupleSatisfiesVisibility(tuple, scan.rs_snapshot, scan.rs_cbuf);
      HeapCheckForSerializableConflictOut(visible, scan.rs_rd, tuple, scan.rs_cbuf, scan.rs_snapshot);
      // skip tuples not visible to this snapshot
      if (!visible) {
        continue;
      }
      // skip any tuples that don't match the scan key
      if (key !== null && !HeapKeyTest(tuple, scan.rs_rd.rd_att, nkeys, key)) {
        continue;
      }
      LockBuffer(scan.rs_cbuf, BUFFER_LOCK_UNLOCK);
      scan.rs_coffset = lineoff[0];
      return;
    }
    // if we get here, it means we've exhausted the items on this page and
    // it's time to move to the next.
    LockBuffer(scan.rs_cbuf, BUFFER_LOCK_UNLOCK);
  }
  // end of scan
  if (BufferIsValid(scan.rs_cbuf)) {
    ReleaseBuffer(scan.rs_cbuf);
  }
  scan.rs_cbuf = InvalidBuffer;
  scan.rs_cblock = InvalidBlockNumber;
  scan.rs_prefetch_block = InvalidBlockNumber;
  tuple.t_data = null;
  scan.rs_inited = false;
}

/**
 *   heapgettup_pagemode - fetch next heap tuple in page-at-a-time mode
 *
 *   Same API as heapgettup, but used in page-at-a-time mode
 *
 * The internal logic is much the same as heapgettup's too, but there are some
 * differences: we do not take the buffer content lock (that only needs to
 * happen inside heap_prepare_pagescan), and we iterate through just the
 * tuples listed in rs_vistuples[] rather than all tuples on the page.  Notice
 * that lineindex is 0-based, where the corresponding loop variable lineoff in
 * heapgettup is 1-based.
 */
export function heapgettup_pagemode(scan: HeapScanDescData, dir: ScanDirection, nkeys: number, key: ScanKeyData): void {
  const tuple: HeapTupleData = scan.rs_ctup;
  let page: Ptr = null;
  let lineindex: number = 0;
  let linesleft: number = 0;
  let resume: boolean = scan.rs_inited;
  if (resume) {
    // continue from previously returned page/tuple
    page = BufferGetPage(scan.rs_cbuf);
    lineindex = (scan.rs_cindex + dir) >>> 0;
    if ((dir | 0) === ForwardScanDirection) {
      linesleft = (scan.rs_ntuples - lineindex) >>> 0;
    } else {
      linesleft = scan.rs_cindex;
    }
    // lineindex now references the next or previous visible tid
  }
  // advance the scan until we find a qualifying tuple or run out of stuff
  // to scan
  while (true) {
    if (!resume) {
      heap_fetch_next_buffer(scan, dir);
      // did we run out of blocks to scan?
      if (!BufferIsValid(scan.rs_cbuf)) {
        break;
      }
      // prune the page and determine visible tuple offsets
      heap_prepare_pagescan(scan);
      page = scan.page$ = BufferGetPage(scan.rs_cbuf);
      linesleft = scan.rs_ntuples;
      lineindex = (dir | 0) === ForwardScanDirection ? 0 : (linesleft - 1) >>> 0;
      // block is the same for all tuples, set it once outside the loop
      ItemPointerSetBlockNumber(tuple.t_self, scan.rs_cblock);
      // lineindex now references the next or previous visible tid
    }
    resume = false;
    for (; linesleft > 0; linesleft = (linesleft - 1) >>> 0, lineindex = (lineindex + dir) >>> 0) {
      const lineoff: OffsetNumber = scan.rs_vistuples[lineindex];
      // a line pointer: 15 bits of offset, 2 of flags, 15 of length
      const lp = page.$m.dv.getUint32(page.$o + SizeOfPageHeaderData + (lineoff - 1) * 4, true);
      tuple.t_data = new HeapTupleHeaderData(page.$m, page.$o + (lp & 0x7fff));
      tuple.t_len = lp >>> 17;
      ItemPointerSetOffsetNumber(tuple.t_self, lineoff);
      // skip any tuples that don't match the scan key
      if (key !== null && !HeapKeyTest(tuple, scan.rs_rd.rd_att, nkeys, key)) {
        continue;
      }
      scan.rs_cindex = lineindex;
      return;
    }
  }
  // end of scan
  if (BufferIsValid(scan.rs_cbuf)) {
    ReleaseBuffer(scan.rs_cbuf);
  }
  scan.rs_cbuf = InvalidBuffer;
  scan.rs_cblock = InvalidBlockNumber;
  scan.rs_prefetch_block = InvalidBlockNumber;
  tuple.t_data = null;
  scan.rs_inited = false;
}

/** heap access method interface */
export function heap_beginscan(relation: RelationData, snapshot: SnapshotData, nkeys: number, key: ScanKeyData, parallel_scan: ParallelTableScanDescData, flags: number): TableScanDescData {
  let scan: HeapScanDescData = null;
  // increment relation ref count while scanning relation
  //
  // This is just to make really sure the relcache entry won't go away while
  // the scan has a pointer to it.  Caller should be holding the rel open
  // anyway, so this is redundant in all normal scenarios...
  RelationIncrementReferenceCount(relation);
  // allocate and initialize scan descriptor
  if (flags & SO_TYPE_BITMAPSCAN) {
    const bscan: BitmapHeapScanDescData = new BitmapHeapScanDescData();
    // Bitmap Heap scans do not have any fields that a normal Heap Scan
    // does not have, so no special initializations required here.
    scan = bscan;
  } else {
    scan = new HeapScanDescData();
  }
  scan.rs_rd = relation;
  scan.rs_snapshot = snapshot;
  scan.rs_nkeys = nkeys;
  scan.rs_flags = flags;
  scan.rs_parallel = parallel_scan;
  scan.rs_instrument = null;
  scan.rs_strategy = null; // set in initscan
  scan.rs_cbuf = InvalidBuffer;
  // Disable page-at-a-time mode if it's not a MVCC-safe snapshot.
  if (!(snapshot !== null && snapshot.snapshot_type === SNAPSHOT_MVCC)) {
    scan.rs_flags = (scan.rs_flags & 4294967039) >>> 0;
  }
  // Check that a historic snapshot is not used for non-catalog tables
  if (snapshot !== null && snapshot.snapshot_type === SNAPSHOT_HISTORIC_MVCC && !((wal_level >= WAL_LEVEL_LOGICAL || XLogLogicalInfo) && (relation.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || relation.rd_createSubid === 0 && relation.rd_firstRelfilelocatorSubid === 0)) && (IsCatalogRelation(relation) || (relation.rd_options !== null && (relation.rd_rel.relkind === 114 /* 'r' */ || relation.rd_rel.relkind === 109 /* 'm' */) ? +StdRdOptions.of(relation.rd_options).user_catalog_table : 0) !== 0))) {
    throw ereport(21, $c, 1222, 'heap_beginscan')(errcode(322), errmsg("cannot query non-catalog table \"%s\" during logical decoding", relation.rd_rel.relname.data));
  }
  // For seqscan and sample scans in a serializable transaction, acquire a
  // predicate lock on the entire relation. This is required not only to
  // lock all the matching tuples, but also to conflict with new insertions
  // into the table. In an indexscan, we take page locks on the index pages
  // covering the range specified in the scan qual, but in a heap scan there
  // is nothing more fine-grained to lock. A bitmap scan is a different
  // story, there we have already scanned the index and locked the index
  // pages covering the predicate. But in that case we still have to lock
  // any matching heap tuples. For sample scan we could optimize the locking
  // to be at least page-level granularity, but we'd need to add per-tuple
  // locking for that.
  if (scan.rs_flags & (SO_TYPE_SEQSCAN | SO_TYPE_SAMPLESCAN)) {
    // Ensure a missing snapshot is noticed reliably, even if the
    // isolation mode means predicate locking isn't performed (and
    // therefore the snapshot isn't used here).
    PredicateLockRelation(relation, snapshot);
  }
  // we only need to set this up once
  scan.rs_ctup.t_tableOid = relation.rd_id;
  // Allocate memory to keep track of page allocation for parallel workers
  // when doing a parallel scan.
  if (parallel_scan !== null) {
    scan.rs_parallelworkerdata = new ParallelBlockTableScanWorkerData();
  } else {
    scan.rs_parallelworkerdata = null;
  }
  // we do this here instead of in initscan() because heap_rescan also calls
  // initscan() and we don't want to allocate memory again
  if (nkeys > 0) {
    scan.rs_key = allocObjs(ScanKeyData, nkeys);
  } else {
    scan.rs_key = null;
  }
  initscan(scan, key, false);
  scan.rs_read_stream = null;
  // Set up a read stream for sequential scans and TID range scans. This
  // should be done after initscan() because initscan() allocates the
  // BufferAccessStrategy object passed to the read stream API.
  if ((scan.rs_flags & SO_TYPE_SEQSCAN) !== 0 || (scan.rs_flags & SO_TYPE_TIDRANGESCAN) !== 0) {
    let cb: ReadStreamBlockNumberCB = null;
    if (scan.rs_parallel) {
      cb = heap_scan_stream_read_next_parallel;
    } else {
      cb = heap_scan_stream_read_next_serial;
    }
    // ---
    // It is safe to use batchmode as the only locks taken by `cb`
    // are never taken while waiting for IO:
    // - SyncScanLock is used in the non-parallel case
    // - in the parallel case, only spinlocks and atomics are used
    // ---
    scan.rs_read_stream = read_stream_begin_relation(READ_STREAM_SEQUENTIAL | READ_STREAM_USE_BATCHING, scan.rs_strategy, scan.rs_rd, MAIN_FORKNUM, cb, scan, 0);
  } else if (scan.rs_flags & SO_TYPE_BITMAPSCAN) {
    scan.rs_read_stream = read_stream_begin_relation(READ_STREAM_DEFAULT | READ_STREAM_USE_BATCHING, scan.rs_strategy, scan.rs_rd, MAIN_FORKNUM, bitmapheap_stream_read_next, scan, TBMIterateResult.$size);
  }
  // enable read stream instrumentation
  if ((flags & SO_SCAN_INSTRUMENT) !== 0 && scan.rs_read_stream !== null) {
    scan.rs_instrument = TableScanInstrumentation.palloc();
    read_stream_enable_stats(scan.rs_read_stream, scan.rs_instrument);
  }
  scan.rs_vmbuffer = InvalidBuffer;
  return scan;
}

export function heap_rescan(sscan: TableScanDescData, key: ScanKeyData, set_params: boolean, allow_strat: boolean, allow_sync: boolean, allow_pagemode: boolean): void {
  const scan: HeapScanDescData = sscan as any as HeapScanDescData;
  if (set_params) {
    if (allow_strat) {
      scan.rs_flags = (scan.rs_flags | SO_ALLOW_STRAT) >>> 0;
    } else {
      scan.rs_flags = (scan.rs_flags & 4294967231) >>> 0;
    }
    if (allow_sync) {
      scan.rs_flags = (scan.rs_flags | SO_ALLOW_SYNC) >>> 0;
    } else {
      scan.rs_flags = (scan.rs_flags & 4294967167) >>> 0;
    }
    if (allow_pagemode && scan.rs_snapshot !== null && scan.rs_snapshot.snapshot_type === SNAPSHOT_MVCC) {
      scan.rs_flags = (scan.rs_flags | SO_ALLOW_PAGEMODE) >>> 0;
    } else {
      scan.rs_flags = (scan.rs_flags & 4294967039) >>> 0;
    }
  }
  // unpin scan buffers
  if (BufferIsValid(scan.rs_cbuf)) {
    ReleaseBuffer(scan.rs_cbuf);
    scan.rs_cbuf = InvalidBuffer;
  }
  if (BufferIsValid(scan.rs_vmbuffer)) {
    ReleaseBuffer(scan.rs_vmbuffer);
    scan.rs_vmbuffer = InvalidBuffer;
  }
  // SO_TYPE_BITMAPSCAN would be cleaned up here, but it does not hold any
  // additional data vs a normal HeapScan
  // The read stream is reset on rescan. This must be done before
  // initscan(), as some state referred to by read_stream_reset() is reset
  // in initscan().
  if (scan.rs_read_stream) {
    read_stream_reset(scan.rs_read_stream);
  }
  // reinitialize scan descriptor
  initscan(scan, key, true);
}

export function heap_endscan(sscan: TableScanDescData): void {
  const scan: HeapScanDescData = sscan as any as HeapScanDescData;
  // Note: no locking manipulations needed
  // unpin scan buffers
  if (BufferIsValid(scan.rs_cbuf)) {
    ReleaseBuffer(scan.rs_cbuf);
  }
  if (BufferIsValid(scan.rs_vmbuffer)) {
    ReleaseBuffer(scan.rs_vmbuffer);
  }
  // Must free the read stream before freeing the BufferAccessStrategy.
  if (scan.rs_read_stream) {
    read_stream_end(scan.rs_read_stream);
  }
  // decrement relation reference count and free scan descriptor storage
  RelationDecrementReferenceCount(scan.rs_rd);
  if (scan.rs_key) {
    pfree(scan.rs_key);
  }
  if (scan.rs_strategy !== null) {
    FreeAccessStrategy(scan.rs_strategy);
  }
  if (scan.rs_parallelworkerdata !== null) {
    pfree(scan.rs_parallelworkerdata);
  }
  if (scan.rs_flags & SO_TEMP_SNAPSHOT) {
    UnregisterSnapshot(scan.rs_snapshot);
  }
  if (scan.rs_instrument) {
    pfree(scan.rs_instrument);
  }
  pfree(scan);
}

export function heap_getnext(sscan: TableScanDescData, direction: ScanDirection): HeapTupleData {
  const scan: HeapScanDescData = sscan as any as HeapScanDescData;
  // This is still widely used directly, without going through table AM, so
  // add a safety check.  It's possible we should, at a later point,
  // downgrade this to an assert. The reason for checking the AM routine,
  // rather than the AM oid, is that this allows to write regression tests
  // that create another AM reusing the heap handler.
  if (sscan.rs_rd.rd_tableam !== GetHeapamTableAmRoutine()) {
    throw ereport(21, $c, 1450, 'heap_getnext')(errcode(1088), errmsg_internal("only heap AM is supported"));
  }
  // Note: no locking manipulations needed
  if (scan.rs_flags & SO_ALLOW_PAGEMODE) {
    heapgettup_pagemode(scan, direction, scan.rs_nkeys, scan.rs_key);
  } else {
    heapgettup(scan, direction, scan.rs_nkeys, scan.rs_key);
  }
  if (scan.rs_ctup.t_data === null) {
    return null;
  }
  // if we get here it means we have a new current scan tuple, so point to
  // the proper return buffer and return the tuple.
  if (scan.rs_rd.pgstat_info !== null ? 1 : scan.rs_rd.pgstat_enabled ? (pgstat_assoc_relation(scan.rs_rd), 1) : 0) {
    scan.rs_rd.pgstat_info.counts.tuples_returned++;
  }
  return scan.rs_ctup;
}

export function heap_getnextslot(sscan: TableScanDescData, direction: ScanDirection, slot: TupleTableSlot): boolean {
  const scan: HeapScanDescData = sscan as any as HeapScanDescData;
  // Note: no locking manipulations needed
  if (sscan.rs_flags & SO_ALLOW_PAGEMODE) {
    heapgettup_pagemode(scan, direction, sscan.rs_nkeys, sscan.rs_key);
  } else {
    heapgettup(scan, direction, sscan.rs_nkeys, sscan.rs_key);
  }
  if (scan.rs_ctup.t_data === null) {
    ExecClearTuple(slot);
    return false;
  }
  // if we get here it means we have a new current scan tuple, so point to
  // the proper return buffer and return the tuple.
  if (scan.rs_rd.pgstat_info !== null ? 1 : scan.rs_rd.pgstat_enabled ? (pgstat_assoc_relation(scan.rs_rd), 1) : 0) {
    scan.rs_rd.pgstat_info.counts.tuples_returned++;
  }
  ExecStoreBufferHeapTuple(scan.rs_ctup, slot, scan.rs_cbuf);
  return true;
}

export function heap_set_tidrange(sscan: TableScanDescData, mintid: ItemPointerData, maxtid: ItemPointerData): void {
  const scan: HeapScanDescData = sscan as any as HeapScanDescData;
  let startBlk: BlockNumber = 0;
  let numBlks: BlockNumber = 0;
  // For relations without any pages, we can simply leave the TID range
  // unset.  There will be no tuples to scan, therefore no tuples outside
  // the given TID range.
  if (scan.rs_nblocks === 0) {
    return;
  }
  const highestItem = ItemPointerData.alloc();
  // Set up some ItemPointers which point to the first and last possible
  // tuples in the heap.
  ItemPointerSet(highestItem, (scan.rs_nblocks - 1) >>> 0, MaxOffsetNumber);
  const lowestItem = ItemPointerData.alloc();
  ItemPointerSet(lowestItem, 0, FirstOffsetNumber);
  // If the given maximum TID is below the highest possible TID in the
  // relation, then restrict the range to that, otherwise we scan to the end
  // of the relation.
  if (ItemPointerCompare(maxtid, highestItem) < 0) {
    ItemPointerCopy(maxtid, highestItem);
  }
  // If the given minimum TID is above the lowest possible TID in the
  // relation, then restrict the range to only scan for TIDs above that.
  if (ItemPointerCompare(mintid, lowestItem) > 0) {
    ItemPointerCopy(mintid, lowestItem);
  }
  // Check for an empty range and protect from would be negative results
  // from the numBlks calculation below.
  if (ItemPointerCompare(highestItem, lowestItem) < 0) {
    // Set an empty range of blocks to scan
    heap_setscanlimits(sscan, 0, 0);
    return;
  }
  // Calculate the first block and the number of blocks we must scan. We
  // could be more aggressive here and perform some more validation to try
  // and further narrow the scope of blocks to scan by checking if the
  // lowestItem has an offset above MaxOffsetNumber.  In this case, we could
  // advance startBlk by one.  Likewise, if highestItem has an offset of 0
  // we could scan one fewer blocks.  However, such an optimization does not
  // seem worth troubling over, currently.
  startBlk = ItemPointerGetBlockNumberNoCheck(lowestItem);
  numBlks = (((ItemPointerGetBlockNumberNoCheck(highestItem) - ItemPointerGetBlockNumberNoCheck(lowestItem)) >>> 0) + 1) >>> 0;
  // Set the start block and number of blocks to scan
  heap_setscanlimits(sscan, startBlk, numBlks);
  // Finally, set the TID range in sscan
  ItemPointerCopy(lowestItem, sscan.st.rs_mintid);
  ItemPointerCopy(highestItem, sscan.st.rs_maxtid);
}

export function heap_getnextslot_tidrange(sscan: TableScanDescData, direction: ScanDirection, slot: TupleTableSlot): boolean {
  const scan: HeapScanDescData = sscan as any as HeapScanDescData;
  const mintid: ItemPointerData = sscan.st.rs_mintid;
  const maxtid: ItemPointerData = sscan.st.rs_maxtid;
  // Note: no locking manipulations needed
  for (;;) {
    if (sscan.rs_flags & SO_ALLOW_PAGEMODE) {
      heapgettup_pagemode(scan, direction, sscan.rs_nkeys, sscan.rs_key);
    } else {
      heapgettup(scan, direction, sscan.rs_nkeys, sscan.rs_key);
    }
    if (scan.rs_ctup.t_data === null) {
      ExecClearTuple(slot);
      return false;
    }
    // heap_set_tidrange will have used heap_setscanlimits to limit the
    // range of pages we scan to only ones that can contain the TID range
    // we're scanning for.  Here we must filter out any tuples from these
    // pages that are outside of that range.
    if (ItemPointerCompare(scan.rs_ctup.t_self, mintid) < 0) {
      ExecClearTuple(slot);
      // When scanning backwards, the TIDs will be in descending order.
      // Future tuples in this direction will be lower still, so we can
      // just return false to indicate there will be no more tuples.
      if ((direction | 0) === BackwardScanDirection) {
        return false;
      }
      continue;
    }
    // Likewise for the final page, we must filter out TIDs greater than
    // maxtid.
    if (ItemPointerCompare(scan.rs_ctup.t_self, maxtid) > 0) {
      ExecClearTuple(slot);
      // When scanning forward, the TIDs will be in ascending order.
      // Future tuples in this direction will be higher still, so we can
      // just return false to indicate there will be no more tuples.
      if ((direction | 0) === ForwardScanDirection) {
        return false;
      }
      continue;
    }
    break;
  }
  // if we get here it means we have a new current scan tuple, so point to
  // the proper return buffer and return the tuple.
  if (scan.rs_rd.pgstat_info !== null ? 1 : scan.rs_rd.pgstat_enabled ? (pgstat_assoc_relation(scan.rs_rd), 1) : 0) {
    scan.rs_rd.pgstat_info.counts.tuples_returned++;
  }
  ExecStoreBufferHeapTuple(scan.rs_ctup, slot, scan.rs_cbuf);
  return true;
}

/**
 * heap_fetch    - retrieve tuple with given tid
 *
 * On entry, tuple->t_self is the TID to fetch.  We pin the buffer holding
 * the tuple, fill in the remaining fields of *tuple, and check the tuple
 * against the specified snapshot.
 *
 * If successful (tuple found and passes snapshot time qual), then *userbuf
 * is set to the buffer holding the tuple and true is returned.  The caller
 * must unpin the buffer when done with the tuple.
 *
 * If the tuple is not found (ie, item number references a deleted slot),
 * then tuple->t_data is set to NULL, *userbuf is set to InvalidBuffer,
 * and false is returned.
 *
 * If the tuple is found but fails the time qual check, then the behavior
 * depends on the keep_buf parameter.  If keep_buf is false, the results
 * are the same as for the tuple-not-found case.  If keep_buf is true,
 * then tuple->t_data and *userbuf are returned as for the success case,
 * and again the caller must unpin the buffer; but false is returned.
 *
 * heap_fetch does not follow HOT chains: only the exact TID requested will
 * be fetched.
 *
 * It is somewhat inconsistent that we ereport() on invalid block number but
 * return false on invalid item number.  There are a couple of reasons though.
 * One is that the caller can relatively easily check the block number for
 * validity, but cannot check the item number without reading the page
 * himself.  Another is that when we are following a t_ctid link, we can be
 * reasonably confident that the page number is valid (since VACUUM shouldn't
 * truncate off the destination page without having killed the referencing
 * tuple first), but the item number might well not be good.
 */
export function heap_fetch(relation: RelationData, snapshot: SnapshotData, tuple: HeapTupleData, userbuf: Arr<Buffer>, keep_buf: boolean): boolean {
  const tid: ItemPointerData = tuple.t_self;
  let lp: ItemIdData = null;
  let buffer: Buffer = 0;
  let page: Ptr = null;
  let offnum: OffsetNumber = 0;
  let valid: boolean = false;
  // Fetch and pin the appropriate page of the relation.
  buffer = ReadBuffer(relation, ItemPointerGetBlockNumber(tid));
  // Need share lock on buffer to examine tuple commit status.
  LockBuffer(buffer, BUFFER_LOCK_SHARE);
  page = BufferGetPage(buffer);
  // We'd better check for out-of-range offnum in case of VACUUM since the
  // TID was obtained.
  offnum = ItemPointerGetOffsetNumber(tid);
  if (offnum < FirstOffsetNumber || offnum > PageGetMaxOffsetNumber(page)) {
    UnlockReleaseBuffer(buffer);
    userbuf[0] = InvalidBuffer;
    tuple.t_data = null;
    return false;
  }
  // get the item line pointer corresponding to the requested tid
  lp = PageGetItemId(page, offnum);
  // Must check for deleted tuple.
  if (!((lp.lp_flags | 0) === 1)) {
    UnlockReleaseBuffer(buffer);
    userbuf[0] = InvalidBuffer;
    tuple.t_data = null;
    return false;
  }
  // fill in *tuple fields
  tuple.t_data = HeapTupleHeaderData.of(PageGetItem(page, lp));
  tuple.t_len = lp.lp_len;
  tuple.t_tableOid = relation.rd_id;
  // check tuple visibility, then release lock
  valid = HeapTupleSatisfiesVisibility(tuple, snapshot, buffer);
  if (valid) {
    PredicateLockTID(relation, tuple.t_self, snapshot, HeapTupleHeaderGetXmin(tuple.t_data));
  }
  HeapCheckForSerializableConflictOut(valid, relation, tuple, buffer, snapshot);
  LockBuffer(buffer, BUFFER_LOCK_UNLOCK);
  if (valid) {
    // All checks passed, so return the tuple as valid. Caller is now
    // responsible for releasing the buffer.
    userbuf[0] = buffer;
    return true;
  }
  // Tuple failed time qual, but maybe caller wants to see it anyway.
  if (keep_buf) {
    userbuf[0] = buffer;
  } else {
    ReleaseBuffer(buffer);
    userbuf[0] = InvalidBuffer;
    tuple.t_data = null;
  }
  return false;
}

/**
 * heap_get_latest_tid -  get the latest tid of a specified tuple
 *
 * Actually, this gets the latest version that is visible according to the
 * scan's snapshot.  Create a scan using SnapshotDirty to get the very latest,
 * possibly uncommitted version.
 *
 * *tid is both an input and an output parameter: it is updated to
 * show the latest version of the row.  Note that it will not be changed
 * if no version of the row passes the snapshot test.
 */
export function heap_get_latest_tid(sscan: TableScanDescData, tid: ItemPointerData): void {
  const relation: RelationData = sscan.rs_rd;
  const snapshot: SnapshotData = sscan.rs_snapshot;
  let priorXmax: TransactionId = 0;
  // table_tuple_get_latest_tid() verified that the passed in tid is valid.
  // Assume that t_ctid links are valid however - there shouldn't be invalid
  // ones in the table.
  let ctid = ItemPointerData.alloc();
  // Loop to chase down t_ctid links.  At top of loop, ctid is the tuple we
  // need to examine, and *tid is the TID we will return if ctid turns out
  // to be bogus.
  //
  // Note that we will loop until we reach the end of the t_ctid chain.
  // Depending on the snapshot passed, there might be at most one visible
  // version of the row, but we don't try to optimize for that.
  setPlain(ctid, tid, 6);
  priorXmax = InvalidTransactionId; // cannot check first XMIN
  for (;;) {
    let buffer: Buffer = 0;
    let page: Ptr = null;
    let offnum: OffsetNumber = 0;
    let lp: ItemIdData = null;
    let valid: boolean = false;
    // Read, pin, and lock the page.
    buffer = ReadBuffer(relation, ItemPointerGetBlockNumber(ctid));
    LockBuffer(buffer, BUFFER_LOCK_SHARE);
    page = BufferGetPage(buffer);
    // Check for bogus item number.  This is not treated as an error
    // condition because it can happen while following a t_ctid link. We
    // just assume that the prior tid is OK and return it unchanged.
    offnum = ItemPointerGetOffsetNumber(ctid);
    if (offnum < FirstOffsetNumber || offnum > PageGetMaxOffsetNumber(page)) {
      UnlockReleaseBuffer(buffer);
      break;
    }
    lp = PageGetItemId(page, offnum);
    if (!((lp.lp_flags | 0) === 1)) {
      UnlockReleaseBuffer(buffer);
      break;
    }
    const tp = new HeapTupleData();
    // OK to access the tuple
    setPlain(tp.t_self, ctid, 6);
    tp.t_data = HeapTupleHeaderData.of(PageGetItem(page, lp));
    tp.t_len = lp.lp_len;
    tp.t_tableOid = relation.rd_id;
    // After following a t_ctid link, we might arrive at an unrelated
    // tuple.  Check for XMIN match.
    if (priorXmax !== 0 && priorXmax !== HeapTupleHeaderGetXmin(tp.t_data)) {
      UnlockReleaseBuffer(buffer);
      break;
    }
    // Check tuple visibility; if visible, set it as the new result
    // candidate.
    valid = HeapTupleSatisfiesVisibility(tp, snapshot, buffer);
    HeapCheckForSerializableConflictOut(valid, relation, tp, buffer, snapshot);
    if (valid) {
      setPlain(tid, ctid, 6);
    }
    // If there's a valid t_ctid link, follow it, else we're done.
    if ((tp.t_data.t_infomask & HEAP_XMAX_INVALID) !== 0 || HeapTupleHeaderIsOnlyLocked(tp.t_data) || HeapTupleHeaderIndicatesMovedPartitions(tp.t_data) || ItemPointerEquals(tp.t_self, tp.t_data.t_ctid)) {
      UnlockReleaseBuffer(buffer);
      break;
    }
    setPlain(ctid, tp.t_data.t_ctid, 6);
    priorXmax = HeapTupleHeaderGetUpdateXid(tp.t_data);
    UnlockReleaseBuffer(buffer);
  }
  // end of loop
}

/**
 * UpdateXmaxHintBits - update tuple hint bits after xmax transaction ends
 *
 * This is called after we have waited for the XMAX transaction to terminate.
 * If the transaction aborted, we guarantee the XMAX_INVALID hint bit will
 * be set on exit.  If the transaction committed, we set the XMAX_COMMITTED
 * hint bit if possible --- but beware that that may not yet be possible,
 * if the transaction committed asynchronously.
 *
 * Note that if the transaction was a locker only, we set HEAP_XMAX_INVALID
 * even if it commits.
 *
 * Hence callers should look only at XMAX_INVALID.
 *
 * Note this is not allowed for tuples whose xmax is a multixact.
 */
export function UpdateXmaxHintBits(tuple: HeapTupleHeaderData, buffer: Buffer, xid: TransactionId): void {
  if ((tuple.t_infomask & (HEAP_XMAX_COMMITTED | HEAP_XMAX_INVALID)) === 0) {
    if (!HEAP_XMAX_IS_LOCKED_ONLY(tuple.t_infomask) && TransactionIdDidCommit(xid)) {
      HeapTupleSetHintBits(tuple, buffer, HEAP_XMAX_COMMITTED, xid);
    } else {
      HeapTupleSetHintBits(tuple, buffer, HEAP_XMAX_INVALID, InvalidTransactionId);
    }
  }
}

/** GetBulkInsertState - prepare status object for a bulk insert */
export function GetBulkInsertState(): BulkInsertStateData {
  let bistate: BulkInsertStateData = null;
  bistate = new BulkInsertStateData();
  bistate.strategy = GetAccessStrategy(BAS_BULKWRITE);
  bistate.current_buf = InvalidBuffer;
  bistate.next_free = InvalidBlockNumber;
  bistate.last_free = InvalidBlockNumber;
  bistate.already_extended_by = 0;
  return bistate;
}

/** FreeBulkInsertState - clean up after finishing a bulk insert */
export function FreeBulkInsertState(bistate: BulkInsertStateData): void {
  if (bistate.current_buf !== InvalidBuffer) {
    ReleaseBuffer(bistate.current_buf);
  }
  FreeAccessStrategy(bistate.strategy);
  pfree(bistate);
}

/** ReleaseBulkInsertStatePin - release a buffer currently held in bistate */
export function ReleaseBulkInsertStatePin(bistate: BulkInsertStateData): void {
  if (bistate.current_buf !== InvalidBuffer) {
    ReleaseBuffer(bistate.current_buf);
  }
  bistate.current_buf = InvalidBuffer;
  // Despite the name, we also reset bulk relation extension state.
  // Otherwise we can end up erroring out due to looking for free space in
  // ->next_free of one partition, even though ->next_free was set when
  // extending another partition. It could obviously also be bad for
  // efficiency to look at existing blocks at offsets from another
  // partition, even if we don't error out.
  bistate.next_free = InvalidBlockNumber;
  bistate.last_free = InvalidBlockNumber;
}

/**
 * heap_insert    - insert tuple into a heap
 *
 * The new tuple is stamped with current transaction ID and the specified
 * command ID.
 *
 * See table_tuple_insert for comments about most of the input flags, except
 * that this routine directly takes a tuple rather than a slot.
 *
 * There's corresponding HEAP_INSERT_ options to all the TABLE_INSERT_
 * options, and there additionally is HEAP_INSERT_SPECULATIVE which is used to
 * implement table_tuple_insert_speculative().
 *
 * On return the header fields of *tup are updated to match the stored tuple;
 * in particular tup->t_self receives the actual TID where the tuple was
 * stored.  But note that any toasting of fields within the tuple data is NOT
 * reflected into *tup.
 */
let heap_insert$xlrec: xl_heap_insert = null;
let heap_insert$xlhdr: xl_heap_header = null;

export function heap_insert(relation: RelationData, tup: HeapTupleData, cid: CommandId, options: number, bistate: BulkInsertStateData): void {
  const xid: TransactionId = GetCurrentTransactionId();
  let heaptup: HeapTupleData = null;
  let buffer: Buffer = 0;
  let page: Ptr = null;
  const vmbuffer = [InvalidBuffer];
  let clear_all_visible: boolean = false;
  let vmbuffer_modified: boolean = false;
  // Cheap, simplistic check that the tuple matches the rel's rowtype.
  AssertHasSnapshotForToast(relation);
  // Fill in tuple header fields and toast the tuple if necessary.
  //
  // Note: below this point, heaptup is the data we actually intend to store
  // into the relation; tup is the caller's original untoasted data.
  heaptup = heap_prepare_insert(relation, tup, xid, cid, options);
  // Find buffer to insert this tuple into.  If the page is all visible,
  // this will also pin the requisite visibility map page.
  buffer = RelationGetBufferForTuple(relation, heaptup.t_len, InvalidBuffer, options, bistate, vmbuffer, null, 0);
  page = BufferGetPage(buffer);
  // We're about to do the actual insert -- but check for conflict first, to
  // avoid possibly having to roll back work we've just done.
  //
  // This is safe without a recheck as long as there is no possibility of
  // another process scanning the page between this check and the insert
  // being visible to the scan (i.e., an exclusive buffer content lock is
  // continuously held from this point until the tuple insert is visible).
  //
  // For a heap insert, we only need to check for table-level SSI locks. Our
  // new tuple can't possibly conflict with existing tuple locks, and heap
  // page locks are only consolidated versions of tuple locks; they do not
  // lock "gaps" as index page locks do.  So we don't need to specify a
  // buffer when making the call, which makes for a faster check.
  CheckForSerializableConflictIn(relation, null, InvalidBlockNumber);
  // Lock the vmbuffer before the critical section
  if (PageIsAllVisible(page)) {
    LockBuffer(vmbuffer[0], BUFFER_LOCK_EXCLUSIVE);
    clear_all_visible = true;
  }
  // NO EREPORT(ERROR) from here till changes are logged
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  RelationPutHeapTuple(relation, buffer, heaptup, (options & HEAP_INSERT_SPECULATIVE) !== 0);
  if (clear_all_visible) {
    // It's possible the VM bits were already clear
    if (visibilitymap_clear(relation, ItemPointerGetBlockNumber(heaptup.t_self), vmbuffer[0], VISIBILITYMAP_VALID_BITS)) {
      vmbuffer_modified = true;
    }
    PageClearAllVisible(page);
  }
  // Set pd_prune_xid to trigger heap_page_prune_and_freeze() once the page
  // is full so that we can set the page all-visible in the VM on the next
  // page access.
  //
  // Setting pd_prune_xid is also handy if the inserting transaction
  // eventually aborts making this tuple DEAD and hence available for
  // pruning. If no other tuple in this page is UPDATEd/DELETEd, the aborted
  // tuple would never otherwise be pruned until next vacuum is triggered.
  //
  // Don't set it if we are in bootstrap mode or we are inserting a frozen
  // tuple, as there is no further pruning/freezing needed in those cases.
  if (xid >= 3 && (options & HEAP_INSERT_FROZEN) === 0) {
    if (PageHeaderData.of(page).pd_prune_xid === 0 || TransactionIdPrecedes(xid, PageHeaderData.of(page).pd_prune_xid)) {
      PageHeaderData.of(page).pd_prune_xid = xid;
    }
  }
  MarkBufferDirty(buffer);
  // XLOG stuff
  if (relation.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || relation.rd_createSubid === 0 && relation.rd_firstRelfilelocatorSubid === 0)) {
    const xlrec = heap_insert$xlrec ??= xl_heap_insert.alloc();
    const xlhdr = heap_insert$xlhdr ??= xl_heap_header.alloc();
    let recptr: XLogRecPtr = 0;
    let info: number = XLOG_HEAP_INSERT;
    let bufflags: number = 0;
    // If this is a catalog, we need to transmit combo CIDs to properly
    // decode, so log that as well.
    if ((wal_level >= WAL_LEVEL_LOGICAL || XLogLogicalInfo) && (relation.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || relation.rd_createSubid === 0 && relation.rd_firstRelfilelocatorSubid === 0)) && (IsCatalogRelation(relation) || (relation.rd_options !== null && (relation.rd_rel.relkind === 114 /* 'r' */ || relation.rd_rel.relkind === 109 /* 'm' */) ? +StdRdOptions.of(relation.rd_options).user_catalog_table : 0) !== 0)) {
      log_heap_new_cid(relation, heaptup);
    }
    // If this is the single and first tuple on page, we can reinit the
    // page instead of restoring the whole thing.  Set flag, and hide
    // buffer references from XLogInsert.
    if (ItemPointerGetOffsetNumber(heaptup.t_self) === FirstOffsetNumber && PageGetMaxOffsetNumber(page) === FirstOffsetNumber) {
      info |= XLOG_HEAP_INIT_PAGE;
      bufflags |= REGBUF_WILL_INIT;
    }
    xlrec.offnum = ItemPointerGetOffsetNumber(heaptup.t_self);
    xlrec.flags = 0;
    if (clear_all_visible) {
      xlrec.flags |= XLH_INSERT_ALL_VISIBLE_CLEARED;
    }
    if (options & HEAP_INSERT_SPECULATIVE) {
      xlrec.flags |= XLH_INSERT_IS_SPECULATIVE;
    }
    // For logical decoding, we need the tuple even if we're doing a full
    // page write, so make sure it's included even if we take a full-page
    // image. (XXX We could alternatively store a pointer into the FPW).
    if ((wal_level >= WAL_LEVEL_LOGICAL || XLogLogicalInfo) && (relation.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || relation.rd_createSubid === 0 && relation.rd_firstRelfilelocatorSubid === 0)) && relation.rd_rel.relkind !== 102 /* 'f' */ && !IsCatalogRelation(relation) && (options & HEAP_INSERT_NO_LOGICAL) === 0) {
      xlrec.flags |= XLH_INSERT_CONTAINS_NEW_TUPLE;
      bufflags |= REGBUF_KEEP_DATA;
      if (IsToastRelation(relation)) {
        xlrec.flags |= XLH_INSERT_ON_TOAST_RELATION;
      }
    }
    XLogBeginInsert();
    XLogRegisterData(xlrec, SizeOfHeapInsert);
    xlhdr.t_infomask2 = heaptup.t_data.t_infomask2;
    xlhdr.t_infomask = heaptup.t_data.t_infomask;
    xlhdr.t_hoff = heaptup.t_data.t_hoff;
    // note we mark xlhdr as belonging to buffer; if XLogInsert decides to
    // write the whole page to the xlog, we don't need to store
    // xl_heap_header in the xlog.
    XLogRegisterBuffer(HEAP_INSERT_BLKREF_HEAP, buffer, (REGBUF_STANDARD | bufflags) & 0xff);
    XLogRegisterBufData(HEAP_INSERT_BLKREF_HEAP, xlhdr, SizeOfHeapHeader);
    // PG73FORMAT: write bitmap [+ padding] [+ oid] + data
    XLogRegisterBufData(HEAP_INSERT_BLKREF_HEAP, heaptup.t_data.$add(SizeofHeapTupleHeader), heaptup.t_len - SizeofHeapTupleHeader >>> 0);
    // filtering by origin on a row level is much more efficient
    XLogSetRecordFlags(XLOG_INCLUDE_ORIGIN);
    if (vmbuffer_modified) {
      XLogRegisterBuffer(HEAP_INSERT_BLKREF_VM, vmbuffer[0], 0);
    }
    recptr = XLogInsert(RM_HEAP_ID, info);
    PageSetLSN(page, recptr);
    if (vmbuffer_modified) {
      PageSetLSN(BufferGetPage(vmbuffer[0]), recptr);
    }
  }
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  UnlockReleaseBuffer(buffer);
  // We locked vmbuffer if clear_all_visible was true regardless of whether
  // or not we ended up modifying the vmbuffer.
  if (clear_all_visible) {
    LockBuffer(vmbuffer[0], BUFFER_LOCK_UNLOCK);
  }
  if (BufferIsValid(vmbuffer[0])) {
    ReleaseBuffer(vmbuffer[0]);
  }
  // If tuple is cacheable, mark it for invalidation from the caches in case
  // we abort.  Note it is OK to do this after releasing the buffer, because
  // the heaptup data structure is all in local memory, not in the shared
  // buffer.
  CacheInvalidateHeapTuple(relation, heaptup, null);
  // Note: speculative insertions are counted too, even if aborted later
  pgstat_count_heap_insert(relation, 1);
  // If heaptup is a private copy, release it.  Don't forget to copy t_self
  // back to the caller's image, too.
  if (heaptup !== tup) {
    setPlain(tup.t_self, heaptup.t_self, 6);
    heap_freetuple(heaptup);
  }
}

/**
 * Subroutine for heap_insert(). Prepares a tuple for insertion. This sets the
 * tuple header fields and toasts the tuple if necessary.  Returns a toasted
 * version of the tuple if it was toasted, or the original tuple if not. Note
 * that in any case, the header fields are also set in the original tuple.
 */
export function heap_prepare_insert(relation: RelationData, tup: HeapTupleData, xid: TransactionId, cid: CommandId, options: number): HeapTupleData {
  // To allow parallel inserts, we need to ensure that they are safe to be
  // performed in workers. We have the infrastructure to allow parallel
  // inserts in general except for the cases where inserts generate a new
  // CommandId (eg. inserts into a table having a foreign key column).
  if (ParallelWorkerNumber >= 0) {
    throw ereport(21, $c, 2240, 'heap_prepare_insert')(errcode(322), errmsg("cannot insert tuples in a parallel worker"));
  }
  // don't need to unset HEAP_IS_DATUM, it's part of HEAP_XACT_MASK
  tup.t_data.t_infomask &= ~HEAP_XACT_MASK;
  tup.t_data.t_infomask2 &= ~HEAP2_XACT_MASK;
  tup.t_data.t_infomask |= HEAP_XMAX_INVALID;
  HeapTupleHeaderSetXmin(tup.t_data, xid);
  if (options & HEAP_INSERT_FROZEN) {
    HeapTupleHeaderSetXminFrozen(tup.t_data);
  }
  HeapTupleHeaderSetCmin(tup.t_data, cid);
  HeapTupleHeaderSetXmax(tup.t_data, 0); // for cleanliness
  tup.t_tableOid = relation.rd_id;
  // If the new tuple is too big for storage or contains already toasted
  // out-of-line attributes from some other relation, invoke the toaster.
  if (relation.rd_rel.relkind !== RELKIND_RELATION && relation.rd_rel.relkind !== RELKIND_MATVIEW) {
    // toast table entries should never be recursively toasted
    return tup;
  } else if (HeapTupleHasExternal(tup) || tup.t_len > TOAST_TUPLE_THRESHOLD) {
    return heap_toast_insert_or_update(relation, tup, null, options);
  } else {
    return tup;
  }
}

/**
 * Helper for heap_multi_insert() that computes the number of entire pages
 * that inserting the remaining heaptuples requires. Used to determine how
 * much the relation needs to be extended by.
 */
export function heap_multi_insert_pages(heaptuples: Arr<HeapTupleData>, done: number, ntuples: number, saveFreeSpace: number): number {
  let page_avail: number = BLCKSZ - SizeOfPageHeaderData - saveFreeSpace;
  let npages: number = 1;
  for (let i: number = done; i < ntuples; i++) {
    const tup_sz: number = ItemIdData.$size + alignDown(heaptuples[i].t_len + 7, 8);
    if (page_avail < tup_sz) {
      npages++;
      page_avail = BLCKSZ - SizeOfPageHeaderData - saveFreeSpace;
    }
    page_avail -= tup_sz;
  }
  return npages;
}

/**
 * heap_multi_insert  - insert multiple tuples into a heap
 *
 * This is like heap_insert(), but inserts multiple tuples in one operation.
 * That's faster than calling heap_insert() in a loop, because when multiple
 * tuples can be inserted on a single page, we can write just a single WAL
 * record covering all of them, and only need to lock/unlock the page once.
 *
 * Note: this leaks memory into the current memory context. You can create a
 * temporary context before calling this, if that's a problem.
 */
export function heap_multi_insert(relation: RelationData, slots: Arr<TupleTableSlot>, ntuples: number, cid: CommandId, options: number, bistate: BulkInsertStateData): void {
  let $tmp: Ptr;
  const xid: TransactionId = GetCurrentTransactionId();
  let heaptuples: Arr<HeapTupleData> = null;
  let i: number = 0;
  let ndone: number = 0;
  let page: Ptr = null;
  const vmbuffer = [InvalidBuffer];
  let needwal: boolean = false;
  let saveFreeSpace: number = 0;
  const need_tuple_data: boolean = (wal_level >= WAL_LEVEL_LOGICAL || XLogLogicalInfo) && (relation.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || relation.rd_createSubid === 0 && relation.rd_firstRelfilelocatorSubid === 0)) && relation.rd_rel.relkind !== 102 /* 'f' */ && !IsCatalogRelation(relation);
  const need_cids: boolean = (wal_level >= WAL_LEVEL_LOGICAL || XLogLogicalInfo) && (relation.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || relation.rd_createSubid === 0 && relation.rd_firstRelfilelocatorSubid === 0)) && (IsCatalogRelation(relation) || (relation.rd_options !== null && (relation.rd_rel.relkind === 114 /* 'r' */ || relation.rd_rel.relkind === 109 /* 'm' */) ? +StdRdOptions.of(relation.rd_options).user_catalog_table : 0) !== 0);
  let starting_with_empty_page: boolean = false;
  let npages: number = 0;
  let npages_used: number = 0;
  // currently not needed (thus unsupported) for heap_multi_insert()
  AssertHasSnapshotForToast(relation);
  needwal = relation.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || relation.rd_createSubid === 0 && relation.rd_firstRelfilelocatorSubid === 0);
  saveFreeSpace = Math.trunc(8192 * (100 - (relation.rd_options ? StdRdOptions.of(relation.rd_options).fillfactor : 100)) / 100);
  // Toast and set header data in all the slots
  heaptuples = newArray(ntuples, null);
  for (i = 0; i < ntuples; i++) {
    let tuple: HeapTupleData = null;
    tuple = ExecFetchSlotHeapTuple(slots[i], true, null);
    slots[i].tts_tableOid = relation.rd_id;
    tuple.t_tableOid = slots[i].tts_tableOid;
    heaptuples[i] = heap_prepare_insert(relation, tuple, xid, cid, options);
  }
  // We're about to do the actual inserts -- but check for conflict first,
  // to minimize the possibility of having to roll back work we've just
  // done.
  //
  // A check here does not definitively prevent a serialization anomaly;
  // that check MUST be done at least past the point of acquiring an
  // exclusive buffer content lock on every buffer that will be affected,
  // and MAY be done after all inserts are reflected in the buffers and
  // those locks are released; otherwise there is a race condition.  Since
  // multiple buffers can be locked and unlocked in the loop below, and it
  // would not be feasible to identify and lock all of those buffers before
  // the loop, we must do a final check at the end.
  //
  // The check here could be omitted with no loss of correctness; it is
  // present strictly as an optimization.
  //
  // For heap inserts, we only need to check for table-level SSI locks. Our
  // new tuples can't possibly conflict with existing tuple locks, and heap
  // page locks are only consolidated versions of tuple locks; they do not
  // lock "gaps" as index page locks do.  So we don't need to specify a
  // buffer when making the call, which makes for a faster check.
  CheckForSerializableConflictIn(relation, null, InvalidBlockNumber);
  ndone = 0;
  const scratch = PGAlignedBlock.alloc();
  while (ndone < ntuples) {
    let buffer: Buffer = 0;
    let clear_all_visible: boolean = false;
    let all_frozen_set: boolean = false;
    let vmbuffer_modified: boolean = false;
    let nthispage: number = 0;
    CHECK_FOR_INTERRUPTS();
    // Compute number of pages needed to fit the to-be-inserted tuples in
    // the worst case.  This will be used to determine how much to extend
    // the relation by in RelationGetBufferForTuple(), if needed.  If we
    // filled a prior page from scratch, we can just update our last
    // computation, but if we started with a partially filled page,
    // recompute from scratch, the number of potentially required pages
    // can vary due to tuples needing to fit onto the page, page headers
    // etc.
    if (ndone === 0 || !starting_with_empty_page) {
      npages = heap_multi_insert_pages(heaptuples, ndone, ntuples, saveFreeSpace);
      npages_used = 0;
    } else {
      npages_used++;
    }
    // Find buffer where at least the next tuple will fit.  If the page is
    // all-visible, this will also pin the requisite visibility map page.
    //
    // Also pin visibility map page if COPY FREEZE inserts tuples into an
    // empty page. See all_frozen_set below.
    buffer = RelationGetBufferForTuple(relation, heaptuples[ndone].t_len, InvalidBuffer, options, bistate, vmbuffer, null, npages - npages_used);
    page = BufferGetPage(buffer);
    starting_with_empty_page = PageGetMaxOffsetNumber(page) === 0;
    if (starting_with_empty_page && (options & HEAP_INSERT_FROZEN) !== 0) {
      all_frozen_set = true;
      // Lock the vmbuffer before entering the critical section
      LockBuffer(vmbuffer[0], BUFFER_LOCK_EXCLUSIVE);
    } else if (PageIsAllVisible(page) && (options & HEAP_INSERT_FROZEN) === 0) {
      clear_all_visible = true;
      // Lock the vmbuffer before entering the critical section
      LockBuffer(vmbuffer[0], BUFFER_LOCK_EXCLUSIVE);
    }
    // NO EREPORT(ERROR) from here till changes are logged
    set_CritSectionCount((CritSectionCount + 1) >>> 0);
    // RelationGetBufferForTuple has ensured that the first tuple fits.
    // Put that on the page, and then as many other tuples as fit.
    RelationPutHeapTuple(relation, buffer, heaptuples[ndone], false);
    // For logical decoding we need combo CIDs to properly decode the
    // catalog.
    if (needwal && need_cids) {
      log_heap_new_cid(relation, heaptuples[ndone]);
    }
    for (nthispage = 1; ndone + nthispage < ntuples; nthispage++) {
      const heaptup: HeapTupleData = heaptuples[ndone + nthispage];
      if (PageGetHeapFreeSpace(page) < alignDown(heaptup.t_len + 7, 8) + saveFreeSpace) {
        break;
      }
      RelationPutHeapTuple(relation, buffer, heaptup, false);
      // For logical decoding we need combo CIDs to properly decode the
      // catalog.
      if (needwal && need_cids) {
        log_heap_new_cid(relation, heaptup);
      }
    }
    // If the page is all visible, need to clear that, unless we're only
    // going to add further frozen rows to it.
    //
    // If we're only adding already frozen rows to a previously empty
    // page, mark it as all-frozen and update the visibility map. We're
    // already holding a pin on the vmbuffer.
    if (clear_all_visible) {
      // It's possible the VM bits were already clear
      if (visibilitymap_clear(relation, BufferGetBlockNumber(buffer), vmbuffer[0], VISIBILITYMAP_VALID_BITS)) {
        vmbuffer_modified = true;
      }
      PageClearAllVisible(page);
    } else if (all_frozen_set) {
      PageSetAllVisible(page);
      PageHeaderData.of(page).pd_prune_xid = 0;
      visibilitymap_set(BufferGetBlockNumber(buffer), vmbuffer[0], VISIBILITYMAP_ALL_VISIBLE | VISIBILITYMAP_ALL_FROZEN, setPlain(RelFileLocator.alloc(), relation.rd_locator, 12));
    }
    // Set pd_prune_xid. See heap_insert() for more on why we do this when
    // inserting tuples. This only makes sense if the tuples aren't frozen
    // and we're not in bootstrap mode.
    if (xid >= 3 && (options & HEAP_INSERT_FROZEN) === 0) {
      if (PageHeaderData.of(page).pd_prune_xid === 0 || TransactionIdPrecedes(xid, PageHeaderData.of(page).pd_prune_xid)) {
        PageHeaderData.of(page).pd_prune_xid = xid;
      }
    }
    MarkBufferDirty(buffer);
    // XLOG stuff
    if (needwal) {
      let recptr: XLogRecPtr = 0;
      let xlrec: xl_heap_multi_insert = null;
      let info: number = XLOG_HEAP2_MULTI_INSERT;
      let tupledata: Ptr = null;
      let totaldatalen: number = 0;
      let scratchptr$: Mem = memOf($tmp = scratch.data), scratchptr = offOf($tmp);
      let init: boolean = false;
      let bufflags: number = 0;
      // If the page was previously empty, we can reinit the page
      // instead of restoring the whole thing.
      init = starting_with_empty_page;
      // allocate xl_heap_multi_insert struct from the scratch area
      xlrec = xl_heap_multi_insert.of(ptrTo(scratchptr$, scratchptr));
      scratchptr += SizeOfHeapMultiInsert;
      // Allocate offsets array. Unless we're reinitializing the page,
      // in that case the tuples are stored in order starting at
      // FirstOffsetNumber and we don't need to store the offsets
      // explicitly.
      if (!init) {
        scratchptr += nthispage * 2;
      }
      // the rest of the scratch space is used for tuple data
      tupledata = ptrTo(scratchptr$, scratchptr);
      // check that the mutually exclusive flags are not both set
      xlrec.flags = 0;
      if (clear_all_visible) {
        xlrec.flags = XLH_INSERT_ALL_VISIBLE_CLEARED;
      }
      // We don't have to worry about including a conflict xid in the
      // WAL record, as HEAP_INSERT_FROZEN intentionally violates
      // visibility rules.
      if (all_frozen_set) {
        xlrec.flags = XLH_INSERT_ALL_FROZEN_SET;
      }
      xlrec.ntuples = nthispage & 0xffff;
      // Write out an xl_multi_insert_tuple and the tuple data itself
      // for each tuple.
      for (i = 0; i < nthispage; i++) {
        const heaptup: HeapTupleData = heaptuples[ndone + i];
        let tuphdr: xl_multi_insert_tuple = null;
        let datalen: number = 0;
        if (!init) {
          xlrec.offsets$put(i, ItemPointerGetOffsetNumber(heaptup.t_self));
        }
        // xl_multi_insert_tuple needs two-byte alignment.
        tuphdr = xl_multi_insert_tuple.of(alignPtr(ptrTo(scratchptr$, scratchptr), 2));
        scratchptr$ = memOf($tmp = tuphdr.$add(SizeOfMultiInsertTuple)), scratchptr = offOf($tmp);
        tuphdr.t_infomask2 = heaptup.t_data.t_infomask2;
        tuphdr.t_infomask = heaptup.t_data.t_infomask;
        tuphdr.t_hoff = heaptup.t_data.t_hoff;
        // write bitmap [+ padding] [+ oid] + data
        datalen = heaptup.t_len - SizeofHeapTupleHeader | 0;
        memcpy(ptrTo(scratchptr$, scratchptr), heaptup.t_data.$add(SizeofHeapTupleHeader), datalen);
        tuphdr.datalen = datalen & 0xffff;
        scratchptr += datalen;
      }
      totaldatalen = scratchptr - tupledata.$o | 0;
      if (need_tuple_data) {
        xlrec.flags |= XLH_INSERT_CONTAINS_NEW_TUPLE;
      }
      // Signal that this is the last xl_heap_multi_insert record
      // emitted by this call to heap_multi_insert(). Needed for logical
      // decoding so it knows when to cleanup temporary data.
      if (ndone + nthispage === ntuples) {
        xlrec.flags |= XLH_INSERT_LAST_IN_MULTI;
      }
      if (init) {
        info |= XLOG_HEAP_INIT_PAGE;
        bufflags |= REGBUF_WILL_INIT;
      }
      // If we're doing logical decoding, include the new tuple data
      // even if we take a full-page image of the page.
      if (need_tuple_data) {
        bufflags |= REGBUF_KEEP_DATA;
      }
      XLogBeginInsert();
      XLogRegisterData(xlrec, tupledata.$o - scratch.data.$o >>> 0);
      XLogRegisterBuffer(HEAP_MULTI_INSERT_BLKREF_HEAP, buffer, (REGBUF_STANDARD | bufflags) & 0xff);
      if (all_frozen_set || vmbuffer_modified) {
        XLogRegisterBuffer(HEAP_MULTI_INSERT_BLKREF_VM, vmbuffer[0], 0);
      }
      XLogRegisterBufData(HEAP_MULTI_INSERT_BLKREF_HEAP, tupledata, totaldatalen >>> 0);
      // filtering by origin on a row level is much more efficient
      XLogSetRecordFlags(XLOG_INCLUDE_ORIGIN);
      recptr = XLogInsert(RM_HEAP2_ID, info);
      PageSetLSN(page, recptr);
      if (all_frozen_set || vmbuffer_modified) {
        PageSetLSN(BufferGetPage(vmbuffer[0]), recptr);
      }
    }
    set_CritSectionCount((CritSectionCount - 1) >>> 0);
    // We locked vmbuffer if clear_all_visible was true regardless of
    // whether or not we ended up modifying the vmbuffer.
    if (all_frozen_set || clear_all_visible) {
      LockBuffer(vmbuffer[0], BUFFER_LOCK_UNLOCK);
    }
    UnlockReleaseBuffer(buffer);
    ndone += nthispage;
    // NB: Only release vmbuffer after inserting all tuples - it's fairly
    // likely that we'll insert into subsequent heap pages that are likely
    // to use the same vm page.
  }
  // We're done with inserting all tuples, so release the last vmbuffer.
  if (vmbuffer[0] !== InvalidBuffer) {
    ReleaseBuffer(vmbuffer[0]);
  }
  // We're done with the actual inserts.  Check for conflicts again, to
  // ensure that all rw-conflicts in to these inserts are detected.  Without
  // this final check, a sequential scan of the heap may have locked the
  // table after the "before" check, missing one opportunity to detect the
  // conflict, and then scanned the table before the new tuples were there,
  // missing the other chance to detect the conflict.
  //
  // For heap inserts, we only need to check for table-level SSI locks. Our
  // new tuples can't possibly conflict with existing tuple locks, and heap
  // page locks are only consolidated versions of tuple locks; they do not
  // lock "gaps" as index page locks do.  So we don't need to specify a
  // buffer when making the call.
  CheckForSerializableConflictIn(relation, null, InvalidBlockNumber);
  // If tuples are cacheable, mark them for invalidation from the caches in
  // case we abort.  Note it is OK to do this after releasing the buffer,
  // because the heaptuples data structure is all in local memory, not in
  // the shared buffer.
  if (IsCatalogRelation(relation)) {
    for (i = 0; i < ntuples; i++) {
      CacheInvalidateHeapTuple(relation, heaptuples[i], null);
    }
  }
  // copy t_self fields back to the caller's slots
  for (i = 0; i < ntuples; i++) {
    setPlain(slots[i].tts_tid, heaptuples[i].t_self, 6);
  }
  pgstat_count_heap_insert(relation, ntuples);
}

/**
 * simple_heap_insert - insert a tuple
 *
 * Currently, this routine differs from heap_insert only in supplying
 * a default command ID and not allowing access to the speedup options.
 *
 * This should be used rather than using heap_insert directly in most places
 * where we are modifying system catalogs.
 */
export function simple_heap_insert(relation: RelationData, tup: HeapTupleData): void {
  heap_insert(relation, tup, GetCurrentCommandId(true), 0, null);
}

/**
 * Given infomask/infomask2, compute the bits that must be saved in the
 * "infobits" field of xl_heap_delete, xl_heap_update, xl_heap_lock,
 * xl_heap_lock_updated WAL records.
 *
 * See fix_infomask_from_infobits.
 */
export function compute_infobits(infomask: number, infomask2: number): number {
  return (((infomask & HEAP_XMAX_IS_MULTI) !== 0 ? XLHL_XMAX_IS_MULTI : 0) | ((infomask & HEAP_XMAX_LOCK_ONLY) !== 0 ? XLHL_XMAX_LOCK_ONLY : 0) | ((infomask & HEAP_XMAX_EXCL_LOCK) !== 0 ? XLHL_XMAX_EXCL_LOCK : 0) | ((infomask & HEAP_XMAX_KEYSHR_LOCK) !== 0 ? XLHL_XMAX_KEYSHR_LOCK : 0) | ((infomask2 & HEAP_KEYS_UPDATED) !== 0 ? XLHL_KEYS_UPDATED : 0)) & 0xff;
  // note we ignore HEAP_XMAX_SHR_LOCK here
}

/**
 * Given two versions of the same t_infomask for a tuple, compare them and
 * return whether the relevant status for a tuple Xmax has changed.  This is
 * used after a buffer lock has been released and reacquired: we want to ensure
 * that the tuple state continues to be the same it was when we previously
 * examined it.
 *
 * Note the Xmax field itself must be compared separately.
 */
export function xmax_infomask_changed(new_infomask: number, old_infomask: number): boolean {
  const interesting: number = HEAP_XMAX_IS_MULTI | HEAP_XMAX_LOCK_ONLY | HEAP_LOCK_MASK;
  if ((new_infomask & interesting) !== (old_infomask & interesting)) {
    return true;
  }
  return false;
}

/**
 * heap_delete - delete a tuple
 *
 * See table_tuple_delete() for an explanation of the parameters, except that
 * this routine directly takes a tuple rather than a slot.
 *
 * In the failure cases, the routine fills *tmfd with the tuple's t_ctid,
 * t_xmax (resolving a possible MultiXact, if necessary), and t_cmax (the last
 * only for TM_SelfModified, since we cannot obtain cmax from a combo CID
 * generated by another transaction).
 */
export function heap_delete(relation: RelationData, tid: ItemPointerData, cid_in: CommandId, options: number, crosscheck: SnapshotData, wait: boolean, tmfd: TM_FailureData): TM_Result {
  const cid = [cid_in];
  let result: TM_Result = 0;
  let xid: TransactionId = 0;
  let lp: ItemIdData = null;
  let tp: HeapTupleData;
  let page: Ptr = null;
  let block: BlockNumber = 0;
  let buffer: Buffer = 0;
  let vmbuffer = [0];
  let vmbuffer_modified: boolean = false;
  let new_xmax = [0];
  let new_infomask = [0];
  let new_infomask2 = [0];
  let changingPart: boolean = false;
  let walLogical: boolean = false;
  let have_tuple_lock = [false];
  let iscombo = [false];
  let clear_all_visible: boolean = false;
  let old_key_tuple: HeapTupleData = null;
  let old_key_copied = [false];
  xid = GetCurrentTransactionId();
  tp = new HeapTupleData();
  vmbuffer[0] = InvalidBuffer;
  vmbuffer_modified = false;
  changingPart = (options & TABLE_DELETE_CHANGING_PARTITION) !== 0;
  walLogical = (options & TABLE_DELETE_NO_LOGICAL) === 0;
  have_tuple_lock[0] = false;
  clear_all_visible = false;
  old_key_tuple = null; // replica identity of the tuple
  old_key_copied[0] = false;
  AssertHasSnapshotForToast(relation);
  // Forbid this during a parallel operation, lest it allocate a combo CID.
  // Other workers might need that combo CID for visibility checks, and we
  // have no provision for broadcasting it to them.
  if (IsInParallelMode()) {
    throw ereport(21, $c, 2797, 'heap_delete')(errcode(322), errmsg("cannot delete tuples during a parallel operation"));
  }
  block = ItemPointerGetBlockNumber(tid);
  buffer = ReadBuffer(relation, block);
  page = BufferGetPage(buffer);
  // Before locking the buffer, pin the visibility map page if it appears to
  // be necessary.  Since we haven't got the lock yet, someone else might be
  // in the middle of changing this, so we'll need to recheck after we have
  // the lock.
  if (PageIsAllVisible(page)) {
    visibilitymap_pin(relation, block, vmbuffer);
  }
  LockBuffer(buffer, BUFFER_LOCK_EXCLUSIVE);
  lp = PageGetItemId(page, ItemPointerGetOffsetNumber(tid));
  tp.t_tableOid = relation.rd_id;
  tp.t_data = HeapTupleHeaderData.of(PageGetItem(page, lp));
  tp.t_len = lp.lp_len;
  setPlain(tp.t_self, tid, 6);
  l1$again: for (;;) {
    // If we didn't pin the visibility map page and the page has become all
    // visible while we were busy locking the buffer, we'll have to unlock and
    // re-lock, to avoid holding the buffer lock across an I/O.  That's a bit
    // unfortunate, but hopefully shouldn't happen often.
    if (vmbuffer[0] === InvalidBuffer && PageIsAllVisible(page)) {
      LockBuffer(buffer, BUFFER_LOCK_UNLOCK);
      visibilitymap_pin(relation, block, vmbuffer);
      LockBuffer(buffer, BUFFER_LOCK_EXCLUSIVE);
    }
    result = HeapTupleSatisfiesUpdate(tp, cid[0], buffer);
    if (result === TM_Invisible) {
      UnlockReleaseBuffer(buffer);
      throw ereport(21, $c, 2844, 'heap_delete')(errcode(325), errmsg("attempted to delete invisible tuple"));
    } else if (result === TM_BeingModified && wait) {
      let xwait: TransactionId = 0;
      let infomask: number = 0;
      // must copy state data before unlocking buffer
      xwait = HeapTupleHeaderGetRawXmax(tp.t_data);
      infomask = tp.t_data.t_infomask;
      // Sleep until concurrent transaction ends -- except when there's a
      // single locker and it's our own transaction.  Note we don't care
      // which lock mode the locker has, because we need the strongest one.
      //
      // Before sleeping, we need to acquire tuple lock to establish our
      // priority for the tuple (see heap_lock_tuple).  LockTuple will
      // release us when we are next-in-line for the tuple.
      //
      // If we are forced to "start over" below, we keep the tuple lock;
      // this arranges that we stay at the head of the line while rechecking
      // tuple state.
      if (infomask & HEAP_XMAX_IS_MULTI) {
        const current_is_member = [false];
        if (DoesMultiXactIdConflict(xwait, infomask, LockTupleExclusive, current_is_member)) {
          LockBuffer(buffer, BUFFER_LOCK_UNLOCK);
          // Acquire the lock, if necessary (but skip it when we're
          // requesting a lock and already have one; avoids deadlock).
          if (!current_is_member[0]) {
            heap_acquire_tuplock(relation, tp.t_self, LockTupleExclusive, LockWaitBlock, have_tuple_lock);
          }
          // wait for multixact
          MultiXactIdWait(xwait, MultiXactStatusUpdate, infomask, relation, tp.t_self, XLTW_Delete, null);
          LockBuffer(buffer, BUFFER_LOCK_EXCLUSIVE);
          // If xwait had just locked the tuple then some other xact
          // could update this tuple before we get to this point.  Check
          // for xmax change, and start over if so.
          //
          // We also must start over if we didn't pin the VM page, and
          // the page has become all visible.
          if (vmbuffer[0] === InvalidBuffer && PageIsAllVisible(page) || xmax_infomask_changed(tp.t_data.t_infomask, infomask) || HeapTupleHeaderGetRawXmax(tp.t_data) !== xwait) {
            continue l1$again;
          }
        }
        // You might think the multixact is necessarily done here, but not
        // so: it could have surviving members, namely our own xact or
        // other subxacts of this backend.  It is legal for us to delete
        // the tuple in either case, however (the latter case is
        // essentially a situation of upgrading our former shared lock to
        // exclusive).  We don't bother changing the on-disk hint bits
        // since we are about to overwrite the xmax altogether.
      } else if (!TransactionIdIsCurrentTransactionId(xwait)) {
        // Wait for regular transaction to end; but first, acquire tuple
        // lock.
        LockBuffer(buffer, BUFFER_LOCK_UNLOCK);
        heap_acquire_tuplock(relation, tp.t_self, LockTupleExclusive, LockWaitBlock, have_tuple_lock);
        XactLockTableWait(xwait, relation, tp.t_self, XLTW_Delete);
        LockBuffer(buffer, BUFFER_LOCK_EXCLUSIVE);
        // xwait is done, but if xwait had just locked the tuple then some
        // other xact could update this tuple before we get to this point.
        // Check for xmax change, and start over if so.
        //
        // We also must start over if we didn't pin the VM page, and the
        // page has become all visible.
        if (vmbuffer[0] === InvalidBuffer && PageIsAllVisible(page) || xmax_infomask_changed(tp.t_data.t_infomask, infomask) || HeapTupleHeaderGetRawXmax(tp.t_data) !== xwait) {
          continue l1$again;
        }
        // Otherwise check if it committed or aborted
        UpdateXmaxHintBits(tp.t_data, buffer, xwait);
      }
      // We may overwrite if previous xmax aborted, or if it committed but
      // only locked the tuple without updating it.
      if ((tp.t_data.t_infomask & HEAP_XMAX_INVALID) !== 0 || HEAP_XMAX_IS_LOCKED_ONLY(tp.t_data.t_infomask) || HeapTupleHeaderIsOnlyLocked(tp.t_data)) {
        result = TM_Ok;
      } else if (!ItemPointerEquals(tp.t_self, tp.t_data.t_ctid)) {
        result = TM_Updated;
      } else {
        result = TM_Deleted;
      }
    }
    // sanity check the result HeapTupleSatisfiesUpdate() and the logic above
    if (result !== TM_Ok) {
    }
    if (crosscheck !== null && result === TM_Ok) {
      // Perform additional check for transaction-snapshot mode RI updates
      if (!HeapTupleSatisfiesVisibility(tp, crosscheck, buffer)) {
        result = TM_Updated;
      }
    }
    if (result !== TM_Ok) {
      setPlain(tmfd.ctid, tp.t_data.t_ctid, 6);
      tmfd.xmax = HeapTupleHeaderGetUpdateXid(tp.t_data);
      if (result === TM_SelfModified) {
        tmfd.cmax = HeapTupleHeaderGetCmax(tp.t_data);
      } else {
        tmfd.cmax = InvalidCommandId;
      }
      UnlockReleaseBuffer(buffer);
      if (have_tuple_lock[0]) {
        UnlockTuple(relation, tp.t_self, tupleLockExtraInfo[LockTupleExclusive].hwlock);
      }
      if (vmbuffer[0] !== InvalidBuffer) {
        ReleaseBuffer(vmbuffer[0]);
      }
      return result;
    }
    // We're about to do the actual delete -- check for conflict first, to
    // avoid possibly having to roll back work we've just done.
    //
    // This is safe without a recheck as long as there is no possibility of
    // another process scanning the page between this check and the delete
    // being visible to the scan (i.e., an exclusive buffer content lock is
    // continuously held from this point until the tuple delete is visible).
    CheckForSerializableConflictIn(relation, tid, BufferGetBlockNumber(buffer));
    // replace cid with a combo CID if necessary
    HeapTupleHeaderAdjustCmax(tp.t_data, cid, iscombo);
    // Compute replica identity tuple before entering the critical section so
    // we don't PANIC upon a memory allocation failure.
    old_key_tuple = walLogical ? ExtractReplicaIdentity(relation, tp, true, old_key_copied) : null;
    // If this is the first possibly-multixact-able operation in the current
    // transaction, set my per-backend OldestMemberMXactId setting. We can be
    // certain that the transaction will never become a member of any older
    // MultiXactIds than that.  (We have to do this even if we end up just
    // using our own TransactionId below, since some other backend could
    // incorporate our XID into a MultiXact immediately afterwards.)
    MultiXactIdSetOldestMember();
    compute_new_xmax_infomask(HeapTupleHeaderGetRawXmax(tp.t_data), tp.t_data.t_infomask, tp.t_data.t_infomask2, xid, LockTupleExclusive, true, new_xmax, new_infomask, new_infomask2);
    // Lock the VM before entering the critical section
    if (PageIsAllVisible(page)) {
      clear_all_visible = true;
      LockBuffer(vmbuffer[0], BUFFER_LOCK_EXCLUSIVE);
    }
    set_CritSectionCount((CritSectionCount + 1) >>> 0);
    // If this transaction commits, the tuple will become DEAD sooner or
    // later.  Set flag that this page is a candidate for pruning once our xid
    // falls below the OldestXmin horizon.  If the transaction finally aborts,
    // the subsequent page pruning will be a no-op and the hint will be
    // cleared.
    if (PageHeaderData.of(page).pd_prune_xid === 0 || TransactionIdPrecedes(xid, PageHeaderData.of(page).pd_prune_xid)) {
      PageHeaderData.of(page).pd_prune_xid = xid;
    }
    if (clear_all_visible) {
      // It's possible the VM bits were already clear
      if (visibilitymap_clear(relation, BufferGetBlockNumber(buffer), vmbuffer[0], VISIBILITYMAP_VALID_BITS)) {
        vmbuffer_modified = true;
      }
      PageClearAllVisible(page);
    }
    // store transaction information of xact deleting the tuple
    tp.t_data.t_infomask &= -56529;
    tp.t_data.t_infomask2 &= ~HEAP_KEYS_UPDATED;
    tp.t_data.t_infomask |= new_infomask[0];
    tp.t_data.t_infomask2 |= new_infomask2[0];
    HeapTupleHeaderClearHotUpdated(tp.t_data);
    HeapTupleHeaderSetXmax(tp.t_data, new_xmax[0]);
    HeapTupleHeaderSetCmax(tp.t_data, cid[0], iscombo[0]);
    // Make sure there is no forward chain link in t_ctid
    setPlain(tp.t_data.t_ctid, tp.t_self, 6);
    // Signal that this is actually a move into another partition
    if (changingPart) {
      HeapTupleHeaderSetMovedPartitions(tp.t_data);
    }
    MarkBufferDirty(buffer);
    // XLOG stuff
    //
    // NB: heap_abort_speculative() uses the same xlog record and replay
    // routines.
    if (relation.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || relation.rd_createSubid === 0 && relation.rd_firstRelfilelocatorSubid === 0)) {
      let recptr: XLogRecPtr = 0;
      // For logical decode we need combo CIDs to properly decode the
      // catalog
      if ((wal_level >= WAL_LEVEL_LOGICAL || XLogLogicalInfo) && (relation.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || relation.rd_createSubid === 0 && relation.rd_firstRelfilelocatorSubid === 0)) && (IsCatalogRelation(relation) || (relation.rd_options !== null && (relation.rd_rel.relkind === 114 /* 'r' */ || relation.rd_rel.relkind === 109 /* 'm' */) ? +StdRdOptions.of(relation.rd_options).user_catalog_table : 0) !== 0)) {
        log_heap_new_cid(relation, tp);
      }
      const xlrec = xl_heap_delete.alloc();
      xlrec.flags = 0;
      if (clear_all_visible) {
        xlrec.flags |= XLH_DELETE_ALL_VISIBLE_CLEARED;
      }
      if (changingPart) {
        xlrec.flags |= XLH_DELETE_IS_PARTITION_MOVE;
      }
      xlrec.infobits_set = compute_infobits(tp.t_data.t_infomask, tp.t_data.t_infomask2);
      xlrec.offnum = ItemPointerGetOffsetNumber(tp.t_self);
      xlrec.xmax = new_xmax[0];
      if (old_key_tuple !== null) {
        if (relation.rd_rel.relreplident === REPLICA_IDENTITY_FULL) {
          xlrec.flags |= XLH_DELETE_CONTAINS_OLD_TUPLE;
        } else {
          xlrec.flags |= XLH_DELETE_CONTAINS_OLD_KEY;
        }
      }
      // Mark the change as not-for-logical-decoding if caller requested so.
      //
      // (This is used for changes that affect relations not visible to
      // other transactions, such as the transient table during concurrent
      // repack.)
      if (!walLogical) {
        xlrec.flags |= XLH_DELETE_NO_LOGICAL;
      }
      XLogBeginInsert();
      XLogRegisterData(xlrec, SizeOfHeapDelete);
      XLogRegisterBuffer(HEAP_DELETE_BLKREF_HEAP, buffer, REGBUF_STANDARD);
      // Log replica identity of the deleted tuple if there is one
      if (old_key_tuple !== null) {
        const xlhdr = xl_heap_header.alloc();
        xlhdr.t_infomask2 = old_key_tuple.t_data.t_infomask2;
        xlhdr.t_infomask = old_key_tuple.t_data.t_infomask;
        xlhdr.t_hoff = old_key_tuple.t_data.t_hoff;
        XLogRegisterData(xlhdr, SizeOfHeapHeader);
        XLogRegisterData(old_key_tuple.t_data.$add(SizeofHeapTupleHeader), old_key_tuple.t_len - SizeofHeapTupleHeader >>> 0);
      }
      // filtering by origin on a row level is much more efficient
      XLogSetRecordFlags(XLOG_INCLUDE_ORIGIN);
      if (vmbuffer_modified) {
        XLogRegisterBuffer(HEAP_DELETE_BLKREF_VM, vmbuffer[0], 0);
      }
      recptr = XLogInsert(RM_HEAP_ID, XLOG_HEAP_DELETE);
      PageSetLSN(page, recptr);
      if (vmbuffer_modified) {
        PageSetLSN(BufferGetPage(vmbuffer[0]), recptr);
      }
    }
    set_CritSectionCount((CritSectionCount - 1) >>> 0);
    // Release VM lock first, since it covers many heap blocks. We locked
    // vmbuffer if clear_all_visible was true regardless of whether or not we
    // ended up modifying the vmbuffer.
    if (clear_all_visible) {
      LockBuffer(vmbuffer[0], BUFFER_LOCK_UNLOCK);
    }
    LockBuffer(buffer, BUFFER_LOCK_UNLOCK);
    if (vmbuffer[0] !== InvalidBuffer) {
      ReleaseBuffer(vmbuffer[0]);
    }
    // If the tuple has toasted out-of-line attributes, we need to delete
    // those items too.  We have to do this before releasing the buffer
    // because we need to look at the contents of the tuple, but it's OK to
    // release the content lock on the buffer first.
    if (relation.rd_rel.relkind !== RELKIND_RELATION && relation.rd_rel.relkind !== RELKIND_MATVIEW) {
      // toast table entries should never be recursively toasted
    } else if (HeapTupleHasExternal(tp)) {
      heap_toast_delete(relation, tp, false);
    }
    // Mark tuple for invalidation from system caches at next command
    // boundary. We have to do this before releasing the buffer because we
    // need to look at the contents of the tuple.
    CacheInvalidateHeapTuple(relation, tp, null);
    // Now we can release the buffer
    ReleaseBuffer(buffer);
    // Release the lmgr tuple lock, if we had it.
    if (have_tuple_lock[0]) {
      UnlockTuple(relation, tp.t_self, tupleLockExtraInfo[LockTupleExclusive].hwlock);
    }
    pgstat_count_heap_delete(relation);
    if (old_key_tuple !== null && old_key_copied[0]) {
      heap_freetuple(old_key_tuple);
    }
    return TM_Ok;
  }
}

/**
 * simple_heap_delete - delete a tuple
 *
 * This routine may be used to delete a tuple when concurrent updates of
 * the target tuple are not expected (for example, because we have a lock
 * on the relation associated with the tuple).  Any failure is reported
 * via ereport().
 */
export function simple_heap_delete(relation: RelationData, tid: ItemPointerData): void {
  let result: TM_Result = 0;
  const tmfd = new TM_FailureData();
  result = heap_delete(relation, tid, GetCurrentCommandId(true), 0, null, true, tmfd);
  // wait for commit
  switch (result) {
    case TM_SelfModified:
      // Tuple was already updated in current command?
      throw elog(21, $c, 3238, 'simple_heap_delete')("tuple already updated by self");
      break;
    case TM_Ok:
      // done successfully
      break;
    case TM_Updated:
      throw elog(21, $c, 3246, 'simple_heap_delete')("tuple concurrently updated");
      break;
    case TM_Deleted:
      throw elog(21, $c, 3250, 'simple_heap_delete')("tuple concurrently deleted");
      break;
    default:
      throw elog(21, $c, 3254, 'simple_heap_delete')("unrecognized heap_delete status: %u", result);
      break;
  }
}

/**
 * heap_update - replace a tuple
 *
 * See table_tuple_update() for an explanation of the parameters, except that
 * this routine directly takes a tuple rather than a slot.
 *
 * In the failure cases, the routine fills *tmfd with the tuple's t_ctid,
 * t_xmax (resolving a possible MultiXact, if necessary), and t_cmax (the last
 * only for TM_SelfModified, since we cannot obtain cmax from a combo CID
 * generated by another transaction).
 */
export function heap_update(relation: RelationData, otid: ItemPointerData, newtup: HeapTupleData, cid_in: CommandId, options: number, crosscheck: SnapshotData, wait: boolean, tmfd: TM_FailureData, lockmode: Arr<LockTupleMode>, update_indexes: Arr<TU_UpdateIndexes>): TM_Result {
  const cid = [cid_in];
  let result: TM_Result = 0;
  let xid: TransactionId = 0;
  let hot_attrs: Bitmapset = null;
  let sum_attrs: Bitmapset = null;
  let key_attrs: Bitmapset = null;
  let id_attrs: Bitmapset = null;
  let interesting_attrs: Bitmapset = null;
  let modified_attrs: Bitmapset = null;
  let lp: ItemIdData = null;
  let oldtup: HeapTupleData;
  let heaptup: HeapTupleData = null;
  let old_key_tuple: HeapTupleData = null;
  let old_key_copied = [false];
  let walLogical: boolean = false;
  let page: Ptr = null;
  let newpage: Ptr = null;
  let block: BlockNumber = 0;
  let mxact_status: MultiXactStatus = 0;
  let buffer: Buffer = 0;
  let newbuf: Buffer = 0;
  let vmbuffer = [0];
  let vmbuffer_new = [0];
  let unlock_vmbuffer: boolean = false;
  let unlock_vmbuffer_new: boolean = false;
  let need_toast: boolean = false;
  let newtupsize: number = 0;
  let pagefree: number = 0;
  let have_tuple_lock = [false];
  let iscombo = [false];
  let use_hot_update: boolean = false;
  let summarized_update: boolean = false;
  let key_intact: boolean = false;
  let clear_all_visible: boolean = false;
  let clear_all_visible_new: boolean = false;
  let vmbuffer_modified: boolean = false;
  let vmbuffer_new_modified: boolean = false;
  let checked_lockers: boolean = false;
  let locker_remains: boolean = false;
  let id_has_external = [false];
  let xmax_new_tuple: TransactionId = 0;
  let xmax_old_tuple = [0];
  let infomask_old_tuple = [0];
  let infomask2_old_tuple = [0];
  let infomask_new_tuple = [0];
  let infomask2_new_tuple = [0];
  xid = GetCurrentTransactionId();
  oldtup = new HeapTupleData();
  old_key_tuple = null;
  old_key_copied[0] = false;
  walLogical = (options & TABLE_UPDATE_NO_LOGICAL) === 0;
  vmbuffer[0] = InvalidBuffer;
  vmbuffer_new[0] = InvalidBuffer;
  unlock_vmbuffer = false;
  unlock_vmbuffer_new = false;
  have_tuple_lock[0] = false;
  use_hot_update = false;
  summarized_update = false;
  clear_all_visible = false;
  clear_all_visible_new = false;
  vmbuffer_modified = false;
  vmbuffer_new_modified = false;
  id_has_external[0] = false;
  // Cheap, simplistic check that the tuple matches the rel's rowtype.
  AssertHasSnapshotForToast(relation);
  // Forbid this during a parallel operation, lest it allocate a combo CID.
  // Other workers might need that combo CID for visibility checks, and we
  // have no provision for broadcasting it to them.
  if (IsInParallelMode()) {
    throw ereport(21, $c, 3336, 'heap_update')(errcode(322), errmsg("cannot update tuples during a parallel operation"));
  }
  // Fetch the list of attributes to be checked for various operations.
  //
  // For HOT considerations, this is wasted effort if we fail to update or
  // have to put the new tuple on a different page.  But we must compute the
  // list before obtaining buffer lock --- in the worst case, if we are
  // doing an update on one of the relevant system catalogs, we could
  // deadlock if we try to fetch the list later.  In any case, the relcache
  // caches the data so this is usually pretty cheap.
  //
  // We also need columns used by the replica identity and columns that are
  // considered the "key" of rows in the table.
  //
  // Note that we get copies of each bitmap, so we need not worry about
  // relcache flush happening midway through.
  hot_attrs = RelationGetIndexAttrBitmap(relation, INDEX_ATTR_BITMAP_HOT_BLOCKING);
  sum_attrs = RelationGetIndexAttrBitmap(relation, INDEX_ATTR_BITMAP_SUMMARIZED);
  key_attrs = RelationGetIndexAttrBitmap(relation, INDEX_ATTR_BITMAP_KEY);
  id_attrs = RelationGetIndexAttrBitmap(relation, INDEX_ATTR_BITMAP_IDENTITY_KEY);
  interesting_attrs = null;
  interesting_attrs = bms_add_members(interesting_attrs, hot_attrs);
  interesting_attrs = bms_add_members(interesting_attrs, sum_attrs);
  interesting_attrs = bms_add_members(interesting_attrs, key_attrs);
  interesting_attrs = bms_add_members(interesting_attrs, id_attrs);
  block = ItemPointerGetBlockNumber(otid);
  if (testing) {
    InjectionPointRun($("heap_update-before-pin"), null);
  }
  buffer = ReadBuffer(relation, block);
  page = BufferGetPage(buffer);
  // Before locking the buffer, pin the visibility map page if it appears to
  // be necessary.  Since we haven't got the lock yet, someone else might be
  // in the middle of changing this, so we'll need to recheck after we have
  // the lock.
  if (PageIsAllVisible(page)) {
    visibilitymap_pin(relation, block, vmbuffer);
  }
  LockBuffer(buffer, BUFFER_LOCK_EXCLUSIVE);
  lp = PageGetItemId(page, ItemPointerGetOffsetNumber(otid));
  // Usually, a buffer pin and/or snapshot blocks pruning of otid, ensuring
  // we see LP_NORMAL here.  When the otid origin is a syscache, we may have
  // neither a pin nor a snapshot.  Hence, we may see other LP_ states, each
  // of which indicates concurrent pruning.
  //
  // Failing with TM_Updated would be most accurate.  However, unlike other
  // TM_Updated scenarios, we don't know the successor ctid in LP_UNUSED and
  // LP_DEAD cases.  While the distinction between TM_Updated and TM_Deleted
  // does matter to SQL statements UPDATE and MERGE, those SQL statements
  // hold a snapshot that ensures LP_NORMAL.  Hence, the choice between
  // TM_Updated and TM_Deleted affects only the wording of error messages.
  // Settle on TM_Deleted, for two reasons.  First, it avoids complicating
  // the specification of when tmfd->ctid is valid.  Second, it creates
  // error log evidence that we took this branch.
  //
  // Since it's possible to see LP_UNUSED at otid, it's also possible to see
  // LP_NORMAL for a tuple that replaced LP_UNUSED.  If it's a tuple for an
  // unrelated row, we'll fail with "duplicate key value violates unique".
  // XXX if otid is the live, newer version of the newtup row, we'll discard
  // changes originating in versions of this catalog row after the version
  // the caller got from syscache.  See syscache-update-pruned.spec.
  if (!((lp.lp_flags | 0) === 1)) {
    UnlockReleaseBuffer(buffer);
    if (vmbuffer[0] !== InvalidBuffer) {
      ReleaseBuffer(vmbuffer[0]);
    }
    setPlain(tmfd.ctid, otid, 6);
    tmfd.xmax = InvalidTransactionId;
    tmfd.cmax = InvalidCommandId;
    update_indexes[0] = TU_None;
    bms_free(hot_attrs);
    bms_free(sum_attrs);
    bms_free(key_attrs);
    bms_free(id_attrs);
    // modified_attrs not yet initialized
    bms_free(interesting_attrs);
    return TM_Deleted;
  }
  // Fill in enough data in oldtup for HeapDetermineColumnsInfo to work
  // properly.
  oldtup.t_tableOid = relation.rd_id;
  oldtup.t_data = HeapTupleHeaderData.of(PageGetItem(page, lp));
  oldtup.t_len = lp.lp_len;
  setPlain(oldtup.t_self, otid, 6);
  // the new tuple is ready, except for this:
  newtup.t_tableOid = relation.rd_id;
  // Determine columns modified by the update.  Additionally, identify
  // whether any of the unmodified replica identity key attributes in the
  // old tuple is externally stored or not.  This is required because for
  // such attributes the flattened value won't be WAL logged as part of the
  // new tuple so we must include it as part of the old_key_tuple.  See
  // ExtractReplicaIdentity.
  modified_attrs = HeapDetermineColumnsInfo(relation, interesting_attrs, id_attrs, oldtup, newtup, id_has_external);
  // If we're not updating any "key" column, we can grab a weaker lock type.
  // This allows for more concurrency when we are running simultaneously
  // with foreign key checks.
  //
  // Note that if a column gets detoasted while executing the update, but
  // the value ends up being the same, this test will fail and we will use
  // the stronger lock.  This is acceptable; the important case to optimize
  // is updates that don't manipulate key columns, not those that
  // serendipitously arrive at the same key values.
  if (!bms_overlap(modified_attrs, key_attrs)) {
    lockmode[0] = LockTupleNoKeyExclusive;
    mxact_status = MultiXactStatusNoKeyUpdate;
    key_intact = true;
    // If this is the first possibly-multixact-able operation in the
    // current transaction, set my per-backend OldestMemberMXactId
    // setting. We can be certain that the transaction will never become a
    // member of any older MultiXactIds than that.  (We have to do this
    // even if we end up just using our own TransactionId below, since
    // some other backend could incorporate our XID into a MultiXact
    // immediately afterwards.)
    MultiXactIdSetOldestMember();
  } else {
    lockmode[0] = LockTupleExclusive;
    mxact_status = MultiXactStatusUpdate;
    key_intact = false;
  }
  l2$again: for (;;) {
    // Note: beyond this point, use oldtup not otid to refer to old tuple.
    // otid may very well point at newtup->t_self, which we will overwrite
    // with the new tuple's location, so there's great risk of confusion if we
    // use otid anymore.
    checked_lockers = false;
    locker_remains = false;
    result = HeapTupleSatisfiesUpdate(oldtup, cid[0], buffer);
    // see below about the "no wait" case
    if (result === TM_Invisible) {
      UnlockReleaseBuffer(buffer);
      throw ereport(21, $c, 3513, 'heap_update')(errcode(325), errmsg("attempted to update invisible tuple"));
    } else if (result === TM_BeingModified && wait) {
      let xwait: TransactionId = 0;
      let infomask: number = 0;
      let can_continue: boolean = false;
      // XXX note that we don't consider the "no wait" case here.  This
      // isn't a problem currently because no caller uses that case, but it
      // should be fixed if such a caller is introduced.  It wasn't a
      // problem previously because this code would always wait, but now
      // that some tuple locks do not conflict with one of the lock modes we
      // use, it is possible that this case is interesting to handle
      // specially.
      //
      // This may cause failures with third-party code that calls
      // heap_update directly.
      // must copy state data before unlocking buffer
      xwait = HeapTupleHeaderGetRawXmax(oldtup.t_data);
      infomask = oldtup.t_data.t_infomask;
      // Now we have to do something about the existing locker.  If it's a
      // multi, sleep on it; we might be awakened before it is completely
      // gone (or even not sleep at all in some cases); we need to preserve
      // it as locker, unless it is gone completely.
      //
      // If it's not a multi, we need to check for sleeping conditions
      // before actually going to sleep.  If the update doesn't conflict
      // with the locks, we just continue without sleeping (but making sure
      // it is preserved).
      //
      // Before sleeping, we need to acquire tuple lock to establish our
      // priority for the tuple (see heap_lock_tuple).  LockTuple will
      // release us when we are next-in-line for the tuple.  Note we must
      // not acquire the tuple lock until we're sure we're going to sleep;
      // otherwise we're open for race conditions with other transactions
      // holding the tuple lock which sleep on us.
      //
      // If we are forced to "start over" below, we keep the tuple lock;
      // this arranges that we stay at the head of the line while rechecking
      // tuple state.
      if (infomask & HEAP_XMAX_IS_MULTI) {
        let update_xact: TransactionId = 0;
        const remain = [0];
        const current_is_member = [false];
        if (DoesMultiXactIdConflict(xwait, infomask, lockmode[0], current_is_member)) {
          LockBuffer(buffer, BUFFER_LOCK_UNLOCK);
          // Acquire the lock, if necessary (but skip it when we're
          // requesting a lock and already have one; avoids deadlock).
          if (!current_is_member[0]) {
            heap_acquire_tuplock(relation, oldtup.t_self, lockmode[0], LockWaitBlock, have_tuple_lock);
          }
          // wait for multixact
          MultiXactIdWait(xwait, mxact_status, infomask, relation, oldtup.t_self, XLTW_Update, remain);
          checked_lockers = true;
          locker_remains = remain[0] !== 0;
          LockBuffer(buffer, BUFFER_LOCK_EXCLUSIVE);
          // If xwait had just locked the tuple then some other xact
          // could update this tuple before we get to this point.  Check
          // for xmax change, and start over if so.
          if (xmax_infomask_changed(oldtup.t_data.t_infomask, infomask) || HeapTupleHeaderGetRawXmax(oldtup.t_data) !== xwait) {
            continue l2$again;
          }
        }
        // Note that the multixact may not be done by now.  It could have
        // surviving members; our own xact or other subxacts of this
        // backend, and also any other concurrent transaction that locked
        // the tuple with LockTupleKeyShare if we only got
        // LockTupleNoKeyExclusive.  If this is the case, we have to be
        // careful to mark the updated tuple with the surviving members in
        // Xmax.
        //
        // Note that there could have been another update in the
        // MultiXact. In that case, we need to check whether it committed
        // or aborted. If it aborted we are safe to update it again;
        // otherwise there is an update conflict, and we have to return
        // TableTuple{Deleted, Updated} below.
        //
        // In the LockTupleExclusive case, we still need to preserve the
        // surviving members: those would include the tuple locks we had
        // before this one, which are important to keep in case this
        // subxact aborts.
        if (!HEAP_XMAX_IS_LOCKED_ONLY(oldtup.t_data.t_infomask)) {
          update_xact = HeapTupleGetUpdateXid(oldtup.t_data);
        } else {
          update_xact = InvalidTransactionId;
        }
        if (update_xact === 0) {
          // no UPDATE in the MultiXact
          can_continue = true;
        } else {
          // There was another UPDATE.  Did it abort?
          //
          // Note: We check !TransactionIdDidCommit() instead of
          // TransactionIdDidAbort(), to treat crashed transactions as
          // aborted.  No TransactionIdIsInProgress() call is needed
          // here, because the MultiXactIdWait() call above already
          // waited for it to finish.
          if (!TransactionIdDidCommit(update_xact)) {
            can_continue = true;
          }
        }
      } else if (TransactionIdIsCurrentTransactionId(xwait)) {
        // The only locker is ourselves; we can avoid grabbing the tuple
        // lock here, but must preserve our locking information.
        checked_lockers = true;
        locker_remains = true;
        can_continue = true;
      } else if (HEAP_XMAX_IS_KEYSHR_LOCKED(infomask) && key_intact) {
        // If it's just a key-share locker, and we're not changing the key
        // columns, we don't need to wait for it to end; but we need to
        // preserve it as locker.
        checked_lockers = true;
        locker_remains = true;
        can_continue = true;
      } else {
        // Wait for regular transaction to end; but first, acquire tuple
        // lock.
        LockBuffer(buffer, BUFFER_LOCK_UNLOCK);
        heap_acquire_tuplock(relation, oldtup.t_self, lockmode[0], LockWaitBlock, have_tuple_lock);
        XactLockTableWait(xwait, relation, oldtup.t_self, XLTW_Update);
        checked_lockers = true;
        LockBuffer(buffer, BUFFER_LOCK_EXCLUSIVE);
        // xwait is done, but if xwait had just locked the tuple then some
        // other xact could update this tuple before we get to this point.
        // Check for xmax change, and start over if so.
        if (xmax_infomask_changed(oldtup.t_data.t_infomask, infomask) || xwait !== HeapTupleHeaderGetRawXmax(oldtup.t_data)) {
          continue l2$again;
        }
        // Otherwise check if it committed or aborted
        UpdateXmaxHintBits(oldtup.t_data, buffer, xwait);
        if (oldtup.t_data.t_infomask & HEAP_XMAX_INVALID) {
          can_continue = true;
        }
      }
      if (can_continue) {
        result = TM_Ok;
      } else if (!ItemPointerEquals(oldtup.t_self, oldtup.t_data.t_ctid)) {
        result = TM_Updated;
      } else {
        result = TM_Deleted;
      }
    }
    // Sanity check the result HeapTupleSatisfiesUpdate() and the logic above
    if (result !== TM_Ok) {
    }
    if (crosscheck !== null && result === TM_Ok) {
      // Perform additional check for transaction-snapshot mode RI updates
      if (!HeapTupleSatisfiesVisibility(oldtup, crosscheck, buffer)) {
        result = TM_Updated;
      }
    }
    if (result !== TM_Ok) {
      setPlain(tmfd.ctid, oldtup.t_data.t_ctid, 6);
      tmfd.xmax = HeapTupleHeaderGetUpdateXid(oldtup.t_data);
      if (result === TM_SelfModified) {
        tmfd.cmax = HeapTupleHeaderGetCmax(oldtup.t_data);
      } else {
        tmfd.cmax = InvalidCommandId;
      }
      UnlockReleaseBuffer(buffer);
      if (have_tuple_lock[0]) {
        UnlockTuple(relation, oldtup.t_self, tupleLockExtraInfo[lockmode[0]].hwlock);
      }
      if (vmbuffer[0] !== InvalidBuffer) {
        ReleaseBuffer(vmbuffer[0]);
      }
      update_indexes[0] = TU_None;
      bms_free(hot_attrs);
      bms_free(sum_attrs);
      bms_free(key_attrs);
      bms_free(id_attrs);
      bms_free(modified_attrs);
      bms_free(interesting_attrs);
      return result;
    }
    // If we didn't pin the visibility map page and the page has become all
    // visible while we were busy locking the buffer, or during some
    // subsequent window during which we had it unlocked, we'll have to unlock
    // and re-lock, to avoid holding the buffer lock across an I/O.  That's a
    // bit unfortunate, especially since we'll now have to recheck whether the
    // tuple has been locked or updated under us, but hopefully it won't
    // happen very often.
    if (vmbuffer[0] === InvalidBuffer && PageIsAllVisible(page)) {
      LockBuffer(buffer, BUFFER_LOCK_UNLOCK);
      visibilitymap_pin(relation, block, vmbuffer);
      LockBuffer(buffer, BUFFER_LOCK_EXCLUSIVE);
      continue l2$again;
    }
    // Fill in transaction status data
    // If the tuple we're updating is locked, we need to preserve the locking
    // info in the old tuple's Xmax.  Prepare a new Xmax value for this.
    compute_new_xmax_infomask(HeapTupleHeaderGetRawXmax(oldtup.t_data), oldtup.t_data.t_infomask, oldtup.t_data.t_infomask2, xid, lockmode[0], true, xmax_old_tuple, infomask_old_tuple, infomask2_old_tuple);
    // And also prepare an Xmax value for the new copy of the tuple.  If there
    // was no xmax previously, or there was one but all lockers are now gone,
    // then use InvalidTransactionId; otherwise, get the xmax from the old
    // tuple.  (In rare cases that might also be InvalidTransactionId and yet
    // not have the HEAP_XMAX_INVALID bit set; that's fine.)
    if ((oldtup.t_data.t_infomask & HEAP_XMAX_INVALID) !== 0 || HEAP_LOCKED_UPGRADED(oldtup.t_data.t_infomask) || checked_lockers && !locker_remains) {
      xmax_new_tuple = InvalidTransactionId;
    } else {
      xmax_new_tuple = HeapTupleHeaderGetRawXmax(oldtup.t_data);
    }
    if (xmax_new_tuple === 0) {
      infomask_new_tuple[0] = HEAP_XMAX_INVALID;
      infomask2_new_tuple[0] = 0;
    } else {
      // If we found a valid Xmax for the new tuple, then the infomask bits
      // to use on the new tuple depend on what was there on the old one.
      // Note that since we're doing an update, the only possibility is that
      // the lockers had FOR KEY SHARE lock.
      if (oldtup.t_data.t_infomask & HEAP_XMAX_IS_MULTI) {
        GetMultiXactIdHintBits(xmax_new_tuple, infomask_new_tuple, infomask2_new_tuple);
      } else {
        infomask_new_tuple[0] = HEAP_XMAX_KEYSHR_LOCK | HEAP_XMAX_LOCK_ONLY;
        infomask2_new_tuple[0] = 0;
      }
    }
    // Prepare the new tuple with the appropriate initial values of Xmin and
    // Xmax, as well as initial infomask bits as computed above.
    //
    // Don't need to unset HEAP_IS_DATUM, it's part of HEAP_XACT_MASK.
    newtup.t_data.t_infomask &= ~HEAP_XACT_MASK;
    newtup.t_data.t_infomask2 &= ~HEAP2_XACT_MASK;
    HeapTupleHeaderSetXmin(newtup.t_data, xid);
    HeapTupleHeaderSetCmin(newtup.t_data, cid[0]);
    newtup.t_data.t_infomask |= HEAP_UPDATED | infomask_new_tuple[0];
    newtup.t_data.t_infomask2 |= infomask2_new_tuple[0];
    HeapTupleHeaderSetXmax(newtup.t_data, xmax_new_tuple);
    // Replace cid with a combo CID if necessary.  Note that we already put
    // the plain cid into the new tuple.
    HeapTupleHeaderAdjustCmax(oldtup.t_data, cid, iscombo);
    // If the toaster needs to be activated, OR if the new tuple will not fit
    // on the same page as the old, then we need to release the content lock
    // (but not the pin!) on the old tuple's buffer while we are off doing
    // TOAST and/or table-file-extension work.  We must mark the old tuple to
    // show that it's locked, else other processes may try to update it
    // themselves.
    //
    // We need to invoke the toaster if there are already any out-of-line
    // toasted values present, or if the new tuple is over-threshold.
    if (relation.rd_rel.relkind !== RELKIND_RELATION && relation.rd_rel.relkind !== RELKIND_MATVIEW) {
      // toast table entries should never be recursively toasted
      need_toast = false;
    } else {
      need_toast = HeapTupleHasExternal(oldtup) || HeapTupleHasExternal(newtup) || newtup.t_len > TOAST_TUPLE_THRESHOLD;
    }
    pagefree = PageGetHeapFreeSpace(page);
    newtupsize = alignDown(newtup.t_len + 7, 8);
    if (need_toast || newtupsize > pagefree) {
      const xmax_lock_old_tuple = [0];
      const infomask_lock_old_tuple = [0];
      const infomask2_lock_old_tuple = [0];
      let cleared_all_frozen: boolean = false;
      // To prevent concurrent sessions from updating the tuple, we have to
      // temporarily mark it locked, while we release the page-level lock.
      //
      // To satisfy the rule that any xid potentially appearing in a buffer
      // written out to disk, we unfortunately have to WAL log this
      // temporary modification.  We can reuse xl_heap_lock for this
      // purpose.  If we crash/error before following through with the
      // actual update, xmax will be of an aborted transaction, allowing
      // other sessions to proceed.
      // Compute xmax / infomask appropriate for locking the tuple. This has
      // to be done separately from the combo that's going to be used for
      // updating, because the potentially created multixact would otherwise
      // be wrong.
      compute_new_xmax_infomask(HeapTupleHeaderGetRawXmax(oldtup.t_data), oldtup.t_data.t_infomask, oldtup.t_data.t_infomask2, xid, lockmode[0], false, xmax_lock_old_tuple, infomask_lock_old_tuple, infomask2_lock_old_tuple);
      if (PageIsAllVisible(page)) {
        LockBuffer(vmbuffer[0], BUFFER_LOCK_EXCLUSIVE);
        unlock_vmbuffer = true;
      }
      set_CritSectionCount((CritSectionCount + 1) >>> 0);
      // Clear obsolete visibility flags ...
      oldtup.t_data.t_infomask &= -56529;
      oldtup.t_data.t_infomask2 &= ~HEAP_KEYS_UPDATED;
      HeapTupleClearHotUpdated(oldtup);
      // ... and store info about transaction updating this tuple
      HeapTupleHeaderSetXmax(oldtup.t_data, xmax_lock_old_tuple[0]);
      oldtup.t_data.t_infomask |= infomask_lock_old_tuple[0];
      oldtup.t_data.t_infomask2 |= infomask2_lock_old_tuple[0];
      HeapTupleHeaderSetCmax(oldtup.t_data, cid[0], iscombo[0]);
      // temporarily make it look not-updated, but locked
      setPlain(oldtup.t_data.t_ctid, oldtup.t_self, 6);
      // Clear all-frozen bit on visibility map if needed. We could
      // immediately reset ALL_VISIBLE, but given that the WAL logging
      // overhead would be unchanged, that doesn't seem necessarily
      // worthwhile.
      if (PageIsAllVisible(page)) {
        // It's possible all-frozen was already clear
        if (visibilitymap_clear(relation, block, vmbuffer[0], VISIBILITYMAP_ALL_FROZEN)) {
          cleared_all_frozen = true;
        }
      }
      MarkBufferDirty(buffer);
      if (relation.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || relation.rd_createSubid === 0 && relation.rd_firstRelfilelocatorSubid === 0)) {
        let recptr: XLogRecPtr = 0;
        XLogBeginInsert();
        XLogRegisterBuffer(HEAP_LOCK_BLKREF_HEAP, buffer, REGBUF_STANDARD);
        const xlrec = xl_heap_lock.alloc();
        xlrec.offnum = ItemPointerGetOffsetNumber(oldtup.t_self);
        xlrec.xmax = xmax_lock_old_tuple[0];
        xlrec.infobits_set = compute_infobits(oldtup.t_data.t_infomask, oldtup.t_data.t_infomask2);
        xlrec.flags = (cleared_all_frozen ? XLH_LOCK_ALL_FROZEN_CLEARED : 0) & 0xff;
        XLogRegisterData(xlrec, SizeOfHeapLock);
        if (cleared_all_frozen) {
          XLogRegisterBuffer(HEAP_LOCK_BLKREF_VM, vmbuffer[0], 0);
        }
        recptr = XLogInsert(RM_HEAP_ID, XLOG_HEAP_LOCK);
        PageSetLSN(page, recptr);
        if (cleared_all_frozen) {
          PageSetLSN(BufferGetPage(vmbuffer[0]), recptr);
        }
      }
      set_CritSectionCount((CritSectionCount - 1) >>> 0);
      // release VM lock first, since it covers many heap blocks
      if (unlock_vmbuffer) {
        LockBuffer(vmbuffer[0], BUFFER_LOCK_UNLOCK);
      }
      unlock_vmbuffer = false;
      LockBuffer(buffer, BUFFER_LOCK_UNLOCK);
      // Let the toaster do its thing, if needed.
      //
      // Note: below this point, heaptup is the data we actually intend to
      // store into the relation; newtup is the caller's original untoasted
      // data.
      if (need_toast) {
        // If logical decoding is not needed, suppress it for the TOAST
        // tuples too. We never skip the FSM here.
        heaptup = heap_toast_insert_or_update(relation, newtup, oldtup, (walLogical ? 0 : HEAP_INSERT_NO_LOGICAL) >>> 0);
        newtupsize = alignDown(heaptup.t_len + 7, 8);
      } else {
        heaptup = newtup;
      }
      // Now, do we need a new page for the tuple, or not?  This is a bit
      // tricky since someone else could have added tuples to the page while
      // we weren't looking.  We have to recheck the available space after
      // reacquiring the buffer lock.  But don't bother to do that if the
      // former amount of free space is still not enough; it's unlikely
      // there's more free now than before.
      //
      // What's more, if we need to get a new page, we will need to acquire
      // buffer locks on both old and new pages.  To avoid deadlock against
      // some other backend trying to get the same two locks in the other
      // order, we must be consistent about the order we get the locks in.
      // We use the rule "lock the lower-numbered page of the relation
      // first".  To implement this, we must do RelationGetBufferForTuple
      // while not holding the lock on the old page, and we must rely on it
      // to get the locks on both pages in the correct order.
      //
      // Another consideration is that we need visibility map page pin(s) if
      // we will have to clear the all-visible flag on either page.  If we
      // call RelationGetBufferForTuple, we rely on it to acquire any such
      // pins; but if we don't, we have to handle that here.  Hence we need
      // a loop.
      for (;;) {
        if (newtupsize > pagefree) {
          // It doesn't fit, must use RelationGetBufferForTuple.
          newbuf = RelationGetBufferForTuple(relation, heaptup.t_len, buffer, 0, null, vmbuffer_new, vmbuffer, 0);
          // We're all done.
          break;
        }
        // Acquire VM page pin if needed and we don't have it.
        if (vmbuffer[0] === InvalidBuffer && PageIsAllVisible(page)) {
          visibilitymap_pin(relation, block, vmbuffer);
        }
        // Re-acquire the lock on the old tuple's page.
        LockBuffer(buffer, BUFFER_LOCK_EXCLUSIVE);
        // Re-check using the up-to-date free space
        pagefree = PageGetHeapFreeSpace(page);
        if (newtupsize > pagefree || vmbuffer[0] === InvalidBuffer && PageIsAllVisible(page)) {
          // Rats, it doesn't fit anymore, or somebody just now set the
          // all-visible flag.  We must now unlock and loop to avoid
          // deadlock.  Fortunately, this path should seldom be taken.
          LockBuffer(buffer, BUFFER_LOCK_UNLOCK);
        } else {
          // We're all done.
          newbuf = buffer;
          break;
        }
      }
    } else {
      // No TOAST work needed, and it'll fit on same page
      newbuf = buffer;
      heaptup = newtup;
    }
    newpage = BufferGetPage(newbuf);
    // We're about to do the actual update -- check for conflict first, to
    // avoid possibly having to roll back work we've just done.
    //
    // This is safe without a recheck as long as there is no possibility of
    // another process scanning the pages between this check and the update
    // being visible to the scan (i.e., exclusive buffer content lock(s) are
    // continuously held from this point until the tuple update is visible).
    //
    // For the new tuple the only check needed is at the relation level, but
    // since both tuples are in the same relation and the check for oldtup
    // will include checking the relation level, there is no benefit to a
    // separate check for the new tuple.
    CheckForSerializableConflictIn(relation, oldtup.t_self, BufferGetBlockNumber(buffer));
    // At this point newbuf and buffer are both pinned and locked, and newbuf
    // has enough space for the new tuple.  If they are the same buffer, only
    // one pin is held.
    if (newbuf === buffer) {
      // Since the new tuple is going into the same page, we might be able
      // to do a HOT update.  Check if any of the index columns have been
      // changed.
      if (!bms_overlap(modified_attrs, hot_attrs)) {
        use_hot_update = true;
        // If none of the columns that are used in hot-blocking indexes
        // were updated, we can apply HOT, but we do still need to check
        // if we need to update the summarizing indexes, and update those
        // indexes if the columns were updated, or we may fail to detect
        // e.g. value bound changes in BRIN minmax indexes.
        if (bms_overlap(modified_attrs, sum_attrs)) {
          summarized_update = true;
        }
      }
    } else {
      // Set a hint that the old page could use prune/defrag
      PageSetFull(page);
    }
    // Compute replica identity tuple before entering the critical section so
    // we don't PANIC upon a memory allocation failure.
    // ExtractReplicaIdentity() will return NULL if nothing needs to be
    // logged.  Pass old key required as true only if the replica identity key
    // columns are modified or it has external data.
    old_key_tuple = ExtractReplicaIdentity(relation, oldtup, bms_overlap(modified_attrs, id_attrs) || id_has_external[0], old_key_copied);
    clear_all_visible = PageIsAllVisible(page);
    clear_all_visible_new = newbuf !== buffer && PageIsAllVisible(newpage);
    // Clear PD_ALL_VISIBLE flags and reset visibility map bits for any heap
    // pages that were all-visible. If there are two heap pages, we may need
    // to clear VM bits for both.
    if (clear_all_visible && clear_all_visible_new && vmbuffer_new[0] === vmbuffer[0]) {
      // This is the more complicated case: both the new and old heap pages
      // are all-visible and both their VM bits are on the same page of the
      // VM, so we register a single VM buffer as HEAP_UPDATE_BLKREF_VM_NEW
      // in the WAL record. We must be careful to only lock and register one
      // buffer, even though we modify it twice -- once for each heap
      // block's VM bits.
      LockBuffer(vmbuffer_new[0], BUFFER_LOCK_EXCLUSIVE);
      unlock_vmbuffer_new = true;
      // We will not lock or attempt to modify old VM buffer
    } else {
      // In all the remaining cases, we will clear at most one heap block's
      // VM bits per VM page.
      const vmbuffers = [clear_all_visible ? vmbuffer[0] : InvalidBuffer, clear_all_visible_new ? vmbuffer_new[0] : InvalidBuffer];
      // When both pages need different VM pages cleared, acquire the VM
      // buffer locks in VM block order to avoid deadlocks between backends
      // updating tuples in opposite directions across VM pages.
      if (clear_all_visible && clear_all_visible_new && BufferGetBlockNumber(vmbuffers[0]) > BufferGetBlockNumber(vmbuffers[1])) {
        const swap: Buffer = vmbuffers[0];
        vmbuffers[0] = vmbuffers[1];
        vmbuffers[1] = swap;
      }
      if (BufferIsValid(vmbuffers[0])) {
        LockBuffer(vmbuffers[0], BUFFER_LOCK_EXCLUSIVE);
      }
      if (BufferIsValid(vmbuffers[1])) {
        LockBuffer(vmbuffers[1], BUFFER_LOCK_EXCLUSIVE);
      }
      if (clear_all_visible) {
        unlock_vmbuffer = true;
      }
      if (clear_all_visible_new) {
        unlock_vmbuffer_new = true;
      }
    }
    // NO EREPORT(ERROR) from here till changes are logged
    set_CritSectionCount((CritSectionCount + 1) >>> 0);
    // If this transaction commits, the old tuple will become DEAD sooner or
    // later.  Set flag that this page is a candidate for pruning once our xid
    // falls below the OldestXmin horizon.  If the transaction finally aborts,
    // the subsequent page pruning will be a no-op and the hint will be
    // cleared.
    //
    // We set the new page prunable as well. See heap_insert() for more on why
    // we do this when inserting tuples.
    if (PageHeaderData.of(page).pd_prune_xid === 0 || TransactionIdPrecedes(xid, PageHeaderData.of(page).pd_prune_xid)) {
      PageHeaderData.of(page).pd_prune_xid = xid;
    }
    if (newbuf !== buffer) {
      if (PageHeaderData.of(newpage).pd_prune_xid === 0 || TransactionIdPrecedes(xid, PageHeaderData.of(newpage).pd_prune_xid)) {
        PageHeaderData.of(newpage).pd_prune_xid = xid;
      }
    }
    if (use_hot_update) {
      // Mark the old tuple as HOT-updated
      HeapTupleSetHotUpdated(oldtup);
      // And mark the new tuple as heap-only
      HeapTupleSetHeapOnly(heaptup);
      // Mark the caller's copy too, in case different from heaptup
      HeapTupleSetHeapOnly(newtup);
    } else {
      // Make sure tuples are correctly marked as not-HOT
      HeapTupleClearHotUpdated(oldtup);
      HeapTupleClearHeapOnly(heaptup);
      HeapTupleClearHeapOnly(newtup);
    }
    RelationPutHeapTuple(relation, newbuf, heaptup, false); // insert new tuple
    // Clear obsolete visibility flags, possibly set by ourselves above...
    oldtup.t_data.t_infomask &= -56529;
    oldtup.t_data.t_infomask2 &= ~HEAP_KEYS_UPDATED;
    // ... and store info about transaction updating this tuple
    HeapTupleHeaderSetXmax(oldtup.t_data, xmax_old_tuple[0]);
    oldtup.t_data.t_infomask |= infomask_old_tuple[0];
    oldtup.t_data.t_infomask2 |= infomask2_old_tuple[0];
    HeapTupleHeaderSetCmax(oldtup.t_data, cid[0], iscombo[0]);
    // record address of new tuple in t_ctid of old one
    setPlain(oldtup.t_data.t_ctid, heaptup.t_self, 6);
    // Clear PD_ALL_VISIBLE flags and reset all visibilitymap bits. In all
    // cases, it's possible that PD_ALL_VISIBLE was set but the corresponding
    // visibility map bits were already clear.
    if (clear_all_visible) {
      if (visibilitymap_clear(relation, block, vmbuffer[0], VISIBILITYMAP_VALID_BITS)) {
        // When old and new heap blocks' VM bits are on the same VM page,
        // that page is registered in the WAL record only once. If both
        // heap pages were PD_ALL_VISIBLE and either VM bit needs
        // clearing, we register the VM buffer as
        // HEAP_UPDATE_BLKREF_VM_NEW.
        if (clear_all_visible_new && vmbuffer[0] === vmbuffer_new[0]) {
          vmbuffer_new_modified = true;
        } else {
          vmbuffer_modified = true;
        }
      }
      PageClearAllVisible(page);
    }
    if (clear_all_visible_new) {
      // If both heap blocks' VM bits are on the same VM buffer, this will
      // clear the new heap block's VM bits from the shared vmbuffer.
      if (visibilitymap_clear(relation, BufferGetBlockNumber(newbuf), vmbuffer_new[0], VISIBILITYMAP_VALID_BITS)) {
        vmbuffer_new_modified = true;
      }
      PageClearAllVisible(newpage);
    }
    if (newbuf !== buffer) {
      MarkBufferDirty(newbuf);
    }
    MarkBufferDirty(buffer);
    // XLOG stuff
    if (relation.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || relation.rd_createSubid === 0 && relation.rd_firstRelfilelocatorSubid === 0)) {
      let recptr: XLogRecPtr = 0;
      // For logical decoding we need combo CIDs to properly decode the
      // catalog.
      if ((wal_level >= WAL_LEVEL_LOGICAL || XLogLogicalInfo) && (relation.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || relation.rd_createSubid === 0 && relation.rd_firstRelfilelocatorSubid === 0)) && (IsCatalogRelation(relation) || (relation.rd_options !== null && (relation.rd_rel.relkind === 114 /* 'r' */ || relation.rd_rel.relkind === 109 /* 'm' */) ? +StdRdOptions.of(relation.rd_options).user_catalog_table : 0) !== 0)) {
        log_heap_new_cid(relation, oldtup);
        log_heap_new_cid(relation, heaptup);
      }
      recptr = log_heap_update(relation, buffer, vmbuffer_modified ? vmbuffer[0] : InvalidBuffer, newbuf, vmbuffer_new_modified ? vmbuffer_new[0] : InvalidBuffer, oldtup, heaptup, old_key_tuple, clear_all_visible, clear_all_visible_new, walLogical);
      if (newbuf !== buffer) {
        PageSetLSN(newpage, recptr);
      }
      PageSetLSN(page, recptr);
      if (vmbuffer_modified) {
        PageSetLSN(BufferGetPage(vmbuffer[0]), recptr);
      }
      if (vmbuffer_new_modified) {
        PageSetLSN(BufferGetPage(vmbuffer_new[0]), recptr);
      }
    }
    set_CritSectionCount((CritSectionCount - 1) >>> 0);
    if (unlock_vmbuffer) {
      LockBuffer(vmbuffer[0], BUFFER_LOCK_UNLOCK);
    }
    if (unlock_vmbuffer_new) {
      LockBuffer(vmbuffer_new[0], BUFFER_LOCK_UNLOCK);
    }
    if (newbuf !== buffer) {
      LockBuffer(newbuf, BUFFER_LOCK_UNLOCK);
    }
    LockBuffer(buffer, BUFFER_LOCK_UNLOCK);
    // Mark old tuple for invalidation from system caches at next command
    // boundary, and mark the new tuple for invalidation in case we abort. We
    // have to do this before releasing the buffer because oldtup is in the
    // buffer.  (heaptup is all in local memory, but it's necessary to process
    // both tuple versions in one call to inval.c so we can avoid redundant
    // sinval messages.)
    CacheInvalidateHeapTuple(relation, oldtup, heaptup);
    // Now we can release the buffer(s)
    if (newbuf !== buffer) {
      ReleaseBuffer(newbuf);
    }
    ReleaseBuffer(buffer);
    if (BufferIsValid(vmbuffer_new[0])) {
      ReleaseBuffer(vmbuffer_new[0]);
    }
    if (BufferIsValid(vmbuffer[0])) {
      ReleaseBuffer(vmbuffer[0]);
    }
    // Release the lmgr tuple lock, if we had it.
    if (have_tuple_lock[0]) {
      UnlockTuple(relation, oldtup.t_self, tupleLockExtraInfo[lockmode[0]].hwlock);
    }
    pgstat_count_heap_update(relation, use_hot_update, newbuf !== buffer);
    // If heaptup is a private copy, release it.  Don't forget to copy t_self
    // back to the caller's image, too.
    if (heaptup !== newtup) {
      setPlain(newtup.t_self, heaptup.t_self, 6);
      heap_freetuple(heaptup);
    }
    // If it is a HOT update, the update may still need to update summarized
    // indexes, lest we fail to update those summaries and get incorrect
    // results (for example, minmax bounds of the block may change with this
    // update).
    if (use_hot_update) {
      if (summarized_update) {
        update_indexes[0] = TU_Summarizing;
      } else {
        update_indexes[0] = TU_None;
      }
    } else {
      update_indexes[0] = TU_All;
    }
    if (old_key_tuple !== null && old_key_copied[0]) {
      heap_freetuple(old_key_tuple);
    }
    bms_free(hot_attrs);
    bms_free(sum_attrs);
    bms_free(key_attrs);
    bms_free(id_attrs);
    bms_free(modified_attrs);
    bms_free(interesting_attrs);
    return TM_Ok;
  }
}

/**
 * Check if the specified attribute's values are the same.  Subroutine for
 * HeapDetermineColumnsInfo.
 */
export function heap_attr_equals(tupdesc: TupleDescData, attrnum: number, value1: Datum, value2: Datum, isnull1: boolean, isnull2: boolean): boolean {
  // If one value is NULL and other is not, then they are certainly not
  // equal
  if (isnull1 !== isnull2) {
    return false;
  }
  // If both are NULL, they can be considered equal.
  if (isnull1) {
    return true;
  }
  // We do simple binary comparison of the two datums.  This may be overly
  // strict because there can be multiple binary representations for the
  // same logical value.  But we should be OK as long as there are no false
  // positives.  Using a type-specific equality operator is messy because
  // there could be multiple notions of equality in different operator
  // classes; furthermore, we cannot safely invoke user-defined functions
  // while holding exclusive buffer lock.
  if (attrnum <= 0) {
    // The only allowed system columns are OIDs, so do this
    return DatumGetObjectId(value1) === DatumGetObjectId(value2);
  } else {
    let att: CompactAttribute = null;
    att = TupleDescCompactAttr(tupdesc, attrnum - 1);
    return datumIsEqual(value1, value2, att.attbyval, att.attlen);
  }
}

/**
 * Check which columns are being updated.
 *
 * Given an updated tuple, determine (and return into the output bitmapset),
 * from those listed as interesting, the set of columns that changed.
 *
 * has_external indicates if any of the unmodified attributes (from those
 * listed as interesting) of the old tuple is a member of external_cols and is
 * stored externally.
 */
export function HeapDetermineColumnsInfo(relation: RelationData, interesting_cols: Bitmapset, external_cols: Bitmapset, oldtup: HeapTupleData, newtup: HeapTupleData, has_external: Arr<boolean>): Bitmapset {
  let attidx: number = 0;
  let modified: Bitmapset = null;
  const tupdesc: TupleDescData = relation.rd_att;
  attidx = -1;
  while ((attidx = bms_next_member(interesting_cols, attidx)) >= 0) {
    // attidx is zero-based, attrnum is the normal attribute number
    const attrnum: AttrNumber = toInt16(attidx + FirstLowInvalidHeapAttributeNumber);
    let value1: Datum = 0;
    let value2: Datum = 0;
    const isnull1 = [false];
    const isnull2 = [false];
    // If it's a whole-tuple reference, say "not equal".  It's not really
    // worth supporting this case, since it could only succeed after a
    // no-op update, which is hardly a case worth optimizing for.
    if (attrnum === 0) {
      modified = bms_add_member(modified, attidx);
      continue;
    }
    // Likewise, automatically say "not equal" for any system attribute
    // other than tableOID; we cannot expect these to be consistent in a
    // HOT chain, or even to be set correctly yet in the new tuple.
    if (attrnum < 0) {
      if (attrnum !== TableOidAttributeNumber) {
        modified = bms_add_member(modified, attidx);
        continue;
      }
    }
    // Extract the corresponding values.  XXX this is pretty inefficient
    // if there are many indexed columns.  Should we do a single
    // heap_deform_tuple call on each tuple, instead?  But that doesn't
    // work for system columns ...
    value1 = heap_getattr(oldtup, attrnum, tupdesc, isnull1);
    value2 = heap_getattr(newtup, attrnum, tupdesc, isnull2);
    if (!heap_attr_equals(tupdesc, attrnum, value1, value2, isnull1[0], isnull2[0])) {
      modified = bms_add_member(modified, attidx);
      continue;
    }
    // No need to check attributes that can't be stored externally. Note
    // that system attributes can't be stored externally.
    if (attrnum < 0 || isnull1[0] || TupleDescCompactAttr(tupdesc, attrnum - 1).attlen !== -1) {
      continue;
    }
    // Check if the old tuple's attribute is stored externally and is a
    // member of external_cols.
    if (VARATT_IS_EXTERNAL(DatumGetPointer(value1)) && bms_is_member(attidx, external_cols)) {
      has_external[0] = true;
    }
  }
  return modified;
}

/**
 * simple_heap_update - replace a tuple
 *
 * This routine may be used to update a tuple when concurrent updates of
 * the target tuple are not expected (for example, because we have a lock
 * on the relation associated with the tuple).  Any failure is reported
 * via ereport().
 */
export function simple_heap_update(relation: RelationData, otid: ItemPointerData, tup: HeapTupleData, update_indexes: Arr<TU_UpdateIndexes>): void {
  let result: TM_Result = 0;
  const lockmode = [0];
  const tmfd = new TM_FailureData();
  result = heap_update(relation, otid, tup, GetCurrentCommandId(true), 0, null, true, tmfd, lockmode, update_indexes);
  // wait for commit
  switch (result) {
    case TM_SelfModified:
      // Tuple was already updated in current command?
      throw elog(21, $c, 4676, 'simple_heap_update')("tuple already updated by self");
      break;
    case TM_Ok:
      // done successfully
      break;
    case TM_Updated:
      throw elog(21, $c, 4684, 'simple_heap_update')("tuple concurrently updated");
      break;
    case TM_Deleted:
      throw elog(21, $c, 4688, 'simple_heap_update')("tuple concurrently deleted");
      break;
    default:
      throw elog(21, $c, 4692, 'simple_heap_update')("unrecognized heap_update status: %u", result);
      break;
  }
}

/** Return the MultiXactStatus corresponding to the given tuple lock mode. */
export function get_mxact_status_for_lock(mode: LockTupleMode, is_update: boolean): MultiXactStatus {
  let retval: number = 0;
  if (is_update) {
    retval = tupleLockExtraInfo[mode].updstatus;
  } else {
    retval = tupleLockExtraInfo[mode].lockstatus;
  }
  if (retval === -1) {
    throw elog(21, $c, 4712, 'get_mxact_status_for_lock')("invalid lock tuple mode %d/%s", mode, is_update ? $("true") : $("false"));
  }
  return retval >>> 0;
}

/**
 * heap_lock_tuple - lock a tuple in shared or exclusive mode
 *
 * Note that this acquires a buffer pin, which the caller must release.
 *
 * Input parameters:
 * relation: relation containing tuple (caller must hold suitable lock)
 * cid: current command ID (used for visibility test, and stored into
 *   tuple's cmax if lock is successful)
 * mode: indicates if shared or exclusive tuple lock is desired
 * wait_policy: what to do if tuple lock is not available
 * follow_updates: if true, follow the update chain to also lock descendant
 *   tuples.
 *
 * Output parameters:
 * *tuple: all fields filled in
 * *buffer: set to buffer holding tuple (pinned but not locked at exit)
 * *tmfd: filled in failure cases (see below)
 *
 * Function results are the same as the ones for table_tuple_lock().
 *
 * In the failure cases other than TM_Invisible, the routine fills
 * *tmfd with the tuple's t_ctid, t_xmax (resolving a possible MultiXact,
 * if necessary), and t_cmax (the last only for TM_SelfModified,
 * since we cannot obtain cmax from a combo CID generated by another
 * transaction).
 * See comments for struct TM_FailureData for additional info.
 *
 * See README.tuplock for a thorough explanation of this mechanism.
 */
export function heap_lock_tuple(relation: RelationData, tuple: HeapTupleData, cid: CommandId, mode: LockTupleMode, wait_policy: LockWaitPolicy, follow_updates: boolean, buffer: Arr<Buffer>, tmfd: TM_FailureData): TM_Result {
  let result: TM_Result = 0;
  let tid: ItemPointerData = null;
  let lp: ItemIdData = null;
  let page: Ptr = null;
  let vmbuffer = [0];
  let unlock_vmbuffer: boolean = false;
  let block: BlockNumber = 0;
  let xid = [0];
  let xmax: TransactionId = 0;
  let old_infomask: number = 0;
  let new_infomask = [0];
  let new_infomask2 = [0];
  let first_time: boolean = false;
  let skip_tuple_lock: boolean = false;
  let have_tuple_lock = [false];
  let cleared_all_frozen: boolean = false;
  tid = tuple.t_self;
  vmbuffer[0] = InvalidBuffer;
  unlock_vmbuffer = false;
  first_time = true;
  skip_tuple_lock = false;
  have_tuple_lock[0] = false;
  cleared_all_frozen = false;
  buffer[0] = ReadBuffer(relation, ItemPointerGetBlockNumber(tid));
  block = ItemPointerGetBlockNumber(tid);
  page = BufferGetPage(buffer[0]);
  // Before locking the buffer, pin the visibility map page if it appears to
  // be necessary.  Since we haven't got the lock yet, someone else might be
  // in the middle of changing this, so we'll need to recheck after we have
  // the lock.
  if (PageIsAllVisible(page)) {
    visibilitymap_pin(relation, block, vmbuffer);
  }
  LockBuffer(buffer[0], BUFFER_LOCK_EXCLUSIVE);
  lp = PageGetItemId(page, ItemPointerGetOffsetNumber(tid));
  tuple.t_data = HeapTupleHeaderData.of(PageGetItem(page, lp));
  tuple.t_len = lp.lp_len;
  tuple.t_tableOid = relation.rd_id;
  out_unlocked: {
    l3$again: for (;;) {
      out_locked: {
        failed: {
          result = HeapTupleSatisfiesUpdate(tuple, cid, buffer[0]);
          if (result === TM_Invisible) {
            // This is possible, but only when locking a tuple for ON CONFLICT DO
            // SELECT/UPDATE.  We return this value here rather than throwing an
            // error in order to give that case the opportunity to throw a more
            // specific error.
            result = TM_Invisible;
            break out_locked;
          } else if (result === TM_BeingModified || result === TM_Updated || result === TM_Deleted) {
            let xwait: TransactionId = 0;
            let infomask: number = 0;
            let infomask2: number = 0;
            let require_sleep: boolean = false;
            // must copy state data before unlocking buffer
            xwait = HeapTupleHeaderGetRawXmax(tuple.t_data);
            infomask = tuple.t_data.t_infomask;
            infomask2 = tuple.t_data.t_infomask2;
            const t_ctid = ItemPointerData.alloc();
            ItemPointerCopy(tuple.t_data.t_ctid, t_ctid);
            LockBuffer(buffer[0], BUFFER_LOCK_UNLOCK);
            // If any subtransaction of the current top transaction already holds
            // a lock as strong as or stronger than what we're requesting, we
            // effectively hold the desired lock already.  We *must* succeed
            // without trying to take the tuple lock, else we will deadlock
            // against anyone wanting to acquire a stronger lock.
            //
            // Note we only do this the first time we loop on the HTSU result;
            // there is no point in testing in subsequent passes, because
            // evidently our own transaction cannot have acquired a new lock after
            // the first time we checked.
            if (first_time) {
              first_time = false;
              if (infomask & HEAP_XMAX_IS_MULTI) {
                let i: number = 0;
                let nmembers: number = 0;
                const members = [null] as Arr<MultiXactMember>;
                // We don't need to allow old multixacts here; if that had
                // been the case, HeapTupleSatisfiesUpdate would have returned
                // MayBeUpdated and we wouldn't be here.
                nmembers = GetMultiXactIdMembers(xwait, members, false, HEAP_XMAX_IS_LOCKED_ONLY(infomask));
                for (i = 0; i < nmembers; i++) {
                  // only consider members of our own transaction
                  if (!TransactionIdIsCurrentTransactionId(MultiXactMember.at(members[0], i).xid)) {
                    continue;
                  }
                  if (MultiXactStatusLock[MultiXactMember.at(members[0], i).status] >>> 0 >= mode) {
                    pfree(members[0]);
                    result = TM_Ok;
                    break out_unlocked;
                  } else {
                    // Disable acquisition of the heavyweight tuple lock.
                    // Otherwise, when promoting a weaker lock, we might
                    // deadlock with another locker that has acquired the
                    // heavyweight tuple lock and is waiting for our
                    // transaction to finish.
                    //
                    // Note that in this case we still need to wait for
                    // the multixact if required, to avoid acquiring
                    // conflicting locks.
                    skip_tuple_lock = true;
                  }
                }
                if (members[0]) {
                  pfree(members[0]);
                }
              } else if (TransactionIdIsCurrentTransactionId(xwait)) {
                switch (mode) {
                  case LockTupleKeyShare:
                    result = TM_Ok;
                    break out_unlocked;
                  case LockTupleShare:
                    if (HEAP_XMAX_IS_SHR_LOCKED(infomask) || HEAP_XMAX_IS_EXCL_LOCKED(infomask)) {
                      result = TM_Ok;
                      break out_unlocked;
                    }
                    break;
                  case LockTupleNoKeyExclusive:
                    if (HEAP_XMAX_IS_EXCL_LOCKED(infomask)) {
                      result = TM_Ok;
                      break out_unlocked;
                    }
                    break;
                  case LockTupleExclusive:
                    if (HEAP_XMAX_IS_EXCL_LOCKED(infomask) && (infomask2 & HEAP_KEYS_UPDATED) !== 0) {
                      result = TM_Ok;
                      break out_unlocked;
                    }
                    break;
                }
              }
            }
            // Initially assume that we will have to wait for the locking
            // transaction(s) to finish.  We check various cases below in which
            // this can be turned off.
            require_sleep = true;
            if (mode === LockTupleKeyShare) {
              // If we're requesting KeyShare, and there's no update present, we
              // don't need to wait.  Even if there is an update, we can still
              // continue if the key hasn't been modified.
              //
              // However, if there are updates, we need to walk the update chain
              // to mark future versions of the row as locked, too.  That way,
              // if somebody deletes that future version, we're protected
              // against the key going away.  This locking of future versions
              // could block momentarily, if a concurrent transaction is
              // deleting a key; or it could return a value to the effect that
              // the transaction deleting the key has already committed.  So we
              // do this before re-locking the buffer; otherwise this would be
              // prone to deadlocks.
              //
              // Note that the TID we're locking was grabbed before we unlocked
              // the buffer.  For it to change while we're not looking, the
              // other properties we're testing for below after re-locking the
              // buffer would also change, in which case we would restart this
              // loop above.
              if ((infomask2 & HEAP_KEYS_UPDATED) === 0) {
                let updated: boolean = false;
                updated = !HEAP_XMAX_IS_LOCKED_ONLY(infomask);
                // If there are updates, follow the update chain; bail out if
                // that cannot be done.
                if (follow_updates && updated && !ItemPointerEquals(tuple.t_self, t_ctid)) {
                  let res: TM_Result = 0;
                  res = heap_lock_updated_tuple(relation, infomask, xwait, t_ctid, GetCurrentTransactionId(), mode);
                  if (res !== TM_Ok) {
                    result = res;
                    // recovery code expects to have buffer lock held
                    LockBuffer(buffer[0], BUFFER_LOCK_EXCLUSIVE);
                    break failed;
                  }
                }
                LockBuffer(buffer[0], BUFFER_LOCK_EXCLUSIVE);
                // Make sure it's still an appropriate lock, else start over.
                // Also, if it wasn't updated before we released the lock, but
                // is updated now, we start over too; the reason is that we
                // now need to follow the update chain to lock the new
                // versions.
                if (!HeapTupleHeaderIsOnlyLocked(tuple.t_data) && ((tuple.t_data.t_infomask2 & HEAP_KEYS_UPDATED) !== 0 || !updated)) {
                  continue l3$again;
                }
                // Things look okay, so we can skip sleeping
                require_sleep = false;
                // Note we allow Xmax to change here; other updaters/lockers
                // could have modified it before we grabbed the buffer lock.
                // However, this is not a problem, because with the recheck we
                // just did we ensure that they still don't conflict with the
                // lock we want.
              }
            } else if (mode === LockTupleShare) {
              // If we're requesting Share, we can similarly avoid sleeping if
              // there's no update and no exclusive lock present.
              if (HEAP_XMAX_IS_LOCKED_ONLY(infomask) && !HEAP_XMAX_IS_EXCL_LOCKED(infomask)) {
                LockBuffer(buffer[0], BUFFER_LOCK_EXCLUSIVE);
                // Make sure it's still an appropriate lock, else start over.
                // See above about allowing xmax to change.
                if (!HEAP_XMAX_IS_LOCKED_ONLY(tuple.t_data.t_infomask) || HEAP_XMAX_IS_EXCL_LOCKED(tuple.t_data.t_infomask)) {
                  continue l3$again;
                }
                require_sleep = false;
              }
            } else if (mode === LockTupleNoKeyExclusive) {
              // If we're requesting NoKeyExclusive, we might also be able to
              // avoid sleeping; just ensure that there no conflicting lock
              // already acquired.
              if (infomask & HEAP_XMAX_IS_MULTI) {
                if (!DoesMultiXactIdConflict(xwait, infomask, mode, null)) {
                  // No conflict, but if the xmax changed under us in the
                  // meantime, start over.
                  LockBuffer(buffer[0], BUFFER_LOCK_EXCLUSIVE);
                  if (xmax_infomask_changed(tuple.t_data.t_infomask, infomask) || HeapTupleHeaderGetRawXmax(tuple.t_data) !== xwait) {
                    continue l3$again;
                  }
                  // otherwise, we're good
                  require_sleep = false;
                }
              } else if (HEAP_XMAX_IS_KEYSHR_LOCKED(infomask)) {
                LockBuffer(buffer[0], BUFFER_LOCK_EXCLUSIVE);
                // if the xmax changed in the meantime, start over
                if (xmax_infomask_changed(tuple.t_data.t_infomask, infomask) || HeapTupleHeaderGetRawXmax(tuple.t_data) !== xwait) {
                  continue l3$again;
                }
                // otherwise, we're good
                require_sleep = false;
              }
            }
            // As a check independent from those above, we can also avoid sleeping
            // if the current transaction is the sole locker of the tuple.  Note
            // that the strength of the lock already held is irrelevant; this is
            // not about recording the lock in Xmax (which will be done regardless
            // of this optimization, below).  Also, note that the cases where we
            // hold a lock stronger than we are requesting are already handled
            // above by not doing anything.
            //
            // Note we only deal with the non-multixact case here; MultiXactIdWait
            // is well equipped to deal with this situation on its own.
            if (require_sleep && (infomask & HEAP_XMAX_IS_MULTI) === 0 && TransactionIdIsCurrentTransactionId(xwait)) {
              // ... but if the xmax changed in the meantime, start over
              LockBuffer(buffer[0], BUFFER_LOCK_EXCLUSIVE);
              if (xmax_infomask_changed(tuple.t_data.t_infomask, infomask) || HeapTupleHeaderGetRawXmax(tuple.t_data) !== xwait) {
                continue l3$again;
              }
              require_sleep = false;
            }
            // Time to sleep on the other transaction/multixact, if necessary.
            //
            // If the other transaction is an update/delete that's already
            // committed, then sleeping cannot possibly do any good: if we're
            // required to sleep, get out to raise an error instead.
            //
            // By here, we either have already acquired the buffer exclusive lock,
            // or we must wait for the locking transaction or multixact; so below
            // we ensure that we grab buffer lock after the sleep.
            if (require_sleep && (result === TM_Updated || result === TM_Deleted)) {
              LockBuffer(buffer[0], BUFFER_LOCK_EXCLUSIVE);
              break failed;
            } else if (require_sleep) {
              // Acquire tuple lock to establish our priority for the tuple, or
              // die trying.  LockTuple will release us when we are next-in-line
              // for the tuple.  We must do this even if we are share-locking,
              // but not if we already have a weaker lock on the tuple.
              //
              // If we are forced to "start over" below, we keep the tuple lock;
              // this arranges that we stay at the head of the line while
              // rechecking tuple state.
              if (!skip_tuple_lock && !heap_acquire_tuplock(relation, tid, mode, wait_policy, have_tuple_lock)) {
                // This can only happen if wait_policy is Skip and the lock
                // couldn't be obtained.
                result = TM_WouldBlock;
                // recovery code expects to have buffer lock held
                LockBuffer(buffer[0], BUFFER_LOCK_EXCLUSIVE);
                break failed;
              }
              if (infomask & HEAP_XMAX_IS_MULTI) {
                const status: MultiXactStatus = get_mxact_status_for_lock(mode, false);
                // We only ever lock tuples, never update them
                if (status >= MultiXactStatusNoKeyUpdate) {
                  throw elog(21, $c, 5142, 'heap_lock_tuple')("invalid lock mode in heap_lock_tuple");
                }
                // wait for multixact to end, or die trying
                switch (wait_policy) {
                  case LockWaitBlock:
                    MultiXactIdWait(xwait, status, infomask, relation, tuple.t_self, XLTW_Lock, null);
                    break;
                  case LockWaitSkip:
                    if (!ConditionalMultiXactIdWait(xwait, status, infomask, relation, null, false)) {
                      result = TM_WouldBlock;
                      // recovery code expects to have buffer lock held
                      LockBuffer(buffer[0], BUFFER_LOCK_EXCLUSIVE);
                      break failed;
                    }
                    break;
                  case LockWaitError:
                    if (!ConditionalMultiXactIdWait(xwait, status, infomask, relation, null, log_lock_failures)) {
                      throw ereport(21, $c, 5166, 'heap_lock_tuple')(errcode(50463045), errmsg("could not obtain lock on row in relation \"%s\"", relation.rd_rel.relname.data));
                    }
                    break;
                }
                // Of course, the multixact might not be done here: if we're
                // requesting a light lock mode, other transactions with light
                // locks could still be alive, as well as locks owned by our
                // own xact or other subxacts of this backend.  We need to
                // preserve the surviving MultiXact members.  Note that it
                // isn't absolutely necessary in the latter case, but doing so
                // is simpler.
              } else {
                // wait for regular transaction to end, or die trying
                switch (wait_policy) {
                  case LockWaitBlock:
                    XactLockTableWait(xwait, relation, tuple.t_self, XLTW_Lock);
                    break;
                  case LockWaitSkip:
                    if (!ConditionalXactLockTableWait(xwait, false)) {
                      result = TM_WouldBlock;
                      // recovery code expects to have buffer lock held
                      LockBuffer(buffer[0], BUFFER_LOCK_EXCLUSIVE);
                      break failed;
                    }
                    break;
                  case LockWaitError:
                    if (!ConditionalXactLockTableWait(xwait, log_lock_failures)) {
                      throw ereport(21, $c, 5204, 'heap_lock_tuple')(errcode(50463045), errmsg("could not obtain lock on row in relation \"%s\"", relation.rd_rel.relname.data));
                    }
                    break;
                }
              }
              // if there are updates, follow the update chain
              if (follow_updates && !HEAP_XMAX_IS_LOCKED_ONLY(infomask) && !ItemPointerEquals(tuple.t_self, t_ctid)) {
                let res: TM_Result = 0;
                res = heap_lock_updated_tuple(relation, infomask, xwait, t_ctid, GetCurrentTransactionId(), mode);
                if (res !== TM_Ok) {
                  result = res;
                  // recovery code expects to have buffer lock held
                  LockBuffer(buffer[0], BUFFER_LOCK_EXCLUSIVE);
                  break failed;
                }
              }
              LockBuffer(buffer[0], BUFFER_LOCK_EXCLUSIVE);
              // xwait is done, but if xwait had just locked the tuple then some
              // other xact could update this tuple before we get to this point.
              // Check for xmax change, and start over if so.
              if (xmax_infomask_changed(tuple.t_data.t_infomask, infomask) || HeapTupleHeaderGetRawXmax(tuple.t_data) !== xwait) {
                continue l3$again;
              }
              if ((infomask & HEAP_XMAX_IS_MULTI) === 0) {
                // Otherwise check if it committed or aborted.  Note we cannot
                // be here if the tuple was only locked by somebody who didn't
                // conflict with us; that would have been handled above.  So
                // that transaction must necessarily be gone by now.  But
                // don't check for this in the multixact case, because some
                // locker transactions might still be running.
                UpdateXmaxHintBits(tuple.t_data, buffer[0], xwait);
              }
            }
            // By here, we're certain that we hold buffer exclusive lock again
            // We may lock if previous xmax aborted, or if it committed but only
            // locked the tuple without updating it; or if we didn't have to wait
            // at all for whatever reason.
            if (!require_sleep || (tuple.t_data.t_infomask & HEAP_XMAX_INVALID) !== 0 || HEAP_XMAX_IS_LOCKED_ONLY(tuple.t_data.t_infomask) || HeapTupleHeaderIsOnlyLocked(tuple.t_data)) {
              result = TM_Ok;
            } else if (!ItemPointerEquals(tuple.t_self, tuple.t_data.t_ctid)) {
              result = TM_Updated;
            } else {
              result = TM_Deleted;
            }
          }
        }
        if (result !== TM_Ok) {
          // When locking a tuple under LockWaitSkip semantics and we fail with
          // TM_WouldBlock above, it's possible for concurrent transactions to
          // release the lock and set HEAP_XMAX_INVALID in the meantime.  So
          // this assert is slightly different from the equivalent one in
          // heap_delete and heap_update.
          setPlain(tmfd.ctid, tuple.t_data.t_ctid, 6);
          tmfd.xmax = HeapTupleHeaderGetUpdateXid(tuple.t_data);
          if (result === TM_SelfModified) {
            tmfd.cmax = HeapTupleHeaderGetCmax(tuple.t_data);
          } else {
            tmfd.cmax = InvalidCommandId;
          }
          break out_locked;
        }
        // If we didn't pin the visibility map page and the page has become all
        // visible while we were busy locking the buffer, or during some
        // subsequent window during which we had it unlocked, we'll have to unlock
        // and re-lock, to avoid holding the buffer lock across I/O.  That's a bit
        // unfortunate, especially since we'll now have to recheck whether the
        // tuple has been locked or updated under us, but hopefully it won't
        // happen very often.
        if (vmbuffer[0] === InvalidBuffer && PageIsAllVisible(page)) {
          LockBuffer(buffer[0], BUFFER_LOCK_UNLOCK);
          visibilitymap_pin(relation, block, vmbuffer);
          LockBuffer(buffer[0], BUFFER_LOCK_EXCLUSIVE);
          continue l3$again;
        }
        xmax = HeapTupleHeaderGetRawXmax(tuple.t_data);
        old_infomask = tuple.t_data.t_infomask;
        // If this is the first possibly-multixact-able operation in the current
        // transaction, set my per-backend OldestMemberMXactId setting. We can be
        // certain that the transaction will never become a member of any older
        // MultiXactIds than that.  (We have to do this even if we end up just
        // using our own TransactionId below, since some other backend could
        // incorporate our XID into a MultiXact immediately afterwards.)
        MultiXactIdSetOldestMember();
        // Compute the new xmax and infomask to store into the tuple.  Note we do
        // not modify the tuple just yet, because that would leave it in the wrong
        // state if multixact.c elogs.
        compute_new_xmax_infomask(xmax, old_infomask, tuple.t_data.t_infomask2, GetCurrentTransactionId(), mode, false, xid, new_infomask, new_infomask2);
        // Lock VM buffer before entering critical section
        if (PageIsAllVisible(page)) {
          LockBuffer(vmbuffer[0], BUFFER_LOCK_EXCLUSIVE);
          unlock_vmbuffer = true;
        }
        set_CritSectionCount((CritSectionCount + 1) >>> 0);
        // Store transaction information of xact locking the tuple.
        //
        // Note: Cmax is meaningless in this context, so don't set it; this avoids
        // possibly generating a useless combo CID.  Moreover, if we're locking a
        // previously updated tuple, it's important to preserve the Cmax.
        //
        // Also reset the HOT UPDATE bit, but only if there's no update; otherwise
        // we would break the HOT chain.
        tuple.t_data.t_infomask &= ~HEAP_XMAX_BITS;
        tuple.t_data.t_infomask2 &= ~HEAP_KEYS_UPDATED;
        tuple.t_data.t_infomask |= new_infomask[0];
        tuple.t_data.t_infomask2 |= new_infomask2[0];
        if (HEAP_XMAX_IS_LOCKED_ONLY(new_infomask[0])) {
          HeapTupleHeaderClearHotUpdated(tuple.t_data);
        }
        HeapTupleHeaderSetXmax(tuple.t_data, xid[0]);
        // Make sure there is no forward chain link in t_ctid.  Note that in the
        // cases where the tuple has been updated, we must not overwrite t_ctid,
        // because it was set by the updater.  Moreover, if the tuple has been
        // updated, we need to follow the update chain to lock the new versions of
        // the tuple as well.
        if (HEAP_XMAX_IS_LOCKED_ONLY(new_infomask[0])) {
          setPlain(tuple.t_data.t_ctid, tid, 6);
        }
        // Clear only the all-frozen bit on visibility map if needed
        if (PageIsAllVisible(page)) {
          if (visibilitymap_clear(relation, block, vmbuffer[0], VISIBILITYMAP_ALL_FROZEN)) {
            cleared_all_frozen = true;
          }
        }
        MarkBufferDirty(buffer[0]);
        // XLOG stuff.  You might think that we don't need an XLOG record because
        // there is no state change worth restoring after a crash.  You would be
        // wrong however: we have just written either a TransactionId or a
        // MultiXactId that may never have been seen on disk before, and we need
        // to make sure that there are XLOG entries covering those ID numbers.
        // Else the same IDs might be re-used after a crash, which would be
        // disastrous if this page made it to disk before the crash.  Essentially
        // we have to enforce the WAL log-before-data rule even in this case.
        // (Also, in a PITR log-shipping or 2PC environment, we have to have XLOG
        // entries for everything anyway.)
        if (relation.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || relation.rd_createSubid === 0 && relation.rd_firstRelfilelocatorSubid === 0)) {
          let recptr: XLogRecPtr = 0;
          XLogBeginInsert();
          XLogRegisterBuffer(HEAP_LOCK_BLKREF_HEAP, buffer[0], REGBUF_STANDARD);
          const xlrec = xl_heap_lock.alloc();
          xlrec.offnum = ItemPointerGetOffsetNumber(tuple.t_self);
          xlrec.xmax = xid[0];
          xlrec.infobits_set = compute_infobits(new_infomask[0], tuple.t_data.t_infomask2);
          xlrec.flags = (cleared_all_frozen ? XLH_LOCK_ALL_FROZEN_CLEARED : 0) & 0xff;
          XLogRegisterData(xlrec, SizeOfHeapLock);
          if (cleared_all_frozen) {
            XLogRegisterBuffer(HEAP_LOCK_BLKREF_VM, vmbuffer[0], 0);
          }
          // we don't decode row locks atm, so no need to log the origin
          recptr = XLogInsert(RM_HEAP_ID, XLOG_HEAP_LOCK);
          PageSetLSN(page, recptr);
          if (cleared_all_frozen) {
            PageSetLSN(BufferGetPage(vmbuffer[0]), recptr);
          }
        }
        set_CritSectionCount((CritSectionCount - 1) >>> 0);
        // release VM lock first, since it covers many heap blocks
        if (unlock_vmbuffer) {
          LockBuffer(vmbuffer[0], BUFFER_LOCK_UNLOCK);
          unlock_vmbuffer = false;
        }
        result = TM_Ok;
      }
      break;
    }
    LockBuffer(buffer[0], BUFFER_LOCK_UNLOCK);
  }
  if (BufferIsValid(vmbuffer[0])) {
    ReleaseBuffer(vmbuffer[0]);
  }
  // Don't update the visibility map here. Locking a tuple doesn't change
  // visibility info.
  // Now that we have successfully marked the tuple as locked, we can
  // release the lmgr tuple lock, if we had it.
  if (have_tuple_lock[0]) {
    UnlockTuple(relation, tid, tupleLockExtraInfo[mode].hwlock);
  }
  return result;
}

/**
 * Acquire heavyweight lock on the given tuple, in preparation for acquiring
 * its normal, Xmax-based tuple lock.
 *
 * have_tuple_lock is an input and output parameter: on input, it indicates
 * whether the lock has previously been acquired (and this function does
 * nothing in that case).  If this function returns success, have_tuple_lock
 * has been flipped to true.
 *
 * Returns false if it was unable to obtain the lock; this can only happen if
 * wait_policy is Skip.
 */
export function heap_acquire_tuplock(relation: RelationData, tid: ItemPointerData, mode: LockTupleMode, wait_policy: LockWaitPolicy, have_tuple_lock: Arr<boolean>): boolean {
  if (have_tuple_lock[0]) {
    return true;
  }
  switch (wait_policy) {
    case LockWaitBlock:
      LockTuple(relation, tid, tupleLockExtraInfo[mode].hwlock);
      break;
    case LockWaitSkip:
      if (!ConditionalLockTuple(relation, tid, tupleLockExtraInfo[mode].hwlock, false)) {
        return false;
      }
      break;
    case LockWaitError:
      if (!ConditionalLockTuple(relation, tid, tupleLockExtraInfo[mode].hwlock, log_lock_failures)) {
        throw ereport(21, $c, 5493, 'heap_acquire_tuplock')(errcode(50463045), errmsg("could not obtain lock on row in relation \"%s\"", relation.rd_rel.relname.data));
      }
      break;
  }
  have_tuple_lock[0] = true;
  return true;
}

/**
 * Given an original set of Xmax and infomask, and a transaction (identified by
 * add_to_xmax) acquiring a new lock of some mode, compute the new Xmax and
 * corresponding infomasks to use on the tuple.
 *
 * Note that this might have side effects such as creating a new MultiXactId.
 *
 * Most callers will have called HeapTupleSatisfiesUpdate before this function;
 * that will have set the HEAP_XMAX_INVALID bit if the xmax was a MultiXactId
 * but it was not running anymore. There is a race condition, which is that the
 * MultiXactId may have finished since then, but that uncommon case is handled
 * either here, or within MultiXactIdExpand.
 *
 * There is a similar race condition possible when the old xmax was a regular
 * TransactionId.  We test TransactionIdIsInProgress again just to narrow the
 * window, but it's still possible to end up creating an unnecessary
 * MultiXactId.  Fortunately this is harmless.
 */
export function compute_new_xmax_infomask(xmax: TransactionId, old_infomask: number, old_infomask2: number, add_to_xmax: TransactionId, mode: LockTupleMode, is_update: boolean, result_xmax: Arr<TransactionId>, result_infomask: Arr<number>, result_infomask2: Arr<number>): void {
  let new_xmax: TransactionId = 0;
  let new_infomask = [0];
  let new_infomask2 = [0];
  l5$again: for (;;) {
    new_infomask[0] = 0;
    new_infomask2[0] = 0;
    if (old_infomask & HEAP_XMAX_INVALID) {
      // No previous locker; we just insert our own TransactionId.
      //
      // Note that it's critical that this case be the first one checked,
      // because there are several blocks below that come back to this one
      // to implement certain optimizations; old_infomask might contain
      // other dirty bits in those cases, but we don't really care.
      if (is_update) {
        new_xmax = add_to_xmax;
        if (mode === LockTupleExclusive) {
          new_infomask2[0] |= HEAP_KEYS_UPDATED;
        }
      } else {
        new_infomask[0] |= HEAP_XMAX_LOCK_ONLY;
        switch (mode) {
          case LockTupleKeyShare:
            new_xmax = add_to_xmax;
            new_infomask[0] |= HEAP_XMAX_KEYSHR_LOCK;
            break;
          case LockTupleShare:
            new_xmax = add_to_xmax;
            new_infomask[0] |= HEAP_XMAX_SHR_LOCK;
            break;
          case LockTupleNoKeyExclusive:
            new_xmax = add_to_xmax;
            new_infomask[0] |= HEAP_XMAX_EXCL_LOCK;
            break;
          case LockTupleExclusive:
            new_xmax = add_to_xmax;
            new_infomask[0] |= HEAP_XMAX_EXCL_LOCK;
            new_infomask2[0] |= HEAP_KEYS_UPDATED;
            break;
          default:
            new_xmax = InvalidTransactionId; // silence compiler
            throw elog(21, $c, 5578, 'compute_new_xmax_infomask')("invalid lock mode");
        }
      }
    } else if (old_infomask & HEAP_XMAX_IS_MULTI) {
      let new_status: MultiXactStatus = 0;
      // Currently we don't allow XMAX_COMMITTED to be set for multis, so
      // cross-check.
      // A multixact together with LOCK_ONLY set but neither lock bit set
      // (i.e. a pg_upgraded share locked tuple) cannot possibly be running
      // anymore.  This check is critical for databases upgraded by
      // pg_upgrade; both MultiXactIdIsRunning and MultiXactIdExpand assume
      // that such multis are never passed.
      if (HEAP_LOCKED_UPGRADED(old_infomask)) {
        old_infomask &= ~HEAP_XMAX_IS_MULTI;
        old_infomask |= HEAP_XMAX_INVALID;
        continue l5$again;
      }
      // If the XMAX is already a MultiXactId, then we need to expand it to
      // include add_to_xmax; but if all the members were lockers and are
      // all gone, we can do away with the IS_MULTI bit and just set
      // add_to_xmax as the only locker/updater.  If all lockers are gone
      // and we have an updater that aborted, we can also do without a
      // multi.
      //
      // The cost of doing GetMultiXactIdMembers would be paid by
      // MultiXactIdExpand if we weren't to do this, so this check is not
      // incurring extra work anyhow.
      if (!MultiXactIdIsRunning(xmax, HEAP_XMAX_IS_LOCKED_ONLY(old_infomask))) {
        if (HEAP_XMAX_IS_LOCKED_ONLY(old_infomask) || !TransactionIdDidCommit(MultiXactIdGetUpdateXid(xmax, old_infomask))) {
          // Reset these bits and restart; otherwise fall through to
          // create a new multi below.
          old_infomask &= ~HEAP_XMAX_IS_MULTI;
          old_infomask |= HEAP_XMAX_INVALID;
          continue l5$again;
        }
      }
      new_status = get_mxact_status_for_lock(mode, is_update);
      new_xmax = MultiXactIdExpand(xmax, add_to_xmax, new_status);
      GetMultiXactIdHintBits(new_xmax, new_infomask, new_infomask2);
    } else if (old_infomask & HEAP_XMAX_COMMITTED) {
      // It's a committed update, so we need to preserve him as updater of
      // the tuple.
      let status: MultiXactStatus = 0;
      let new_status: MultiXactStatus = 0;
      if (old_infomask2 & HEAP_KEYS_UPDATED) {
        status = MultiXactStatusUpdate;
      } else {
        status = MultiXactStatusNoKeyUpdate;
      }
      new_status = get_mxact_status_for_lock(mode, is_update);
      // since it's not running, it's obviously impossible for the old
      // updater to be identical to the current one, so we need not check
      // for that case as we do in the block above.
      new_xmax = MultiXactIdCreate(xmax, status, add_to_xmax, new_status);
      GetMultiXactIdHintBits(new_xmax, new_infomask, new_infomask2);
    } else if (TransactionIdIsInProgress(xmax)) {
      // If the XMAX is a valid, in-progress TransactionId, then we need to
      // create a new MultiXactId that includes both the old locker or
      // updater and our own TransactionId.
      let new_status: MultiXactStatus = 0;
      let old_status: MultiXactStatus = 0;
      let old_mode: LockTupleMode = 0;
      if (HEAP_XMAX_IS_LOCKED_ONLY(old_infomask)) {
        if (HEAP_XMAX_IS_KEYSHR_LOCKED(old_infomask)) {
          old_status = MultiXactStatusForKeyShare;
        } else if (HEAP_XMAX_IS_SHR_LOCKED(old_infomask)) {
          old_status = MultiXactStatusForShare;
        } else if (HEAP_XMAX_IS_EXCL_LOCKED(old_infomask)) {
          if (old_infomask2 & HEAP_KEYS_UPDATED) {
            old_status = MultiXactStatusForUpdate;
          } else {
            old_status = MultiXactStatusForNoKeyUpdate;
          }
        } else {
          // LOCK_ONLY can be present alone only when a page has been
          // upgraded by pg_upgrade.  But in that case,
          // TransactionIdIsInProgress() should have returned false.  We
          // assume it's no longer locked in this case.
          elog(19, $c, 5696, 'compute_new_xmax_infomask')?.("LOCK_ONLY found for Xid in progress %u", xmax);
          old_infomask |= HEAP_XMAX_INVALID;
          old_infomask &= ~HEAP_XMAX_LOCK_ONLY;
          continue l5$again;
        }
      } else {
        // it's an update, but which kind?
        if (old_infomask2 & HEAP_KEYS_UPDATED) {
          old_status = MultiXactStatusUpdate;
        } else {
          old_status = MultiXactStatusNoKeyUpdate;
        }
      }
      old_mode = MultiXactStatusLock[old_status] >>> 0;
      // If the lock to be acquired is for the same TransactionId as the
      // existing lock, there's an optimization possible: consider only the
      // strongest of both locks as the only one present, and restart.
      if (xmax === add_to_xmax) {
        // Note that it's not possible for the original tuple to be
        // updated: we wouldn't be here because the tuple would have been
        // invisible and we wouldn't try to update it.  As a subtlety,
        // this code can also run when traversing an update chain to lock
        // future versions of a tuple.  But we wouldn't be here either,
        // because the add_to_xmax would be different from the original
        // updater.
        // acquire the strongest of both
        if (mode < old_mode) {
          mode = old_mode;
        }
        // mustn't touch is_update
        old_infomask |= HEAP_XMAX_INVALID;
        continue l5$again;
      }
      // otherwise, just fall back to creating a new multixact
      new_status = get_mxact_status_for_lock(mode, is_update);
      new_xmax = MultiXactIdCreate(xmax, old_status, add_to_xmax, new_status);
      GetMultiXactIdHintBits(new_xmax, new_infomask, new_infomask2);
    } else if (!HEAP_XMAX_IS_LOCKED_ONLY(old_infomask) && TransactionIdDidCommit(xmax)) {
      // It's a committed update, so we gotta preserve him as updater of the
      // tuple.
      let status: MultiXactStatus = 0;
      let new_status: MultiXactStatus = 0;
      if (old_infomask2 & HEAP_KEYS_UPDATED) {
        status = MultiXactStatusUpdate;
      } else {
        status = MultiXactStatusNoKeyUpdate;
      }
      new_status = get_mxact_status_for_lock(mode, is_update);
      // since it's not running, it's obviously impossible for the old
      // updater to be identical to the current one, so we need not check
      // for that case as we do in the block above.
      new_xmax = MultiXactIdCreate(xmax, status, add_to_xmax, new_status);
      GetMultiXactIdHintBits(new_xmax, new_infomask, new_infomask2);
    } else {
      // Can get here iff the locking/updating transaction was running when
      // the infomask was extracted from the tuple, but finished before
      // TransactionIdIsInProgress got to run.  Deal with it as if there was
      // no locker at all in the first place.
      old_infomask |= HEAP_XMAX_INVALID;
      continue l5$again;
    }
    result_infomask[0] = new_infomask[0];
    result_infomask2[0] = new_infomask2[0];
    result_xmax[0] = new_xmax;
    break;
  }
}

/**
 * Subroutine for heap_lock_updated_tuple_rec.
 *
 * Given a hypothetical multixact status held by the transaction identified
 * with the given xid, does the current transaction need to wait, fail, or can
 * it continue if it wanted to acquire a lock of the given mode?  "needwait"
 * is set to true if waiting is necessary; if it can continue, then TM_Ok is
 * returned.  If the lock is already held by the current transaction, return
 * TM_SelfModified.  In case of a conflict with another transaction, a
 * different HeapTupleSatisfiesUpdate return code is returned.
 *
 * The held status is said to be hypothetical because it might correspond to a
 * lock held by a single Xid, i.e. not a real MultiXactId; we express it this
 * way for simplicity of API.
 */
export function test_lockmode_for_conflict(status: MultiXactStatus, xid: TransactionId, mode: LockTupleMode, tup: HeapTupleData, needwait: Arr<boolean>): TM_Result {
  let wantedstatus: MultiXactStatus = 0;
  needwait[0] = false;
  wantedstatus = get_mxact_status_for_lock(mode, false);
  // Note: we *must* check TransactionIdIsInProgress before
  // TransactionIdDidAbort/Commit; see comment at top of heapam_visibility.c
  // for an explanation.
  if (TransactionIdIsCurrentTransactionId(xid)) {
    // The tuple has already been locked by our own transaction.  This is
    // very rare but can happen if multiple transactions are trying to
    // lock an ancient version of the same tuple.
    return TM_SelfModified;
  } else if (TransactionIdIsInProgress(xid)) {
    // If the locking transaction is running, what we do depends on
    // whether the lock modes conflict: if they do, then we must wait for
    // it to finish; otherwise we can fall through to lock this tuple
    // version without waiting.
    if (DoLockModesConflict(tupleLockExtraInfo[MultiXactStatusLock[status]].hwlock, tupleLockExtraInfo[MultiXactStatusLock[wantedstatus]].hwlock)) {
      needwait[0] = true;
    }
    // If we set needwait above, then this value doesn't matter;
    // otherwise, this value signals to caller that it's okay to proceed.
    return TM_Ok;
  } else if (TransactionIdDidAbort(xid)) {
    return TM_Ok;
  } else if (TransactionIdDidCommit(xid)) {
    // The other transaction committed.  If it was only a locker, then the
    // lock is completely gone now and we can return success; but if it
    // was an update, then what we do depends on whether the two lock
    // modes conflict.  If they conflict, then we must report error to
    // caller. But if they don't, we can fall through to allow the current
    // transaction to lock the tuple.
    //
    // Note: the reason we worry about ISUPDATE here is because as soon as
    // a transaction ends, all its locks are gone and meaningless, and
    // thus we can ignore them; whereas its updates persist.  In the
    // TransactionIdIsInProgress case, above, we don't need to check
    // because we know the lock is still "alive" and thus a conflict needs
    // always be checked.
    if (!(status > MultiXactStatusForUpdate)) {
      return TM_Ok;
    }
    if (DoLockModesConflict(tupleLockExtraInfo[MultiXactStatusLock[status]].hwlock, tupleLockExtraInfo[MultiXactStatusLock[wantedstatus]].hwlock)) {
      // bummer
      if (!ItemPointerEquals(tup.t_self, tup.t_data.t_ctid)) {
        return TM_Updated;
      } else {
        return TM_Deleted;
      }
    }
    return TM_Ok;
  }
  // Not in progress, not aborted, not committed -- must have crashed
  return TM_Ok;
}

/**
 * Recursive part of heap_lock_updated_tuple
 *
 * Fetch the tuple pointed to by tid in rel, and mark it as locked by the given
 * xid with the given mode; if this tuple is updated, recurse to lock the new
 * version as well.
 */
export function heap_lock_updated_tuple_rec(rel: RelationData, priorXmax: TransactionId, tid: ItemPointerData, xid: TransactionId, mode: LockTupleMode): TM_Result {
  let result: TM_Result = 0;
  let tupid: ItemPointerData;
  let mytup: HeapTupleData;
  let buf = [0];
  let page: Ptr = null;
  let new_infomask = [0];
  let new_infomask2 = [0];
  let old_infomask: number = 0;
  let old_infomask2: number = 0;
  let xmax: TransactionId = 0;
  let new_xmax = [0];
  let cleared_all_frozen: boolean = false;
  let pinned_desired_page: boolean = false;
  let vmbuffer = [0];
  let unlock_vmbuffer: boolean = false;
  let block: BlockNumber = 0;
  out_unlocked: {
    out_locked: {
      tupid = ItemPointerData.alloc();
      mytup = new HeapTupleData();
      cleared_all_frozen = false;
      vmbuffer[0] = InvalidBuffer;
      unlock_vmbuffer = false;
      ItemPointerCopy(tid, tupid);
      for (;;) {
        new_infomask[0] = 0;
        new_xmax[0] = InvalidTransactionId;
        cleared_all_frozen = false;
        block = ItemPointerGetBlockNumber(tupid);
        ItemPointerCopy(tupid, mytup.t_self);
        if (!heap_fetch(rel, SnapshotAnyData, mytup, buf, false)) {
          // if we fail to find the updated version of the tuple, it's
          // because it was vacuumed/pruned away after its creator
          // transaction aborted.  So behave as if we got to the end of the
          // chain, and there's no further tuple to lock: return success to
          // caller.
          result = TM_Ok;
          break out_unlocked;
        }
        l4$again: for (;;) {
          next: {
            CHECK_FOR_INTERRUPTS();
            page = BufferGetPage(buf[0]);
            // Before locking the buffer, pin the visibility map page if it
            // appears to be necessary.  Since we haven't got the lock yet,
            // someone else might be in the middle of changing this, so we'll need
            // to recheck after we have the lock.
            if (PageIsAllVisible(page)) {
              visibilitymap_pin(rel, block, vmbuffer);
              pinned_desired_page = true;
            } else {
              pinned_desired_page = false;
            }
            LockBuffer(buf[0], BUFFER_LOCK_EXCLUSIVE);
            // If we didn't pin the visibility map page and the page has become
            // all visible while we were busy locking the buffer, we'll have to
            // unlock and re-lock, to avoid holding the buffer lock across I/O.
            // That's a bit unfortunate, but hopefully shouldn't happen often.
            //
            // Note: in some paths through this function, we will reach here
            // holding a pin on a vm page that may or may not be the one matching
            // this page.  If this page isn't all-visible, we won't use the vm
            // page, but we hold onto such a pin till the end of the function.
            if (!pinned_desired_page && PageIsAllVisible(page)) {
              LockBuffer(buf[0], BUFFER_LOCK_UNLOCK);
              visibilitymap_pin(rel, block, vmbuffer);
              LockBuffer(buf[0], BUFFER_LOCK_EXCLUSIVE);
            }
            // Check the tuple XMIN against prior XMAX, if any.  If we reached the
            // end of the chain, we're done, so return success.
            if (priorXmax !== 0 && HeapTupleHeaderGetXmin(mytup.t_data) !== priorXmax) {
              result = TM_Ok;
              break out_locked;
            }
            // Also check Xmin: if this tuple was created by an aborted
            // (sub)transaction, then we already locked the last live one in the
            // chain, thus we're done, so return success.
            if (TransactionIdDidAbort(HeapTupleHeaderGetXmin(mytup.t_data))) {
              result = TM_Ok;
              break out_locked;
            }
            old_infomask = mytup.t_data.t_infomask;
            old_infomask2 = mytup.t_data.t_infomask2;
            xmax = HeapTupleHeaderGetRawXmax(mytup.t_data);
            // If this tuple version has been updated or locked by some concurrent
            // transaction(s), what we do depends on whether our lock mode
            // conflicts with what those other transactions hold, and also on the
            // status of them.
            if ((old_infomask & HEAP_XMAX_INVALID) === 0) {
              let rawxmax: TransactionId = 0;
              const needwait = [false];
              rawxmax = HeapTupleHeaderGetRawXmax(mytup.t_data);
              if (old_infomask & HEAP_XMAX_IS_MULTI) {
                let nmembers: number = 0;
                let i: number = 0;
                const members = [null] as Arr<MultiXactMember>;
                // We don't need a test for pg_upgrade'd tuples: this is only
                // applied to tuples after the first in an update chain.  Said
                // first tuple in the chain may well be locked-in-9.2-and-
                // pg_upgraded, but that one was already locked by our caller,
                // not us; and any subsequent ones cannot be because our
                // caller must necessarily have obtained a snapshot later than
                // the pg_upgrade itself.
                nmembers = GetMultiXactIdMembers(rawxmax, members, false, HEAP_XMAX_IS_LOCKED_ONLY(old_infomask));
                for (i = 0; i < nmembers; i++) {
                  result = test_lockmode_for_conflict(MultiXactMember.at(members[0], i).status, MultiXactMember.at(members[0], i).xid, mode, mytup, needwait);
                  // If the tuple was already locked by ourselves in a
                  // previous iteration of this (say heap_lock_tuple was
                  // forced to restart the locking loop because of a change
                  // in xmax), then we hold the lock already on this tuple
                  // version and we don't need to do anything; and this is
                  // not an error condition either.  We just need to skip
                  // this tuple and continue locking the next version in the
                  // update chain.
                  if (result === TM_SelfModified) {
                    pfree(members[0]);
                    break next;
                  }
                  if (needwait[0]) {
                    LockBuffer(buf[0], BUFFER_LOCK_UNLOCK);
                    XactLockTableWait(MultiXactMember.at(members[0], i).xid, rel, mytup.t_self, XLTW_LockUpdated);
                    pfree(members[0]);
                    continue l4$again;
                  }
                  if (result !== TM_Ok) {
                    pfree(members[0]);
                    break out_locked;
                  }
                }
                if (members[0]) {
                  pfree(members[0]);
                }
              } else {
                let status: MultiXactStatus = 0;
                // For a non-multi Xmax, we first need to compute the
                // corresponding MultiXactStatus by using the infomask bits.
                if (HEAP_XMAX_IS_LOCKED_ONLY(old_infomask)) {
                  if (HEAP_XMAX_IS_KEYSHR_LOCKED(old_infomask)) {
                    status = MultiXactStatusForKeyShare;
                  } else if (HEAP_XMAX_IS_SHR_LOCKED(old_infomask)) {
                    status = MultiXactStatusForShare;
                  } else if (HEAP_XMAX_IS_EXCL_LOCKED(old_infomask)) {
                    if (old_infomask2 & HEAP_KEYS_UPDATED) {
                      status = MultiXactStatusForUpdate;
                    } else {
                      status = MultiXactStatusForNoKeyUpdate;
                    }
                  } else {
                    // LOCK_ONLY present alone (a pg_upgraded tuple marked
                    // as share-locked in the old cluster) shouldn't be
                    // seen in the middle of an update chain.
                    throw elog(21, $c, 6106, 'heap_lock_updated_tuple_rec')("invalid lock status in tuple");
                  }
                } else {
                  // it's an update, but which kind?
                  if (old_infomask2 & HEAP_KEYS_UPDATED) {
                    status = MultiXactStatusUpdate;
                  } else {
                    status = MultiXactStatusNoKeyUpdate;
                  }
                }
                result = test_lockmode_for_conflict(status, rawxmax, mode, mytup, needwait);
                // If the tuple was already locked by ourselves in a previous
                // iteration of this (say heap_lock_tuple was forced to
                // restart the locking loop because of a change in xmax), then
                // we hold the lock already on this tuple version and we don't
                // need to do anything; and this is not an error condition
                // either.  We just need to skip this tuple and continue
                // locking the next version in the update chain.
                if (result === TM_SelfModified) {
                  break next;
                }
                if (needwait[0]) {
                  LockBuffer(buf[0], BUFFER_LOCK_UNLOCK);
                  XactLockTableWait(rawxmax, rel, mytup.t_self, XLTW_LockUpdated);
                  continue l4$again;
                }
                if (result !== TM_Ok) {
                  break out_locked;
                }
              }
            }
            // compute the new Xmax and infomask values for the tuple ...
            compute_new_xmax_infomask(xmax, old_infomask, mytup.t_data.t_infomask2, xid, mode, false, new_xmax, new_infomask, new_infomask2);
            if (PageIsAllVisible(page)) {
              LockBuffer(vmbuffer[0], BUFFER_LOCK_EXCLUSIVE);
              unlock_vmbuffer = true;
            }
            set_CritSectionCount((CritSectionCount + 1) >>> 0);
            // ... and set them
            HeapTupleHeaderSetXmax(mytup.t_data, new_xmax[0]);
            mytup.t_data.t_infomask &= ~HEAP_XMAX_BITS;
            mytup.t_data.t_infomask2 &= ~HEAP_KEYS_UPDATED;
            mytup.t_data.t_infomask |= new_infomask[0];
            mytup.t_data.t_infomask2 |= new_infomask2[0];
            MarkBufferDirty(buf[0]);
            if (PageIsAllVisible(page)) {
              // It's possible all-frozen was already clear
              if (visibilitymap_clear(rel, block, vmbuffer[0], VISIBILITYMAP_ALL_FROZEN)) {
                cleared_all_frozen = true;
              }
            }
            // XLOG stuff
            if (rel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || rel.rd_createSubid === 0 && rel.rd_firstRelfilelocatorSubid === 0)) {
              let recptr: XLogRecPtr = 0;
              XLogBeginInsert();
              XLogRegisterBuffer(HEAP_LOCK_BLKREF_HEAP, buf[0], REGBUF_STANDARD);
              const xlrec = xl_heap_lock_updated.alloc();
              xlrec.offnum = ItemPointerGetOffsetNumber(mytup.t_self);
              xlrec.xmax = new_xmax[0];
              xlrec.infobits_set = compute_infobits(new_infomask[0], new_infomask2[0]);
              xlrec.flags = (cleared_all_frozen ? XLH_LOCK_ALL_FROZEN_CLEARED : 0) & 0xff;
              XLogRegisterData(xlrec, SizeOfHeapLockUpdated);
              if (cleared_all_frozen) {
                XLogRegisterBuffer(HEAP_LOCK_BLKREF_VM, vmbuffer[0], 0);
              }
              recptr = XLogInsert(RM_HEAP2_ID, XLOG_HEAP2_LOCK_UPDATED);
              PageSetLSN(page, recptr);
              if (cleared_all_frozen) {
                PageSetLSN(BufferGetPage(vmbuffer[0]), recptr);
              }
            }
            set_CritSectionCount((CritSectionCount - 1) >>> 0);
            // release VM lock first, since it covers many heap blocks
            if (unlock_vmbuffer) {
              LockBuffer(vmbuffer[0], BUFFER_LOCK_UNLOCK);
              unlock_vmbuffer = false;
            }
          }
          break;
        }
        // if we find the end of update chain, we're done.
        if ((mytup.t_data.t_infomask & HEAP_XMAX_INVALID) !== 0 || HeapTupleHeaderIndicatesMovedPartitions(mytup.t_data) || ItemPointerEquals(mytup.t_self, mytup.t_data.t_ctid) || HeapTupleHeaderIsOnlyLocked(mytup.t_data)) {
          result = TM_Ok;
          break out_locked;
        }
        // tail recursion
        priorXmax = HeapTupleHeaderGetUpdateXid(mytup.t_data);
        ItemPointerCopy(mytup.t_data.t_ctid, tupid);
        UnlockReleaseBuffer(buf[0]);
      }
      result = TM_Ok;
    }
    UnlockReleaseBuffer(buf[0]);
  }
  if (vmbuffer[0] !== InvalidBuffer) {
    ReleaseBuffer(vmbuffer[0]);
  }
  return result;
}

/**
 * heap_lock_updated_tuple
 *   Follow update chain when locking an updated tuple, acquiring locks (row
 *   marks) on the updated versions.
 *
 * 'prior_infomask', 'prior_raw_xmax' and 'prior_ctid' are the corresponding
 * fields from the initial tuple.  We will lock the tuples starting from the
 * one that 'prior_ctid' points to.  Note: This function does not lock the
 * initial tuple itself.
 *
 * This function doesn't check visibility, it just unconditionally marks the
 * tuple(s) as locked.  If any tuple in the updated chain is being deleted
 * concurrently (or updated with the key being modified), sleep until the
 * transaction doing it is finished.
 *
 * Note that we don't acquire heavyweight tuple locks on the tuples we walk
 * when we have to wait for other transactions to release them, as opposed to
 * what heap_lock_tuple does.  The reason is that having more than one
 * transaction walking the chain is probably uncommon enough that risk of
 * starvation is not likely: one of the preconditions for being here is that
 * the snapshot in use predates the update that created this tuple (because we
 * started at an earlier version of the tuple), but at the same time such a
 * transaction cannot be using repeatable read or serializable isolation
 * levels, because that would lead to a serializability failure.
 */
export function heap_lock_updated_tuple(rel: RelationData, prior_infomask: number, prior_raw_xmax: TransactionId, prior_ctid: ItemPointerData, xid: TransactionId, mode: LockTupleMode): TM_Result {
  if (testing) {
    InjectionPointRun($("heap_lock_updated_tuple"), null);
  }
  // If the tuple has moved into another partition (effectively a delete)
  // stop here.
  if (!ItemPointerIndicatesMovedPartitions(prior_ctid)) {
    let prior_xmax: TransactionId = 0;
    // If this is the first possibly-multixact-able operation in the
    // current transaction, set my per-backend OldestMemberMXactId
    // setting. We can be certain that the transaction will never become a
    // member of any older MultiXactIds than that.  (We have to do this
    // even if we end up just using our own TransactionId below, since
    // some other backend could incorporate our XID into a MultiXact
    // immediately afterwards.)
    MultiXactIdSetOldestMember();
    prior_xmax = prior_infomask & HEAP_XMAX_IS_MULTI ? MultiXactIdGetUpdateXid(prior_raw_xmax, prior_infomask) : prior_raw_xmax;
    return heap_lock_updated_tuple_rec(rel, prior_xmax, prior_ctid, xid, mode);
  }
  // nothing to lock
  return TM_Ok;
}

/**
 * heap_finish_speculative - mark speculative insertion as successful
 *
 * To successfully finish a speculative insertion we have to clear speculative
 * token from tuple.  To do so the t_ctid field, which will contain a
 * speculative token value, is modified in place to point to the tuple itself,
 * which is characteristic of a newly inserted ordinary tuple.
 *
 * NB: It is not ok to commit without either finishing or aborting a
 * speculative insertion.  We could treat speculative tuples of committed
 * transactions implicitly as completed, but then we would have to be prepared
 * to deal with speculative tokens on committed tuples.  That wouldn't be
 * difficult - no-one looks at the ctid field of a tuple with invalid xmax -
 * but clearing the token at completion isn't very expensive either.
 * An explicit confirmation WAL record also makes logical decoding simpler.
 */
export function heap_finish_speculative(relation: RelationData, tid: ItemPointerData): void {
  let buffer: Buffer = 0;
  let page: Ptr = null;
  let offnum: OffsetNumber = 0;
  let lp: ItemIdData = null;
  let htup: HeapTupleHeaderData = null;
  buffer = ReadBuffer(relation, ItemPointerGetBlockNumber(tid));
  LockBuffer(buffer, BUFFER_LOCK_EXCLUSIVE);
  page = BufferGetPage(buffer);
  offnum = ItemPointerGetOffsetNumber(tid);
  if (offnum < 1 || offnum > PageGetMaxOffsetNumber(page)) {
    throw elog(21, $c, 6337, 'heap_finish_speculative')("offnum out of range");
  }
  lp = PageGetItemId(page, offnum);
  if (!((lp.lp_flags | 0) === 1)) {
    throw elog(21, $c, 6340, 'heap_finish_speculative')("invalid lp");
  }
  htup = HeapTupleHeaderData.of(PageGetItem(page, lp));
  // NO EREPORT(ERROR) from here till changes are logged
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  MarkBufferDirty(buffer);
  // Replace the speculative insertion token with a real t_ctid, pointing to
  // itself like it does on regular tuples.
  setPlain(htup.t_ctid, tid, 6);
  // XLOG stuff
  if (relation.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || relation.rd_createSubid === 0 && relation.rd_firstRelfilelocatorSubid === 0)) {
    let recptr: XLogRecPtr = 0;
    const xlrec = xl_heap_confirm.alloc();
    xlrec.offnum = ItemPointerGetOffsetNumber(tid);
    XLogBeginInsert();
    // We want the same filtering on this as on a plain insert
    XLogSetRecordFlags(XLOG_INCLUDE_ORIGIN);
    XLogRegisterData(xlrec, SizeOfHeapConfirm);
    XLogRegisterBuffer(0, buffer, REGBUF_STANDARD);
    recptr = XLogInsert(RM_HEAP_ID, XLOG_HEAP_CONFIRM);
    PageSetLSN(page, recptr);
  }
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  UnlockReleaseBuffer(buffer);
}

/**
 * heap_abort_speculative - kill a speculatively inserted tuple
 *
 * Marks a tuple that was speculatively inserted in the same command as dead,
 * by setting its xmin as invalid.  That makes it immediately appear as dead
 * to all transactions, including our own.  In particular, it makes
 * HeapTupleSatisfiesDirty() regard the tuple as dead, so that another backend
 * inserting a duplicate key value won't unnecessarily wait for our whole
 * transaction to finish (it'll just wait for our speculative insertion to
 * finish).
 *
 * Killing the tuple prevents "unprincipled deadlocks", which are deadlocks
 * that arise due to a mutual dependency that is not user visible.  By
 * definition, unprincipled deadlocks cannot be prevented by the user
 * reordering lock acquisition in client code, because the implementation level
 * lock acquisitions are not under the user's direct control.  If speculative
 * inserters did not take this precaution, then under high concurrency they
 * could deadlock with each other, which would not be acceptable.
 *
 * This is somewhat redundant with heap_delete, but we prefer to have a
 * dedicated routine with stripped down requirements.  Note that this is also
 * used to delete the TOAST tuples created during speculative insertion.
 *
 * This routine does not affect logical decoding as it only looks at
 * confirmation records.
 */
export function heap_abort_speculative(relation: RelationData, tid: ItemPointerData): void {
  const xid: TransactionId = GetCurrentTransactionId();
  let lp: ItemIdData = null;
  let page: Ptr = null;
  let block: BlockNumber = 0;
  let buffer: Buffer = 0;
  block = ItemPointerGetBlockNumber(tid);
  buffer = ReadBuffer(relation, block);
  page = BufferGetPage(buffer);
  LockBuffer(buffer, BUFFER_LOCK_EXCLUSIVE);
  // Page can't be all visible, we just inserted into it, and are still
  // running.
  lp = PageGetItemId(page, ItemPointerGetOffsetNumber(tid));
  const tp = new HeapTupleData();
  tp.t_tableOid = relation.rd_id;
  tp.t_data = HeapTupleHeaderData.of(PageGetItem(page, lp));
  tp.t_len = lp.lp_len;
  setPlain(tp.t_self, tid, 6);
  // Sanity check that the tuple really is a speculatively inserted tuple,
  // inserted by us.
  if (tp.t_data.t_choice.t_heap.t_xmin !== xid) {
    throw elog(21, $c, 6446, 'heap_abort_speculative')("attempted to kill a tuple inserted by another transaction");
  }
  if (!(IsToastRelation(relation) || HeapTupleHeaderIsSpeculative(tp.t_data))) {
    throw elog(21, $c, 6448, 'heap_abort_speculative')("attempted to kill a non-speculative tuple");
  }
  // No need to check for serializable conflicts here.  There is never a
  // need for a combo CID, either.  No need to extract replica identity, or
  // do anything special with infomask bits.
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  // The tuple will become DEAD immediately.  Flag that this page is a
  // candidate for pruning by setting xmin to TransactionXmin. While not
  // immediately prunable, it is the oldest xid we can cheaply determine
  // that's safe against wraparound / being older than the table's
  // relfrozenxid.  To defend against the unlikely case of a new relation
  // having a newer relfrozenxid than our TransactionXmin, use relfrozenxid
  // if so (vacuum can't subsequently move relfrozenxid to beyond
  // TransactionXmin, so there's no race here).
  {
    const relfrozenxid: TransactionId = relation.rd_rel.relfrozenxid;
    let prune_xid: TransactionId = 0;
    if (TransactionIdPrecedes(TransactionXmin, relfrozenxid)) {
      prune_xid = relfrozenxid;
    } else {
      prune_xid = TransactionXmin;
    }
    if (PageHeaderData.of(page).pd_prune_xid === 0 || TransactionIdPrecedes(prune_xid, PageHeaderData.of(page).pd_prune_xid)) {
      PageHeaderData.of(page).pd_prune_xid = prune_xid;
    }
  }
  // store transaction information of xact deleting the tuple
  tp.t_data.t_infomask &= -56529;
  tp.t_data.t_infomask2 &= ~HEAP_KEYS_UPDATED;
  // Set the tuple header xmin to InvalidTransactionId.  This makes the
  // tuple immediately invisible everyone.  (In particular, to any
  // transactions waiting on the speculative token, woken up later.)
  HeapTupleHeaderSetXmin(tp.t_data, InvalidTransactionId);
  // Clear the speculative insertion token too
  setPlain(tp.t_data.t_ctid, tp.t_self, 6);
  MarkBufferDirty(buffer);
  // XLOG stuff
  //
  // The WAL records generated here match heap_delete().  The same recovery
  // routines are used.
  if (relation.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || relation.rd_createSubid === 0 && relation.rd_firstRelfilelocatorSubid === 0)) {
    let recptr: XLogRecPtr = 0;
    const xlrec = xl_heap_delete.alloc();
    xlrec.flags = XLH_DELETE_IS_SUPER;
    xlrec.infobits_set = compute_infobits(tp.t_data.t_infomask, tp.t_data.t_infomask2);
    xlrec.offnum = ItemPointerGetOffsetNumber(tp.t_self);
    xlrec.xmax = xid;
    XLogBeginInsert();
    XLogRegisterData(xlrec, SizeOfHeapDelete);
    XLogRegisterBuffer(0, buffer, REGBUF_STANDARD);
    // No replica identity & replication origin logged
    recptr = XLogInsert(RM_HEAP_ID, XLOG_HEAP_DELETE);
    PageSetLSN(page, recptr);
  }
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  LockBuffer(buffer, BUFFER_LOCK_UNLOCK);
  if (HeapTupleHasExternal(tp)) {
    heap_toast_delete(relation, tp, true);
  }
  // Never need to mark tuple for invalidation, since catalogs don't support
  // speculative insertion
  // Now we can release the buffer
  ReleaseBuffer(buffer);
  // count deletion, as we counted the insertion too
  pgstat_count_heap_delete(relation);
}

/**
 * heap_inplace_lock - protect inplace update from concurrent heap_update()
 *
 * Evaluate whether the tuple's state is compatible with a no-key update.
 * Current transaction rowmarks are fine, as is KEY SHARE from any
 * transaction.  If compatible, return true with the buffer exclusive-locked,
 * and the caller must release that by calling
 * heap_inplace_update_and_unlock(), calling heap_inplace_unlock(), or raising
 * an error.  Otherwise, call release_callback(arg), wait for blocking
 * transactions to end, and return false.
 *
 * Since this is intended for system catalogs and SERIALIZABLE doesn't cover
 * DDL, this doesn't guarantee any particular predicate locking.
 *
 * heap_delete() is a rarer source of blocking transactions (xwait).  We'll
 * wait for such a transaction just like for the normal heap_update() case.
 * Normal concurrent DROP commands won't cause that, because all inplace
 * updaters take some lock that conflicts with DROP.  An explicit SQL "DELETE
 * FROM pg_class" can cause it.  By waiting, if the concurrent transaction
 * executed both "DELETE FROM pg_class" and "INSERT INTO pg_class", our caller
 * can find the successor tuple.
 *
 * Readers of inplace-updated fields expect changes to those fields are
 * durable.  For example, vac_truncate_clog() reads datfrozenxid from
 * pg_database tuples via catalog snapshots.  A future snapshot must not
 * return a lower datfrozenxid for the same database OID (lower in the
 * FullTransactionIdPrecedes() sense).  We achieve that since no update of a
 * tuple can start while we hold a lock on its buffer.  In cases like
 * BEGIN;GRANT;CREATE INDEX;COMMIT we're inplace-updating a tuple visible only
 * to this transaction.  ROLLBACK then is one case where it's okay to lose
 * inplace updates.  (Restoring relhasindex=false on ROLLBACK is fine, since
 * any concurrent CREATE INDEX would have blocked, then inplace-updated the
 * committed tuple.)
 *
 * In principle, we could avoid waiting by overwriting every tuple in the
 * updated tuple chain.  Reader expectations permit updating a tuple only if
 * it's aborted, is the tail of the chain, or we already updated the tuple
 * referenced in its t_ctid.  Hence, we would need to overwrite the tuples in
 * order from tail to head.  That would imply either (a) mutating all tuples
 * in one critical section or (b) accepting a chance of partial completion.
 * Partial completion of a relfrozenxid update would have the weird
 * consequence that the table's next VACUUM could see the table's relfrozenxid
 * move forward between vacuum_get_cutoffs() and finishing.
 */
export function heap_inplace_lock(relation: RelationData, oldtup_ptr: HeapTupleData, buffer: Buffer, release_callback: (a0: any) => void, arg: any): boolean {
  const oldtup = oldtup_ptr.$clone(); // minimize diff vs. heap_update()
  let result: TM_Result = 0;
  let ret: boolean = false;
  // Register shared cache invals if necessary.  Other sessions may finish
  // inplace updates of this tuple between this step and LockTuple().  Since
  // inplace updates don't change cache keys, that's harmless.
  //
  // While it's tempting to register invals only after confirming we can
  // return true, the following obstacle precludes reordering steps that
  // way.  Registering invals might reach a CatalogCacheInitializeCache()
  // that locks "buffer".  That would hang indefinitely if running after our
  // own LockBuffer().  Hence, we must register invals before LockBuffer().
  CacheInvalidateHeapTupleInplace(relation, oldtup_ptr);
  LockTuple(relation, oldtup.t_self, InplaceUpdateTupleLock);
  LockBuffer(buffer, BUFFER_LOCK_EXCLUSIVE);
  // Interpret HeapTupleSatisfiesUpdate() like heap_update() does, except:
  //
  // - wait unconditionally
  // - already locked tuple above, since inplace needs that unconditionally
  // - don't recheck header after wait: simpler to defer to next iteration
  // - don't try to continue even if the updater aborts: likewise
  // - no crosscheck
  result = HeapTupleSatisfiesUpdate(oldtup, GetCurrentCommandId(false), buffer);
  if (result === TM_Invisible) {
    // no known way this can happen
    throw ereport(21, $c, 6638, 'heap_inplace_lock')(errcode(325), errmsg_internal("attempted to overwrite invisible tuple"));
  } else if (result === TM_SelfModified) {
    // CREATE INDEX might reach this if an expression is silly enough to
    // call e.g. SELECT ... FROM pg_class FOR SHARE.  C code of other SQL
    // statements might get here after a heap_update() of the same row, in
    // the absence of an intervening CommandCounterIncrement().
    throw ereport(21, $c, 6650, 'heap_inplace_lock')(errcode(325), errmsg("tuple to be updated was already modified by an operation triggered by the current command"));
  } else if (result === TM_BeingModified) {
    let xwait: TransactionId = 0;
    let infomask: number = 0;
    xwait = HeapTupleHeaderGetRawXmax(oldtup.t_data);
    infomask = oldtup.t_data.t_infomask;
    if (infomask & HEAP_XMAX_IS_MULTI) {
      const lockmode: LockTupleMode = LockTupleNoKeyExclusive;
      const mxact_status: MultiXactStatus = MultiXactStatusNoKeyUpdate;
      const remain = [0];
      if (DoesMultiXactIdConflict(xwait, infomask, lockmode, null)) {
        LockBuffer(buffer, BUFFER_LOCK_UNLOCK);
        release_callback(arg);
        ret = false;
        MultiXactIdWait(xwait, mxact_status, infomask, relation, oldtup.t_self, XLTW_Update, remain);
      } else {
        ret = true;
      }
    } else if (TransactionIdIsCurrentTransactionId(xwait)) {
      ret = true;
    } else if (HEAP_XMAX_IS_KEYSHR_LOCKED(infomask)) {
      ret = true;
    } else {
      LockBuffer(buffer, BUFFER_LOCK_UNLOCK);
      release_callback(arg);
      ret = false;
      XactLockTableWait(xwait, relation, oldtup.t_self, XLTW_Update);
    }
  } else {
    ret = result === TM_Ok;
    if (!ret) {
      LockBuffer(buffer, BUFFER_LOCK_UNLOCK);
      release_callback(arg);
    }
  }
  // GetCatalogSnapshot() relies on invalidation messages to know when to
  // take a new snapshot.  COMMIT of xwait is responsible for sending the
  // invalidation.  We're not acquiring heavyweight locks sufficient to
  // block if not yet sent, so we must take a new snapshot to ensure a later
  // attempt has a fair chance.  While we don't need this if xwait aborted,
  // don't bother optimizing that.
  if (!ret) {
    UnlockTuple(relation, oldtup.t_self, InplaceUpdateTupleLock);
    ForgetInplace_Inval();
    InvalidateCatalogSnapshot();
  }
  return ret;
}

/**
 * heap_inplace_update_and_unlock - core of systable_inplace_update_finish
 *
 * The tuple cannot change size, and therefore its header fields and null
 * bitmap (if any) don't change either.
 *
 * Since we hold LOCKTAG_TUPLE, no updater has a local copy of this tuple.
 */
export function heap_inplace_update_and_unlock(relation: RelationData, oldtup: HeapTupleData, tuple: HeapTupleData, buffer: Buffer): void {
  const htup: HeapTupleHeaderData = oldtup.t_data;
  let oldlen: number = 0;
  let newlen: number = 0;
  let dst: Ptr = null;
  let src: Ptr = null;
  let nmsgs: number = 0;
  const invalMessages = [null] as Arr<SharedInvalidationMessage>;
  const RelcacheInitFileInval = [false];
  oldlen = (oldtup.t_len - htup.t_hoff) >>> 0;
  newlen = (tuple.t_len - tuple.t_data.t_hoff) >>> 0;
  if (oldlen !== newlen || htup.t_hoff !== tuple.t_data.t_hoff) {
    throw elog(21, $c, 6747, 'heap_inplace_update_and_unlock')("wrong tuple length");
  }
  dst = htup.$add(htup.t_hoff);
  src = tuple.t_data.$add(tuple.t_data.t_hoff);
  // Like RecordTransactionCommit(), log only if needed
  if (wal_level >= WAL_LEVEL_REPLICA) {
    nmsgs = inplaceGetInvalidationMessages(invalMessages, RelcacheInitFileInval);
  }
  // Unlink relcache init files as needed.  If unlinking, acquire
  // RelCacheInitLock until after associated invalidations.  By doing this
  // in advance, if we checkpoint and then crash between inplace
  // XLogInsert() and inval, we don't rely on StartupXLOG() ->
  // RelationCacheInitFileRemove().  That uses elevel==LOG, so replay would
  // neglect to PANIC on EIO.
  PreInplace_Inval();
  // NO EREPORT(ERROR) from here till changes are complete
  //
  // Our exclusive buffer lock won't stop a reader having already pinned and
  // checked visibility for this tuple. With the usual order of changes
  // (i.e. updating the buffer contents before WAL logging), a reader could
  // observe our not-yet-persistent update to relfrozenxid and update
  // datfrozenxid based on that. A crash in that moment could allow
  // datfrozenxid to overtake relfrozenxid:
  //
  // ["D" is a VACUUM (ONLY_DATABASE_STATS)]
  // ["R" is a VACUUM tbl]
  // D: vac_update_datfrozenxid() -> systable_beginscan(pg_class)
  // D: systable_getnext() returns pg_class tuple of tbl
  // R: memcpy() into pg_class tuple of tbl
  // D: raise pg_database.datfrozenxid, XLogInsert(), finish
  // [crash]
  // [recovery restores datfrozenxid w/o relfrozenxid]
  //
  // We avoid that by using a temporary copy of the buffer to hide our
  // change from other backends until the change has been WAL-logged. We
  // apply our change to the temporary copy and WAL-log it, before modifying
  // the real page. That way any action a reader of the in-place-updated
  // value takes will be WAL logged after this change.
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  MarkBufferDirty(buffer);
  // XLOG stuff
  if (relation.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || relation.rd_createSubid === 0 && relation.rd_firstRelfilelocatorSubid === 0)) {
    const origdata: Ptr = BufferGetBlock(buffer);
    const page: Ptr = BufferGetPage(buffer);
    const lower: number = PageHeaderData.of(page).pd_lower;
    const upper: number = PageHeaderData.of(page).pd_upper;
    let dst_offset_in_block: number = 0;
    const forkno = [0];
    const blkno = [0];
    let recptr: XLogRecPtr = 0;
    const xlrec = xl_heap_inplace.alloc();
    xlrec.offnum = ItemPointerGetOffsetNumber(tuple.t_self);
    xlrec.dbId = MyDatabaseId;
    xlrec.tsId = MyDatabaseTableSpace;
    xlrec.relcacheInitFileInval = RelcacheInitFileInval[0];
    xlrec.nmsgs = nmsgs;
    XLogBeginInsert();
    XLogRegisterData(xlrec, MinSizeOfHeapInplace);
    if (nmsgs !== 0) {
      XLogRegisterData(invalMessages[0], nmsgs * SharedInvalidationMessage.$size >>> 0);
    }
    const copied_buffer = PGAlignedBlock.alloc();
    // register block matching what buffer will look like after changes
    memcpy(copied_buffer.data, origdata, lower);
    memcpy(copied_buffer.data.$add(upper), origdata.$add(upper), BLCKSZ - upper);
    dst_offset_in_block = dst.$o - origdata.$o;
    memcpy(copied_buffer.data.$add(dst_offset_in_block), src, newlen);
    const rlocator = RelFileLocator.alloc();
    BufferGetTag(buffer, rlocator, forkno, blkno);
    XLogRegisterBlock(0, rlocator, forkno[0], blkno[0], copied_buffer.data, REGBUF_STANDARD);
    XLogRegisterBufData(0, src, newlen);
    // inplace updates aren't decoded atm, don't log the origin
    recptr = XLogInsert(RM_HEAP_ID, XLOG_HEAP_INPLACE);
    PageSetLSN(page, recptr);
  }
  memcpy(dst, src, newlen);
  LockBuffer(buffer, BUFFER_LOCK_UNLOCK);
  // Send invalidations to shared queue.  SearchSysCacheLocked1() assumes we
  // do this before UnlockTuple().
  AtInplace_Inval();
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  UnlockTuple(relation, tuple.t_self, InplaceUpdateTupleLock);
  AcceptInvalidationMessages(); // local processing of just-sent inval
  // Queue a transactional inval, for logical decoding and for third-party
  // code that might have been relying on it since long before inplace
  // update adopted immediate invalidation.  See README.tuplock section
  // "Reading inplace-updated columns" for logical decoding details.
  if (Mode !== BootstrapProcessing) {
    CacheInvalidateHeapTuple(relation, tuple, null);
  }
}

/** heap_inplace_unlock - reverse of heap_inplace_lock */
export function heap_inplace_unlock(relation: RelationData, oldtup: HeapTupleData, buffer: Buffer): void {
  LockBuffer(buffer, BUFFER_LOCK_UNLOCK);
  UnlockTuple(relation, oldtup.t_self, InplaceUpdateTupleLock);
  ForgetInplace_Inval();
}

/**
 * FreezeMultiXactId
 *   Determine what to do during freezing when a tuple is marked by a
 *   MultiXactId.
 *
 * "flags" is an output value; it's used to tell caller what to do on return.
 * "pagefrz" is an input/output value, used to manage page level freezing.
 *
 * Possible values that we can set in "flags":
 * FRM_NOOP
 *   don't do anything -- keep existing Xmax
 * FRM_INVALIDATE_XMAX
 *   mark Xmax as InvalidTransactionId and set XMAX_INVALID flag.
 * FRM_RETURN_IS_XID
 *   The Xid return value is a single update Xid to set as xmax.
 * FRM_MARK_COMMITTED
 *   Xmax can be marked as HEAP_XMAX_COMMITTED
 * FRM_RETURN_IS_MULTI
 *   The return value is a new MultiXactId to set as new Xmax.
 *   (caller must obtain proper infomask bits using GetMultiXactIdHintBits)
 *
 * Caller delegates control of page freezing to us.  In practice we always
 * force freezing of caller's page unless FRM_NOOP processing is indicated.
 * We help caller ensure that XIDs < FreezeLimit and MXIDs < MultiXactCutoff
 * can never be left behind.  We freely choose when and how to process each
 * Multi, without ever violating the cutoff postconditions for freezing.
 *
 * It's useful to remove Multis on a proactive timeline (relative to freezing
 * XIDs) to keep MultiXact member SLRU buffer misses to a minimum.  It can also
 * be cheaper in the short run, for us, since we too can avoid SLRU buffer
 * misses through eager processing.
 *
 * NB: Creates a _new_ MultiXactId when FRM_RETURN_IS_MULTI is set, though only
 * when FreezeLimit and/or MultiXactCutoff cutoffs leave us with no choice.
 * This can usually be put off, which is usually enough to avoid it altogether.
 * Allocating new multis during VACUUM should be avoided on general principle;
 * only VACUUM can advance relminmxid, so allocating new Multis here comes with
 * its own special risks.
 *
 * NB: Caller must maintain "no freeze" NewRelfrozenXid/NewRelminMxid trackers
 * using heap_tuple_should_freeze when we haven't forced page-level freezing.
 *
 * NB: Caller should avoid needlessly calling heap_tuple_should_freeze when we
 * have already forced page-level freezing, since that might incur the same
 * SLRU buffer misses that we specifically intended to avoid by freezing.
 */
export function FreezeMultiXactId(multi: MultiXactId, t_infomask: number, cutoffs: VacuumCutoffs, flags: Arr<number>, pagefrz: HeapPageFreeze): TransactionId {
  let newxmax: TransactionId = 0;
  const members = [null] as Arr<MultiXactMember>;
  let nmembers: number = 0;
  let need_replace: boolean = false;
  let nnewmembers: number = 0;
  let newmembers: MultiXactMember = null;
  let has_lockers: boolean = false;
  let update_xid: TransactionId = 0;
  let update_committed: boolean = false;
  let FreezePageRelfrozenXid: TransactionId = 0;
  flags[0] = 0;
  // We should only be called in Multis
  if (multi === 0 || HEAP_LOCKED_UPGRADED(t_infomask)) {
    flags[0] |= FRM_INVALIDATE_XMAX;
    pagefrz.freeze_required = true;
    return InvalidTransactionId;
  } else if (MultiXactIdPrecedes(multi, cutoffs.relminmxid)) {
    throw ereport(21, $c, 6959, 'FreezeMultiXactId')(errcode(16779816), errmsg_internal("found multixact %u from before relminmxid %u", multi, cutoffs.relminmxid));
  } else if (MultiXactIdPrecedes(multi, cutoffs.OldestMxact)) {
    let update_xact: TransactionId = 0;
    // This old multi cannot possibly have members still running, but
    // verify just in case.  If it was a locker only, it can be removed
    // without any further consideration; but if it contained an update,
    // we might need to preserve it.
    if (MultiXactIdIsRunning(multi, HEAP_XMAX_IS_LOCKED_ONLY(t_infomask))) {
      throw ereport(21, $c, 6975, 'FreezeMultiXactId')(errcode(16779816), errmsg_internal("multixact %u from before multi freeze cutoff %u found to be still running", multi, cutoffs.OldestMxact));
    }
    if (HEAP_XMAX_IS_LOCKED_ONLY(t_infomask)) {
      flags[0] |= FRM_INVALIDATE_XMAX;
      pagefrz.freeze_required = true;
      return InvalidTransactionId;
    }
    // replace multi with single XID for its updater?
    update_xact = MultiXactIdGetUpdateXid(multi, t_infomask);
    if (TransactionIdPrecedes(update_xact, cutoffs.relfrozenxid)) {
      throw ereport(21, $c, 6990, 'FreezeMultiXactId')(errcode(16779816), errmsg_internal("multixact %u contains update XID %u from before relfrozenxid %u", multi, update_xact, cutoffs.relfrozenxid));
    } else if (TransactionIdPrecedes(update_xact, cutoffs.OldestXmin)) {
      // Updater XID has to have aborted (otherwise the tuple would have
      // been pruned away instead, since updater XID is < OldestXmin).
      // Just remove xmax.
      if (TransactionIdDidCommit(update_xact)) {
        throw ereport(21, $c, 7003, 'FreezeMultiXactId')(errcode(16779816), errmsg_internal("multixact %u contains committed update XID %u from before removable cutoff %u", multi, update_xact, cutoffs.OldestXmin));
      }
      flags[0] |= FRM_INVALIDATE_XMAX;
      pagefrz.freeze_required = true;
      return InvalidTransactionId;
    }
    // Have to keep updater XID as new xmax
    flags[0] |= FRM_RETURN_IS_XID;
    pagefrz.freeze_required = true;
    return update_xact;
  }
  // Some member(s) of this Multi may be below FreezeLimit xid cutoff, so we
  // need to walk the whole members array to figure out what to do, if
  // anything.
  nmembers = GetMultiXactIdMembers(multi, members, false, HEAP_XMAX_IS_LOCKED_ONLY(t_infomask));
  if (nmembers <= 0) {
    // Nothing worth keeping
    flags[0] |= FRM_INVALIDATE_XMAX;
    pagefrz.freeze_required = true;
    return InvalidTransactionId;
  }
  // The FRM_NOOP case is the only case where we might need to ratchet back
  // FreezePageRelfrozenXid or FreezePageRelminMxid.  It is also the only
  // case where our caller might ratchet back its NoFreezePageRelfrozenXid
  // or NoFreezePageRelminMxid "no freeze" trackers to deal with a multi.
  // FRM_NOOP handling should result in the NewRelfrozenXid/NewRelminMxid
  // trackers managed by VACUUM being ratcheting back by xmax to the degree
  // required to make it safe to leave xmax undisturbed, independent of
  // whether or not page freezing is triggered somewhere else.
  //
  // Our policy is to force freezing in every case other than FRM_NOOP,
  // which obviates the need to maintain either set of trackers, anywhere.
  // Every other case will reliably execute a freeze plan for xmax that
  // either replaces xmax with an XID/MXID >= OldestXmin/OldestMxact, or
  // sets xmax to an InvalidTransactionId XID, rendering xmax fully frozen.
  // (VACUUM's NewRelfrozenXid/NewRelminMxid trackers are initialized with
  // OldestXmin/OldestMxact, so later values never need to be tracked here.)
  need_replace = false;
  FreezePageRelfrozenXid = pagefrz.FreezePageRelfrozenXid;
  for (let i: number = 0; i < nmembers; i++) {
    const xid: TransactionId = MultiXactMember.at(members[0], i).xid;
    if (TransactionIdPrecedes(xid, cutoffs.FreezeLimit)) {
      // Can't violate the FreezeLimit postcondition
      need_replace = true;
      break;
    }
    if (TransactionIdPrecedes(xid, FreezePageRelfrozenXid)) {
      FreezePageRelfrozenXid = xid;
    }
  }
  // Can't violate the MultiXactCutoff postcondition, either
  if (!need_replace) {
    need_replace = MultiXactIdPrecedes(multi, cutoffs.MultiXactCutoff);
  }
  if (!need_replace) {
    // vacuumlazy.c might ratchet back NewRelminMxid, NewRelfrozenXid, or
    // both together to make it safe to retain this particular multi after
    // freezing its page
    flags[0] |= FRM_NOOP;
    pagefrz.FreezePageRelfrozenXid = FreezePageRelfrozenXid;
    if (MultiXactIdPrecedes(multi, pagefrz.FreezePageRelminMxid)) {
      pagefrz.FreezePageRelminMxid = multi;
    }
    pfree(members[0]);
    return multi;
  }
  // Do a more thorough second pass over the multi to figure out which
  // member XIDs actually need to be kept.  Checking the precise status of
  // individual members might even show that we don't need to keep anything.
  // That is quite possible even though the Multi must be >= OldestMxact,
  // since our second pass only keeps member XIDs when it's truly necessary;
  // even member XIDs >= OldestXmin often won't be kept by second pass.
  nnewmembers = 0;
  newmembers = MultiXactMember.palloc(MultiXactMember.$size * nmembers);
  has_lockers = false;
  update_xid = InvalidTransactionId;
  update_committed = false;
  // Determine whether to keep each member xid, or to ignore it instead
  for (let i: number = 0; i < nmembers; i++) {
    const xid: TransactionId = MultiXactMember.at(members[0], i).xid;
    const mstatus: MultiXactStatus = MultiXactMember.at(members[0], i).status;
    if (!(mstatus > MultiXactStatusForUpdate)) {
      // Locker XID (not updater XID).  We only keep lockers that are
      // still running.
      if (TransactionIdIsCurrentTransactionId(xid) || TransactionIdIsInProgress(xid)) {
        if (TransactionIdPrecedes(xid, cutoffs.OldestXmin)) {
          throw ereport(21, $c, 7124, 'FreezeMultiXactId')(errcode(16779816), errmsg_internal("multixact %u contains running locker XID %u from before removable cutoff %u", multi, xid, cutoffs.OldestXmin));
        }
        setPlain(MultiXactMember.at(newmembers, nnewmembers++), MultiXactMember.at(members[0], i), 8);
        has_lockers = true;
      }
      continue;
    }
    // Updater XID (not locker XID).  Should we keep it?
    //
    // Since the tuple wasn't totally removed when vacuum pruned, the
    // update Xid cannot possibly be older than OldestXmin cutoff unless
    // the updater XID aborted.  If the updater transaction is known
    // aborted or crashed then it's okay to ignore it, otherwise not.
    //
    // In any case the Multi should never contain two updaters, whatever
    // their individual commit status.  Check for that first, in passing.
    if (update_xid !== 0) {
      throw ereport(21, $c, 7148, 'FreezeMultiXactId')(errcode(16779816), errmsg_internal("multixact %u has two or more updating members", multi), errdetail_internal("First updater XID=%u second updater XID=%u.", update_xid, xid));
    }
    // As with all tuple visibility routines, it's critical to test
    // TransactionIdIsInProgress before TransactionIdDidCommit, because of
    // race conditions explained in detail in heapam_visibility.c.
    if (TransactionIdIsCurrentTransactionId(xid) || TransactionIdIsInProgress(xid)) {
      update_xid = xid;
    } else if (TransactionIdDidCommit(xid)) {
      // The transaction committed, so we can tell caller to set
      // HEAP_XMAX_COMMITTED.  (We can only do this because we know the
      // transaction is not running.)
      update_committed = true;
      update_xid = xid;
    } else {
      // Not in progress, not committed -- must be aborted or crashed;
      // we can ignore it.
      continue;
    }
    // We determined that updater must be kept -- add it to pending new
    // members list
    if (TransactionIdPrecedes(xid, cutoffs.OldestXmin)) {
      throw ereport(21, $c, 7187, 'FreezeMultiXactId')(errcode(16779816), errmsg_internal("multixact %u contains committed update XID %u from before removable cutoff %u", multi, xid, cutoffs.OldestXmin));
    }
    setPlain(MultiXactMember.at(newmembers, nnewmembers++), MultiXactMember.at(members[0], i), 8);
  }
  pfree(members[0]);
  // Determine what to do with caller's multi based on information gathered
  // during our second pass
  if (nnewmembers === 0) {
    // Nothing worth keeping
    flags[0] |= FRM_INVALIDATE_XMAX;
    newxmax = InvalidTransactionId;
  } else if (update_xid !== 0 && !has_lockers) {
    // If there's a single member and it's an update, pass it back alone
    // without creating a new Multi.  (XXX we could do this when there's a
    // single remaining locker, too, but that would complicate the API too
    // much; moreover, the case with the single updater is more
    // interesting, because those are longer-lived.)
    flags[0] |= FRM_RETURN_IS_XID;
    if (update_committed) {
      flags[0] |= FRM_MARK_COMMITTED;
    }
    newxmax = update_xid;
  } else {
    // Create a new multixact with the surviving members of the previous
    // one, to set as new Xmax in the tuple
    newxmax = MultiXactIdCreateFromMembers(nnewmembers, newmembers);
    flags[0] |= FRM_RETURN_IS_MULTI;
  }
  pfree(newmembers);
  pagefrz.freeze_required = true;
  return newxmax;
}

/**
 * heap_prepare_freeze_tuple
 *
 * Check to see whether any of the XID fields of a tuple (xmin, xmax, xvac)
 * are older than the OldestXmin and/or OldestMxact freeze cutoffs.  If so,
 * setup enough state (in the *frz output argument) to enable caller to
 * process this tuple as part of freezing its page, and return true.  Return
 * false if nothing can be changed about the tuple right now.
 *
 * FreezePageConflictXid is advanced only for xmin/xvac freezing, not for xmax
 * changes. We only remove xmax state here when it is lock-only, or when the
 * updater XID (including an updater member of a MultiXact) must be aborted;
 * otherwise, the tuple would already be removable. Neither case affects
 * visibility on a standby.
 *
 * Also sets *totally_frozen to true if the tuple will be totally frozen once
 * caller executes returned freeze plan (or if the tuple was already totally
 * frozen by an earlier VACUUM).  This indicates that there are no remaining
 * XIDs or MultiXactIds that will need to be processed by a future VACUUM.
 *
 * VACUUM caller must assemble HeapTupleFreeze freeze plan entries for every
 * tuple that we returned true for, and then execute freezing.  Caller must
 * initialize pagefrz fields for page as a whole before first call here for
 * each heap page.
 *
 * VACUUM caller decides on whether or not to freeze the page as a whole.
 * We'll often prepare freeze plans for a page that caller just discards.
 * However, VACUUM doesn't always get to make a choice; it must freeze when
 * pagefrz.freeze_required is set, to ensure that any XIDs < FreezeLimit (and
 * MXIDs < MultiXactCutoff) can never be left behind.  We help to make sure
 * that VACUUM always follows that rule.
 *
 * We sometimes force freezing of xmax MultiXactId values long before it is
 * strictly necessary to do so just to ensure the FreezeLimit postcondition.
 * It's worth processing MultiXactIds proactively when it is cheap to do so,
 * and it's convenient to make that happen by piggy-backing it on the "force
 * freezing" mechanism.  Conversely, we sometimes delay freezing MultiXactIds
 * because it is expensive right now (though only when it's still possible to
 * do so without violating the FreezeLimit/MultiXactCutoff postcondition).
 *
 * It is assumed that the caller has checked the tuple with
 * HeapTupleSatisfiesVacuum() and determined that it is not HEAPTUPLE_DEAD
 * (else we should be removing the tuple, not freezing it).
 *
 * NB: This function has side effects: it might allocate a new MultiXactId.
 * It will be set as tuple's new xmax when our *frz output is processed within
 * heap_execute_freeze_tuple later on.  If the tuple is in a shared buffer
 * then caller had better have an exclusive lock on it already.
 */
export function heap_prepare_freeze_tuple(tuple: HeapTupleHeaderData, cutoffs: VacuumCutoffs, pagefrz: HeapPageFreeze, frz: HeapTupleFreeze, totally_frozen: Arr<boolean>): boolean {
  let xmin_already_frozen: boolean = false;
  let xmax_already_frozen: boolean = false;
  let freeze_xmin: boolean = false;
  let replace_xvac: boolean = false;
  let replace_xmax: boolean = false;
  let freeze_xmax: boolean = false;
  let xid: TransactionId = 0;
  frz.xmax = HeapTupleHeaderGetRawXmax(tuple);
  frz.t_infomask2 = tuple.t_infomask2;
  frz.t_infomask = tuple.t_infomask;
  frz.frzflags = 0;
  frz.checkflags = 0;
  // Process xmin, while keeping track of whether it's already frozen, or
  // will become frozen iff our freeze plan is executed by caller (could be
  // neither).
  xid = HeapTupleHeaderGetXmin(tuple);
  if (!(xid >= 3)) {
    xmin_already_frozen = true;
  } else {
    if (TransactionIdPrecedes(xid, cutoffs.relfrozenxid)) {
      throw ereport(21, $c, 7317, 'heap_prepare_freeze_tuple')(errcode(16779816), errmsg_internal("found xmin %u from before relfrozenxid %u", xid, cutoffs.relfrozenxid));
    }
    // Will set freeze_xmin flags in freeze plan below
    freeze_xmin = TransactionIdPrecedes(xid, cutoffs.OldestXmin);
    // Verify that xmin committed if and when freeze plan is executed
    if (freeze_xmin) {
      frz.checkflags |= HEAP_FREEZE_CHECK_XMIN_COMMITTED;
      if (TransactionIdFollows(xid, pagefrz.FreezePageConflictXid)) {
        pagefrz.FreezePageConflictXid = xid;
      }
    }
  }
  // Old-style VACUUM FULL is gone, but we have to process xvac for as long
  // as we support having MOVED_OFF/MOVED_IN tuples in the database
  xid = HeapTupleHeaderGetXvac(tuple);
  if (xid >= 3) {
    // For Xvac, we always freeze proactively.  This allows totally_frozen
    // tracking to ignore xvac.
    replace_xvac = pagefrz.freeze_required = true;
    if (TransactionIdFollows(xid, pagefrz.FreezePageConflictXid)) {
      pagefrz.FreezePageConflictXid = xid;
    }
    // Will set replace_xvac flags in freeze plan below
  }
  // Now process xmax
  xid = frz.xmax;
  if (tuple.t_infomask & HEAP_XMAX_IS_MULTI) {
    // Raw xmax is a MultiXactId
    let newxmax: TransactionId = 0;
    const flags = [0];
    // We will either remove xmax completely (in the "freeze_xmax" path),
    // process xmax by replacing it (in the "replace_xmax" path), or
    // perform no-op xmax processing.  The only constraint is that the
    // FreezeLimit/MultiXactCutoff postcondition must never be violated.
    newxmax = FreezeMultiXactId(xid, tuple.t_infomask, cutoffs, flags, pagefrz);
    if (flags[0] & FRM_NOOP) {
      // xmax is a MultiXactId, and nothing about it changes for now.
      // This is the only case where 'freeze_required' won't have been
      // set for us by FreezeMultiXactId, as well as the only case where
      // neither freeze_xmax nor replace_xmax are set (given a multi).
      //
      // This is a no-op, but the call to FreezeMultiXactId might have
      // ratcheted back NewRelfrozenXid and/or NewRelminMxid trackers
      // for us (the "freeze page" variants, specifically).  That'll
      // make it safe for our caller to freeze the page later on, while
      // leaving this particular xmax undisturbed.
      //
      // FreezeMultiXactId is _not_ responsible for the "no freeze"
      // NewRelfrozenXid/NewRelminMxid trackers, though -- that's our
      // job.  A call to heap_tuple_should_freeze for this same tuple
      // will take place below if 'freeze_required' isn't set already.
      // (This repeats work from FreezeMultiXactId, but allows "no
      // freeze" tracker maintenance to happen in only one place.)
    } else if (flags[0] & FRM_RETURN_IS_XID) {
      // xmax will become an updater Xid (original MultiXact's updater
      // member Xid will be carried forward as a simple Xid in Xmax).
      // NB -- some of these transformations are only valid because we
      // know the return Xid is a tuple updater (i.e. not merely a
      // locker.) Also note that the only reason we don't explicitly
      // worry about HEAP_KEYS_UPDATED is because it lives in
      // t_infomask2 rather than t_infomask.
      frz.t_infomask &= ~HEAP_XMAX_BITS;
      frz.xmax = newxmax;
      if (flags[0] & FRM_MARK_COMMITTED) {
        frz.t_infomask |= HEAP_XMAX_COMMITTED;
      }
      replace_xmax = true;
    } else if (flags[0] & FRM_RETURN_IS_MULTI) {
      const newbits = [0];
      const newbits2 = [0];
      // xmax is an old MultiXactId that we have to replace with a new
      // MultiXactId, to carry forward two or more original member XIDs.
      // We can't use GetMultiXactIdHintBits directly on the new multi
      // here; that routine initializes the masks to all zeroes, which
      // would lose other bits we need.  Doing it this way ensures all
      // unrelated bits remain untouched.
      frz.t_infomask &= ~HEAP_XMAX_BITS;
      frz.t_infomask2 &= ~HEAP_KEYS_UPDATED;
      GetMultiXactIdHintBits(newxmax, newbits, newbits2);
      frz.t_infomask |= newbits[0];
      frz.t_infomask2 |= newbits2[0];
      frz.xmax = newxmax;
      replace_xmax = true;
    } else {
      // Freeze plan for tuple "freezes xmax" in the strictest sense:
      // it'll leave nothing in xmax (neither an Xid nor a MultiXactId).
      // Will set freeze_xmax flags in freeze plan below
      freeze_xmax = true;
    }
    // MultiXactId processing forces freezing (barring FRM_NOOP case)
  } else if (xid >= 3) {
    // Raw xmax is normal XID
    if (TransactionIdPrecedes(xid, cutoffs.relfrozenxid)) {
      throw ereport(21, $c, 7463, 'heap_prepare_freeze_tuple')(errcode(16779816), errmsg_internal("found xmax %u from before relfrozenxid %u", xid, cutoffs.relfrozenxid));
    }
    // Will set freeze_xmax flags in freeze plan below
    freeze_xmax = TransactionIdPrecedes(xid, cutoffs.OldestXmin);
    // Verify that xmax aborted if and when freeze plan is executed,
    // provided it's from an update. (A lock-only xmax can be removed
    // independent of this, since the lock is released at xact end.)
    if (freeze_xmax && !HEAP_XMAX_IS_LOCKED_ONLY(tuple.t_infomask)) {
      frz.checkflags |= HEAP_FREEZE_CHECK_XMAX_ABORTED;
    }
  } else if (xid === 0) {
    // Raw xmax is InvalidTransactionId XID
    xmax_already_frozen = true;
  } else {
    throw ereport(21, $c, 7486, 'heap_prepare_freeze_tuple')(errcode(16779816), errmsg_internal("found raw xmax %u (infomask 0x%04x) not invalid and not multi", xid, tuple.t_infomask));
  }
  if (freeze_xmin) {
    frz.t_infomask |= HEAP_XMIN_FROZEN;
  }
  if (replace_xvac) {
    // If a MOVED_OFF tuple is not dead, the xvac transaction must have
    // failed; whereas a non-dead MOVED_IN tuple must mean the xvac
    // transaction succeeded.
    if (tuple.t_infomask & HEAP_MOVED_OFF) {
      frz.frzflags |= XLH_INVALID_XVAC;
    } else {
      frz.frzflags |= XLH_FREEZE_XVAC;
    }
  }
  if (replace_xmax) {
    // Already set replace_xmax flags in freeze plan earlier
  }
  if (freeze_xmax) {
    frz.xmax = InvalidTransactionId;
    // The tuple might be marked either XMAX_INVALID or XMAX_COMMITTED +
    // LOCKED.  Normalize to INVALID just to be sure no one gets confused.
    // Also get rid of the HEAP_KEYS_UPDATED bit.
    frz.t_infomask &= ~HEAP_XMAX_BITS;
    frz.t_infomask |= HEAP_XMAX_INVALID;
    frz.t_infomask2 &= ~HEAP_HOT_UPDATED;
    frz.t_infomask2 &= ~HEAP_KEYS_UPDATED;
  }
  // Determine if this tuple is already totally frozen, or will become
  // totally frozen (provided caller executes freeze plans for the page)
  totally_frozen[0] = (freeze_xmin || xmin_already_frozen) && (freeze_xmax || xmax_already_frozen);
  if (!pagefrz.freeze_required && !(xmin_already_frozen && xmax_already_frozen)) {
    // So far no previous tuple from the page made freezing mandatory.
    // Does this tuple force caller to freeze the entire page?
    pagefrz.freeze_required = heap_tuple_should_freeze(tuple, cutoffs, pagefrz.NoFreezePageRelfrozenXid$, pagefrz.NoFreezePageRelminMxid$);
  }
  // Tell caller if this tuple has a usable freeze plan set in *frz
  return freeze_xmin || replace_xvac || replace_xmax || freeze_xmax;
}

/**
 * Perform xmin/xmax XID status sanity checks before actually executing freeze
 * plans.
 *
 * heap_prepare_freeze_tuple doesn't perform these checks directly because
 * pg_xact lookups are relatively expensive.  They shouldn't be repeated by
 * successive VACUUMs that each decide against freezing the same page.
 */
export function heap_pre_freeze_checks(buffer: Buffer, tuples: HeapTupleFreeze, ntuples: number): void {
  const page: Ptr = BufferGetPage(buffer);
  for (let i: number = 0; i < ntuples; i++) {
    const frz: HeapTupleFreeze = HeapTupleFreeze.at(tuples, i);
    const itemid: ItemIdData = PageGetItemId(page, frz.offset);
    let htup: HeapTupleHeaderData = null;
    htup = HeapTupleHeaderData.of(PageGetItem(page, itemid));
    // Deliberately avoid relying on tuple hint bits here
    if (frz.checkflags & HEAP_FREEZE_CHECK_XMIN_COMMITTED) {
      const xmin: TransactionId = HeapTupleHeaderGetRawXmin(htup);
      if (!TransactionIdDidCommit(xmin)) {
        throw ereport(21, $c, 7587, 'heap_pre_freeze_checks')(errcode(16779816), errmsg_internal("uncommitted xmin %u needs to be frozen", xmin));
      }
    }
    // TransactionIdDidAbort won't work reliably in the presence of XIDs
    // left behind by transactions that were in progress during a crash,
    // so we can only check that xmax didn't commit
    if (frz.checkflags & HEAP_FREEZE_CHECK_XMAX_ABORTED) {
      const xmax: TransactionId = HeapTupleHeaderGetRawXmax(htup);
      if (TransactionIdDidCommit(xmax)) {
        throw ereport(21, $c, 7604, 'heap_pre_freeze_checks')(errcode(16779816), errmsg_internal("cannot freeze committed xmax %u", xmax));
      }
    }
  }
}

/**
 * Helper which executes freezing of one or more heap tuples on a page on
 * behalf of caller.  Caller passes an array of tuple plans from
 * heap_prepare_freeze_tuple.  Caller must set 'offset' in each plan for us.
 * Must be called in a critical section that also marks the buffer dirty and,
 * if needed, emits WAL.
 */
export function heap_freeze_prepared_tuples(buffer: Buffer, tuples: HeapTupleFreeze, ntuples: number): void {
  const page: Ptr = BufferGetPage(buffer);
  for (let i: number = 0; i < ntuples; i++) {
    const frz: HeapTupleFreeze = HeapTupleFreeze.at(tuples, i);
    const itemid: ItemIdData = PageGetItemId(page, frz.offset);
    let htup: HeapTupleHeaderData = null;
    htup = HeapTupleHeaderData.of(PageGetItem(page, itemid));
    heap_execute_freeze_tuple(htup, frz);
  }
}

/**
 * heap_freeze_tuple
 *   Freeze tuple in place, without WAL logging.
 *
 * Useful for callers like CLUSTER that perform their own WAL logging.
 */
export function heap_freeze_tuple(tuple: HeapTupleHeaderData, relfrozenxid: TransactionId, relminmxid: TransactionId, FreezeLimit: TransactionId, MultiXactCutoff: TransactionId): boolean {
  let do_freeze: boolean = false;
  const totally_frozen = [false];
  const cutoffs = new VacuumCutoffs();
  cutoffs.relfrozenxid = relfrozenxid;
  cutoffs.relminmxid = relminmxid;
  cutoffs.OldestXmin = FreezeLimit;
  cutoffs.OldestMxact = MultiXactCutoff;
  cutoffs.FreezeLimit = FreezeLimit;
  cutoffs.MultiXactCutoff = MultiXactCutoff;
  const pagefrz = new HeapPageFreeze();
  pagefrz.freeze_required = true;
  pagefrz.FreezePageRelfrozenXid = FreezeLimit;
  pagefrz.FreezePageRelminMxid = MultiXactCutoff;
  pagefrz.FreezePageConflictXid = InvalidTransactionId;
  pagefrz.NoFreezePageRelfrozenXid = FreezeLimit;
  pagefrz.NoFreezePageRelminMxid = MultiXactCutoff;
  const frz = new HeapTupleFreeze();
  do_freeze = heap_prepare_freeze_tuple(tuple, cutoffs, pagefrz, frz, totally_frozen);
  // Note that because this is not a WAL-logged operation, we don't need to
  // fill in the offset in the freeze record.
  if (do_freeze) {
    heap_execute_freeze_tuple(tuple, frz);
  }
  return do_freeze;
}

/**
 * For a given MultiXactId, return the hint bits that should be set in the
 * tuple's infomask.
 *
 * Normally this should be called for a multixact that was just created, and
 * so is on our local cache, so the GetMembers call is fast.
 */
export function GetMultiXactIdHintBits(multi: MultiXactId, new_infomask: Arr<number>, new_infomask2: Arr<number>): void {
  let nmembers: number = 0;
  const members = [null] as Arr<MultiXactMember>;
  let i: number = 0;
  let bits: number = HEAP_XMAX_IS_MULTI;
  let bits2: number = 0;
  let has_update: boolean = false;
  let strongest: LockTupleMode = LockTupleKeyShare;
  // We only use this in multis we just created, so they cannot be values
  // pre-pg_upgrade.
  nmembers = GetMultiXactIdMembers(multi, members, false, false);
  for (i = 0; i < nmembers; i++) {
    let mode: LockTupleMode = 0;
    // Remember the strongest lock mode held by any member of the
    // multixact.
    mode = MultiXactStatusLock[MultiXactMember.at(members[0], i).status] >>> 0;
    if (mode > strongest) {
      strongest = mode;
    }
    // See what other bits we need
    switch (MultiXactMember.at(members[0], i).status) {
      case MultiXactStatusForKeyShare:
      case MultiXactStatusForShare:
      case MultiXactStatusForNoKeyUpdate:
        break;
      case MultiXactStatusForUpdate:
        bits2 |= HEAP_KEYS_UPDATED;
        break;
      case MultiXactStatusNoKeyUpdate:
        has_update = true;
        break;
      case MultiXactStatusUpdate:
        bits2 |= HEAP_KEYS_UPDATED;
        has_update = true;
        break;
    }
  }
  if (strongest === LockTupleExclusive || strongest === LockTupleNoKeyExclusive) {
    bits |= HEAP_XMAX_EXCL_LOCK;
  } else if (strongest === LockTupleShare) {
    bits |= HEAP_XMAX_SHR_LOCK;
  } else if (strongest === LockTupleKeyShare) {
    bits |= HEAP_XMAX_KEYSHR_LOCK;
  }
  if (!has_update) {
    bits |= HEAP_XMAX_LOCK_ONLY;
  }
  if (nmembers > 0) {
    pfree(members[0]);
  }
  new_infomask[0] = bits;
  new_infomask2[0] = bits2;
}

/**
 * MultiXactIdGetUpdateXid
 *
 * Given a multixact Xmax and corresponding infomask, which does not have the
 * HEAP_XMAX_LOCK_ONLY bit set, obtain and return the Xid of the updating
 * transaction.
 *
 * Caller is expected to check the status of the updating transaction, if
 * necessary.
 */
export function MultiXactIdGetUpdateXid(xmax: TransactionId, t_infomask: number): TransactionId {
  let update_xact: TransactionId = InvalidTransactionId;
  const members = [null] as Arr<MultiXactMember>;
  let nmembers: number = 0;
  // Since we know the LOCK_ONLY bit is not set, this cannot be a multi from
  // pre-pg_upgrade.
  nmembers = GetMultiXactIdMembers(xmax, members, false, false);
  if (nmembers > 0) {
    let i: number = 0;
    for (i = 0; i < nmembers; i++) {
      // Ignore lockers
      if (!(MultiXactMember.at(members[0], i).status > MultiXactStatusForUpdate)) {
        continue;
      }
      // there can be at most one updater
      update_xact = MultiXactMember.at(members[0], i).xid;
      // in an assert-enabled build, walk the whole array to ensure
      // there's no other updater.
      break;
    }
    pfree(members[0]);
  }
  return update_xact;
}

/**
 * HeapTupleGetUpdateXid
 *   As above, but use a HeapTupleHeader
 *
 * See also HeapTupleHeaderGetUpdateXid, which can be used without previously
 * checking the hint bits.
 */
export function HeapTupleGetUpdateXid(tup: HeapTupleHeaderData): TransactionId {
  return MultiXactIdGetUpdateXid(HeapTupleHeaderGetRawXmax(tup), tup.t_infomask);
}

/**
 * Does the given multixact conflict with the current transaction grabbing a
 * tuple lock of the given strength?
 *
 * The passed infomask pairs up with the given multixact in the tuple header.
 *
 * If current_is_member is not NULL, it is set to 'true' if the current
 * transaction is a member of the given multixact.
 */
export function DoesMultiXactIdConflict(multi: MultiXactId, infomask: number, lockmode: LockTupleMode, current_is_member: Arr<boolean>): boolean {
  let nmembers: number = 0;
  const members = [null] as Arr<MultiXactMember>;
  let result: boolean = false;
  const wanted: LOCKMODE = tupleLockExtraInfo[lockmode].hwlock;
  if (HEAP_LOCKED_UPGRADED(infomask)) {
    return false;
  }
  nmembers = GetMultiXactIdMembers(multi, members, false, HEAP_XMAX_IS_LOCKED_ONLY(infomask));
  if (nmembers >= 0) {
    let i: number = 0;
    for (i = 0; i < nmembers; i++) {
      let memxid: TransactionId = 0;
      let memlockmode: LOCKMODE = 0;
      if (result && (current_is_member === null || current_is_member[0])) {
        break;
      }
      memlockmode = tupleLockExtraInfo[MultiXactStatusLock[MultiXactMember.at(members[0], i).status]].hwlock;
      // ignore members from current xact (but track their presence)
      memxid = MultiXactMember.at(members[0], i).xid;
      if (TransactionIdIsCurrentTransactionId(memxid)) {
        if (current_is_member !== null) {
          current_is_member[0] = true;
        }
        continue;
      } else if (result) {
        continue;
      }
      // ignore members that don't conflict with the lock we want
      if (!DoLockModesConflict(memlockmode, wanted)) {
        continue;
      }
      if (MultiXactMember.at(members[0], i).status > MultiXactStatusForUpdate) {
        // ignore aborted (or crashed) updaters
        if (!TransactionIdIsInProgress(memxid) && !TransactionIdDidCommit(memxid)) {
          continue;
        }
      } else {
        // ignore lockers-only that are no longer in progress
        if (!TransactionIdIsInProgress(memxid)) {
          continue;
        }
      }
      // Whatever remains are either live lockers that conflict with our
      // wanted lock, and updaters that are not aborted.  Those conflict
      // with what we want.  Set up to return true, but keep going to
      // look for the current transaction among the multixact members,
      // if needed.
      result = true;
    }
    pfree(members[0]);
  }
  return result;
}

/**
 * Do_MultiXactIdWait
 *   Actual implementation for the two functions below.
 *
 * 'multi', 'status' and 'infomask' indicate what to sleep on (the status is
 * needed to ensure we only sleep on conflicting members, and the infomask is
 * used to optimize multixact access in case it's a lock-only multi); 'nowait'
 * indicates whether to use conditional lock acquisition, to allow callers to
 * fail if lock is unavailable.  'rel', 'ctid' and 'oper' are used to set up
 * context information for error messages.  'remaining', if not NULL, receives
 * the number of members that are still running, including any (non-aborted)
 * subtransactions of our own transaction.  'logLockFailure' indicates whether
 * to log details when a lock acquisition fails with 'nowait' enabled.
 *
 * We do this by sleeping on each member using XactLockTableWait.  Any
 * members that belong to the current backend are *not* waited for, however;
 * this would not merely be useless but would lead to Assert failure inside
 * XactLockTableWait.  By the time this returns, it is certain that all
 * transactions *of other backends* that were members of the MultiXactId
 * that conflict with the requested status are dead (and no new ones can have
 * been added, since it is not legal to add members to an existing
 * MultiXactId).
 *
 * But by the time we finish sleeping, someone else may have changed the Xmax
 * of the containing tuple, so the caller needs to iterate on us somehow.
 *
 * Note that in case we return false, the number of remaining members is
 * not to be trusted.
 */
export function Do_MultiXactIdWait(multi: MultiXactId, status: MultiXactStatus, infomask: number, nowait: boolean, rel: RelationData, ctid: ItemPointerData, oper: XLTW_Oper, remaining: Arr<number>, logLockFailure: boolean): boolean {
  let result: boolean = true;
  const members = [null] as Arr<MultiXactMember>;
  let nmembers: number = 0;
  let remain: number = 0;
  // for pre-pg_upgrade tuples, no need to sleep at all
  nmembers = HEAP_LOCKED_UPGRADED(infomask) ? -1 : GetMultiXactIdMembers(multi, members, false, HEAP_XMAX_IS_LOCKED_ONLY(infomask));
  if (nmembers >= 0) {
    let i: number = 0;
    for (i = 0; i < nmembers; i++) {
      const memxid: TransactionId = MultiXactMember.at(members[0], i).xid;
      const memstatus: MultiXactStatus = MultiXactMember.at(members[0], i).status;
      if (TransactionIdIsCurrentTransactionId(memxid)) {
        remain++;
        continue;
      }
      if (!DoLockModesConflict(tupleLockExtraInfo[MultiXactStatusLock[memstatus]].hwlock, tupleLockExtraInfo[MultiXactStatusLock[status]].hwlock)) {
        if (remaining !== null && TransactionIdIsInProgress(memxid)) {
          remain++;
        }
        continue;
      }
      // This member conflicts with our multi, so we have to sleep (or
      // return failure, if asked to avoid waiting.)
      //
      // Note that we don't set up an error context callback ourselves,
      // but instead we pass the info down to XactLockTableWait.  This
      // might seem a bit wasteful because the context is set up and
      // tore down for each member of the multixact, but in reality it
      // should be barely noticeable, and it avoids duplicate code.
      if (nowait) {
        result = ConditionalXactLockTableWait(memxid, logLockFailure);
        if (!result) {
          break;
        }
      } else {
        XactLockTableWait(memxid, rel, ctid, oper);
      }
    }
    pfree(members[0]);
  }
  if (remaining) {
    remaining[0] = remain;
  }
  return result;
}

/**
 * MultiXactIdWait
 *   Sleep on a MultiXactId.
 *
 * By the time we finish sleeping, someone else may have changed the Xmax
 * of the containing tuple, so the caller needs to iterate on us somehow.
 *
 * We return (in *remaining, if not NULL) the number of members that are still
 * running, including any (non-aborted) subtransactions of our own transaction.
 */
export function MultiXactIdWait(multi: MultiXactId, status: MultiXactStatus, infomask: number, rel: RelationData, ctid: ItemPointerData, oper: XLTW_Oper, remaining: Arr<number>): void {
  Do_MultiXactIdWait(multi, status, infomask, false, rel, ctid, oper, remaining, false);
}

/**
 * ConditionalMultiXactIdWait
 *   As above, but only lock if we can get the lock without blocking.
 *
 * By the time we finish sleeping, someone else may have changed the Xmax
 * of the containing tuple, so the caller needs to iterate on us somehow.
 *
 * If the multixact is now all gone, return true.  Returns false if some
 * transactions might still be running.
 *
 * We return (in *remaining, if not NULL) the number of members that are still
 * running, including any (non-aborted) subtransactions of our own transaction.
 */
export function ConditionalMultiXactIdWait(multi: MultiXactId, status: MultiXactStatus, infomask: number, rel: RelationData, remaining: Arr<number>, logLockFailure: boolean): boolean {
  return Do_MultiXactIdWait(multi, status, infomask, true, rel, null, XLTW_None, remaining, logLockFailure);
}

/**
 * heap_tuple_needs_eventual_freeze
 *
 * Check to see whether any of the XID fields of a tuple (xmin, xmax, xvac)
 * will eventually require freezing (if tuple isn't removed by pruning first).
 */
export function heap_tuple_needs_eventual_freeze(tuple: HeapTupleHeaderData): boolean {
  let xid: TransactionId = 0;
  // If xmin is a normal transaction ID, this tuple is definitely not
  // frozen.
  xid = HeapTupleHeaderGetXmin(tuple);
  if (xid >= 3) {
    return true;
  }
  // If xmax is a valid xact or multixact, this tuple is also not frozen.
  if (tuple.t_infomask & HEAP_XMAX_IS_MULTI) {
    let multi: MultiXactId = 0;
    multi = HeapTupleHeaderGetRawXmax(tuple);
    if (multi !== 0) {
      return true;
    }
  } else {
    xid = HeapTupleHeaderGetRawXmax(tuple);
    if (xid >= 3) {
      return true;
    }
  }
  if (tuple.t_infomask & HEAP_MOVED) {
    xid = HeapTupleHeaderGetXvac(tuple);
    if (xid >= 3) {
      return true;
    }
  }
  return false;
}

/**
 * heap_tuple_should_freeze
 *
 * Return value indicates if heap_prepare_freeze_tuple sibling function would
 * (or should) force freezing of the heap page that contains caller's tuple.
 * Tuple header XIDs/MXIDs < FreezeLimit/MultiXactCutoff trigger freezing.
 * This includes (xmin, xmax, xvac) fields, as well as MultiXact member XIDs.
 *
 * The *NoFreezePageRelfrozenXid and *NoFreezePageRelminMxid input/output
 * arguments help VACUUM track the oldest extant XID/MXID remaining in rel.
 * Our working assumption is that caller won't decide to freeze this tuple.
 * It's up to caller to only ratchet back its own top-level trackers after the
 * point that it fully commits to not freezing the tuple/page in question.
 */
export function heap_tuple_should_freeze(tuple: HeapTupleHeaderData, cutoffs: VacuumCutoffs, NoFreezePageRelfrozenXid: Arr<TransactionId>, NoFreezePageRelminMxid: Arr<MultiXactId>): boolean {
  let xid: TransactionId = 0;
  let multi: MultiXactId = 0;
  let freeze: boolean = false;
  // First deal with xmin
  xid = HeapTupleHeaderGetXmin(tuple);
  if (xid >= 3) {
    if (TransactionIdPrecedes(xid, NoFreezePageRelfrozenXid[0])) {
      NoFreezePageRelfrozenXid[0] = xid;
    }
    if (TransactionIdPrecedes(xid, cutoffs.FreezeLimit)) {
      freeze = true;
    }
  }
  // Now deal with xmax
  xid = InvalidTransactionId;
  multi = InvalidMultiXactId;
  if (tuple.t_infomask & HEAP_XMAX_IS_MULTI) {
    multi = HeapTupleHeaderGetRawXmax(tuple);
  } else {
    xid = HeapTupleHeaderGetRawXmax(tuple);
  }
  if (xid >= 3) {
    // xmax is a non-permanent XID
    if (TransactionIdPrecedes(xid, NoFreezePageRelfrozenXid[0])) {
      NoFreezePageRelfrozenXid[0] = xid;
    }
    if (TransactionIdPrecedes(xid, cutoffs.FreezeLimit)) {
      freeze = true;
    }
  } else if (multi === 0) {
    // xmax is a permanent XID or invalid MultiXactId/XID
  } else if (HEAP_LOCKED_UPGRADED(tuple.t_infomask)) {
    // xmax is a pg_upgrade'd MultiXact, which can't have updater XID
    if (MultiXactIdPrecedes(multi, NoFreezePageRelminMxid[0])) {
      NoFreezePageRelminMxid[0] = multi;
    }
    // heap_prepare_freeze_tuple always freezes pg_upgrade'd xmax
    freeze = true;
  } else {
    // xmax is a MultiXactId that may have an updater XID
    const members = [null] as Arr<MultiXactMember>;
    let nmembers: number = 0;
    if (MultiXactIdPrecedes(multi, NoFreezePageRelminMxid[0])) {
      NoFreezePageRelminMxid[0] = multi;
    }
    if (MultiXactIdPrecedes(multi, cutoffs.MultiXactCutoff)) {
      freeze = true;
    }
    // need to check whether any member of the mxact is old
    nmembers = GetMultiXactIdMembers(multi, members, false, HEAP_XMAX_IS_LOCKED_ONLY(tuple.t_infomask));
    for (let i: number = 0; i < nmembers; i++) {
      xid = MultiXactMember.at(members[0], i).xid;
      if (TransactionIdPrecedes(xid, NoFreezePageRelfrozenXid[0])) {
        NoFreezePageRelfrozenXid[0] = xid;
      }
      if (TransactionIdPrecedes(xid, cutoffs.FreezeLimit)) {
        freeze = true;
      }
    }
    if (nmembers > 0) {
      pfree(members[0]);
    }
  }
  if (tuple.t_infomask & HEAP_MOVED) {
    xid = HeapTupleHeaderGetXvac(tuple);
    if (xid >= 3) {
      if (TransactionIdPrecedes(xid, NoFreezePageRelfrozenXid[0])) {
        NoFreezePageRelfrozenXid[0] = xid;
      }
      // heap_prepare_freeze_tuple forces xvac freezing
      freeze = true;
    }
  }
  return freeze;
}

/**
 * Maintain snapshotConflictHorizon for caller by ratcheting forward its value
 * using any committed XIDs contained in 'tuple', an obsolescent heap tuple
 * that caller is in the process of physically removing, e.g. via HOT pruning
 * or index deletion.
 *
 * Caller must initialize its value to InvalidTransactionId, which is
 * generally interpreted as "definitely no need for a recovery conflict".
 * Final value must reflect all heap tuples that caller will physically remove
 * (or remove TID references to) via its ongoing pruning/deletion operation.
 * ResolveRecoveryConflictWithSnapshot() is passed the final value (taken from
 * caller's WAL record) by REDO routine when it replays caller's operation.
 */
export function HeapTupleHeaderAdvanceConflictHorizon(tuple: HeapTupleHeaderData, snapshotConflictHorizon: Arr<TransactionId>): void {
  const xmin: TransactionId = HeapTupleHeaderGetXmin(tuple);
  const xmax: TransactionId = HeapTupleHeaderGetUpdateXid(tuple);
  const xvac: TransactionId = HeapTupleHeaderGetXvac(tuple);
  if (tuple.t_infomask & HEAP_MOVED) {
    if (TransactionIdPrecedes(snapshotConflictHorizon[0], xvac)) {
      snapshotConflictHorizon[0] = xvac;
    }
  }
  // Ignore tuples inserted by an aborted transaction or if the tuple was
  // updated/deleted by the inserting transaction.
  //
  // Look for a committed hint bit, or if no xmin bit is set, check clog.
  if (HeapTupleHeaderXminCommitted(tuple) || !HeapTupleHeaderXminInvalid(tuple) && TransactionIdDidCommit(xmin)) {
    if (xmax !== xmin && TransactionIdFollows(xmax, snapshotConflictHorizon[0])) {
      snapshotConflictHorizon[0] = xmax;
    }
  }
}

/**
 * Helper function for heap_index_delete_tuples.  Checks for index corruption
 * involving an invalid TID in index AM caller's index page.
 *
 * This is an ideal place for these checks.  The index AM must hold a buffer
 * lock on the index page containing the TIDs we examine here, so we don't
 * have to worry about concurrent VACUUMs at all.  We can be sure that the
 * index is corrupt when htid points directly to an LP_UNUSED item or
 * heap-only tuple, which is not the case during standard index scans.
 */
export function index_delete_check_htid(delstate: TM_IndexDeleteOp, page: Ptr, maxoff: OffsetNumber, htid: ItemPointerData, istatus: TM_IndexStatus): void {
  const indexpagehoffnum: OffsetNumber = ItemPointerGetOffsetNumber(htid);
  let iid: ItemIdData = null;
  if (indexpagehoffnum > maxoff) {
    throw ereport(21, $c, 8310, 'index_delete_check_htid')(errcode(33557032), errmsg_internal("heap tid from index tuple (%u,%u) points past end of heap page line pointer array at offset %u of block %u in index \"%s\"", ItemPointerGetBlockNumber(htid), indexpagehoffnum, istatus.idxoffnum, delstate.iblknum, delstate.irel.rd_rel.relname.data));
  }
  iid = PageGetItemId(page, indexpagehoffnum);
  if (!((iid.lp_flags | 0) !== 0)) {
    throw ereport(21, $c, 8320, 'index_delete_check_htid')(errcode(33557032), errmsg_internal("heap tid from index tuple (%u,%u) points to unused heap page item at offset %u of block %u in index \"%s\"", ItemPointerGetBlockNumber(htid), indexpagehoffnum, istatus.idxoffnum, delstate.iblknum, delstate.irel.rd_rel.relname.data));
  }
  if ((iid.lp_len | 0) !== 0) {
    let htup: HeapTupleHeaderData = null;
    htup = HeapTupleHeaderData.of(PageGetItem(page, iid));
    if (HeapTupleHeaderIsHeapOnly(htup)) {
      throw ereport(21, $c, 8336, 'index_delete_check_htid')(errcode(33557032), errmsg_internal("heap tid from index tuple (%u,%u) points to heap-only tuple at offset %u of block %u in index \"%s\"", ItemPointerGetBlockNumber(htid), indexpagehoffnum, istatus.idxoffnum, delstate.iblknum, delstate.irel.rd_rel.relname.data));
    }
  }
}

/**
 * heapam implementation of tableam's index_delete_tuples interface.
 *
 * This helper function is called by index AMs during index tuple deletion.
 * See tableam header comments for an explanation of the interface implemented
 * here and a general theory of operation.  Note that each call here is either
 * a simple index deletion call, or a bottom-up index deletion call.
 *
 * It's possible for this to generate a fair amount of I/O, since we may be
 * deleting hundreds of tuples from a single index block.  To amortize that
 * cost to some degree, this uses prefetching and combines repeat accesses to
 * the same heap block.
 */
export function heap_index_delete_tuples(rel: RelationData, delstate: TM_IndexDeleteOp): TransactionId {
  // Initial assumption is that earlier pruning took care of conflict
  const snapshotConflictHorizon = [InvalidTransactionId];
  let blkno: BlockNumber = InvalidBlockNumber;
  let buf: Buffer = InvalidBuffer;
  let page: Ptr = null;
  let maxoff: OffsetNumber = InvalidOffsetNumber;
  let priorXmax: TransactionId = 0;
  let finalndeltids: number = 0;
  let nblocksaccessed: number = 0;
  // State that's only used in bottom-up index deletion case
  let nblocksfavorable: number = 0;
  let curtargetfreespace: number = delstate.bottomupfreespace;
  let lastfreespace: number = 0;
  let actualfreespace: number = 0;
  let bottomup_final_block: boolean = false;
  const SnapshotNonVacuumable = new SnapshotData();
  SnapshotNonVacuumable.snapshot_type = SNAPSHOT_NON_VACUUMABLE, SnapshotNonVacuumable.vistest = GlobalVisTestFor(rel);
  // Sort caller's deltids array by TID for further processing
  index_delete_sort(delstate);
  // Bottom-up case: resort deltids array in an order attuned to where the
  // greatest number of promising TIDs are to be found, and determine how
  // many blocks from the start of sorted array should be considered
  // favorable.  This will also shrink the deltids array in order to
  // eliminate completely unfavorable blocks up front.
  if (delstate.bottomup) {
    nblocksfavorable = bottomup_sort_and_shrink(delstate);
  }
  // Iterate over deltids, determine which to delete, check their horizon
  for (let i: number = 0; i < delstate.ndeltids; i++) {
    const ideltid: TM_IndexDelete = TM_IndexDelete.at(delstate.deltids, i);
    const istatus: TM_IndexStatus = TM_IndexStatus.at(delstate.status, ideltid.id);
    const htid: ItemPointerData = ideltid.tid;
    let offnum: OffsetNumber = 0;
    // Read buffer, and perform required extra steps each time a new block
    // is encountered.  Avoid refetching if it's the same block as the one
    // from the last htid.
    if (blkno === InvalidBlockNumber || ItemPointerGetBlockNumber(htid) !== blkno) {
      // Consider giving up early for bottom-up index deletion caller
      // first. (Only prefetch next-next block afterwards, when it
      // becomes clear that we're at least going to access the next
      // block in line.)
      //
      // Sometimes the first block frees so much space for bottom-up
      // caller that the deletion process can end without accessing any
      // more blocks.  It is usually necessary to access 2 or 3 blocks
      // per bottom-up deletion operation, though.
      if (delstate.bottomup) {
        // We often allow caller to delete a few additional items
        // whose entries we reached after the point that space target
        // from caller was satisfied.  The cost of accessing the page
        // was already paid at that point, so it made sense to finish
        // it off.  When that happened, we finalize everything here
        // (by finishing off the whole bottom-up deletion operation
        // without needlessly paying the cost of accessing any more
        // blocks).
        if (bottomup_final_block) {
          break;
        }
        // Give up when we didn't enable our caller to free any
        // additional space as a result of processing the page that we
        // just finished up with.  This rule is the main way in which
        // we keep the cost of bottom-up deletion under control.
        if (nblocksaccessed >= 1 && actualfreespace === lastfreespace) {
          break;
        }
        lastfreespace = actualfreespace; // for next time
        // Deletion operation (which is bottom-up) will definitely
        // access the next block in line.  Prepare for that now.
        //
        // Decay target free space so that we don't hang on for too
        // long with a marginal case. (Space target is only truly
        // helpful when it allows us to recognize that we don't need
        // to access more than 1 or 2 blocks to satisfy caller due to
        // agreeable workload characteristics.)
        //
        // We are a bit more patient when we encounter contiguous
        // blocks, though: these are treated as favorable blocks.  The
        // decay process is only applied when the next block in line
        // is not a favorable/contiguous block.  This is not an
        // exception to the general rule; we still insist on finding
        // at least one deletable item per block accessed.  See
        // bottomup_nblocksfavorable() for full details of the theory
        // behind favorable blocks and heap block locality in general.
        //
        // Note: The first block in line is always treated as a
        // favorable block, so the earliest possible point that the
        // decay can be applied is just before we access the second
        // block in line.  The Assert() verifies this for us.
        if (nblocksfavorable > 0) {
          nblocksfavorable--;
        } else {
          curtargetfreespace = Math.trunc(curtargetfreespace / 2);
        }
      }
      // release old buffer
      if (BufferIsValid(buf)) {
        UnlockReleaseBuffer(buf);
      }
      blkno = ItemPointerGetBlockNumber(htid);
      buf = ReadBuffer(rel, blkno);
      nblocksaccessed++;
      LockBuffer(buf, BUFFER_LOCK_SHARE);
      page = BufferGetPage(buf);
      maxoff = PageGetMaxOffsetNumber(page);
    }
    // In passing, detect index corruption involving an index page with a
    // TID that points to a location in the heap that couldn't possibly be
    // correct.  We only do this with actual TIDs from caller's index page
    // (not items reached by traversing through a HOT chain).
    index_delete_check_htid(delstate, page, maxoff, htid, istatus);
    if (istatus.knowndeletable) {
    } else {
      const tmp = setPlain(ItemPointerData.alloc(), htid, 6);
      const heapTuple = new HeapTupleData();
      // Are any tuples from this HOT chain non-vacuumable?
      if (heap_hot_search_buffer(tmp, rel, buf, SnapshotNonVacuumable, heapTuple, null, true)) {
        continue;
      }
      // can't delete entry
      // Caller will delete, since whole HOT chain is vacuumable
      istatus.knowndeletable = true;
      // Maintain index free space info for bottom-up deletion case
      if (delstate.bottomup) {
        actualfreespace += istatus.freespace;
        if (actualfreespace >= curtargetfreespace) {
          bottomup_final_block = true;
        }
      }
    }
    // Maintain snapshotConflictHorizon value for deletion operation as a
    // whole by advancing current value using heap tuple headers.  This is
    // loosely based on the logic for pruning a HOT chain.
    offnum = ItemPointerGetOffsetNumber(htid);
    priorXmax = InvalidTransactionId; // cannot check first XMIN
    for (;;) {
      let lp: ItemIdData = null;
      let htup: HeapTupleHeaderData = null;
      // Sanity check (pure paranoia)
      if (offnum < FirstOffsetNumber) {
        break;
      }
      // An offset past the end of page's line pointer array is possible
      // when the array was truncated
      if (offnum > maxoff) {
        break;
      }
      lp = PageGetItemId(page, offnum);
      if ((lp.lp_flags | 0) === 2) {
        offnum = lp.lp_off & 0xffff;
        continue;
      }
      // We'll often encounter LP_DEAD line pointers (especially with an
      // entry marked knowndeletable by our caller up front).  No heap
      // tuple headers get examined for an htid that leads us to an
      // LP_DEAD item.  This is okay because the earlier pruning
      // operation that made the line pointer LP_DEAD in the first place
      // must have considered the original tuple header as part of
      // generating its own snapshotConflictHorizon value.
      //
      // Relying on XLOG_HEAP2_PRUNE_VACUUM_SCAN records like this is
      // the same strategy that index vacuuming uses in all cases. Index
      // VACUUM WAL records don't even have a snapshotConflictHorizon
      // field of their own for this reason.
      if (!((lp.lp_flags | 0) === 1)) {
        break;
      }
      htup = HeapTupleHeaderData.of(PageGetItem(page, lp));
      // Check the tuple XMIN against prior XMAX, if any
      if (priorXmax !== 0 && HeapTupleHeaderGetXmin(htup) !== priorXmax) {
        break;
      }
      HeapTupleHeaderAdvanceConflictHorizon(htup, snapshotConflictHorizon);
      // If the tuple is not HOT-updated, then we are at the end of this
      // HOT-chain.  No need to visit later tuples from the same update
      // chain (they get their own index entries) -- just move on to
      // next htid from index AM caller.
      if (!HeapTupleHeaderIsHotUpdated(htup)) {
        break;
      }
      // Advance to next HOT chain member
      offnum = ItemPointerGetOffsetNumber(htup.t_ctid);
      priorXmax = HeapTupleHeaderGetUpdateXid(htup);
    }
    // Enable further/final shrinking of deltids for caller
    finalndeltids = i + 1;
  }
  UnlockReleaseBuffer(buf);
  // Shrink deltids array to exclude non-deletable entries at the end.  This
  // is not just a minor optimization.  Final deltids array size might be
  // zero for a bottom-up caller.  Index AM is explicitly allowed to rely on
  // ndeltids being zero in all cases with zero total deletable entries.
  delstate.ndeltids = finalndeltids;
  return snapshotConflictHorizon[0];
}

/** Specialized inlineable comparison function for index_delete_sort() */
export function index_delete_sort_cmp(deltid1: TM_IndexDelete, deltid2: TM_IndexDelete): number {
  const tid1: ItemPointerData = deltid1.tid;
  const tid2: ItemPointerData = deltid2.tid;
  {
    const blk1: BlockNumber = ItemPointerGetBlockNumber(tid1);
    const blk2: BlockNumber = ItemPointerGetBlockNumber(tid2);
    if (blk1 !== blk2) {
      return blk1 < blk2 ? -1 : 1;
    }
  }
  {
    const pos1: OffsetNumber = ItemPointerGetOffsetNumber(tid1);
    const pos2: OffsetNumber = ItemPointerGetOffsetNumber(tid2);
    if (pos1 !== pos2) {
      return pos1 < pos2 ? -1 : 1;
    }
  }
  return 0;
}

/**
 * Sort deltids array from delstate by TID.  This prepares it for further
 * processing by heap_index_delete_tuples().
 *
 * This operation becomes a noticeable consumer of CPU cycles with some
 * workloads, so we go to the trouble of specialization/micro optimization.
 * We use shellsort for this because it's easy to specialize, compiles to
 * relatively few instructions, and is adaptive to presorted inputs/subsets
 * (which are typical here).
 */
export function index_delete_sort(delstate: TM_IndexDeleteOp): void {
  const deltids: TM_IndexDelete = delstate.deltids, n = delstate.ndeltids;
  if (n < 2) {
    return;
  }
  const keys: number[] = [], order: number[] = [], gaps = [1968, 861, 336, 112, 48, 21, 7, 3, 1];
  for (let i = 0; i < n; i++) {
    const tid = TM_IndexDelete.at(deltids, i).tid;
    keys.push(ItemPointerGetBlockNumber(tid) * 65536 + ItemPointerGetOffsetNumber(tid));
    order.push(i);
  }
  for (let g = 0; g < 9; g++) {
    const hi = gaps[g];
    for (let i = hi; i < n; i++) {
      const key = keys[i], place = order[i];
      let j = i;
      while (j >= hi && keys[j - hi] >= key) {
        keys[j] = keys[j - hi];
        order[j] = order[j - hi];
        j -= hi;
      }
      keys[j] = key;
      order[j] = place;
    }
  }
  delstate.deltids = reorder(deltids, n, order);
}

/**
 * Returns how many blocks should be considered favorable/contiguous for a
 * bottom-up index deletion pass.  This is a number of heap blocks that starts
 * from and includes the first block in line.
 *
 * There is always at least one favorable block during bottom-up index
 * deletion.  In the worst case (i.e. with totally random heap blocks) the
 * first block in line (the only favorable block) can be thought of as a
 * degenerate array of contiguous blocks that consists of a single block.
 * heap_index_delete_tuples() will expect this.
 *
 * Caller passes blockgroups, a description of the final order that deltids
 * will be sorted in for heap_index_delete_tuples() bottom-up index deletion
 * processing.  Note that deltids need not actually be sorted just yet (caller
 * only passes deltids to us so that we can interpret blockgroups).
 *
 * You might guess that the existence of contiguous blocks cannot matter much,
 * since in general the main factor that determines which blocks we visit is
 * the number of promising TIDs, which is a fixed hint from the index AM.
 * We're not really targeting the general case, though -- the actual goal is
 * to adapt our behavior to a wide variety of naturally occurring conditions.
 * The effects of most of the heuristics we apply are only noticeable in the
 * aggregate, over time and across many _related_ bottom-up index deletion
 * passes.
 *
 * Deeming certain blocks favorable allows heapam to recognize and adapt to
 * workloads where heap blocks visited during bottom-up index deletion can be
 * accessed contiguously, in the sense that each newly visited block is the
 * neighbor of the block that bottom-up deletion just finished processing (or
 * close enough to it).  It will likely be cheaper to access more favorable
 * blocks sooner rather than later (e.g. in this pass, not across a series of
 * related bottom-up passes).  Either way it is probably only a matter of time
 * (or a matter of further correlated version churn) before all blocks that
 * appear together as a single large batch of favorable blocks get accessed by
 * _some_ bottom-up pass.  Large batches of favorable blocks tend to either
 * appear almost constantly or not even once (it all depends on per-index
 * workload characteristics).
 *
 * Note that the blockgroups sort order applies a power-of-two bucketing
 * scheme that creates opportunities for contiguous groups of blocks to get
 * batched together, at least with workloads that are naturally amenable to
 * being driven by heap block locality.  This doesn't just enhance the spatial
 * locality of bottom-up heap block processing in the obvious way.  It also
 * enables temporal locality of access, since sorting by heap block number
 * naturally tends to make the bottom-up processing order deterministic.
 *
 * Consider the following example to get a sense of how temporal locality
 * might matter: There is a heap relation with several indexes, each of which
 * is low to medium cardinality.  It is subject to constant non-HOT updates.
 * The updates are skewed (in one part of the primary key, perhaps).  None of
 * the indexes are logically modified by the UPDATE statements (if they were
 * then bottom-up index deletion would not be triggered in the first place).
 * Naturally, each new round of index tuples (for each heap tuple that gets a
 * heap_update() call) will have the same heap TID in each and every index.
 * Since these indexes are low cardinality and never get logically modified,
 * heapam processing during bottom-up deletion passes will access heap blocks
 * in approximately sequential order.  Temporal locality of access occurs due
 * to bottom-up deletion passes behaving very similarly across each of the
 * indexes at any given moment.  This keeps the number of buffer misses needed
 * to visit heap blocks to a minimum.
 */
export function bottomup_nblocksfavorable(blockgroups: IndexDeleteCounts, nblockgroups: number, deltids: TM_IndexDelete): number {
  let lastblock: bigint = -1n;
  let nblocksfavorable: number = 0;
  // We tolerate heap blocks that will be accessed only slightly out of
  // physical order.  Small blips occur when a pair of almost-contiguous
  // blocks happen to fall into different buckets (perhaps due only to a
  // small difference in npromisingtids that the bucketing scheme didn't
  // quite manage to ignore).  We effectively ignore these blips by applying
  // a small tolerance.  The precise tolerance we use is a little arbitrary,
  // but it works well enough in practice.
  for (let b: number = 0; b < nblockgroups; b++) {
    const group_: IndexDeleteCounts = IndexDeleteCounts.at(blockgroups, b);
    const firstdtid: TM_IndexDelete = TM_IndexDelete.at(deltids, group_.ifirsttid);
    const block: BlockNumber = ItemPointerGetBlockNumber(firstdtid.tid);
    if (lastblock !== -1n && (BigInt(block) < BigInt.asIntN(64, lastblock - 3n) || BigInt(block) > BigInt.asIntN(64, lastblock + 3n))) {
      break;
    }
    nblocksfavorable++;
    lastblock = BigInt(block);
  }
  // Always indicate that there is at least 1 favorable block
  return nblocksfavorable;
}

/** qsort comparison function for bottomup_sort_and_shrink() */
export function bottomup_sort_and_shrink_cmp(arg1: any, arg2: any): number {
  const group1: IndexDeleteCounts = arg1;
  const group2: IndexDeleteCounts = arg2;
  // Most significant field is npromisingtids (which we invert the order of
  // so as to sort in desc order).
  //
  // Caller should have already normalized npromisingtids fields into
  // power-of-two values (buckets).
  if (group1.npromisingtids > group2.npromisingtids) {
    return -1;
  }
  if (group1.npromisingtids < group2.npromisingtids) {
    return 1;
  }
  // Tiebreak: desc ntids sort order.
  //
  // We cannot expect power-of-two values for ntids fields.  We should
  // behave as if they were already rounded up for us instead.
  if (group1.ntids !== group2.ntids) {
    const ntids1: number = pg_nextpower2_32(group1.ntids >>> 0);
    const ntids2: number = pg_nextpower2_32(group2.ntids >>> 0);
    if (ntids1 > ntids2) {
      return -1;
    }
    if (ntids1 < ntids2) {
      return 1;
    }
  }
  // Tiebreak: asc offset-into-deltids-for-block (offset to first TID for
  // block in deltids array) order.
  //
  // This is equivalent to sorting in ascending heap block number order
  // (among otherwise equal subsets of the array).  This approach allows us
  // to avoid accessing the out-of-line TID.  (We rely on the assumption
  // that the deltids array was sorted in ascending heap TID order when
  // these offsets to the first TID from each heap block group were formed.)
  if (group1.ifirsttid > group2.ifirsttid) {
    return 1;
  }
  if (group1.ifirsttid < group2.ifirsttid) {
    return -1;
  }
  abort();
  return 0;
}

/**
 * heap_index_delete_tuples() helper function for bottom-up deletion callers.
 *
 * Sorts deltids array in the order needed for useful processing by bottom-up
 * deletion.  The array should already be sorted in TID order when we're
 * called.  The sort process groups heap TIDs from deltids into heap block
 * groupings.  Earlier/more-promising groups/blocks are usually those that are
 * known to have the most "promising" TIDs.
 *
 * Sets new size of deltids array (ndeltids) in state.  deltids will only have
 * TIDs from the BOTTOMUP_MAX_NBLOCKS most promising heap blocks when we
 * return.  This often means that deltids will be shrunk to a small fraction
 * of its original size (we eliminate many heap blocks from consideration for
 * caller up front).
 *
 * Returns the number of "favorable" blocks.  See bottomup_nblocksfavorable()
 * for a definition and full details.
 */
export function bottomup_sort_and_shrink(delstate: TM_IndexDeleteOp): number {
  // First per-TID pass: count the TIDs of each heap block
  const { deltids, status, ndeltids } = delstate, blockgroups = lazyObjs(IndexDeleteCounts);
  let curblock: BlockNumber = InvalidBlockNumber, nblockgroups = 0, group: IndexDeleteCounts = null;
  for (let i = 0; i < ndeltids; i++) {
    const ideltid = TM_IndexDelete.at(deltids, i), block = ItemPointerGetBlockNumber(ideltid.tid);
    if (curblock !== block) {
      // Start of new block group
      curblock = block;
      group = IndexDeleteCounts.at(blockgroups, nblockgroups++);
      group.ifirsttid = i;
      group.ntids = 1;
      group.npromisingtids = 0;
    } else {
      group.ntids++;
    }
    if (TM_IndexStatus.at(status, ideltid.id).promising) {
      group.npromisingtids++;
    }
  }
  // We're about ready to sort block groups to determine the optimal order for
  // visiting heap blocks. But before we do, round the number of promising
  // tuples for each block group up to the next power-of-two, unless it is very
  // low (less than 4), in which case we round up to 4.
  for (let b = 0; b < nblockgroups; b++) {
    const g = IndexDeleteCounts.at(blockgroups, b);
    g.npromisingtids = g.npromisingtids <= 4 ? 4 : pg_nextpower2_32(g.npromisingtids);
  }
  // Sort groups and rearrange caller's deltids array
  pg_qsort(blockgroups, nblockgroups, IndexDeleteCounts.$size, bottomup_sort_and_shrink_cmp);
  nblockgroups = Math.min(6, nblockgroups); // BOTTOMUP_MAX_NBLOCKS
  // Determine number of favorable blocks at the start of final deltids array
  const nblocksfavorable = bottomup_nblocksfavorable(blockgroups, nblockgroups, deltids), order: number[] = [];
  for (let b = 0; b < nblockgroups; b++) {
    const g = IndexDeleteCounts.at(blockgroups, b);
    for (let i = 0; i < g.ntids; i++) {
      order.push(g.ifirsttid + i);
    }
  }
  // the new order, and only the first of them count from now on
  delstate.deltids = reorder(deltids, ndeltids, order);
  delstate.ndeltids = order.length;
  return nblocksfavorable;
}

/**
 * Perform XLogInsert for a heap-update operation.  Caller must already
 * have modified the buffer(s) and marked them dirty.
 */
let log_heap_update$xlrec: xl_heap_update = null;
let log_heap_update$xlhdr: xl_heap_header = null;

export function log_heap_update(reln: RelationData, oldbuf: Buffer, vmbuffer_old: Buffer, newbuf: Buffer, vmbuffer_new: Buffer, oldtup: HeapTupleData, newtup: HeapTupleData, old_key_tuple: HeapTupleData, all_visible_cleared: boolean, new_all_visible_cleared: boolean, walLogical: boolean): XLogRecPtr {
  const xlrec = log_heap_update$xlrec ??= xl_heap_update.alloc();
  const xlhdr = log_heap_update$xlhdr ??= xl_heap_header.alloc();
  let info: number = 0;
  const prefixlen = [0];
  const suffixlen = [0];
  let recptr: XLogRecPtr = 0;
  const page: Ptr = BufferGetPage(newbuf);
  const need_tuple_data: boolean = walLogical && ((wal_level >= WAL_LEVEL_LOGICAL || XLogLogicalInfo) && (reln.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || reln.rd_createSubid === 0 && reln.rd_firstRelfilelocatorSubid === 0)) && reln.rd_rel.relkind !== 102 /* 'f' */ && !IsCatalogRelation(reln));
  let init: boolean = false;
  let bufflags: number = 0;
  // Caller should not call me on a non-WAL-logged relation
  XLogBeginInsert();
  if (HeapTupleIsHeapOnly(newtup)) {
    info = XLOG_HEAP_HOT_UPDATE;
  } else {
    info = XLOG_HEAP_UPDATE;
  }
  // If the old and new tuple are on the same page, we only need to log the
  // parts of the new tuple that were changed.  That saves on the amount of
  // WAL we need to write.  Currently, we just count any unchanged bytes in
  // the beginning and end of the tuple.  That's quick to check, and
  // perfectly covers the common case that only one field is updated.
  //
  // We could do this even if the old and new tuple are on different pages,
  // but only if we don't make a full-page image of the old page, which is
  // difficult to know in advance.  Also, if the old tuple is corrupt for
  // some reason, it would allow the corruption to propagate the new page,
  // so it seems best to avoid.  Under the general assumption that most
  // updates tend to create the new tuple version on the same page, there
  // isn't much to be gained by doing this across pages anyway.
  //
  // Skip this if we're taking a full-page image of the new page, as we
  // don't include the new tuple in the WAL record in that case.  Also
  // disable if effective_wal_level='logical', as logical decoding needs to
  // be able to read the new tuple in whole from the WAL record alone.
  if (oldbuf === newbuf && !need_tuple_data && !XLogCheckBufferNeedsBackup(newbuf)) {
    const oldp: Ptr = oldtup.t_data.$add(oldtup.t_data.t_hoff);
    const newp: Ptr = newtup.t_data.$add(newtup.t_data.t_hoff);
    const oldlen: number = (oldtup.t_len - oldtup.t_data.t_hoff) >>> 0 | 0;
    const newlen: number = (newtup.t_len - newtup.t_data.t_hoff) >>> 0 | 0;
    // Check for common prefix between old and new tuple
    for (prefixlen[0] = 0; prefixlen[0] < (oldlen < newlen ? oldlen : newlen); prefixlen[0]++) {
      if (newp.$m.i8[newp.$o + prefixlen[0]] !== oldp.$m.i8[oldp.$o + prefixlen[0]]) {
        break;
      }
    }
    // Storing the length of the prefix takes 2 bytes, so we need to save
    // at least 3 bytes or there's no point.
    if (prefixlen[0] < 3) {
      prefixlen[0] = 0;
    }
    // Same for suffix
    for (suffixlen[0] = 0; suffixlen[0] < (oldlen < newlen ? oldlen : newlen) - prefixlen[0]; suffixlen[0]++) {
      if (newp.$m.i8[newp.$o + (newlen - suffixlen[0] - 1)] !== oldp.$m.i8[oldp.$o + (oldlen - suffixlen[0] - 1)]) {
        break;
      }
    }
    if (suffixlen[0] < 3) {
      suffixlen[0] = 0;
    }
  }
  // Prepare main WAL data chain
  xlrec.flags = 0;
  if (all_visible_cleared) {
    xlrec.flags |= XLH_UPDATE_OLD_ALL_VISIBLE_CLEARED;
  }
  if (new_all_visible_cleared) {
    xlrec.flags |= XLH_UPDATE_NEW_ALL_VISIBLE_CLEARED;
  }
  if (prefixlen[0] > 0) {
    xlrec.flags |= XLH_UPDATE_PREFIX_FROM_OLD;
  }
  if (suffixlen[0] > 0) {
    xlrec.flags |= XLH_UPDATE_SUFFIX_FROM_OLD;
  }
  if (need_tuple_data) {
    xlrec.flags |= XLH_UPDATE_CONTAINS_NEW_TUPLE;
    if (old_key_tuple) {
      if (reln.rd_rel.relreplident === REPLICA_IDENTITY_FULL) {
        xlrec.flags |= XLH_UPDATE_CONTAINS_OLD_TUPLE;
      } else {
        xlrec.flags |= XLH_UPDATE_CONTAINS_OLD_KEY;
      }
    }
  }
  // If new tuple is the single and first tuple on page...
  if (ItemPointerGetOffsetNumber(newtup.t_self) === FirstOffsetNumber && PageGetMaxOffsetNumber(page) === FirstOffsetNumber) {
    info |= XLOG_HEAP_INIT_PAGE;
    init = true;
  } else {
    init = false;
  }
  // Prepare WAL data for the old page
  xlrec.old_offnum = ItemPointerGetOffsetNumber(oldtup.t_self);
  xlrec.old_xmax = HeapTupleHeaderGetRawXmax(oldtup.t_data);
  xlrec.old_infobits_set = compute_infobits(oldtup.t_data.t_infomask, oldtup.t_data.t_infomask2);
  // Prepare WAL data for the new page
  xlrec.new_offnum = ItemPointerGetOffsetNumber(newtup.t_self);
  xlrec.new_xmax = HeapTupleHeaderGetRawXmax(newtup.t_data);
  bufflags = REGBUF_STANDARD;
  if (init) {
    bufflags |= REGBUF_WILL_INIT;
  }
  if (need_tuple_data) {
    bufflags |= REGBUF_KEEP_DATA;
  }
  XLogRegisterBuffer(HEAP_UPDATE_BLKREF_HEAP_NEW, newbuf, bufflags & 0xff);
  if (oldbuf !== newbuf) {
    XLogRegisterBuffer(HEAP_UPDATE_BLKREF_HEAP_OLD, oldbuf, REGBUF_STANDARD);
  }
  XLogRegisterData(xlrec, SizeOfHeapUpdate);
  // Prepare WAL data for the new tuple.
  if (prefixlen[0] > 0 || suffixlen[0] > 0) {
    if (prefixlen[0] > 0 && suffixlen[0] > 0) {
      const prefix_suffix = new Uint16Array(2);
      prefix_suffix[0] = prefixlen[0];
      prefix_suffix[1] = suffixlen[0];
      XLogRegisterBufData(HEAP_UPDATE_BLKREF_HEAP_NEW, prefix_suffix, 4);
    } else if (prefixlen[0] > 0) {
      XLogRegisterBufData(HEAP_UPDATE_BLKREF_HEAP_NEW, Uint16Array.from(prefixlen), 2);
    } else {
      XLogRegisterBufData(HEAP_UPDATE_BLKREF_HEAP_NEW, Uint16Array.from(suffixlen), 2);
    }
  }
  xlhdr.t_infomask2 = newtup.t_data.t_infomask2;
  xlhdr.t_infomask = newtup.t_data.t_infomask;
  xlhdr.t_hoff = newtup.t_data.t_hoff;
  // PG73FORMAT: write bitmap [+ padding] [+ oid] + data
  //
  // The 'data' doesn't include the common prefix or suffix.
  XLogRegisterBufData(HEAP_UPDATE_BLKREF_HEAP_NEW, xlhdr, SizeOfHeapHeader);
  if (prefixlen[0] === 0) {
    XLogRegisterBufData(HEAP_UPDATE_BLKREF_HEAP_NEW, newtup.t_data.$add(SizeofHeapTupleHeader), newtup.t_len - SizeofHeapTupleHeader - suffixlen[0] >>> 0);
  } else {
    // Have to write the null bitmap and data after the common prefix as
    // two separate rdata entries.
    // bitmap [+ padding] [+ oid]
    if (newtup.t_data.t_hoff - SizeofHeapTupleHeader > 0) {
      XLogRegisterBufData(HEAP_UPDATE_BLKREF_HEAP_NEW, newtup.t_data.$add(SizeofHeapTupleHeader), newtup.t_data.t_hoff - SizeofHeapTupleHeader >>> 0);
    }
    // data after common prefix
    XLogRegisterBufData(HEAP_UPDATE_BLKREF_HEAP_NEW, newtup.t_data.$add(newtup.t_data.t_hoff + prefixlen[0]), (((((newtup.t_len - newtup.t_data.t_hoff) >>> 0) - prefixlen[0]) >>> 0) - suffixlen[0]) >>> 0);
  }
  // We need to log a tuple identity
  if (need_tuple_data && old_key_tuple !== null) {
    const xlhdr_idx = xl_heap_header.alloc();
    // don't really need this, but its more comfy to decode
    xlhdr_idx.t_infomask2 = old_key_tuple.t_data.t_infomask2;
    xlhdr_idx.t_infomask = old_key_tuple.t_data.t_infomask;
    xlhdr_idx.t_hoff = old_key_tuple.t_data.t_hoff;
    XLogRegisterData(xlhdr_idx, SizeOfHeapHeader);
    // PG73FORMAT: write bitmap [+ padding] [+ oid] + data
    XLogRegisterData(old_key_tuple.t_data.$add(SizeofHeapTupleHeader), old_key_tuple.t_len - SizeofHeapTupleHeader >>> 0);
  }
  // Register VM buffers. If the old and new heap pages' VM bits are on the
  // same VM page and both their VM bits were cleared, the caller passes
  // only vmbuffer_new (mirroring the heap page convention where block 0 =
  // new is always registered).
  if (BufferIsValid(vmbuffer_new)) {
    XLogRegisterBuffer(HEAP_UPDATE_BLKREF_VM_NEW, vmbuffer_new, 0);
  }
  if (BufferIsValid(vmbuffer_old)) {
    XLogRegisterBuffer(HEAP_UPDATE_BLKREF_VM_OLD, vmbuffer_old, 0);
  }
  // filtering by origin on a row level is much more efficient
  XLogSetRecordFlags(XLOG_INCLUDE_ORIGIN);
  recptr = XLogInsert(RM_HEAP_ID, info);
  return recptr;
}

/**
 * Perform XLogInsert of an XLOG_HEAP2_NEW_CID record
 *
 * This is only used when effective_wal_level is logical, and only for
 * catalog tuples.
 */
export function log_heap_new_cid(relation: RelationData, tup: HeapTupleData): XLogRecPtr {
  let recptr: XLogRecPtr = 0;
  const hdr: HeapTupleHeaderData = tup.t_data;
  const xlrec = xl_heap_new_cid.alloc();
  xlrec.top_xid = GetTopTransactionId();
  setPlain(xlrec.target_locator, relation.rd_locator, 12);
  setPlain(xlrec.target_tid, tup.t_self, 6);
  // If the tuple got inserted & deleted in the same TX we definitely have a
  // combo CID, set cmin and cmax.
  if (hdr.t_infomask & HEAP_COMBOCID) {
    xlrec.cmin = HeapTupleHeaderGetCmin(hdr);
    xlrec.cmax = HeapTupleHeaderGetCmax(hdr);
    xlrec.combocid = HeapTupleHeaderGetRawCommandId(hdr);
  } else {
    // No combo CID, so only cmin or cmax can be set by this TX
    // Tuple inserted.
    //
    // We need to check for LOCK ONLY because multixacts might be
    // transferred to the new tuple in case of FOR KEY SHARE updates in
    // which case there will be an xmax, although the tuple just got
    // inserted.
    if ((hdr.t_infomask & HEAP_XMAX_INVALID) !== 0 || HEAP_XMAX_IS_LOCKED_ONLY(hdr.t_infomask)) {
      xlrec.cmin = HeapTupleHeaderGetRawCommandId(hdr);
      xlrec.cmax = InvalidCommandId;
    } else {
      // Tuple from a different tx updated or deleted.
      xlrec.cmin = InvalidCommandId;
      xlrec.cmax = HeapTupleHeaderGetRawCommandId(hdr);
    }
    xlrec.combocid = InvalidCommandId;
  }
  // Note that we don't need to register the buffer here, because this
  // operation does not modify the page. The insert/update/delete that
  // called us certainly did, but that's WAL-logged separately.
  XLogBeginInsert();
  XLogRegisterData(xlrec, SizeOfHeapNewCid);
  // will be looked at irrespective of origin
  recptr = XLogInsert(RM_HEAP2_ID, XLOG_HEAP2_NEW_CID);
  return recptr;
}

/**
 * Build a heap tuple representing the configured REPLICA IDENTITY to represent
 * the old tuple in an UPDATE or DELETE.
 *
 * Returns NULL if there's no need to log an identity or if there's no suitable
 * key defined.
 *
 * Pass key_required true if any replica identity columns changed value, or if
 * any of them have any external data.  Delete must always pass true.
 *
 * *copy is set to true if the returned tuple is a modified copy rather than
 * the same tuple that was passed in.
 */
export function ExtractReplicaIdentity(relation: RelationData, tp: HeapTupleData, key_required: boolean, copy: Arr<boolean>): HeapTupleData {
  const desc: TupleDescData = relation.rd_att;
  const replident: number = relation.rd_rel.relreplident;
  let idattrs: Bitmapset = null;
  let key_tuple: HeapTupleData = null;
  copy[0] = false;
  if (!((wal_level >= WAL_LEVEL_LOGICAL || XLogLogicalInfo) && (relation.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || relation.rd_createSubid === 0 && relation.rd_firstRelfilelocatorSubid === 0)) && relation.rd_rel.relkind !== 102 /* 'f' */ && !IsCatalogRelation(relation))) {
    return null;
  }
  if (replident === REPLICA_IDENTITY_NOTHING) {
    return null;
  }
  if (replident === REPLICA_IDENTITY_FULL) {
    // When logging the entire old tuple, it very well could contain
    // toasted columns. If so, force them to be inlined.
    if (HeapTupleHasExternal(tp)) {
      copy[0] = true;
      tp = toast_flatten_tuple(tp, desc);
      // see below
    }
    return tp;
  }
  // if the key isn't required and we're only logging the key, we're done
  if (!key_required) {
    return null;
  }
  // find out the replica identity columns
  idattrs = RelationGetIndexAttrBitmap(relation, INDEX_ATTR_BITMAP_IDENTITY_KEY);
  // If there's no defined replica identity columns, treat as !key_required.
  // (This case should not be reachable from heap_update, since that should
  // calculate key_required accurately.  But heap_delete just passes
  // constant true for key_required, so we can hit this case in deletes.)
  if (idattrs === null) {
    return null;
  }
  const values = newArray<Datum>(desc.natts, 0);
  const nulls = newArray(desc.natts, false);
  // Construct a new tuple containing only the replica identity columns,
  // with nulls elsewhere.  While we're at it, assert that the replica
  // identity columns aren't null.
  heap_deform_tuple(tp, desc, values, nulls);
  for (let i: number = 0; i < desc.natts; i++) {
    if (bms_is_member(i + 1 - FirstLowInvalidHeapAttributeNumber, idattrs)) {
    } else {
      nulls[i] = true;
    }
  }
  key_tuple = heap_form_tuple(desc, values, nulls);
  copy[0] = true;
  bms_free(idattrs);
  // If the tuple, which by here only contains indexed columns, still has
  // toasted columns, force them to be inlined. This is somewhat unlikely
  // since there's limits on the size of indexed columns, so we don't
  // duplicate toast_flatten_tuple()s functionality in the above loop over
  // the indexed columns, even if it would be more efficient.
  if (HeapTupleHasExternal(key_tuple)) {
    const oldtup: HeapTupleData = key_tuple;
    key_tuple = toast_flatten_tuple(oldtup, desc);
    heap_freetuple(oldtup);
  }
  // Because we only WAL log the tuple data itself, we don't want the tuple
  // to be marked as a versioned tuple, as we couldn't verify it due to the
  // necessary metadata not having been preserved. We also don't need it, if
  // there were a danger of the format changing, we'd be in much bigger
  // trouble.
  HeapTupleHeaderClearDatum(key_tuple.t_data);
  return key_tuple;
}

/**
 * HeapCheckForSerializableConflictOut
 *   We are reading a tuple.  If it's not visible, there may be a
 *   rw-conflict out with the inserter.  Otherwise, if it is visible to us
 *   but has been deleted, there may be a rw-conflict out with the deleter.
 *
 * We will determine the top level xid of the writing transaction with which
 * we may be in conflict, and ask CheckForSerializableConflictOut() to check
 * for overlap with our own transaction.
 *
 * This function should be called just about anywhere in heapam.c where a
 * tuple has been read. The caller must hold at least a shared lock on the
 * buffer, because this function might set hint bits on the tuple. There is
 * currently no known reason to call this function from an index AM.
 */
export function HeapCheckForSerializableConflictOut(visible: boolean, relation: RelationData, tuple: HeapTupleData, buffer: Buffer, snapshot: SnapshotData): void {
  let xid: TransactionId = 0;
  let htsvResult: HTSV_Result = 0;
  if (!CheckForSerializableConflictOutNeeded(relation, snapshot)) {
    return;
  }
  // Check to see whether the tuple has been written to by a concurrent
  // transaction, either to create it not visible to us, or to delete it
  // while it is visible to us.  The "visible" bool indicates whether the
  // tuple is visible to us, while HeapTupleSatisfiesVacuum checks what else
  // is going on with it.
  //
  // In the event of a concurrently inserted tuple that also happens to have
  // been concurrently updated (by a separate transaction), the xmin of the
  // tuple will be used -- not the updater's xid.
  htsvResult = HeapTupleSatisfiesVacuum(tuple, TransactionXmin, buffer);
  switch (htsvResult) {
    case HEAPTUPLE_LIVE:
      if (visible) {
        return;
      }
      xid = HeapTupleHeaderGetXmin(tuple.t_data);
      break;
    case HEAPTUPLE_RECENTLY_DEAD:
    case HEAPTUPLE_DELETE_IN_PROGRESS:
      if (visible) {
        xid = HeapTupleHeaderGetUpdateXid(tuple.t_data);
      } else {
        xid = HeapTupleHeaderGetXmin(tuple.t_data);
      }
      if (TransactionIdPrecedes(xid, TransactionXmin)) {
        // This is like the HEAPTUPLE_DEAD case
        return;
      }
      break;
    case HEAPTUPLE_INSERT_IN_PROGRESS:
      xid = HeapTupleHeaderGetXmin(tuple.t_data);
      break;
    case HEAPTUPLE_DEAD:
      return;
    default:
      // The only way to get to this default clause is if a new value is
      // added to the enum type without adding it to this switch
      // statement.  That's a bug, so elog.
      throw elog(21, $c, 9531, 'HeapCheckForSerializableConflictOut')("unrecognized return value from HeapTupleSatisfiesVacuum: %u", htsvResult);
      // In spite of having all enum values covered and calling elog on
      // this default, some compilers think this is a code path which
      // allows xid to be used below without initialization. Silence
      // that warning.
      xid = InvalidTransactionId;
  }
  // Find top level xid.  Bail out if xid is too early to be a conflict, or
  // if it's our own xid.
  if (xid === GetTopTransactionIdIfAny()) {
    return;
  }
  xid = SubTransGetTopmostTransaction(xid);
  if (TransactionIdPrecedes(xid, TransactionXmin)) {
    return;
  }
  CheckForSerializableConflictOut(relation, xid, snapshot);
}

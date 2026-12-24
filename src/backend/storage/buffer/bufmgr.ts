// bufmgr.c
//   buffer manager interface routines
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/storage/buffer/bufmgr.c
import { CheckpointStats, DataChecksumsEnabled, RecoveryInProgress, XLogFlush, XLogNeedsFlush, wal_level, wal_log_hints } from '../../access/transam/xlog.ts';
import { XLogSaveBufferForHint, log_newpage_buffer } from '../../access/transam/xloginsert.ts';
import { standbyState } from '../../access/transam/xlogutils.ts';
import { RelFileLocatorSkippingWAL, RelationCreateStorage, log_smgrcreate } from '../../catalog/storage.ts';
import { pgBufferUsage } from '../../executor/instrument.ts';
import { BgWriterDelay } from '../../postmaster/bgwriter.ts';
import { CheckpointWriteDelay } from '../../postmaster/checkpointer.ts';
import { io_method, pgaio_io_acquire, pgaio_io_acquire_nb, pgaio_io_get_wref, pgaio_io_release, pgaio_io_set_flag, pgaio_submit_staged, pgaio_wref_check_done, pgaio_wref_clear, pgaio_wref_valid, pgaio_wref_wait } from '../aio/aio.ts';
import { pgaio_io_get_handle_data, pgaio_io_register_callbacks, pgaio_io_set_handle_data_32, pgaio_result_report } from '../aio/aio_callback.ts';
import { pgaio_io_get_target_data } from '../aio/aio_target.ts';
import { block_range_read_stream_cb, read_stream_begin_smgr_relation, read_stream_end, read_stream_next_buffer } from '../aio/read_stream.ts';
import { BufferBlocks, CkptBufferIds } from './buf_init.ts';
import { BufTableDelete, BufTableHashCode, BufTableInsert, BufTableLookup } from './buf_table.ts';
import { FreeAccessStrategy, GetAccessStrategy, IOContextForStrategy, StrategyGetBuffer, StrategyRejectBuffer, StrategySyncStart } from './freelist.ts';
import { AtEOXact_LocalBuffers, AtProcExit_LocalBuffers, DropRelationAllLocalBuffers, DropRelationLocalBuffers, ExtendBufferedRelLocal, FlushLocalBuffer, LocalBufferAlloc, LocalRefCount, MarkLocalBufferDirty, NLocBuffer, PinLocalBuffer, PrefetchLocalBuffer, StartLocalBufferIO, TerminateLocalBufferIO, UnpinLocalBuffer, UnpinLocalBufferNoOwner } from './localbuf.ts';
import { io_direct_flags } from '../file/fd.ts';
import { on_shmem_exit } from '../ipc/ipc.ts';
import { ProcessProcSignalBarrier } from '../ipc/procsignal.ts';
import { LogRecoveryConflict, ResolveRecoveryConflictWithBufferPin, log_recovery_conflict_waits } from '../ipc/standby.ts';
import { ConditionVariableBroadcast, ConditionVariableCancelSleep, ConditionVariablePrepareToSleep, ConditionVariableSleep } from '../lmgr/condition_variable.ts';
import { LockRelationForExtension, UnlockRelationForExtension } from '../lmgr/lmgr.ts';
import { LWLockAcquire, LWLockRelease } from '../lmgr/lwlock.ts';
import { DeadlockTimeout, GetStartupBufferPinWaitBufId, MyProc, ProcGlobal, ProcSendSignal, ProcWaitForSignal, SetStartupBufferPinWaitBufId } from '../lmgr/proc.ts';
import { PageIsVerified, PageSetChecksum, ignore_checksum_failure } from '../page/bufpage.ts';
import { smgrcreate, smgrexists, smgrextend, smgrmaxcombine, smgrnblocks, smgrnblocks_cached, smgropen, smgrprefetch, smgrstartreadv, smgrwriteback, smgrzeroextend } from '../smgr/smgr.ts';
import { PendingBgWriterStats } from '../../utils/activity/pgstat_bgwriter.ts';
import { PendingCheckpointerStats } from '../../utils/activity/pgstat_checkpointer.ts';
import { pgstat_prepare_report_checksum_failure, pgstat_report_checksum_failures_in_db } from '../../utils/activity/pgstat_database.ts';
import { pgstat_count_io_op, pgstat_count_io_op_time, pgstat_prepare_io_time } from '../../utils/activity/pgstat_io.ts';
import { pgstat_assoc_relation } from '../../utils/activity/pgstat_relation.ts';
import { GetCurrentTimestamp, TimestampDifferenceExceeds } from '../../utils/adt/timestamp.ts';
import { errcode, errcontext_msg, errdetail, errdetail_internal, errhint_internal, errhint_plural, errmsg, errmsg_internal, error_context_stack, set_error_context_stack } from '../../utils/error/elog.ts';
import { CritSectionCount, InterruptHoldoffCount, MaxBackends, MyProcNumber, NBuffers, ProcSignalBarrierPending, VacuumCostActive, VacuumCostBalance, VacuumCostPageDirty, VacuumCostPageHit, VacuumCostPageMiss, enableFsync, set_CritSectionCount, set_InterruptHoldoffCount, set_VacuumCostBalance } from '../../utils/init/globals.ts';
import { set_ps_display_remove_suffix, set_ps_display_suffix } from '../../utils/misc/ps_status.ts';
import { CurrentMemoryContext } from '../../utils/mmgr/mcxt.ts';
import { CurrentResourceOwner, ResourceOwnerEnlarge } from '../../utils/resowner/resowner.ts';
import { binaryheap_add_unordered, binaryheap_allocate, binaryheap_build, binaryheap_first, binaryheap_free, binaryheap_remove_first, binaryheap_replace_first } from '../../../common/binaryheap.ts';
import { psprintf } from '../../../common/psprintf.ts';
import { GetRelationPath } from '../../../common/relpath.ts';
import { table_relation_size } from '../../../include/access/tableam.inline.ts';
import { CHECKPOINT_END_OF_RECOVERY, CHECKPOINT_FLUSH_UNLOGGED, CHECKPOINT_IS_SHUTDOWN, WAL_LEVEL_REPLICA } from '../../../include/access/xlog.ts';
import { InvalidXLogRecPtr } from '../../../include/access/xlogdefs.ts';
import { STANDBY_SNAPSHOT_PENDING } from '../../../include/access/xlogutils.ts';
import { PGIOAlignedBlock } from '../../../include/c.ts';
import { RELPERSISTENCE_PERMANENT, RELPERSISTENCE_TEMP, RELPERSISTENCE_UNLOGGED } from '../../../include/catalog/pg_class_d.ts';
import { murmurhash32 } from '../../../include/common/hashfn.inline.ts';
import { INIT_FORKNUM, MAIN_FORKNUM, MAX_FORKNUM } from '../../../include/common/relpath.ts';
import { refcount_hash } from '../../../include/lib/generated_types.ts';
import { BLCKSZ } from '../../../include/pg_config.ts';
import { DEFAULT_BACKEND_FLUSH_AFTER, DEFAULT_BGWRITER_FLUSH_AFTER, DEFAULT_CHECKPOINT_FLUSH_AFTER } from '../../../include/pg_config_manual.ts';
import { IOCONTEXT_NORMAL, IOOBJECT_RELATION, IOOBJECT_TEMP_RELATION, IOOP_EVICT, IOOP_EXTEND, IOOP_HIT, IOOP_READ, IOOP_REUSE, IOOP_WRITE, IOOP_WRITEBACK } from '../../../include/pgstat.ts';
import { pg_nextpower2_64 } from '../../../include/port/pg_bitutils.inline.ts';
import { instr_time } from '../../../include/portability/instr_time.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { IOMETHOD_SYNC, PGAIO_HCB_LOCAL_BUFFER_READV, PGAIO_HCB_SHARED_BUFFER_READV, PGAIO_HF_REFERENCES_LOCAL, PGAIO_HF_SYNCHRONOUS, PgAioHandleCallbacks } from '../../../include/storage/aio.ts';
import { PGAIO_RS_ERROR, PGAIO_RS_OK, PGAIO_RS_PARTIAL, PGAIO_RS_UNKNOWN, PGAIO_RS_WARNING, PgAioResult, PgAioWaitRef } from '../../../include/storage/aio_types.ts';
import { InvalidBlockNumber, MaxBlockNumber } from '../../../include/storage/block.ts';
import { BlockNumberIsValid } from '../../../include/storage/block.inline.ts';
import { InvalidBuffer } from '../../../include/storage/buf.ts';
import { BM_CHECKPOINT_NEEDED, BM_DIRTY, BM_IO_ERROR, BM_IO_IN_PROGRESS, BM_LOCKED, BM_LOCK_HAS_WAITERS, BM_LOCK_MASK, BM_LOCK_VAL_EXCLUSIVE, BM_LOCK_VAL_SHARED, BM_LOCK_VAL_SHARE_EXCLUSIVE, BM_LOCK_WAKE_IN_PROGRESS, BM_MAX_USAGE_COUNT, BM_PERMANENT, BM_PIN_COUNT_WAITER, BM_TAG_VALID, BM_VALID, BUFFER_IO_ALREADY_DONE, BUFFER_IO_IN_PROGRESS, BUFFER_IO_READY_FOR_IO, BUF_FLAG_MASK, BUF_REFCOUNT_ONE, BUF_USAGECOUNT_MASK, BUF_USAGECOUNT_ONE, BufferDesc, BufferTag, CkptSortItem, PendingWriteback, WritebackContext } from '../../../include/storage/buf_internals.ts';
import { BufMappingPartitionLock, BufTagGetForkNum, BufTagGetRelFileLocator, BufTagGetRelNumber, BufTagMatchesRelFileLocator, BufferDescriptorGetBuffer, BufferDescriptorGetIOCV, BufferTagsEqual, ClearBufferTag, GetBufferDescriptor, GetLocalBufferDescriptor, InitBufferTag, ResourceOwnerForgetBuffer, ResourceOwnerForgetBufferIO, ResourceOwnerRememberBuffer, ResourceOwnerRememberBufferIO, UnlockBufHdr, UnlockBufHdrExt } from '../../../include/storage/buf_internals.inline.ts';
import { BAS_BULKREAD, BAS_BULKWRITE, BUFFER_LOCK_EXCLUSIVE, BUFFER_LOCK_SHARE, BUFFER_LOCK_SHARE_EXCLUSIVE, BUFFER_LOCK_UNLOCK, BufferManagerRelation, DEFAULT_EFFECTIVE_IO_CONCURRENCY, DEFAULT_IO_COMBINE_LIMIT, DEFAULT_MAINTENANCE_IO_CONCURRENCY, EB_CLEAR_SIZE_CACHE, EB_CREATE_FORK_IF_NEEDED, EB_LOCK_FIRST, EB_LOCK_TARGET, EB_PERFORMING_RECOVERY, EB_SKIP_EXTENSION_LOCK, PrefetchBufferResult, RBM_NORMAL, RBM_ZERO_AND_CLEANUP_LOCK, RBM_ZERO_AND_LOCK, RBM_ZERO_ON_ERROR, READ_BUFFERS_IGNORE_CHECKSUM_FAILURES, READ_BUFFERS_ISSUE_ADVICE, READ_BUFFERS_SYNCHRONOUSLY, READ_BUFFERS_ZERO_ON_ERROR, ReadBuffersOperation } from '../../../include/storage/bufmgr.ts';
import { BufferGetBlock, BufferGetPage, BufferIsValid, LockBuffer } from '../../../include/storage/bufmgr.inline.ts';
import { PIV_IGNORE_CHECKSUM_FAILURE, PIV_LOG_LOG, PIV_ZERO_BUFFERS_ON_ERROR } from '../../../include/storage/bufpage.ts';
import { PageGetLSN, PageIsNew, PageSetLSN } from '../../../include/storage/bufpage.inline.ts';
import { IO_DIRECT_DATA } from '../../../include/storage/fd.ts';
import { ExclusiveLock } from '../../../include/storage/lockdefs.ts';
import { LW_EXCLUSIVE, LW_SHARED, LW_WS_NOT_WAITING, LW_WS_PENDING_WAKEUP, LW_WS_WAITING } from '../../../include/storage/lwlock.ts';
import { NUM_AUXILIARY_PROCS, PGPROC } from '../../../include/storage/proc.ts';
import { proclist_delete_offset, proclist_init, proclist_is_empty, proclist_node_get, proclist_push_tail_offset } from '../../../include/storage/proclist.inline.ts';
import { proclist_head, proclist_mutable_iter } from '../../../include/storage/proclist_types.ts';
import { BlockRangeReadStreamPrivate, READ_STREAM_FULL, READ_STREAM_USE_BATCHING } from '../../../include/storage/read_stream.ts';
import { RelFileLocator, RelFileLocatorBackend } from '../../../include/storage/relfilelocator.ts';
import { SpinDelayStatus } from '../../../include/storage/s_lock.ts';
import { smgrwrite } from '../../../include/storage/smgr.inline.ts';
import { RECOVERY_CONFLICT_BUFFERPIN } from '../../../include/storage/standby.ts';
import { DEBUG1, ERROR, ErrorContextCallback, LOG_SERVER_ONLY, WARNING } from '../../../include/utils/elog.ts';
import { MCXT_ALLOC_HUGE, MCXT_ALLOC_ZERO } from '../../../include/utils/palloc.ts';
import { RelationGetSmgr } from '../../../include/utils/rel.inline.ts';
import { RELEASE_PRIO_BUFFER_IOS, RELEASE_PRIO_BUFFER_PINS, RESOURCE_RELEASE_BEFORE_LOCKS, ResourceOwnerDesc } from '../../../include/utils/resowner.ts';
import { pgstat_report_wait_end, pgstat_report_wait_start } from '../../../include/utils/wait_event.inline.ts';
import { WAIT_EVENT_BUFFER_CLEANUP, WAIT_EVENT_BUFFER_EXCLUSIVE, WAIT_EVENT_BUFFER_IO, WAIT_EVENT_BUFFER_SHARED, WAIT_EVENT_BUFFER_SHARE_EXCLUSIVE } from '../../../include/utils/wait_event_types.ts';
import { pg_atomic_compare_exchange_u64, pg_atomic_fetch_and_u64, pg_atomic_fetch_or_u64, pg_atomic_fetch_sub_u64, pg_atomic_read_u64, pg_atomic_sub_fetch_u64, pg_atomic_unlocked_write_u64 } from '../../../runtime/atomics.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, allocArray, allocObjs, allocSome, byteBox, elemAt, fillAs, firstOf, globalRef, indexOf, memcpy, memset, newArray, newArrays, numbers, or64, ptrOrder, reallocOf, recast, setPlain, struct, subArr, toInt16, toInt8 } from '../../../runtime/c.ts';
import { DatumGetInt32, DatumGetPointer } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { bsearch } from '../../../runtime/libc.ts';
import { MemoryContextAllocExtended, pfree } from '../../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS, PGSemaphoreLock, PGSemaphoreUnlock, abort, finish_spin_delay, init_spin_delay, perform_spin_delay, pg_write_barrier } from '../../../runtime/process.ts';
import { recent } from '../../../runtime/shared.ts';
import { pg_qsort } from '../../../runtime/sort.ts';
import type { ReadStream } from '../aio/read_stream.ts';
import type { BufferAccessStrategyData } from './freelist.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { ForkNumber, RelPathStr } from '../../../include/common/relpath.ts';
import type { TimestampTz } from '../../../include/datatype/timestamp.ts';
import type { binaryheap } from '../../../include/lib/binaryheap.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { IOContext, IOObject } from '../../../include/pgstat.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { PgAioHandle } from '../../../include/storage/aio_internal.ts';
import type { PgAioResultStatus, PgAioReturn, PgAioTargetData } from '../../../include/storage/aio_types.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { StartBufferIOResult } from '../../../include/storage/buf_internals.ts';
import type { BufferLockMode, ReadBufferMode } from '../../../include/storage/bufmgr.ts';
import type { ConditionVariable } from '../../../include/storage/condition_variable.ts';
import type { LWLock } from '../../../include/storage/lwlock.ts';
import type { ProcNumber } from '../../../include/storage/procnumber.ts';
import type { SMgrRelationData } from '../../../include/storage/smgr.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

export const REFCOUNT_ARRAY_ENTRIES = 8;
export const BUF_WRITTEN = 1;
export const BUF_REUSABLE = 2;
export const RELS_BSEARCH_THRESHOLD = 20;
export const READV_COUNT_MASK = 127;
export const READV_COUNT_BITS = 7;
export const SH_STATUS_IN_USE = 1;
export const SH_STATUS_EMPTY = 0;
export const ST_POINTER_STEP = 1;
export const SH_GROW_MIN_FILLFACTOR = 0.1;
export const SH_MAX_SIZE = 4294967296;
export const SH_MAX_FILLFACTOR = 0.98;
export const SH_FILLFACTOR = 0.9;

/**
 * This is separated out from PrivateRefCountEntry to allow for copying all
 * the data members via struct assignment.
 */
export class PrivateRefCountData extends Struct {
  refcount: number = 0;
  lockmode: BufferLockMode = 0;
  $copy(s: any): void { this.refcount = s.refcount; this.lockmode = s.lockmode; }
  $clear(): void { this.refcount = 0; this.lockmode = 0; }
  static at(p: PrivateRefCountData, i: number): PrivateRefCountData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["refcount", 0, "i32", 0], ["lockmode", 4, "e32", 0]];
}

export class PrivateRefCountEntry extends Struct {
  buffer: Buffer = 0;
  status: number = 0;
  data: PrivateRefCountData = new PrivateRefCountData();
  $copy(s: any): void { this.buffer = s.buffer; this.status = s.status; this.data.$set(s.data); }
  $clear(): void { this.buffer = 0; this.status = 0; this.data.$zero(); }
  static at(p: PrivateRefCountEntry, i: number): PrivateRefCountEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["buffer", 0, "i32", 0], ["status", 4, "i8", 0], ["data", 8, "obj", 0, () => PrivateRefCountData]];
}

/**
 * Status of buffers to checkpoint for a particular tablespace, used
 * internally in BufferSync.
 */
export class CkptTsStatus extends Struct {
  tsId: Oid = 0;
  progress: number = 0;
  progress_slice: number = 0;
  num_to_scan: number = 0;
  num_scanned: number = 0;
  index: number = 0;
  $copy(s: any): void { this.tsId = s.tsId; this.progress = s.progress; this.progress_slice = s.progress_slice; this.num_to_scan = s.num_to_scan; this.num_scanned = s.num_scanned; this.index = s.index; }
  $clear(): void { this.tsId = 0; this.progress = 0; this.progress_slice = 0; this.num_to_scan = 0; this.num_scanned = 0; this.index = 0; }
  static at(p: CkptTsStatus, i: number): CkptTsStatus { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["tsId", 0, "u32", 0], ["progress", 8, "f64", 0], ["progress_slice", 16, "f64", 0], ["num_to_scan", 24, "i32", 0], ["num_scanned", 28, "i32", 0], ["index", 32, "i32", 0]];
}

/**
 * Type for array used to sort SMgrRelations
 *
 * FlushRelationsAllBuffers shares the same comparator function with
 * DropRelationsAllBuffers. Pointer to this struct and RelFileLocator must be
 * compatible.
 */
export class SMgrSortArray extends Struct {
  /** This must be the first member */
  rlocator: RelFileLocator = RelFileLocator.alloc();
  srel: SMgrRelationData = null;
  $copy(s: any): void { this.rlocator.$set(s.rlocator); this.srel = s.srel; }
  $clear(): void { memset(this.rlocator, 0, RelFileLocator.$size); this.srel = null; }
  static at(p: SMgrSortArray, i: number): SMgrSortArray { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["rlocator", 0, "mem", 0, () => RelFileLocator], ["srel", 16, "ptr", 0]];
}

/** For error reports. */
const $c = 'bufmgr.c';

export function sort_checkpoint_bufferids_med3(a: CkptSortItem, b: CkptSortItem, c: CkptSortItem): CkptSortItem {
  return ckpt_buforder_comparator(a, b) < 0 ? ckpt_buforder_comparator(b, c) < 0 ? b : ckpt_buforder_comparator(a, c) < 0 ? c : a : ckpt_buforder_comparator(b, c) > 0 ? b : ckpt_buforder_comparator(a, c) < 0 ? a : c;
}

export function sort_pending_writebacks_med3(a: PendingWriteback, b: PendingWriteback, c: PendingWriteback): PendingWriteback {
  return buffertag_comparator(a.tag, b.tag) < 0 ? buffertag_comparator(b.tag, c.tag) < 0 ? b : buffertag_comparator(a.tag, c.tag) < 0 ? c : a : buffertag_comparator(b.tag, c.tag) > 0 ? b : buffertag_comparator(a.tag, c.tag) < 0 ? a : c;
}

export function sort_checkpoint_bufferids_swap(a: CkptSortItem, b: CkptSortItem): void {
  const tmp = setPlain(CkptSortItem.alloc(), a, 20);
  setPlain(a, b, 20);
  setPlain(b, tmp, 20);
}

export function sort_pending_writebacks_swap(a: PendingWriteback, b: PendingWriteback): void {
  const tmp = a.$clone();
  a.$set(b);
  b.$set(tmp);
}

export function sort_checkpoint_bufferids_swapn(a: CkptSortItem, b: CkptSortItem, n: number): void {
  for (let i: number = 0; i < n; ++i) {
    sort_checkpoint_bufferids_swap(CkptSortItem.at(a, i), CkptSortItem.at(b, i));
  }
}

export function sort_pending_writebacks_swapn(a: PendingWriteback, b: PendingWriteback, n: number): void {
  for (let i: number = 0; i < n; ++i) {
    sort_pending_writebacks_swap(PendingWriteback.at(a, i), PendingWriteback.at(b, i));
  }
}

export function sort_checkpoint_bufferids(data: CkptSortItem, n: number): void {
  let a: CkptSortItem = null;
  let pa: CkptSortItem = null;
  let pb: CkptSortItem = null;
  let pc: CkptSortItem = null;
  let pd: CkptSortItem = null;
  let pl: CkptSortItem = null;
  let pm: CkptSortItem = null;
  let pn: CkptSortItem = null;
  let d1: number = 0;
  let d2: number = 0;
  let r: number = 0;
  let presorted: number = 0;
  a = data;
  loop$again: for (;;) {
    if (n < 7) {
      if (n < 2) {
        return;
      }
      for (pm = CkptSortItem.at(a, ST_POINTER_STEP); pm.$o < CkptSortItem.at(a, n * ST_POINTER_STEP).$o; pm = CkptSortItem.at(pm, ST_POINTER_STEP)) {
        for (pl = pm; pl.$o > a.$o && ckpt_buforder_comparator(CkptSortItem.at(pl, -1), pl) > 0; pl = CkptSortItem.at(pl, -ST_POINTER_STEP)) {
          sort_checkpoint_bufferids_swap(pl, CkptSortItem.at(pl, -1));
        }
      }
      return;
    }
    presorted = 1;
    for (pm = CkptSortItem.at(a, ST_POINTER_STEP); pm.$o < CkptSortItem.at(a, n * ST_POINTER_STEP).$o; pm = CkptSortItem.at(pm, ST_POINTER_STEP)) {
      if (ckpt_buforder_comparator(CkptSortItem.at(pm, -1), pm) > 0) {
        presorted = 0;
        break;
      }
    }
    if (presorted) {
      return;
    }
    pm = CkptSortItem.at(a, Math.trunc(n / 2) * ST_POINTER_STEP);
    if (n > 7) {
      pl = a;
      pn = CkptSortItem.at(a, (n - 1) * ST_POINTER_STEP);
      if (n > 40) {
        const d: number = Math.trunc(n / 8) * ST_POINTER_STEP;
        pl = sort_checkpoint_bufferids_med3(pl, CkptSortItem.at(pl, d), CkptSortItem.at(pl, 2 * d));
        pm = sort_checkpoint_bufferids_med3(CkptSortItem.at(pm, -d), pm, CkptSortItem.at(pm, d));
        pn = sort_checkpoint_bufferids_med3(CkptSortItem.at(pn, -(2 * d)), CkptSortItem.at(pn, -d), pn);
      }
      pm = sort_checkpoint_bufferids_med3(pl, pm, pn);
    }
    sort_checkpoint_bufferids_swap(a, pm);
    pa = pb = CkptSortItem.at(a, ST_POINTER_STEP);
    pc = pd = CkptSortItem.at(a, (n - 1) * ST_POINTER_STEP);
    for (;;) {
      while (pb.$o <= pc.$o && (r = ckpt_buforder_comparator(pb, a)) <= 0) {
        if (r === 0) {
          sort_checkpoint_bufferids_swap(pa, pb);
          pa = CkptSortItem.at(pa, ST_POINTER_STEP);
        }
        pb = CkptSortItem.at(pb, ST_POINTER_STEP);
      }
      while (pb.$o <= pc.$o && (r = ckpt_buforder_comparator(pc, a)) >= 0) {
        if (r === 0) {
          sort_checkpoint_bufferids_swap(pc, pd);
          pd = CkptSortItem.at(pd, -ST_POINTER_STEP);
        }
        pc = CkptSortItem.at(pc, -ST_POINTER_STEP);
      }
      if (pb.$o > pc.$o) {
        break;
      }
      sort_checkpoint_bufferids_swap(pb, pc);
      pb = CkptSortItem.at(pb, ST_POINTER_STEP);
      pc = CkptSortItem.at(pc, -ST_POINTER_STEP);
    }
    pn = CkptSortItem.at(a, n * ST_POINTER_STEP);
    d1 = (pa.$o - a.$o) / 20 < (pb.$o - pa.$o) / 20 ? (pa.$o - a.$o) / 20 : (pb.$o - pa.$o) / 20;
    sort_checkpoint_bufferids_swapn(a, CkptSortItem.at(pb, -d1), d1);
    d1 = (pd.$o - pc.$o) / 20 < (pn.$o - pd.$o) / 20 - 1 ? (pd.$o - pc.$o) / 20 : (pn.$o - pd.$o) / 20 - 1;
    sort_checkpoint_bufferids_swapn(pb, CkptSortItem.at(pn, -d1), d1);
    d1 = (pb.$o - pa.$o) / 20;
    d2 = (pd.$o - pc.$o) / 20;
    if (d1 <= d2) {
      sort_checkpoint_bufferids(a, Math.trunc(d1 / 1));
      a = CkptSortItem.at(pn, -d2);
      n = Math.trunc(d2 / ST_POINTER_STEP);
      continue loop$again;
    } else {
      sort_checkpoint_bufferids(CkptSortItem.at(pn, -d2), Math.trunc(d2 / 1));
      n = Math.trunc(d1 / ST_POINTER_STEP);
      continue loop$again;
    }
    break;
  }
}

export function sort_pending_writebacks(data: PendingWriteback, n: number): void {
  let a: PendingWriteback = null;
  let pa: PendingWriteback = null;
  let pb: PendingWriteback = null;
  let pc: PendingWriteback = null;
  let pd: PendingWriteback = null;
  let pl: PendingWriteback = null;
  let pm: PendingWriteback = null;
  let pn: PendingWriteback = null;
  let d1: number = 0;
  let d2: number = 0;
  let r: number = 0;
  let presorted: number = 0;
  a = data;
  loop$again: for (;;) {
    if (n < 7) {
      if (n < 2) {
        return;
      }
      for (pm = PendingWriteback.at(a, ST_POINTER_STEP); ptrOrder(pm, PendingWriteback.at(a, n * ST_POINTER_STEP)) < 0; pm = PendingWriteback.at(pm, ST_POINTER_STEP)) {
        for (pl = pm; ptrOrder(pl, a) > 0 && buffertag_comparator(PendingWriteback.at(pl, -1).tag, pl.tag) > 0; pl = PendingWriteback.at(pl, -ST_POINTER_STEP)) {
          sort_pending_writebacks_swap(pl, PendingWriteback.at(pl, -1));
        }
      }
      return;
    }
    presorted = 1;
    for (pm = PendingWriteback.at(a, ST_POINTER_STEP); ptrOrder(pm, PendingWriteback.at(a, n * ST_POINTER_STEP)) < 0; pm = PendingWriteback.at(pm, ST_POINTER_STEP)) {
      if (buffertag_comparator(PendingWriteback.at(pm, -1).tag, pm.tag) > 0) {
        presorted = 0;
        break;
      }
    }
    if (presorted) {
      return;
    }
    pm = PendingWriteback.at(a, Math.trunc(n / 2) * ST_POINTER_STEP);
    if (n > 7) {
      pl = a;
      pn = PendingWriteback.at(a, (n - 1) * ST_POINTER_STEP);
      if (n > 40) {
        const d: number = Math.trunc(n / 8) * ST_POINTER_STEP;
        pl = sort_pending_writebacks_med3(pl, PendingWriteback.at(pl, d), PendingWriteback.at(pl, 2 * d));
        pm = sort_pending_writebacks_med3(PendingWriteback.at(pm, -d), pm, PendingWriteback.at(pm, d));
        pn = sort_pending_writebacks_med3(PendingWriteback.at(pn, -(2 * d)), PendingWriteback.at(pn, -d), pn);
      }
      pm = sort_pending_writebacks_med3(pl, pm, pn);
    }
    sort_pending_writebacks_swap(a, pm);
    pa = pb = PendingWriteback.at(a, ST_POINTER_STEP);
    pc = pd = PendingWriteback.at(a, (n - 1) * ST_POINTER_STEP);
    for (;;) {
      while (ptrOrder(pb, pc) <= 0 && (r = buffertag_comparator(pb.tag, a.tag)) <= 0) {
        if (r === 0) {
          sort_pending_writebacks_swap(pa, pb);
          pa = PendingWriteback.at(pa, ST_POINTER_STEP);
        }
        pb = PendingWriteback.at(pb, ST_POINTER_STEP);
      }
      while (ptrOrder(pb, pc) <= 0 && (r = buffertag_comparator(pc.tag, a.tag)) >= 0) {
        if (r === 0) {
          sort_pending_writebacks_swap(pc, pd);
          pd = PendingWriteback.at(pd, -ST_POINTER_STEP);
        }
        pc = PendingWriteback.at(pc, -ST_POINTER_STEP);
      }
      if (ptrOrder(pb, pc) > 0) {
        break;
      }
      sort_pending_writebacks_swap(pb, pc);
      pb = PendingWriteback.at(pb, ST_POINTER_STEP);
      pc = PendingWriteback.at(pc, -ST_POINTER_STEP);
    }
    pn = PendingWriteback.at(a, n * ST_POINTER_STEP);
    d1 = indexOf(pa) - indexOf(a) < indexOf(pb) - indexOf(pa) ? indexOf(pa) - indexOf(a) : indexOf(pb) - indexOf(pa);
    sort_pending_writebacks_swapn(a, PendingWriteback.at(pb, -d1), d1);
    d1 = indexOf(pd) - indexOf(pc) < indexOf(pn) - indexOf(pd) - 1 ? indexOf(pd) - indexOf(pc) : indexOf(pn) - indexOf(pd) - 1;
    sort_pending_writebacks_swapn(pb, PendingWriteback.at(pn, -d1), d1);
    d1 = indexOf(pb) - indexOf(pa);
    d2 = indexOf(pd) - indexOf(pc);
    if (d1 <= d2) {
      sort_pending_writebacks(a, Math.trunc(d1 / 1));
      a = PendingWriteback.at(pn, -d2);
      n = Math.trunc(d2 / ST_POINTER_STEP);
      continue loop$again;
    } else {
      sort_pending_writebacks(PendingWriteback.at(pn, -d2), Math.trunc(d2 / 1));
      n = Math.trunc(d1 / ST_POINTER_STEP);
      continue loop$again;
    }
    break;
  }
}

export function refcount_compute_size(newsize: bigint): bigint {
  let size: bigint = 0n;
  size = newsize > 2n ? newsize : 2n;
  size = pg_nextpower2_64(size);
  if (BigInt.asUintN(64, 16n * size) >= 9223372036854775807n) {
    throw elog(21, 'simplehash.h', 332, 'refcount_compute_size')("hash table too large");
  }
  return size;
}

export function refcount_update_parameters(tb: refcount_hash, newsize: bigint): void {
  const size: bigint = refcount_compute_size(newsize);
  tb.size = size;
  tb.sizemask = Number(BigInt.asUintN(32, BigInt.asUintN(64, size - 1n)));
  if (tb.size === 4294967296n) {
    tb.grow_threshold = Math.trunc(Number(tb.size) * SH_MAX_FILLFACTOR) >>> 0;
  } else {
    tb.grow_threshold = Math.trunc(Number(tb.size) * SH_FILLFACTOR) >>> 0;
  }
}

export function refcount_initial_bucket(tb: refcount_hash, hash: number): number {
  return (hash & tb.sizemask) >>> 0;
}

export function refcount_next(tb: refcount_hash, curelem: number, startelem: number): number {
  curelem = ((curelem + 1) >>> 0 & tb.sizemask) >>> 0;
  return curelem;
}

export function refcount_prev(tb: refcount_hash, curelem: number, startelem: number): number {
  curelem = ((curelem - 1) >>> 0 & tb.sizemask) >>> 0;
  return curelem;
}

export function refcount_distance(tb: refcount_hash, optimal: number, bucket: number): number {
  if (optimal <= bucket) {
    return (bucket - optimal) >>> 0;
  } else {
    return Number(BigInt.asUintN(32, BigInt.asUintN(64, BigInt.asUintN(64, tb.size + BigInt(bucket)) - BigInt(optimal))));
  }
}

export function refcount_entry_hash(tb: refcount_hash, entry: PrivateRefCountEntry): number {
  return murmurhash32(entry.buffer >>> 0);
}

export function refcount_allocate(type: refcount_hash, size: number): any {
  return MemoryContextAllocExtended(type.ctx, size, MCXT_ALLOC_HUGE | MCXT_ALLOC_ZERO);
}

export function refcount_free(type: refcount_hash, pointer: any): void {
  pfree(pointer);
}

export function refcount_create(ctx: MemoryContextData, nelements: number, private_data: any): refcount_hash {
  let tb: refcount_hash = null;
  let size: bigint = 0n;
  tb = new refcount_hash();
  tb.ctx = ctx;
  tb.private_data = private_data;
  size = BigInt(Math.trunc(4294967296 < nelements / 0.9 ? 4294967296 : nelements / 0.9));
  size = refcount_compute_size(size);
  tb.data = allocObjs(PrivateRefCountEntry, Number(size));
  refcount_update_parameters(tb, size);
  return tb;
}

export function refcount_grow(tb: refcount_hash, newsize: bigint): void {
  const oldsize: bigint = tb.size;
  const olddata: PrivateRefCountEntry = tb.data;
  let newdata: PrivateRefCountEntry = null;
  let i: number = 0;
  let startelem: number = 0;
  let copyelem: number = 0;
  newsize = refcount_compute_size(newsize);
  tb.data = allocObjs(PrivateRefCountEntry, Number(newsize));
  refcount_update_parameters(tb, newsize);
  newdata = tb.data;
  for (i = 0; BigInt(i) < oldsize; i++) {
    const oldentry: PrivateRefCountEntry = PrivateRefCountEntry.at(olddata, i);
    let hash: number = 0;
    let optimal: number = 0;
    if (oldentry.status !== SH_STATUS_IN_USE) {
      startelem = i;
      break;
    }
    hash = refcount_entry_hash(tb, oldentry);
    optimal = refcount_initial_bucket(tb, hash);
    if (optimal === i) {
      startelem = i;
      break;
    }
  }
  copyelem = startelem;
  for (i = 0; BigInt(i) < oldsize; i++) {
    const oldentry: PrivateRefCountEntry = PrivateRefCountEntry.at(olddata, copyelem);
    if (oldentry.status === SH_STATUS_IN_USE) {
      let hash: number = 0;
      let startelem2: number = 0;
      let curelem: number = 0;
      let newentry: PrivateRefCountEntry = null;
      hash = refcount_entry_hash(tb, oldentry);
      startelem2 = refcount_initial_bucket(tb, hash);
      curelem = startelem2;
      while (true) {
        newentry = PrivateRefCountEntry.at(newdata, curelem);
        if (newentry.status === SH_STATUS_EMPTY) {
          break;
        }
        curelem = refcount_next(tb, curelem, startelem2);
      }
      newentry.$set(oldentry);
    }
    copyelem = (copyelem + 1) >>> 0;
    if (BigInt(copyelem) >= oldsize) {
      copyelem = 0;
    }
  }
  refcount_free(tb, olddata);
}

export function refcount_insert_hash_internal(tb: refcount_hash, key: Buffer, hash: number, found: Arr<boolean>): PrivateRefCountEntry {
  let startelem: number = 0;
  let curelem: number = 0;
  let data: PrivateRefCountEntry = null;
  let insertdist: number = 0;
  restart$again: for (;;) {
    insertdist = 0;
    if (tb.members >= tb.grow_threshold) {
      if (tb.size === 4294967296n) {
        throw elog(21, 'simplehash.h', 635, 'refcount_insert_hash_internal')("hash table size exceeded");
      }
      refcount_grow(tb, BigInt.asUintN(64, tb.size * 2n));
    }
    data = tb.data;
    startelem = refcount_initial_bucket(tb, hash);
    curelem = startelem;
    while (true) {
      let curdist: number = 0;
      let curhash: number = 0;
      let curoptimal: number = 0;
      const entry: PrivateRefCountEntry = PrivateRefCountEntry.at(data, curelem);
      if (entry.status === SH_STATUS_EMPTY) {
        tb.members = (tb.members + 1) >>> 0;
        entry.buffer = key;
        entry.status = SH_STATUS_IN_USE;
        found[0] = false;
        return entry;
      }
      if (entry.buffer === key) {
        found[0] = true;
        return entry;
      }
      curhash = refcount_entry_hash(tb, entry);
      curoptimal = refcount_initial_bucket(tb, curhash);
      curdist = refcount_distance(tb, curoptimal, curelem);
      if (insertdist > curdist) {
        let lastentry: PrivateRefCountEntry = entry;
        let emptyelem: number = curelem;
        let moveelem: number = 0;
        let emptydist: number = 0;
        while (true) {
          let emptyentry: PrivateRefCountEntry = null;
          emptyelem = refcount_next(tb, emptyelem, startelem);
          emptyentry = PrivateRefCountEntry.at(data, emptyelem);
          if (emptyentry.status === SH_STATUS_EMPTY) {
            lastentry = emptyentry;
            break;
          }
          if (++emptydist > 150 && tb.members / Number(tb.size) >= SH_GROW_MIN_FILLFACTOR) {
            tb.grow_threshold = 0;
            continue restart$again;
          }
        }
        moveelem = emptyelem;
        while (moveelem !== curelem) {
          let moveentry: PrivateRefCountEntry = null;
          moveelem = refcount_prev(tb, moveelem, startelem);
          moveentry = PrivateRefCountEntry.at(data, moveelem);
          lastentry.$set(moveentry);
          lastentry = moveentry;
        }
        tb.members = (tb.members + 1) >>> 0;
        entry.buffer = key;
        entry.status = SH_STATUS_IN_USE;
        found[0] = false;
        return entry;
      }
      curelem = refcount_next(tb, curelem, startelem);
      insertdist = (insertdist + 1) >>> 0;
      if (insertdist > 25 && tb.members / Number(tb.size) >= SH_GROW_MIN_FILLFACTOR) {
        tb.grow_threshold = 0;
        continue restart$again;
      }
    }
    break;
  }
}

export function refcount_insert(tb: refcount_hash, key: Buffer, found: Arr<boolean>): PrivateRefCountEntry {
  const hash: number = murmurhash32(key >>> 0);
  return refcount_insert_hash_internal(tb, key, hash, found);
}

export function refcount_lookup_hash_internal(tb: refcount_hash, key: Buffer, hash: number): PrivateRefCountEntry {
  const startelem: number = refcount_initial_bucket(tb, hash);
  let curelem: number = startelem;
  while (true) {
    const entry: PrivateRefCountEntry = PrivateRefCountEntry.at(tb.data, curelem);
    if (entry.status === SH_STATUS_EMPTY) {
      return null;
    }
    if (entry.buffer === key) {
      return entry;
    }
    curelem = refcount_next(tb, curelem, startelem);
  }
}

export function refcount_lookup(tb: refcount_hash, key: Buffer): PrivateRefCountEntry {
  const hash: number = murmurhash32(key >>> 0);
  return refcount_lookup_hash_internal(tb, key, hash);
}

export function refcount_delete_item(tb: refcount_hash, entry: PrivateRefCountEntry): void {
  let lastentry: PrivateRefCountEntry = entry;
  const hash: number = refcount_entry_hash(tb, entry);
  const startelem: number = refcount_initial_bucket(tb, hash);
  let curelem: number = 0;
  curelem = indexOf(entry) - indexOf(tb.data) >>> 0;
  tb.members = (tb.members - 1) >>> 0;
  while (true) {
    let curentry: PrivateRefCountEntry = null;
    let curhash: number = 0;
    let curoptimal: number = 0;
    curelem = refcount_next(tb, curelem, startelem);
    curentry = PrivateRefCountEntry.at(tb.data, curelem);
    if (curentry.status !== SH_STATUS_IN_USE) {
      lastentry.status = SH_STATUS_EMPTY;
      break;
    }
    curhash = refcount_entry_hash(tb, curentry);
    curoptimal = refcount_initial_bucket(tb, curhash);
    if (curoptimal === curelem) {
      lastentry.status = SH_STATUS_EMPTY;
      break;
    }
    lastentry.$set(curentry);
    lastentry = curentry;
  }
}

// Principal entry points:
//
// ReadBuffer() -- find or create a buffer holding the requested page,
//   and pin it so that no one can destroy it while this process
//   is using it.
//
// StartReadBuffer() -- as above, with separate wait step
// StartReadBuffers() -- multiple block version
// WaitReadBuffers() -- second step of above
//
// ReleaseBuffer() -- unpin a buffer
//
// MarkBufferDirty() -- mark a pinned buffer's contents as "dirty".
//   The disk write is delayed until buffer replacement or checkpoint.
//
// See also these files:
//   freelist.c -- chooses victim for buffer replacement
//   buf_table.c -- manages the buffer lookup table
// Note: these two macros only work on shared buffers, not local ones!
// Note: this macro only works on local buffers, not shared ones!
// Bits in SyncOneBuffer's return value
// This is the size (in the number of blocks) above which we scan the
// entire buffer pool to remove the buffers for all the pages of relation
// being dropped. For the relations with size below this threshold, we find
// the buffers by doing lookups in BufMapping table.
// This is separated out from PrivateRefCountEntry to allow for copying all
// the data members via struct assignment.
// How many times has the buffer been pinned by this backend.
// Is the buffer locked by this backend? BUFFER_LOCK_UNLOCK indicates that
// the buffer is not locked.
// Note that this needs to be same as the entry's corresponding
// PrivateRefCountArrayKeys[i], if the entry is stored in the array. We
// store it in both places as this is used for the hashtable key and
// because it is more convenient (passing around a PrivateRefCountEntry
// suffices to identify the buffer) and faster (checking the keys array is
// faster when checking many entries, checking the entry is faster if just
// checking a single entry).
// 64 bytes, about the size of a cache line on common systems
// Status of buffers to checkpoint for a particular tablespace, used
// internally in BufferSync.
// oid of the tablespace
// Checkpoint progress for this tablespace. To make progress comparable
// between tablespaces the progress is, for each tablespace, measured as a
// number between 0 and the total number of to-be-checkpointed pages. Each
// page checkpointed in this tablespace increments this space's progress
// by progress_slice.
// number of to-be checkpointed pages in this tablespace
// already processed pages in this tablespace
// current offset in CkptBufferIds for this tablespace
// Type for array used to sort SMgrRelations
//
// FlushRelationsAllBuffers shares the same comparator function with
// DropRelationsAllBuffers. Pointer to this struct and RelFileLocator must be
// compatible.
// This must be the first member
// GUC variables
export let zero_damaged_pages: boolean = false;
export function set_zero_damaged_pages(v: boolean): boolean { return (zero_damaged_pages = v); }

export let bgwriter_lru_maxpages: number = 100;
export function set_bgwriter_lru_maxpages(v: number): number { return (bgwriter_lru_maxpages = v); }

export let bgwriter_lru_multiplier: number = 2;
export function set_bgwriter_lru_multiplier(v: number): number { return (bgwriter_lru_multiplier = v); }

export let track_io_timing: boolean = false;
export function set_track_io_timing(v: boolean): boolean { return (track_io_timing = v); }

// How many buffers PrefetchBuffer callers should try to stay ahead of their
// ReadBuffer calls by.  Zero means "never prefetch".  This value is only used
// for buffers not belonging to tablespaces that have their
// effective_io_concurrency parameter set.
export let effective_io_concurrency: number = DEFAULT_EFFECTIVE_IO_CONCURRENCY;
export function set_effective_io_concurrency(v: number): number { return (effective_io_concurrency = v); }

// Like effective_io_concurrency, but used by maintenance code paths that might
// benefit from a higher setting because they work on behalf of many sessions.
// Overridden by the tablespace setting of the same name.
export let maintenance_io_concurrency: number = DEFAULT_MAINTENANCE_IO_CONCURRENCY;
export function set_maintenance_io_concurrency(v: number): number { return (maintenance_io_concurrency = v); }

// Limit on how many blocks should be handled in single I/O operations.
// StartReadBuffers() callers should respect it, as should other operations
// that call smgr APIs directly.  It is computed as the minimum of underlying
// GUCs io_combine_limit_guc and io_max_combine_limit.
export let io_combine_limit: number = DEFAULT_IO_COMBINE_LIMIT;
export function set_io_combine_limit(v: number): number { return (io_combine_limit = v); }

export let io_combine_limit_guc: number = DEFAULT_IO_COMBINE_LIMIT;
export function set_io_combine_limit_guc(v: number): number { return (io_combine_limit_guc = v); }

export let io_max_combine_limit: number = DEFAULT_IO_COMBINE_LIMIT;
export function set_io_max_combine_limit(v: number): number { return (io_max_combine_limit = v); }

// GUC variables about triggering kernel writeback for buffers written; OS
// dependent defaults are set via the GUC mechanism.
export let checkpoint_flush_after: number = DEFAULT_CHECKPOINT_FLUSH_AFTER;
export function set_checkpoint_flush_after(v: number): number { return (checkpoint_flush_after = v); }

export let bgwriter_flush_after: number = DEFAULT_BGWRITER_FLUSH_AFTER;
export function set_bgwriter_flush_after(v: number): number { return (bgwriter_flush_after = v); }

export let backend_flush_after: number = DEFAULT_BACKEND_FLUSH_AFTER;
export function set_backend_flush_after(v: number): number { return (backend_flush_after = v); }

// local state for LockBufferForCleanup
export let PinCountWaitBuf: BufferDesc = null;
export function set_PinCountWaitBuf(v: BufferDesc): BufferDesc { return (PinCountWaitBuf = v); }

// Backend-Private refcount management:
//
// Each buffer also has a private refcount that keeps track of the number of
// times the buffer is pinned in the current process.  This is so that the
// shared refcount needs to be modified only once if a buffer is pinned more
// than once by an individual backend.  It's also used to check that no
// buffers are still pinned at the end of transactions and when exiting. We
// also use this mechanism to track whether this backend has a buffer locked,
// and, if so, in what mode.
//
//
// To avoid - as we used to - requiring an array with NBuffers entries to keep
// track of local buffers, we use a small sequentially searched array
// (PrivateRefCountArrayKeys, with the corresponding data stored in
// PrivateRefCountArray) and an overflow hash table (PrivateRefCountHash) to
// keep track of backend local pins.
//
// Until no more than REFCOUNT_ARRAY_ENTRIES buffers are pinned at once, all
// refcounts are kept track of in the array; after that, new array entries
// displace old ones into the hash table. That way a frequently used entry
// can't get "stuck" in the hashtable while infrequent ones clog the array.
//
// Note that in most scenarios the number of pinned buffers will not exceed
// REFCOUNT_ARRAY_ENTRIES.
//
//
// To enter a buffer into the refcount tracking mechanism first reserve a free
// entry using ReservePrivateRefCountEntry() and then later, if necessary,
// fill it with NewPrivateRefCountEntry(). That split lets us avoid doing
// memory allocations in NewPrivateRefCountEntry() which can be important
// because in some scenarios it's called with a spinlock held...
export const PrivateRefCountArrayKeys: Arr<Buffer> = new Int32Array(8);
export const PrivateRefCountArray: PrivateRefCountEntry[] = allocArray(PrivateRefCountEntry, 8);

export let PrivateRefCountHash: refcount_hash = null;
export function set_PrivateRefCountHash(v: refcount_hash): refcount_hash { return (PrivateRefCountHash = v); }

export let PrivateRefCountOverflowed: number = 0;
export function set_PrivateRefCountOverflowed(v: number): number { return (PrivateRefCountOverflowed = v); }

export let PrivateRefCountClock: number = 0;
export function set_PrivateRefCountClock(v: number): number { return (PrivateRefCountClock = v); }

export let ReservedRefCountSlot: number = -1;
export function set_ReservedRefCountSlot(v: number): number { return (ReservedRefCountSlot = v); }

export let PrivateRefCountEntryLast: number = -1;
export function set_PrivateRefCountEntryLast(v: number): number { return (PrivateRefCountEntryLast = v); }

export let MaxProportionalPins: number = 0;
export function set_MaxProportionalPins(v: number): number { return (MaxProportionalPins = v); }

export const BackendWritebackContext: WritebackContext = new WritebackContext();

// ResourceOwner callbacks to hold in-progress I/Os and buffer pins
export const buffer_io_resowner_desc: ResourceOwnerDesc = struct(ResourceOwnerDesc, { name: $("buffer io"), release_phase: RESOURCE_RELEASE_BEFORE_LOCKS, release_priority: RELEASE_PRIO_BUFFER_IOS, ReleaseResource: ResOwnerReleaseBufferIO, DebugPrint: ResOwnerPrintBufferIO });
export const buffer_resowner_desc: ResourceOwnerDesc = struct(ResourceOwnerDesc, { name: $("buffer"), release_phase: RESOURCE_RELEASE_BEFORE_LOCKS, release_priority: RELEASE_PRIO_BUFFER_PINS, ReleaseResource: ResOwnerReleaseBuffer, DebugPrint: ResOwnerPrintBuffer });

/**
 * Ensure that the PrivateRefCountArray has sufficient space to store one more
 * entry. This has to be called before using NewPrivateRefCountEntry() to fill
 * a new entry - but it's perfectly fine to not use a reserved entry.
 */
export function ReservePrivateRefCountEntry(): void {
  // Already reserved (or freed), nothing to do
  if (ReservedRefCountSlot !== -1) {
    return;
  }
  {
    // First search for a free entry the array, that'll be sufficient in the
    // majority of cases.
    let i: number = 0;
    for (i = 0; i < REFCOUNT_ARRAY_ENTRIES; i++) {
      if (PrivateRefCountArrayKeys[i] === InvalidBuffer) {
        ReservedRefCountSlot = i;
        // We could return immediately, but iterating till the end of
        // the array allows compiler-autovectorization.
      }
    }
    if (ReservedRefCountSlot !== -1) {
      return;
    }
  }
  {
    // No luck. All array entries are full. Move one array entry into the hash
    // table.
    // Move entry from the current clock position in the array into the
    // hashtable. Use that slot.
    let victim_slot: number = 0;
    let victim_entry: PrivateRefCountEntry = null;
    let hashent: PrivateRefCountEntry = null;
    const found = [false];
    // select victim slot
    victim_slot = PrivateRefCountClock++ % REFCOUNT_ARRAY_ENTRIES | 0;
    victim_entry = PrivateRefCountArray[victim_slot];
    ReservedRefCountSlot = victim_slot;
    // Better be used, otherwise we shouldn't get here.
    // enter victim array entry into hashtable
    hashent = refcount_insert(PrivateRefCountHash, PrivateRefCountArrayKeys[victim_slot], found);
    // move data from the entry in the array to the hash entry
    hashent.data.$set(victim_entry.data);
    // clear the now free array slot
    PrivateRefCountArrayKeys[victim_slot] = InvalidBuffer;
    victim_entry.buffer = InvalidBuffer;
    // clear the whole data member, just for future proofing
    victim_entry.data.$zero();
    victim_entry.data.refcount = 0;
    victim_entry.data.lockmode = BUFFER_LOCK_UNLOCK;
    PrivateRefCountOverflowed++;
  }
}

/** Fill a previously reserved refcount entry. */
export function NewPrivateRefCountEntry(buffer: Buffer): PrivateRefCountEntry {
  let res: PrivateRefCountEntry = null;
  // only allowed to be called when a reservation has been made
  // use up the reserved entry
  res = PrivateRefCountArray[ReservedRefCountSlot];
  // and fill it
  PrivateRefCountArrayKeys[ReservedRefCountSlot] = buffer;
  res.buffer = buffer;
  res.data.refcount = 0;
  res.data.lockmode = BUFFER_LOCK_UNLOCK;
  // update cache for the next lookup
  PrivateRefCountEntryLast = ReservedRefCountSlot;
  ReservedRefCountSlot = -1;
  return res;
}

/**
 * Slow-path for GetPrivateRefCountEntry(). This is big enough to not be worth
 * inlining. This particularly seems to be true if the compiler is capable of
 * auto-vectorizing the code, as that imposes additional stack-alignment
 * requirements etc.
 */
export function GetPrivateRefCountEntrySlow(buffer: Buffer, do_move: boolean): PrivateRefCountEntry {
  let res: PrivateRefCountEntry = null;
  let match: number = -1;
  let i: number = 0;
  // First search for references in the array, that'll be sufficient in the
  // majority of cases.
  for (i = 0; i < REFCOUNT_ARRAY_ENTRIES; i++) {
    if (PrivateRefCountArrayKeys[i] === buffer) {
      match = i;
      // see ReservePrivateRefCountEntry() for why we don't return
    }
  }
  if (match !== -1) {
    // update cache for the next lookup
    PrivateRefCountEntryLast = match;
    return PrivateRefCountArray[match];
  }
  // By here we know that the buffer, if already pinned, isn't residing in
  // the array.
  //
  // Only look up the buffer in the hashtable if we've previously overflowed
  // into it.
  if (PrivateRefCountOverflowed === 0) {
    return null;
  }
  res = refcount_lookup(PrivateRefCountHash, buffer);
  if (res === null) {
    return null;
  } else if (!do_move) {
    // caller doesn't want us to move the hash entry into the array
    return res;
  } else {
    // move buffer from hashtable into the free array slot
    let free: PrivateRefCountEntry = null;
    let data = new PrivateRefCountData();
    // Save data and delete from hashtable while res is still valid
    data.$set(res.data);
    refcount_delete_item(PrivateRefCountHash, res);
    PrivateRefCountOverflowed--;
    // Ensure there's a free array slot
    ReservePrivateRefCountEntry();
    // Use up the reserved slot
    free = PrivateRefCountArray[ReservedRefCountSlot];
    // and fill it
    free.buffer = buffer;
    free.data.$set(data);
    PrivateRefCountArrayKeys[ReservedRefCountSlot] = buffer;
    // update cache for the next lookup
    PrivateRefCountEntryLast = ReservedRefCountSlot;
    ReservedRefCountSlot = -1;
    return free;
  }
}

/**
 * Return the PrivateRefCount entry for the passed buffer.
 *
 * Returns NULL if a buffer doesn't have a refcount entry. Otherwise, if
 * do_move is true, and the entry resides in the hashtable the entry is
 * optimized for frequent access by moving it to the array.
 */
export function GetPrivateRefCountEntry(buffer: Buffer, do_move: boolean): PrivateRefCountEntry {
  // It's very common to look up the same buffer repeatedly. To make that
  // fast, we have a one-entry cache.
  //
  // In contrast to the loop in GetPrivateRefCountEntrySlow(), here it
  // faster to check PrivateRefCountArray[].buffer, as in the case of a hit
  // fewer addresses are computed and fewer cachelines are accessed. Whereas
  // in GetPrivateRefCountEntrySlow()'s case, checking
  // PrivateRefCountArrayKeys saves a lot of memory accesses.
  if (PrivateRefCountEntryLast !== -1 && PrivateRefCountArray[PrivateRefCountEntryLast].buffer === buffer) {
    return PrivateRefCountArray[PrivateRefCountEntryLast];
  }
  // The code for the cached lookup is small enough to be worth inlining
  // into the caller. In the miss case however, that empirically doesn't
  // seem worth it.
  return GetPrivateRefCountEntrySlow(buffer, do_move);
}

/**
 * Returns how many times the passed buffer is pinned by this backend.
 *
 * Only works for shared memory buffers!
 */
export function GetPrivateRefCount(buffer: Buffer): number {
  let ref: PrivateRefCountEntry = null;
  // Not moving the entry - that's ok for the current users, but we might
  // want to change this one day.
  ref = GetPrivateRefCountEntry(buffer, false);
  if (ref === null) {
    return 0;
  }
  return ref.data.refcount;
}

/**
 * Release resources used to track the reference count of a buffer which we no
 * longer have pinned and don't want to pin again immediately.
 */
export function ForgetPrivateRefCountEntry(ref: PrivateRefCountEntry): void {
  const last = PrivateRefCountEntryLast, i = last !== -1 && PrivateRefCountArray[last] === ref ? last : PrivateRefCountArray.indexOf(ref);
  if (i >= 0) {
    ref.buffer = InvalidBuffer;
    PrivateRefCountArrayKeys[i] = InvalidBuffer;
    // Mark the just used entry as reserved - in many scenarios that
    // allows us to avoid ever having to search the array/hash for free
    // entries.
    ReservedRefCountSlot = i;
  } else {
    refcount_delete_item(PrivateRefCountHash, ref);
    PrivateRefCountOverflowed--;
  }
}

// BufferIsPinned
//   True iff the buffer is pinned (also checks for valid buffer number).
//
//   NOTE: what we check here is that *this* backend holds a pin on
//   the buffer.  We do not care whether some other backend does.

/** Implementation of PrefetchBuffer() for shared buffers. */
export function PrefetchSharedBuffer(smgr_reln: SMgrRelationData, forkNum: ForkNumber, blockNum: BlockNumber): PrefetchBufferResult {
  // identity of requested block
  let newHash: number = 0; // hash value for newTag
  let newPartitionLock: LWLock = null; // buffer partition lock for it
  let buf_id: number = 0;
  const newTag = BufferTag.alloc();
  // create a tag so we can lookup the buffer
  InitBufferTag(newTag, smgr_reln.smgr_rlocator, forkNum, blockNum);
  // determine its hash code and partition lock ID
  newHash = BufTableHashCode(newTag);
  newPartitionLock = BufMappingPartitionLock(newHash);
  // see if the block is in the buffer pool already
  LWLockAcquire(newPartitionLock, LW_SHARED);
  buf_id = BufTableLookup(newTag, newHash);
  LWLockRelease(newPartitionLock);
  const result = new PrefetchBufferResult();
  result.recent_buffer = InvalidBuffer;
  // If not in buffers, initiate prefetch
  if (buf_id < 0) {
    // USE_PREFETCH
  } else {
    // Report the buffer it was in at that time.  The caller may be able
    // to avoid a buffer table lookup, but it's not pinned and it must be
    // rechecked!
    result.recent_buffer = buf_id + 1;
  }
  // If the block *is* in buffers, we do nothing.  This is not really ideal:
  // the block might be just about to be evicted, which would be stupid
  // since we know we are going to need it soon.  But the only easy answer
  // is to bump the usage_count, which does not seem like a great solution:
  // when the caller does ultimately touch the block, usage_count would get
  // bumped again, resulting in too much favoritism for blocks that are
  // involved in a prefetch sequence. A real fix would involve some
  // additional per-buffer state, and it's not clear that there's enough of
  // a problem to justify that.
  return result;
}

/**
 * PrefetchBuffer -- initiate asynchronous read of a block of a relation
 *
 * This is named by analogy to ReadBuffer but doesn't actually allocate a
 * buffer.  Instead it tries to ensure that a future ReadBuffer for the given
 * block will not be delayed by the I/O.  Prefetching is optional.
 *
 * There are three possible outcomes:
 *
 * 1.  If the block is already cached, the result includes a valid buffer that
 * could be used by the caller to avoid the need for a later buffer lookup, but
 * it's not pinned, so the caller must recheck it.
 *
 * 2.  If the kernel has been asked to initiate I/O, the initiated_io member is
 * true.  Currently there is no way to know if the data was already cached by
 * the kernel and therefore didn't really initiate I/O, and no way to know when
 * the I/O completes other than using synchronous ReadBuffer().
 *
 * 3.  Otherwise, the buffer wasn't already cached by PostgreSQL, and
 * USE_PREFETCH is not defined (this build doesn't support prefetching due to
 * lack of a kernel facility), direct I/O is enabled, or the underlying
 * relation file wasn't found and we are in recovery.  (If the relation file
 * wasn't found and we are not in recovery, an error is raised).
 */
export function PrefetchBuffer(reln: RelationData, forkNum: ForkNumber, blockNum: BlockNumber): PrefetchBufferResult {
  if (reln.rd_rel.relpersistence === 116 /* 't' */) {
    // see comments in ReadBuffer_common
    if (reln.rd_rel.relpersistence === 116 /* 't' */ && !reln.rd_islocaltemp) {
      throw ereport(21, $c, 798, 'PrefetchBuffer')(errcode(1088), errmsg("cannot access temporary tables of other sessions"));
    }
    // pass it off to localbuf.c
    return PrefetchLocalBuffer(RelationGetSmgr(reln), forkNum, blockNum);
  } else {
    // pass it to the shared buffer version
    return PrefetchSharedBuffer(RelationGetSmgr(reln), forkNum, blockNum);
  }
}

/**
 * ReadRecentBuffer -- try to pin a block in a recently observed buffer
 *
 * Compared to ReadBuffer(), this avoids a buffer mapping lookup when it's
 * successful.  Return true if the buffer is valid and still has the expected
 * tag.  In that case, the buffer is pinned and the usage count is bumped.
 */
export function ReadRecentBuffer(rlocator: RelFileLocator, forkNum: ForkNumber, blockNum: BlockNumber, recent_buffer: Buffer): boolean {
  let bufHdr: BufferDesc = null;
  let buf_state: bigint = 0n;
  ResourceOwnerEnlarge(CurrentResourceOwner);
  ReservePrivateRefCountEntry();
  const tag = BufferTag.alloc();
  InitBufferTag(tag, rlocator, forkNum, blockNum);
  if (recent_buffer < 0) {
    const b: number = -recent_buffer - 1;
    bufHdr = GetLocalBufferDescriptor(b >>> 0);
    buf_state = pg_atomic_read_u64(bufHdr.state);
    // Is it still valid and holding the right tag?
    if ((buf_state & 16777216n) !== 0n && BufferTagsEqual(tag, bufHdr)) {
      PinLocalBuffer(bufHdr, true);
      pgBufferUsage.local_blks_hit++;
      return true;
    }
  } else {
    bufHdr = GetBufferDescriptor(recent_buffer - 1 >>> 0);
    // Is it still valid and holding the right tag?  We do an unlocked tag
    // comparison first, to make it unlikely that we'll increment the
    // usage counter of the wrong buffer, if someone calls us with a very
    // out of date recent_buffer.  Then we'll check it again if we get the
    // pin.
    if (BufferTagsEqual(tag, bufHdr) && PinBuffer(bufHdr, null, true)) {
      if (BufferTagsEqual(tag, bufHdr)) {
        pgBufferUsage.shared_blks_hit++;
        return true;
      }
      UnpinBuffer(bufHdr);
    }
  }
  return false;
}

/**
 * ReadBuffer -- a shorthand for ReadBufferExtended, for reading from main
 *   fork with RBM_NORMAL mode and default strategy.
 */
export function ReadBuffer(reln: RelationData, blockNum: BlockNumber): Buffer {
  return ReadBufferExtended(reln, MAIN_FORKNUM, blockNum, RBM_NORMAL, null);
}

/**
 * ReadBufferExtended -- returns a buffer containing the requested
 *   block of the requested relation.  If the blknum
 *   requested is P_NEW, extend the relation file and
 *   allocate a new block.  (Caller is responsible for
 *   ensuring that only one backend tries to extend a
 *   relation at the same time!)
 *
 * Returns: the buffer number for the buffer containing
 *   the block read.  The returned buffer has been pinned.
 *   Does not return on error --- elog's instead.
 *
 * Assume when this function is called, that reln has been opened already.
 *
 * In RBM_NORMAL mode, the page is read from disk, and the page header is
 * validated.  An error is thrown if the page header is not valid.  (But
 * note that an all-zero page is considered "valid"; see
 * PageIsVerified().)
 *
 * RBM_ZERO_ON_ERROR is like the normal mode, but if the page header is not
 * valid, the page is zeroed instead of throwing an error. This is intended
 * for non-critical data, where the caller is prepared to repair errors.
 *
 * In RBM_ZERO_AND_LOCK mode, if the page isn't in buffer cache already, it's
 * filled with zeros instead of reading it from disk.  Useful when the caller
 * is going to fill the page from scratch, since this saves I/O and avoids
 * unnecessary failure if the page-on-disk has corrupt page headers.
 * The page is returned locked to ensure that the caller has a chance to
 * initialize the page before it's made visible to others.
 * Caution: do not use this mode to read a page that is beyond the relation's
 * current physical EOF; that is likely to cause problems in md.c when
 * the page is modified and written out. P_NEW is OK, though.
 *
 * RBM_ZERO_AND_CLEANUP_LOCK is the same as RBM_ZERO_AND_LOCK, but acquires
 * a cleanup-strength lock on the page.
 *
 * RBM_NORMAL_NO_LOG mode is treated the same as RBM_NORMAL here.
 *
 * If strategy is not NULL, a nondefault buffer access strategy is used.
 * See buffer/README for details.
 */
export function ReadBufferExtended(reln: RelationData, forkNum: ForkNumber, blockNum: BlockNumber, mode: ReadBufferMode, strategy: BufferAccessStrategyData): Buffer {
  let buf: Buffer = 0;
  // Read the buffer, and update pgstat counters to reflect a cache hit or
  // miss.  The other-session temp-relation check is enforced by
  // ReadBuffer_common().
  buf = ReadBuffer_common(reln, RelationGetSmgr(reln), 0, forkNum, blockNum, mode, strategy);
  return buf;
}

/**
 * ReadBufferWithoutRelcache -- like ReadBufferExtended, but doesn't require
 *   a relcache entry for the relation.
 *
 * Pass permanent = true for a RELPERSISTENCE_PERMANENT relation, and
 * permanent = false for a RELPERSISTENCE_UNLOGGED relation. This function
 * cannot be used for temporary relations (and making that work might be
 * difficult, unless we only want to read temporary relations for our own
 * ProcNumber).
 */
export function ReadBufferWithoutRelcache(rlocator: RelFileLocator, forkNum: ForkNumber, blockNum: BlockNumber, mode: ReadBufferMode, strategy: BufferAccessStrategyData, permanent: boolean): Buffer {
  const smgr: SMgrRelationData = smgropen(setPlain(RelFileLocator.alloc(), rlocator, 12), -1);
  return ReadBuffer_common(null, smgr, toInt8(permanent ? RELPERSISTENCE_PERMANENT : RELPERSISTENCE_UNLOGGED), forkNum, blockNum, mode, strategy);
}

/** Convenience wrapper around ExtendBufferedRelBy() extending by one block. */
export function ExtendBufferedRel(bmr: BufferManagerRelation, forkNum: ForkNumber, strategy: BufferAccessStrategyData, flags: number): Buffer {
  const buf = [0];
  const extend_by = [1];
  ExtendBufferedRelBy(bmr.$clone(), forkNum, strategy, flags, extend_by[0], buf, extend_by);
  return buf[0];
}

/**
 * Extend relation by multiple blocks.
 *
 * Tries to extend the relation by extend_by blocks. Depending on the
 * availability of resources the relation may end up being extended by a
 * smaller number of pages (unless an error is thrown, always by at least one
 * page). *extended_by is updated to the number of pages the relation has been
 * extended to.
 *
 * buffers needs to be an array that is at least extend_by long. Upon
 * completion, the first extend_by array elements will point to a pinned
 * buffer.
 *
 * If EB_LOCK_FIRST is part of flags, the first returned buffer is
 * locked. This is useful for callers that want a buffer that is guaranteed to
 * be empty.
 */
export function ExtendBufferedRelBy(bmr: BufferManagerRelation, fork: ForkNumber, strategy: BufferAccessStrategyData, flags: number, extend_by: number, buffers: Arr<Buffer>, extended_by: Arr<number>): BlockNumber {
  if (bmr.relpersistence === 0 /* \x0 */) {
    bmr.relpersistence = bmr.rel.rd_rel.relpersistence;
  }
  return ExtendBufferedRelCommon(bmr.$clone(), fork, strategy, flags, extend_by, InvalidBlockNumber, buffers, extended_by);
}

/**
 * Extend the relation so it is at least extend_to blocks large, return buffer
 * (extend_to - 1).
 *
 * This is useful for callers that want to write a specific page, regardless
 * of the current size of the relation (e.g. useful for visibilitymap and for
 * crash recovery).
 */
export function ExtendBufferedRelTo(bmr: BufferManagerRelation, fork: ForkNumber, strategy: BufferAccessStrategyData, flags: number, extend_to: BlockNumber, mode: ReadBufferMode): Buffer {
  let current_size: BlockNumber = 0;
  const extended_by = [0];
  let buffer: Buffer = InvalidBuffer;
  if (bmr.relpersistence === 0 /* \x0 */) {
    bmr.relpersistence = bmr.rel.rd_rel.relpersistence;
  }
  // If desired, create the file if it doesn't exist.  If
  // smgr_cached_nblocks[fork] is positive then it must exist, no need for
  // an smgrexists call.
  if ((flags & EB_CREATE_FORK_IF_NEEDED) !== 0 && ((bmr.rel !== null ? RelationGetSmgr(bmr.rel) : bmr.smgr).smgr_cached_nblocks[fork] === 0 || (bmr.rel !== null ? RelationGetSmgr(bmr.rel) : bmr.smgr).smgr_cached_nblocks[fork] === InvalidBlockNumber) && !smgrexists(bmr.rel !== null ? RelationGetSmgr(bmr.rel) : bmr.smgr, fork)) {
    LockRelationForExtension(bmr.rel, ExclusiveLock);
    // recheck, fork might have been created concurrently
    if (!smgrexists(bmr.rel !== null ? RelationGetSmgr(bmr.rel) : bmr.smgr, fork)) {
      smgrcreate(bmr.rel !== null ? RelationGetSmgr(bmr.rel) : bmr.smgr, fork, (flags & EB_PERFORMING_RECOVERY) !== 0);
    }
    UnlockRelationForExtension(bmr.rel, ExclusiveLock);
  }
  // If requested, invalidate size cache, so that smgrnblocks asks the
  // kernel.
  if (flags & EB_CLEAR_SIZE_CACHE) {
    (bmr.rel !== null ? RelationGetSmgr(bmr.rel) : bmr.smgr).smgr_cached_nblocks[fork] = InvalidBlockNumber;
  }
  // Estimate how many pages we'll need to extend by. This avoids acquiring
  // unnecessarily many victim buffers.
  current_size = smgrnblocks(bmr.rel !== null ? RelationGetSmgr(bmr.rel) : bmr.smgr, fork);
  // Since no-one else can be looking at the page contents yet, there is no
  // difference between an exclusive lock and a cleanup-strength lock. Note
  // that we pass the original mode to ReadBuffer_common() below, when
  // falling back to reading the buffer to a concurrent relation extension.
  if (mode === RBM_ZERO_AND_LOCK || mode === RBM_ZERO_AND_CLEANUP_LOCK) {
    flags = (flags | EB_LOCK_TARGET) >>> 0;
  }
  const buffers = numbers(Int32Array, 64);
  while (current_size < extend_to) {
    let num_pages: number = 64;
    let first_block: BlockNumber = 0;
    if (BigInt.asUintN(64, BigInt(current_size) + BigInt(num_pages)) > BigInt(extend_to)) {
      num_pages = (extend_to - current_size) >>> 0;
    }
    first_block = ExtendBufferedRelCommon(bmr.$clone(), fork, strategy, flags, num_pages, extend_to, buffers, extended_by);
    current_size = (first_block + extended_by[0]) >>> 0;
    for (let i: number = 0; i < extended_by[0]; i++) {
      if ((first_block + i) >>> 0 !== (extend_to - 1) >>> 0) {
        ReleaseBuffer(buffers[i]);
      } else {
        buffer = buffers[i];
      }
    }
  }
  // It's possible that another backend concurrently extended the relation.
  // In that case read the buffer.
  //
  // XXX: Should we control this via a flag?
  if (buffer === InvalidBuffer) {
    buffer = ReadBuffer_common(bmr.rel, bmr.rel !== null ? RelationGetSmgr(bmr.rel) : bmr.smgr, bmr.relpersistence, fork, (extend_to - 1) >>> 0, mode, strategy);
  }
  return buffer;
}

/**
 * Lock and optionally zero a buffer, as part of the implementation of
 * RBM_ZERO_AND_LOCK or RBM_ZERO_AND_CLEANUP_LOCK.  The buffer must be already
 * pinned.  If the buffer is not already valid, it is zeroed and made valid.
 */
export function ZeroAndLockBuffer(buffer: Buffer, mode: ReadBufferMode, already_valid: boolean): void {
  let bufHdr: BufferDesc = null;
  let need_to_zero: boolean = false;
  const isLocalBuf: boolean = buffer < 0;
  let sbres: StartBufferIOResult = 0;
  if (already_valid) {
    // If the caller already knew the buffer was valid, we can skip some
    // header interaction.  The caller just wants to lock the buffer.
    need_to_zero = false;
  } else {
    if (isLocalBuf) {
      // Simple case for non-shared buffers.
      bufHdr = GetLocalBufferDescriptor(-buffer - 1 >>> 0);
      sbres = StartLocalBufferIO(bufHdr, true, true, null);
    } else {
      // Take BM_IO_IN_PROGRESS, or discover that BM_VALID has been set
      // concurrently.  Even though we aren't doing I/O, that ensures
      // that we don't zero a page that someone else has pinned.  An
      // exclusive content lock wouldn't be enough, because readers are
      // allowed to drop the content lock after determining that a tuple
      // is visible (see buffer access rules in README).
      bufHdr = GetBufferDescriptor(buffer - 1 >>> 0);
      sbres = StartSharedBufferIO(bufHdr, true, true, null);
    }
    need_to_zero = sbres === BUFFER_IO_READY_FOR_IO;
  }
  if (need_to_zero) {
    memset(BufferGetPage(buffer), 0, BLCKSZ);
    // Grab the buffer content lock before marking the page as valid, to
    // make sure that no other backend sees the zeroed page before the
    // caller has had a chance to initialize it.
    //
    // Since no-one else can be looking at the page contents yet, there is
    // no difference between an exclusive lock and a cleanup-strength
    // lock. (Note that we cannot use LockBuffer() or
    // LockBufferForCleanup() here, because they assert that the buffer is
    // already valid.)
    if (!isLocalBuf) {
      LockBuffer(buffer, BUFFER_LOCK_EXCLUSIVE);
    }
    // Set BM_VALID, terminate IO, and wake up any waiters
    if (isLocalBuf) {
      TerminateLocalBufferIO(bufHdr, false, 16777216n, false);
    } else {
      TerminateBufferIO(bufHdr, false, 16777216n, true, false);
    }
  } else if (!isLocalBuf) {
    // The buffer is valid, so we can't zero it.  The caller still expects
    // the page to be locked on return.
    if (mode === RBM_ZERO_AND_LOCK) {
      LockBuffer(buffer, BUFFER_LOCK_EXCLUSIVE);
    } else {
      LockBufferForCleanup(buffer);
    }
  }
}

/**
 * Pin a buffer for a given block.  *foundPtr is set to true if the block was
 * already present, or false if more work is required to either read it in or
 * zero it.
 */
export function PinBufferForBlock(rel: RelationData, smgr: SMgrRelationData, persistence: number, forkNum: ForkNumber, blockNum: BlockNumber, strategy: BufferAccessStrategyData, io_object: IOObject, io_context: IOContext, foundPtr: Arr<boolean>): Buffer {
  let bufHdr: BufferDesc = null;
  // Persistence should be set before
  if (persistence === RELPERSISTENCE_TEMP) {
    bufHdr = LocalBufferAlloc(smgr, forkNum, blockNum, foundPtr);
  } else {
    bufHdr = BufferAlloc(smgr, persistence, forkNum, blockNum, strategy, foundPtr, io_context);
  }
  if (foundPtr[0]) {
    TrackBufferHit(io_object, io_context, rel, persistence, smgr, forkNum, blockNum);
  }
  if (rel) {
    // While pgBufferUsage's "read" counter isn't bumped unless we reach
    // WaitReadBuffers() (so, not for hits, and not for buffers that are
    // zeroed instead), the per-relation stats always count them.
    if (rel.pgstat_info !== null ? 1 : rel.pgstat_enabled ? (pgstat_assoc_relation(rel), 1) : 0) {
      rel.pgstat_info.counts.blocks_fetched++;
    }
  }
  return BufferDescriptorGetBuffer(bufHdr);
}

/**
 * ReadBuffer_common -- common logic for all ReadBuffer variants
 *
 * smgr is required, rel is optional unless using P_NEW.
 */
export function ReadBuffer_common(rel: RelationData, smgr: SMgrRelationData, smgr_persistence: number, forkNum: ForkNumber, blockNum: BlockNumber, mode: ReadBufferMode, strategy: BufferAccessStrategyData): Buffer {
  const buffer = [0];
  let flags: number = 0;
  let persistence: number = 0;
  // Reject attempts to read non-local temporary relations; we would be
  // likely to get wrong data since we have no visibility into the owning
  // session's local buffers.  This is the canonical place for the check,
  // covering the ReadBufferExtended() entry point and any other caller that
  // supplies a Relation.
  if (rel !== null && (rel.rd_rel.relpersistence === 116 /* 't' */ && !rel.rd_islocaltemp)) {
    throw ereport(21, $c, 1296, 'ReadBuffer_common')(errcode(1088), errmsg("cannot access temporary tables of other sessions"));
  }
  // Backward compatibility path, most code should use ExtendBufferedRel()
  // instead, as acquiring the extension lock inside ExtendBufferedRel()
  // scales a lot better.
  if (blockNum === 0xffffffff) {
    let flags: number = EB_SKIP_EXTENSION_LOCK;
    // Since no-one else can be looking at the page contents yet, there is
    // no difference between an exclusive lock and a cleanup-strength
    // lock.
    if (mode === RBM_ZERO_AND_LOCK || mode === RBM_ZERO_AND_CLEANUP_LOCK) {
      flags = (flags | EB_LOCK_FIRST) >>> 0;
    }
    return ExtendBufferedRel(struct(BufferManagerRelation, { rel: rel }), forkNum, strategy, flags);
  }
  if (rel) {
    persistence = rel.rd_rel.relpersistence;
  } else {
    persistence = smgr_persistence;
  }
  if (mode === RBM_ZERO_AND_CLEANUP_LOCK || mode === RBM_ZERO_AND_LOCK) {
    const found = [false];
    let io_context: IOContext = 0;
    let io_object: IOObject = 0;
    if (persistence === RELPERSISTENCE_TEMP) {
      io_context = IOCONTEXT_NORMAL;
      io_object = IOOBJECT_TEMP_RELATION;
    } else {
      io_context = IOContextForStrategy(strategy);
      io_object = IOOBJECT_RELATION;
    }
    buffer[0] = PinBufferForBlock(rel, smgr, persistence, forkNum, blockNum, strategy, io_object, io_context, found);
    ZeroAndLockBuffer(buffer[0], mode, found[0]);
    return buffer[0];
  }
  // Signal that we are going to immediately wait. If we're immediately
  // waiting, there is no benefit in actually executing the IO
  // asynchronously, it would just add dispatch overhead.
  {
    const temp = persistence === RELPERSISTENCE_TEMP, found = [false];
    buffer[0] = PinBufferForBlock(rel, smgr, persistence, forkNum, blockNum, strategy, temp ? IOOBJECT_TEMP_RELATION : IOOBJECT_RELATION, temp ? IOCONTEXT_NORMAL : IOContextForStrategy(strategy), found);
    if (found[0]) {
      return buffer[0];
    }
  }
  flags = READ_BUFFERS_SYNCHRONOUSLY;
  if (mode === RBM_ZERO_ON_ERROR) {
    flags |= READ_BUFFERS_ZERO_ON_ERROR;
  }
  const operation = new ReadBuffersOperation();
  operation.smgr = smgr;
  operation.rel = rel;
  operation.persistence = persistence;
  operation.forknum = forkNum;
  operation.strategy = strategy;
  if (StartReadBuffersImpl(operation, buffer, blockNum, [1], flags, true)) {
    WaitReadBuffers(operation);
  }
  return buffer[0];
}

export function StartReadBuffersImpl(operation: ReadBuffersOperation, buffers: Arr<Buffer>, blockNum: BlockNumber, nblocks: Arr<number>, flags: number, allow_forwarding: boolean): boolean {
  let actual_nblocks: number = nblocks[0];
  let maxcombine: number = 0;
  let did_start_io: boolean = false;
  let io_context: IOContext = 0;
  let io_object: IOObject = 0;
  // see comments in ReadBuffer_common
  if (operation.rel !== null && (operation.rel.rd_rel.relpersistence === 116 /* 't' */ && !operation.rel.rd_islocaltemp)) {
    throw ereport(21, $c, 1392, 'StartReadBuffersImpl')(errcode(1088), errmsg("cannot access temporary tables of other sessions"));
  }
  if (operation.persistence === RELPERSISTENCE_TEMP) {
    io_context = IOCONTEXT_NORMAL;
    io_object = IOOBJECT_TEMP_RELATION;
  } else {
    io_context = IOContextForStrategy(operation.strategy);
    io_object = IOOBJECT_RELATION;
  }
  for (let i: number = 0; i < actual_nblocks; ++i) {
    const found = [false];
    if (allow_forwarding && buffers[i] !== InvalidBuffer) {
      let bufHdr: BufferDesc = null;
      // This is a buffer that was pinned by an earlier call to
      // StartReadBuffers(), but couldn't be handled in one operation at
      // that time.  The operation was split, and the caller has passed
      // an already pinned buffer back to us to handle the rest of the
      // operation.  It must continue at the expected block number.
      // It might be an already valid buffer (a hit) that followed the
      // final contiguous block of an earlier I/O (a miss) marking the
      // end of it, or a buffer that some other backend has since made
      // valid by performing the I/O for us, in which case we can handle
      // it as a hit now.  It is safe to check for a BM_VALID flag with
      // a relaxed load, because we got a fresh view of it while pinning
      // it in the previous call.
      //
      // On the other hand if we don't see BM_VALID yet, it must be an
      // I/O that was split by the previous call and we need to try to
      // start a new I/O from this block.  We're also racing against any
      // other backend that might start the I/O or even manage to mark
      // it BM_VALID after this check, but StartBufferIO() will handle
      // those cases.
      if (buffers[i] < 0) {
        bufHdr = GetLocalBufferDescriptor(-buffers[i] - 1 >>> 0);
      } else {
        bufHdr = GetBufferDescriptor(buffers[i] - 1 >>> 0);
      }
      found[0] = (pg_atomic_read_u64(bufHdr.state) & 16777216n) !== 0n;
    } else {
      buffers[i] = PinBufferForBlock(operation.rel, operation.smgr, operation.persistence, operation.forknum, (blockNum + (i >>> 0)) >>> 0, operation.strategy, io_object, io_context, found);
    }
    if (found[0]) {
      // We have a hit.  If it's the first block in the requested range,
      // we can return it immediately and report that WaitReadBuffers()
      // does not need to be called.  If the initial value of *nblocks
      // was larger, the caller will have to call again for the rest.
      if (i === 0) {
        nblocks[0] = 1;
        return false;
      }
      // Otherwise we already have an I/O to perform, but this block
      // can't be included as it is already valid.  Split the I/O here.
      // There may or may not be more blocks requiring I/O after this
      // one, we haven't checked, but they can't be contiguous with this
      // one in the way.  We'll leave this buffer pinned, forwarding it
      // to the next call, avoiding the need to unpin it here and re-pin
      // it in the next call.
      actual_nblocks = i;
      break;
    } else {
      // Check how many blocks we can cover with the same IO. The smgr
      // implementation might e.g. be limited due to a segment boundary.
      if (i === 0 && actual_nblocks > 1) {
        maxcombine = smgrmaxcombine(operation.smgr, operation.forknum, blockNum) | 0;
        if (maxcombine < actual_nblocks) {
          elog(13, $c, 1512, 'StartReadBuffersImpl')?.("limiting nblocks at %u from %u to %u", blockNum, actual_nblocks, maxcombine);
          actual_nblocks = maxcombine;
        }
      }
    }
  }
  nblocks[0] = actual_nblocks;
  // Populate information needed for I/O.
  operation.buffers = buffers;
  operation.blocknum = blockNum;
  operation.flags = flags & 0xffff;
  operation.nblocks = toInt16(actual_nblocks);
  operation.nblocks_done = 0;
  pgaio_wref_clear(operation.io_wref);
  // When using AIO, start the IO in the background. If not, issue prefetch
  // requests if desired by the caller.
  //
  // The reason we have a dedicated path for IOMETHOD_SYNC here is to
  // de-risk the introduction of AIO somewhat. It's a large architectural
  // change, with lots of chances for unanticipated performance effects.
  //
  // Use of IOMETHOD_SYNC already leads to not actually performing IO
  // asynchronously, but without the check here we'd execute IO earlier than
  // we used to. Eventually this IOMETHOD_SYNC specific path should go away.
  if (io_method !== IOMETHOD_SYNC) {
    // Try to start IO asynchronously. It's possible that no IO needs to
    // be started, if another backend already performed the IO.
    //
    // Note that if an IO is started, it might not cover the entire
    // requested range, e.g. because an intermediary block has been read
    // in by another backend.  In that case any "trailing" buffers we
    // already pinned above will be "forwarded" by read_stream.c to the
    // next call to StartReadBuffers().
    //
    // This is signalled to the caller by decrementing *nblocks *and*
    // reducing operation->nblocks. The latter is done here, but not below
    // WaitReadBuffers(), as in WaitReadBuffers() we can't "shorten" the
    // overall read size anymore, we need to retry until done in its
    // entirety or until failed.
    did_start_io = AsyncReadBuffers(operation, nblocks);
    operation.nblocks = toInt16(nblocks[0]);
  } else {
    operation.flags |= READ_BUFFERS_SYNCHRONOUSLY;
    if (flags & READ_BUFFERS_ISSUE_ADVICE) {
      // In theory we should only do this if PinBufferForBlock() had to
      // allocate new buffers above.  That way, if two calls to
      // StartReadBuffers() were made for the same blocks before
      // WaitReadBuffers(), only the first would issue the advice.
      // That'd be a better simulation of true asynchronous I/O, which
      // would only start the I/O once, but isn't done here for
      // simplicity.
      smgrprefetch(operation.smgr, operation.forknum, blockNum, actual_nblocks);
    }
    // Indicate that WaitReadBuffers() should be called. WaitReadBuffers()
    // will initiate the necessary IO.
    did_start_io = true;
  }
  CheckReadBuffersOperation(operation, !did_start_io);
  return did_start_io;
}

/**
 * Begin reading a range of blocks beginning at blockNum and extending for
 * *nblocks.  *nblocks and the buffers array are in/out parameters.  On entry,
 * the buffers elements covered by *nblocks must hold either InvalidBuffer or
 * buffers forwarded by an earlier call to StartReadBuffers() that was split
 * and is now being continued.  On return, *nblocks holds the number of blocks
 * accepted by this operation.  If it is less than the original number then
 * this operation has been split, but buffer elements up to the original
 * requested size may hold forwarded buffers to be used for a continuing
 * operation.  The caller must either start a new I/O beginning at the block
 * immediately following the blocks accepted by this call and pass those
 * buffers back in, or release them if it chooses not to.  It shouldn't make
 * any other use of or assumptions about forwarded buffers.
 *
 * If false is returned, no I/O is necessary and the buffers covered by
 * *nblocks on exit are valid and ready to be accessed.  If true is returned,
 * an I/O has been started, and WaitReadBuffers() must be called with the same
 * operation object before the buffers covered by *nblocks on exit can be
 * accessed.  Along with the operation object, the caller-supplied array of
 * buffers must remain valid until WaitReadBuffers() is called, and any
 * forwarded buffers must also be preserved for a continuing call unless
 * they are explicitly released.
 */
export function StartReadBuffers(operation: ReadBuffersOperation, buffers: Arr<Buffer>, blockNum: BlockNumber, nblocks: Arr<number>, flags: number): boolean {
  return StartReadBuffersImpl(operation, buffers, blockNum, nblocks, flags, true); // expect forwarded buffers
}

/**
 * Single block version of the StartReadBuffers().  This might save a few
 * instructions when called from another translation unit, because it is
 * specialized for nblocks == 1.
 *
 * This version does not support "forwarded" buffers: they cannot be created
 * by reading only one block and *buffer is ignored on entry.
 */
export function StartReadBuffer(operation: ReadBuffersOperation, buffer: Arr<Buffer>, blocknum: BlockNumber, flags: number): boolean {
  const nblocks = [1];
  let result: boolean = false;
  result = StartReadBuffersImpl(operation, buffer, blocknum, nblocks, flags, false); // single block, no forwarding // single block can't be short
  return result;
}

/** Perform sanity checks on the ReadBuffersOperation. */
export function CheckReadBuffersOperation(operation: ReadBuffersOperation, is_complete: boolean): void {

}

/**
 * We track various stats related to buffer hits. Because this is done in a
 * few separate places, this helper exists for convenience.
 */
export function TrackBufferHit(io_object: IOObject, io_context: IOContext, rel: RelationData, persistence: number, smgr: SMgrRelationData, forknum: ForkNumber, blocknum: BlockNumber): void {
  if (persistence === RELPERSISTENCE_TEMP) {
    pgBufferUsage.local_blks_hit += 1;
  } else {
    pgBufferUsage.shared_blks_hit += 1;
  }
  pgstat_count_io_op(io_object, io_context, IOOP_HIT, 1, 0);
  if (VacuumCostActive) {
    set_VacuumCostBalance(VacuumCostBalance + VacuumCostPageHit);
  }
  if (rel) {
    if (rel.pgstat_info !== null ? 1 : rel.pgstat_enabled ? (pgstat_assoc_relation(rel), 1) : 0) {
      rel.pgstat_info.counts.blocks_hit++;
    }
  }
}

/**
 * Helper for WaitReadBuffers() that processes the results of a readv
 * operation, raising an error if necessary.
 */
export function ProcessReadBuffersResult(operation: ReadBuffersOperation): void {
  const aio_ret: PgAioReturn = operation.io_return;
  const rs: PgAioResultStatus = aio_ret.result.status;
  let newly_read_blocks: number = 0;
  // SMGR reports the number of blocks successfully read as the result of
  // the IO operation. Thus we can simply add that to ->nblocks_done.
  if (rs !== PGAIO_RS_ERROR) {
    newly_read_blocks = aio_ret.result.result;
  }
  if (rs === PGAIO_RS_ERROR || rs === PGAIO_RS_WARNING) {
    pgaio_result_report(setPlain(PgAioResult.alloc(), aio_ret.result, 8), aio_ret.target_data, rs === PGAIO_RS_ERROR ? ERROR : WARNING);
  } else if ((aio_ret.result.status | 0) === PGAIO_RS_PARTIAL) {
    // We'll retry, so we just emit a debug message to the server log (or
    // not even that in prod scenarios).
    pgaio_result_report(setPlain(PgAioResult.alloc(), aio_ret.result, 8), aio_ret.target_data, DEBUG1);
    elog(12, $c, 1743, 'ProcessReadBuffersResult')?.("partial read, will retry");
  }
  operation.nblocks_done = toInt16(operation.nblocks_done + newly_read_blocks);
}

/**
 * Wait for the IO operation initiated by StartReadBuffers() et al to
 * complete.
 *
 * Returns true if we needed to wait for the IO operation, false otherwise.
 */
export function WaitReadBuffers(operation: ReadBuffersOperation): boolean {
  const aio_ret: PgAioReturn = operation.io_return;
  let io_context: IOContext = 0;
  let io_object: IOObject = 0;
  let needed_wait: boolean = false;
  if (operation.persistence === RELPERSISTENCE_TEMP) {
    io_context = IOCONTEXT_NORMAL;
    io_object = IOOBJECT_TEMP_RELATION;
  } else {
    io_context = IOContextForStrategy(operation.strategy);
    io_object = IOOBJECT_RELATION;
  }
  // If we get here without an IO operation having been issued, the
  // io_method == IOMETHOD_SYNC path must have been used. Otherwise the
  // caller should not have called WaitReadBuffers().
  //
  // In the case of IOMETHOD_SYNC, we start - as we used to before the
  // introducing of AIO - the IO in WaitReadBuffers(). This is done as part
  // of the retry logic below, no extra code is required.
  //
  // This path is expected to eventually go away.
  if (!pgaio_wref_valid(operation.io_wref) && io_method !== IOMETHOD_SYNC) {
    throw elog(21, $c, 1791, 'WaitReadBuffers')("waiting for read operation that didn't read");
  }
  // To handle partial reads, and IOMETHOD_SYNC, we re-issue IO until we're
  // done. We may need multiple retries, not just because we could get
  // multiple partial reads, but also because some of the remaining
  // to-be-read buffers may have been read in by other backends, limiting
  // the IO size.
  while (true) {
    const ignored_nblocks_progress = [0];
    CheckReadBuffersOperation(operation, false);
    // If there is an IO associated with the operation, we may need to
    // wait for it.
    if (pgaio_wref_valid(operation.io_wref)) {
      // Track the time spent waiting for the IO to complete. As
      // tracking a wait even if we don't actually need to wait
      //
      // a) is not cheap, due to the timestamping overhead
      //
      // b) reports some time as waiting, even if we never waited
      //
      // we first check if we already know the IO is complete.
      //
      // Note that operation->io_return is uninitialized for foreign IO,
      // so we cannot use the cheaper PGAIO_RS_UNKNOWN pre-check.
      if ((operation.foreign_io || (aio_ret.result.status | 0) === PGAIO_RS_UNKNOWN) && !pgaio_wref_check_done(operation.io_wref)) {
        const io_start = pgstat_prepare_io_time(track_io_timing);
        pgaio_wref_wait(operation.io_wref);
        needed_wait = true;
        // This just accounts for the wait time. The IO operation
        // itself was already counted earlier in AsyncReadBuffers() --
        // either by us or by another backend if this is a foreign IO.
        pgstat_count_io_op_time(io_object, io_context, IOOP_READ, io_start.$clone(), 0, 0);
      } else {
      }
      if (operation.foreign_io) {
        const buffer: Buffer = operation.buffers[operation.nblocks_done];
        const desc: BufferDesc = buffer < 0 ? GetLocalBufferDescriptor(-buffer - 1 >>> 0) : GetBufferDescriptor(buffer - 1 >>> 0);
        const buf_state: bigint = pg_atomic_read_u64(desc.state);
        if (buf_state & 16777216n) {
          const blocknum: BlockNumber = (operation.blocknum + (operation.nblocks_done >>> 0)) >>> 0;
          operation.nblocks_done = toInt16(operation.nblocks_done + 1);
          // Track this as a 'hit' for this backend. The backend
          // performing the IO will track it as a 'read'.
          TrackBufferHit(io_object, io_context, operation.rel, operation.persistence, operation.smgr, operation.forknum, blocknum);
        }
        // If the foreign IO failed and left the buffer invalid,
        // nblocks_done is not incremented. The retry loop below will
        // call AsyncReadBuffers() which will attempt the IO itself.
      } else {
        // We now are sure the IO completed. Check the results. This
        // includes reporting on errors if there were any.
        ProcessReadBuffersResult(operation);
      }
    }
    // Most of the time, the one IO we already started, will read in
    // everything.  But we need to deal with partial reads and buffers not
    // needing IO anymore.
    if (operation.nblocks_done === operation.nblocks) {
      break;
    }
    CHECK_FOR_INTERRUPTS();
    // If the IO completed only partially, we need to perform additional
    // work, consider that a form of having had to wait.
    needed_wait = true;
    // This may only complete the IO partially, either because some
    // buffers were already valid, or because of a partial read.
    //
    // NB: In contrast to after the AsyncReadBuffers() call in
    // StartReadBuffers(), we do *not* reduce
    // ReadBuffersOperation->nblocks here, callers expect the full
    // operation to be completed at this point (as more operations may
    // have been queued).
    AsyncReadBuffers(operation, ignored_nblocks_progress);
  }
  CheckReadBuffersOperation(operation, true);
  // NB: READ_DONE tracepoint was already executed in completion callback
  return needed_wait;
}

/**
 * Initiate IO for the ReadBuffersOperation
 *
 * This function only starts a single IO at a time. The size of the IO may be
 * limited to below the to-be-read blocks, if one of the buffers has
 * concurrently been read in. If the first to-be-read buffer is already valid,
 * no IO will be issued.
 *
 * To support retries after partial reads, the first operation->nblocks_done
 * buffers are skipped.
 *
 * On return *nblocks_progress is updated to reflect the number of buffers
 * affected by the call. If the first buffer is valid, *nblocks_progress is
 * set to 1 and operation->nblocks_done is incremented.
 *
 * Returns true if IO was initiated or is already in progress (foreign IO),
 * false if the buffer was already valid.
 */
export function AsyncReadBuffers(operation: ReadBuffersOperation, nblocks_progress: Arr<number>): boolean {
  const buffers: Arr<Buffer> = operation.buffers;
  let flags: number = operation.flags;
  const forknum: ForkNumber = operation.forknum;
  const persistence: number = operation.persistence;
  const nblocks_done: number = operation.nblocks_done;
  const blocknum: BlockNumber = (operation.blocknum + (nblocks_done >>> 0)) >>> 0;
  const io_buffers: Arr<Buffer> = subArr(operation.buffers, nblocks_done);
  let io_buffers_len: number = 0;
  let ioh: PgAioHandle = null;
  let ioh_flags: number = 0;
  let io_context: IOContext = 0;
  let io_object: IOObject = 0;
  let status: StartBufferIOResult = 0;
  if (persistence === RELPERSISTENCE_TEMP) {
    io_context = IOCONTEXT_NORMAL;
    io_object = IOOBJECT_TEMP_RELATION;
  } else {
    io_context = IOContextForStrategy(operation.strategy);
    io_object = IOOBJECT_RELATION;
  }
  // When this IO is executed synchronously, either because the caller will
  // immediately block waiting for the IO or because IOMETHOD_SYNC is used,
  // the AIO subsystem needs to know.
  if (flags & READ_BUFFERS_SYNCHRONOUSLY) {
    ioh_flags = (ioh_flags | PGAIO_HF_SYNCHRONOUS) >>> 0;
  }
  if (persistence === RELPERSISTENCE_TEMP) {
    ioh_flags = (ioh_flags | PGAIO_HF_REFERENCES_LOCAL) >>> 0;
  }
  // If zero_damaged_pages is enabled, add the READ_BUFFERS_ZERO_ON_ERROR
  // flag. The reason for that is that, hopefully, zero_damaged_pages isn't
  // set globally, but on a per-session basis. The completion callback,
  // which may be run in other processes, e.g. in IO workers, may have a
  // different value of the zero_damaged_pages GUC.
  //
  // XXX: We probably should eventually use a different flag for
  // zero_damaged_pages, so we can report different log levels / error codes
  // for zero_damaged_pages and ZERO_ON_ERROR.
  if (zero_damaged_pages) {
    flags |= READ_BUFFERS_ZERO_ON_ERROR;
  }
  // For the same reason as with zero_damaged_pages we need to use this
  // backend's ignore_checksum_failure value.
  if (ignore_checksum_failure) {
    flags |= READ_BUFFERS_IGNORE_CHECKSUM_FAILURES;
  }
  // To be allowed to report stats in the local completion callback we need
  // to prepare to report stats now. This ensures we can safely report the
  // checksum failure even in a critical section.
  pgstat_prepare_report_checksum_failure(operation.smgr.smgr_rlocator.dbOid);
  // We must get an IO handle before StartBufferIO(), as pgaio_io_acquire()
  // might block, which we don't want after setting IO_IN_PROGRESS. If we
  // don't need to do the IO, we'll release the handle.
  //
  // If we need to wait for IO before we can get a handle, submit
  // already-staged IO first, so that other backends don't need to wait.
  // There wouldn't be a deadlock risk, as pgaio_io_acquire() just needs to
  // wait for already submitted IO, which doesn't require additional locks,
  // but it could still cause undesirable waits.
  //
  // A secondary benefit is that this would allow us to measure the time in
  // pgaio_io_acquire() without causing undue timer overhead in the common,
  // non-blocking, case.  However, currently the pgstats infrastructure
  // doesn't really allow that because it doesn't have an API to report
  // "accumulated" time.
  ioh = pgaio_io_acquire_nb(CurrentResourceOwner, operation.io_return);
  if (ioh === null) {
    pgaio_submit_staged();
    ioh = pgaio_io_acquire(CurrentResourceOwner, operation.io_return);
  }
  operation.foreign_io = false;
  pgaio_wref_clear(operation.io_wref);
  // Try to start IO on the first buffer in a new run of blocks. If AIO is
  // in progress, be it in this backend or another backend, we just
  // associate the wait reference with the operation and wait in
  // WaitReadBuffers(). This turns out to be important for performance in
  // two workloads:
  //
  // 1) A read stream that has to read the same block multiple times within
  // the readahead distance. This can happen e.g. for the table accesses of
  // an index scan.
  //
  // 2) Concurrent scans by multiple backends on the same relation.
  //
  // If we were to synchronously wait for the in-progress IO, we'd not be
  // able to keep enough I/O in flight.
  //
  // If we do find there is ongoing I/O for the buffer, we set up a 1-block
  // ReadBuffersOperation that WaitReadBuffers then can wait on.
  //
  // It's possible that another backend has started IO on the buffer but not
  // yet set its wait reference. In this case, we have no choice but to wait
  // for either the wait reference to be valid or the IO to be done.
  status = StartBufferIO(buffers[nblocks_done], true, true, operation.io_wref);
  if (status !== BUFFER_IO_READY_FOR_IO) {
    pgaio_io_release(ioh);
    nblocks_progress[0] = 1;
    if (status === BUFFER_IO_ALREADY_DONE) {
      // Someone has already completed this block, we're done.
      //
      // When IO is necessary, ->nblocks_done is updated in
      // ProcessReadBuffersResult(), but that is not called if no IO is
      // necessary. Thus update here.
      operation.nblocks_done = toInt16(operation.nblocks_done + 1);
      // Report and track this as a 'hit' for this backend, even though
      // it must have started out as a miss in PinBufferForBlock(). The
      // other backend will track this as a 'read'.
      TrackBufferHit(io_object, io_context, operation.rel, operation.persistence, operation.smgr, operation.forknum, blocknum);
      return false;
    }
    // The IO is already in-progress
    operation.foreign_io = true;
    return true;
  }
  const io_pages: Arr<any> = newArray(128, null);
  io_pages[0] = BufferGetBlock(buffers[nblocks_done]);
  io_buffers_len = 1;
  // NB: As little code as possible should be added between the
  // StartBufferIO() above, the further StartBufferIO()s below and the
  // smgrstartreadv(), as some of the buffers are now marked as
  // IO_IN_PROGRESS and will thus cause other backends to wait.
  // How many neighboring-on-disk blocks can we scatter-read into other
  // buffers at the same time?  In this case we don't wait if we see an I/O
  // already in progress (see comment above).
  for (let i: number = nblocks_done + 1; i < operation.nblocks; i++) {
    // Must be consecutive block numbers.
    status = StartBufferIO(buffers[i], true, false, null);
    if (status !== BUFFER_IO_READY_FOR_IO) {
      break;
    }
    io_pages[io_buffers_len++] = BufferGetBlock(buffers[i]);
  }
  // get a reference to wait for in WaitReadBuffers()
  pgaio_io_get_wref(ioh, operation.io_wref);
  // provide the list of buffers to the completion callbacks
  pgaio_io_set_handle_data_32(ioh, recast(io_buffers, "u32"), io_buffers_len & 0xff);
  pgaio_io_register_callbacks(ioh, (persistence === RELPERSISTENCE_TEMP ? PGAIO_HCB_LOCAL_BUFFER_READV : PGAIO_HCB_SHARED_BUFFER_READV) >>> 0, flags & 0xff);
  pgaio_io_set_flag(ioh, ioh_flags);
  let io_start = new instr_time();
  // ---
  // Even though we're trying to issue IO asynchronously, track the time
  // in smgrstartreadv():
  // - if io_method == IOMETHOD_SYNC, we will always perform the IO
  //   immediately
  // - the io method might not support the IO (e.g. worker IO for a temp
  //   table)
  // ---
  io_start.$set(pgstat_prepare_io_time(track_io_timing));
  smgrstartreadv(ioh, operation.smgr, forknum, blocknum, io_pages, io_buffers_len >>> 0);
  pgstat_count_io_op_time(io_object, io_context, IOOP_READ, io_start.$clone(), 1, io_buffers_len * BLCKSZ);
  if (persistence === RELPERSISTENCE_TEMP) {
    pgBufferUsage.local_blks_read += io_buffers_len;
  } else {
    pgBufferUsage.shared_blks_read += io_buffers_len;
  }
  // Track vacuum cost when issuing IO, not after waiting for it. Otherwise
  // we could end up issuing a lot of IO in a short timespan, despite a low
  // cost limit.
  if (VacuumCostActive) {
    set_VacuumCostBalance(VacuumCostBalance + VacuumCostPageMiss * io_buffers_len);
  }
  nblocks_progress[0] = io_buffers_len;
  return true;
}

/**
 * BufferAlloc -- subroutine for PinBufferForBlock.  Handles lookup of a shared
 *   buffer.  If no buffer exists already, selects a replacement victim and
 *   evicts the old page, but does NOT read in new page.
 *
 * "strategy" can be a buffer replacement strategy object, or NULL for
 * the default strategy.  The selected buffer's usage_count is advanced when
 * using the default strategy, but otherwise possibly not (see PinBuffer).
 *
 * The returned buffer is pinned and is already marked as holding the
 * desired page.  If it already did have the desired page, *foundPtr is
 * set true.  Otherwise, *foundPtr is set false.
 *
 * io_context is passed as an output parameter to avoid calling
 * IOContextForStrategy() when there is a shared buffers hit and no IO
 * statistics need be captured.
 *
 * No locks are held either at entry or exit.
 */
let BufferAlloc$newTag: BufferTag = null;

export function BufferAlloc(smgr: SMgrRelationData, relpersistence: number, forkNum: ForkNumber, blockNum: BlockNumber, strategy: BufferAccessStrategyData, foundPtr: Arr<boolean>, io_context: IOContext): BufferDesc {
  const loc: RelFileLocator = smgr.smgr_rlocator, slot = (Math.imul(loc.relNumber, 31) ^ blockNum ^ forkNum << 7) & 1023, guess = recent[slot];
  if (guess >= 0 && guess < NBuffers) {
    const buf = GetBufferDescriptor(guess), m = buf.$m.i32, o = buf.$o / 4, k = loc.$m, p = loc.$o;
    const same = (): boolean => m[o + 4] === (blockNum | 0) && m[o + 2] === k.getI32(p + 8) && m[o + 3] === forkNum && m[o + 1] === k.getI32(p + 4) && m[o] === k.getI32(p);
    if (same() && (Atomics.load(m, o + 24 / 4) & BM_VALID) !== 0) {
      ResourceOwnerEnlarge(CurrentResourceOwner);
      ReservePrivateRefCountEntry();
      if (PinBuffer(buf, strategy, true)) {
        if (same()) {
          foundPtr[0] = true;
          return buf;
        }
        UnpinBuffer(buf);
      }
    }
  }
  const newTag = BufferAlloc$newTag ??= BufferTag.alloc(); // identity of requested block
  let newHash: number = 0; // hash value for newTag
  let newPartitionLock: LWLock = null; // buffer partition lock for it
  let existing_buf_id: number = 0;
  let victim_buffer: Buffer = 0;
  let victim_buf_hdr: BufferDesc = null;
  let victim_buf_state: bigint = 0n;
  let set_bits: bigint = 0n;
  // Make sure we will have room to remember the buffer pin
  ResourceOwnerEnlarge(CurrentResourceOwner);
  ReservePrivateRefCountEntry();
  // create a tag so we can lookup the buffer
  InitBufferTag(newTag, smgr.smgr_rlocator, forkNum, blockNum);
  // determine its hash code and partition lock ID
  newHash = BufTableHashCode(newTag);
  newPartitionLock = BufMappingPartitionLock(newHash);
  // see if the block is in the buffer pool already
  LWLockAcquire(newPartitionLock, LW_SHARED);
  existing_buf_id = BufTableLookup(newTag, newHash);
  recent[slot] = existing_buf_id;
  if (existing_buf_id >= 0) {
    let buf: BufferDesc = null;
    let valid: boolean = false;
    // Found it.  Now, pin the buffer so no one can steal it from the
    // buffer pool, and check to see if the correct data has been loaded
    // into the buffer.
    buf = GetBufferDescriptor(existing_buf_id >>> 0);
    valid = PinBuffer(buf, strategy, false);
    // Can release the mapping lock as soon as we've pinned it
    LWLockRelease(newPartitionLock);
    foundPtr[0] = true;
    if (!valid) {
      // We can only get here if (a) someone else is still reading in
      // the page, (b) a previous read attempt failed, or (c) someone
      // called StartReadBuffers() but not yet WaitReadBuffers().
      foundPtr[0] = false;
    }
    return buf;
  }
  // Didn't find it in the buffer pool.  We'll have to initialize a new
  // buffer.  Remember to unlock the mapping lock while doing the work.
  LWLockRelease(newPartitionLock);
  // Acquire a victim buffer. Somebody else might try to do the same, we
  // don't hold any conflicting locks. If so we'll have to undo our work
  // later.
  victim_buffer = GetVictimBuffer(strategy, io_context);
  victim_buf_hdr = GetBufferDescriptor(victim_buffer - 1 >>> 0);
  // Try to make a hashtable entry for the buffer under its new tag. If
  // somebody else inserted another buffer for the tag, we'll release the
  // victim buffer we acquired and use the already inserted one.
  LWLockAcquire(newPartitionLock, LW_EXCLUSIVE);
  existing_buf_id = BufTableInsert(newTag, newHash, victim_buf_hdr.buf_id);
  if (existing_buf_id >= 0) {
    let existing_buf_hdr: BufferDesc = null;
    let valid: boolean = false;
    // Got a collision. Someone has already done what we were about to do.
    // We'll just handle this as if it were found in the buffer pool in
    // the first place.  First, give up the buffer we were planning to
    // use.
    //
    // We could do this after releasing the partition lock, but then we'd
    // have to call ResourceOwnerEnlarge() & ReservePrivateRefCountEntry()
    // before acquiring the lock, for the rare case of such a collision.
    UnpinBuffer(victim_buf_hdr);
    // remaining code should match code at top of routine
    existing_buf_hdr = GetBufferDescriptor(existing_buf_id >>> 0);
    valid = PinBuffer(existing_buf_hdr, strategy, false);
    // Can release the mapping lock as soon as we've pinned it
    LWLockRelease(newPartitionLock);
    foundPtr[0] = true;
    if (!valid) {
      // We can only get here if (a) someone else is still reading in
      // the page, (b) a previous read attempt failed, or (c) someone
      // called StartReadBuffers() but not yet WaitReadBuffers().
      foundPtr[0] = false;
    }
    return existing_buf_hdr;
  }
  // Need to lock the buffer header too in order to change its tag.
  victim_buf_state = LockBufHdr(victim_buf_hdr);
  // some sanity checks while we hold the buffer header lock
  setPlain(victim_buf_hdr, newTag, 20);
  // Make sure BM_PERMANENT is set for buffers that must be written at every
  // checkpoint.  Unlogged buffers only need to be written at shutdown
  // checkpoints, except for their "init" forks, which need to be treated
  // just like permanent relations.
  set_bits = set_bits | 33816576n;
  if (relpersistence === RELPERSISTENCE_PERMANENT || (forkNum | 0) === INIT_FORKNUM) {
    set_bits = set_bits | 2147483648n;
  }
  UnlockBufHdrExt(victim_buf_hdr, victim_buf_state, set_bits, 0n, 0);
  LWLockRelease(newPartitionLock);
  // Buffer contents are currently invalid.
  foundPtr[0] = false;
  return victim_buf_hdr;
}

/**
 * InvalidateBuffer -- mark a shared buffer invalid.
 *
 * The buffer header spinlock must be held at entry.  We drop it before
 * returning.  (This is sane because the caller must have locked the
 * buffer in order to be sure it should be dropped.)
 *
 * This is used only in contexts such as dropping a relation.  We assume
 * that no other backend could possibly be interested in using the page,
 * so the only reason the buffer might be pinned is if someone else is
 * trying to write it out.  We have to let them finish before we can
 * reclaim the buffer.
 *
 * The buffer could get reclaimed by someone else while we are waiting
 * to acquire the necessary locks; if so, don't mess it up.
 */
export function InvalidateBuffer(buf: BufferDesc): void {
  let oldTag: BufferTag;
  let oldHash: number = 0;
  let oldPartitionLock: LWLock = null;
  let oldFlags: number = 0;
  let buf_state: bigint = 0n;
  oldTag = BufferTag.alloc(); // hash value for oldTag // buffer partition lock for it
  // Save the original buffer tag before dropping the spinlock
  setPlain(oldTag, buf, 20);
  UnlockBufHdr(buf);
  // Need to compute the old tag's hashcode and partition lock ID. XXX is it
  // worth storing the hashcode in BufferDesc so we need not recompute it
  // here?  Probably not.
  oldHash = BufTableHashCode(oldTag);
  oldPartitionLock = BufMappingPartitionLock(oldHash);
  retry$again: for (;;) {
    // Acquire exclusive mapping lock in preparation for changing the buffer's
    // association.
    LWLockAcquire(oldPartitionLock, LW_EXCLUSIVE);
    // Re-lock the buffer header
    buf_state = LockBufHdr(buf);
    // If it's changed while we were waiting for lock, do nothing
    if (!BufferTagsEqual(buf, oldTag)) {
      UnlockBufHdr(buf);
      LWLockRelease(oldPartitionLock);
      return;
    }
    // We assume the reason for it to be pinned is that either we were
    // asynchronously reading the page in before erroring out or someone else
    // is flushing the page out.  Wait for the IO to finish.  (This could be
    // an infinite loop if the refcount is messed up... it would be nice to
    // time out after awhile, but there seems no way to be sure how many loops
    // may be needed.  Note that if the other guy has pinned the buffer but
    // not yet done StartBufferIO, WaitIO will fall through and we'll
    // effectively be busy-looping here.)
    if (Number(BigInt.asUintN(32, buf_state & 262143n)) !== 0) {
      UnlockBufHdr(buf);
      LWLockRelease(oldPartitionLock);
      // safety check: should definitely not be our *own* pin
      if (GetPrivateRefCount(BufferDescriptorGetBuffer(buf)) > 0) {
        throw elog(21, $c, 2428, 'InvalidateBuffer')("buffer is pinned in InvalidateBuffer");
      }
      WaitIO(buf);
      continue retry$again;
    }
    // An invalidated buffer should not have any backends waiting to lock the
    // buffer, therefore BM_LOCK_WAKE_IN_PROGRESS should not be set.
    // Clear out the buffer's tag and flags.  We must do this to ensure that
    // linear scans of the buffer array don't think the buffer is valid.
    oldFlags = Number(BigInt.asUintN(32, buf_state & 17175674880n));
    ClearBufferTag(buf);
    UnlockBufHdrExt(buf, buf_state, 0n, 17179607040n, 0);
    // Remove the buffer from the lookup hashtable, if it was in there.
    if (oldFlags & BM_TAG_VALID) {
      BufTableDelete(oldTag, oldHash);
    }
    // Done with mapping lock.
    LWLockRelease(oldPartitionLock);
    break;
  }
}

/**
 * Helper routine for GetVictimBuffer()
 *
 * Needs to be called on a buffer with a valid tag, pinned, but without the
 * buffer header spinlock held.
 *
 * Returns true if the buffer can be reused, in which case the buffer is only
 * pinned by this backend and marked as invalid, false otherwise.
 */
export function InvalidateVictimBuffer(buf_hdr: BufferDesc): boolean {
  let buf_state: bigint = 0n;
  let hash: number = 0;
  let partition_lock: LWLock = null;
  let tag = BufferTag.alloc();
  // have buffer pinned, so it's safe to read tag without lock
  setPlain(tag, buf_hdr, 20);
  hash = BufTableHashCode(tag);
  partition_lock = BufMappingPartitionLock(hash);
  LWLockAcquire(partition_lock, LW_EXCLUSIVE);
  // lock the buffer header
  buf_state = LockBufHdr(buf_hdr);
  // We have the buffer pinned nobody else should have been able to unset
  // this concurrently.
  // If somebody else pinned the buffer since, or even worse, dirtied it,
  // give up on this buffer: It's clearly in use.
  if (Number(BigInt.asUintN(32, buf_state & 262143n)) !== 1 || (buf_state & 8388608n) !== 0n) {
    UnlockBufHdr(buf_hdr);
    LWLockRelease(partition_lock);
    return false;
  }
  // An invalidated buffer should not have any backends waiting to lock the
  // buffer, therefore BM_LOCK_WAKE_IN_PROGRESS should not be set.
  // Clear out the buffer's tag and flags and usagecount.  This is not
  // strictly required, as BM_TAG_VALID/BM_VALID needs to be checked before
  // doing anything with the buffer. But currently it's beneficial, as the
  // cheaper pre-check for several linear scans of shared buffers use the
  // tag (see e.g. FlushDatabaseBuffers()).
  ClearBufferTag(buf_hdr);
  UnlockBufHdrExt(buf_hdr, buf_state, 0n, 17179607040n, 0);
  // finally delete buffer from the buffer mapping table
  BufTableDelete(tag, hash);
  LWLockRelease(partition_lock);
  buf_state = pg_atomic_read_u64(buf_hdr.state);
  return true;
}

export function GetVictimBuffer(strategy: BufferAccessStrategyData, io_context: IOContext): Buffer {
  let buf_hdr: BufferDesc = null;
  let buf: Buffer = 0;
  let buf_state = [0n];
  let from_ring = [false];
  // Ensure, before we pin a victim buffer, that there's a free refcount
  // entry and resource owner slot for the pin.
  ReservePrivateRefCountEntry();
  ResourceOwnerEnlarge(CurrentResourceOwner);
  again$again: for (;;) {
    // we return here if a prospective victim buffer gets used concurrently
    // Select a victim buffer.  The buffer is returned pinned and owned by
    // this backend.
    buf_hdr = StrategyGetBuffer(strategy, buf_state, from_ring);
    buf = BufferDescriptorGetBuffer(buf_hdr);
    // We shouldn't have any other pins for this buffer.
    CheckBufferIsPinnedOnce(buf);
    // If the buffer was dirty, try to write it out.  There is a race
    // condition here, another backend could dirty the buffer between
    // StrategyGetBuffer() checking that it is not in use and invalidating the
    // buffer below. That's addressed by InvalidateVictimBuffer() verifying
    // that the buffer is not dirty.
    if (buf_state[0] & 8388608n) {
      // We need a share-exclusive lock on the buffer contents to write it
      // out (else we might write invalid data, eg because someone else is
      // compacting the page contents while we write).  We must use a
      // conditional lock acquisition here to avoid deadlock.  Even though
      // the buffer was not pinned (and therefore surely not locked) when
      // StrategyGetBuffer returned it, someone else could have pinned and
      // (share-)exclusive-locked it by the time we get here. If we try to
      // get the lock unconditionally, we'd block waiting for them; if they
      // later block waiting for us, deadlock ensues. (This has been
      // observed to happen when two backends are both trying to split btree
      // index pages, and the second one just happens to be trying to split
      // the page the first one got from StrategyGetBuffer.)
      if (!BufferLockConditional(buf, buf_hdr, BUFFER_LOCK_SHARE_EXCLUSIVE)) {
        // Someone else has locked the buffer, so give it up and loop back
        // to get another one.
        UnpinBuffer(buf_hdr);
        continue again$again;
      }
      // If using a nondefault strategy, and this victim came from the
      // strategy ring, let the strategy decide whether to reject it when
      // reusing it would require a WAL flush.  This only applies to
      // permanent buffers; unlogged buffers can have fake LSNs, so
      // XLogNeedsFlush() is not meaningful for them.
      //
      // We need to hold the content lock in at least share-exclusive mode
      // to safely inspect the page LSN, so this couldn't have been done
      // inside StrategyGetBuffer().
      if (strategy !== null && from_ring[0] && (buf_state[0] & 2147483648n) !== 0n && XLogNeedsFlush(PageGetLSN(BufferBlocks.$add(buf_hdr.buf_id * 8192))) && StrategyRejectBuffer(strategy, buf_hdr, from_ring[0])) {
        UnlockReleaseBuffer(buf);
        continue again$again;
      }
      // OK, do the I/O
      FlushBuffer(buf_hdr, null, IOOBJECT_RELATION, io_context);
      LockBuffer(buf, BUFFER_LOCK_UNLOCK);
      ScheduleBufferTagForWriteback(BackendWritebackContext, io_context, buf_hdr);
    }
    if (buf_state[0] & 16777216n) {
      // When a BufferAccessStrategy is in use, blocks evicted from shared
      // buffers are counted as IOOP_EVICT in the corresponding context
      // (e.g. IOCONTEXT_BULKWRITE). Shared buffers are evicted by a
      // strategy in two cases: 1) while initially claiming buffers for the
      // strategy ring 2) to replace an existing strategy ring buffer
      // because it is pinned or in use and cannot be reused.
      //
      // Blocks evicted from buffers already in the strategy ring are
      // counted as IOOP_REUSE in the corresponding strategy context.
      //
      // At this point, we can accurately count evictions and reuses,
      // because we have successfully claimed the valid buffer. Previously,
      // we may have been forced to release the buffer due to concurrent
      // pinners or erroring out.
      pgstat_count_io_op(IOOBJECT_RELATION, io_context, (from_ring[0] ? IOOP_REUSE : IOOP_EVICT) >>> 0, 1, 0);
    }
    // If the buffer has an entry in the buffer mapping table, delete it. This
    // can fail because another backend could have pinned or dirtied the
    // buffer.
    if ((buf_state[0] & 33554432n) !== 0n && !InvalidateVictimBuffer(buf_hdr)) {
      UnpinBuffer(buf_hdr);
      continue again$again;
    }
    // a final set of sanity checks
    return buf;
  }
}

/**
 * Return the maximum number of buffers that a backend should try to pin once,
 * to avoid exceeding its fair share.  This is the highest value that
 * GetAdditionalPinLimit() could ever return.  Note that it may be zero on a
 * system with a very small buffer pool relative to max_connections.
 */
export function GetPinLimit(): number {
  return MaxProportionalPins;
}

/**
 * Return the maximum number of additional buffers that this backend should
 * pin if it wants to stay under the per-backend limit, considering the number
 * of buffers it has already pinned.  Unlike LimitAdditionalPins(), the limit
 * return by this function can be zero.
 */
export function GetAdditionalPinLimit(): number {
  let estimated_pins_held: number = 0;
  // We get the number of "overflowed" pins for free, but don't know the
  // number of pins in PrivateRefCountArray.  The cost of calculating that
  // exactly doesn't seem worth it, so just assume the max.
  estimated_pins_held = PrivateRefCountOverflowed + REFCOUNT_ARRAY_ENTRIES >>> 0;
  // Is this backend already holding more than its fair share?
  if (estimated_pins_held > MaxProportionalPins) {
    return 0;
  }
  return (MaxProportionalPins - estimated_pins_held) >>> 0;
}

/**
 * Limit the number of pins a batch operation may additionally acquire, to
 * avoid running out of pinnable buffers.
 *
 * One additional pin is always allowed, on the assumption that the operation
 * requires at least one to make progress.
 */
export function LimitAdditionalPins(additional_pins: Arr<number>): void {
  let limit: number = 0;
  if (additional_pins[0] <= 1) {
    return;
  }
  limit = GetAdditionalPinLimit();
  limit = limit > 1 ? limit : 1;
  if (limit < additional_pins[0]) {
    additional_pins[0] = limit;
  }
}

/**
 * Logic shared between ExtendBufferedRelBy(), ExtendBufferedRelTo(). Just to
 * avoid duplicating the tracing and relpersistence related logic.
 */
export function ExtendBufferedRelCommon(bmr: BufferManagerRelation, fork: ForkNumber, strategy: BufferAccessStrategyData, flags: number, extend_by_in: number, extend_upto: BlockNumber, buffers: Arr<Buffer>, extended_by: Arr<number>): BlockNumber {
  const extend_by = [extend_by_in];
  let first_block: BlockNumber = 0;
  if (bmr.relpersistence === RELPERSISTENCE_TEMP) {
    // Reject attempts to extend non-local temporary relations; we have no
    // ability to transfer about-to-be-created local buffers into the
    // owning session's local buffers.  This is the canonical place for
    // the check, covering any attempt to extend a non-local temporary
    // relation.
    if (bmr.rel !== null && (bmr.rel.rd_rel.relpersistence === 116 /* 't' */ && !bmr.rel.rd_islocaltemp)) {
      throw ereport(21, $c, 2781, 'ExtendBufferedRelCommon')(errcode(1088), errmsg("cannot access temporary tables of other sessions"));
    }
    first_block = ExtendBufferedRelLocal(bmr.$clone(), fork, flags, extend_by[0], extend_upto, buffers, extend_by);
  } else {
    first_block = ExtendBufferedRelShared(bmr.$clone(), fork, strategy, flags, extend_by[0], extend_upto, buffers, extend_by);
  }
  extended_by[0] = extend_by[0];
  return first_block;
}

/**
 * Implementation of ExtendBufferedRelBy() and ExtendBufferedRelTo() for
 * shared buffers.
 */
export function ExtendBufferedRelShared(bmr: BufferManagerRelation, fork: ForkNumber, strategy: BufferAccessStrategyData, flags: number, extend_by_in: number, extend_upto: BlockNumber, buffers: Arr<Buffer>, extended_by: Arr<number>): BlockNumber {
  const extend_by = [extend_by_in];
  let first_block: BlockNumber = 0;
  const io_context: IOContext = IOContextForStrategy(strategy);
  LimitAdditionalPins(extend_by);
  // Acquire victim buffers for extension without holding extension lock.
  // Writing out victim buffers is the most expensive part of extending the
  // relation, particularly when doing so requires WAL flushes. Zeroing out
  // the buffers is also quite expensive, so do that before holding the
  // extension lock as well.
  //
  // These pages are pinned by us and not valid. While we hold the pin they
  // can't be acquired as victim buffers by another backend.
  for (let i: number = 0; i < extend_by[0]; i++) {
    let buf_block: any = null;
    buffers[i] = GetVictimBuffer(strategy, io_context);
    buf_block = BufferBlocks.$add(GetBufferDescriptor(buffers[i] - 1 >>> 0).buf_id * 8192);
    // new buffers are zero-filled
    fillAs(buf_block, "any", 0, 8192);
  }
  // Lock relation against concurrent extensions, unless requested not to.
  //
  // We use the same extension lock for all forks. That's unnecessarily
  // restrictive, but currently extensions for forks don't happen often
  // enough to make it worth locking more granularly.
  //
  // Note that another backend might have extended the relation by the time
  // we get the lock.
  if ((flags & EB_SKIP_EXTENSION_LOCK) === 0) {
    LockRelationForExtension(bmr.rel, ExclusiveLock);
  }
  // If requested, invalidate size cache, so that smgrnblocks asks the
  // kernel.
  if (flags & EB_CLEAR_SIZE_CACHE) {
    (bmr.rel !== null ? RelationGetSmgr(bmr.rel) : bmr.smgr).smgr_cached_nblocks[fork] = InvalidBlockNumber;
  }
  first_block = smgrnblocks(bmr.rel !== null ? RelationGetSmgr(bmr.rel) : bmr.smgr, fork);
  // Now that we have the accurate relation size, check if the caller wants
  // us to extend to only up to a specific size. If there were concurrent
  // extensions, we might have acquired too many buffers and need to release
  // them.
  if (extend_upto !== InvalidBlockNumber) {
    const orig_extend_by: number = extend_by[0];
    if (first_block > extend_upto) {
      extend_by[0] = 0;
    } else if (BigInt.asUintN(64, BigInt(first_block) + BigInt(extend_by[0])) > BigInt(extend_upto)) {
      extend_by[0] = (extend_upto - first_block) >>> 0;
    }
    for (let i: number = extend_by[0]; i < orig_extend_by; i++) {
      const buf_hdr: BufferDesc = GetBufferDescriptor(buffers[i] - 1 >>> 0);
      UnpinBuffer(buf_hdr);
    }
    if (extend_by[0] === 0) {
      if ((flags & EB_SKIP_EXTENSION_LOCK) === 0) {
        UnlockRelationForExtension(bmr.rel, ExclusiveLock);
      }
      extended_by[0] = extend_by[0];
      return first_block;
    }
  }
  // Fail if relation is already at maximum possible length
  if (BigInt.asUintN(64, BigInt(first_block) + BigInt(extend_by[0])) >= 4294967294n) {
    throw ereport(21, $c, 2902, 'ExtendBufferedRelShared')(errcode(261), errmsg("cannot extend relation %s beyond %u blocks", GetRelationPath((bmr.rel !== null ? RelationGetSmgr(bmr.rel) : bmr.smgr).smgr_rlocator.dbOid, (bmr.rel !== null ? RelationGetSmgr(bmr.rel) : bmr.smgr).smgr_rlocator.spcOid, (bmr.rel !== null ? RelationGetSmgr(bmr.rel) : bmr.smgr).smgr_rlocator.relNumber, (bmr.rel !== null ? RelationGetSmgr(bmr.rel) : bmr.smgr).smgr_rlocator.backend, fork).str, 0xfffffffe));
  }
  // Insert buffers into buffer table, mark as IO_IN_PROGRESS.
  //
  // This needs to happen before we extend the relation, because as soon as
  // we do, other backends can start to read in those pages.
  for (let i: number = 0; i < extend_by[0]; i++) {
    const victim_buf: Buffer = buffers[i];
    const victim_buf_hdr: BufferDesc = GetBufferDescriptor(victim_buf - 1 >>> 0);
    let hash: number = 0;
    let partition_lock: LWLock = null;
    let existing_id: number = 0;
    // in case we need to pin an existing buffer below
    ResourceOwnerEnlarge(CurrentResourceOwner);
    ReservePrivateRefCountEntry();
    const tag = BufferTag.alloc();
    InitBufferTag(tag, (bmr.rel !== null ? RelationGetSmgr(bmr.rel) : bmr.smgr).smgr_rlocator, fork, (first_block + i) >>> 0);
    hash = BufTableHashCode(tag);
    partition_lock = BufMappingPartitionLock(hash);
    LWLockAcquire(partition_lock, LW_EXCLUSIVE);
    existing_id = BufTableInsert(tag, hash, victim_buf_hdr.buf_id);
    // We get here only in the corner case where we are trying to extend
    // the relation but we found a pre-existing buffer. This can happen
    // because a prior attempt at extending the relation failed, and
    // because mdread doesn't complain about reads beyond EOF (when
    // zero_damaged_pages is ON) and so a previous attempt to read a block
    // beyond EOF could have left a "valid" zero-filled buffer.
    //
    // This has also been observed when relation was overwritten by
    // external process. Since the legitimate cases should always have
    // left a zero-filled buffer, complain if not PageIsNew.
    if (existing_id >= 0) {
      const existing_hdr: BufferDesc = GetBufferDescriptor(existing_id >>> 0);
      let buf_block: any = null;
      let valid: boolean = false;
      // Pin the existing buffer before releasing the partition lock,
      // preventing it from being evicted.
      valid = PinBuffer(existing_hdr, strategy, false);
      LWLockRelease(partition_lock);
      UnpinBuffer(victim_buf_hdr);
      buffers[i] = BufferDescriptorGetBuffer(existing_hdr);
      buf_block = BufferBlocks.$add(existing_hdr.buf_id * 8192);
      if (valid && !PageIsNew(buf_block)) {
        throw ereport(21, $c, 2967, 'ExtendBufferedRelShared')(errmsg("unexpected data beyond EOF in block %u of relation \"%s\"", existing_hdr.$m.getU32(existing_hdr.$o + 16 /* tag.blockNum */), GetRelationPath((bmr.rel !== null ? RelationGetSmgr(bmr.rel) : bmr.smgr).smgr_rlocator.dbOid, (bmr.rel !== null ? RelationGetSmgr(bmr.rel) : bmr.smgr).smgr_rlocator.spcOid, (bmr.rel !== null ? RelationGetSmgr(bmr.rel) : bmr.smgr).smgr_rlocator.relNumber, (bmr.rel !== null ? RelationGetSmgr(bmr.rel) : bmr.smgr).smgr_rlocator.backend, fork).str));
      }
      // We *must* do smgr[zero]extend before succeeding, else the page
      // will not be reserved by the kernel, and the next P_NEW call
      // will decide to return the same page.  Clear the BM_VALID bit,
      // do StartSharedBufferIO() and proceed.
      //
      // Loop to handle the very small possibility that someone re-sets
      // BM_VALID between our clearing it and StartSharedBufferIO
      // inspecting it.
      while (true) {
        let sbres: StartBufferIOResult = 0;
        pg_atomic_fetch_and_u64(existing_hdr.state, 18446744073692774399n);
        sbres = StartSharedBufferIO(existing_hdr, true, true, null);
        if (sbres !== BUFFER_IO_ALREADY_DONE) {
          break;
        }
      }
    } else {
      let buf_state: bigint = 0n;
      let set_bits: bigint = 0n;
      buf_state = LockBufHdr(victim_buf_hdr);
      // some sanity checks while we hold the buffer header lock
      setPlain(victim_buf_hdr, tag, 20);
      set_bits = set_bits | 33816576n;
      if (bmr.relpersistence === RELPERSISTENCE_PERMANENT || (fork | 0) === INIT_FORKNUM) {
        set_bits = set_bits | 2147483648n;
      }
      UnlockBufHdrExt(victim_buf_hdr, buf_state, set_bits, 0n, 0);
      LWLockRelease(partition_lock);
      // XXX: could combine the locked operations in it with the above
      StartSharedBufferIO(victim_buf_hdr, true, true, null);
    }
  }
  let io_start = new instr_time();
  io_start.$set(pgstat_prepare_io_time(track_io_timing));
  // Note: if smgrzeroextend fails, we will end up with buffers that are
  // allocated but not marked BM_VALID.  The next relation extension will
  // still select the same block number (because the relation didn't get any
  // longer on disk) and so future attempts to extend the relation will find
  // the same buffers (if they have not been recycled) but come right back
  // here to try smgrzeroextend again.
  //
  // We don't need to set checksum for all-zero pages.
  smgrzeroextend(bmr.rel !== null ? RelationGetSmgr(bmr.rel) : bmr.smgr, fork, first_block, extend_by[0] | 0, false);
  // Release the file-extension lock; it's now OK for someone else to extend
  // the relation some more.
  //
  // We remove IO_IN_PROGRESS after this, as waking up waiting backends can
  // take noticeable time.
  if ((flags & EB_SKIP_EXTENSION_LOCK) === 0) {
    UnlockRelationForExtension(bmr.rel, ExclusiveLock);
  }
  pgstat_count_io_op_time(IOOBJECT_RELATION, io_context, IOOP_EXTEND, io_start.$clone(), 1, Math.imul(extend_by[0], BLCKSZ) >>> 0);
  // Set BM_VALID, terminate IO, and wake up any waiters
  for (let i: number = 0; i < extend_by[0]; i++) {
    const buf: Buffer = buffers[i];
    const buf_hdr: BufferDesc = GetBufferDescriptor(buf - 1 >>> 0);
    let lock: boolean = false;
    if ((flags & EB_LOCK_FIRST) !== 0 && i === 0) {
      lock = true;
    } else if (flags & EB_LOCK_TARGET) {
      if ((((first_block + i) >>> 0) + 1) >>> 0 === extend_upto) {
        lock = true;
      }
    }
    if (lock) {
      LockBuffer(buf, BUFFER_LOCK_EXCLUSIVE);
    }
    TerminateBufferIO(buf_hdr, false, 16777216n, true, false);
  }
  pgBufferUsage.shared_blks_written += extend_by[0];
  extended_by[0] = extend_by[0];
  return first_block;
}

/**
 * BufferIsLockedByMe
 *
 *      Checks if this backend has the buffer locked in any mode.
 *
 * Buffer must be pinned.
 */
export function BufferIsLockedByMe(buffer: Buffer): boolean {
  let bufHdr: BufferDesc = null;
  if (buffer < 0) {
    // Content locks are not maintained for local buffers.
    return true;
  } else {
    bufHdr = GetBufferDescriptor(buffer - 1 >>> 0);
    return BufferLockHeldByMe(bufHdr);
  }
}

/**
 * BufferIsLockedByMeInMode
 *
 *      Checks if this backend has the buffer locked in the specified mode.
 *
 * Buffer must be pinned.
 */
export function BufferIsLockedByMeInMode(buffer: Buffer, mode: BufferLockMode): boolean {
  let bufHdr: BufferDesc = null;
  if (buffer < 0) {
    // Content locks are not maintained for local buffers.
    return true;
  } else {
    bufHdr = GetBufferDescriptor(buffer - 1 >>> 0);
    return BufferLockHeldByMeInMode(bufHdr, mode);
  }
}

/**
 * BufferIsDirty
 *
 *   Checks if buffer is already dirty.
 *
 * Buffer must be pinned and [share-]exclusive-locked.  (Without such a lock,
 * the result may be stale before it's returned.)
 */
export function BufferIsDirty(buffer: Buffer): boolean {
  let bufHdr: BufferDesc = null;
  if (buffer < 0) {
    const bufid: number = -buffer - 1;
    bufHdr = GetLocalBufferDescriptor(bufid >>> 0);
    // Content locks are not maintained for local buffers.
  } else {
    bufHdr = GetBufferDescriptor(buffer - 1 >>> 0);
  }
  return (pg_atomic_read_u64(bufHdr.state) & 8388608n) !== 0n;
}

/**
 * MarkBufferDirty
 *
 *   Marks buffer contents as dirty (actual write happens later).
 *
 * Buffer must be pinned and exclusive-locked.  (If caller does not hold
 * exclusive lock, then somebody could be in process of writing the buffer,
 * leading to risk of bad data written to disk.)
 */
export function MarkBufferDirty(buffer: Buffer): void {
  if (!BufferIsValid(buffer)) {
    throw elog(21, $c, 3179, 'MarkBufferDirty')("bad buffer ID: %d", buffer);
  }
  if (buffer < 0) {
    MarkLocalBufferDirty(buffer);
    return;
  }
  const buf = GetBufferDescriptor(buffer - 1), s = buf.$m.i32, at = (buf.$o + 24) / 4;
  // NB: We have to wait for the buffer header spinlock to be not held, as
  // TerminateBufferIO() relies on the spinlock.
  let old = Atomics.load(s, at);
  for (;;) {
    while ((old & BM_LOCKED) !== 0) {
      WaitBufHdrUnlocked(buf);
      old = Atomics.load(s, at);
    }
    const was = Atomics.compareExchange(s, at, old, old | BM_DIRTY);
    if (was === old) {
      break;
    }
    old = was;
  }
  // If the buffer was not dirty already, do vacuum accounting.
  if ((old & BM_DIRTY) === 0) {
    pgBufferUsage.shared_blks_dirtied++;
    if (VacuumCostActive) {
      set_VacuumCostBalance(VacuumCostBalance + VacuumCostPageDirty);
    }
  }
}

/**
 * ReleaseAndReadBuffer -- combine ReleaseBuffer() and ReadBuffer()
 *
 * Formerly, this saved one cycle of acquiring/releasing the BufMgrLock
 * compared to calling the two routines separately.  Now it's mainly just
 * a convenience function.  However, if the passed buffer is valid and
 * already contains the desired block, we just return it as-is; and that
 * does save considerable work compared to a full release and reacquire.
 *
 * Note: it is OK to pass buffer == InvalidBuffer, indicating that no old
 * buffer actually needs to be released.  This case is the same as ReadBuffer,
 * but can save some tests in the caller.
 */
export function ReleaseAndReadBuffer(buffer: Buffer, relation: RelationData, blockNum: BlockNumber): Buffer {
  const forkNum: ForkNumber = MAIN_FORKNUM;
  let bufHdr: BufferDesc = null;
  if (BufferIsValid(buffer)) {
    if (buffer < 0) {
      bufHdr = GetLocalBufferDescriptor(-buffer - 1 >>> 0);
      if (bufHdr.$m.getU32(bufHdr.$o + 16 /* tag.blockNum */) === blockNum && BufTagMatchesRelFileLocator(bufHdr, relation.rd_locator) && (BufTagGetForkNum(bufHdr) | 0) === (forkNum | 0)) {
        return buffer;
      }
      UnpinLocalBuffer(buffer);
    } else {
      bufHdr = GetBufferDescriptor(buffer - 1 >>> 0);
      // we have pin, so it's ok to examine tag without spinlock
      if (bufHdr.$m.getU32(bufHdr.$o + 16 /* tag.blockNum */) === blockNum && BufTagMatchesRelFileLocator(bufHdr, relation.rd_locator) && (BufTagGetForkNum(bufHdr) | 0) === (forkNum | 0)) {
        return buffer;
      }
      UnpinBuffer(bufHdr);
    }
  }
  return ReadBuffer(relation, blockNum);
}

/**
 * PinBuffer -- make buffer unavailable for replacement.
 *
 * For the default access strategy, the buffer's usage_count is incremented
 * when we first pin it; for other strategies we just make sure the usage_count
 * isn't zero.  (The idea of the latter is that we don't want synchronized
 * heap scans to inflate the count, but we need it to not be zero to discourage
 * other backends from stealing buffers from our ring.  As long as we cycle
 * through the ring faster than the global clock-sweep cycles, buffers in
 * our ring won't be chosen as victims for replacement by other backends.)
 *
 * This should be applied only to shared buffers, never local ones.
 *
 * Since buffers are pinned/unpinned very frequently, pin buffers without
 * taking the buffer header lock; instead update the state variable in loop of
 * CAS operations. Hopefully it's just a single CAS.
 *
 * Note that ResourceOwnerEnlarge() and ReservePrivateRefCountEntry()
 * must have been done already.
 *
 * Returns true if buffer is BM_VALID, else false.  This provision allows
 * some callers to avoid an extra spinlock cycle.  If skip_if_not_valid is
 * true, then a false return value also indicates that the buffer was
 * (recently) invalid and has not been pinned.
 */
export function PinBuffer(buf: BufferDesc, strategy: BufferAccessStrategyData, skip_if_not_valid: boolean): boolean {
  const b: Buffer = buf.buf_id + 1, s = buf.$m.i32, at = (buf.$o + 24) / 4;
  const ref = GetPrivateRefCountEntry(b, true);
  if (ref !== null) {
    // If we previously pinned the buffer, it is likely to be valid, but it
    // may not be if StartReadBuffers() was called and WaitReadBuffers()
    // hasn't been called yet.
    ref.data.refcount++;
    ResourceOwnerRememberBuffer(CurrentResourceOwner, b);
    return (Atomics.load(s, at) & BM_VALID) !== 0;
  }
  for (let old = Atomics.load(s, at); ; ) {
    if (skip_if_not_valid && (old & BM_VALID) === 0) {
      return false;
    }
    if ((old & BM_LOCKED) !== 0) {
      WaitBufHdrUnlocked(buf);
      old = Atomics.load(s, at);
      continue;
    }
    // increase refcount
    let now = old + 1;
    const usage = now & BUF_USAGECOUNT_MASK;
    // Default case: increase usagecount unless already max. With a strategy, a scan
    // over a big table must not make its buffers look popular.
    if (strategy === null ? usage < BM_MAX_USAGE_COUNT * BUF_USAGECOUNT_ONE : usage === 0) {
      now += BUF_USAGECOUNT_ONE;
    }
    const was = Atomics.compareExchange(s, at, old, now);
    if (was === old) {
      TrackNewBufferPin(b);
      return (now & BM_VALID) !== 0;
    }
    old = was;
  }
}

/**
 * PinBuffer_Locked -- as above, but caller already locked the buffer header.
 * The spinlock is released before return.
 *
 * As this function is called with the spinlock held, the caller has to
 * previously call ReservePrivateRefCountEntry() and
 * ResourceOwnerEnlarge(CurrentResourceOwner);
 *
 * Currently, no callers of this function want to modify the buffer's
 * usage_count at all, so there's no need for a strategy parameter.
 * Also we don't bother with a BM_VALID test (the caller could check that for
 * itself).
 *
 * Also all callers only ever use this function when it's known that the
 * buffer can't have a preexisting pin by this backend. That allows us to skip
 * searching the private refcount array & hash, which is a boon, because the
 * spinlock is still held.
 *
 * Note: use of this routine is frequently mandatory, not just an optimization
 * to save a spin lock/unlock cycle, because we need to pin a buffer before
 * its state can change under us.
 */
export function PinBuffer_Locked(buf: BufferDesc): void {
  let old_buf_state: bigint = 0n;
  // As explained, We don't expect any preexisting pins. That allows us to
  // manipulate the PrivateRefCount after releasing the spinlock
  // Since we hold the buffer spinlock, we can update the buffer state and
  // release the lock in one operation.
  old_buf_state = pg_atomic_read_u64(buf.state);
  UnlockBufHdrExt(buf, old_buf_state, 0n, 0n, 1);
  TrackNewBufferPin(BufferDescriptorGetBuffer(buf));
}

/**
 * Support for waking up another backend that is waiting for the cleanup lock
 * to be released using BM_PIN_COUNT_WAITER.
 *
 * See LockBufferForCleanup().
 *
 * Expected to be called just after releasing a buffer pin (in a BufferDesc,
 * not just reducing the backend-local pincount for the buffer).
 */
export function WakePinCountWaiter(buf: BufferDesc): void {
  // Acquire the buffer header lock, re-check that there's a waiter. Another
  // backend could have unpinned this buffer, and already woken up the
  // waiter.
  //
  // There's no danger of the buffer being replaced after we unpinned it
  // above, as it's pinned by the waiter. The waiter removes
  // BM_PIN_COUNT_WAITER if it stops waiting for a reason other than this
  // backend waking it up.
  const buf_state: bigint = LockBufHdr(buf);
  if ((buf_state & 536870912n) !== 0n && Number(BigInt.asUintN(32, buf_state & 262143n)) === 1) {
    // we just released the last pin other than the waiter's
    const wait_backend_pgprocno: number = buf.wait_backend_pgprocno;
    UnlockBufHdrExt(buf, buf_state, 0n, 536870912n, 0);
    ProcSendSignal(wait_backend_pgprocno);
  } else {
    UnlockBufHdr(buf);
  }
}

/**
 * UnpinBuffer -- make buffer available for replacement.
 *
 * This should be applied only to shared buffers, never local ones.  This
 * always adjusts CurrentResourceOwner.
 */
export function UnpinBuffer(buf: BufferDesc): void {
  const b: Buffer = BufferDescriptorGetBuffer(buf);
  ResourceOwnerForgetBuffer(CurrentResourceOwner, b);
  UnpinBufferNoOwner(buf);
}

export function UnpinBufferNoOwner(buf: BufferDesc): void {
  // not moving as we're likely deleting it soon anyway
  const ref = GetPrivateRefCountEntry(buf.buf_id + 1, false);
  if (--ref.data.refcount === 0) {
    // decrement the shared reference count
    const s = buf.$m.i32, at = (buf.$o + 24) / 4;
    if ((Atomics.sub(s, at, 1) & BM_PIN_COUNT_WAITER) !== 0) {
      WakePinCountWaiter(buf);
    }
    ForgetPrivateRefCountEntry(ref);
  }
}

/**
 * Set up backend-local tracking of a buffer pinned the first time by this
 * backend.
 */
export function TrackNewBufferPin(buf: Buffer): void {
  let ref: PrivateRefCountEntry = null;
  ref = NewPrivateRefCountEntry(buf);
  ref.data.refcount++;
  ResourceOwnerRememberBuffer(CurrentResourceOwner, buf);
  // This is the first pin for this page by this backend, mark its page as
  // defined to valgrind. While the page contents might not actually be
  // valid yet, we don't currently guarantee that such pages are marked
  // undefined or non-accessible.
  //
  // It's not necessarily the prettiest to do this here, but otherwise we'd
  // need this block of code in multiple places.
}

/**
 * BufferSync -- Write out all dirty buffers in the pool.
 *
 * This is called at checkpoint time to write out all dirty shared buffers.
 * The checkpoint request flags should be passed in.  If CHECKPOINT_FAST is
 * set, we disable delays between writes; if CHECKPOINT_IS_SHUTDOWN,
 * CHECKPOINT_END_OF_RECOVERY or CHECKPOINT_FLUSH_UNLOGGED is set, we write
 * even unlogged buffers, which are otherwise skipped.  The remaining flags
 * currently have no effect here.
 */
export function BufferSync(flags: number): void {
  let buf_state: bigint = 0n;
  let buf_id: number = 0;
  let num_to_scan: number = 0;
  let num_spaces: number = 0;
  let num_processed: number = 0;
  let num_written: number = 0;
  let per_ts_stat: CkptTsStatus = null;
  let last_tsid: Oid = 0;
  let ts_heap: binaryheap = null;
  let i: number = 0;
  let mask: bigint = 8388608n;
  // Unless this is a shutdown checkpoint or we have been explicitly told,
  // we write only permanent, dirty buffers.  But at shutdown or end of
  // recovery, we write all dirty buffers.
  if ((flags & (CHECKPOINT_IS_SHUTDOWN | CHECKPOINT_END_OF_RECOVERY | CHECKPOINT_FLUSH_UNLOGGED)) === 0) {
    mask = mask | 2147483648n;
  }
  // Loop over all buffers, and mark the ones that need to be written with
  // BM_CHECKPOINT_NEEDED.  Count them as we go (num_to_scan), so that we
  // can estimate how much work needs to be done.
  //
  // This allows us to write only those pages that were dirty when the
  // checkpoint began, and not those that get dirtied while it proceeds.
  // Whenever a page with BM_CHECKPOINT_NEEDED is written out, either by us
  // later in this function, or by normal backends or the bgwriter cleaning
  // scan, the flag is cleared.  Any buffer dirtied after this point won't
  // have the flag set.
  //
  // Note that if we fail to write some buffer, we may leave buffers with
  // BM_CHECKPOINT_NEEDED still set.  This is OK since any such buffer would
  // certainly need to be written for the next checkpoint attempt, too.
  num_to_scan = 0;
  for (buf_id = 0; buf_id < NBuffers; buf_id++) {
    const bufHdr: BufferDesc = GetBufferDescriptor(buf_id >>> 0);
    let set_bits: bigint = 0n;
    // Header spinlock is enough to examine BM_DIRTY, see comment in
    // SyncOneBuffer.
    buf_state = LockBufHdr(bufHdr);
    if ((buf_state & mask) === mask) {
      let item: CkptSortItem = null;
      set_bits = 1073741824n;
      item = CkptSortItem.at(CkptBufferIds, num_to_scan++);
      item.buf_id = buf_id;
      item.tsId = bufHdr.$m.getU32(bufHdr.$o /* tag.spcOid */);
      item.relNumber = BufTagGetRelNumber(bufHdr);
      item.forkNum = BufTagGetForkNum(bufHdr);
      item.blockNum = bufHdr.$m.getU32(bufHdr.$o + 16 /* tag.blockNum */);
    }
    UnlockBufHdrExt(bufHdr, buf_state, set_bits, 0n, 0);
    // Check for barrier events in case NBuffers is large.
    if (ProcSignalBarrierPending) {
      ProcessProcSignalBarrier();
    }
  }
  if (num_to_scan === 0) {
    return; // nothing to do
  }
  const wb_context = new WritebackContext();
  WritebackContextInit(wb_context, globalRef(() => checkpoint_flush_after, (v) => { checkpoint_flush_after = v; }, "i32"));
  // Sort buffers that need to be written to reduce the likelihood of random
  // IO. The sorting is also important for the implementation of balancing
  // writes between tablespaces. Without balancing writes we'd potentially
  // end up writing to the tablespaces one-by-one; possibly overloading the
  // underlying system.
  sort_checkpoint_bufferids(CkptBufferIds, num_to_scan);
  num_spaces = 0;
  // Allocate progress status for each tablespace with buffers that need to
  // be flushed. This requires the to-be-flushed array to be sorted.
  last_tsid = InvalidOid;
  for (i = 0; i < num_to_scan; i++) {
    let s: CkptTsStatus = null;
    let cur_tsid: Oid = 0;
    cur_tsid = CkptSortItem.at(CkptBufferIds, i).tsId;
    // Grow array of per-tablespace status structs, every time a new
    // tablespace is found.
    if (last_tsid === InvalidOid || last_tsid !== cur_tsid) {
      let sz: number = 0;
      num_spaces++;
      // Not worth adding grow-by-power-of-2 logic here - even with a
      // few hundred tablespaces this should be fine.
      sz = CkptTsStatus.$size * num_spaces;
      if (per_ts_stat === null) {
        per_ts_stat = allocSome(CkptTsStatus, sz);
      } else {
        per_ts_stat = reallocOf(per_ts_stat, CkptTsStatus, sz);
      }
      s = CkptTsStatus.at(per_ts_stat, num_spaces - 1);
      s.$zero();
      s.tsId = cur_tsid;
      // The first buffer in this tablespace. As CkptBufferIds is sorted
      // by tablespace all (s->num_to_scan) buffers in this tablespace
      // will follow afterwards.
      s.index = i;
      // progress_slice will be determined once we know how many buffers
      // are in each tablespace, i.e. after this loop.
      last_tsid = cur_tsid;
    } else {
      s = CkptTsStatus.at(per_ts_stat, num_spaces - 1);
    }
    s.num_to_scan++;
    // Check for barrier events.
    if (ProcSignalBarrierPending) {
      ProcessProcSignalBarrier();
    }
  }
  // Build a min-heap over the write-progress in the individual tablespaces,
  // and compute how large a portion of the total progress a single
  // processed buffer is.
  ts_heap = binaryheap_allocate(num_spaces, ts_ckpt_progress_comparator, null);
  for (i = 0; i < num_spaces; i++) {
    const ts_stat: CkptTsStatus = CkptTsStatus.at(per_ts_stat, i);
    ts_stat.progress_slice = num_to_scan / ts_stat.num_to_scan;
    binaryheap_add_unordered(ts_heap, ts_stat ?? 0);
  }
  binaryheap_build(ts_heap);
  // Iterate through to-be-checkpointed buffers and write the ones (still)
  // marked with BM_CHECKPOINT_NEEDED. The writes are balanced between
  // tablespaces; otherwise the sorting would lead to only one tablespace
  // receiving writes at a time, making inefficient use of the hardware.
  num_processed = 0;
  num_written = 0;
  while (ts_heap.bh_size !== 0) {
    let bufHdr: BufferDesc = null;
    const ts_stat: CkptTsStatus = DatumGetPointer(binaryheap_first(ts_heap));
    buf_id = CkptSortItem.at(CkptBufferIds, ts_stat.index).buf_id;
    bufHdr = GetBufferDescriptor(buf_id >>> 0);
    num_processed++;
    // We don't need to acquire the lock here, because we're only looking
    // at a single bit. It's possible that someone else writes the buffer
    // and clears the flag right after we check, but that doesn't matter
    // since SyncOneBuffer will then do nothing.  However, there is a
    // further race condition: it's conceivable that between the time we
    // examine the bit here and the time SyncOneBuffer acquires the lock,
    // someone else not only wrote the buffer but replaced it with another
    // page and dirtied it.  In that improbable case, SyncOneBuffer will
    // write the buffer though we didn't need to.  It doesn't seem worth
    // guarding against this, though.
    if (pg_atomic_read_u64(bufHdr.state) & 1073741824n) {
      if (SyncOneBuffer(buf_id, false, wb_context) & BUF_WRITTEN) {
        PendingCheckpointerStats.buffers_written++;
        num_written++;
      }
    }
    // Measure progress independent of actually having to flush the buffer
    // - otherwise writing become unbalanced.
    ts_stat.progress += ts_stat.progress_slice;
    ts_stat.num_scanned++;
    ts_stat.index++;
    // Have all the buffers from the tablespace been processed?
    if (ts_stat.num_scanned === ts_stat.num_to_scan) {
      binaryheap_remove_first(ts_heap);
    } else {
      // update heap with the new progress
      binaryheap_replace_first(ts_heap, ts_stat ?? 0);
    }
    // Sleep to throttle our I/O rate.
    //
    // (This will check for barrier events even if it doesn't sleep.)
    CheckpointWriteDelay(flags, num_processed / num_to_scan);
  }
  // Issue all pending flushes. Only checkpointer calls BufferSync(), so
  // IOContext will always be IOCONTEXT_NORMAL.
  IssuePendingWritebacks(wb_context, IOCONTEXT_NORMAL);
  pfree(per_ts_stat);
  per_ts_stat = null;
  binaryheap_free(ts_heap);
  // Update checkpoint statistics. As noted above, this doesn't include
  // buffers written by other backends or bgwriter scan.
  CheckpointStats.ckpt_bufs_written += num_written;
}

/**
 * BgBufferSync -- Write out some dirty buffers in the pool.
 *
 * This is called periodically by the background writer process.
 *
 * Returns true if it's appropriate for the bgwriter process to go into
 * low-power hibernation mode.  (This happens if the strategy clock-sweep
 * has been "lapped" and no buffer allocations have occurred recently,
 * or if the bgwriter has been effectively disabled by setting
 * bgwriter_lru_maxpages to 0.)
 */
let BgBufferSync$saved_info_valid: boolean = false;
let BgBufferSync$prev_strategy_buf_id: number = 0;
let BgBufferSync$prev_strategy_passes: number = 0;
let BgBufferSync$next_to_clean: number = 0;
let BgBufferSync$next_passes: number = 0;
let BgBufferSync$smoothed_alloc: number = Math.fround(0);
let BgBufferSync$smoothed_density: number = Math.fround(10);

export function BgBufferSync(wb_context: WritebackContext): boolean {
  // info obtained from freelist.c
  let strategy_buf_id: number = 0;
  const strategy_passes = [0];
  const recent_alloc = [0];
  // Information saved between calls so we can determine the strategy
  // point's advance rate and avoid scanning already-cleaned buffers.
  // Moving averages of allocation rate and clean-buffer density
  // Potentially these could be tunables, but for now, not
  const smoothing_samples: number = Math.fround(16);
  const scan_whole_pool_milliseconds: number = Math.fround(120000);
  // Used to compute how far we scan ahead
  let strategy_delta: number = 0;
  let bufs_to_lap: number = 0;
  let bufs_ahead: number = 0;
  let scans_per_alloc: number = 0;
  let reusable_buffers_est: number = 0;
  let upcoming_alloc_est: number = 0;
  let min_scan_buffers: number = 0;
  // Variables for the scanning loop proper
  let num_to_scan: number = 0;
  let num_written: number = 0;
  let reusable_buffers: number = 0;
  // Variables for final smoothed_density update
  let new_strategy_delta: number = 0;
  let new_recent_alloc: number = 0;
  // Find out where the clock-sweep currently is, and how many buffer
  // allocations have happened since our last call.
  strategy_buf_id = StrategySyncStart(strategy_passes, recent_alloc);
  // Report buffer alloc counts to pgstat
  PendingBgWriterStats.buf_alloc += recent_alloc[0];
  // If we're not running the LRU scan, just stop after doing the stats
  // stuff.  We mark the saved state invalid so that we can recover sanely
  // if LRU scan is turned back on later.
  if (bgwriter_lru_maxpages <= 0) {
    BgBufferSync$saved_info_valid = false;
    return true;
  }
  // Compute strategy_delta = how many buffers have been scanned by the
  // clock-sweep since last time.  If first time through, assume none. Then
  // see if we are still ahead of the clock-sweep, and if so, how many
  // buffers we could scan before we'd catch up with it and "lap" it. Note:
  // weird-looking coding of xxx_passes comparisons are to avoid bogus
  // behavior when the passes counts wrap around.
  if (BgBufferSync$saved_info_valid) {
    const passes_delta: number = (strategy_passes[0] - BgBufferSync$prev_strategy_passes) >>> 0 | 0;
    strategy_delta = strategy_buf_id - BgBufferSync$prev_strategy_buf_id;
    strategy_delta += passes_delta * NBuffers;
    if (((BgBufferSync$next_passes - strategy_passes[0]) >>> 0 | 0) > 0) {
      // we're one pass ahead of the strategy point
      bufs_to_lap = strategy_buf_id - BgBufferSync$next_to_clean;
    } else if (BgBufferSync$next_passes === strategy_passes[0] && BgBufferSync$next_to_clean >= strategy_buf_id) {
      // on same pass, but ahead or at least not behind
      bufs_to_lap = NBuffers - (BgBufferSync$next_to_clean - strategy_buf_id);
    } else {
      // We're behind, so skip forward to the strategy point and start
      // cleaning from there.
      BgBufferSync$next_to_clean = strategy_buf_id;
      BgBufferSync$next_passes = strategy_passes[0];
      bufs_to_lap = NBuffers;
    }
  } else {
    // Initializing at startup or after LRU scanning had been off. Always
    // start at the strategy point.
    strategy_delta = 0;
    BgBufferSync$next_to_clean = strategy_buf_id;
    BgBufferSync$next_passes = strategy_passes[0];
    bufs_to_lap = NBuffers;
  }
  // Update saved info for next time
  BgBufferSync$prev_strategy_buf_id = strategy_buf_id;
  BgBufferSync$prev_strategy_passes = strategy_passes[0];
  BgBufferSync$saved_info_valid = true;
  // Compute how many buffers had to be scanned for each new allocation, ie,
  // 1/density of reusable buffers, and track a moving average of that.
  //
  // If the strategy point didn't move, we don't update the density estimate
  if (strategy_delta > 0 && recent_alloc[0] > 0) {
    scans_per_alloc = Math.fround(Math.fround(strategy_delta) / Math.fround(recent_alloc[0]));
    BgBufferSync$smoothed_density = Math.fround(BgBufferSync$smoothed_density + Math.fround(Math.fround(scans_per_alloc - BgBufferSync$smoothed_density) / smoothing_samples));
  }
  // Estimate how many reusable buffers there are between the current
  // strategy point and where we've scanned ahead to, based on the smoothed
  // density estimate.
  bufs_ahead = NBuffers - bufs_to_lap;
  reusable_buffers_est = Math.trunc(Math.fround(Math.fround(bufs_ahead) / BgBufferSync$smoothed_density));
  // Track a moving average of recent buffer allocations.  Here, rather than
  // a true average we want a fast-attack, slow-decline behavior: we
  // immediately follow any increase.
  if (BgBufferSync$smoothed_alloc <= Math.fround(recent_alloc[0])) {
    BgBufferSync$smoothed_alloc = Math.fround(recent_alloc[0]);
  } else {
    BgBufferSync$smoothed_alloc = Math.fround(BgBufferSync$smoothed_alloc + Math.fround(Math.fround(Math.fround(recent_alloc[0]) - BgBufferSync$smoothed_alloc) / smoothing_samples));
  }
  // Scale the estimate by a GUC to allow more aggressive tuning.
  upcoming_alloc_est = Math.trunc(BgBufferSync$smoothed_alloc * bgwriter_lru_multiplier);
  // If recent_alloc remains at zero for many cycles, smoothed_alloc will
  // eventually underflow to zero, and the underflows produce annoying
  // kernel warnings on some platforms.  Once upcoming_alloc_est has gone to
  // zero, there's no point in tracking smaller and smaller values of
  // smoothed_alloc, so just reset it to exactly zero to avoid this
  // syndrome.  It will pop back up as soon as recent_alloc increases.
  if (upcoming_alloc_est === 0) {
    BgBufferSync$smoothed_alloc = Math.fround(0);
  }
  // Even in cases where there's been little or no buffer allocation
  // activity, we want to make a small amount of progress through the buffer
  // cache so that as many reusable buffers as possible are clean after an
  // idle period.
  //
  // (scan_whole_pool_milliseconds / BgWriterDelay) computes how many times
  // the BGW will be called during the scan_whole_pool time; slice the
  // buffer pool into that many sections.
  min_scan_buffers = Math.trunc(Math.fround(Math.fround(NBuffers) / Math.fround(scan_whole_pool_milliseconds / Math.fround(BgWriterDelay))));
  if (upcoming_alloc_est < min_scan_buffers + reusable_buffers_est) {
    upcoming_alloc_est = min_scan_buffers + reusable_buffers_est;
  }
  // Now write out dirty reusable buffers, working forward from the
  // next_to_clean point, until we have lapped the strategy scan, or cleaned
  // enough buffers to match our estimate of the next cycle's allocation
  // requirements, or hit the bgwriter_lru_maxpages limit.
  num_to_scan = bufs_to_lap;
  num_written = 0;
  reusable_buffers = reusable_buffers_est;
  // Execute the LRU scan
  while (num_to_scan > 0 && reusable_buffers < upcoming_alloc_est) {
    const sync_state: number = SyncOneBuffer(BgBufferSync$next_to_clean, true, wb_context);
    if (++BgBufferSync$next_to_clean >= NBuffers) {
      BgBufferSync$next_to_clean = 0;
      BgBufferSync$next_passes = (BgBufferSync$next_passes + 1) >>> 0;
    }
    num_to_scan--;
    if (sync_state & BUF_WRITTEN) {
      reusable_buffers++;
      if (++num_written >= bgwriter_lru_maxpages) {
        PendingBgWriterStats.maxwritten_clean++;
        break;
      }
    } else if (sync_state & BUF_REUSABLE) {
      reusable_buffers++;
    }
  }
  PendingBgWriterStats.buf_written_clean += num_written;
  // Consider the above scan as being like a new allocation scan.
  // Characterize its density and update the smoothed one based on it. This
  // effectively halves the moving average period in cases where both the
  // strategy and the background writer are doing some useful scanning,
  // which is helpful because a long memory isn't as desirable on the
  // density estimates.
  new_strategy_delta = bufs_to_lap - num_to_scan;
  new_recent_alloc = reusable_buffers - reusable_buffers_est >>> 0;
  if (new_strategy_delta > 0 && new_recent_alloc > 0) {
    scans_per_alloc = Math.fround(Math.fround(new_strategy_delta) / Math.fround(new_recent_alloc));
    BgBufferSync$smoothed_density = Math.fround(BgBufferSync$smoothed_density + Math.fround(Math.fround(scans_per_alloc - BgBufferSync$smoothed_density) / smoothing_samples));
  }
  // Return true if OK to hibernate
  return bufs_to_lap === 0 && recent_alloc[0] === 0;
}

/**
 * SyncOneBuffer -- process a single buffer during syncing.
 *
 * If skip_recently_used is true, we don't write currently-pinned buffers, nor
 * buffers marked recently used, as these are not replacement candidates.
 *
 * Returns a bitmask containing the following flag bits:
 * BUF_WRITTEN: we wrote the buffer.
 * BUF_REUSABLE: buffer is available for replacement, ie, it has
 *   pin count 0 and usage count 0.
 *
 * (BUF_WRITTEN could be set in error if FlushBuffer finds the buffer clean
 * after locking it, but we don't care all that much.)
 */
export function SyncOneBuffer(buf_id: number, skip_recently_used: boolean, wb_context: WritebackContext): number {
  const bufHdr: BufferDesc = GetBufferDescriptor(buf_id >>> 0);
  let result: number = 0;
  let buf_state: bigint = 0n;
  // Make sure we can handle the pin
  ReservePrivateRefCountEntry();
  ResourceOwnerEnlarge(CurrentResourceOwner);
  // Check whether buffer needs writing.
  //
  // We can make this check without taking the buffer content lock so long
  // as we mark pages dirty in access methods *before* logging changes with
  // XLogInsert(): if someone marks the buffer dirty just after our check we
  // don't worry because our checkpoint.redo points before log record for
  // upcoming changes and so we are not required to write such dirty buffer.
  buf_state = LockBufHdr(bufHdr);
  if (Number(BigInt.asUintN(32, buf_state & 262143n)) === 0 && Number(BigInt.asUintN(32, (buf_state & 3932160n) >> 18n)) === 0) {
    result |= BUF_REUSABLE;
  } else if (skip_recently_used) {
    // Caller told us not to write recently-used buffers
    UnlockBufHdr(bufHdr);
    return result;
  }
  if (!(buf_state & 16777216n) || !(buf_state & 8388608n)) {
    // It's clean, so nothing to do
    UnlockBufHdr(bufHdr);
    return result;
  }
  // Pin it, share-exclusive-lock it, write it.  (FlushBuffer will do
  // nothing if the buffer is clean by the time we've locked it.)
  PinBuffer_Locked(bufHdr);
  FlushUnlockedBuffer(bufHdr, null, IOOBJECT_RELATION, IOCONTEXT_NORMAL);
  let tag = BufferTag.alloc();
  setPlain(tag, bufHdr, 20);
  UnpinBuffer(bufHdr);
  // SyncOneBuffer() is only called by checkpointer and bgwriter, so
  // IOContext will always be IOCONTEXT_NORMAL.
  ScheduleBufferTagForWriteback(wb_context, IOCONTEXT_NORMAL, tag);
  return result | BUF_WRITTEN;
}

/**
 *   AtEOXact_Buffers - clean up at end of transaction.
 *
 *   As of PostgreSQL 8.0, buffer pins should get released by the
 *   ResourceOwner mechanism.  This routine is just a debugging
 *   cross-check that no pins remain.
 */
export function AtEOXact_Buffers(isCommit: boolean): void {
  CheckForBufferLeaks();
  AtEOXact_LocalBuffers(isCommit);
}

/**
 * Initialize access to shared buffer pool
 *
 * This is called during backend startup (whether standalone or under the
 * postmaster).  It sets up for this backend's access to the already-existing
 * buffer pool.
 */
export function InitBufferManagerAccess(): void {
  // An advisory limit on the number of pins each backend should hold, based
  // on shared_buffers and the maximum number of connections possible.
  // That's very pessimistic, but outside toy-sized shared_buffers it should
  // allow plenty of pins.  LimitAdditionalPins() and
  // GetAdditionalPinLimit() can be used to check the remaining balance.
  MaxProportionalPins = Math.trunc(NBuffers / (MaxBackends + NUM_AUXILIARY_PROCS)) >>> 0;
  fillAs(firstOf(PrivateRefCountArray), "obj", 0, 128);
  fillAs(PrivateRefCountArrayKeys, "i32", 0, 32);
  PrivateRefCountHash = refcount_create(CurrentMemoryContext, 100, null);
  // Initialize per-backend file flush context
  WritebackContextInit(BackendWritebackContext, globalRef(() => backend_flush_after, (v) => { backend_flush_after = v; }, "i32"));
  // AtProcExit_Buffers needs LWLock access, and thereby has to be called at
  // the corresponding phase of backend shutdown.
  on_shmem_exit(AtProcExit_Buffers, 0);
}

/**
 * During backend exit, ensure that we released all shared-buffer locks and
 * assert that we have no remaining pins.
 */
export function AtProcExit_Buffers(code: number, arg: Datum): void {
  UnlockBuffers();
  CheckForBufferLeaks();
  // localbuf.c needs a chance too
  AtProcExit_LocalBuffers();
}

/**
 *   CheckForBufferLeaks - ensure this backend holds no buffer pins
 *
 *   As of PostgreSQL 8.0, buffer pins should get released by the
 *   ResourceOwner mechanism.  This routine is just a debugging
 *   cross-check that no pins remain.
 */
export function CheckForBufferLeaks(): void {

}

/** Helper routine to issue warnings when a buffer is unexpectedly pinned */
export function DebugPrintBufferRefcount(buffer: Buffer): Ptr {
  let buf: BufferDesc = null;
  let loccount: number = 0;
  let result: Ptr = null;
  let backend: ProcNumber = 0;
  let buf_state: bigint = 0n;
  if (buffer < 0) {
    buf = GetLocalBufferDescriptor(-buffer - 1 >>> 0);
    loccount = LocalRefCount[-buffer - 1];
    backend = MyProcNumber;
  } else {
    buf = GetBufferDescriptor(buffer - 1 >>> 0);
    loccount = GetPrivateRefCount(buffer);
    backend = -1;
  }
  // theoretically we should lock the bufHdr here
  buf_state = pg_atomic_read_u64(buf.state);
  result = psprintf("[%03d] (rel=%s, blockNum=%u, flags=0x%lx, refcount=%u %d)", buffer, GetRelationPath(BufTagGetRelFileLocator(buf).dbOid, BufTagGetRelFileLocator(buf).spcOid, BufTagGetRelFileLocator(buf).relNumber, backend, BufTagGetForkNum(buf)).str, buf.$m.getU32(buf.$o + 16 /* tag.blockNum */), buf_state & 17175674880n, Number(BigInt.asUintN(32, buf_state & 262143n)), loccount);
  return result;
}

/**
 * CheckPointBuffers
 *
 * Flush all dirty blocks in buffer pool to disk at checkpoint time.
 *
 * Note: temporary relations do not participate in checkpoints, so they don't
 * need to be flushed.
 */
export function CheckPointBuffers(flags: number): void {
  BufferSync(flags);
}

/**
 * BufferGetBlockNumber
 *   Returns the block number associated with a buffer.
 *
 * Note:
 *   Assumes that the buffer is valid and pinned, else the
 *   value may be obsolete immediately...
 */
export function BufferGetBlockNumber(buffer: Buffer): BlockNumber {
  let bufHdr: BufferDesc = null;
  if (buffer < 0) {
    bufHdr = GetLocalBufferDescriptor(-buffer - 1 >>> 0);
  } else {
    bufHdr = GetBufferDescriptor(buffer - 1 >>> 0);
  }
  // pinned, so OK to read tag without spinlock
  return bufHdr.$m.getU32(bufHdr.$o + 16 /* tag.blockNum */);
}

/**
 * BufferGetTag
 *   Returns the relfilelocator, fork number and block number associated with
 *   a buffer.
 */
export function BufferGetTag(buffer: Buffer, rlocator: RelFileLocator, forknum: Arr<ForkNumber>, blknum: Arr<BlockNumber>): void {
  let bufHdr: BufferDesc = null;
  // Do the same checks as BufferGetBlockNumber.
  if (buffer < 0) {
    bufHdr = GetLocalBufferDescriptor(-buffer - 1 >>> 0);
  } else {
    bufHdr = GetBufferDescriptor(buffer - 1 >>> 0);
  }
  // pinned, so OK to read tag without spinlock
  setPlain(rlocator, BufTagGetRelFileLocator(bufHdr), 12);
  forknum[0] = BufTagGetForkNum(bufHdr);
  blknum[0] = bufHdr.$m.getU32(bufHdr.$o + 16 /* tag.blockNum */);
}

/**
 * FlushBuffer
 *   Physically write out a shared buffer.
 *
 * NOTE: this actually just passes the buffer contents to the kernel; the
 * real write to disk won't happen until the kernel feels like it.  This
 * is okay from our point of view since we can redo the changes from WAL.
 * However, we will need to force the changes to disk via fsync before
 * we can checkpoint WAL.
 *
 * The caller must hold a pin on the buffer and have
 * (share-)exclusively-locked the buffer contents.
 *
 * If the caller has an smgr reference for the buffer's relation, pass it
 * as the second parameter.  If not, pass NULL.
 */
export function FlushBuffer(buf: BufferDesc, reln: SMgrRelationData, io_object: IOObject, io_context: IOContext): void {
  let recptr: XLogRecPtr = 0;
  let bufBlock: any = null;
  // Try to start an I/O operation.  If StartBufferIO returns false, then
  // someone else flushed the buffer before we could, so we need not do
  // anything.
  if (StartSharedBufferIO(buf, false, true, null) === BUFFER_IO_ALREADY_DONE) {
    return;
  }
  const errcallback = new ErrorContextCallback();
  // Setup error traceback support for ereport()
  errcallback.callback = shared_buffer_write_error_callback;
  errcallback.arg = buf;
  errcallback.previous = error_context_stack;
  set_error_context_stack(errcallback);
  // Find smgr relation for buffer
  if (reln === null) {
    reln = smgropen(BufTagGetRelFileLocator(buf), -1);
  }
  // As we hold at least a share-exclusive lock on the buffer, the LSN
  // cannot change during the flush (and thus can't be torn).
  recptr = PageGetLSN(BufferBlocks.$add(buf.buf_id * 8192));
  // Force XLOG flush up to buffer's LSN.  This implements the basic WAL
  // rule that log updates must hit disk before any of the data-file changes
  // they describe do.
  //
  // However, this rule does not apply to unlogged relations, which will be
  // lost after a crash anyway.  Most unlogged relation pages do not bear
  // LSNs since we never emit WAL records for them, and therefore flushing
  // up through the buffer LSN would be useless, but harmless.  However,
  // some index AMs use LSNs internally to detect concurrent page
  // modifications, and therefore unlogged index pages bear "fake" LSNs
  // generated by XLogGetFakeLSN.  It is unlikely but possible that the fake
  // LSN counter could advance past the WAL insertion point; and if it did
  // happen, attempting to flush WAL through that location would fail, with
  // disastrous system-wide consequences.  To make sure that can't happen,
  // skip the flush if the buffer isn't permanent.
  if (pg_atomic_read_u64(buf.state) & 2147483648n) {
    XLogFlush(recptr);
  }
  // Now it's safe to write the buffer to disk. Note that no one else should
  // have been able to write it, while we were busy with log flushing,
  // because we got the exclusive right to perform I/O by setting the
  // BM_IO_IN_PROGRESS bit.
  bufBlock = BufferBlocks.$add(buf.buf_id * 8192);
  // Update page checksum if desired.
  PageSetChecksum(bufBlock, buf.$m.getU32(buf.$o + 16 /* tag.blockNum */));
  let io_start = new instr_time();
  io_start.$set(pgstat_prepare_io_time(track_io_timing));
  smgrwrite(reln, BufTagGetForkNum(buf), buf.$m.getU32(buf.$o + 16 /* tag.blockNum */), bufBlock, false);
  // When a strategy is in use, only flushes of dirty buffers already in the
  // strategy ring are counted as strategy writes (IOCONTEXT
  // [BULKREAD|BULKWRITE|VACUUM] IOOP_WRITE) for the purpose of IO
  // statistics tracking.
  //
  // If a shared buffer initially added to the ring must be flushed before
  // being used, this is counted as an IOCONTEXT_NORMAL IOOP_WRITE.
  //
  // If a shared buffer which was added to the ring later because the
  // current strategy buffer is pinned or in use or because all strategy
  // buffers were dirty and rejected (for BAS_BULKREAD operations only)
  // requires flushing, this is counted as an IOCONTEXT_NORMAL IOOP_WRITE
  // (from_ring will be false).
  //
  // When a strategy is not in use, the write can only be a "regular" write
  // of a dirty shared buffer (IOCONTEXT_NORMAL IOOP_WRITE).
  pgstat_count_io_op_time(io_object, io_context, IOOP_WRITE, io_start.$clone(), 1, BLCKSZ);
  pgBufferUsage.shared_blks_written++;
  // Mark the buffer as clean and end the BM_IO_IN_PROGRESS state.
  TerminateBufferIO(buf, true, 0n, true, false);
  // Pop the error context stack
  set_error_context_stack(errcallback.previous);
}

/**
 * Convenience wrapper around FlushBuffer() that locks/unlocks the buffer
 * before/after calling FlushBuffer().
 */
export function FlushUnlockedBuffer(buf: BufferDesc, reln: SMgrRelationData, io_object: IOObject, io_context: IOContext): void {
  const buffer: Buffer = BufferDescriptorGetBuffer(buf);
  BufferLockAcquire(buffer, buf, BUFFER_LOCK_SHARE_EXCLUSIVE);
  FlushBuffer(buf, reln, io_object, io_context);
  BufferLockUnlock(buffer, buf);
}

/**
 * RelationGetNumberOfBlocksInFork
 *   Determines the current number of pages in the specified relation fork.
 *
 * Note that the accuracy of the result will depend on the details of the
 * relation's storage. For builtin AMs it'll be accurate, but for external AMs
 * it might not be.
 */
export function RelationGetNumberOfBlocksInFork(relation: RelationData, forkNum: ForkNumber): BlockNumber {
  if (relation.rd_rel.relkind === 114 /* 'r' */ || relation.rd_rel.relkind === 116 /* 't' */ || relation.rd_rel.relkind === 109 /* 'm' */) {
    // Not every table AM uses BLCKSZ wide fixed size blocks. Therefore
    // tableam returns the size in bytes - but for the purpose of this
    // routine, we want the number of blocks. Therefore divide, rounding
    // up.
    let szbytes: bigint = 0n;
    szbytes = table_relation_size(relation, forkNum);
    return Number(BigInt.asUintN(32, BigInt.asUintN(64, szbytes + 8191n) / 8192n));
  } else if (relation.rd_rel.relkind === 114 /* 'r' */ || relation.rd_rel.relkind === 105 /* 'i' */ || relation.rd_rel.relkind === 83 /* 'S' */ || relation.rd_rel.relkind === 116 /* 't' */ || relation.rd_rel.relkind === 109 /* 'm' */) {
    return smgrnblocks(RelationGetSmgr(relation), forkNum);
  } else {
  }
  return 0; // keep compiler quiet
}

/**
 * BufferIsPermanent
 *   Determines whether a buffer will potentially still be around after
 *   a crash.  Caller must hold a buffer pin.
 */
export function BufferIsPermanent(buffer: Buffer): boolean {
  let bufHdr: BufferDesc = null;
  // Local buffers are used only for temp relations.
  if (buffer < 0) {
    return false;
  }
  // Make sure we've got a real buffer, and that we hold a pin on it.
  // BM_PERMANENT can't be changed while we hold a pin on the buffer, so we
  // need not bother with the buffer header spinlock.  Even if someone else
  // changes the buffer header state while we're doing this, the state is
  // changed atomically, so we'll read the old value or the new value, but
  // not random garbage.
  bufHdr = GetBufferDescriptor(buffer - 1 >>> 0);
  return (pg_atomic_read_u64(bufHdr.state) & 2147483648n) !== 0n;
}

/**
 * BufferGetLSNAtomic
 *   Retrieves the LSN of the buffer atomically.
 *
 * This is necessary for some callers who may only hold a share lock on
 * the buffer. A share lock allows a concurrent backend to set hint bits
 * on the page, which in turn may require a WAL record to be emitted.
 *
 * On platforms with 8 byte atomic reads/writes, we don't need to do any
 * additional locking. On platforms not supporting such 8 byte atomic
 * reads/writes, we need to actually take the header lock.
 */
export function BufferGetLSNAtomic(buffer: Buffer): XLogRecPtr {
  // Make sure we've got a real buffer, and that we hold a pin on it.
  {
    const page: Ptr = BufferGetPage(buffer);
    let bufHdr: BufferDesc = null;
    let lsn: XLogRecPtr = 0;
    // If we don't need locking for correctness, fastpath out.
    if (!(wal_log_hints || DataChecksumsEnabled()) || buffer < 0) {
      return PageGetLSN(page);
    }
    bufHdr = GetBufferDescriptor(buffer - 1 >>> 0);
    LockBufHdr(bufHdr);
    lsn = PageGetLSN(page);
    UnlockBufHdr(bufHdr);
    return lsn;
  }
}

/**
 *   DropRelationBuffers
 *
 *   This function removes from the buffer pool all the pages of the
 *   specified relation forks that have block numbers >= firstDelBlock.
 *   (In particular, with firstDelBlock = 0, all pages are removed.)
 *   Dirty pages are simply dropped, without bothering to write them
 *   out first.  Therefore, this is NOT rollback-able, and so should be
 *   used only with extreme caution!
 *
 *   Currently, this is called only from smgr.c when the underlying file
 *   is about to be deleted or truncated (firstDelBlock is needed for
 *   the truncation case).  The data in the affected pages would therefore
 *   be deleted momentarily anyway, and there is no point in writing it.
 *   It is the responsibility of higher-level code to ensure that the
 *   deletion or truncation does not lose any data that could be needed
 *   later.  It is also the responsibility of higher-level code to ensure
 *   that no other process could be trying to load more pages of the
 *   relation into buffers.
 */
export function DropRelationBuffers(smgr_reln: SMgrRelationData, forkNum: Arr<ForkNumber>, nforks: number, firstDelBlock: Arr<BlockNumber>): void {
  let i: number = 0;
  let j: number = 0;
  let nBlocksToInvalidate: bigint = 0n;
  let rlocator = RelFileLocatorBackend.alloc();
  setPlain(rlocator, smgr_reln.smgr_rlocator, 16);
  // If it's a local relation, it's localbuf.c's problem.
  if (rlocator.backend !== -1) {
    if (rlocator.backend === MyProcNumber) {
      DropRelationLocalBuffers(setPlain(RelFileLocator.alloc(), rlocator, 12), forkNum, nforks, firstDelBlock);
    }
    return;
  }
  const nForkBlock = [0, 0, 0];
  // To remove all the pages of the specified relation forks from the buffer
  // pool, we need to scan the entire buffer pool but we can optimize it by
  // finding the buffers from BufMapping table provided we know the exact
  // size of each fork of the relation. The exact size is required to ensure
  // that we don't leave any buffer for the relation being dropped as
  // otherwise the background writer or checkpointer can lead to a PANIC
  // error while flushing buffers corresponding to files that don't exist.
  //
  // To know the exact size, we rely on the size cached for each fork by us
  // during recovery which limits the optimization to recovery and on
  // standbys but we can easily extend it once we have shared cache for
  // relation size.
  //
  // In recovery, we cache the value returned by the first lseek(SEEK_END)
  // and the future writes keeps the cached value up-to-date. See
  // smgrextend. It is possible that the value of the first lseek is smaller
  // than the actual number of existing blocks in the file due to buggy
  // Linux kernels that might not have accounted for the recent write. But
  // that should be fine because there must not be any buffers after that
  // file size.
  for (i = 0; i < nforks; i++) {
    // Get the number of blocks for a relation's fork
    nForkBlock[i] = smgrnblocks_cached(smgr_reln, forkNum[i]);
    if (nForkBlock[i] === InvalidBlockNumber) {
      nBlocksToInvalidate = 4294967295n;
      break;
    }
    // calculate the number of blocks to be invalidated
    nBlocksToInvalidate = BigInt.asUintN(64, nBlocksToInvalidate + BigInt((nForkBlock[i] - firstDelBlock[i]) >>> 0));
  }
  // We apply the optimization iff the total number of blocks to invalidate
  // is below the BUF_DROP_FULL_SCAN_THRESHOLD.
  if (BlockNumberIsValid(Number(BigInt.asUintN(32, nBlocksToInvalidate))) && nBlocksToInvalidate < BigInt.asUintN(64, BigInt(Math.trunc(NBuffers / 32)))) {
    for (j = 0; j < nforks; j++) {
      FindAndDropRelationBuffers(setPlain(RelFileLocator.alloc(), rlocator, 12), forkNum[j], nForkBlock[j], firstDelBlock[j]);
    }
    return;
  }
  for (i = 0; i < NBuffers; i++) {
    const bufHdr: BufferDesc = GetBufferDescriptor(i >>> 0);
    // We can make this a tad faster by prechecking the buffer tag before
    // we attempt to lock the buffer; this saves a lot of lock
    // acquisitions in typical cases.  It should be safe because the
    // caller must have AccessExclusiveLock on the relation, or some other
    // reason to be certain that no one is loading new pages of the rel
    // into the buffer pool.  (Otherwise we might well miss such pages
    // entirely.)  Therefore, while the tag might be changing while we
    // look at it, it can't be changing *to* a value we care about, only
    // *away* from such a value.  So false negatives are impossible, and
    // false positives are safe because we'll recheck after getting the
    // buffer lock.
    //
    // We could check forkNum and blockNum as well as the rlocator, but
    // the incremental win from doing so seems small.
    if (!BufTagMatchesRelFileLocator(bufHdr, rlocator)) {
      continue;
    }
    LockBufHdr(bufHdr);
    for (j = 0; j < nforks; j++) {
      if (BufTagMatchesRelFileLocator(bufHdr, rlocator) && (BufTagGetForkNum(bufHdr) | 0) === (forkNum[j] | 0) && bufHdr.$m.getU32(bufHdr.$o + 16 /* tag.blockNum */) >= firstDelBlock[j]) {
        InvalidateBuffer(bufHdr); // releases spinlock
        break;
      }
    }
    if (j >= nforks) {
      UnlockBufHdr(bufHdr);
    }
  }
}

/**
 *   DropRelationsAllBuffers
 *
 *   This function removes from the buffer pool all the pages of all
 *   forks of the specified relations.  It's equivalent to calling
 *   DropRelationBuffers once per fork per relation with firstDelBlock = 0.
 *   --------------------------------------------------------------------
 */
export function DropRelationsAllBuffers(smgr_reln: Arr<SMgrRelationData>, nlocators: number): void {
  let i: number = 0;
  let n: number = 0;
  let rels: Arr<SMgrRelationData> = null;
  let block: Arr<Arr<BlockNumber>> = null;
  let nBlocksToInvalidate: bigint = 0n;
  let locators: RelFileLocator = null;
  let cached: boolean = true;
  let use_bsearch: boolean = false;
  if (nlocators === 0) {
    return;
  }
  rels = newArray(nlocators, null); // non-local relations
  // If it's a local relation, it's localbuf.c's problem.
  for (i = 0; i < nlocators; i++) {
    if (smgr_reln[i].smgr_rlocator.backend !== -1) {
      if (smgr_reln[i].smgr_rlocator.backend === MyProcNumber) {
        DropRelationAllLocalBuffers(setPlain(RelFileLocator.alloc(), smgr_reln[i].smgr_rlocator, 12));
      }
    } else {
      rels[n++] = smgr_reln[i];
    }
  }
  // If there are no non-local relations, then we're done. Release the
  // memory and return.
  if (n === 0) {
    pfree(rels);
    return;
  }
  // This is used to remember the number of blocks for all the relations
  // forks.
  block = newArrays((4 * n * (MAX_FORKNUM + 1)) / 16, () => new Uint32Array(4));
  // We can avoid scanning the entire buffer pool if we know the exact size
  // of each of the given relation forks. See DropRelationBuffers.
  for (i = 0; i < n && cached; i++) {
    for (let j: number = 0; j <= MAX_FORKNUM; j++) {
      // Get the number of blocks for a relation's fork.
      block[i][j] = smgrnblocks_cached(rels[i], j >>> 0);
      // We need to only consider the relation forks that exists.
      if (block[i][j] === InvalidBlockNumber) {
        if (!smgrexists(rels[i], j >>> 0)) {
          continue;
        }
        cached = false;
        break;
      }
      // calculate the total number of blocks to be invalidated
      nBlocksToInvalidate = BigInt.asUintN(64, nBlocksToInvalidate + BigInt(block[i][j]));
    }
  }
  // We apply the optimization iff the total number of blocks to invalidate
  // is below the BUF_DROP_FULL_SCAN_THRESHOLD.
  if (cached && nBlocksToInvalidate < BigInt.asUintN(64, BigInt(Math.trunc(NBuffers / 32)))) {
    for (i = 0; i < n; i++) {
      for (let j: number = 0; j <= MAX_FORKNUM; j++) {
        // ignore relation forks that doesn't exist
        if (!BlockNumberIsValid(block[i][j])) {
          continue;
        }
        // drop all the buffers for a particular relation fork
        FindAndDropRelationBuffers(setPlain(RelFileLocator.alloc(), rels[i].smgr_rlocator, 12), j >>> 0, block[i][j], 0);
      }
    }
    pfree(block);
    pfree(rels);
    return;
  }
  pfree(block);
  locators = RelFileLocator.palloc(RelFileLocator.$size * n); // non-local relations
  for (i = 0; i < n; i++) {
    setPlain(RelFileLocator.at(locators, i), rels[i].smgr_rlocator, 12);
  }
  // For low number of relations to drop just use a simple walk through, to
  // save the bsearch overhead. The threshold to use is rather a guess than
  // an exactly determined value, as it depends on many factors (CPU and RAM
  // speeds, amount of shared buffers etc.).
  use_bsearch = n > RELS_BSEARCH_THRESHOLD;
  // sort the list of rlocators if necessary
  if (use_bsearch) {
    pg_qsort(locators, n, RelFileLocator.$size, rlocator_comparator);
  }
  for (i = 0; i < NBuffers; i++) {
    let rlocator: RelFileLocator = null;
    const bufHdr: BufferDesc = GetBufferDescriptor(i >>> 0);
    // As in DropRelationBuffers, an unlocked precheck should be safe and
    // saves some cycles.
    if (!use_bsearch) {
      let j: number = 0;
      for (j = 0; j < n; j++) {
        if (BufTagMatchesRelFileLocator(bufHdr, RelFileLocator.at(locators, j))) {
          rlocator = RelFileLocator.at(locators, j);
          break;
        }
      }
    } else {
      let locator = RelFileLocator.alloc();
      setPlain(locator, BufTagGetRelFileLocator(bufHdr), 12);
      rlocator = RelFileLocator.of(bsearch(locator, locators, n, RelFileLocator.$size, rlocator_comparator));
    }
    // buffer doesn't belong to any of the given relfilelocators; skip it
    if (rlocator === null) {
      continue;
    }
    LockBufHdr(bufHdr);
    if (BufTagMatchesRelFileLocator(bufHdr, rlocator)) {
      InvalidateBuffer(bufHdr); // releases spinlock
    } else {
      UnlockBufHdr(bufHdr);
    }
  }
  pfree(locators);
  pfree(rels);
}

/**
 *   FindAndDropRelationBuffers
 *
 *   This function performs look up in BufMapping table and removes from the
 *   buffer pool all the pages of the specified relation fork that has block
 *   number >= firstDelBlock. (In particular, with firstDelBlock = 0, all
 *   pages are removed.)
 */
export function FindAndDropRelationBuffers(rlocator: RelFileLocator, forkNum: ForkNumber, nForkBlock: BlockNumber, firstDelBlock: BlockNumber): void {
  let curBlock: BlockNumber = 0;
  for (curBlock = firstDelBlock; curBlock < nForkBlock; curBlock++) {
    let bufHash: number = 0; // hash value for tag
    // identity of requested block
    let bufPartitionLock: LWLock = null; // buffer partition lock for it
    let buf_id: number = 0;
    let bufHdr: BufferDesc = null;
    const bufTag = BufferTag.alloc();
    // create a tag so we can lookup the buffer
    InitBufferTag(bufTag, rlocator, forkNum, curBlock);
    // determine its hash code and partition lock ID
    bufHash = BufTableHashCode(bufTag);
    bufPartitionLock = BufMappingPartitionLock(bufHash);
    // Check that it is in the buffer pool. If not, do nothing.
    LWLockAcquire(bufPartitionLock, LW_SHARED);
    buf_id = BufTableLookup(bufTag, bufHash);
    LWLockRelease(bufPartitionLock);
    if (buf_id < 0) {
      continue;
    }
    bufHdr = GetBufferDescriptor(buf_id >>> 0);
    // We need to lock the buffer header and recheck if the buffer is
    // still associated with the same block because the buffer could be
    // evicted by some other backend loading blocks for a different
    // relation after we release lock on the BufMapping table.
    LockBufHdr(bufHdr);
    if (BufTagMatchesRelFileLocator(bufHdr, rlocator) && (BufTagGetForkNum(bufHdr) | 0) === (forkNum | 0) && bufHdr.$m.getU32(bufHdr.$o + 16 /* tag.blockNum */) >= firstDelBlock) {
      InvalidateBuffer(bufHdr); // releases spinlock
    } else {
      UnlockBufHdr(bufHdr);
    }
  }
}

/**
 *   DropDatabaseBuffers
 *
 *   This function removes all the buffers in the buffer cache for a
 *   particular database.  Dirty pages are simply dropped, without
 *   bothering to write them out first.  This is used when we destroy a
 *   database, to avoid trying to flush data to disk when the directory
 *   tree no longer exists.  Implementation is pretty similar to
 *   DropRelationBuffers() which is for destroying just one relation.
 */
export function DropDatabaseBuffers(dbid: Oid): void {
  let i: number = 0;
  // We needn't consider local buffers, since by assumption the target
  // database isn't our own.
  for (i = 0; i < NBuffers; i++) {
    const bufHdr: BufferDesc = GetBufferDescriptor(i >>> 0);
    // As in DropRelationBuffers, an unlocked precheck should be safe and
    // saves some cycles.
    if (bufHdr.$m.getU32(bufHdr.$o + 4 /* tag.dbOid */) !== dbid) {
      continue;
    }
    LockBufHdr(bufHdr);
    if (bufHdr.$m.getU32(bufHdr.$o + 4 /* tag.dbOid */) === dbid) {
      InvalidateBuffer(bufHdr); // releases spinlock
    } else {
      UnlockBufHdr(bufHdr);
    }
  }
}

/**
 *   FlushRelationBuffers
 *
 *   This function writes all dirty pages of a relation out to disk
 *   (or more accurately, out to kernel disk buffers), ensuring that the
 *   kernel has an up-to-date view of the relation.
 *
 *   Generally, the caller should be holding AccessExclusiveLock on the
 *   target relation to ensure that no other backend is busy dirtying
 *   more blocks of the relation; the effects can't be expected to last
 *   after the lock is released.
 *
 *   XXX currently it sequentially searches the buffer pool, should be
 *   changed to more clever ways of searching.  This routine is not
 *   used in any performance-critical code paths, so it's not worth
 *   adding additional overhead to normal paths to make it go faster.
 */
export function FlushRelationBuffers(rel: RelationData): void {
  let i: number = 0;
  let bufHdr: BufferDesc = null;
  const srel: SMgrRelationData = RelationGetSmgr(rel);
  if (rel.rd_rel.relpersistence === 116 /* 't' */) {
    for (i = 0; i < NLocBuffer; i++) {
      let buf_state: bigint = 0n;
      bufHdr = GetLocalBufferDescriptor(i >>> 0);
      if (BufTagMatchesRelFileLocator(bufHdr, rel.rd_locator) && ((buf_state = pg_atomic_read_u64(bufHdr.state)) & 25165824n) === 25165824n) {
        const errcallback = new ErrorContextCallback();
        // Setup error traceback support for ereport()
        errcallback.callback = local_buffer_write_error_callback;
        errcallback.arg = bufHdr;
        errcallback.previous = error_context_stack;
        set_error_context_stack(errcallback);
        // Make sure we can handle the pin
        ReservePrivateRefCountEntry();
        ResourceOwnerEnlarge(CurrentResourceOwner);
        // Pin/unpin mostly to make valgrind work, but it also seems
        // like the right thing to do.
        PinLocalBuffer(bufHdr, false);
        FlushLocalBuffer(bufHdr, srel);
        UnpinLocalBuffer(BufferDescriptorGetBuffer(bufHdr));
        // Pop the error context stack
        set_error_context_stack(errcallback.previous);
      }
    }
    return;
  }
  for (i = 0; i < NBuffers; i++) {
    let buf_state: bigint = 0n;
    bufHdr = GetBufferDescriptor(i >>> 0);
    // As in DropRelationBuffers, an unlocked precheck should be safe and
    // saves some cycles.
    if (!BufTagMatchesRelFileLocator(bufHdr, rel.rd_locator)) {
      continue;
    }
    // Make sure we can handle the pin
    ReservePrivateRefCountEntry();
    ResourceOwnerEnlarge(CurrentResourceOwner);
    buf_state = LockBufHdr(bufHdr);
    if (BufTagMatchesRelFileLocator(bufHdr, rel.rd_locator) && (buf_state & 25165824n) === 25165824n) {
      PinBuffer_Locked(bufHdr);
      FlushUnlockedBuffer(bufHdr, srel, IOOBJECT_RELATION, IOCONTEXT_NORMAL);
      UnpinBuffer(bufHdr);
    } else {
      UnlockBufHdr(bufHdr);
    }
  }
}

/**
 *   FlushRelationsAllBuffers
 *
 *   This function flushes out of the buffer pool all the pages of all
 *   forks of the specified smgr relations.  It's equivalent to calling
 *   FlushRelationBuffers once per relation.  The relations are assumed not
 *   to use local buffers.
 */
export function FlushRelationsAllBuffers(smgrs: Arr<SMgrRelationData>, nrels: number): void {
  let i: number = 0;
  let srels: SMgrSortArray = null;
  let use_bsearch: boolean = false;
  if (nrels === 0) {
    return;
  }
  // fill-in array for qsort
  srels = allocObjs(SMgrSortArray, nrels);
  for (i = 0; i < nrels; i++) {
    setPlain(SMgrSortArray.at(srels, i).rlocator, smgrs[i].smgr_rlocator, 12);
    SMgrSortArray.at(srels, i).srel = smgrs[i];
  }
  // Save the bsearch overhead for low number of relations to sync. See
  // DropRelationsAllBuffers for details.
  use_bsearch = nrels > RELS_BSEARCH_THRESHOLD;
  // sort the list of SMgrRelations if necessary
  if (use_bsearch) {
    pg_qsort(srels, nrels, SMgrSortArray.$size, rlocator_comparator);
  }
  for (i = 0; i < NBuffers; i++) {
    let srelent: SMgrSortArray = null;
    const bufHdr: BufferDesc = GetBufferDescriptor(i >>> 0);
    let buf_state: bigint = 0n;
    // As in DropRelationBuffers, an unlocked precheck should be safe and
    // saves some cycles.
    if (!use_bsearch) {
      let j: number = 0;
      for (j = 0; j < nrels; j++) {
        if (BufTagMatchesRelFileLocator(bufHdr, SMgrSortArray.at(srels, j).rlocator)) {
          srelent = SMgrSortArray.at(srels, j);
          break;
        }
      }
    } else {
      let rlocator = RelFileLocator.alloc();
      setPlain(rlocator, BufTagGetRelFileLocator(bufHdr), 12);
      srelent = bsearch(rlocator, srels, nrels, SMgrSortArray.$size, rlocator_comparator);
    }
    // buffer doesn't belong to any of the given relfilelocators; skip it
    if (srelent === null) {
      continue;
    }
    // Make sure we can handle the pin
    ReservePrivateRefCountEntry();
    ResourceOwnerEnlarge(CurrentResourceOwner);
    buf_state = LockBufHdr(bufHdr);
    if (BufTagMatchesRelFileLocator(bufHdr, srelent.rlocator) && (buf_state & 25165824n) === 25165824n) {
      PinBuffer_Locked(bufHdr);
      FlushUnlockedBuffer(bufHdr, srelent.srel, IOOBJECT_RELATION, IOCONTEXT_NORMAL);
      UnpinBuffer(bufHdr);
    } else {
      UnlockBufHdr(bufHdr);
    }
  }
  pfree(srels);
}

/**
 *   RelationCopyStorageUsingBuffer
 *
 *   Copy fork's data using bufmgr.  Same as RelationCopyStorage but instead
 *   of using smgrread and smgrextend this will copy using bufmgr APIs.
 *
 *   Refer comments atop CreateAndCopyRelationData() for details about
 *   'permanent' parameter.
 */
export function RelationCopyStorageUsingBuffer(srclocator: RelFileLocator, dstlocator: RelFileLocator, forkNum: ForkNumber, permanent: boolean): void {
  let srcBuf: Buffer = 0;
  let dstBuf: Buffer = 0;
  let srcPage: Ptr = null;
  let dstPage: Ptr = null;
  let use_wal: boolean = false;
  let nblocks: BlockNumber = 0;
  let blkno: BlockNumber = 0;
  let bstrategy_src: BufferAccessStrategyData = null;
  let bstrategy_dst: BufferAccessStrategyData = null;
  let src_stream: ReadStream = null;
  let src_smgr: SMgrRelationData = null;
  // In general, we want to write WAL whenever wal_level > 'minimal', but we
  // can skip it when copying any fork of an unlogged relation other than
  // the init fork.
  use_wal = wal_level >= WAL_LEVEL_REPLICA && (permanent || (forkNum | 0) === INIT_FORKNUM);
  // Get number of blocks in the source relation.
  nblocks = smgrnblocks(smgropen(setPlain(RelFileLocator.alloc(), srclocator, 12), -1), forkNum);
  // Nothing to copy; just return.
  if (nblocks === 0) {
    return;
  }
  const buf = PGIOAlignedBlock.alloc();
  // Bulk extend the destination relation of the same size as the source
  // relation before starting to copy block by block.
  memset(buf.data, 0, BLCKSZ);
  smgrextend(smgropen(setPlain(RelFileLocator.alloc(), dstlocator, 12), -1), forkNum, (nblocks - 1) >>> 0, buf.data, true);
  // This is a bulk operation, so use buffer access strategies.
  bstrategy_src = GetAccessStrategy(BAS_BULKREAD);
  bstrategy_dst = GetAccessStrategy(BAS_BULKWRITE);
  const p = new BlockRangeReadStreamPrivate();
  // Initialize streaming read
  p.current_blocknum = 0;
  p.last_exclusive = nblocks;
  src_smgr = smgropen(setPlain(RelFileLocator.alloc(), srclocator, 12), -1);
  // It is safe to use batchmode as block_range_read_stream_cb takes no
  // locks.
  src_stream = read_stream_begin_smgr_relation(READ_STREAM_FULL | READ_STREAM_USE_BATCHING, bstrategy_src, src_smgr, toInt8(permanent ? RELPERSISTENCE_PERMANENT : RELPERSISTENCE_UNLOGGED), forkNum, block_range_read_stream_cb, p, 0);
  // Iterate over each block of the source relation file.
  for (blkno = 0; blkno < nblocks; blkno++) {
    CHECK_FOR_INTERRUPTS();
    // Read block from source relation.
    srcBuf = read_stream_next_buffer(src_stream, null);
    LockBuffer(srcBuf, BUFFER_LOCK_SHARE);
    srcPage = BufferGetPage(srcBuf);
    dstBuf = ReadBufferWithoutRelcache(setPlain(RelFileLocator.alloc(), dstlocator, 12), forkNum, BufferGetBlockNumber(srcBuf), RBM_ZERO_AND_LOCK, bstrategy_dst, permanent);
    dstPage = BufferGetPage(dstBuf);
    set_CritSectionCount((CritSectionCount + 1) >>> 0);
    // Copy page data from the source to the destination.
    memcpy(dstPage, srcPage, BLCKSZ);
    MarkBufferDirty(dstBuf);
    // WAL-log the copied page.
    if (use_wal) {
      log_newpage_buffer(dstBuf, true);
    }
    set_CritSectionCount((CritSectionCount - 1) >>> 0);
    UnlockReleaseBuffer(dstBuf);
    UnlockReleaseBuffer(srcBuf);
  }
  read_stream_end(src_stream);
  FreeAccessStrategy(bstrategy_src);
  FreeAccessStrategy(bstrategy_dst);
}

/**
 *   CreateAndCopyRelationData
 *
 *   Create destination relation storage and copy all forks from the
 *   source relation to the destination.
 *
 *   Pass permanent as true for permanent relations and false for
 *   unlogged relations.  Currently this API is not supported for
 *   temporary relations.
 */
export function CreateAndCopyRelationData(src_rlocator: RelFileLocator, dst_rlocator: RelFileLocator, permanent: boolean): void {
  let relpersistence: number = 0;
  let src_rel: SMgrRelationData = null;
  let dst_rel: SMgrRelationData = null;
  // Set the relpersistence.
  relpersistence = toInt8(permanent ? RELPERSISTENCE_PERMANENT : RELPERSISTENCE_UNLOGGED);
  src_rel = smgropen(setPlain(RelFileLocator.alloc(), src_rlocator, 12), -1);
  dst_rel = smgropen(setPlain(RelFileLocator.alloc(), dst_rlocator, 12), -1);
  // Create and copy all forks of the relation.  During create database we
  // have a separate cleanup mechanism which deletes complete database
  // directory.  Therefore, each individual relation doesn't need to be
  // registered for cleanup.
  RelationCreateStorage(setPlain(RelFileLocator.alloc(), dst_rlocator, 12), relpersistence, false);
  // copy main fork.
  RelationCopyStorageUsingBuffer(setPlain(RelFileLocator.alloc(), src_rlocator, 12), setPlain(RelFileLocator.alloc(), dst_rlocator, 12), MAIN_FORKNUM, permanent);
  // copy those extra forks that exist
  for (let forkNum: ForkNumber = MAIN_FORKNUM + 1; (forkNum | 0) <= MAX_FORKNUM; forkNum++) {
    if (smgrexists(src_rel, forkNum)) {
      smgrcreate(dst_rel, forkNum, false);
      // WAL log creation if the relation is persistent, or this is the
      // init fork of an unlogged relation.
      if (permanent || (forkNum | 0) === INIT_FORKNUM) {
        log_smgrcreate(dst_rlocator, forkNum);
      }
      // Copy a fork's data, block by block.
      RelationCopyStorageUsingBuffer(setPlain(RelFileLocator.alloc(), src_rlocator, 12), setPlain(RelFileLocator.alloc(), dst_rlocator, 12), forkNum, permanent);
    }
  }
}

/**
 *   FlushDatabaseBuffers
 *
 *   This function writes all dirty pages of a database out to disk
 *   (or more accurately, out to kernel disk buffers), ensuring that the
 *   kernel has an up-to-date view of the database.
 *
 *   Generally, the caller should be holding an appropriate lock to ensure
 *   no other backend is active in the target database; otherwise more
 *   pages could get dirtied.
 *
 *   Note we don't worry about flushing any pages of temporary relations.
 *   It's assumed these wouldn't be interesting.
 */
export function FlushDatabaseBuffers(dbid: Oid): void {
  let i: number = 0;
  let bufHdr: BufferDesc = null;
  for (i = 0; i < NBuffers; i++) {
    let buf_state: bigint = 0n;
    bufHdr = GetBufferDescriptor(i >>> 0);
    // As in DropRelationBuffers, an unlocked precheck should be safe and
    // saves some cycles.
    if (bufHdr.$m.getU32(bufHdr.$o + 4 /* tag.dbOid */) !== dbid) {
      continue;
    }
    // Make sure we can handle the pin
    ReservePrivateRefCountEntry();
    ResourceOwnerEnlarge(CurrentResourceOwner);
    buf_state = LockBufHdr(bufHdr);
    if (bufHdr.$m.getU32(bufHdr.$o + 4 /* tag.dbOid */) === dbid && (buf_state & 25165824n) === 25165824n) {
      PinBuffer_Locked(bufHdr);
      FlushUnlockedBuffer(bufHdr, null, IOOBJECT_RELATION, IOCONTEXT_NORMAL);
      UnpinBuffer(bufHdr);
    } else {
      UnlockBufHdr(bufHdr);
    }
  }
}

/**
 * Flush a previously, share-exclusively or exclusively, locked and pinned
 * buffer to the OS.
 */
export function FlushOneBuffer(buffer: Buffer): void {
  let bufHdr: BufferDesc = null;
  // currently not needed, but no fundamental reason not to support
  bufHdr = GetBufferDescriptor(buffer - 1 >>> 0);
  FlushBuffer(bufHdr, null, IOOBJECT_RELATION, IOCONTEXT_NORMAL);
}

/** ReleaseBuffer -- release the pin on a buffer */
export function ReleaseBuffer(buffer: Buffer): void {
  if (!BufferIsValid(buffer)) {
    throw elog(21, $c, 5618, 'ReleaseBuffer')("bad buffer ID: %d", buffer);
  }
  if (buffer < 0) {
    UnpinLocalBuffer(buffer);
  } else {
    UnpinBuffer(GetBufferDescriptor(buffer - 1 >>> 0));
  }
}

/**
 * UnlockReleaseBuffer -- release the content lock and pin on a buffer
 *
 * This is just a, more efficient, shorthand for a common combination.
 */
export function UnlockReleaseBuffer(buffer: Buffer): void {
  if (buffer < 0) {
    UnpinLocalBuffer(buffer);
    return;
  }
  ResourceOwnerForgetBuffer(CurrentResourceOwner, buffer);
  const buf = GetBufferDescriptor(buffer - 1);
  BufferLockUnlock(buffer, buf);
  UnpinBufferNoOwner(buf);
}

/**
 * IncrBufferRefCount
 *   Increment the pin count on a buffer that we have *already* pinned
 *   at least once.
 *
 *   This function cannot be used on a buffer we do not have pinned,
 *   because it doesn't change the shared buffer state.
 */
export function IncrBufferRefCount(buffer: Buffer): void {
  ResourceOwnerEnlarge(CurrentResourceOwner);
  if (buffer < 0) {
    LocalRefCount[-buffer - 1]++;
  } else {
    let ref: PrivateRefCountEntry = null;
    ref = GetPrivateRefCountEntry(buffer, true);
    ref.data.refcount++;
  }
  ResourceOwnerRememberBuffer(CurrentResourceOwner, buffer);
}

/**
 * Shared-buffer only helper for MarkBufferDirtyHint() and
 * BufferSetHintBits16().
 *
 * This is separated out because it turns out that the repeated checks for
 * local buffers, repeated GetBufferDescriptor() and repeated reading of the
 * buffer's state sufficiently hurts the performance of BufferSetHintBits16().
 */
export function MarkSharedBufferDirtyHint(buffer: Buffer, bufHdr: BufferDesc, lockstate: bigint, buffer_std: boolean): void {
  const page: Ptr = BufferGetPage(buffer);
  // here, either share-exclusive or exclusive lock is OK
  // This routine might get called many times on the same page, if we are
  // making the first scan after commit of an xact that added/deleted many
  // tuples. So, be as quick as we can if the buffer is already dirty.
  //
  // As we are holding (at least) a share-exclusive lock, nobody could have
  // cleaned or dirtied the page concurrently, so we can just rely on the
  // previously fetched value here without any danger of races.
  if (!(lockstate & 8388608n)) {
    let lsn: XLogRecPtr = InvalidXLogRecPtr;
    let wal_log: boolean = false;
    let buf_state: bigint = 0n;
    // If we need to protect hint bit updates from torn writes, WAL-log a
    // full page image of the page. This full page image is only necessary
    // if the hint bit update is the first change to the page since the
    // last checkpoint.
    //
    // We don't check full_page_writes here because that logic is included
    // when we call XLogInsert() since the value changes dynamically.
    if ((wal_log_hints || DataChecksumsEnabled()) && (lockstate & 2147483648n) !== 0n) {
      // If we must not write WAL, due to a relfilelocator-specific
      // condition or being in recovery, don't dirty the page.  We can
      // set the hint, just not dirty the page as a result so the hint
      // is lost when we evict the page or shutdown.
      //
      // See src/backend/storage/page/README for longer discussion.
      if (RecoveryInProgress() || RelFileLocatorSkippingWAL(BufTagGetRelFileLocator(bufHdr))) {
        return;
      }
      wal_log = true;
    }
    // We must mark the page dirty before we emit the WAL record, as per
    // the usual rules, to ensure that BufferSync()/SyncOneBuffer() try to
    // flush the buffer, even if we haven't inserted the WAL record yet.
    // As we hold at least a share-exclusive lock, checkpoints will wait
    // for this backend to be done with the buffer before continuing. If
    // we did it the other way round, a checkpoint could start between
    // writing the WAL record and marking the buffer dirty.
    buf_state = LockBufHdr(bufHdr);
    // It should not be possible for the buffer to already be dirty, see
    // comment above.
    UnlockBufHdrExt(bufHdr, buf_state, 8388608n, 0n, 0);
    // If the block is already dirty because we either made a change or
    // set a hint already, then we don't need to write a full page image.
    // Note that aggressive cleaning of blocks dirtied by hint bit setting
    // would increase the call rate. Bulk setting of hint bits would
    // reduce the call rate...
    if (wal_log) {
      lsn = XLogSaveBufferForHint(buffer, buffer_std);
    }
    if (lsn !== 0) {
      // Set the page LSN if we wrote a backup block. To allow backends
      // that only hold a share lock on the buffer to read the LSN in a
      // tear-free manner, we set the page LSN while holding the buffer
      // header lock. This allows any reader of an LSN who holds only a
      // share lock to also obtain a buffer header lock before using
      // PageGetLSN() to read the LSN in a tear free way. This is done
      // in BufferGetLSNAtomic().
      //
      // If checksums are enabled, you might think we should reset the
      // checksum here. That will happen when the page is written
      // sometime later in this checkpoint cycle.
      buf_state = LockBufHdr(bufHdr);
      PageSetLSN(page, lsn);
      UnlockBufHdr(bufHdr);
    }
    pgBufferUsage.shared_blks_dirtied++;
    if (VacuumCostActive) {
      set_VacuumCostBalance(VacuumCostBalance + VacuumCostPageDirty);
    }
  }
}

/**
 * MarkBufferDirtyHint
 *
 * Mark a buffer dirty for non-critical changes.
 *
 * This is essentially the same as MarkBufferDirty, except:
 *
 * 1. The caller does not write WAL; so if checksums are enabled, we may need
 *   to write an XLOG_FPI_FOR_HINT WAL record to protect against torn pages.
 * 2. The caller might have only a share-exclusive-lock instead of an
 *   exclusive-lock on the buffer's content lock.
 * 3. This function does not guarantee that the buffer is always marked dirty
 *   (it e.g. can't always on a hot standby), so it cannot be used for
 *   important changes.
 */
export function MarkBufferDirtyHint(buffer: Buffer, buffer_std: boolean): void {
  let bufHdr: BufferDesc = null;
  if (!BufferIsValid(buffer)) {
    throw elog(21, $c, 5855, 'MarkBufferDirtyHint')("bad buffer ID: %d", buffer);
  }
  if (buffer < 0) {
    MarkLocalBufferDirty(buffer);
    return;
  }
  bufHdr = GetBufferDescriptor(buffer - 1 >>> 0);
  MarkSharedBufferDirtyHint(buffer, bufHdr, pg_atomic_read_u64(bufHdr.state), buffer_std);
}

/**
 * Release buffer content locks for shared buffers.
 *
 * Used to clean up after errors.
 *
 * Currently, we can expect that resource owner cleanup, via
 * ResOwnerReleaseBuffer(), took care of releasing buffer content locks per
 * se; the only thing we need to deal with here is clearing any PIN_COUNT
 * request that was in progress.
 */
export function UnlockBuffers(): void {
  const buf: BufferDesc = PinCountWaitBuf;
  if (buf) {
    let buf_state: bigint = 0n;
    let unset_bits: bigint = 0n;
    buf_state = LockBufHdr(buf);
    // Don't complain if flag bit not set; it could have been reset but we
    // got a cancel/die interrupt before getting the signal.
    if ((buf_state & 536870912n) !== 0n && buf.wait_backend_pgprocno === MyProcNumber) {
      unset_bits = 536870912n;
    }
    UnlockBufHdrExt(buf, buf_state, 0n, unset_bits, 0);
    PinCountWaitBuf = null;
  }
}

/**
 * Acquire the buffer content lock in the specified mode
 *
 * If the lock is not available, sleep until it is.
 *
 * Side effect: cancel/die interrupts are held off until lock release.
 *
 * This uses almost the same locking approach as lwlock.c's
 * LWLockAcquire(). See documentation at the top of lwlock.c for a more
 * detailed discussion.
 *
 * The reason that this, and most of the other BufferLock* functions, get both
 * the Buffer and BufferDesc* as parameters, is that looking up one from the
 * other repeatedly shows up noticeably in profiles.
 *
 * Callers should provide a constant for mode, for more efficient code
 * generation.
 */
export function BufferLockAcquire(buffer: Buffer, buf_hdr: BufferDesc, mode: BufferLockMode): void {
  let entry: PrivateRefCountEntry = null;
  let extraWaits: number = 0;
  // Get reference to the refcount entry before we hold the lock, it seems
  // better to do before holding the lock.
  entry = GetPrivateRefCountEntry(buffer, true);
  // We better not already hold a lock on the buffer.
  // Lock out cancel/die interrupts until we exit the code section protected
  // by the content lock.  This ensures that interrupts will not interfere
  // with manipulations of data structures in shared memory.
  set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
  for (;;) {
    let wait_event: number = 0; // initialized to avoid compiler warning
    let mustwait: boolean = false;
    // Try to grab the lock the first time, we're not in the waitqueue
    // yet/anymore.
    mustwait = BufferLockAttempt(buf_hdr, mode);
    if (!mustwait) {
      break;
    }
    // Ok, at this point we couldn't grab the lock on the first try. We
    // cannot simply queue ourselves to the end of the list and wait to be
    // woken up because by now the lock could long have been released.
    // Instead add us to the queue and try to grab the lock again. If we
    // succeed we need to revert the queuing and be happy, otherwise we
    // recheck the lock. If we still couldn't grab it, we know that the
    // other locker will see our queue entries when releasing since they
    // existed before we checked for the lock.
    // add to the queue
    BufferLockQueueSelf(buf_hdr, mode);
    // we're now guaranteed to be woken up if necessary
    mustwait = BufferLockAttempt(buf_hdr, mode);
    // ok, grabbed the lock the second time round, need to undo queueing
    if (!mustwait) {
      BufferLockDequeueSelf(buf_hdr);
      break;
    }
    switch (mode) {
      case BUFFER_LOCK_EXCLUSIVE:
        wait_event = WAIT_EVENT_BUFFER_EXCLUSIVE;
        break;
      case BUFFER_LOCK_SHARE_EXCLUSIVE:
        wait_event = WAIT_EVENT_BUFFER_SHARE_EXCLUSIVE;
        break;
      case BUFFER_LOCK_SHARE:
        wait_event = WAIT_EVENT_BUFFER_SHARED;
        break;
      case BUFFER_LOCK_UNLOCK:
        abort();
    }
    pgstat_report_wait_start(wait_event);
    // Wait until awakened.
    //
    // It is possible that we get awakened for a reason other than being
    // signaled by BufferLockWakeup().  If so, loop back and wait again.
    // Once we've gotten the lock, re-increment the sema by the number of
    // additional signals received.
    for (;;) {
      PGSemaphoreLock(MyProc.sem);
      if (MyProc.lwWaiting === LW_WS_NOT_WAITING) {
        break;
      }
      extraWaits++;
    }
    pgstat_report_wait_end();
    // Retrying, allow BufferLockReleaseSub to release waiters again.
    pg_atomic_fetch_and_u64(buf_hdr.state, 18446744065119617023n);
  }
  // Remember that we now hold this lock
  entry.data.lockmode = mode;
  // Fix the process wait semaphore's count for any absorbed wakeups.
  while (extraWaits-- > 0) {
    PGSemaphoreUnlock(MyProc.sem);
  }
}

/** Release a previously acquired buffer content lock. */
export function BufferLockUnlock(buffer: Buffer, buf_hdr: BufferDesc): void {
  const mode: BufferLockMode = BufferLockDisownInternal(buffer, buf_hdr) >>> 0;
  // Release my hold on lock, after that it can immediately be acquired by
  // others, even if we still have to wakeup other waiters.
  const s = buf_hdr.$m.i32, at = (buf_hdr.$o + 24) / 4 + 1;
  const add = mode === BUFFER_LOCK_EXCLUSIVE ? 0x200000 : mode === BUFFER_LOCK_SHARE_EXCLUSIVE ? 0x100000 : 4, now = Atomics.sub(s, at, add) - add;
  // someone waits and nobody wakes them yet
  if ((now & 3) === 1) {
    BufferLockProcessRelease(buf_hdr, mode, BigInt(now >>> 0) << 32n);
  }
  // Now okay to allow cancel/die interrupts.
  set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
}

/**
 * Acquire the content lock for the buffer, but only if we don't have to wait.
 *
 * It is allowed to try to conditionally acquire a lock on a buffer that this
 * backend has already locked, but the lock acquisition will always fail, even
 * if the new lock acquisition does not conflict with an already held lock
 * (e.g. two share locks). This is because we currently do not have space to
 * track multiple lock ownerships of the same buffer within one backend.  That
 * is ok for the current uses of BufferLockConditional().
 */
export function BufferLockConditional(buffer: Buffer, buf_hdr: BufferDesc, mode: BufferLockMode): boolean {
  const entry: PrivateRefCountEntry = GetPrivateRefCountEntry(buffer, true);
  let mustwait: boolean = false;
  // As described above, if we're trying to lock a buffer this backend
  // already has locked, return false, independent of the existing and
  // desired lock level.
  if (entry.data.lockmode !== BUFFER_LOCK_UNLOCK) {
    return false;
  }
  // Lock out cancel/die interrupts until we exit the code section protected
  // by the content lock.  This ensures that interrupts will not interfere
  // with manipulations of data structures in shared memory.
  set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
  // Check for the lock
  mustwait = BufferLockAttempt(buf_hdr, mode);
  if (mustwait) {
    // Failed to get lock, so release interrupt holdoff
    set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
  } else {
    entry.data.lockmode = mode;
  }
  return !mustwait;
}

/**
 * Internal function that tries to atomically acquire the content lock in the
 * passed in mode.
 *
 * This function will not block waiting for a lock to become free - that's the
 * caller's job.
 *
 * Similar to LWLockAttemptLock().
 */
export function BufferLockAttempt(buf_hdr: BufferDesc, mode: BufferLockMode): boolean {
  // We do not have a spinlock: change the state only if it is still what we saw.
  const s = buf_hdr.$m.i32, at = (buf_hdr.$o + 24) / 4 + 1;
  const add = mode === BUFFER_LOCK_EXCLUSIVE ? 0x200000 : mode === BUFFER_LOCK_SHARE_EXCLUSIVE ? 0x100000 : 4, busy = mode === BUFFER_LOCK_EXCLUSIVE ? 0x3ffffc : mode === BUFFER_LOCK_SHARE_EXCLUSIVE ? 0x300000 : 0x200000;
  for (let old = Atomics.load(s, at); ; ) {
    if ((old & busy) !== 0) {
      return true; // somebody else has the lock
    }
    const was = Atomics.compareExchange(s, at, old, old + add);
    if (was === old) {
      return false;
    }
    old = was;
  }
}

/** Add ourselves to the end of the content lock's wait queue. */
export function BufferLockQueueSelf(buf_hdr: BufferDesc, mode: BufferLockMode): void {
  // If we don't have a PGPROC structure, there's no way to wait. This
  // should never occur, since MyProc should only be null during shared
  // memory initialization.
  if (MyProc === null) {
    throw elog(24, $c, 6200, 'BufferLockQueueSelf')("cannot wait without a PGPROC structure");
  }
  if (MyProc.lwWaiting !== LW_WS_NOT_WAITING) {
    throw elog(24, $c, 6203, 'BufferLockQueueSelf')("queueing for lock while waiting on another one");
  }
  LockBufHdr(buf_hdr);
  // setting the flag is protected by the spinlock
  pg_atomic_fetch_or_u64(buf_hdr.state, 4294967296n);
  // These are currently used both for lwlocks and buffer content locks,
  // which is acceptable, although not pretty, because a backend can't wait
  // for both types of locks at the same time.
  MyProc.lwWaiting = LW_WS_WAITING;
  MyProc.lwWaitMode = mode & 0xff;
  proclist_push_tail_offset(buf_hdr.lock_waiters, MyProcNumber, 364 /* lwWaitLink */);
  // Can release the mutex now
  UnlockBufHdr(buf_hdr);
}

/**
 * Remove ourselves from the waitlist.
 *
 * This is used if we queued ourselves because we thought we needed to sleep
 * but, after further checking, we discovered that we don't actually need to
 * do so.
 */
export function BufferLockDequeueSelf(buf_hdr: BufferDesc): void {
  let on_waitlist: boolean = false;
  LockBufHdr(buf_hdr);
  on_waitlist = MyProc.lwWaiting === LW_WS_WAITING;
  if (on_waitlist) {
    proclist_delete_offset(buf_hdr.lock_waiters, MyProcNumber, 364 /* lwWaitLink */);
  }
  if (proclist_is_empty(buf_hdr.lock_waiters) && (pg_atomic_read_u64(buf_hdr.state) & 4294967296n) !== 0n) {
    pg_atomic_fetch_and_u64(buf_hdr.state, 18446744069414584319n);
  }
  // XXX: combine with fetch_and above?
  UnlockBufHdr(buf_hdr);
  // clear waiting state again, nice for debugging
  if (on_waitlist) {
    MyProc.lwWaiting = LW_WS_NOT_WAITING;
  } else {
    let extraWaits: number = 0;
    // Somebody else dequeued us and has or will wake us up. Deal with the
    // superfluous absorption of a wakeup.
    // Clear BM_LOCK_WAKE_IN_PROGRESS if somebody woke us before we
    // removed ourselves - they'll have set it.
    pg_atomic_fetch_and_u64(buf_hdr.state, 18446744065119617023n);
    // Now wait for the scheduled wakeup, otherwise our ->lwWaiting would
    // get reset at some inconvenient point later. Most of the time this
    // will immediately return.
    for (;;) {
      PGSemaphoreLock(MyProc.sem);
      if (MyProc.lwWaiting === LW_WS_NOT_WAITING) {
        break;
      }
      extraWaits++;
    }
    // Fix the process wait semaphore's count for any absorbed wakeups.
    while (extraWaits-- > 0) {
      PGSemaphoreUnlock(MyProc.sem);
    }
  }
}

/**
 * Stop treating lock as held by current backend.
 *
 * After calling this function it's the callers responsibility to ensure that
 * the lock gets released, even in case of an error. This only is desirable if
 * the lock is going to be released in a different process than the process
 * that acquired it.
 */
export function BufferLockDisown(buffer: Buffer, buf_hdr: BufferDesc): void {
  BufferLockDisownInternal(buffer, buf_hdr);
  set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
}

/**
 * Stop treating lock as held by current backend.
 *
 * This is the code that can be shared between actually releasing a lock
 * (BufferLockUnlock()) and just not tracking ownership of the lock anymore
 * without releasing the lock (BufferLockDisown()).
 */
export function BufferLockDisownInternal(buffer: Buffer, buf_hdr: BufferDesc): number {
  let mode: BufferLockMode = 0;
  let ref: PrivateRefCountEntry = null;
  ref = GetPrivateRefCountEntry(buffer, false);
  if (ref === null) {
    throw elog(21, $c, 6321, 'BufferLockDisownInternal')("lock %d is not held", buffer);
  }
  mode = ref.data.lockmode;
  ref.data.lockmode = BUFFER_LOCK_UNLOCK;
  return mode | 0;
}

/**
 * Wakeup all the lockers that currently have a chance to acquire the lock.
 *
 * wake_exclusive indicates whether exclusive lock waiters should be woken up.
 */
export function BufferLockWakeup(buf_hdr: BufferDesc, wake_exclusive: boolean): void {
  let new_wake_in_progress: boolean = false;
  let wake_share_exclusive: boolean = true;
  const wakeup = proclist_head.alloc();
  proclist_init(wakeup);
  // lock wait list while collecting backends to wake up
  LockBufHdr(buf_hdr);
  const iter = proclist_mutable_iter.alloc();
  for (iter.cur = buf_hdr.lock_waiters.head, iter.next = iter.cur === -1 ? -1 : proclist_node_get(iter.cur, 364 /* lwWaitLink */).next; iter.cur !== -1; iter.cur = iter.next, iter.next = iter.cur === -1 ? -1 : proclist_node_get(iter.cur, 364 /* lwWaitLink */).next) {
    const waiter: PGPROC = PGPROC.at(ProcGlobal.allProcs, iter.cur);
    // Already woke up a conflicting lock, so skip over this wait list
    // entry.
    if (!wake_exclusive && waiter.lwWaitMode === BUFFER_LOCK_EXCLUSIVE) {
      continue;
    }
    if (!wake_share_exclusive && waiter.lwWaitMode === BUFFER_LOCK_SHARE_EXCLUSIVE) {
      continue;
    }
    proclist_delete_offset(buf_hdr.lock_waiters, iter.cur, 364 /* lwWaitLink */);
    proclist_push_tail_offset(wakeup, iter.cur, 364 /* lwWaitLink */);
    // Prevent additional wakeups until retryer gets to run. Backends that
    // are just waiting for the lock to become free don't retry
    // automatically.
    new_wake_in_progress = true;
    // Signal that the process isn't on the wait list anymore. This allows
    // BufferLockDequeueSelf() to remove itself from the waitlist with a
    // proclist_delete(), rather than having to check if it has been
    // removed from the list.
    waiter.lwWaiting = LW_WS_PENDING_WAKEUP;
    // Don't wakeup further waiters after waking a conflicting waiter.
    if (waiter.lwWaitMode === BUFFER_LOCK_SHARE) {
      // Share locks conflict with exclusive locks.
      wake_exclusive = false;
    } else if (waiter.lwWaitMode === BUFFER_LOCK_SHARE_EXCLUSIVE) {
      // Share-exclusive locks conflict with share-exclusive and
      // exclusive locks.
      wake_exclusive = false;
      wake_share_exclusive = false;
    } else if (waiter.lwWaitMode === BUFFER_LOCK_EXCLUSIVE) {
      // Exclusive locks conflict with all other locks, there's no point
      // in waking up anybody else.
      break;
    }
  }
  {
    // unset required flags, and release lock, in one fell swoop
    const old_state = [0n];
    let desired_state: bigint = 0n;
    old_state[0] = pg_atomic_read_u64(buf_hdr.state);
    while (true) {
      desired_state = old_state[0];
      // compute desired flags
      if (new_wake_in_progress) {
        desired_state = desired_state | 8589934592n;
      } else {
        desired_state = desired_state & 18446744065119617023n;
      }
      if (proclist_is_empty(buf_hdr.lock_waiters)) {
        desired_state = desired_state & 18446744069414584319n;
      }
      desired_state = desired_state & 18446744073705357311n; // release lock
      if (pg_atomic_compare_exchange_u64(buf_hdr.state, old_state, desired_state)) {
        break;
      }
    }
  }
  // Awaken any waiters I removed from the queue.
  for (iter.cur = wakeup.head, iter.next = iter.cur === -1 ? -1 : proclist_node_get(iter.cur, 364 /* lwWaitLink */).next; iter.cur !== -1; iter.cur = iter.next, iter.next = iter.cur === -1 ? -1 : proclist_node_get(iter.cur, 364 /* lwWaitLink */).next) {
    const waiter: PGPROC = PGPROC.at(ProcGlobal.allProcs, iter.cur);
    proclist_delete_offset(wakeup, iter.cur, 364 /* lwWaitLink */);
    // Guarantee that lwWaiting being unset only becomes visible once the
    // unlink from the link has completed. Otherwise the target backend
    // could be woken up for other reason and enqueue for a new lock - if
    // that happens before the list unlink happens, the list would end up
    // being corrupted.
    //
    // The barrier pairs with the LockBufHdr() when enqueuing for another
    // lock.
    pg_write_barrier();
    waiter.lwWaiting = LW_WS_NOT_WAITING;
    PGSemaphoreUnlock(waiter.sem);
  }
}

/**
 * Compute subtraction from buffer state for a release of a held lock in
 * `mode`.
 *
 * This is separated from BufferLockUnlock() as we want to combine the lock
 * release with other atomic operations when possible, leading to the lock
 * release being done in multiple places, each needing to compute what to
 * subtract from the lock state.
 */
export function BufferLockReleaseSub(mode: BufferLockMode): bigint {
  // Turns out that a switch() leads gcc to generate sufficiently worse code
  // for this to show up in profiles...
  if (mode === BUFFER_LOCK_EXCLUSIVE) {
    return 9007199254740992n;
  } else if (mode === BUFFER_LOCK_SHARE_EXCLUSIVE) {
    return 4503599627370496n;
  } else {
    return 17179869184n;
  }
  return 0n; // keep compiler quiet
}

/**
 * Handle work that needs to be done after releasing a lock that was held in
 * `mode`, where `lockstate` is the result of the atomic operation modifying
 * the state variable.
 *
 * This is separated from BufferLockUnlock() as we want to combine the lock
 * release with other atomic operations when possible, leading to the lock
 * release being done in multiple places.
 */
export function BufferLockProcessRelease(buf_hdr: BufferDesc, mode: BufferLockMode, lockstate: bigint): void {
  let check_waiters: boolean = false;
  let wake_exclusive: boolean = false;
  // nobody else can have that kind of lock
  // If we're still waiting for backends to get scheduled, don't wake them
  // up again. Otherwise check if we need to look through the waitqueue to
  // wake other backends.
  if ((lockstate & 4294967296n) !== 0n && !(lockstate & 8589934592n)) {
    if ((lockstate & BM_LOCK_MASK) === 0n) {
      // We released a lock and the lock was, in that moment, free. We
      // therefore can wake waiters for any kind of lock.
      check_waiters = true;
      wake_exclusive = true;
    } else if (mode === BUFFER_LOCK_SHARE_EXCLUSIVE) {
      // We released the lock, but another backend still holds a lock.
      // We can't have released an exclusive lock, as there couldn't
      // have been other lock holders. If we released a share lock, no
      // waiters need to be woken up, as there must be other share
      // lockers. However, if we held a share-exclusive lock, another
      // backend now could acquire a share-exclusive lock.
      check_waiters = true;
      wake_exclusive = false;
    }
  }
  // As waking up waiters requires the spinlock to be acquired, only do so
  // if necessary.
  if (check_waiters) {
    BufferLockWakeup(buf_hdr, wake_exclusive);
  }
}

/**
 * BufferLockHeldByMeInMode - test whether my process holds the content lock
 * in the specified mode
 *
 * This is meant as debug support only.
 */
export function BufferLockHeldByMeInMode(buf_hdr: BufferDesc, mode: BufferLockMode): boolean {
  const entry: PrivateRefCountEntry = GetPrivateRefCountEntry(BufferDescriptorGetBuffer(buf_hdr), false);
  if (entry === null) {
    return false;
  } else {
    return entry.data.lockmode === mode;
  }
}

/**
 * BufferLockHeldByMe - test whether my process holds the content lock in any
 * mode
 *
 * This is meant as debug support only.
 */
export function BufferLockHeldByMe(buf_hdr: BufferDesc): boolean {
  const entry: PrivateRefCountEntry = GetPrivateRefCountEntry(BufferDescriptorGetBuffer(buf_hdr), false);
  if (entry === null) {
    return false;
  } else {
    return entry.data.lockmode !== BUFFER_LOCK_UNLOCK;
  }
}

/** Release the content lock for the buffer. */
export function UnlockBuffer(buffer: Buffer): void {
  let buf_hdr: BufferDesc = null;
  if (buffer < 0) {
    return; // local buffers need no lock
  }
  buf_hdr = GetBufferDescriptor(buffer - 1 >>> 0);
  BufferLockUnlock(buffer, buf_hdr);
}

/** Acquire the content_lock for the buffer. */
export function LockBufferInternal(buffer: Buffer, mode: BufferLockMode): void {
  let buf_hdr: BufferDesc = null;
  // We can't wait if we haven't got a PGPROC.  This should only occur
  // during bootstrap or shared memory initialization.  Put an Assert here
  // to catch unsafe coding practices.
  // handled in LockBuffer() wrapper
  if (buffer < 0) {
    return; // local buffers need no lock
  }
  buf_hdr = GetBufferDescriptor(buffer - 1 >>> 0);
  // Test the most frequent lock modes first. While a switch (mode) would be
  // nice, at least gcc generates considerably worse code for it.
  //
  // Call BufferLockAcquire() with a constant argument for mode, to generate
  // more efficient code for the different lock modes.
  if (mode === BUFFER_LOCK_SHARE) {
    BufferLockAcquire(buffer, buf_hdr, BUFFER_LOCK_SHARE);
  } else if (mode === BUFFER_LOCK_EXCLUSIVE) {
    BufferLockAcquire(buffer, buf_hdr, BUFFER_LOCK_EXCLUSIVE);
  } else if (mode === BUFFER_LOCK_SHARE_EXCLUSIVE) {
    BufferLockAcquire(buffer, buf_hdr, BUFFER_LOCK_SHARE_EXCLUSIVE);
  } else {
    throw elog(21, $c, 6637, 'LockBufferInternal')("unrecognized buffer lock mode: %d", mode);
  }
}

/**
 * Acquire the content_lock for the buffer, but only if we don't have to wait.
 *
 * This assumes the caller wants BUFFER_LOCK_EXCLUSIVE mode.
 */
export function ConditionalLockBuffer(buffer: Buffer): boolean {
  let buf: BufferDesc = null;
  if (buffer < 0) {
    return true; // act as though we got it
  }
  buf = GetBufferDescriptor(buffer - 1 >>> 0);
  return BufferLockConditional(buffer, buf, BUFFER_LOCK_EXCLUSIVE);
}

/**
 * Verify that this backend is pinning the buffer exactly once.
 *
 * NOTE: Like in BufferIsPinned(), what we check here is that *this* backend
 * holds a pin on the buffer.  We do not care whether some other backend does.
 */
export function CheckBufferIsPinnedOnce(buffer: Buffer): void {
  if (buffer < 0) {
    if (LocalRefCount[-buffer - 1] !== 1) {
      throw elog(21, $c, 6671, 'CheckBufferIsPinnedOnce')("incorrect local pin count: %d", LocalRefCount[-buffer - 1]);
    }
  } else {
    if (GetPrivateRefCount(buffer) !== 1) {
      throw elog(21, $c, 6677, 'CheckBufferIsPinnedOnce')("incorrect local pin count: %d", GetPrivateRefCount(buffer));
    }
  }
}

/**
 * LockBufferForCleanup - lock a buffer in preparation for deleting items
 *
 * Items may be deleted from a disk page only when the caller (a) holds an
 * exclusive lock on the buffer and (b) has observed that no other backend
 * holds a pin on the buffer.  If there is a pin, then the other backend
 * might have a pointer into the buffer (for example, a heapscan reference
 * to an item --- see README for more details).  It's OK if a pin is added
 * after the cleanup starts, however; the newly-arrived backend will be
 * unable to look at the page until we release the exclusive lock.
 *
 * To implement this protocol, a would-be deleter must pin the buffer and
 * then call LockBufferForCleanup().  LockBufferForCleanup() is similar to
 * LockBuffer(buffer, BUFFER_LOCK_EXCLUSIVE), except that it loops until
 * it has successfully observed pin count = 1.
 */
export function LockBufferForCleanup(buffer: Buffer): void {
  let bufHdr: BufferDesc = null;
  let waitStart: TimestampTz = 0n;
  let waiting: boolean = false;
  let logged_recovery_conflict: boolean = false;
  cleanup_lock_acquired: {
    waitStart = 0n;
    waiting = false;
    logged_recovery_conflict = false;
    CheckBufferIsPinnedOnce(buffer);
    // We do not yet need to be worried about in-progress AIOs holding a pin,
    // as we, so far, only support doing reads via AIO and this function can
    // only be called once the buffer is valid (i.e. no read can be in
    // flight).
    // Nobody else to wait for
    if (buffer < 0) {
      return;
    }
    bufHdr = GetBufferDescriptor(buffer - 1 >>> 0);
    for (;;) {
      let buf_state: bigint = 0n;
      let unset_bits: bigint = 0n;
      // Try to acquire lock
      LockBuffer(buffer, BUFFER_LOCK_EXCLUSIVE);
      buf_state = LockBufHdr(bufHdr);
      if (Number(BigInt.asUintN(32, buf_state & 262143n)) === 1) {
        // Successfully acquired exclusive lock with pincount 1
        UnlockBufHdr(bufHdr);
        break cleanup_lock_acquired;
      }
      // Failed, so mark myself as waiting for pincount 1
      if (buf_state & 536870912n) {
        UnlockBufHdr(bufHdr);
        LockBuffer(buffer, BUFFER_LOCK_UNLOCK);
        throw elog(21, $c, 6745, 'LockBufferForCleanup')("multiple backends attempting to wait for pincount 1");
      }
      bufHdr.wait_backend_pgprocno = MyProcNumber;
      PinCountWaitBuf = bufHdr;
      // Publish BM_PIN_COUNT_WAITER while retaining the buffer header lock.
      // The shared refcount can be decremented while BM_LOCKED is set, so
      // use an atomic operation that preserves concurrent refcount changes.
      pg_atomic_fetch_or_u64(bufHdr.state, 536870912n);
      // Recheck the refcount after publishing the waiter flag, while shared
      // refcount increments are still prevented by BM_LOCKED.  If only our
      // pin remains, the cleanup-lock condition has already been satisfied,
      // so remove the waiter state and return without sleeping.
      buf_state = pg_atomic_read_u64(bufHdr.state);
      if (Number(BigInt.asUintN(32, buf_state & 262143n)) === 1) {
        UnlockBufHdrExt(bufHdr, buf_state, 0n, 536870912n, 0);
        PinCountWaitBuf = null;
        break cleanup_lock_acquired;
      }
      UnlockBufHdr(bufHdr);
      LockBuffer(buffer, BUFFER_LOCK_UNLOCK);
      // Wait to be signaled by UnpinBuffer()
      if (standbyState >= STANDBY_SNAPSHOT_PENDING) {
        if (!waiting) {
          // adjust the process title to indicate that it's waiting
          set_ps_display_suffix($("waiting"));
          waiting = true;
        }
        // Emit the log message if the startup process is waiting longer
        // than deadlock_timeout for recovery conflict on buffer pin.
        //
        // Skip this if first time through because the startup process has
        // not started waiting yet in this case. So, the wait start
        // timestamp is set after this logic.
        if (waitStart !== 0n && !logged_recovery_conflict) {
          const now: TimestampTz = GetCurrentTimestamp();
          if (TimestampDifferenceExceeds(waitStart, now, DeadlockTimeout)) {
            LogRecoveryConflict(RECOVERY_CONFLICT_BUFFERPIN, waitStart, now, null, true);
            logged_recovery_conflict = true;
          }
        }
        // Set the wait start timestamp if logging is enabled and first
        // time through.
        if (log_recovery_conflict_waits && waitStart === 0n) {
          waitStart = GetCurrentTimestamp();
        }
        // Publish the bufid that Startup process waits on
        SetStartupBufferPinWaitBufId(buffer - 1);
        // Set alarm and then wait to be signaled by UnpinBuffer()
        ResolveRecoveryConflictWithBufferPin();
        // Reset the published bufid
        SetStartupBufferPinWaitBufId(-1);
      } else {
        ProcWaitForSignal(WAIT_EVENT_BUFFER_CLEANUP);
      }
      // Remove flag marking us as waiter. Normally this will not be set
      // anymore, but ProcWaitForSignal() can return for other signals as
      // well.  We take care to only reset the flag if we're the waiter, as
      // theoretically another backend could have started waiting. That's
      // impossible with the current usages due to table level locking, but
      // better be safe.
      buf_state = LockBufHdr(bufHdr);
      if ((buf_state & 536870912n) !== 0n && bufHdr.wait_backend_pgprocno === MyProcNumber) {
        unset_bits = unset_bits | 536870912n;
      }
      UnlockBufHdrExt(bufHdr, buf_state, 0n, unset_bits, 0);
      PinCountWaitBuf = null;
      // Loop back and try again
    }
  }
  // Emit the log message if recovery conflict on buffer pin was resolved
  // but the startup process waited longer than deadlock_timeout for it.
  if (logged_recovery_conflict) {
    LogRecoveryConflict(RECOVERY_CONFLICT_BUFFERPIN, waitStart, GetCurrentTimestamp(), null, false);
  }
  if (waiting) {
    // reset ps display to remove the suffix if we added one
    set_ps_display_remove_suffix();
    waiting = false;
  }
  return;
}

/**
 * Check called from ProcessRecoveryConflictInterrupts() when Startup process
 * requests cancellation of all pin holders that are blocking it.
 */
export function HoldingBufferPinThatDelaysRecovery(): boolean {
  const bufid: number = GetStartupBufferPinWaitBufId();
  // If we get woken slowly then it's possible that the Startup process was
  // already woken by other backends before we got here. Also possible that
  // we get here by multiple interrupts or interrupts at inappropriate
  // times, so make sure we do nothing if the bufid is not set.
  if (bufid < 0) {
    return false;
  }
  if (GetPrivateRefCount(bufid + 1) > 0) {
    return true;
  }
  return false;
}

/**
 * ConditionalLockBufferForCleanup - as above, but don't wait to get the lock
 *
 * We won't loop, but just check once to see if the pin count is OK.  If
 * not, return false with no lock held.
 */
export function ConditionalLockBufferForCleanup(buffer: Buffer): boolean {
  let bufHdr: BufferDesc = null;
  let buf_state: bigint = 0n;
  let refcount: bigint = 0n;
  // see AIO related comment in LockBufferForCleanup()
  if (buffer < 0) {
    refcount = BigInt.asUintN(64, BigInt(LocalRefCount[-buffer - 1]));
    // There should be exactly one pin
    if (refcount !== 1n) {
      return false;
    }
    // Nobody else to wait for
    return true;
  }
  // There should be exactly one local pin
  refcount = BigInt.asUintN(64, BigInt(GetPrivateRefCount(buffer)));
  if (refcount !== 1n) {
    return false;
  }
  // Try to acquire lock
  if (!ConditionalLockBuffer(buffer)) {
    return false;
  }
  bufHdr = GetBufferDescriptor(buffer - 1 >>> 0);
  buf_state = LockBufHdr(bufHdr);
  refcount = BigInt(Number(BigInt.asUintN(32, buf_state & 262143n)));
  if (refcount === 1n) {
    // Successfully acquired exclusive lock with pincount 1
    UnlockBufHdr(bufHdr);
    return true;
  }
  // Failed, so release the lock
  UnlockBufHdr(bufHdr);
  LockBuffer(buffer, BUFFER_LOCK_UNLOCK);
  return false;
}

/**
 * IsBufferCleanupOK - as above, but we already have the lock
 *
 * Check whether it's OK to perform cleanup on a buffer we've already
 * locked.  If we observe that the pin count is 1, our exclusive lock
 * happens to be a cleanup lock, and we can proceed with anything that
 * would have been allowable had we sought a cleanup lock originally.
 */
export function IsBufferCleanupOK(buffer: Buffer): boolean {
  let bufHdr: BufferDesc = null;
  let buf_state: bigint = 0n;
  // see AIO related comment in LockBufferForCleanup()
  if (buffer < 0) {
    // There should be exactly one pin
    if (LocalRefCount[-buffer - 1] !== 1) {
      return false;
    }
    // Nobody else to wait for
    return true;
  }
  // There should be exactly one local pin
  if (GetPrivateRefCount(buffer) !== 1) {
    return false;
  }
  bufHdr = GetBufferDescriptor(buffer - 1 >>> 0);
  // caller must hold exclusive lock on buffer
  buf_state = LockBufHdr(bufHdr);
  if (Number(BigInt.asUintN(32, buf_state & 262143n)) === 1) {
    // pincount is OK.
    UnlockBufHdr(bufHdr);
    return true;
  }
  UnlockBufHdr(bufHdr);
  return false;
}

/**
 * Helper for BufferBeginSetHintBits() and BufferSetHintBits16().
 *
 * This checks if the current lock mode already suffices to allow hint bits
 * being set and, if not, whether the current lock can be upgraded.
 *
 * Updates *lockstate when returning true.
 */
export function SharedBufferBeginSetHintBits(buffer: Buffer, buf_hdr: BufferDesc, lockstate: Arr<bigint>): boolean {
  const old_state = [0n];
  let ref: PrivateRefCountEntry = null;
  let mode: BufferLockMode = 0;
  ref = GetPrivateRefCountEntry(buffer, true);
  if (ref === null) {
    throw elog(21, $c, 7015, 'SharedBufferBeginSetHintBits')("buffer is not pinned");
  }
  mode = ref.data.lockmode;
  if (mode === BUFFER_LOCK_UNLOCK) {
    throw elog(21, $c, 7019, 'SharedBufferBeginSetHintBits')("buffer is not locked");
  }
  // we're done if we are already holding a sufficient lock level
  if (mode === BUFFER_LOCK_EXCLUSIVE || mode === BUFFER_LOCK_SHARE_EXCLUSIVE) {
    lockstate[0] = pg_atomic_read_u64(buf_hdr.state);
    return true;
  }
  // We are only holding a share lock right now, try to upgrade it to
  // SHARE_EXCLUSIVE.
  old_state[0] = pg_atomic_read_u64(buf_hdr.state);
  while (true) {
    let desired_state: bigint = 0n;
    desired_state = old_state[0];
    // Can't upgrade if somebody else holds the lock in exclusive or
    // share-exclusive mode.
    if ((old_state[0] & 13510798882111488n) !== 0n) {
      return false;
    }
    // currently held lock state
    desired_state = BigInt.asUintN(64, desired_state - 17179869184n);
    // new lock level
    desired_state = BigInt.asUintN(64, desired_state + 4503599627370496n);
    if (pg_atomic_compare_exchange_u64(buf_hdr.state, old_state, desired_state)) {
      ref.data.lockmode = BUFFER_LOCK_SHARE_EXCLUSIVE;
      lockstate[0] = desired_state;
      return true;
    }
  }
}

/**
 * Try to acquire the right to set hint bits on the buffer.
 *
 * To be allowed to set hint bits, this backend needs to hold either a
 * share-exclusive or an exclusive lock. In case this backend only holds a
 * share lock, this function will try to upgrade the lock to
 * share-exclusive. The caller is only allowed to set hint bits if true is
 * returned.
 *
 * Once BufferBeginSetHintBits() has returned true, hint bits may be set
 * without further calls to BufferBeginSetHintBits(), until the buffer is
 * unlocked.
 *
 *
 * Requiring a share-exclusive lock to set hint bits prevents setting hint
 * bits on buffers that are currently being written out, which could corrupt
 * the checksum on the page. Flushing buffers also requires a share-exclusive
 * lock.
 *
 * Due to a lock >= share-exclusive being required to set hint bits, only one
 * backend can set hint bits at a time. Allowing multiple backends to set hint
 * bits would require more complicated locking: For setting hint bits we'd
 * need to store the count of backends currently setting hint bits, for I/O we
 * would need another lock-level conflicting with the hint-setting
 * lock-level. Given that the share-exclusive lock for setting hint bits is
 * only held for a short time, that backends often would just set the same
 * hint bits and that the cost of occasionally not setting hint bits in hotly
 * accessed pages is fairly low, this seems like an acceptable tradeoff.
 */
export function BufferBeginSetHintBits(buffer: Buffer): boolean {
  let buf_hdr: BufferDesc = null;
  const lockstate = [0n];
  if (buffer < 0) {
    // NB: Will need to check if there is a write in progress, once it is
    // possible for writes to be done asynchronously.
    return true;
  }
  buf_hdr = GetBufferDescriptor(buffer - 1 >>> 0);
  return SharedBufferBeginSetHintBits(buffer, buf_hdr, lockstate);
}

/**
 * End a phase of setting hint bits on this buffer, started with
 * BufferBeginSetHintBits().
 *
 * This would strictly speaking not be required (i.e. the caller could do
 * MarkBufferDirtyHint() if so desired), but allows us to perform some sanity
 * checks.
 */
export function BufferFinishSetHintBits(buffer: Buffer, mark_dirty: boolean, buffer_std: boolean): void {
  if (!(buffer < 0)) {
  }
  if (mark_dirty) {
    MarkBufferDirtyHint(buffer, buffer_std);
  }
}

/**
 * Try to set hint bits on a single 16bit value in a buffer.
 *
 * If hint bits are allowed to be set, set *ptr = val, try to mark the buffer
 * dirty and return true. Otherwise false is returned.
 *
 * *ptr needs to be a pointer to memory within the buffer.
 *
 * This is a bit faster than BufferBeginSetHintBits() /
 * BufferFinishSetHintBits() when setting hints once in a buffer, but slower
 * than the former when setting hint bits multiple times in the same buffer.
 */
export function BufferSetHintBits16(ptr: Arr<number>, val: number, buffer: Buffer): boolean {
  let buf_hdr: BufferDesc = null;
  const lockstate = [0n];
  if (buffer < 0) {
    ptr[0] = val;
    MarkLocalBufferDirty(buffer);
    return true;
  }
  buf_hdr = GetBufferDescriptor(buffer - 1 >>> 0);
  if (SharedBufferBeginSetHintBits(buffer, buf_hdr, lockstate)) {
    ptr[0] = val;
    MarkSharedBufferDirtyHint(buffer, buf_hdr, lockstate[0], true);
    return true;
  }
  return false;
}

// Functions for buffer I/O handling
//
// Also note that these are used only for shared buffers, not local ones.

/** WaitIO -- Block until the IO_IN_PROGRESS flag on 'buf' is cleared. */
export function WaitIO(buf: BufferDesc): void {
  const cv: ConditionVariable = BufferDescriptorGetIOCV(buf);
  // Should never end up here with unsubmitted IO, as no AIO unaware code
  // may be used while in batch mode and AIO aware code needs to have
  // submitted all staged IO to avoid deadlocks & slowness.
  ConditionVariablePrepareToSleep(cv);
  for (;;) {
    let buf_state: bigint = 0n;
    // It may not be necessary to acquire the spinlock to check the flag
    // here, but since this test is essential for correctness, we'd better
    // play it safe.
    buf_state = LockBufHdr(buf);
    let iow = PgAioWaitRef.alloc();
    // Copy the wait reference while holding the spinlock. This protects
    // against a concurrent TerminateBufferIO() in another backend from
    // clearing the wref while it's being read.
    setPlain(iow, buf.io_wref, 12);
    UnlockBufHdr(buf);
    // no IO in progress, we don't need to wait
    if (!(buf_state & 67108864n)) {
      break;
    }
    // The buffer has asynchronous IO in progress, wait for it to
    // complete.
    if (pgaio_wref_valid(iow)) {
      pgaio_wref_wait(iow);
      // The AIO subsystem internally uses condition variables and thus
      // might remove this backend from the BufferDesc's CV. While that
      // wouldn't cause a correctness issue (the first CV sleep just
      // immediately returns if not already registered), it seems worth
      // avoiding unnecessary loop iterations, given that we take care
      // to do so at the start of the function.
      ConditionVariablePrepareToSleep(cv);
      continue;
    }
    // wait on BufferDesc->cv, e.g. for concurrent synchronous IO
    ConditionVariableSleep(cv, WAIT_EVENT_BUFFER_IO);
  }
  ConditionVariableCancelSleep();
}

/**
 * StartSharedBufferIO: begin I/O on this buffer
 * (Assumptions)
 * The buffer is Pinned
 *
 * In several scenarios the buffer may already be undergoing I/O in this or
 * another backend. How to best handle that depends on the caller's
 * situation. It might be appropriate to wait synchronously (e.g., because the
 * buffer is about to be invalidated); wait asynchronously, using the buffer's
 * IO wait reference (e.g., because the caller is doing readahead and doesn't
 * need the buffer to be ready immediately); or to not wait at all (e.g.,
 * because the caller is trying to combine IO for this buffer with another
 * buffer).
 *
 * How and whether to wait is controlled by the wait and io_wref
 * parameters. In detail:
 *
 * - If the caller passes a non-NULL io_wref and the buffer has an I/O wait
 *   reference, the *io_wref is set to the buffer's io_wref and
 *   BUFFER_IO_IN_PROGRESS is returned. This is done regardless of the wait
 *   parameter.
 *
 * - If the caller passes a NULL io_wref (i.e. the caller does not want to
 *   asynchronously wait for the completion of the IO), wait = false and the
 *   buffer is undergoing IO, BUFFER_IO_IN_PROGRESS is returned.
 *
 * - If wait = true and either the buffer does not have a wait reference,
 *   or the caller passes io_wref = NULL, WaitIO() is used to wait for the IO
 *   to complete.  To avoid the potential of deadlocks and unnecessary delays,
 *   all staged I/O is submitted before waiting.
 *
 * Input operations are only attempted on buffers that are not BM_VALID, and
 * output operations only on buffers that are BM_VALID and BM_DIRTY, so we can
 * always tell if the work is already done.  If no I/O is necessary,
 * BUFFER_IO_ALREADY_DONE is returned.
 *
 * If we successfully marked the buffer as BM_IO_IN_PROGRESS,
 * BUFFER_IO_READY_FOR_IO is returned.
 */
export function StartSharedBufferIO(buf: BufferDesc, forInput: boolean, wait: boolean, io_wref: PgAioWaitRef): StartBufferIOResult {
  let buf_state: bigint = 0n;
  ResourceOwnerEnlarge(CurrentResourceOwner);
  for (;;) {
    buf_state = LockBufHdr(buf);
    if (!(buf_state & 67108864n)) {
      break;
    }
    // Join the existing IO
    if (io_wref !== null && pgaio_wref_valid(buf.io_wref)) {
      setPlain(io_wref, buf.io_wref, 12);
      UnlockBufHdr(buf);
      return BUFFER_IO_IN_PROGRESS;
    } else if (!wait) {
      UnlockBufHdr(buf);
      return BUFFER_IO_IN_PROGRESS;
    } else {
      // With wait = true, we always have to wait if the caller has
      // passed io_wref = NULL.
      //
      // Even with io_wref != NULL, we have to wait if the buffer's wait
      // ref is not valid but the IO is in progress, someone else
      // started IO but hasn't set the wait ref yet. We have no choice
      // but to wait until the IO completes.
      UnlockBufHdr(buf);
      // If this backend currently has staged IO, submit it before
      // waiting for in-progress IO, to avoid potential deadlocks and
      // unnecessary delays.
      pgaio_submit_staged();
      WaitIO(buf);
    }
  }
  // Once we get here, there is definitely no I/O active on this buffer
  // Check if someone else already did the I/O
  if (forInput ? buf_state & 16777216n : BigInt(!(buf_state & 8388608n))) {
    UnlockBufHdr(buf);
    return BUFFER_IO_ALREADY_DONE;
  }
  // No IO in progress and not already done; we will start IO. It's possible
  // that the IO was in progress but we're not done, because the IO errored
  // out. We'll do the IO ourselves.
  UnlockBufHdrExt(buf, buf_state, 67108864n, 0n, 0);
  ResourceOwnerRememberBufferIO(CurrentResourceOwner, BufferDescriptorGetBuffer(buf));
  return BUFFER_IO_READY_FOR_IO;
}

/**
 * Wrapper around StartSharedBufferIO / StartLocalBufferIO. Only to be used
 * when the caller doesn't otherwise need to care about local vs shared. See
 * StartSharedBufferIO() for details.
 */
export function StartBufferIO(buffer: Buffer, forInput: boolean, wait: boolean, io_wref: PgAioWaitRef): StartBufferIOResult {
  let buf_hdr: BufferDesc = null;
  if (buffer < 0) {
    buf_hdr = GetLocalBufferDescriptor(-buffer - 1 >>> 0);
    return StartLocalBufferIO(buf_hdr, forInput, wait, io_wref);
  } else {
    buf_hdr = GetBufferDescriptor(buffer - 1 >>> 0);
    return StartSharedBufferIO(buf_hdr, forInput, wait, io_wref);
  }
}

/**
 * TerminateBufferIO: release a buffer we were doing I/O on
 * (Assumptions)
 * My process is executing IO for the buffer
 * BM_IO_IN_PROGRESS bit is set for the buffer
 * The buffer is Pinned
 *
 * If clear_dirty is true, we clear the buffer's BM_DIRTY flag.  This is
 * appropriate when terminating a successful write.
 *
 * set_flag_bits gets ORed into the buffer's flags.  It must include
 * BM_IO_ERROR in a failure case.  For successful completion it could
 * be 0, or BM_VALID if we just finished reading in the page.
 *
 * If forget_owner is true, we release the buffer I/O from the current
 * resource owner. (forget_owner=false is used when the resource owner itself
 * is being released)
 */
export function TerminateBufferIO(buf: BufferDesc, clear_dirty: boolean, set_flag_bits: bigint, forget_owner: boolean, release_aio: boolean): void {
  let buf_state: bigint = 0n;
  let unset_flag_bits: bigint = 0n;
  let refcount_change: number = 0;
  buf_state = LockBufHdr(buf);
  unset_flag_bits = unset_flag_bits | 67108864n;
  // Clear earlier errors, if this IO failed, it'll be marked again
  unset_flag_bits = unset_flag_bits | 134217728n;
  if (clear_dirty) {
    unset_flag_bits = unset_flag_bits | 1082130432n;
  }
  if (release_aio) {
    // release ownership by the AIO subsystem
    refcount_change = -1;
    pgaio_wref_clear(buf.io_wref);
  }
  buf_state = UnlockBufHdrExt(buf, buf_state, set_flag_bits, unset_flag_bits, refcount_change);
  if (forget_owner) {
    ResourceOwnerForgetBufferIO(CurrentResourceOwner, BufferDescriptorGetBuffer(buf));
  }
  ConditionVariableBroadcast(BufferDescriptorGetIOCV(buf));
  // Support LockBufferForCleanup()
  //
  // We may have just released the last pin other than the waiter's. In most
  // cases, this backend holds another pin on the buffer. But, if, for
  // example, this backend is completing an IO issued by another backend, it
  // may be time to wake the waiter.
  if (release_aio && (buf_state & 536870912n) !== 0n) {
    WakePinCountWaiter(buf);
  }
}

/**
 * AbortBufferIO: Clean up active buffer I/O after an error.
 *
 * All LWLocks & content locks we might have held have been released, but we
 * haven't yet released buffer pins, so the buffer is still pinned.
 *
 * If I/O was in progress, we always set BM_IO_ERROR, even though it's
 * possible the error condition wasn't related to the I/O.
 *
 *  Note: this does not remove the buffer I/O from the resource owner.
 *  That's correct when we're releasing the whole resource owner, but
 *  beware if you use this in other contexts.
 */
export function AbortBufferIO(buffer: Buffer): void {
  const buf_hdr: BufferDesc = GetBufferDescriptor(buffer - 1 >>> 0);
  let buf_state: bigint = 0n;
  buf_state = LockBufHdr(buf_hdr);
  if (!(buf_state & 16777216n)) {
    UnlockBufHdr(buf_hdr);
  } else {
    UnlockBufHdr(buf_hdr);
    // Issue notice if this is not the first failure...
    if (buf_state & 134217728n) {
      // Buffer is pinned, so we can read tag without spinlock
      ereport(19, $c, 7497, 'AbortBufferIO')?.(errcode(786949), errmsg("could not write block %u of %s", buf_hdr.$m.getU32(buf_hdr.$o + 16 /* tag.blockNum */), GetRelationPath(BufTagGetRelFileLocator(buf_hdr).dbOid, BufTagGetRelFileLocator(buf_hdr).spcOid, BufTagGetRelFileLocator(buf_hdr).relNumber, -1, BufTagGetForkNum(buf_hdr)).str), errdetail("Multiple failures --- write error might be permanent."));
    }
  }
  TerminateBufferIO(buf_hdr, false, 134217728n, false, false);
}

/** Error context callback for errors occurring during shared buffer writes. */
export function shared_buffer_write_error_callback(arg: any): void {
  const bufHdr: BufferDesc = BufferDesc.of(arg);
  // Buffer is pinned, so we can read the tag without locking the spinlock
  if (bufHdr !== null) {
    errcontext_msg("writing block %u of relation \"%s\"", bufHdr.$m.getU32(bufHdr.$o + 16 /* tag.blockNum */), GetRelationPath(BufTagGetRelFileLocator(bufHdr).dbOid, BufTagGetRelFileLocator(bufHdr).spcOid, BufTagGetRelFileLocator(bufHdr).relNumber, -1, BufTagGetForkNum(bufHdr)).str);
  }
}

/** Error context callback for errors occurring during local buffer writes. */
export function local_buffer_write_error_callback(arg: any): void {
  const bufHdr: BufferDesc = BufferDesc.of(arg);
  if (bufHdr !== null) {
    errcontext_msg("writing block %u of relation \"%s\"", bufHdr.$m.getU32(bufHdr.$o + 16 /* tag.blockNum */), GetRelationPath(BufTagGetRelFileLocator(bufHdr).dbOid, BufTagGetRelFileLocator(bufHdr).spcOid, BufTagGetRelFileLocator(bufHdr).relNumber, MyProcNumber, BufTagGetForkNum(bufHdr)).str);
  }
}

/** RelFileLocator qsort/bsearch comparator; see RelFileLocatorEquals. */
export function rlocator_comparator(p1: any, p2: any): number {
  const n1 = setPlain(RelFileLocator.alloc(), RelFileLocator.of(p1), 12);
  const n2 = setPlain(RelFileLocator.alloc(), RelFileLocator.of(p2), 12);
  if (n1.relNumber < n2.relNumber) {
    return -1;
  } else if (n1.relNumber > n2.relNumber) {
    return 1;
  }
  if (n1.dbOid < n2.dbOid) {
    return -1;
  } else if (n1.dbOid > n2.dbOid) {
    return 1;
  }
  if (n1.spcOid < n2.spcOid) {
    return -1;
  } else if (n1.spcOid > n2.spcOid) {
    return 1;
  } else {
    return 0;
  }
}

/** Lock buffer header - set BM_LOCKED in buffer state. */
export function LockBufHdr(desc: BufferDesc): bigint {
  const s = desc.$m.i32, at = (desc.$o + 24) / 4;
  // Always try once to acquire the lock directly, without setting up
  // the spin-delay infrastructure. The work necessary for that shows up
  // in profiles and is rarely necessary.
  while ((Atomics.or(s, at, BM_LOCKED) & BM_LOCKED) !== 0) {
    const delayStatus = new SpinDelayStatus();
    init_spin_delay(delayStatus);
    while ((Atomics.load(s, at) & BM_LOCKED) !== 0) {
      perform_spin_delay(delayStatus);
    }
    finish_spin_delay(delayStatus);
  }
  return pg_atomic_read_u64(desc.state);
}

/**
 * Wait until the BM_LOCKED flag isn't set anymore and return the buffer's
 * state at that point.
 *
 * Obviously the buffer could be locked by the time the value is returned, so
 * this is primarily useful in CAS style loops.
 */
export function WaitBufHdrUnlocked(buf: BufferDesc): bigint {
  let buf_state: bigint = 0n;
  const delayStatus = new SpinDelayStatus();
  init_spin_delay(delayStatus);
  buf_state = pg_atomic_read_u64(buf.state);
  while (buf_state & 4194304n) {
    perform_spin_delay(delayStatus);
    buf_state = pg_atomic_read_u64(buf.state);
  }
  finish_spin_delay(delayStatus);
  return buf_state;
}

/** BufferTag comparator. */
export function buffertag_comparator(ba: BufferTag, bb: BufferTag): number {
  let ret: number = 0;
  let rlocatora = RelFileLocator.alloc();
  setPlain(rlocatora, BufTagGetRelFileLocator(ba), 12);
  let rlocatorb = RelFileLocator.alloc();
  setPlain(rlocatorb, BufTagGetRelFileLocator(bb), 12);
  ret = rlocator_comparator(rlocatora, rlocatorb);
  if (ret !== 0) {
    return ret;
  }
  if ((BufTagGetForkNum(ba) | 0) < (BufTagGetForkNum(bb) | 0)) {
    return -1;
  }
  if ((BufTagGetForkNum(ba) | 0) > (BufTagGetForkNum(bb) | 0)) {
    return 1;
  }
  if (ba.blockNum < bb.blockNum) {
    return -1;
  }
  if (ba.blockNum > bb.blockNum) {
    return 1;
  }
  return 0;
}

/**
 * Comparator determining the writeout order in a checkpoint.
 *
 * It is important that tablespaces are compared first, the logic balancing
 * writes between tablespaces relies on it.
 */
export function ckpt_buforder_comparator(a: CkptSortItem, b: CkptSortItem): number {
  // compare tablespace
  if (a.tsId < b.tsId) {
    return -1;
  } else if (a.tsId > b.tsId) {
    return 1;
  }
  // compare relation
  if (a.relNumber < b.relNumber) {
    return -1;
  } else if (a.relNumber > b.relNumber) {
    return 1;
  // compare fork
  } else if ((a.forkNum | 0) < (b.forkNum | 0)) {
    return -1;
  } else if ((a.forkNum | 0) > (b.forkNum | 0)) {
    return 1;
  // compare block number
  } else if (a.blockNum < b.blockNum) {
    return -1;
  } else if (a.blockNum > b.blockNum) {
    return 1;
  }
  // equal page IDs are unlikely, but not impossible
  return 0;
}

/**
 * Comparator for a Min-Heap over the per-tablespace checkpoint completion
 * progress.
 */
export function ts_ckpt_progress_comparator(a: Datum, b: Datum, arg: any): number {
  const sa: CkptTsStatus = DatumGetPointer(a);
  const sb: CkptTsStatus = DatumGetPointer(b);
  // we want a min-heap, so return 1 for the a < b
  if (sa.progress < sb.progress) {
    return 1;
  } else if (sa.progress === sb.progress) {
    return 0;
  } else {
    return -1;
  }
}

/**
 * Initialize a writeback context, discarding potential previous state.
 *
 * *max_pending is a pointer instead of an immediate value, so the coalesce
 * limits can easily changed by the GUC mechanism, and so calling code does
 * not have to check the current configuration. A value of 0 means that no
 * writeback control will be performed.
 */
export function WritebackContextInit(context: WritebackContext, max_pending: Arr<number>): void {
  context.max_pending = max_pending;
  context.nr_pending = 0;
}

/** Add buffer to list of pending writeback requests. */
export function ScheduleBufferTagForWriteback(wb_context: WritebackContext, io_context: IOContext, tag: BufferTag): void {
  let pending: PendingWriteback = null;
  // As pg_flush_data() doesn't do anything with fsync disabled, there's no
  // point in tracking in that case.
  if ((io_direct_flags & IO_DIRECT_DATA) !== 0 || !enableFsync) {
    return;
  }
  // Add buffer to the pending writeback array, unless writeback control is
  // disabled.
  if (wb_context.max_pending[0] > 0) {
    pending = wb_context.pending_writebacks[wb_context.nr_pending++];
    setPlain(pending.tag, tag, 20);
  }
  // Perform pending flushes if the writeback limit is exceeded. This
  // includes the case where previously an item has been added, but control
  // is now disabled.
  if (wb_context.nr_pending >= wb_context.max_pending[0]) {
    IssuePendingWritebacks(wb_context, io_context);
  }
}

/**
 * Issue all pending writeback requests, previously scheduled with
 * ScheduleBufferTagForWriteback, to the OS.
 *
 * Because this is only used to improve the OSs IO scheduling we try to never
 * error out - it's just a hint.
 */
export function IssuePendingWritebacks(wb_context: WritebackContext, io_context: IOContext): void {
  let i: number = 0;
  if (wb_context.nr_pending === 0) {
    return;
  }
  // Executing the writes in-order can make them a lot faster, and allows to
  // merge writeback requests to consecutive blocks into larger writebacks.
  sort_pending_writebacks(firstOf(wb_context.pending_writebacks), wb_context.nr_pending);
  let io_start = new instr_time();
  io_start.$set(pgstat_prepare_io_time(track_io_timing));
  // Coalesce neighbouring writes, but nothing else. For that we iterate
  // through the, now sorted, array of pending flushes, and look forward to
  // find all neighbouring (or identical) writes.
  for (i = 0; i < wb_context.nr_pending; i++) {
    let cur: PendingWriteback = null;
    let next: PendingWriteback = null;
    let reln: SMgrRelationData = null;
    let ahead: number = 0;
    let nblocks: number = 1;
    cur = wb_context.pending_writebacks[i];
    let tag = BufferTag.alloc();
    setPlain(tag, cur.tag, 20);
    let currlocator = RelFileLocator.alloc();
    setPlain(currlocator, BufTagGetRelFileLocator(tag), 12);
    // Peek ahead, into following writeback requests, to see if they can
    // be combined with the current one.
    for (ahead = 0; i + ahead + 1 < wb_context.nr_pending; ahead++) {
      next = wb_context.pending_writebacks[i + ahead + 1];
      // different file, stop
      if (!(currlocator.relNumber === BufTagGetRelFileLocator(next.tag).relNumber && currlocator.dbOid === BufTagGetRelFileLocator(next.tag).dbOid && currlocator.spcOid === BufTagGetRelFileLocator(next.tag).spcOid) || (BufTagGetForkNum(cur.tag) | 0) !== (BufTagGetForkNum(next.tag) | 0)) {
        break;
      }
      // ok, block queued twice, skip
      if (cur.tag.blockNum === next.tag.blockNum) {
        continue;
      }
      // only merge consecutive writes
      if ((cur.tag.blockNum + 1) >>> 0 !== next.tag.blockNum) {
        break;
      }
      nblocks++;
      cur = next;
    }
    i += ahead;
    // and finally tell the kernel to write the data to storage
    reln = smgropen(setPlain(RelFileLocator.alloc(), currlocator, 12), -1);
    smgrwriteback(reln, BufTagGetForkNum(tag), tag.blockNum, nblocks >>> 0);
  }
  // Assume that writeback requests are only issued for buffers containing
  // blocks of permanent relations.
  pgstat_count_io_op_time(IOOBJECT_RELATION, io_context, IOOP_WRITEBACK, io_start.$clone(), wb_context.nr_pending >>> 0, 0);
  wb_context.nr_pending = 0;
}

/** ResourceOwner callbacks */
export function ResOwnerReleaseBufferIO(res: Datum): void {
  const buffer: Buffer = DatumGetInt32(res);
  AbortBufferIO(buffer);
}

export function ResOwnerPrintBufferIO(res: Datum): Ptr {
  const buffer: Buffer = DatumGetInt32(res);
  return psprintf("lost track of buffer IO on buffer %d", buffer);
}

/**
 * Release buffer as part of resource owner cleanup. This will only be called
 * if the buffer is pinned. If this backend held the content lock at the time
 * of the error we also need to release that (note that it is not possible to
 * hold a content lock without a pin).
 */
export function ResOwnerReleaseBuffer(res: Datum): void {
  const buffer: Buffer = DatumGetInt32(res);
  // Like ReleaseBuffer, but don't call ResourceOwnerForgetBuffer
  if (!BufferIsValid(buffer)) {
    throw elog(21, $c, 7906, 'ResOwnerReleaseBuffer')("bad buffer ID: %d", buffer);
  }
  if (buffer < 0) {
    UnpinLocalBufferNoOwner(buffer);
  } else {
    let ref: PrivateRefCountEntry = null;
    ref = GetPrivateRefCountEntry(buffer, false);
    // not having a private refcount would imply resowner corruption
    // If the buffer was locked at the time of the resowner release,
    // release the lock now. This should only happen after errors.
    if (ref.data.lockmode !== BUFFER_LOCK_UNLOCK) {
      const buf: BufferDesc = GetBufferDescriptor(buffer - 1 >>> 0);
      set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0); // match the upcoming RESUME_INTERRUPTS
      BufferLockUnlock(buffer, buf);
    }
    UnpinBufferNoOwner(GetBufferDescriptor(buffer - 1 >>> 0));
  }
}

export function ResOwnerPrintBuffer(res: Datum): Ptr {
  return DebugPrintBufferRefcount(DatumGetInt32(res));
}

/**
 * Helper function to evict unpinned buffer whose buffer header lock is
 * already acquired.
 */
export function EvictUnpinnedBufferInternal(desc: BufferDesc, buffer_flushed: Arr<boolean>): boolean {
  let buf_state: bigint = 0n;
  let result: boolean = false;
  buffer_flushed[0] = false;
  buf_state = pg_atomic_read_u64(desc.state);
  if ((buf_state & 16777216n) === 0n) {
    UnlockBufHdr(desc);
    return false;
  }
  // Check that it's not pinned already.
  if (Number(BigInt.asUintN(32, buf_state & 262143n)) > 0) {
    UnlockBufHdr(desc);
    return false;
  }
  PinBuffer_Locked(desc); // releases spinlock
  // If it was dirty, try to clean it once.
  if (buf_state & 8388608n) {
    FlushUnlockedBuffer(desc, null, IOOBJECT_RELATION, IOCONTEXT_NORMAL);
    buffer_flushed[0] = true;
  }
  // This will return false if it becomes dirty or someone else pins it.
  result = InvalidateVictimBuffer(desc);
  UnpinBuffer(desc);
  return result;
}

/**
 * Try to evict the current block in a shared buffer.
 *
 * This function is intended for testing/development use only!
 *
 * To succeed, the buffer must not be pinned on entry, so if the caller had a
 * particular block in mind, it might already have been replaced by some other
 * block by the time this function runs.  It's also unpinned on return, so the
 * buffer might be occupied again by the time control is returned, potentially
 * even by the same block.  This inherent raciness without other interlocking
 * makes the function unsuitable for non-testing usage.
 *
 * *buffer_flushed is set to true if the buffer was dirty and has been
 * flushed, false otherwise.  However, *buffer_flushed=true does not
 * necessarily mean that we flushed the buffer, it could have been flushed by
 * someone else.
 *
 * Returns true if the buffer was valid and it has now been made invalid.
 * Returns false if it wasn't valid, if it couldn't be evicted due to a pin,
 * or if the buffer becomes dirty again while we're trying to write it out.
 */
export function EvictUnpinnedBuffer(buf: Buffer, buffer_flushed: Arr<boolean>): boolean {
  let desc: BufferDesc = null;
  // Make sure we can pin the buffer.
  ResourceOwnerEnlarge(CurrentResourceOwner);
  ReservePrivateRefCountEntry();
  desc = GetBufferDescriptor(buf - 1 >>> 0);
  LockBufHdr(desc);
  return EvictUnpinnedBufferInternal(desc, buffer_flushed);
}

/**
 * Try to evict all the shared buffers.
 *
 * This function is intended for testing/development use only! See
 * EvictUnpinnedBuffer().
 *
 * The buffers_* parameters are mandatory and indicate the total count of
 * buffers that:
 * - buffers_evicted - were evicted
 * - buffers_flushed - were flushed
 * - buffers_skipped - could not be evicted
 */
export function EvictAllUnpinnedBuffers(buffers_evicted: Arr<number>, buffers_flushed: Arr<number>, buffers_skipped: Arr<number>): void {
  buffers_evicted[0] = 0;
  buffers_skipped[0] = 0;
  buffers_flushed[0] = 0;
  for (let buf: number = 1; buf <= NBuffers; buf++) {
    const desc: BufferDesc = GetBufferDescriptor(buf - 1 >>> 0);
    let buf_state: bigint = 0n;
    const buffer_flushed = [false];
    CHECK_FOR_INTERRUPTS();
    buf_state = pg_atomic_read_u64(desc.state);
    if (!(buf_state & 16777216n)) {
      continue;
    }
    ResourceOwnerEnlarge(CurrentResourceOwner);
    ReservePrivateRefCountEntry();
    LockBufHdr(desc);
    if (EvictUnpinnedBufferInternal(desc, buffer_flushed)) {
      buffers_evicted[0]++;
    } else {
      buffers_skipped[0]++;
    }
    if (buffer_flushed[0]) {
      buffers_flushed[0]++;
    }
  }
}

/**
 * Try to evict all the shared buffers containing provided relation's pages.
 *
 * This function is intended for testing/development use only! See
 * EvictUnpinnedBuffer().
 *
 * The caller must hold at least AccessShareLock on the relation to prevent
 * the relation from being dropped.
 *
 * The buffers_* parameters are mandatory and indicate the total count of
 * buffers that:
 * - buffers_evicted - were evicted
 * - buffers_flushed - were flushed
 * - buffers_skipped - could not be evicted
 */
export function EvictRelUnpinnedBuffers(rel: RelationData, buffers_evicted: Arr<number>, buffers_flushed: Arr<number>, buffers_skipped: Arr<number>): void {
  buffers_skipped[0] = 0;
  buffers_evicted[0] = 0;
  buffers_flushed[0] = 0;
  for (let buf: number = 1; buf <= NBuffers; buf++) {
    const desc: BufferDesc = GetBufferDescriptor(buf - 1 >>> 0);
    let buf_state: bigint = pg_atomic_read_u64(desc.state);
    const buffer_flushed = [false];
    CHECK_FOR_INTERRUPTS();
    // An unlocked precheck should be safe and saves some cycles.
    if ((buf_state & 16777216n) === 0n || !BufTagMatchesRelFileLocator(desc, rel.rd_locator)) {
      continue;
    }
    // Make sure we can pin the buffer.
    ResourceOwnerEnlarge(CurrentResourceOwner);
    ReservePrivateRefCountEntry();
    buf_state = LockBufHdr(desc);
    // recheck, could have changed without the lock
    if ((buf_state & 16777216n) === 0n || !BufTagMatchesRelFileLocator(desc, rel.rd_locator)) {
      UnlockBufHdr(desc);
      continue;
    }
    if (EvictUnpinnedBufferInternal(desc, buffer_flushed)) {
      buffers_evicted[0]++;
    } else {
      buffers_skipped[0]++;
    }
    if (buffer_flushed[0]) {
      buffers_flushed[0]++;
    }
  }
}

/**
 * Helper function to mark unpinned buffer dirty whose buffer header lock is
 * already acquired.
 */
export function MarkDirtyUnpinnedBufferInternal(buf: Buffer, desc: BufferDesc, buffer_already_dirty: Arr<boolean>): boolean {
  let buf_state: bigint = 0n;
  let result: boolean = false;
  buffer_already_dirty[0] = false;
  buf_state = pg_atomic_read_u64(desc.state);
  if ((buf_state & 16777216n) === 0n) {
    UnlockBufHdr(desc);
    return false;
  }
  // Check that it's not pinned already.
  if (Number(BigInt.asUintN(32, buf_state & 262143n)) > 0) {
    UnlockBufHdr(desc);
    return false;
  }
  // Pin the buffer and then release the buffer spinlock
  PinBuffer_Locked(desc);
  // If it was not already dirty, mark it as dirty.
  if (!(buf_state & 8388608n)) {
    BufferLockAcquire(buf, desc, BUFFER_LOCK_EXCLUSIVE);
    MarkBufferDirty(buf);
    result = true;
    BufferLockUnlock(buf, desc);
  } else {
    buffer_already_dirty[0] = true;
  }
  UnpinBuffer(desc);
  return result;
}

/**
 * Try to mark the provided shared buffer as dirty.
 *
 * This function is intended for testing/development use only!
 *
 * Same as EvictUnpinnedBuffer() but with MarkBufferDirty() call inside.
 *
 * The buffer_already_dirty parameter is mandatory and indicate if the buffer
 * could not be dirtied because it is already dirty.
 *
 * Returns true if the buffer has successfully been marked as dirty.
 */
export function MarkDirtyUnpinnedBuffer(buf: Buffer, buffer_already_dirty: Arr<boolean>): boolean {
  let desc: BufferDesc = null;
  let buffer_dirtied: boolean = false;
  // Make sure we can pin the buffer.
  ResourceOwnerEnlarge(CurrentResourceOwner);
  ReservePrivateRefCountEntry();
  desc = GetBufferDescriptor(buf - 1 >>> 0);
  LockBufHdr(desc);
  buffer_dirtied = MarkDirtyUnpinnedBufferInternal(buf, desc, buffer_already_dirty);
  // Both can not be true at the same time
  return buffer_dirtied;
}

/**
 * Try to mark all the shared buffers containing provided relation's pages as
 * dirty.
 *
 * This function is intended for testing/development use only! See
 * MarkDirtyUnpinnedBuffer().
 *
 * The buffers_* parameters are mandatory and indicate the total count of
 * buffers that:
 * - buffers_dirtied - were dirtied
 * - buffers_already_dirty - were already dirty
 * - buffers_skipped - could not be dirtied because of a reason different
 * than a buffer being already dirty.
 */
export function MarkDirtyRelUnpinnedBuffers(rel: RelationData, buffers_dirtied: Arr<number>, buffers_already_dirty: Arr<number>, buffers_skipped: Arr<number>): void {
  buffers_dirtied[0] = 0;
  buffers_already_dirty[0] = 0;
  buffers_skipped[0] = 0;
  for (let buf: number = 1; buf <= NBuffers; buf++) {
    const desc: BufferDesc = GetBufferDescriptor(buf - 1 >>> 0);
    let buf_state: bigint = pg_atomic_read_u64(desc.state);
    const buffer_already_dirty = [false];
    CHECK_FOR_INTERRUPTS();
    // An unlocked precheck should be safe and saves some cycles.
    if ((buf_state & 16777216n) === 0n || !BufTagMatchesRelFileLocator(desc, rel.rd_locator)) {
      continue;
    }
    // Make sure we can pin the buffer.
    ResourceOwnerEnlarge(CurrentResourceOwner);
    ReservePrivateRefCountEntry();
    buf_state = LockBufHdr(desc);
    // recheck, could have changed without the lock
    if ((buf_state & 16777216n) === 0n || !BufTagMatchesRelFileLocator(desc, rel.rd_locator)) {
      UnlockBufHdr(desc);
      continue;
    }
    if (MarkDirtyUnpinnedBufferInternal(buf, desc, buffer_already_dirty)) {
      buffers_dirtied[0]++;
    } else if (buffer_already_dirty[0]) {
      buffers_already_dirty[0]++;
    } else {
      buffers_skipped[0]++;
    }
  }
}

/**
 * Try to mark all the shared buffers as dirty.
 *
 * This function is intended for testing/development use only! See
 * MarkDirtyUnpinnedBuffer().
 *
 * See MarkDirtyRelUnpinnedBuffers() above for details about the buffers_*
 * parameters.
 */
export function MarkDirtyAllUnpinnedBuffers(buffers_dirtied: Arr<number>, buffers_already_dirty: Arr<number>, buffers_skipped: Arr<number>): void {
  buffers_dirtied[0] = 0;
  buffers_already_dirty[0] = 0;
  buffers_skipped[0] = 0;
  for (let buf: number = 1; buf <= NBuffers; buf++) {
    const desc: BufferDesc = GetBufferDescriptor(buf - 1 >>> 0);
    let buf_state: bigint = 0n;
    const buffer_already_dirty = [false];
    CHECK_FOR_INTERRUPTS();
    buf_state = pg_atomic_read_u64(desc.state);
    if (!(buf_state & 16777216n)) {
      continue;
    }
    ResourceOwnerEnlarge(CurrentResourceOwner);
    ReservePrivateRefCountEntry();
    LockBufHdr(desc);
    if (MarkDirtyUnpinnedBufferInternal(buf, desc, buffer_already_dirty)) {
      buffers_dirtied[0]++;
    } else if (buffer_already_dirty[0]) {
      buffers_already_dirty[0]++;
    } else {
      buffers_skipped[0]++;
    }
  }
}

/**
 * Generic implementation of the AIO handle staging callback for readv/writev
 * on local/shared buffers.
 *
 * Each readv/writev can target multiple buffers. The buffers have already
 * been registered with the IO handle.
 *
 * To make the IO ready for execution ("staging"), we need to ensure that the
 * targeted buffers are in an appropriate state while the IO is ongoing. For
 * that the AIO subsystem needs to have its own buffer pin, otherwise an error
 * in this backend could lead to this backend's buffer pin being released as
 * part of error handling, which in turn could lead to the buffer being
 * replaced while IO is ongoing.
 */
export function buffer_stage_common(ioh: PgAioHandle, is_write: boolean, is_temp: boolean): void {
  let io_data: Arr<bigint> = null;
  const handle_data_len = byteBox(0);
  io_data = pgaio_io_get_handle_data(ioh, handle_data_len);
  const io_ref = PgAioWaitRef.alloc();
  pgaio_io_get_wref(ioh, io_ref);
  let first = BufferTag.alloc();
  // iterate over all buffers affected by the vectored readv/writev
  for (let i: number = 0; i < handle_data_len.$m.u8[handle_data_len.$o]; i++) {
    const buffer: Buffer = Number(BigInt.asIntN(32, io_data[i]));
    const buf_hdr: BufferDesc = is_temp ? GetLocalBufferDescriptor(-buffer - 1 >>> 0) : GetBufferDescriptor(buffer - 1 >>> 0);
    let buf_state: bigint = 0n;
    // Check that all the buffers are actually ones that could conceivably
    // be done in one IO, i.e. are sequential. This is the last
    // buffer-aware code before IO is actually executed and confusion
    // about which buffers are targeted by IO can be hard to debug, making
    // it worth doing extra-paranoid checks.
    if (i === 0) {
      setPlain(first, buf_hdr, 20);
    } else {
    }
    if (is_temp) {
      buf_state = pg_atomic_read_u64(buf_hdr.state);
    } else {
      buf_state = LockBufHdr(buf_hdr);
    }
    // verify the buffer is in the expected state
    if (is_write) {
    } else {
    }
    // temp buffers don't use BM_IO_IN_PROGRESS
    if (!is_temp) {
    }
    // Reflect that the buffer is now owned by the AIO subsystem.
    //
    // For local buffers: This can't be done just via LocalRefCount, as
    // one might initially think, as this backend could error out while
    // AIO is still in progress, releasing all the pins by the backend
    // itself.
    //
    // This pin is released again in TerminateBufferIO().
    setPlain(buf_hdr.io_wref, io_ref, 12);
    if (is_temp) {
      buf_state = BigInt.asUintN(64, buf_state + 1n);
      pg_atomic_unlocked_write_u64(buf_hdr.state, buf_state);
    } else {
      UnlockBufHdrExt(buf_hdr, buf_state, 0n, 0n, 1);
    }
    // Ensure the content lock that prevents buffer modifications while
    // the buffer is being written out is not released early due to an
    // error.
    if (is_write && !is_temp) {
      // Lock is now owned by AIO subsystem.
      BufferLockDisown(buffer, buf_hdr);
    }
    // Stop tracking this buffer via the resowner - the AIO system now
    // keeps track.
    if (!is_temp) {
      ResourceOwnerForgetBufferIO(CurrentResourceOwner, buffer);
    }
  }
}

/** Decode readv errors as encoded by buffer_readv_encode_error(). */
export function buffer_readv_decode_error(result: PgAioResult, zeroed_any: Arr<boolean>, ignored_any: Arr<boolean>, zeroed_or_error_count: Ptr, checkfail_count: Ptr, first_off: Ptr): void {
  let rem_error: number = result.error_data;
  // see static asserts in buffer_readv_encode_error
  zeroed_any[0] = (rem_error & 1) !== 0;
  rem_error = rem_error >>> 1;
  ignored_any[0] = (rem_error & 1) !== 0;
  rem_error = rem_error >>> 1;
  zeroed_or_error_count.$m.u8[zeroed_or_error_count.$o] = (rem_error & READV_COUNT_MASK) & 0xff;
  rem_error = rem_error >>> READV_COUNT_BITS;
  checkfail_count.$m.u8[checkfail_count.$o] = (rem_error & READV_COUNT_MASK) & 0xff;
  rem_error = rem_error >>> READV_COUNT_BITS;
  first_off.$m.u8[first_off.$o] = (rem_error & READV_COUNT_MASK) & 0xff;
  rem_error = rem_error >>> READV_COUNT_BITS;
}

/**
 * Helper to encode errors for buffer_readv_complete()
 *
 * Errors are encoded as follows:
 * - bit 0 indicates whether any page was zeroed (1) or not (0)
 * - bit 1 indicates whether any checksum failure was ignored (1) or not (0)
 * - next READV_COUNT_BITS bits indicate the number of errored or zeroed pages
 * - next READV_COUNT_BITS bits indicate the number of checksum failures
 * - next READV_COUNT_BITS bits indicate the first offset of the first page
 *   that was errored or zeroed or, if no errors/zeroes, the first ignored
 *   checksum
 */
export function buffer_readv_encode_error(result: PgAioResult, is_temp: boolean, zeroed_any: boolean, ignored_any: boolean, error_count: number, zeroed_count: number, checkfail_count: number, first_error_off: number, first_zeroed_off: number, first_ignored_off: number): void {
  let shift: number = 0;
  const zeroed_or_error_count: number = (error_count > 0 ? error_count : zeroed_count) & 0xff;
  let first_off: number = 0;
  // We only have space to encode one offset - but luckily that's good
  // enough. If there is an error, the error is the interesting offset, same
  // with a zeroed buffer vs an ignored buffer.
  if (error_count > 0) {
    first_off = first_error_off;
  } else if (zeroed_count > 0) {
    first_off = first_zeroed_off;
  } else {
    first_off = first_ignored_off;
  }
  result.error_data = 0;
  result.error_data = (result.error_data | 0 | +zeroed_any << shift) >>> 0;
  shift = shift + 1 & 0xff;
  result.error_data = (result.error_data | 0 | +ignored_any << shift) >>> 0;
  shift = shift + 1 & 0xff;
  result.error_data = (result.error_data | (zeroed_or_error_count << shift) >>> 0) >>> 0;
  shift = shift + READV_COUNT_BITS & 0xff;
  result.error_data = (result.error_data | (checkfail_count << shift) >>> 0) >>> 0;
  shift = shift + READV_COUNT_BITS & 0xff;
  result.error_data = (result.error_data | (first_off << shift) >>> 0) >>> 0;
  shift = shift + READV_COUNT_BITS & 0xff;
  result.id = (is_temp ? PGAIO_HCB_LOCAL_BUFFER_READV : PGAIO_HCB_SHARED_BUFFER_READV) >>> 0;
  if (error_count > 0) {
    result.status = PGAIO_RS_ERROR;
  } else {
    result.status = PGAIO_RS_WARNING;
  }
  // The encoding is complicated enough to warrant cross-checking it against
  // the decode function.
}

/**
 * Helper for AIO readv completion callbacks, supporting both shared and temp
 * buffers. Gets called once for each buffer in a multi-page read.
 */
export function buffer_readv_complete_one(td: PgAioTargetData, buf_off: number, buffer: Buffer, flags: number, failed: boolean, is_temp: boolean, buffer_invalid: Arr<boolean>, failed_checksum: Arr<boolean>, ignored_checksum: Arr<boolean>, zeroed_buffer: Arr<boolean>): void {
  const buf_hdr: BufferDesc = is_temp ? GetLocalBufferDescriptor(-buffer - 1 >>> 0) : GetBufferDescriptor(buffer - 1 >>> 0);
  const tag = setPlain(BufferTag.alloc(), buf_hdr, 20);
  const bufdata: Ptr = BufferGetBlock(buffer);
  let set_flag_bits: bigint = 0n;
  let piv_flags: number = 0;
  // check that the buffer is in the expected state for a read
  buffer_invalid[0] = false;
  failed_checksum[0] = false;
  ignored_checksum[0] = false;
  zeroed_buffer[0] = false;
  // We ask PageIsVerified() to only log the message about checksum errors,
  // as the completion might be run in any backend (or IO workers). We will
  // report checksum errors in buffer_readv_report().
  piv_flags = PIV_LOG_LOG;
  // the local zero_damaged_pages may differ from the definer's
  if (flags & READ_BUFFERS_IGNORE_CHECKSUM_FAILURES) {
    piv_flags |= PIV_IGNORE_CHECKSUM_FAILURE;
  }
  // If the buffers are marked for zero on error, we want to log that in
  // case of a checksum failure.
  if (flags & READ_BUFFERS_ZERO_ON_ERROR) {
    piv_flags |= PIV_ZERO_BUFFERS_ON_ERROR;
  }
  // Check for garbage data.
  if (!failed) {
    // If the buffer is not currently pinned by this backend, e.g. because
    // we're completing this IO after an error, the buffer data will have
    // been marked as inaccessible when the buffer was unpinned. The AIO
    // subsystem holds a pin, but that doesn't prevent the buffer from
    // having been marked as inaccessible. The completion might also be
    // executed in a different process.
    if (!PageIsVerified(bufdata, tag.blockNum, piv_flags, failed_checksum)) {
      if (flags & READ_BUFFERS_ZERO_ON_ERROR) {
        memset(bufdata, 0, BLCKSZ);
        zeroed_buffer[0] = true;
      } else {
        buffer_invalid[0] = true;
        // mark buffer as having failed
        failed = true;
      }
    } else if (failed_checksum[0]) {
      ignored_checksum[0] = true;
    }
    // undo what we did above
    // Immediately log a message about the invalid page, but only to the
    // server log. The reason to do so immediately is that this may be
    // executed in a different backend than the one that originated the
    // request. The reason to do so immediately is that the originator
    // might not process the query result immediately (because it is busy
    // doing another part of query processing) or at all (e.g. if it was
    // cancelled or errored out due to another IO also failing). The
    // definer of the IO will emit an ERROR or WARNING when processing the
    // IO's results
    //
    // To avoid duplicating the code to emit these log messages, we reuse
    // buffer_readv_report().
    if (buffer_invalid[0] || failed_checksum[0] || zeroed_buffer[0]) {
      const result_one = PgAioResult.alloc();
      buffer_readv_encode_error(result_one, is_temp, zeroed_buffer[0], ignored_checksum[0], (buffer_invalid[0] ? 1 : 0) & 0xff, (zeroed_buffer[0] ? 1 : 0) & 0xff, (failed_checksum[0] ? 1 : 0) & 0xff, buf_off, buf_off, buf_off);
      pgaio_result_report(setPlain(PgAioResult.alloc(), result_one, 8), td, LOG_SERVER_ONLY);
    }
  }
  // Terminate I/O and set BM_VALID.
  set_flag_bits = BigInt(failed ? BM_IO_ERROR : BM_VALID);
  if (is_temp) {
    TerminateLocalBufferIO(buf_hdr, false, set_flag_bits, true);
  } else {
    TerminateBufferIO(buf_hdr, false, set_flag_bits, false, true);
  }
  // Call the BUFFER_READ_DONE tracepoint in the callback, even though the
  // callback may not be executed in the same backend that called
  // BUFFER_READ_START. The alternative would be to defer calling the
  // tracepoint to a later point (e.g. the local completion callback for
  // shared buffer reads), which seems even less helpful.
}

/**
 * Perform completion handling of a single AIO read. This read may cover
 * multiple blocks / buffers.
 *
 * Shared between shared and local buffers, to reduce code duplication.
 */
export function buffer_readv_complete(ioh: PgAioHandle, prior_result: PgAioResult, cb_data: number, is_temp: boolean): PgAioResult {
  const result = setPlain(PgAioResult.alloc(), prior_result, 8);
  const td: PgAioTargetData = pgaio_io_get_target_data(ioh);
  let first_error_off: number = 0;
  let first_zeroed_off: number = 0;
  let first_ignored_off: number = 0;
  let error_count: number = 0;
  let zeroed_count: number = 0;
  let ignored_count: number = 0;
  let checkfail_count: number = 0;
  let io_data: Arr<bigint> = null;
  const handle_data_len = byteBox(0);
  if (is_temp) {
  } else {
  }
  // Iterate over all the buffers affected by this IO and call the
  // per-buffer completion function for each buffer.
  io_data = pgaio_io_get_handle_data(ioh, handle_data_len);
  for (let buf_off: number = 0; buf_off < handle_data_len.$m.u8[handle_data_len.$o]; buf_off++) {
    const buf: Buffer = Number(BigInt.asIntN(32, io_data[buf_off]));
    let failed: boolean = false;
    const failed_verification = [false];
    const failed_checksum = [false];
    const zeroed_buffer = [false];
    const ignored_checksum = [false];
    // If the entire I/O failed on a lower-level, each buffer needs to be
    // marked as failed. In case of a partial read, the first few buffers
    // may be ok.
    failed = (prior_result.status | 0) === PGAIO_RS_ERROR || prior_result.result <= buf_off;
    buffer_readv_complete_one(td, buf_off, buf, cb_data, failed, is_temp, failed_verification, failed_checksum, ignored_checksum, zeroed_buffer);
    // Track information about the number of different kinds of error
    // conditions across all pages, as there can be multiple pages failing
    // verification as part of one IO.
    if (failed_verification[0] && !zeroed_buffer[0] && error_count++ === 0) {
      first_error_off = buf_off;
    }
    if (zeroed_buffer[0] && zeroed_count++ === 0) {
      first_zeroed_off = buf_off;
    }
    if (ignored_checksum[0] && ignored_count++ === 0) {
      first_ignored_off = buf_off;
    }
    if (failed_checksum[0]) {
      checkfail_count = checkfail_count + 1;
    }
  }
  // If the smgr read succeeded [partially] and page verification failed for
  // some of the pages, adjust the IO's result state appropriately.
  if ((prior_result.status | 0) !== PGAIO_RS_ERROR && (error_count > 0 || ignored_count > 0 || zeroed_count > 0)) {
    buffer_readv_encode_error(result, is_temp, zeroed_count > 0, ignored_count > 0, error_count, zeroed_count, checkfail_count, first_error_off, first_zeroed_off, first_ignored_off);
    pgaio_result_report(setPlain(PgAioResult.alloc(), result, 8), td, DEBUG1);
  }
  // For shared relations this reporting is done in
  // shared_buffer_readv_complete_local().
  if (is_temp && checkfail_count > 0) {
    pgstat_report_checksum_failures_in_db(td.$m.getU32(td.$o + 4 /* smgr.rlocator.dbOid */), checkfail_count);
  }
  return result;
}

/**
 * AIO error reporting callback for aio_shared_buffer_readv_cb and
 * aio_local_buffer_readv_cb.
 *
 * The error is encoded / decoded in buffer_readv_encode_error() /
 * buffer_readv_decode_error().
 */
export function buffer_readv_report(result: PgAioResult, td: PgAioTargetData, elevel: number): void {
  const nblocks: number = td.$m.getU32(td.$o + 16 /* smgr.nblocks */) | 0;
  const first: BlockNumber = td.$m.getU32(td.$o + 12 /* smgr.blockNum */);
  const last: BlockNumber = (((first + (nblocks >>> 0)) >>> 0) - 1) >>> 0;
  const errProc: ProcNumber = td.smgr.is_temp ? MyProcNumber : -1;
  const rpath = GetRelationPath(td.$m.getU32(td.$o + 4 /* smgr.rlocator.dbOid */), td.$m.getU32(td.$o /* smgr.rlocator.spcOid */), td.$m.getU32(td.$o + 8 /* smgr.rlocator.relNumber */), errProc, td.smgr.forkNum);
  const zeroed_any = [false];
  const ignored_any = [false];
  const zeroed_or_error_count = byteBox(0);
  const checkfail_count = byteBox(0);
  const first_off = byteBox(0);
  let affected_count: number = 0;
  let msg_one: Ptr = null;
  let msg_mult: Ptr = null;
  let det_mult: Ptr = null;
  let hint_mult: Ptr = null;
  buffer_readv_decode_error(setPlain(PgAioResult.alloc(), result, 8), zeroed_any, ignored_any, zeroed_or_error_count, checkfail_count, first_off);
  // Treat a read that had both zeroed buffers *and* ignored checksums as a
  // special case, it's too irregular to be emitted the same way as the
  // other cases.
  if (zeroed_any[0] && ignored_any[0]) { // same block can't be both zeroed and ignored
    affected_count = zeroed_or_error_count.$m.u8[zeroed_or_error_count.$o];
    ereport(elevel, $c, 8872, 'buffer_readv_report')?.(errcode(16779816), errmsg("zeroing %u page(s) and ignoring %u checksum failure(s) among blocks %u..%u of relation \"%s\"", affected_count, checkfail_count.$m.u8[checkfail_count.$o], first, last, rpath.str), affected_count > 1 ? errdetail("Block %u held the first zeroed page.", (first + first_off.$m.u8[first_off.$o]) >>> 0) : 0, errhint_plural($("See server log for details about the other %d invalid block."), $("See server log for details about the other %d invalid blocks."), affected_count + checkfail_count.$m.u8[checkfail_count.$o] - 1, affected_count + checkfail_count.$m.u8[checkfail_count.$o] - 1));
    return;
  }
  // The other messages are highly repetitive. To avoid duplicating a long
  // and complicated ereport(), gather the translated format strings
  // separately and then do one common ereport.
  if ((result.status | 0) === PGAIO_RS_ERROR) { // can't have invalid pages when zeroing them
    affected_count = zeroed_or_error_count.$m.u8[zeroed_or_error_count.$o];
    msg_one = $("invalid page in block %u of relation \"%s\"");
    msg_mult = $("%u invalid pages among blocks %u..%u of relation \"%s\"");
    det_mult = $("Block %u held the first invalid page.");
    hint_mult = $("See server log for the other %u invalid block(s).");
  } else if (zeroed_any[0] && !ignored_any[0]) {
    affected_count = zeroed_or_error_count.$m.u8[zeroed_or_error_count.$o];
    msg_one = $("invalid page in block %u of relation \"%s\"; zeroing out page");
    msg_mult = $("zeroing out %u invalid pages among blocks %u..%u of relation \"%s\"");
    det_mult = $("Block %u held the first zeroed page.");
    hint_mult = $("See server log for the other %u zeroed block(s).");
  } else if (!zeroed_any[0] && ignored_any[0]) {
    affected_count = checkfail_count.$m.u8[checkfail_count.$o];
    msg_one = $("ignoring checksum failure in block %u of relation \"%s\"");
    msg_mult = $("ignoring %u checksum failures among blocks %u..%u of relation \"%s\"");
    det_mult = $("Block %u held the first ignored page.");
    hint_mult = $("See server log for the other %u ignored block(s).");
  } else {
    abort();
  }
  ereport(elevel, $c, 8919, 'buffer_readv_report')?.(errcode(16779816), affected_count === 1 ? errmsg_internal(msg_one, (first + first_off.$m.u8[first_off.$o]) >>> 0, rpath.str) : errmsg_internal(msg_mult, affected_count, first, last, rpath.str), affected_count > 1 ? errdetail_internal(det_mult, (first + first_off.$m.u8[first_off.$o]) >>> 0) : 0, affected_count > 1 ? errhint_internal(hint_mult, affected_count - 1) : 0);
}

export function shared_buffer_readv_stage(ioh: PgAioHandle, cb_data: number): void {
  buffer_stage_common(ioh, false, false);
}

export function shared_buffer_readv_complete(ioh: PgAioHandle, prior_result: PgAioResult, cb_data: number): PgAioResult {
  return buffer_readv_complete(ioh, setPlain(PgAioResult.alloc(), prior_result, 8), cb_data, false);
}

/**
 * We need a backend-local completion callback for shared buffers, to be able
 * to report checksum errors correctly. Unfortunately that can only safely
 * happen if the reporting backend has previously called
 * pgstat_prepare_report_checksum_failure(), which we can only guarantee in
 * the backend that started the IO. Hence this callback.
 */
export function shared_buffer_readv_complete_local(ioh: PgAioHandle, prior_result: PgAioResult, cb_data: number): PgAioResult {
  const zeroed_any = [false];
  const ignored_any = [false];
  const zeroed_or_error_count = byteBox(0);
  const checkfail_count = byteBox(0);
  const first_off = byteBox(0);
  if ((prior_result.status | 0) === PGAIO_RS_OK) {
    return setPlain(PgAioResult.alloc(), prior_result, 8);
  }
  buffer_readv_decode_error(setPlain(PgAioResult.alloc(), prior_result, 8), zeroed_any, ignored_any, zeroed_or_error_count, checkfail_count, first_off);
  if (checkfail_count.$m.u8[checkfail_count.$o]) {
    const td: PgAioTargetData = pgaio_io_get_target_data(ioh);
    pgstat_report_checksum_failures_in_db(td.$m.getU32(td.$o + 4 /* smgr.rlocator.dbOid */), checkfail_count.$m.u8[checkfail_count.$o]);
  }
  return setPlain(PgAioResult.alloc(), prior_result, 8);
}

export function local_buffer_readv_stage(ioh: PgAioHandle, cb_data: number): void {
  buffer_stage_common(ioh, false, true);
}

export function local_buffer_readv_complete(ioh: PgAioHandle, prior_result: PgAioResult, cb_data: number): PgAioResult {
  return buffer_readv_complete(ioh, setPlain(PgAioResult.alloc(), prior_result, 8), cb_data, true);
}

// readv callback is passed READ_BUFFERS_* flags as callback data
export const aio_shared_buffer_readv_cb: PgAioHandleCallbacks = struct(PgAioHandleCallbacks, { stage: shared_buffer_readv_stage, complete_shared: shared_buffer_readv_complete, complete_local: shared_buffer_readv_complete_local, report: buffer_readv_report });

// need a local callback to report checksum failures
// readv callback is passed READ_BUFFERS_* flags as callback data
export const aio_local_buffer_readv_cb: PgAioHandleCallbacks = struct(PgAioHandleCallbacks, { stage: local_buffer_readv_stage, complete_local: local_buffer_readv_complete, report: buffer_readv_report });

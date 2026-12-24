// xlog.c
//   PostgreSQL write-ahead log manager
//
// The Write-Ahead Log (WAL) functionality is split into several source
// files, in addition to this one:
//
// xloginsert.c - Functions for constructing WAL records
// xlogrecovery.c - WAL recovery and standby code
// xlogreader.c - Facility for reading WAL files and parsing WAL records
// xlogutils.c - Helper functions for WAL redo routines
//
// This file contains functions for coordinating database startup and
// checkpointing, and managing the write-ahead log buffers when the
// system is running.
//
// StartupXLOG() is the main entry point of the startup process.  It
// coordinates database startup, performing WAL recovery, and the
// transition from WAL recovery into normal operations.
//
// XLogInsertRecord() inserts a WAL record into the WAL buffers.  Most
// callers should not call this directly, but use the functions in
// xloginsert.c to construct the WAL record.  XLogFlush() can be used
// to force the WAL to disk.
//
// In addition to those, there are many other functions for interrogating
// the current system state, and for starting/stopping backups.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// src/backend/access/transam/xlog.c
import { CheckPointLogicalRewriteHeap } from '../heap/rewriteheap.ts';
import { BootStrapCLOG, CheckPointCLOG, StartupCLOG, TrimCLOG } from './clog.ts';
import { BootStrapCommitTs, CheckPointCommitTs, CommitTsParameterChange, CompleteCommitTsInitialization, SetCommitTsLimit, StartupCommitTs, track_commit_timestamp } from './commit_ts.ts';
import { BootStrapMultiXact, CheckPointMultiXact, MultiXactAdvanceNextMXact, MultiXactAdvanceOldest, MultiXactGetCheckptMulti, MultiXactSetNextMXact, SetMultiXactIdLimit, StartupMultiXact, TrimMultiXact } from './multixact.ts';
import { BootStrapSUBTRANS, CheckPointSUBTRANS, StartupSUBTRANS, TruncateSUBTRANS } from './subtrans.ts';
import { findNewestTimeLine, restoreTimeLineHistoryFiles, writeTimeLineHistory } from './timeline.ts';
import { CheckPointTwoPhase, PrescanPreparedTransactions, RecoverPreparedTransactions, StandbyRecoverPreparedTransactions, max_prepared_xacts, restoreTwoPhaseData } from './twophase.ts';
import { AdvanceOldestClogXid, SetTransactionIdLimit, TransamVariables } from './varsup.ts';
import { MarkCurrentTransactionIdLoggedIfAny, MarkSubxactTopXidLogged } from './xact.ts';
import { ExecuteRecoveryCommand, XLogArchiveCheckDone, XLogArchiveCleanup, XLogArchiveIsBusy, XLogArchiveIsReady, XLogArchiveIsReadyOrDone, XLogArchiveNotify, XLogArchiveNotifySeg } from './xlogarchive.ts';
import { build_backup_content } from './xlogbackup.ts';
import { XLogBeginInsert, XLogInsert, XLogRegisterData, XLogSetRecordFlags } from './xloginsert.ts';
import { ArchiveRecoveryRequested, FinishWalRecovery, GetCurrentReplayRecPtr, GetLatestXTime, GetXLogReplayRecPtr, InArchiveRecovery, InitWalRecovery, PerformWalRecovery, PromoteIsTriggered, RecoveryRequiresIntParameter, RecoverySubtransInitialized, SetRecoverySubtransInitialized, ShutdownWalRecovery, archiveCleanupCommand, recoveryEndCommand, recoveryTargetTLI } from './xlogrecovery.ts';
import { InRecovery, XLogHaveInvalidPages, XLogReadBufferForRedo, set_InRecovery, standbyState } from './xlogutils.ts';
import { WaitLSNWakeup } from './xlogwait.ts';
import { pgWalUsage } from '../../executor/instrument.ts';
import { lappend, list_free } from '../../nodes/list.ts';
import { AbsorbSyncRequests, CheckPointCompletionTarget, RequestCheckpoint, WakeupCheckpointer, set_CheckPointCompletionTarget } from '../../postmaster/checkpointer.ts';
import { startup_progress_timeout_handler } from '../../postmaster/startup.ts';
import { GetOldestUnsummarizedLSN, WaitForWalSummarization, WakeupWalSummarizer, summarize_wal } from '../../postmaster/walsummarizer.ts';
import { WalWriterDelay, WalWriterFlushAfter } from '../../postmaster/walwriter.ts';
import { DisableLogicalDecoding, EnableLogicalDecoding, IsLogicalDecodingEnabled, IsXLogLogicalInfoEnabled, StartupLogicalDecodingStatus, UpdateLogicalDecodingStatusEndOfRecovery, XLogLogicalInfo } from '../../replication/logical/logicalctl.ts';
import { CheckPointReplicationOrigin, StartupReplicationOrigin } from '../../replication/logical/origin.ts';
import { StartupReorderBuffer } from '../../replication/logical/reorderbuffer.ts';
import { sync_replication_slots } from '../../replication/logical/slotsync.ts';
import { CheckPointSnapBuild } from '../../replication/logical/snapbuild.ts';
import { CheckPointReplicationSlots, InvalidateObsoleteReplicationSlots, StartupReplicationSlots } from '../../replication/slot.ts';
import { GetWalRcvFlushRecPtr, ShutdownWalRcv } from '../../replication/walreceiverfuncs.ts';
import { WalSndInitStopping, WalSndWaitStopping, WalSndWakeup, max_wal_senders, set_wake_wal_senders } from '../../replication/walsender.ts';
import { CheckPointBuffers, UnlockReleaseBuffer } from '../../storage/buffer/bufmgr.ts';
import { AllocateDir, AllocateFile, BasicOpenFile, CloseTransientFile, FreeDir, FreeFile, MakePGDirectory, OpenTransientFile, ReadDir, ReleaseExternalFD, ReserveExternalFD, SyncDataDirectory, data_sync_elevel, durable_rename, durable_unlink, io_direct_flags, pg_fdatasync, pg_fsync, pg_fsync_no_writethrough } from '../../storage/file/fd.ts';
import { ResetUnloggedRelations } from '../../storage/file/reinit.ts';
import { before_shmem_exit, cancel_before_shmem_exit } from '../../storage/ipc/ipc.ts';
import { ResetLatch, SetLatch, WaitLatch } from '../../storage/ipc/latch.ts';
import { GetOldestActiveTransactionId, GetOldestTransactionIdConsideredRunning, GetVirtualXIDsDelayingChkpt, HaveVirtualXIDsDelayingChkpt, MinimumActiveBackends, ProcArrayApplyRecoveryInfo, ProcArrayInitRecovery } from '../../storage/ipc/procarray.ts';
import { ShmemRequestStructWithOpts } from '../../storage/ipc/shmem.ts';
import { InitRecoveryTransactionEnvironment, LogStandbySnapshot, ShutdownRecoveryTransactionEnvironment } from '../../storage/ipc/standby.ts';
import { max_locks_per_xact } from '../../storage/lmgr/lock.ts';
import { LWLockAcquire, LWLockAcquireOrWait, LWLockConditionalAcquire, LWLockInitialize, LWLockRelease, LWLockReleaseClearVar, LWLockUpdateVar, LWLockWaitForVar, MainLWLockArray } from '../../storage/lmgr/lwlock.ts';
import { CheckPointPredicate } from '../../storage/lmgr/predicate.ts';
import { MyProc, ProcGlobal } from '../../storage/lmgr/proc.ts';
import { smgrdestroyall } from '../../storage/smgr/smgr.ts';
import { ProcessSyncRequests, SyncPostCheckpoint, SyncPreCheckpoint } from '../../storage/sync/sync.ts';
import { pgstat_discard_stats, pgstat_restore_stats, set_pgstat_report_fixed } from '../../utils/activity/pgstat.ts';
import { PendingCheckpointerStats } from '../../utils/activity/pgstat_checkpointer.ts';
import { pgstat_count_io_op_time, pgstat_prepare_io_time } from '../../utils/activity/pgstat_io.ts';
import { GetCurrentTimestamp, TimestampDifferenceExceeds, TimestampDifferenceMilliseconds, timestamptz_to_str } from '../../utils/adt/timestamp.ts';
import { SplitIdentifierString } from '../../utils/adt/varlena.ts';
import { RelationCacheInitFileRemove } from '../../utils/cache/relcache.ts';
import { CheckPointRelationMap } from '../../utils/cache/relmapper.ts';
import { errcode, errcode_for_file_access, errdetail, errhint, errmsg, errmsg_internal, errmsg_plural, format_elog_string, pre_format_elog_string } from '../../utils/error/elog.ts';
import { CritSectionCount, DataDir, IsBinaryUpgrade, IsPostmasterEnvironment, IsUnderPostmaster, MaxConnections, MyLatch, MyProcNumber, NBuffers, PostmasterPid, enableFsync, max_worker_processes, set_CritSectionCount } from '../../utils/init/globals.ts';
import { Mode, MyBackendType, process_shared_preload_libraries_done } from '../../utils/init/miscinit.ts';
import { SetConfigOption, find_option, guc_malloc, set_GUC_check_errdetail_string, set_config_option_ext } from '../../utils/misc/guc.ts';
import { InjectionPointCached, InjectionPointLoad, InjectionPointRun } from '../../utils/misc/injection_point.ts';
import { RegisterTimeout } from '../../utils/misc/timeout.ts';
import { add_size, mul_size, pstrdup } from '../../utils/mmgr/mcxt.ts';
import { AuxProcessResourceOwner, set_CurrentResourceOwner } from '../../utils/resowner/resowner.ts';
import { DeleteAllExportedSnapshotFiles } from '../../utils/time/snapmgr.ts';
import { update_controlfile } from '../../../common/controldata_utils.ts';
import { get_dirent_type, pg_pwrite_zeros } from '../../../common/file_utils.ts';
import { appendStringInfo, appendStringInfoChar, initStringInfo } from '../../../common/stringinfo.ts';
import { TOAST_MAX_CHUNK_SIZE } from '../../../include/access/heaptoast.ts';
import { FirstMultiXactId } from '../../../include/access/multixact.ts';
import { RM_MAX_ID, RM_XLOG_ID } from '../../../include/access/rmgr.ts';
import { FirstGenbkiObjectId, FirstNormalTransactionId, InvalidTransactionId } from '../../../include/access/transam.ts';
import { FullTransactionIdFromEpochAndXid, FullTransactionIdRetreat, TransactionIdPrecedes } from '../../../include/access/transam.inline.ts';
import { ARCHIVE_MODE_ALWAYS, ARCHIVE_MODE_OFF, ARCHIVE_MODE_ON, CHECKPOINT_CAUSE_TIME, CHECKPOINT_CAUSE_XLOG, CHECKPOINT_END_OF_RECOVERY, CHECKPOINT_FAST, CHECKPOINT_FLUSH_UNLOGGED, CHECKPOINT_FORCE, CHECKPOINT_IS_SHUTDOWN, CHECKPOINT_WAIT, CheckpointStatsData, RECOVERY_STATE_ARCHIVE, RECOVERY_STATE_CRASH, RECOVERY_STATE_DONE, SESSION_BACKUP_NONE, SESSION_BACKUP_RUNNING, WALAVAIL_EXTENDED, WALAVAIL_INVALID_LSN, WALAVAIL_REMOVED, WALAVAIL_RESERVED, WALAVAIL_UNRESERVED, WAL_COMPRESSION_NONE, WAL_LEVEL_LOGICAL, WAL_LEVEL_MINIMAL, WAL_LEVEL_REPLICA, WAL_SYNC_METHOD_FDATASYNC, WAL_SYNC_METHOD_FSYNC, WAL_SYNC_METHOD_FSYNC_WRITETHROUGH, WAL_SYNC_METHOD_OPEN, WAL_SYNC_METHOD_OPEN_DSYNC, XLOG_MARK_UNIMPORTANT } from '../../../include/access/xlog.ts';
import { MAXFNAMELEN, SizeOfXLogLongPHD, SizeOfXLogShortPHD, XLOG_PAGE_MAGIC, XLP_FIRST_IS_CONTRECORD, XLP_FIRST_IS_OVERWRITE_CONTRECORD, XLP_LONG_HEADER, XLogLongPageHeaderData, XLogPageHeaderData, xl_checkpoint_redo, xl_end_of_recovery, xl_overwrite_contrecord, xl_parameter_change, xl_restore_point } from '../../../include/access/xlog_internal.ts';
import { BackupHistoryFileName, BackupHistoryFilePath, GetRmgr, IsBackupHistoryFileName, IsPartialXLogFileName, IsXLogFileName, RmgrIdExists, XLogFileName, XLogFilePath, XLogFromFileName } from '../../../include/access/xlog_internal.inline.ts';
import { DEFAULT_WAL_SYNC_METHOD, FirstNormalUnloggedLSN, InvalidXLogRecPtr } from '../../../include/access/xlogdefs.ts';
import { SizeOfXLogRecord, SizeOfXLogRecordDataHeaderShort, XLR_BLOCK_ID_DATA_SHORT, XLR_INFO_MASK, XLogRecord } from '../../../include/access/xlogrecord.ts';
import { BLK_RESTORED, STANDBY_DISABLED, STANDBY_INITIALIZED, STANDBY_SNAPSHOT_PENDING } from '../../../include/access/xlogutils.ts';
import { WAIT_LSN_TYPE_PRIMARY_FLUSH, WAIT_LSN_TYPE_STANDBY_FLUSH, WAIT_LSN_TYPE_STANDBY_REPLAY, WAIT_LSN_TYPE_STANDBY_WRITE } from '../../../include/access/xlogwait.ts';
import { tablespaceinfo } from '../../../include/backup/basebackup.ts';
import { PGAlignedXLogBlock, PG_BINARY, PG_UINT64_MAX } from '../../../include/c.ts';
import { CATALOG_VERSION_NO } from '../../../include/catalog/catversion.ts';
import { CheckPoint, ControlFileData, DB_IN_ARCHIVE_RECOVERY, DB_IN_CRASH_RECOVERY, DB_IN_PRODUCTION, DB_SHUTDOWNED, DB_SHUTDOWNED_IN_RECOVERY, DB_SHUTDOWNING, FLOATFORMAT_VALUE, MOCK_AUTH_NONCE_LEN, PG_CONTROL_FILE_SIZE, PG_CONTROL_VERSION, XLOG_ASSIGN_LSN, XLOG_BACKUP_END, XLOG_CHECKPOINT_ONLINE, XLOG_CHECKPOINT_REDO, XLOG_CHECKPOINT_SHUTDOWN, XLOG_END_OF_RECOVERY, XLOG_FPI, XLOG_FPI_FOR_HINT, XLOG_FPW_CHANGE, XLOG_LOGICAL_DECODING_STATUS_CHANGE, XLOG_NEXTOID, XLOG_NOOP, XLOG_OVERWRITE_CONTRECORD, XLOG_PARAMETER_CHANGE, XLOG_RESTORE_POINT, XLOG_SWITCH } from '../../../include/catalog/pg_control.ts';
import { Template1DbOid } from '../../../include/catalog/pg_database_d.ts';
import { PGFILETYPE_DIR, PGFILETYPE_LNK, PGFILETYPE_REG } from '../../../include/common/file_utils.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { B_WAL_RECEIVER, BootstrapProcessing } from '../../../include/miscadmin.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { BLCKSZ, MAXIMUM_ALIGNOF, RELSEG_SIZE, XLOG_BLCKSZ } from '../../../include/pg_config.ts';
import { DEFAULT_XLOG_SEG_SIZE, INDEX_MAX_KEYS, MAXPGPATH, NAMEDATALEN, SLRU_PAGES_PER_SEGMENT } from '../../../include/pg_config_manual.ts';
import { IOCONTEXT_INIT, IOCONTEXT_NORMAL, IOOBJECT_WAL, IOOP_FSYNC, IOOP_WRITE } from '../../../include/pgstat.ts';
import { pg_atomic_uint64 } from '../../../include/port/atomics.ts';
import { instr_time } from '../../../include/portability/instr_time.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { RS_INVAL_IDLE_TIMEOUT, RS_INVAL_WAL_LEVEL, RS_INVAL_WAL_REMOVED } from '../../../include/replication/slot.ts';
import { WalSndWakeupProcessRequests } from '../../../include/replication/walsender.inline.ts';
import { IO_DIRECT_WAL, IO_DIRECT_WAL_INIT, PG_O_DIRECT } from '../../../include/storage/fd.ts';
import { ItemIdData } from '../../../include/storage/itemid.ts';
import { LOBLKSIZE } from '../../../include/storage/large_object.ts';
import { LWLock, LWLockPadded, LWTRANCHE_WAL_INSERT, LW_EXCLUSIVE, LW_SHARED } from '../../../include/storage/lwlock.ts';
import { DELAY_CHKPT_COMPLETE, DELAY_CHKPT_START, PGPROC } from '../../../include/storage/proc.ts';
import { UNLOGGED_RELATION_CLEANUP, UNLOGGED_RELATION_INIT } from '../../../include/storage/reinit.ts';
import { ShmemCallbacks, ShmemStructOpts } from '../../../include/storage/shmem.ts';
import { RunningTransactionsData, SUBXIDS_IN_SUBTRANS } from '../../../include/storage/standby.ts';
import { WL_EXIT_ON_PM_DEATH, WL_LATCH_SET, WL_TIMEOUT } from '../../../include/storage/waiteventset.ts';
import { EINTR, EINVAL, ENOENT, ENOSPC, ERANGE, O_CLOEXEC, O_CREAT, O_DSYNC, O_EXCL, O_RDONLY, O_RDWR, O_SYNC, SIGUSR1, stat_, timeval } from '../../../include/system.ts';
import { DEBUG1, DEBUG2, ERROR, FATAL, LOG } from '../../../include/utils/elog.ts';
import { GUC_ACTION_SET, PGC_INTERNAL, PGC_POSTMASTER, PGC_S_DYNAMIC_DEFAULT, PGC_S_OVERRIDE, config_enum_entry } from '../../../include/utils/guc.ts';
import { set_ps_display } from '../../../include/utils/ps_status.inline.ts';
import { STARTUP_PROGRESS_TIMEOUT } from '../../../include/utils/timeout.ts';
import { pgstat_report_wait_end, pgstat_report_wait_start } from '../../../include/utils/wait_event.inline.ts';
import { WAIT_EVENT_ARCHIVE_CLEANUP_COMMAND, WAIT_EVENT_BACKUP_WAIT_WAL_ARCHIVE, WAIT_EVENT_CHECKPOINT_DELAY_COMPLETE, WAIT_EVENT_CHECKPOINT_DELAY_START, WAIT_EVENT_COMMIT_DELAY, WAIT_EVENT_CONTROL_FILE_READ, WAIT_EVENT_CONTROL_FILE_SYNC, WAIT_EVENT_CONTROL_FILE_WRITE, WAIT_EVENT_RECOVERY_END_COMMAND, WAIT_EVENT_WAL_BOOTSTRAP_SYNC, WAIT_EVENT_WAL_BOOTSTRAP_WRITE, WAIT_EVENT_WAL_COPY_READ, WAIT_EVENT_WAL_COPY_SYNC, WAIT_EVENT_WAL_COPY_WRITE, WAIT_EVENT_WAL_INIT_SYNC, WAIT_EVENT_WAL_INIT_WRITE, WAIT_EVENT_WAL_SYNC, WAIT_EVENT_WAL_SYNC_METHOD_ASSIGN, WAIT_EVENT_WAL_WRITE } from '../../../include/utils/wait_event_types.ts';
import { pg_strcasecmp } from '../../../port/pgstrcasecmp.ts';
import { pg_atomic_fetch_add_u64, pg_atomic_init_u64, pg_atomic_monotonic_advance_u64, pg_atomic_read_membarrier_u64, pg_atomic_read_u64, pg_atomic_write_membarrier_u64, pg_atomic_write_u64 } from '../../../runtime/atomics.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, View, addrOf, alignDown, alignPtr, allocator, and64, asArr, asBigs, asView, bare, copyAs, copyBytes, elemAt, fillAs, getPtr, globalRef, memOf, memcpy, memset, newArray, newBytes, offOf, peek, ptrTo, refAt, reserve, reserved, scalarBox, setArr, setPlain, setPtr, shr64, signed64, sizeof, struct, structArray, typed, viewRef } from '../../../runtime/c.ts';
import { BoolGetDatum, DatumGetBool } from '../../../runtime/datum.ts';
import { catchError, elog, ereport, rethrow, tryEnd, tryStart } from '../../../runtime/error.ts';
import { close, pwrite, read, readlink, stat, unlink, write } from '../../../runtime/io.ts';
import { ceil, errno, set_errno, strcmp, strlcpy, strlen, strncmp, strtoul } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import { CHECK_FOR_INTERRUPTS, SpinLockInit, getpid, kill, pg_memory_barrier, pg_read_barrier, pg_usleep, pg_write_barrier, spinOff, spinOn } from '../../../runtime/process.ts';
import { ferror, fflush, pg_fprintf } from '../../../runtime/stdio.ts';
import { crcOf, pg_comp_crc32c_sb8 } from '../../../runtime/sums.ts';
import { gettimeofday, pg_strong_random, time } from '../../../runtime/sys.ts';
import { testing } from '../../../runtime/testing.ts';
import { pg_localtime } from '../../../timezone/localtime.ts';
import { log_timezone } from '../../../timezone/pgtz.ts';
import { pg_strftime } from '../../../timezone/strftime.ts';
import type { RecoveryState, SessionBackupState, WALAvailability, WalLevel } from '../../../include/access/xlog.ts';
import type { XLogRecData } from '../../../include/access/xlog_internal.ts';
import type { BackupState } from '../../../include/access/xlogbackup.ts';
import type { TimeLineID, XLogRecPtr, XLogSegNo } from '../../../include/access/xlogdefs.ts';
import type { XLogReaderState } from '../../../include/access/xlogreader.ts';
import type { EndOfWalRecoveryInfo } from '../../../include/access/xlogrecovery.ts';
import type { TransactionId } from '../../../include/c.ts';
import type { PGFileType } from '../../../include/common/file_utils.ts';
import type { TimestampTz } from '../../../include/datatype/timestamp.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { pg_time_t } from '../../../include/pgtime.ts';
import type { pg_crc32c } from '../../../include/port/pg_crc32c.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { VirtualTransactionId } from '../../../include/storage/lock.ts';
import type { PROC_HDR } from '../../../include/storage/proc.ts';
import type { ProcNumber } from '../../../include/storage/procnumber.ts';
import type { slock_t } from '../../../include/storage/s_lock.ts';
import type { DIR, dirent } from '../../../include/system.ts';
import type { GucSource } from '../../../include/utils/guc.ts';
import type { config_handle } from '../../../include/utils/guc_tables.ts';
import type { FILE } from '../../../runtime/stdio.ts';

export const NUM_XLOGINSERT_LOCKS = 8;
export const UsableBytesInPage = 8168;
export const BootstrapTimeLineID = 1;

/** Classification of XLogInsertRecord operations. */

export const WALINSERT_NORMAL: number = 0;
export const WALINSERT_SPECIAL_SWITCH: number = 1;
export const WALINSERT_SPECIAL_CHECKPOINT: number = 2;

export type WalInsertClass = number;

export class XLogwrtRqst extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** last byte + 1 to write out */
  get Write(): XLogRecPtr { return this.$m.getUn64(this.$o); }
  set Write(v: XLogRecPtr) { this.$m.setUn64(this.$o, v); }
  /** last byte + 1 to flush */
  get Flush(): XLogRecPtr { return this.$m.getUn64(this.$o + 8); }
  set Flush(v: XLogRecPtr) { this.$m.setUn64(this.$o + 8, v); }
  static of(p: any): XLogwrtRqst { return p === null || p.constructor === XLogwrtRqst ? p : p.$m !== undefined ? new XLogwrtRqst(p.$m, p.$o) : asView(XLogwrtRqst, p); }
  static at(p: Ptr, i: number): XLogwrtRqst { return new XLogwrtRqst(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): XLogwrtRqst { return new XLogwrtRqst(p.$m, p.$o + n); }
  static alloc(n: number = 16): XLogwrtRqst { const o = reserve(n); return new XLogwrtRqst(reserved, o); }
  static palloc(n: number = 16): XLogwrtRqst { const o = allocator.take(allocator.current(), n); return new XLogwrtRqst(reserved, o); }
  static $size = 16;
}

export class XLogwrtResult extends Struct {
  /** last byte + 1 written out */
  Write: XLogRecPtr = 0;
  /** last byte + 1 flushed */
  Flush: XLogRecPtr = 0;
  $copy(s: any): void { this.Write = s.Write; this.Flush = s.Flush; }
  $clear(): void { this.Write = 0; this.Flush = 0; }
  static at(p: XLogwrtResult, i: number): XLogwrtResult { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["Write", 0, "un64", 0], ["Flush", 8, "un64", 0]];
}

/**
 * Inserting to WAL is protected by a small fixed number of WAL insertion
 * locks. To insert to the WAL, you must hold one of the locks - it doesn't
 * matter which one. To lock out other concurrent insertions, you must hold
 * of them. Each WAL insertion lock consists of a lightweight lock, plus an
 * indicator of how far the insertion has progressed (insertingAt).
 *
 * The insertingAt values are read when a process wants to flush WAL from
 * the in-memory buffers to disk, to check that all the insertions to the
 * region the process is about to write out have finished. You could simply
 * wait for all currently in-progress insertions to finish, but the
 * insertingAt indicator allows you to ignore insertions to later in the WAL,
 * so that you only wait for the insertions that are modifying the buffers
 * you're about to write out.
 *
 * This isn't just an optimization. If all the WAL buffers are dirty, an
 * inserter that's holding a WAL insert lock might need to evict an old WAL
 * buffer, which requires flushing the WAL. If it's possible for an inserter
 * to block on another inserter unnecessarily, deadlock can arise when two
 * inserters holding a WAL insert lock wait for each other to finish their
 * insertion.
 *
 * Small WAL records that don't cross a page boundary never update the value,
 * the WAL record is just copied to the page and the lock is released. But
 * to avoid the deadlock-scenario explained above, the indicator is always
 * updated before sleeping while holding an insertion lock.
 *
 * lastImportantAt contains the LSN of the last important WAL record inserted
 * using a given lock. This value is used to detect if there has been
 * important WAL activity since the last time some action, like a checkpoint,
 * was performed - allowing to not repeat the action if not. The LSN is
 * updated for all insertions, unless the XLOG_MARK_UNIMPORTANT flag was
 * set. lastImportantAt is never cleared, only overwritten by the LSN of newer
 * records.  Tracking the WAL activity directly in WALInsertLock has the
 * advantage of not needing any additional locks to update the value.
 */
export class WALInsertLock extends bare(LWLock) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get insertingAt(): pg_atomic_uint64 { return new pg_atomic_uint64(this.$m, this.$o + 16); }
  set insertingAt(v: pg_atomic_uint64) { this.insertingAt.$set(v); }
  get lastImportantAt(): XLogRecPtr { return this.$m.getUn64(this.$o + 24); }
  set lastImportantAt(v: XLogRecPtr) { this.$m.setUn64(this.$o + 24, v); }
  static of(p: any): WALInsertLock { return p === null || p.constructor === WALInsertLock ? p : p.$m !== undefined ? new WALInsertLock(p.$m, p.$o) : asView(WALInsertLock, p); }
  static at(p: Ptr, i: number): WALInsertLock { return new WALInsertLock(p.$m, p.$o + i * 32); }
  static from(p: Ptr, n: number): WALInsertLock { return new WALInsertLock(p.$m, p.$o + n); }
  static alloc(n: number = 32): WALInsertLock { const o = reserve(n); return new WALInsertLock(reserved, o); }
  static palloc(n: number = 32): WALInsertLock { const o = allocator.take(allocator.current(), n); return new WALInsertLock(reserved, o); }
  static $size = 32;
}

/**
 * All the WAL insertion locks are allocated as an array in shared memory. We
 * force the array stride to be a power of 2, which saves a few cycles in
 * indexing, but more importantly also ensures that individual slots don't
 * cross cache line boundaries. (Of course, we have to also ensure that the
 * array start address is suitably aligned.)
 */
export class WALInsertLockPadded extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get l(): WALInsertLock { return new WALInsertLock(this.$m, this.$o); }
  set l(v: WALInsertLock) { this.l.$set(v); }
  pad$at(i: number): number { return this.$m.getI8(this.$o + i); }
  pad$put(i: number, v: number): number { this.$m.setI8(this.$o + i, v); return v; }
  get pad(): Ptr { return new Ptr(this.$m, this.$o); }
  set pad(v: Ptr) { setArr(this.pad, v, 128); }
  static of(p: any): WALInsertLockPadded { return p === null || p.constructor === WALInsertLockPadded ? p : p.$m !== undefined ? new WALInsertLockPadded(p.$m, p.$o) : asView(WALInsertLockPadded, p); }
  static at(p: Ptr, i: number): WALInsertLockPadded { return new WALInsertLockPadded(p.$m, p.$o + i * 128); }
  static from(p: Ptr, n: number): WALInsertLockPadded { return new WALInsertLockPadded(p.$m, p.$o + n); }
  static alloc(n: number = 128): WALInsertLockPadded { const o = reserve(n); return new WALInsertLockPadded(reserved, o); }
  static palloc(n: number = 128): WALInsertLockPadded { const o = allocator.take(allocator.current(), n); return new WALInsertLockPadded(reserved, o); }
  static $size = 128;
}

/** Shared state data for WAL insertion. */
export class XLogCtlInsert extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** protects CurrBytePos and PrevBytePos */
  get insertpos_lck(): slock_t { return this.$m.getI32(this.$o); }
  set insertpos_lck(v: slock_t) { this.$m.setI32(this.$o, v); }
  get CurrBytePos(): XLogRecPtr { return this.$m.getUn64(this.$o + 8); }
  set CurrBytePos(v: XLogRecPtr) { this.$m.setUn64(this.$o + 8, v); }
  get PrevBytePos(): XLogRecPtr { return this.$m.getUn64(this.$o + 16); }
  set PrevBytePos(v: XLogRecPtr) { this.$m.setUn64(this.$o + 16, v); }
  pad$at(i: number): number { return this.$m.getI8(this.$o + 24 + i); }
  pad$put(i: number, v: number): number { this.$m.setI8(this.$o + 24 + i, v); return v; }
  get pad(): Ptr { return new Ptr(this.$m, this.$o + 24); }
  set pad(v: Ptr) { setArr(this.pad, v, 128); }
  /** current redo point for insertions */
  get RedoRecPtr(): XLogRecPtr { return this.$m.getUn64(this.$o + 152); }
  set RedoRecPtr(v: XLogRecPtr) { this.$m.setUn64(this.$o + 152, v); }
  get fullPageWrites(): boolean { return this.$m.getBool(this.$o + 160); }
  set fullPageWrites(v: boolean) { this.$m.setBool(this.$o + 160, v); }
  get runningBackups(): number { return this.$m.getI32(this.$o + 164); }
  set runningBackups(v: number) { this.$m.setI32(this.$o + 164, v); }
  get lastBackupStart(): XLogRecPtr { return this.$m.getUn64(this.$o + 168); }
  set lastBackupStart(v: XLogRecPtr) { this.$m.setUn64(this.$o + 168, v); }
  get WALInsertLocks(): WALInsertLockPadded { return getPtr(this.$m, this.$o + 176, WALInsertLockPadded) as any; }
  set WALInsertLocks(v: WALInsertLockPadded) { setPtr(this.$m, this.$o + 176, v); }
  static of(p: any): XLogCtlInsert { return p === null || p.constructor === XLogCtlInsert ? p : p.$m !== undefined ? new XLogCtlInsert(p.$m, p.$o) : asView(XLogCtlInsert, p); }
  static at(p: Ptr, i: number): XLogCtlInsert { return new XLogCtlInsert(p.$m, p.$o + i * 184); }
  static from(p: Ptr, n: number): XLogCtlInsert { return new XLogCtlInsert(p.$m, p.$o + n); }
  static alloc(n: number = 184): XLogCtlInsert { const o = reserve(n); return new XLogCtlInsert(reserved, o); }
  static palloc(n: number = 184): XLogCtlInsert { const o = allocator.take(allocator.current(), n); return new XLogCtlInsert(reserved, o); }
  static $size = 184;
}

/** Total shared-memory state for XLOG. */
export class XLogCtlData extends bare(XLogCtlInsert) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get LogwrtRqst(): XLogwrtRqst { return new XLogwrtRqst(this.$m, this.$o + 184); }
  set LogwrtRqst(v: XLogwrtRqst) { this.LogwrtRqst.$set(v); }
  /** a recent copy of Insert->RedoRecPtr */
  get RedoRecPtr_(): XLogRecPtr { return this.$m.getUn64(this.$o + 200); }
  set RedoRecPtr_(v: XLogRecPtr) { this.$m.setUn64(this.$o + 200, v); }
  /** LSN of newest async commit/abort */
  get asyncXactLSN(): XLogRecPtr { return this.$m.getUn64(this.$o + 208); }
  set asyncXactLSN(v: XLogRecPtr) { this.$m.setUn64(this.$o + 208, v); }
  /** oldest LSN needed by any slot */
  get replicationSlotMinLSN(): XLogRecPtr { return this.$m.getUn64(this.$o + 216); }
  set replicationSlotMinLSN(v: XLogRecPtr) { this.$m.setUn64(this.$o + 216, v); }
  /** latest removed/recycled XLOG segment */
  get lastRemovedSegNo(): XLogSegNo { return this.$m.getUn64(this.$o + 224); }
  set lastRemovedSegNo(v: XLogSegNo) { this.$m.setUn64(this.$o + 224, v); }
  get unloggedLSN(): pg_atomic_uint64 { return new pg_atomic_uint64(this.$m, this.$o + 232); }
  set unloggedLSN(v: pg_atomic_uint64) { this.unloggedLSN.$set(v); }
  get lastSegSwitchTime(): pg_time_t { return this.$m.getN64(this.$o + 240); }
  set lastSegSwitchTime(v: pg_time_t) { this.$m.setN64(this.$o + 240, v); }
  get lastSegSwitchLSN(): XLogRecPtr { return this.$m.getUn64(this.$o + 248); }
  set lastSegSwitchLSN(v: XLogRecPtr) { this.$m.setUn64(this.$o + 248, v); }
  /** last byte + 1 inserted to buffers */
  get logInsertResult(): pg_atomic_uint64 { return new pg_atomic_uint64(this.$m, this.$o + 256); }
  set logInsertResult(v: pg_atomic_uint64) { this.logInsertResult.$set(v); }
  /** last byte + 1 written out */
  get logWriteResult(): pg_atomic_uint64 { return new pg_atomic_uint64(this.$m, this.$o + 264); }
  set logWriteResult(v: pg_atomic_uint64) { this.logWriteResult.$set(v); }
  /** last byte + 1 flushed */
  get logFlushResult(): pg_atomic_uint64 { return new pg_atomic_uint64(this.$m, this.$o + 272); }
  set logFlushResult(v: pg_atomic_uint64) { this.logFlushResult.$set(v); }
  get InitializedUpTo(): XLogRecPtr { return this.$m.getUn64(this.$o + 280); }
  set InitializedUpTo(v: XLogRecPtr) { this.$m.setUn64(this.$o + 280, v); }
  /** buffers for unwritten XLOG pages */
  get pages(): Ptr { return getPtr(this.$m, this.$o + 288, Ptr) as any; }
  set pages(v: Ptr) { setPtr(this.$m, this.$o + 288, v); }
  /** 1st byte ptr-s + XLOG_BLCKSZ */
  get xlblocks(): pg_atomic_uint64 { return getPtr(this.$m, this.$o + 296, pg_atomic_uint64) as any; }
  set xlblocks(v: pg_atomic_uint64) { setPtr(this.$m, this.$o + 296, v); }
  /** highest allocated xlog buffer index */
  get XLogCacheBlck(): number { return this.$m.getI32(this.$o + 304); }
  set XLogCacheBlck(v: number) { this.$m.setI32(this.$o + 304, v); }
  get InsertTimeLineID(): TimeLineID { return this.$m.getU32(this.$o + 308); }
  set InsertTimeLineID(v: TimeLineID) { this.$m.setU32(this.$o + 308, v); }
  get PrevTimeLineID(): TimeLineID { return this.$m.getU32(this.$o + 312); }
  set PrevTimeLineID(v: TimeLineID) { this.$m.setU32(this.$o + 312, v); }
  get SharedRecoveryState(): RecoveryState { return this.$m.getI32(this.$o + 316); }
  set SharedRecoveryState(v: RecoveryState) { this.$m.setI32(this.$o + 316, v); }
  get InstallXLogFileSegmentActive(): boolean { return this.$m.getBool(this.$o + 320); }
  set InstallXLogFileSegmentActive(v: boolean) { this.$m.setBool(this.$o + 320, v); }
  get WalWriterSleeping(): boolean { return this.$m.getBool(this.$o + 321); }
  set WalWriterSleeping(v: boolean) { this.$m.setBool(this.$o + 321, v); }
  get lastCheckPointRecPtr(): XLogRecPtr { return this.$m.getUn64(this.$o + 328); }
  set lastCheckPointRecPtr(v: XLogRecPtr) { this.$m.setUn64(this.$o + 328, v); }
  get lastCheckPointEndPtr(): XLogRecPtr { return this.$m.getUn64(this.$o + 336); }
  set lastCheckPointEndPtr(v: XLogRecPtr) { this.$m.setUn64(this.$o + 336, v); }
  get lastCheckPoint(): CheckPoint { return new CheckPoint(this.$m, this.$o + 344); }
  set lastCheckPoint(v: CheckPoint) { this.lastCheckPoint.$set(v); }
  get lastFpwDisableRecPtr(): XLogRecPtr { return this.$m.getUn64(this.$o + 440); }
  set lastFpwDisableRecPtr(v: XLogRecPtr) { this.$m.setUn64(this.$o + 440, v); }
  /** locks shared variables shown above */
  get info_lck(): slock_t { return this.$m.getI32(this.$o + 448); }
  set info_lck(v: slock_t) { this.$m.setI32(this.$o + 448, v); }
  static of(p: any): XLogCtlData { return p === null || p.constructor === XLogCtlData ? p : p.$m !== undefined ? new XLogCtlData(p.$m, p.$o) : asView(XLogCtlData, p); }
  static at(p: Ptr, i: number): XLogCtlData { return new XLogCtlData(p.$m, p.$o + i * 456); }
  static from(p: Ptr, n: number): XLogCtlData { return new XLogCtlData(p.$m, p.$o + n); }
  static alloc(n: number = 456): XLogCtlData { const o = reserve(n); return new XLogCtlData(reserved, o); }
  static palloc(n: number = 456): XLogCtlData { const o = allocator.take(allocator.current(), n); return new XLogCtlData(reserved, o); }
  static $size = 456;
}

/** For error reports. */
const $c = 'xlog.c';

// timeline ID to be used when bootstrapping
// User-settable parameters
export let max_wal_size_mb: number = 1024; // 1 GB
export function set_max_wal_size_mb(v: number): number { return (max_wal_size_mb = v); }

export let min_wal_size_mb: number = 80; // 80 MB
export function set_min_wal_size_mb(v: number): number { return (min_wal_size_mb = v); }

export let wal_keep_size_mb: number = 0;
export function set_wal_keep_size_mb(v: number): number { return (wal_keep_size_mb = v); }

export let XLOGbuffers: number = -1;
export function set_XLOGbuffers(v: number): number { return (XLOGbuffers = v); }

export let XLogArchiveTimeout: number = 0;
export function set_XLogArchiveTimeout(v: number): number { return (XLogArchiveTimeout = v); }

export let XLogArchiveMode: number = ARCHIVE_MODE_OFF;
export function set_XLogArchiveMode(v: number): number { return (XLogArchiveMode = v); }

export let XLogArchiveCommand: Ptr = null;
export function set_XLogArchiveCommand(v: Ptr): Ptr { return (XLogArchiveCommand = v); }

export let EnableHotStandby: boolean = false;
export function set_EnableHotStandby(v: boolean): boolean { return (EnableHotStandby = v); }

export let fullPageWrites: boolean = true;
export function set_fullPageWrites(v: boolean): boolean { return (fullPageWrites = v); }

export let wal_log_hints: boolean = false;
export function set_wal_log_hints(v: boolean): boolean { return (wal_log_hints = v); }

export let wal_compression: number = WAL_COMPRESSION_NONE;
export function set_wal_compression(v: number): number { return (wal_compression = v); }

export let wal_consistency_checking_string: Ptr = null;
export function set_wal_consistency_checking_string(v: Ptr): Ptr { return (wal_consistency_checking_string = v); }

export let wal_consistency_checking: Arr<boolean> = null;
export function set_wal_consistency_checking(v: Arr<boolean>): Arr<boolean> { return (wal_consistency_checking = v); }

export let wal_init_zero: boolean = true;
export function set_wal_init_zero(v: boolean): boolean { return (wal_init_zero = v); }

export let wal_recycle: boolean = true;
export function set_wal_recycle(v: boolean): boolean { return (wal_recycle = v); }

export let log_checkpoints: boolean = true;
export function set_log_checkpoints(v: boolean): boolean { return (log_checkpoints = v); }

export let wal_sync_method: number = DEFAULT_WAL_SYNC_METHOD;
export function set_wal_sync_method(v: number): number { return (wal_sync_method = v); }

export let wal_level: number = WAL_LEVEL_REPLICA;
export function set_wal_level(v: number): number { return (wal_level = v); }

export let CommitDelay: number = 0; // precommit delay in microseconds
export function set_CommitDelay(v: number): number { return (CommitDelay = v); }

export let CommitSiblings: number = 5; // # concurrent xacts needed to sleep
export function set_CommitSiblings(v: number): number { return (CommitSiblings = v); }

export let wal_retrieve_retry_interval: number = 5000;
export function set_wal_retrieve_retry_interval(v: number): number { return (wal_retrieve_retry_interval = v); }

export let max_slot_wal_keep_size_mb: number = -1;
export function set_max_slot_wal_keep_size_mb(v: number): number { return (max_slot_wal_keep_size_mb = v); }

export let wal_decode_buffer_size: number = 524288;
export function set_wal_decode_buffer_size(v: number): number { return (wal_decode_buffer_size = v); }

export let track_wal_io_timing: boolean = false;
export function set_track_wal_io_timing(v: boolean): boolean { return (track_wal_io_timing = v); }

export let wal_segment_size: number = DEFAULT_XLOG_SEG_SIZE;
export function set_wal_segment_size(v: number): number { return (wal_segment_size = v); }

// Number of WAL insertion locks to use. A higher value allows more insertions
// to happen concurrently, but adds some CPU overhead to flushing the WAL,
// which needs to iterate all the locks.
// Max distance from last checkpoint, before triggering a new xlog-based
// checkpoint.
export let CheckPointSegments: number = 0;
export function set_CheckPointSegments(v: number): number { return (CheckPointSegments = v); }

// Estimated distance between checkpoints, in bytes
export let CheckPointDistanceEstimate: number = 0;
export function set_CheckPointDistanceEstimate(v: number): number { return (CheckPointDistanceEstimate = v); }

export let PrevCheckPointDistance: number = 0;
export function set_PrevCheckPointDistance(v: number): number { return (PrevCheckPointDistance = v); }

// Track whether there were any deferred checks for custom resource managers
// specified in wal_consistency_checking.
export let check_wal_consistency_checking_deferred: boolean = false;
export function set_check_wal_consistency_checking_deferred(v: boolean): boolean { return (check_wal_consistency_checking_deferred = v); }

// GUC support
export const wal_sync_method_options: config_enum_entry[] = structArray(config_enum_entry, 5, [{ name: $("fsync"), val: WAL_SYNC_METHOD_FSYNC, hidden: false }, { name: $("fdatasync"), val: WAL_SYNC_METHOD_FDATASYNC, hidden: false }, { name: $("open_sync"), val: WAL_SYNC_METHOD_OPEN, hidden: false }, { name: $("open_datasync"), val: WAL_SYNC_METHOD_OPEN_DSYNC, hidden: false }, { name: null, val: 0, hidden: false }]);

// Although only "on", "off", and "always" are documented,
// we accept all the likely variants of "on" and "off".
export const archive_mode_options: config_enum_entry[] = structArray(config_enum_entry, 10, [{ name: $("always"), val: ARCHIVE_MODE_ALWAYS, hidden: false }, { name: $("on"), val: ARCHIVE_MODE_ON, hidden: false }, { name: $("off"), val: ARCHIVE_MODE_OFF, hidden: false }, { name: $("true"), val: ARCHIVE_MODE_ON, hidden: true }, { name: $("false"), val: ARCHIVE_MODE_OFF, hidden: true }, { name: $("yes"), val: ARCHIVE_MODE_ON, hidden: true }, { name: $("no"), val: ARCHIVE_MODE_OFF, hidden: true }, { name: $("1"), val: ARCHIVE_MODE_ON, hidden: true }, { name: $("0"), val: ARCHIVE_MODE_OFF, hidden: true }, { name: null, val: 0, hidden: false }]);

// Statistics for current checkpoint are collected in this global struct.
// Because only the checkpointer or a stand-alone backend can perform
// checkpoints, this will be unused in normal backends.
export const CheckpointStats: CheckpointStatsData = new CheckpointStatsData();

// During recovery, lastFullPageWrites keeps track of full_page_writes that
// the replayed WAL records indicate. It's initialized with full_page_writes
// that the recovery starting checkpoint record indicates, and then updated
// each time XLOG_FPW_CHANGE record is replayed.
export let lastFullPageWrites: boolean = false;
export function set_lastFullPageWrites(v: boolean): boolean { return (lastFullPageWrites = v); }

// Local copy of the state tracked by SharedRecoveryState in shared memory,
// It is false if SharedRecoveryState is RECOVERY_STATE_DONE.  True actually
// means "not known, need to check the shared state".
export let LocalRecoveryInProgress: boolean = true;
export function set_LocalRecoveryInProgress(v: boolean): boolean { return (LocalRecoveryInProgress = v); }

// Local state for XLogInsertAllowed():
//   1: unconditionally allowed to insert XLOG
//   0: unconditionally not allowed to insert XLOG
//   -1: must check RecoveryInProgress(); disallow until it is false
// Most processes start with -1 and transition to 1 after seeing that recovery
// is not in progress.  But we can also force the value for special cases.
// The coding in XLogInsertAllowed() depends on the first two of these states
// being numerically the same as bool true and false.
export let LocalXLogInsertAllowed: number = -1;
export function set_LocalXLogInsertAllowed(v: number): number { return (LocalXLogInsertAllowed = v); }

// ProcLastRecPtr points to the start of the last XLOG record inserted by the
// current backend.  It is updated for all inserts.  XactLastRecEnd points to
// end+1 of the last record, and is reset when we end a top-level transaction,
// or start a new one; so it can be used to tell if the current transaction has
// created any XLOG records.
//
// While in parallel mode, this may not be fully up to date.  When committing,
// a transaction can assume this covers all xlog records written either by the
// user backend or by any parallel worker which was present at any point during
// the transaction.  But when aborting, or when still in parallel mode, other
// parallel backends may have written WAL records at later LSNs than the value
// stored here.  The parallel leader advances its own copy, when necessary,
// in WaitForParallelWorkersToFinish.
export let ProcLastRecPtr: XLogRecPtr = InvalidXLogRecPtr;
export function set_ProcLastRecPtr(v: XLogRecPtr): XLogRecPtr { return (ProcLastRecPtr = v); }

export let XactLastRecEnd: XLogRecPtr = InvalidXLogRecPtr;
export function set_XactLastRecEnd(v: XLogRecPtr): XLogRecPtr { return (XactLastRecEnd = v); }

export let XactLastCommitEnd: XLogRecPtr = InvalidXLogRecPtr;
export function set_XactLastCommitEnd(v: XLogRecPtr): XLogRecPtr { return (XactLastCommitEnd = v); }

// RedoRecPtr is this backend's local copy of the REDO record pointer
// (which is almost but not quite the same as a pointer to the most recent
// CHECKPOINT record).  We update this from the shared-memory copy,
// XLogCtl->Insert.RedoRecPtr, whenever we can safely do so (ie, when we
// hold an insertion lock).  See XLogInsertRecord for details.  We are also
// allowed to update from XLogCtl->RedoRecPtr if we hold the info_lck;
// see GetRedoRecPtr.
//
// NB: Code that uses this variable must be prepared not only for the
// possibility that it may be arbitrarily out of date, but also for the
// possibility that it might be set to InvalidXLogRecPtr. We used to
// initialize it as a side effect of the first call to RecoveryInProgress(),
// which meant that most code that might use it could assume that it had a
// real if perhaps stale value. That's no longer the case.
export let RedoRecPtr: XLogRecPtr = 0;
export function set_RedoRecPtr(v: XLogRecPtr): XLogRecPtr { return (RedoRecPtr = v); }

// doPageWrites is this backend's local copy of (fullPageWrites ||
// runningBackups > 0).  It is used together with RedoRecPtr to decide whether
// a full-page image of a page need to be taken.
//
// NB: Initially this is false, and there's no guarantee that it will be
// initialized to any other value before it is first used. Any code that
// makes use of it must recheck the value after obtaining a WALInsertLock,
// and respond appropriately if it turns out that the previous value wasn't
// accurate.
export let doPageWrites: boolean = false;
export function set_doPageWrites(v: boolean): boolean { return (doPageWrites = v); }

// Shared-memory data structures for XLOG control
//
// LogwrtRqst indicates a byte position that we need to write and/or fsync
// the log up to (all records before that point must be written or fsynced).
// The positions already written/fsynced are maintained in logWriteResult
// and logFlushResult using atomic access.
// In addition to the shared variable, each backend has a private copy of
// both in LogwrtResult, which is updated when convenient.
//
// The request bookkeeping is simpler: there is a shared XLogCtl->LogwrtRqst
// (protected by info_lck), but we don't need to cache any copies of it.
//
// info_lck is only held long enough to read/update the protected variables,
// so it's a plain spinlock.  The other locks are held longer (potentially
// over I/O operations), so we use LWLocks for them.  These locks are:
//
// WALBufMappingLock: must be held to replace a page in the WAL buffer cache.
// It is only held while initializing and changing the mapping.  If the
// contents of the buffer being replaced haven't been written yet, the mapping
// lock is released while the write is done, and reacquired afterwards.
//
// WALWriteLock: must be held to write WAL buffers to disk (XLogWrite or
// XLogFlush).
//
// ControlFileLock: must be held to read/update control file or create
// new log file.
// last byte + 1 to write out
// last byte + 1 to flush
// last byte + 1 written out
// last byte + 1 flushed
// Inserting to WAL is protected by a small fixed number of WAL insertion
// locks. To insert to the WAL, you must hold one of the locks - it doesn't
// matter which one. To lock out other concurrent insertions, you must hold
// of them. Each WAL insertion lock consists of a lightweight lock, plus an
// indicator of how far the insertion has progressed (insertingAt).
//
// The insertingAt values are read when a process wants to flush WAL from
// the in-memory buffers to disk, to check that all the insertions to the
// region the process is about to write out have finished. You could simply
// wait for all currently in-progress insertions to finish, but the
// insertingAt indicator allows you to ignore insertions to later in the WAL,
// so that you only wait for the insertions that are modifying the buffers
// you're about to write out.
//
// This isn't just an optimization. If all the WAL buffers are dirty, an
// inserter that's holding a WAL insert lock might need to evict an old WAL
// buffer, which requires flushing the WAL. If it's possible for an inserter
// to block on another inserter unnecessarily, deadlock can arise when two
// inserters holding a WAL insert lock wait for each other to finish their
// insertion.
//
// Small WAL records that don't cross a page boundary never update the value,
// the WAL record is just copied to the page and the lock is released. But
// to avoid the deadlock-scenario explained above, the indicator is always
// updated before sleeping while holding an insertion lock.
//
// lastImportantAt contains the LSN of the last important WAL record inserted
// using a given lock. This value is used to detect if there has been
// important WAL activity since the last time some action, like a checkpoint,
// was performed - allowing to not repeat the action if not. The LSN is
// updated for all insertions, unless the XLOG_MARK_UNIMPORTANT flag was
// set. lastImportantAt is never cleared, only overwritten by the LSN of newer
// records.  Tracking the WAL activity directly in WALInsertLock has the
// advantage of not needing any additional locks to update the value.
// All the WAL insertion locks are allocated as an array in shared memory. We
// force the array stride to be a power of 2, which saves a few cycles in
// indexing, but more importantly also ensures that individual slots don't
// cross cache line boundaries. (Of course, we have to also ensure that the
// array start address is suitably aligned.)
// Session status of running backup, used for sanity checks in SQL-callable
// functions to start and stop backups.
export let sessionBackupState: SessionBackupState = SESSION_BACKUP_NONE;
export function set_sessionBackupState(v: SessionBackupState): SessionBackupState { return (sessionBackupState = v); }

// Shared state data for WAL insertion.
// protects CurrBytePos and PrevBytePos
// CurrBytePos is the end of reserved WAL. The next record will be
// inserted at that position. PrevBytePos is the start position of the
// previously inserted (or rather, reserved) record - it is copied to the
// prev-link of the next record. These are stored as "usable byte
// positions" rather than XLogRecPtrs (see XLogBytePosToRecPtr()).
// Make sure the above heavily-contended spinlock and byte positions are
// on their own cache line. In particular, the RedoRecPtr and full page
// write variables below should be on a different cache line. They are
// read on every WAL insertion, but updated rarely, and we don't want
// those reads to steal the cache line containing Curr/PrevBytePos.
// fullPageWrites is the authoritative value used by all backends to
// determine whether to write full-page image to WAL. This shared value,
// instead of the process-local fullPageWrites, is required because, when
// full_page_writes is changed by SIGHUP, we must WAL-log it before it
// actually affects WAL-logging by backends.  Checkpointer sets at startup
// or after SIGHUP.
//
// To read these fields, you must hold an insertion lock. To modify them,
// you must hold ALL the locks.
// current redo point for insertions
// runningBackups is a counter indicating the number of backups currently
// in progress. lastBackupStart is the latest checkpoint redo location
// used as a starting point for an online backup.
// WAL insertion locks.
// Total shared-memory state for XLOG.
// Protected by info_lck:
// a recent copy of Insert->RedoRecPtr
// LSN of newest async commit/abort
// oldest LSN needed by any slot
// latest removed/recycled XLOG segment
// Fake LSN counter, for unlogged relations.
// Time and LSN of last xlog segment switch. Protected by WALWriteLock.
// These are accessed using atomics -- info_lck not needed
// last byte + 1 inserted to buffers
// last byte + 1 written out
// last byte + 1 flushed
// Latest initialized page in the cache (last byte position + 1).
//
// To change the identity of a buffer (and InitializedUpTo), you need to
// hold WALBufMappingLock.  To change the identity of a buffer that's
// still dirty, the old page needs to be written out first, and for that
// you need WALWriteLock, and you need to ensure that there are no
// in-progress insertions to the page by calling
// WaitXLogInsertionsToFinish().
// These values do not change after startup, although the pointed-to pages
// and xlblocks values certainly do.  xlblocks values are protected by
// WALBufMappingLock.
// buffers for unwritten XLOG pages
// 1st byte ptr-s + XLOG_BLCKSZ
// highest allocated xlog buffer index
// InsertTimeLineID is the timeline into which new WAL is being inserted
// and flushed. It is zero during recovery, and does not change once set.
//
// If we create a new timeline when the system was started up,
// PrevTimeLineID is the old timeline's ID that we forked off from.
// Otherwise it's equal to InsertTimeLineID.
//
// We set these fields while holding info_lck. Most that reads these
// values knows that recovery is no longer in progress and so can safely
// read the value without a lock, but code that could be run either during
// or after recovery can take info_lck while reading these values.
// SharedRecoveryState indicates if we're still in crash or archive
// recovery.  Protected by info_lck.
// InstallXLogFileSegmentActive indicates whether the checkpointer should
// arrange for future segments by recycling and/or PreallocXlogFiles().
// Protected by ControlFileLock.  Only the startup process changes it.  If
// true, anyone can use InstallXLogFileSegment().  If false, the startup
// process owns the exclusive right to install segments, by reading from
// the archive and possibly replacing existing files.
// WalWriterSleeping indicates whether the WAL writer is currently in
// low-power mode (and hence should be nudged if an async commit occurs).
// Protected by info_lck.
// During recovery, we keep a copy of the latest checkpoint record here.
// lastCheckPointRecPtr points to start of checkpoint record and
// lastCheckPointEndPtr points to end+1 of checkpoint record.  Used by the
// checkpointer when it wants to create a restartpoint.
//
// Protected by info_lck.
// lastFpwDisableRecPtr points to the start of the last replayed
// XLOG_FPW_CHANGE record that instructs full_page_writes is disabled.
// locks shared variables shown above
// Classification of XLogInsertRecord operations.
export let XLogCtl: XLogCtlData = null;
export function set_XLogCtl(v: XLogCtlData): XLogCtlData { return (XLogCtl = v); }

// a private copy of XLogCtl->Insert.WALInsertLocks, for convenience
export let WALInsertLocks: WALInsertLockPadded = null;
export function set_WALInsertLocks(v: WALInsertLockPadded): WALInsertLockPadded { return (WALInsertLocks = v); }

// We maintain an image of pg_control in shared memory.
export let LocalControlFile: ControlFileData = null;
export function set_LocalControlFile(v: ControlFileData): ControlFileData { return (LocalControlFile = v); }

export let ControlFile: ControlFileData = null;
export function set_ControlFile(v: ControlFileData): ControlFileData { return (ControlFile = v); }

export const XLOGShmemCallbacks: ShmemCallbacks = struct(ShmemCallbacks, { request_fn: XLOGShmemRequest, init_fn: XLOGShmemInit, attach_fn: XLOGShmemAttach });

// Calculate the amount of space left on the page after 'endptr'. Beware
// multiple evaluation!
// Macro to advance to next buffer index.
// XLogRecPtrToBufIdx returns the index of the WAL buffer that holds, or
// would hold if it was in cache, the page containing 'recptr'.
// These are the number of bytes in a WAL page usable for WAL data.
// Convert values of GUCs measured in megabytes to equiv. segment count.
// Rounds down.
// The number of bytes in a WAL segment usable for WAL data.
export let UsableBytesInSegment: number = 0;
export function set_UsableBytesInSegment(v: number): number { return (UsableBytesInSegment = v); }

// Private, possibly out-of-date copy of shared LogwrtResult.
// See discussion above.
export const LogwrtResult: XLogwrtResult = struct(XLogwrtResult, { Write: 0, Flush: 0 });

// True if this process has published primary-flush progress that has not yet
// been reported to primary-flush waiters.
export let primaryFlushWakeupPending: boolean = false;
export function set_primaryFlushWakeupPending(v: boolean): boolean { return (primaryFlushWakeupPending = v); }

// Update local copy of shared XLogCtl->log{Write,Flush}Result
//
// It's critical that Flush always trails Write, so the order of the reads is
// important, as is the barrier.  See also XLogWrite.

/**
 * Process a primary-flush wakeup requested by XLogWrite().  The caller must
 * not hold WALWriteLock or any WAL insertion lock.
 */
export function PrimaryFlushWakeupProcessRequests(): void {
  if (primaryFlushWakeupPending) {
    // Clear the process-local request before satisfying it.
    primaryFlushWakeupPending = false;
    // XLogWrite() published this frontier before setting the request.
    WaitLSNWakeup(WAIT_LSN_TYPE_PRIMARY_FLUSH, LogwrtResult.Flush);
  }
}

// openLogFile is -1 or a kernel FD for an open log file segment.
// openLogSegNo identifies the segment, and openLogTLI the corresponding TLI.
// These variables are only used to write the XLOG, and so will normally refer
// to the active segment.
//
// Note: call Reserve/ReleaseExternalFD to track consumption of this FD.
export let openLogFile: number = -1;
export function set_openLogFile(v: number): number { return (openLogFile = v); }

export let openLogSegNo: XLogSegNo = 0;
export function set_openLogSegNo(v: XLogSegNo): XLogSegNo { return (openLogSegNo = v); }

export let openLogTLI: TimeLineID = 0;
export function set_openLogTLI(v: TimeLineID): TimeLineID { return (openLogTLI = v); }

// Local copies of equivalent fields in the control file.  When running
// crash recovery, LocalMinRecoveryPoint is set to InvalidXLogRecPtr as we
// expect to replay all the WAL available, and updateMinRecoveryPoint is
// switched to false to prevent any updates while replaying records.
// Those values are kept consistent as long as crash recovery runs.
export let LocalMinRecoveryPoint: XLogRecPtr = 0;
export function set_LocalMinRecoveryPoint(v: XLogRecPtr): XLogRecPtr { return (LocalMinRecoveryPoint = v); }

export let updateMinRecoveryPoint: boolean = true;
export function set_updateMinRecoveryPoint(v: boolean): boolean { return (updateMinRecoveryPoint = v); }

// For WALInsertLockAcquire/Release functions
export let MyLockNo: number = 0;
export function set_MyLockNo(v: number): number { return (MyLockNo = v); }

export let holdingAllLocks: boolean = false;
export function set_holdingAllLocks(v: boolean): boolean { return (holdingAllLocks = v); }

/**
 * Insert an XLOG record represented by an already-constructed chain of data
 * chunks.  This is a low-level routine; to construct the WAL record header
 * and data, use the higher-level routines in xloginsert.c.
 *
 * If 'fpw_lsn' is valid, it is the oldest LSN among the pages that this
 * WAL record applies to, that were not included in the record as full page
 * images.  If fpw_lsn <= RedoRecPtr, the function does not perform the
 * insertion and returns InvalidXLogRecPtr.  The caller can then recalculate
 * which pages need a full-page image, and retry.  If fpw_lsn is invalid, the
 * record is always inserted.
 *
 * 'flags' gives more in-depth control on the record being inserted. See
 * XLogSetRecordFlags() for details.
 *
 * 'topxid_included' tells whether the top-transaction id is logged along with
 * current subtransaction. See XLogRecordAssemble().
 *
 * The first XLogRecData in the chain must be for the record header, and its
 * data must be MAXALIGNed.  XLogInsertRecord fills in the xl_prev and
 * xl_crc fields in the header, the rest of the header must already be filled
 * by the caller.
 *
 * Returns XLOG pointer to end of record (beginning of next record).
 * This can be used as LSN for data pages affected by the logged action.
 * (LSN is the XLOG point up to which the XLOG must be flushed to disk
 * before the data page can be written out.  This implements the basic
 * WAL rule "write the log before the data".)
 */
export function XLogInsertRecord(rdata: XLogRecData, fpw_lsn: XLogRecPtr, flags: number, num_fpi: number, fpi_bytes: number, topxid_included: boolean): XLogRecPtr {
  const head = rdata.data, hm = head.$m, ho = head.$o;
  if (hm.u8[ho + 17] !== RM_XLOG_ID && !topxid_included && XLogInsertAllowed()) {
    const c = XLogCtl.$m, i = XLogCtl.$o, dv = hm.dv, len = dv.getUint32(ho, true), before = doPageWrites;
    set_CritSectionCount(CritSectionCount + 1);
    WALInsertLockAcquire();
    // Check to see if my copy of RedoRecPtr is out of date, and the full-page writes too
    const redo = c.getUn64(i + 152);
    if (RedoRecPtr !== redo) {
      RedoRecPtr = redo;
    }
    doPageWrites = c.u8[i + 160] !== 0 || c.dv.getInt32(i + 164, true) > 0;
    if (doPageWrites && (!before || (fpw_lsn !== 0 && fpw_lsn <= redo))) {
      // Oops, some buffer now needs to be backed up that the caller didn't back up. Start over.
      WALInsertLockRelease();
      set_CritSectionCount(CritSectionCount - 1);
      return InvalidXLogRecPtr;
    }
    // Reserve space for the record in the WAL. This also sets the xl_prev pointer.
    spinOn(c, i);
    const from = c.getUn64(i + 8), to = from + ((len + 7) & ~7), last = c.getUn64(i + 16);
    c.setUn64(i + 8, to);
    c.setUn64(i + 16, from);
    spinOff(c, i);
    const start = XLogBytePosToRecPtr(from), end = XLogBytePosToEndRecPtr(to);
    hm.setUn64(ho + 8, XLogBytePosToRecPtr(last));
    // Now that xl_prev has been filled in, calculate CRC of the record header.
    dv.setUint32(ho + 20, ~crcOf(dv.getUint32(ho + 20, true), hm, ho, 20), true);
    // All the record data, including the header, is now ready to be inserted.
    CopyXLogRecordToWAL(len, false, rdata, start, end, XLogCtl.InsertTimeLineID);
    // Unless record is flagged as not important, update LSN of last important
    // record in the current slot.
    if ((flags & XLOG_MARK_UNIMPORTANT) === 0) {
      WALInsertLockPadded.at(WALInsertLocks, holdingAllLocks ? 0 : MyLockNo).l.lastImportantAt = start;
    }
    // Done! Let others know that we're finished.
    WALInsertLockRelease();
    set_CritSectionCount(CritSectionCount - 1);
    MarkCurrentTransactionIdLoggedIfAny();
    // Update shared LogwrtRqst.Write, if we crossed page boundary.
    if (Math.floor(start / XLOG_BLCKSZ) !== Math.floor(end / XLOG_BLCKSZ)) {
      spinOn(c, i + 448);
      if (c.getUn64(i + 184) < end) {
        c.setUn64(i + 184, end);
      }
      spinOff(c, i + 448);
      LogwrtResult.Flush = Number(pg_atomic_read_u64(XLogCtl.logFlushResult));
      LogwrtResult.Write = Number(pg_atomic_read_u64(XLogCtl.logWriteResult));
    }
    PrimaryFlushWakeupProcessRequests();
    ProcLastRecPtr = start;
    XactLastRecEnd = end;
    pgWalUsage.wal_bytes += len;
    pgWalUsage.wal_records++;
    pgWalUsage.wal_fpi += num_fpi;
    pgWalUsage.wal_fpi_bytes += fpi_bytes;
    set_pgstat_report_fixed(true);
    return end;
  }
  const Insert: XLogCtlInsert = XLogCtl;
  let rdata_crc: pg_crc32c = 0;
  let inserted: boolean = false;
  const rechdr: XLogRecord = XLogRecord.of(rdata.data);
  const info: number = (rechdr.xl_info & ~XLR_INFO_MASK) & 0xff;
  let class_: number = WALINSERT_NORMAL;
  const StartPos = [0];
  const EndPos = [0];
  const prevDoPageWrites: boolean = doPageWrites;
  let insertTLI: TimeLineID = 0;
  // Does this record type require special handling?
  if (rechdr.xl_rmid === RM_XLOG_ID) {
    if (info === XLOG_SWITCH) {
      class_ = WALINSERT_SPECIAL_SWITCH;
    } else if (info === XLOG_CHECKPOINT_REDO) {
      class_ = WALINSERT_SPECIAL_CHECKPOINT;
    }
  }
  // we assume that all of the record header is in the first chunk
  // cross-check on whether we should be here or not
  if (!XLogInsertAllowed()) {
    throw elog(21, $c, 816, 'XLogInsertRecord')("cannot make new WAL entries during recovery");
  }
  // Given that we're not in recovery, InsertTimeLineID is set and can't
  // change, so we can read it without a lock.
  insertTLI = XLogCtl.InsertTimeLineID;
  // We have now done all the preparatory work we can without holding a
  // lock or modifying shared state. From here on, inserting the new WAL
  // record to the shared WAL buffer cache is a two-step process:
  //
  // 1. Reserve the right amount of space from the WAL. The current head of
  //   reserved space is kept in Insert->CurrBytePos, and is protected by
  //   insertpos_lck.
  //
  // 2. Copy the record to the reserved WAL space. This involves finding the
  //   correct WAL buffer containing the reserved space, and copying the
  //   record in place. This can be done concurrently in multiple processes.
  //
  // To keep track of which insertions are still in-progress, each concurrent
  // inserter acquires an insertion lock. In addition to just indicating that
  // an insertion is in progress, the lock tells others how far the inserter
  // has progressed. There is a small fixed number of insertion locks,
  // determined by NUM_XLOGINSERT_LOCKS. When an inserter crosses a page
  // boundary, it updates the value stored in the lock to the how far it has
  // inserted, to allow the previous buffer to be flushed.
  //
  // Holding onto an insertion lock also protects RedoRecPtr and
  // fullPageWrites from changing until the insertion is finished.
  //
  // Step 2 can usually be done completely in parallel. If the required WAL
  // page is not initialized yet, you have to grab WALBufMappingLock to
  // initialize it, but the WAL writer tries to do that ahead of insertions
  // to avoid that from happening in the critical path.
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  if (class_ === WALINSERT_NORMAL) {
    WALInsertLockAcquire();
    // Check to see if my copy of RedoRecPtr is out of date. If so, may
    // have to go back and have the caller recompute everything. This can
    // only happen just after a checkpoint, so it's better to be slow in
    // this case and fast otherwise.
    //
    // Also check to see if fullPageWrites was just turned on or there's a
    // running backup (which forces full-page writes); if we weren't
    // already doing full-page writes then go back and recompute.
    //
    // If we aren't doing full-page writes then RedoRecPtr doesn't
    // actually affect the contents of the XLOG record, so we'll update
    // our local copy but not force a recomputation.  (If doPageWrites was
    // just turned off, we could recompute the record without full pages,
    // but we choose not to bother.)
    if (RedoRecPtr !== Insert.RedoRecPtr) {
      RedoRecPtr = Insert.RedoRecPtr;
    }
    doPageWrites = Insert.fullPageWrites || Insert.runningBackups > 0;
    if (doPageWrites && (!prevDoPageWrites || fpw_lsn !== 0 && fpw_lsn <= RedoRecPtr)) {
      // Oops, some buffer now needs to be backed up that the caller
      // didn't back up.  Start over.
      WALInsertLockRelease();
      set_CritSectionCount((CritSectionCount - 1) >>> 0);
      return InvalidXLogRecPtr;
    }
    // Reserve space for the record in the WAL. This also sets the xl_prev
    // pointer.
    ReserveXLogInsertLocation(rechdr.xl_tot_len | 0, StartPos, EndPos, refAt(rechdr, 8, "un64"));
    // Normal records are always inserted.
    inserted = true;
  } else if (class_ === WALINSERT_SPECIAL_SWITCH) {
    // In order to insert an XLOG_SWITCH record, we need to hold all of
    // the WAL insertion locks, not just one, so that no one else can
    // begin inserting a record until we've figured out how much space
    // remains in the current WAL segment and claimed all of it.
    //
    // Nonetheless, this case is simpler than the normal cases handled
    // below, which must check for changes in doPageWrites and RedoRecPtr.
    // Those checks are only needed for records that can contain buffer
    // references, and an XLOG_SWITCH record never does.
    WALInsertLockAcquireExclusive();
    inserted = ReserveXLogSwitch(StartPos, EndPos, refAt(rechdr, 8, "un64"));
  } else {
    // We need to update both the local and shared copies of RedoRecPtr,
    // which means that we need to hold all the WAL insertion locks.
    // However, there can't be any buffer references, so as above, we need
    // not check RedoRecPtr before inserting the record; we just need to
    // update it afterwards.
    WALInsertLockAcquireExclusive();
    ReserveXLogInsertLocation(rechdr.xl_tot_len | 0, StartPos, EndPos, refAt(rechdr, 8, "un64"));
    RedoRecPtr = Insert.RedoRecPtr = StartPos[0];
    inserted = true;
  }
  if (inserted) {
    // Now that xl_prev has been filled in, calculate CRC of the record
    // header.
    rdata_crc = rechdr.xl_crc;
    rdata_crc = pg_comp_crc32c_sb8(rdata_crc, rechdr, 20 /* xl_crc */);
    rdata_crc = (rdata_crc ^ 0xffffffff) >>> 0;
    rechdr.xl_crc = rdata_crc;
    // All the record data, including the header, is now ready to be
    // inserted. Copy the record in the space reserved.
    CopyXLogRecordToWAL(rechdr.xl_tot_len | 0, class_ === WALINSERT_SPECIAL_SWITCH, rdata, StartPos[0], EndPos[0], insertTLI);
    // Unless record is flagged as not important, update LSN of last
    // important record in the current slot. When holding all locks, just
    // update the first one.
    if ((flags & XLOG_MARK_UNIMPORTANT) === 0) {
      const lockno: number = holdingAllLocks ? 0 : MyLockNo;
      WALInsertLockPadded.at(WALInsertLocks, lockno).l.lastImportantAt = StartPos[0];
    }
  }
  // This was an xlog-switch record, but the current insert location was
  // already exactly at the beginning of a segment, so there was no need
  // to do anything.
  // Done! Let others know that we're finished.
  WALInsertLockRelease();
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  MarkCurrentTransactionIdLoggedIfAny();
  // Mark top transaction id is logged (if needed) so that we should not try
  // to log it again with the next WAL record in the current subtransaction.
  if (topxid_included) {
    MarkSubxactTopXidLogged();
  }
  // Update shared LogwrtRqst.Write, if we crossed page boundary.
  if (Math.trunc(StartPos[0] / XLOG_BLCKSZ) !== Math.trunc(EndPos[0] / XLOG_BLCKSZ)) {
    spinOn(XLogCtl.$m, XLogCtl.$o + 448);
    // advance global request to include new block(s)
    if (XLogCtl.$m.getUn64(XLogCtl.$o + 184 /* LogwrtRqst.Write */) < EndPos[0]) {
      XLogCtl.$m.setUn64(XLogCtl.$o + 184 /* LogwrtRqst.Write */, EndPos[0]);
    }
    spinOff(XLogCtl.$m, XLogCtl.$o + 448);
    LogwrtResult.Flush = Number(pg_atomic_read_u64(XLogCtl.logFlushResult));
    pg_read_barrier();
    LogwrtResult.Write = Number(pg_atomic_read_u64(XLogCtl.logWriteResult));
  }
  // If this was an XLOG_SWITCH record, flush the record and the empty
  // padding space that fills the rest of the segment, and perform
  // end-of-segment actions (eg, notifying archiver).
  if (class_ === WALINSERT_SPECIAL_SWITCH) {
    XLogFlush(EndPos[0]);
    // Even though we reserved the rest of the segment for us, which is
    // reflected in EndPos, we return a pointer to just the end of the
    // xlog-switch record.
    if (inserted) {
      EndPos[0] = StartPos[0] + SizeOfXLogRecord;
      if (Math.trunc(StartPos[0] / XLOG_BLCKSZ) !== Math.trunc(EndPos[0] / XLOG_BLCKSZ)) {
        const offset: bigint = BigInt(and64(EndPos[0], wal_segment_size - 1));
        if (offset === BigInt(EndPos[0] % XLOG_BLCKSZ)) {
          EndPos[0] += 40;
        } else {
          EndPos[0] += 24;
        }
      }
    }
  }
  // Process any flush progress published while making room for the record.
  PrimaryFlushWakeupProcessRequests();
  // Update our global variables
  ProcLastRecPtr = StartPos[0];
  XactLastRecEnd = EndPos[0];
  // Report WAL traffic to the instrumentation.
  if (inserted) {
    pgWalUsage.wal_bytes += rechdr.xl_tot_len;
    pgWalUsage.wal_records++;
    pgWalUsage.wal_fpi += num_fpi;
    pgWalUsage.wal_fpi_bytes += fpi_bytes;
    // Required for the flush of pending stats WAL data
    set_pgstat_report_fixed(true);
  }
  return EndPos[0];
}

/**
 * Reserves the right amount of space for a record of given size from the WAL.
 * *StartPos is set to the beginning of the reserved section, *EndPos to
 * its end+1. *PrevPtr is set to the beginning of the previous record; it is
 * used to set the xl_prev of this record.
 *
 * This is the performance critical part of XLogInsert that must be serialized
 * across backends. The rest can happen mostly in parallel. Try to keep this
 * section as short as possible, insertpos_lck can be heavily contended on a
 * busy system.
 *
 * NB: The space calculation here must match the code in CopyXLogRecordToWAL,
 * where we actually copy the record to the reserved space.
 *
 * NB: Testing shows that XLogInsertRecord runs faster if this code is inlined;
 * however, because there are two call sites, the compiler is reluctant to
 * inline. We use pg_always_inline here to try to convince it.
 */
export function ReserveXLogInsertLocation(size: number, StartPos: Arr<XLogRecPtr>, EndPos: Arr<XLogRecPtr>, PrevPtr: Arr<XLogRecPtr>): void {
  const Insert: XLogCtlInsert = XLogCtl;
  let startbytepos: XLogRecPtr = 0;
  let endbytepos: XLogRecPtr = 0;
  let prevbytepos: XLogRecPtr = 0;
  size = alignDown(size + 7, 8) | 0;
  // All (non xlog-switch) records should contain data.
  // The duration the spinlock needs to be held is minimized by minimizing
  // the calculations that have to be done while holding the lock. The
  // current tip of reserved WAL is kept in CurrBytePos, as a byte position
  // that only counts "usable" bytes in WAL, that is, it excludes all WAL
  // page headers. The mapping between "usable" byte positions and physical
  // positions (XLogRecPtrs) can be done outside the locked region, and
  // because the usable byte position doesn't include any headers, reserving
  // X bytes from WAL is almost as simple as "CurrBytePos += X".
  spinOn(Insert.$m, Insert.$o);
  startbytepos = Insert.CurrBytePos;
  endbytepos = startbytepos + size;
  prevbytepos = Insert.PrevBytePos;
  Insert.CurrBytePos = endbytepos;
  Insert.PrevBytePos = startbytepos;
  spinOff(Insert.$m, Insert.$o);
  StartPos[0] = XLogBytePosToRecPtr(startbytepos);
  EndPos[0] = XLogBytePosToEndRecPtr(endbytepos);
  PrevPtr[0] = XLogBytePosToRecPtr(prevbytepos);
  // Check that the conversions between "usable byte positions" and
  // XLogRecPtrs work consistently in both directions.
}

/**
 * Like ReserveXLogInsertLocation(), but for an xlog-switch record.
 *
 * A log-switch record is handled slightly differently. The rest of the
 * segment will be reserved for this insertion, as indicated by the returned
 * *EndPos value. However, if we are already at the beginning of the current
 * segment, *StartPos and *EndPos are set to the current location without
 * reserving any space, and the function returns false.
 */
export function ReserveXLogSwitch(StartPos: Arr<XLogRecPtr>, EndPos: Arr<XLogRecPtr>, PrevPtr: Arr<XLogRecPtr>): boolean {
  const Insert: XLogCtlInsert = XLogCtl;
  let startbytepos: XLogRecPtr = 0;
  let endbytepos: XLogRecPtr = 0;
  let prevbytepos: XLogRecPtr = 0;
  const size: number = 24;
  let ptr: XLogRecPtr = 0;
  let segleft: number = 0;
  // These calculations are a bit heavy-weight to be done while holding a
  // spinlock, but since we're holding all the WAL insertion locks, there
  // are no other inserters competing for it. GetXLogInsertRecPtr() does
  // compete for it, but that's not called very frequently.
  spinOn(Insert.$m, Insert.$o);
  startbytepos = Insert.CurrBytePos;
  ptr = XLogBytePosToEndRecPtr(startbytepos);
  if (and64(ptr, wal_segment_size - 1) === 0) {
    spinOff(Insert.$m, Insert.$o);
    EndPos[0] = StartPos[0] = ptr;
    return false;
  }
  endbytepos = startbytepos + size;
  prevbytepos = Insert.PrevBytePos;
  StartPos[0] = XLogBytePosToRecPtr(startbytepos);
  EndPos[0] = XLogBytePosToEndRecPtr(endbytepos);
  segleft = wal_segment_size - and64(EndPos[0], wal_segment_size - 1) >>> 0;
  if (segleft !== wal_segment_size >>> 0) {
    // consume the rest of the segment
    EndPos[0] += segleft;
    endbytepos = XLogRecPtrToBytePos(EndPos[0]);
  }
  Insert.CurrBytePos = endbytepos;
  Insert.PrevBytePos = startbytepos;
  spinOff(Insert.$m, Insert.$o);
  PrevPtr[0] = XLogBytePosToRecPtr(prevbytepos);
  return true;
}

/**
 * Subroutine of XLogInsertRecord.  Copies a WAL record to an already-reserved
 * area in the WAL.
 */
export function CopyXLogRecordToWAL(write_len: number, isLogSwitch: boolean, rdata: XLogRecData, StartPos: XLogRecPtr, EndPos: XLogRecPtr, tli: TimeLineID): void {
  const at = StartPos % 8192;
  if (!isLogSwitch && at !== 0 && at + write_len <= 8192 && alignDown(StartPos + write_len + 7, 8) === EndPos) {
    const page = GetXLogBuffer(StartPos, tli), u = page.$m.u8;
    let o = page.$o;
    for (let r = rdata; r !== null; r = r.next) {
      if (r.len > 0) {
        copyBytes(u, o, r.data.$m.u8, r.data.$o, r.len);
        o += r.len;
      }
    }
    return;
  }
  let $tmp: Ptr;
  let currpos$: Mem = null, currpos = 0;
  let freespace: number = 0;
  let written: number = 0;
  let CurrPos: XLogRecPtr = 0;
  let pagehdr: XLogPageHeaderData = null;
  // Get a pointer to the right place in the right WAL buffer to start
  // inserting to.
  CurrPos = StartPos;
  currpos$ = memOf($tmp = GetXLogBuffer(CurrPos, tli)), currpos = offOf($tmp);
  freespace = (CurrPos % 8192 === 0 ? 0 : 8192 - CurrPos % 8192) | 0;
  // there should be enough space for at least the first field (xl_tot_len)
  // on this page.
  // Copy record data
  written = 0;
  while (rdata !== null) {
    let rdata_data$: Mem = memOf($tmp = rdata.data), rdata_data = offOf($tmp);
    let rdata_len: number = rdata.len | 0;
    while (rdata_len > freespace) {
      // Write what fits on this page, and continue on the next page.
      memcpy(ptrTo(currpos$, currpos), ptrTo(rdata_data$, rdata_data), freespace);
      rdata_data += freespace;
      rdata_len -= freespace;
      written += freespace;
      CurrPos += freespace;
      // Get pointer to beginning of next page, and set the xlp_rem_len
      // in the page header. Set XLP_FIRST_IS_CONTRECORD.
      //
      // It's safe to set the contrecord flag and xlp_rem_len without a
      // lock on the page. All the other flags were already set when the
      // page was initialized, in AdvanceXLInsertBuffer, and we're the
      // only backend that needs to set the contrecord flag.
      currpos$ = memOf($tmp = GetXLogBuffer(CurrPos, tli)), currpos = offOf($tmp);
      pagehdr = XLogPageHeaderData.of(ptrTo(currpos$, currpos));
      pagehdr.xlp_rem_len = write_len - written >>> 0;
      pagehdr.xlp_info |= XLP_FIRST_IS_CONTRECORD;
      // skip over the page header
      if (and64(CurrPos, wal_segment_size - 1) === 0) {
        CurrPos += 40;
        currpos += SizeOfXLogLongPHD;
      } else {
        CurrPos += 24;
        currpos += SizeOfXLogShortPHD;
      }
      freespace = (CurrPos % 8192 === 0 ? 0 : 8192 - CurrPos % 8192) | 0;
    }
    memcpy(ptrTo(currpos$, currpos), ptrTo(rdata_data$, rdata_data), rdata_len);
    currpos += rdata_len;
    CurrPos += rdata_len;
    freespace -= rdata_len;
    written += rdata_len;
    rdata = rdata.next;
  }
  // If this was an xlog-switch, it's not enough to write the switch record,
  // we also have to consume all the remaining space in the WAL segment.  We
  // have already reserved that space, but we need to actually fill it.
  if (isLogSwitch && and64(CurrPos, wal_segment_size - 1) !== 0) {
    // An xlog-switch record doesn't contain any data besides the header
    // Assert that we did reserve the right amount of space
    // Use up all the remaining space on the current page
    CurrPos += freespace;
    // Cause all remaining pages in the segment to be flushed, leaving the
    // XLog position where it should be, at the start of the next segment.
    // We do this one page at a time, to make sure we don't deadlock
    // against ourselves if wal_buffers < wal_segment_size.
    while (CurrPos < EndPos) {
      // The minimal action to flush the page would be to call
      // WALInsertLockUpdateInsertingAt(CurrPos) followed by
      // AdvanceXLInsertBuffer(...).  The page would be left initialized
      // mostly to zeros, except for the page header (always the short
      // variant, as this is never a segment's first page).
      //
      // The large vistas of zeros are good for compressibility, but the
      // headers interrupting them every XLOG_BLCKSZ (with values that
      // differ from page to page) are not.  The effect varies with
      // compression tool, but bzip2 for instance compresses about an
      // order of magnitude worse if those headers are left in place.
      //
      // Rather than complicating AdvanceXLInsertBuffer itself (which is
      // called in heavily-loaded circumstances as well as this lightly-
      // loaded one) with variant behavior, we just use GetXLogBuffer
      // (which itself calls the two methods we need) to get the pointer
      // and zero most of the page.  Then we just zero the page header.
      currpos$ = memOf($tmp = GetXLogBuffer(CurrPos, tli)), currpos = offOf($tmp);
      memset(ptrTo(currpos$, currpos), 0, 24);
      CurrPos += 8192;
    }
  } else {
    // Align the end position, so that the next record starts aligned
    CurrPos = alignDown(CurrPos + 7, 8);
  }
  if (CurrPos !== EndPos) {
    throw ereport(24, $c, 1406, 'CopyXLogRecordToWAL')(errcode(16779816), errmsg_internal("space reserved for WAL record does not match what was written"));
  }
}

/** Acquire a WAL insertion lock, for inserting to WAL. */
let WALInsertLockAcquire$lockToTry: number = -1;

export function WALInsertLockAcquire(): void {
  let immed: boolean = false;
  // It doesn't matter which of the WAL insertion locks we acquire, so try
  // the one we used last time.  If the system isn't particularly busy, it's
  // a good bet that it's still available, and it's good to have some
  // affinity to a particular lock so that you don't unnecessarily bounce
  // cache lines between processes when there's no contention.
  //
  // If this is the first time through in this backend, pick a lock
  // (semi-)randomly.  This allows the locks to be used evenly if you have a
  // lot of very short connections.
  if (WALInsertLockAcquire$lockToTry === -1) {
    WALInsertLockAcquire$lockToTry = MyProcNumber % NUM_XLOGINSERT_LOCKS;
  }
  MyLockNo = WALInsertLockAcquire$lockToTry;
  // The insertingAt value is initially set to 0, as we don't know our
  // insert location yet.
  immed = LWLockAcquire(WALInsertLockPadded.at(WALInsertLocks, MyLockNo).l, LW_EXCLUSIVE);
  if (!immed) {
    // If we couldn't get the lock immediately, try another lock next
    // time.  On a system with more insertion locks than concurrent
    // inserters, this causes all the inserters to eventually migrate to a
    // lock that no-one else is using.  On a system with more inserters
    // than locks, it still helps to distribute the inserters evenly
    // across the locks.
    WALInsertLockAcquire$lockToTry = (WALInsertLockAcquire$lockToTry + 1) % NUM_XLOGINSERT_LOCKS;
  }
}

/**
 * Acquire all WAL insertion locks, to prevent other backends from inserting
 * to WAL.
 */
export function WALInsertLockAcquireExclusive(): void {
  let i: number = 0;
  // When holding all the locks, all but the last lock's insertingAt
  // indicator is set to 0xFFFFFFFFFFFFFFFF, which is higher than any real
  // XLogRecPtr value, to make sure that no-one blocks waiting on those.
  for (i = 0; i < NUM_XLOGINSERT_LOCKS - 1; i++) {
    LWLockAcquire(WALInsertLockPadded.at(WALInsertLocks, i).l, LW_EXCLUSIVE);
    LWLockUpdateVar(WALInsertLockPadded.at(WALInsertLocks, i).l, WALInsertLockPadded.at(WALInsertLocks, i).l.insertingAt, 18446744073709551615n);
  }
  // Variable value reset to 0 at release
  LWLockAcquire(WALInsertLockPadded.at(WALInsertLocks, i).l, LW_EXCLUSIVE);
  holdingAllLocks = true;
}

/**
 * Release our insertion lock (or locks, if we're holding them all).
 *
 * NB: Reset all variables to 0, so they cause LWLockWaitForVar to block the
 * next time the lock is acquired.
 */
export function WALInsertLockRelease(): void {
  const from = holdingAllLocks ? 0 : MyLockNo, to = holdingAllLocks ? NUM_XLOGINSERT_LOCKS : from + 1;
  for (let i = from; i < to; i++) {
    const l = WALInsertLockPadded.at(WALInsertLocks, i).l, at = l.insertingAt;
    // only who has the lock changes this value, and most never do
    if (at.$m.i32[at.$o >> 2] !== 0 || at.$m.i32[(at.$o >> 2) + 1] !== 0) {
      LWLockReleaseClearVar(l, at, 0n);
    } else {
      LWLockRelease(l);
    }
  }
  holdingAllLocks = false;
}

/**
 * Update our insertingAt value, to let others know that we've finished
 * inserting up to that point.
 */
export function WALInsertLockUpdateInsertingAt(insertingAt: XLogRecPtr): void {
  if (holdingAllLocks) {
    // We use the last lock to mark our actual position, see comments in
    // WALInsertLockAcquireExclusive.
    LWLockUpdateVar(WALInsertLockPadded.at(WALInsertLocks, NUM_XLOGINSERT_LOCKS - 1).l, WALInsertLockPadded.at(WALInsertLocks, NUM_XLOGINSERT_LOCKS - 1).l.insertingAt, BigInt(insertingAt));
  } else {
    LWLockUpdateVar(WALInsertLockPadded.at(WALInsertLocks, MyLockNo).l, WALInsertLockPadded.at(WALInsertLocks, MyLockNo).l.insertingAt, BigInt(insertingAt));
  }
}

/**
 * Wait for any WAL insertions < upto to finish.
 *
 * Returns the location of the oldest insertion that is still in-progress.
 * Any WAL prior to that point has been fully copied into WAL buffers, and
 * can be flushed out to disk. Because this waits for any insertions older
 * than 'upto' to finish, the return value is always >= 'upto'.
 *
 * Note: When you are about to write out WAL, you must call this function
 * *before* acquiring WALWriteLock, to avoid deadlocks. This function might
 * need to wait for an insertion to finish (or at least advance to next
 * uninitialized page), and the inserter might need to evict an old WAL buffer
 * to make room for a new one, which in turn requires WALWriteLock.
 */
export function WaitXLogInsertionsToFinish(upto: XLogRecPtr): XLogRecPtr {
  let bytepos: XLogRecPtr = 0;
  let inserted: XLogRecPtr = 0;
  let reservedUpto: XLogRecPtr = 0;
  let finishedUpto: XLogRecPtr = 0;
  const Insert: XLogCtlInsert = XLogCtl;
  let i: number = 0;
  if (MyProc === null) {
    throw elog(24, $c, 1558, 'WaitXLogInsertionsToFinish')("cannot wait without a PGPROC structure");
  }
  // Check if there's any work to do.  Use a barrier to ensure we get the
  // freshest value.
  inserted = Number(pg_atomic_read_membarrier_u64(XLogCtl.logInsertResult));
  if (upto <= inserted) {
    return inserted;
  }
  // Read the current insert position
  spinOn(Insert.$m, Insert.$o);
  bytepos = Insert.CurrBytePos;
  spinOff(Insert.$m, Insert.$o);
  reservedUpto = XLogBytePosToEndRecPtr(bytepos);
  // No-one should request to flush a piece of WAL that hasn't even been
  // reserved yet. However, it can happen if there is a block with a bogus
  // LSN on disk, for example. XLogFlush checks for that situation and
  // complains, but only after the flush. Here we just assume that to mean
  // that all WAL that has been reserved needs to be finished. In this
  // corner-case, the return value can be smaller than 'upto' argument.
  if (upto > reservedUpto) {
    ereport(15, $c, 1584, 'WaitXLogInsertionsToFinish')?.(errmsg("request to flush past end of generated WAL; request %X/%08X, current position %X/%08X", shr64(upto, 32) >>> 0, upto >>> 0, shr64(reservedUpto, 32) >>> 0, reservedUpto >>> 0));
    upto = reservedUpto;
  }
  // Loop through all the locks, sleeping on any in-progress insert older
  // than 'upto'.
  //
  // finishedUpto is our return value, indicating the point upto which all
  // the WAL insertions have been finished. Initialize it to the head of
  // reserved WAL, and as we iterate through the insertion locks, back it
  // out for any insertion that's still in progress.
  finishedUpto = reservedUpto;
  for (i = 0; i < NUM_XLOGINSERT_LOCKS; i++) {
    const insertingat = [InvalidXLogRecPtr];
    do {
      // See if this insertion is in progress.  LWLockWaitForVar will
      // wait for the lock to be released, or for the 'value' to be set
      // by a LWLockUpdateVar call.  When a lock is initially acquired,
      // its value is 0 (InvalidXLogRecPtr), which means that we don't
      // know where it's inserting yet.  We will have to wait for it. If
      // it's a small insertion, the record will most likely fit on the
      // same page and the inserter will release the lock without ever
      // calling LWLockUpdateVar.  But if it has to sleep, it will
      // advertise the insertion point with LWLockUpdateVar before
      // sleeping.
      //
      // In this loop we are only waiting for insertions that started
      // before WaitXLogInsertionsToFinish was called.  The lack of
      // memory barriers in the loop means that we might see locks as
      // "unused" that have since become used.  This is fine because
      // they only can be used for later insertions that we would not
      // want to wait on anyway.  Not taking a lock to acquire the
      // current insertingAt value means that we might see older
      // insertingAt values.  This is also fine, because if we read a
      // value too old, we will add ourselves to the wait queue, which
      // contains atomic operations.
      if (LWLockWaitForVar(WALInsertLockPadded.at(WALInsertLocks, i).l, WALInsertLockPadded.at(WALInsertLocks, i).l.insertingAt, BigInt(insertingat[0]), asBigs(insertingat))) {
        // the lock was free, so no insertion in progress
        insertingat[0] = InvalidXLogRecPtr;
        break;
      }
      // This insertion is still in progress. Have to wait, unless the
      // inserter has proceeded past 'upto'.
    } while (insertingat[0] < upto);
    if (insertingat[0] !== 0 && insertingat[0] < finishedUpto) {
      finishedUpto = insertingat[0];
    }
  }
  // Advance the limit we know to have been inserted and return the freshest
  // value we know of, which might be beyond what we requested if somebody
  // is concurrently doing this with an 'upto' pointer ahead of us.
  finishedUpto = Number(pg_atomic_monotonic_advance_u64(XLogCtl.logInsertResult, BigInt(finishedUpto)));
  return finishedUpto;
}

/**
 * Get a pointer to the right location in the WAL buffer containing the
 * given XLogRecPtr.
 *
 * If the page is not initialized yet, it is initialized. That might require
 * evicting an old dirty buffer from the buffer cache, which means I/O.
 *
 * The caller must ensure that the page containing the requested location
 * isn't evicted yet, and won't be evicted. The way to ensure that is to
 * hold onto a WAL insertion lock with the insertingAt position set to
 * something <= ptr. GetXLogBuffer() will update insertingAt if it needs
 * to evict an old page from the buffer. (This means that once you call
 * GetXLogBuffer() with a given 'ptr', you must not access anything before
 * that point anymore, and must not call GetXLogBuffer() with an older 'ptr'
 * later, because older buffers might be recycled already)
 */
let GetXLogBuffer$cachedPage: XLogRecPtr = 0;
let GetXLogBuffer$cachedPos: Ptr = null;

export function GetXLogBuffer(ptr: XLogRecPtr, tli: TimeLineID): Ptr {
  let idx: number = 0;
  let endptr: XLogRecPtr = 0;
  let expectedEndPtr: XLogRecPtr = 0;
  // Fast path for the common case that we need to access again the same
  // page as last time.
  if (Math.trunc(ptr / XLOG_BLCKSZ) === GetXLogBuffer$cachedPage) {
    return GetXLogBuffer$cachedPos.$add(ptr % XLOG_BLCKSZ);
  }
  // The XLog buffer cache is organized so that a page is always loaded to a
  // particular buffer.  That way we can easily calculate the buffer a given
  // page must be loaded into, from the XLogRecPtr alone.
  idx = Math.trunc(ptr / 8192) % (XLogCtl.XLogCacheBlck + 1) | 0;
  // See what page is loaded in the buffer at the moment. It could be the
  // page we're looking for, or something older. It can't be anything newer
  // - that would imply the page we're looking for has already been written
  // out to disk and evicted, and the caller is responsible for making sure
  // that doesn't happen.
  //
  // We don't hold a lock while we read the value. If someone is just about
  // to initialize or has just initialized the page, it's possible that we
  // get InvalidXLogRecPtr. That's ok, we'll grab the mapping lock (in
  // AdvanceXLInsertBuffer) and retry if we see anything other than the page
  // we're looking for.
  expectedEndPtr = ptr;
  expectedEndPtr += XLOG_BLCKSZ - ptr % XLOG_BLCKSZ;
  endptr = Number(pg_atomic_read_u64(pg_atomic_uint64.at(XLogCtl.xlblocks, idx)));
  if (expectedEndPtr !== endptr) {
    let initializedUpto: XLogRecPtr = 0;
    // Before calling AdvanceXLInsertBuffer(), which can block, let others
    // know how far we're finished with inserting the record.
    //
    // NB: If 'ptr' points to just after the page header, advertise a
    // position at the beginning of the page rather than 'ptr' itself. If
    // there are no other insertions running, someone might try to flush
    // up to our advertised location. If we advertised a position after
    // the page header, someone might try to flush the page header, even
    // though page might actually not be initialized yet. As the first
    // inserter on the page, we are effectively responsible for making
    // sure that it's initialized, before we let insertingAt to move past
    // the page header.
    if (ptr % XLOG_BLCKSZ === SizeOfXLogShortPHD && and64(ptr, wal_segment_size - 1) > XLOG_BLCKSZ) {
      initializedUpto = ptr - SizeOfXLogShortPHD;
    } else if (ptr % XLOG_BLCKSZ === SizeOfXLogLongPHD && and64(ptr, wal_segment_size - 1) < XLOG_BLCKSZ) {
      initializedUpto = ptr - SizeOfXLogLongPHD;
    } else {
      initializedUpto = ptr;
    }
    WALInsertLockUpdateInsertingAt(initializedUpto);
    AdvanceXLInsertBuffer(ptr, tli, false);
    endptr = Number(pg_atomic_read_u64(pg_atomic_uint64.at(XLogCtl.xlblocks, idx)));
    if (expectedEndPtr !== endptr) {
      throw elog(24, $c, 1752, 'GetXLogBuffer')("could not find WAL buffer for %X/%08X", shr64(ptr, 32) >>> 0, ptr >>> 0);
    }
  } else {
    // Make sure the initialization of the page is visible to us, and
    // won't arrive later to overwrite the WAL data we write on the page.
    pg_memory_barrier();
  }
  // Found the buffer holding this page. Return a pointer to the right
  // offset within the page.
  GetXLogBuffer$cachedPage = Math.trunc(ptr / XLOG_BLCKSZ);
  GetXLogBuffer$cachedPos = XLogCtl.pages.$add(idx * XLOG_BLCKSZ);
  return GetXLogBuffer$cachedPos.$add(ptr % XLOG_BLCKSZ);
}

/**
 * Read WAL data directly from WAL buffers, if available. Returns the number
 * of bytes read successfully.
 *
 * Fewer than 'count' bytes may be read if some of the requested WAL data has
 * already been evicted.
 *
 * No locks are taken.
 *
 * Caller should ensure that it reads no further than LogwrtResult.Write
 * (which should have been updated by the caller when determining how far to
 * read). The 'tli' argument is only used as a convenient safety check so that
 * callers do not read from WAL buffers on a historical timeline.
 */
export function WALReadFromBuffers(dstbuf: Ptr, startptr: XLogRecPtr, count: number, tli: TimeLineID): number {
  let pdst$: Mem = memOf(dstbuf), pdst = offOf(dstbuf);
  let recptr: XLogRecPtr = startptr;
  let inserted: XLogRecPtr = 0;
  let nbytes: number = count;
  if (RecoveryInProgress() || tli !== GetWALInsertionTimeLine()) {
    return 0;
  }
  // Caller should ensure that the requested data has been inserted into WAL
  // buffers before we try to read it.
  inserted = Number(pg_atomic_read_u64(XLogCtl.logInsertResult));
  if (startptr + count > inserted) {
    throw ereport(21, $c, 1811, 'WALReadFromBuffers')(errmsg("cannot read past end of generated WAL: requested %X/%08X, current position %X/%08X", shr64(startptr + count, 32) >>> 0, startptr + count >>> 0, shr64(inserted, 32) >>> 0, inserted >>> 0));
  }
  // Loop through the buffers without a lock. For each buffer, atomically
  // read and verify the end pointer, then copy the data out, and finally
  // re-read and re-verify the end pointer.
  //
  // Once a page is evicted, it never returns to the WAL buffers, so if the
  // end pointer matches the expected end pointer before and after we copy
  // the data, then the right page must have been present during the data
  // copy. Read barriers are necessary to ensure that the data copy actually
  // happens between the two verification steps.
  //
  // If either verification fails, we simply terminate the loop and return
  // with the data that had been already copied out successfully.
  while (nbytes > 0) {
    const offset: number = recptr % XLOG_BLCKSZ >>> 0;
    const idx: number = Math.trunc(recptr / 8192) % (XLogCtl.XLogCacheBlck + 1) | 0;
    let expectedEndPtr: XLogRecPtr = 0;
    let endptr: XLogRecPtr = 0;
    let page: Ptr = null;
    let psrc: Ptr = null;
    let npagebytes: number = 0;
    // Calculate the end pointer we expect in the xlblocks array if the
    // correct page is present.
    expectedEndPtr = recptr + ((XLOG_BLCKSZ - offset) >>> 0);
    // First verification step: check that the correct page is present in
    // the WAL buffers.
    endptr = Number(pg_atomic_read_u64(pg_atomic_uint64.at(XLogCtl.xlblocks, idx)));
    if (expectedEndPtr !== endptr) {
      break;
    }
    // The correct page is present (or was at the time the endptr was
    // read; must re-verify later). Calculate pointer to source data and
    // determine how much data to read from this page.
    page = XLogCtl.pages.$add(idx * XLOG_BLCKSZ);
    psrc = page.$add(offset);
    npagebytes = nbytes < (8192 - offset) >>> 0 ? nbytes : (8192 - offset) >>> 0;
    // Ensure that the data copy and the first verification step are not
    // reordered.
    pg_read_barrier();
    // data copy
    memcpy(ptrTo(pdst$, pdst), psrc, npagebytes);
    // Ensure that the data copy and the second verification step are not
    // reordered.
    pg_read_barrier();
    // Second verification step: check that the page we read from wasn't
    // evicted while we were copying the data.
    endptr = Number(pg_atomic_read_u64(pg_atomic_uint64.at(XLogCtl.xlblocks, idx)));
    if (expectedEndPtr !== endptr) {
      break;
    }
    pdst += npagebytes;
    recptr += npagebytes;
    nbytes -= npagebytes;
  }
  return pdst - dstbuf.$o;
}

/**
 * Converts a "usable byte position" to XLogRecPtr. A usable byte position
 * is the position starting from the beginning of WAL, excluding all WAL
 * page headers.
 */
export function XLogBytePosToRecPtr(bytepos: XLogRecPtr): XLogRecPtr {
  const segment = Math.floor(bytepos / UsableBytesInSegment), left = bytepos - segment * UsableBytesInSegment;
  if (left < XLOG_BLCKSZ - SizeOfXLogLongPHD) {
    // fits on first page of segment
    return segment * wal_segment_size + left + SizeOfXLogLongPHD;
  }
  // account for the first page on segment with long header
  const rest = left - (XLOG_BLCKSZ - SizeOfXLogLongPHD), page = Math.floor(rest / UsableBytesInPage);
  return segment * wal_segment_size + (page + 1) * XLOG_BLCKSZ + (rest - page * UsableBytesInPage) + SizeOfXLogShortPHD;
}

/**
 * Like XLogBytePosToRecPtr, but if the position is at a page boundary,
 * returns a pointer to the beginning of the page (ie. before page header),
 * not to where the first xlog record on that page would go to. This is used
 * when converting a pointer to the end of a record.
 */
export function XLogBytePosToEndRecPtr(bytepos: XLogRecPtr): XLogRecPtr {
  const segment = Math.floor(bytepos / UsableBytesInSegment), left = bytepos - segment * UsableBytesInSegment;
  if (left < XLOG_BLCKSZ - SizeOfXLogLongPHD) {
    // fits on first page of segment
    return segment * wal_segment_size + (left === 0 ? 0 : left + SizeOfXLogLongPHD);
  }
  // account for the first page on segment with long header
  const rest = left - (XLOG_BLCKSZ - SizeOfXLogLongPHD), page = Math.floor(rest / UsableBytesInPage), on = rest - page * UsableBytesInPage;
  return segment * wal_segment_size + (page + 1) * XLOG_BLCKSZ + (on === 0 ? 0 : on + SizeOfXLogShortPHD);
}

/** Convert an XLogRecPtr to a "usable byte position". */
export function XLogRecPtrToBytePos(ptr: XLogRecPtr): XLogRecPtr {
  let fullsegs: XLogRecPtr = 0;
  let fullpages: number = 0;
  let offset: number = 0;
  let result: XLogRecPtr = 0;
  fullsegs = Math.trunc(ptr / wal_segment_size);
  fullpages = Math.trunc(and64(ptr, wal_segment_size - 1) / XLOG_BLCKSZ) >>> 0;
  offset = ptr % XLOG_BLCKSZ >>> 0;
  if (fullpages === 0) {
    result = fullsegs * UsableBytesInSegment;
    if (offset > 0) {
      result += offset - SizeOfXLogLongPHD;
    }
  } else {
    result = fullsegs * UsableBytesInSegment + (XLOG_BLCKSZ - SizeOfXLogLongPHD) + ((fullpages - 1) >>> 0) * UsableBytesInPage;
    // account for first page
    // full pages
    if (offset > 0) {
      result += offset - SizeOfXLogShortPHD;
    }
  }
  return result;
}

/**
 * Initialize XLOG buffers, writing out old buffers if they still contain
 * unwritten data, upto the page containing 'upto'. Or if 'opportunistic' is
 * true, initialize as many pages as we can without having to write out
 * unwritten data. Any new pages are initialized to zeros, with pages headers
 * initialized properly.
 */
export function AdvanceXLInsertBuffer(upto: XLogRecPtr, tli: TimeLineID, opportunistic: boolean): void {
  let nextidx: number = 0;
  let OldPageRqstPtr: XLogRecPtr = 0;
  let NewPageEndPtr: XLogRecPtr = InvalidXLogRecPtr;
  let NewPageBeginPtr: XLogRecPtr = 0;
  let NewPage: XLogPageHeaderData = null;
  let npages: number = 0;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 7).lock, LW_EXCLUSIVE);
  const WriteRqst = XLogwrtRqst.alloc();
  // Now that we have the lock, check if someone initialized the page
  // already.
  while (upto >= XLogCtl.InitializedUpTo || opportunistic) {
    nextidx = Math.trunc(XLogCtl.InitializedUpTo / 8192) % (XLogCtl.XLogCacheBlck + 1) | 0;
    // Get ending-offset of the buffer page we need to replace (this may
    // be zero if the buffer hasn't been used yet).  Fall through if it's
    // already written out.
    OldPageRqstPtr = Number(pg_atomic_read_u64(pg_atomic_uint64.at(XLogCtl.xlblocks, nextidx)));
    if (LogwrtResult.Write < OldPageRqstPtr) {
      // Nope, got work to do. If we just want to pre-initialize as much
      // as we can without flushing, give up now.
      if (opportunistic) {
        break;
      }
      // Advance shared memory write request position
      spinOn(XLogCtl.$m, XLogCtl.$o + 448);
      if (XLogCtl.$m.getUn64(XLogCtl.$o + 184 /* LogwrtRqst.Write */) < OldPageRqstPtr) {
        XLogCtl.$m.setUn64(XLogCtl.$o + 184 /* LogwrtRqst.Write */, OldPageRqstPtr);
      }
      spinOff(XLogCtl.$m, XLogCtl.$o + 448);
      // Acquire an up-to-date LogwrtResult value and see if we still
      // need to write it or if someone else already did.
      LogwrtResult.Flush = Number(pg_atomic_read_u64(XLogCtl.logFlushResult));
      pg_read_barrier();
      LogwrtResult.Write = Number(pg_atomic_read_u64(XLogCtl.logWriteResult));
      if (LogwrtResult.Write < OldPageRqstPtr) {
        // Must acquire write lock. Release WALBufMappingLock first,
        // to make sure that all insertions that we need to wait for
        // can finish (up to this same position). Otherwise we risk
        // deadlock.
        LWLockRelease(LWLockPadded.at(MainLWLockArray, 7).lock);
        WaitXLogInsertionsToFinish(OldPageRqstPtr);
        LWLockAcquire(LWLockPadded.at(MainLWLockArray, 8).lock, LW_EXCLUSIVE);
        LogwrtResult.Flush = Number(pg_atomic_read_u64(XLogCtl.logFlushResult));
        pg_read_barrier();
        LogwrtResult.Write = Number(pg_atomic_read_u64(XLogCtl.logWriteResult));
        if (LogwrtResult.Write >= OldPageRqstPtr) {
          // OK, someone wrote it already
          LWLockRelease(LWLockPadded.at(MainLWLockArray, 8).lock);
        } else {
          // Have to write it ourselves
          WriteRqst.Write = OldPageRqstPtr;
          WriteRqst.Flush = InvalidXLogRecPtr;
          XLogWrite(setPlain(XLogwrtRqst.alloc(), WriteRqst, 16), tli, false);
          LWLockRelease(LWLockPadded.at(MainLWLockArray, 8).lock);
          pgWalUsage.wal_buffers_full++;
          // Required for the flush of pending stats WAL data, per
          // update of pgWalUsage.
          set_pgstat_report_fixed(true);
        }
        // Re-acquire WALBufMappingLock and retry
        LWLockAcquire(LWLockPadded.at(MainLWLockArray, 7).lock, LW_EXCLUSIVE);
        continue;
      }
    }
    // Now the next buffer slot is free and we can set it up to be the
    // next output page.
    NewPageBeginPtr = XLogCtl.InitializedUpTo;
    NewPageEndPtr = NewPageBeginPtr + XLOG_BLCKSZ;
    NewPage = XLogPageHeaderData.from(XLogCtl.pages, nextidx * XLOG_BLCKSZ);
    // Mark the xlblock with InvalidXLogRecPtr and issue a write barrier
    // before initializing. Otherwise, the old page may be partially
    // zeroed but look valid.
    pg_atomic_write_u64(pg_atomic_uint64.at(XLogCtl.xlblocks, nextidx), 0n);
    pg_write_barrier();
    // Be sure to re-zero the buffer so that bytes beyond what we've
    // written will look like zeroes and not valid XLOG records...
    memset(NewPage, 0, 8192);
    // Fill the new page's header
    NewPage.xlp_magic = XLOG_PAGE_MAGIC;
    // NewPage->xlp_info = 0;
    // done by memset
    NewPage.xlp_tli = tli;
    NewPage.xlp_pageaddr = NewPageBeginPtr;
    // NewPage->xlp_rem_len = 0;
    // done by memset
    // If first page of an XLOG segment file, make it a long header.
    if (and64(NewPage.xlp_pageaddr, wal_segment_size - 1) === 0) {
      const NewLongPage: XLogLongPageHeaderData = XLogLongPageHeaderData.of(NewPage);
      NewLongPage.xlp_sysid = ControlFile.system_identifier;
      NewLongPage.xlp_seg_size = wal_segment_size >>> 0;
      NewLongPage.xlp_xlog_blcksz = XLOG_BLCKSZ;
      NewPage.xlp_info |= XLP_LONG_HEADER;
    }
    // Make sure the initialization of the page becomes visible to others
    // before the xlblocks update. GetXLogBuffer() reads xlblocks without
    // holding a lock.
    pg_write_barrier();
    pg_atomic_write_u64(pg_atomic_uint64.at(XLogCtl.xlblocks, nextidx), BigInt(NewPageEndPtr));
    XLogCtl.InitializedUpTo = NewPageEndPtr;
    npages++;
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 7).lock);
}

/**
 * Calculate CheckPointSegments based on max_wal_size_mb and
 * checkpoint_completion_target.
 */
export function CalculateCheckpointSegments(): void {
  let target: number = 0;
  // Calculate the distance at which to trigger a checkpoint, to avoid
  // exceeding max_wal_size_mb. This is based on two assumptions:
  //
  // a) we keep WAL for only one checkpoint cycle (prior to PG11 we kept
  //    WAL for two checkpoint cycles to allow us to recover from the
  //    secondary checkpoint if the first checkpoint failed, though we
  //    only did this on the primary anyway, not on standby. Keeping just
  //    one checkpoint simplifies processing and reduces disk space in
  //    many smaller databases.)
  // b) during checkpoint, we consume checkpoint_completion_target *
  //   number of segments consumed between checkpoints.
  target = Math.trunc(max_wal_size_mb / Math.trunc(wal_segment_size / 1048576)) / (1 + CheckPointCompletionTarget);
  // round down
  CheckPointSegments = Math.trunc(target);
  if (CheckPointSegments < 1) {
    CheckPointSegments = 1;
  }
}

export function assign_max_wal_size(newval: number, extra: any): void {
  max_wal_size_mb = newval;
  CalculateCheckpointSegments();
}

export function assign_checkpoint_completion_target(newval: number, extra: any): void {
  set_CheckPointCompletionTarget(newval);
  CalculateCheckpointSegments();
}

export function check_wal_segment_size(newval: Arr<number>, extra: Arr<any>, source: GucSource): boolean {
  if (!(newval[0] > 0 && (newval[0] & newval[0] - 1) === 0 && (newval[0] >= 1048576 && newval[0] <= 1073741824))) {
    pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("The WAL segment size must be a power of two between 1 MB and 1 GB."));
    return false;
  }
  return true;
}

/**
 * At a checkpoint, how many WAL segments to recycle as preallocated future
 * XLOG segments? Returns the highest segment that should be preallocated.
 */
export function XLOGfileslop(lastredoptr: XLogRecPtr): XLogSegNo {
  let minSegNo: XLogSegNo = 0;
  let maxSegNo: XLogSegNo = 0;
  let distance: number = 0;
  let recycleSegNo: XLogSegNo = 0;
  // Calculate the segment numbers that min_wal_size_mb and max_wal_size_mb
  // correspond to. Always recycle enough segments to meet the minimum, and
  // remove enough segments to stay below the maximum.
  minSegNo = Math.trunc(lastredoptr / wal_segment_size) + Math.trunc(min_wal_size_mb / Math.trunc(wal_segment_size / 1048576)) - 1;
  maxSegNo = Math.trunc(lastredoptr / wal_segment_size) + Math.trunc(max_wal_size_mb / Math.trunc(wal_segment_size / 1048576)) - 1;
  // Between those limits, recycle enough segments to get us through to the
  // estimated end of next checkpoint.
  //
  // To estimate where the next checkpoint will finish, assume that the
  // system runs steadily consuming CheckPointDistanceEstimate bytes between
  // every checkpoint.
  distance = (1 + CheckPointCompletionTarget) * CheckPointDistanceEstimate;
  // add 10% for good measure.
  distance *= 1.1;
  recycleSegNo = Math.trunc(ceil((lastredoptr + distance) / wal_segment_size));
  if (recycleSegNo < minSegNo) {
    recycleSegNo = minSegNo;
  }
  if (recycleSegNo > maxSegNo) {
    recycleSegNo = maxSegNo;
  }
  return recycleSegNo;
}

/**
 * Check whether we've consumed enough xlog space that a checkpoint is needed.
 *
 * new_segno indicates a log file that has just been filled up (or read
 * during recovery). We measure the distance from RedoRecPtr to new_segno
 * and see if that exceeds CheckPointSegments.
 *
 * Note: it is caller's responsibility that RedoRecPtr is up-to-date.
 */
export function XLogCheckpointNeeded(new_segno: XLogSegNo): boolean {
  let old_segno: XLogSegNo = 0;
  old_segno = Math.trunc(RedoRecPtr / wal_segment_size);
  if (BigInt(new_segno) >= BigInt.asUintN(64, BigInt(old_segno) + BigInt.asUintN(64, BigInt(CheckPointSegments - 1)))) {
    return true;
  }
  return false;
}

/**
 * Write and/or fsync the log at least as far as WriteRqst indicates.
 *
 * If flexible == true, we don't have to write as far as WriteRqst, but
 * may stop at any convenient boundary (such as a cache or logfile boundary).
 * This option allows us to avoid uselessly issuing multiple writes when a
 * single one would do.
 *
 * Must be called with WALWriteLock held. WaitXLogInsertionsToFinish(WriteRqst)
 * must be called before grabbing the lock, to make sure the data is ready to
 * write.
 */
export function XLogWrite(WriteRqst: XLogwrtRqst, tli: TimeLineID, flexible: boolean): void {
  let $tmp: Ptr;
  let ispartialpage: boolean = false;
  let last_iteration: boolean = false;
  let finishing_seg: boolean = false;
  let oldFlush: XLogRecPtr = 0;
  let curridx: number = 0;
  let npages: number = 0;
  let startidx: number = 0;
  let startoffset: number = 0;
  // We should always be inside a critical section here
  // Update local LogwrtResult (caller probably did this already, but...)
  LogwrtResult.Flush = Number(pg_atomic_read_u64(XLogCtl.logFlushResult));
  pg_read_barrier();
  LogwrtResult.Write = Number(pg_atomic_read_u64(XLogCtl.logWriteResult));
  oldFlush = LogwrtResult.Flush;
  // Since successive pages in the xlog cache are consecutively allocated,
  // we can usually gather multiple pages together and issue just one
  // write() call.  npages is the number of pages we have determined can be
  // written together; startidx is the cache block index of the first one,
  // and startoffset is the file offset at which it should go. The latter
  // two variables are only valid when npages > 0, but we must initialize
  // all of them to keep the compiler quiet.
  npages = 0;
  startidx = 0;
  startoffset = 0;
  // Within the loop, curridx is the cache block index of the page to
  // consider writing.  Begin at the buffer containing the next unwritten
  // page, or last partially written page.
  curridx = Math.trunc(LogwrtResult.Write / 8192) % (XLogCtl.XLogCacheBlck + 1) | 0;
  while (LogwrtResult.Write < WriteRqst.Write) {
    // Make sure we're not ahead of the insert process.  This could happen
    // if we're passed a bogus WriteRqst.Write that is past the end of the
    // last page that's been initialized by AdvanceXLInsertBuffer.
    const EndPtr: XLogRecPtr = Number(pg_atomic_read_u64(pg_atomic_uint64.at(XLogCtl.xlblocks, curridx)));
    if (LogwrtResult.Write >= EndPtr) {
      throw elog(24, $c, 2378, 'XLogWrite')("xlog write request %X/%08X is past end of log %X/%08X", shr64(LogwrtResult.Write, 32) >>> 0, LogwrtResult.Write >>> 0, shr64(EndPtr, 32) >>> 0, EndPtr >>> 0);
    }
    // Advance LogwrtResult.Write to end of current buffer page
    LogwrtResult.Write = EndPtr;
    ispartialpage = WriteRqst.Write < LogwrtResult.Write;
    if (Math.trunc((LogwrtResult.Write - 1) / wal_segment_size) !== openLogSegNo) {
      // Switch to new logfile segment.  We cannot have any pending
      // pages here (since we dump what we have at segment end).
      if (openLogFile >= 0) {
        XLogFileClose();
      }
      openLogSegNo = Math.trunc((LogwrtResult.Write - 1) / wal_segment_size);
      openLogTLI = tli;
      // create/use new log file
      openLogFile = XLogFileInit(openLogSegNo, tli);
      ReserveExternalFD();
    }
    // Make sure we have the current logfile open
    if (openLogFile < 0) {
      openLogSegNo = Math.trunc((LogwrtResult.Write - 1) / wal_segment_size);
      openLogTLI = tli;
      openLogFile = XLogFileOpen(openLogSegNo, tli);
      ReserveExternalFD();
    }
    // Add current page to the set of pending pages-to-dump
    if (npages === 0) {
      // first of group
      startidx = curridx;
      startoffset = and64(LogwrtResult.Write - 8192, wal_segment_size - 1) >>> 0;
    }
    npages++;
    // Dump the set if this will be the last loop iteration, or if we are
    // at the last page of the cache area (since the next page won't be
    // contiguous in memory), or if we are at the end of the logfile
    // segment.
    last_iteration = WriteRqst.Write <= LogwrtResult.Write;
    finishing_seg = !ispartialpage && (startoffset + (npages * XLOG_BLCKSZ >>> 0)) >>> 0 >= wal_segment_size >>> 0;
    if (last_iteration || curridx === XLogCtl.XLogCacheBlck || finishing_seg) {
      let from$: Mem = null, from = 0;
      let nbytes: number = 0;
      let nleft: number = 0;
      let written: number = 0;
      // OK to write the page(s)
      from$ = memOf($tmp = XLogCtl.pages.$add(startidx * XLOG_BLCKSZ)), from = offOf($tmp);
      nbytes = npages * XLOG_BLCKSZ;
      nleft = nbytes;
      let start = new instr_time();
      do {
        set_errno(0);
        // Measure I/O timing to write WAL data, for pg_stat_io.
        start.$set(pgstat_prepare_io_time(track_wal_io_timing));
        pgstat_report_wait_start(WAIT_EVENT_WAL_WRITE);
        written = pwrite(openLogFile, ptrTo(from$, from), nleft, startoffset);
        pgstat_report_wait_end();
        if (written <= 0) {
          let save_errno: number = 0;
          if (errno === EINTR) {
            continue;
          }
          save_errno = errno;
          const xlogfname = newBytes(64);
          XLogFileName(xlogfname, tli, openLogSegNo, wal_segment_size);
          set_errno(save_errno);
          throw ereport(24, $c, 2475, 'XLogWrite')(errcode_for_file_access(), errmsg("could not write to log file \"%s\" at offset %u, length %zu: %m", xlogfname, startoffset, nleft));
        }
        pgstat_count_io_op_time(IOOBJECT_WAL, IOCONTEXT_NORMAL, IOOP_WRITE, start.$clone(), 1, written);
        nleft -= written;
        from += written;
        startoffset = startoffset + written >>> 0;
      } while (nleft > 0);
      npages = 0;
      // If we just wrote the whole last page of a logfile segment,
      // fsync the segment immediately.  This avoids having to go back
      // and re-open prior segments when an fsync request comes along
      // later. Doing it here ensures that one and only one backend will
      // perform this fsync.
      //
      // This is also the right place to notify the Archiver that the
      // segment is ready to copy to archival storage, and to update the
      // timer for archive_timeout, and to signal for a checkpoint if
      // too many logfile segments have been used since the last
      // checkpoint.
      if (finishing_seg) {
        issue_xlog_fsync(openLogFile, openLogSegNo, tli);
        // signal that we need to wakeup walsenders later
        set_wake_wal_senders(true);
        LogwrtResult.Flush = LogwrtResult.Write; // end of page
        if (XLogArchiveMode > ARCHIVE_MODE_OFF) {
          XLogArchiveNotifySeg(openLogSegNo, tli);
        }
        XLogCtl.lastSegSwitchTime = time(null);
        XLogCtl.lastSegSwitchLSN = LogwrtResult.Flush;
        // Request a checkpoint if we've consumed too much xlog since
        // the last one.  For speed, we first check using the local
        // copy of RedoRecPtr, which might be out of date; if it looks
        // like a checkpoint is needed, forcibly update RedoRecPtr and
        // recheck.
        if (IsUnderPostmaster && XLogCheckpointNeeded(openLogSegNo)) {
          GetRedoRecPtr();
          if (XLogCheckpointNeeded(openLogSegNo)) {
            RequestCheckpoint(CHECKPOINT_CAUSE_XLOG);
          }
        }
      }
    }
    if (ispartialpage) {
      // Only asked to write a partial page
      LogwrtResult.Write = WriteRqst.Write;
      break;
    }
    curridx = curridx === XLogCtl.XLogCacheBlck ? 0 : curridx + 1;
    // If flexible, break out of loop as soon as we wrote something
    if (flexible && npages === 0) {
      break;
    }
  }
  // If asked to flush, do so
  if (LogwrtResult.Flush < WriteRqst.Flush && LogwrtResult.Flush < LogwrtResult.Write) {
    // Could get here without iterating above loop, in which case we might
    // have no open file or the wrong one.  However, we do not need to
    // fsync more than one file.
    if (wal_sync_method !== WAL_SYNC_METHOD_OPEN && wal_sync_method !== WAL_SYNC_METHOD_OPEN_DSYNC) {
      if (openLogFile >= 0 && Math.trunc((LogwrtResult.Write - 1) / wal_segment_size) !== openLogSegNo) {
        XLogFileClose();
      }
      if (openLogFile < 0) {
        openLogSegNo = Math.trunc((LogwrtResult.Write - 1) / wal_segment_size);
        openLogTLI = tli;
        openLogFile = XLogFileOpen(openLogSegNo, tli);
        ReserveExternalFD();
      }
      issue_xlog_fsync(openLogFile, openLogSegNo, tli);
    }
    // signal that we need to wakeup walsenders later
    set_wake_wal_senders(true);
    LogwrtResult.Flush = LogwrtResult.Write;
  }
  // Update shared-memory status
  //
  // We make sure that the shared 'request' values do not fall behind the
  // 'result' values.  This is not absolutely essential, but it saves some
  // code in a couple of places.
  spinOn(XLogCtl.$m, XLogCtl.$o + 448);
  if (XLogCtl.$m.getUn64(XLogCtl.$o + 184 /* LogwrtRqst.Write */) < LogwrtResult.Write) {
    XLogCtl.$m.setUn64(XLogCtl.$o + 184 /* LogwrtRqst.Write */, LogwrtResult.Write);
  }
  if (XLogCtl.$m.getUn64(XLogCtl.$o + 192 /* LogwrtRqst.Flush */) < LogwrtResult.Flush) {
    XLogCtl.$m.setUn64(XLogCtl.$o + 192 /* LogwrtRqst.Flush */, LogwrtResult.Flush);
  }
  spinOff(XLogCtl.$m, XLogCtl.$o + 448);
  // We write Write first, bar, then Flush.  When reading, the opposite must
  // be done (with a matching barrier in between), so that we always see a
  // Flush value that trails behind the Write value seen.
  pg_atomic_write_u64(XLogCtl.logWriteResult, BigInt(LogwrtResult.Write));
  pg_write_barrier();
  pg_atomic_write_u64(XLogCtl.logFlushResult, BigInt(LogwrtResult.Flush));
  // Defer notification until the caller has released its WAL locks.
  if (LogwrtResult.Flush > oldFlush) {
    primaryFlushWakeupPending = true;
  }
}

/**
 * Record the LSN for an asynchronous transaction commit/abort
 * and nudge the WALWriter if there is work for it to do.
 * (This should not be called for synchronous commits.)
 */
export function XLogSetAsyncXactLSN(asyncXactLSN: XLogRecPtr): void {
  const WriteRqstPtr: XLogRecPtr = asyncXactLSN;
  let sleeping: boolean = false;
  let wakeup: boolean = false;
  let prevAsyncXactLSN: XLogRecPtr = 0;
  spinOn(XLogCtl.$m, XLogCtl.$o + 448);
  sleeping = XLogCtl.WalWriterSleeping;
  prevAsyncXactLSN = XLogCtl.asyncXactLSN;
  if (XLogCtl.asyncXactLSN < asyncXactLSN) {
    XLogCtl.asyncXactLSN = asyncXactLSN;
  }
  spinOff(XLogCtl.$m, XLogCtl.$o + 448);
  // If somebody else already called this function with a more aggressive
  // LSN, they will have done what we needed (and perhaps more).
  if (asyncXactLSN <= prevAsyncXactLSN) {
    return;
  }
  // If the WALWriter is sleeping, kick it to make it come out of low-power
  // mode, so that this async commit will reach disk within the expected
  // amount of time.  Otherwise, determine whether it has enough WAL
  // available to flush, the same way that XLogBackgroundFlush() does.
  if (sleeping) {
    wakeup = true;
  } else {
    let flushblocks: number = 0;
    LogwrtResult.Flush = Number(pg_atomic_read_u64(XLogCtl.logFlushResult));
    pg_read_barrier();
    LogwrtResult.Write = Number(pg_atomic_read_u64(XLogCtl.logWriteResult));
    flushblocks = Math.trunc(WriteRqstPtr / XLOG_BLCKSZ) - Math.trunc(LogwrtResult.Flush / XLOG_BLCKSZ) | 0;
    if (WalWriterFlushAfter === 0 || flushblocks >= WalWriterFlushAfter) {
      wakeup = true;
    }
  }
  if (wakeup) {
    const procglobal: PROC_HDR = ProcGlobal;
    const walwriterProc: ProcNumber = procglobal.walwriterProc;
    if (walwriterProc !== -1) {
      SetLatch(PGPROC.at(ProcGlobal.allProcs, walwriterProc).procLatch);
    }
  }
}

/**
 * Record the LSN up to which we can remove WAL because it's not required by
 * any replication slot.
 */
export function XLogSetReplicationSlotMinimumLSN(lsn: XLogRecPtr): void {
  spinOn(XLogCtl.$m, XLogCtl.$o + 448);
  XLogCtl.replicationSlotMinLSN = lsn;
  spinOff(XLogCtl.$m, XLogCtl.$o + 448);
}

/**
 * Return the oldest LSN we must retain to satisfy the needs of some
 * replication slot.
 */
export function XLogGetReplicationSlotMinimumLSN(): XLogRecPtr {
  let retval: XLogRecPtr = 0;
  spinOn(XLogCtl.$m, XLogCtl.$o + 448);
  retval = XLogCtl.replicationSlotMinLSN;
  spinOff(XLogCtl.$m, XLogCtl.$o + 448);
  return retval;
}

/**
 * Advance minRecoveryPoint in control file.
 *
 * If we crash during recovery, we must reach this point again before the
 * database is consistent.
 *
 * If 'force' is true, 'lsn' argument is ignored. Otherwise, minRecoveryPoint
 * is only updated if it's not already greater than or equal to 'lsn'.
 */
export function UpdateMinRecoveryPoint(lsn: XLogRecPtr, force: boolean): void {
  // Quick check using our local copy of the variable
  if (!updateMinRecoveryPoint || !force && lsn <= LocalMinRecoveryPoint) {
    return;
  }
  // An invalid minRecoveryPoint means that we need to recover all the WAL,
  // i.e., we're doing crash recovery.  We never modify the control file's
  // value in that case, so we can short-circuit future checks here too. The
  // local values of minRecoveryPoint and minRecoveryPointTLI should not be
  // updated until crash recovery finishes.  We only do this for the startup
  // process as it should not update its own reference of minRecoveryPoint
  // until it has finished crash recovery to make sure that all WAL
  // available is replayed in this case.  This also saves from extra locks
  // taken on the control file from the startup process.
  if (LocalMinRecoveryPoint === 0 && InRecovery) {
    updateMinRecoveryPoint = false;
    return;
  }
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 9).lock, LW_EXCLUSIVE);
  // update local copy
  LocalMinRecoveryPoint = ControlFile.minRecoveryPoint;
  if (LocalMinRecoveryPoint === 0) {
    updateMinRecoveryPoint = false;
  } else if (force || LocalMinRecoveryPoint < lsn) {
    let newMinRecoveryPoint: XLogRecPtr = 0;
    const newMinRecoveryPointTLI = [0];
    // To avoid having to update the control file too often, we update it
    // all the way to the last record being replayed, even though 'lsn'
    // would suffice for correctness.  This also allows the 'force' case
    // to not need a valid 'lsn' value.
    //
    // Another important reason for doing it this way is that the passed
    // 'lsn' value could be bogus, i.e., past the end of available WAL, if
    // the caller got it from a corrupted heap page.  Accepting such a
    // value as the min recovery point would prevent us from coming up at
    // all.  Instead, we just log a warning and continue with recovery.
    // (See also the comments about corrupt LSNs in XLogFlush.)
    newMinRecoveryPoint = GetCurrentReplayRecPtr(newMinRecoveryPointTLI);
    if (!force && newMinRecoveryPoint < lsn) {
      elog(19, $c, 2780, 'UpdateMinRecoveryPoint')?.("xlog min recovery request %X/%08X is past current point %X/%08X", shr64(lsn, 32) >>> 0, lsn >>> 0, shr64(newMinRecoveryPoint, 32) >>> 0, newMinRecoveryPoint >>> 0);
    }
    // update control file
    if (ControlFile.minRecoveryPoint < newMinRecoveryPoint) {
      ControlFile.minRecoveryPoint = newMinRecoveryPoint;
      ControlFile.minRecoveryPointTLI = newMinRecoveryPointTLI[0];
      UpdateControlFile();
      LocalMinRecoveryPoint = newMinRecoveryPoint;
      ereport(13, $c, 2792, 'UpdateMinRecoveryPoint')?.(errmsg_internal("updated min recovery point to %X/%08X on timeline %u", shr64(newMinRecoveryPoint, 32) >>> 0, newMinRecoveryPoint >>> 0, newMinRecoveryPointTLI[0]));
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 9).lock);
}

/**
 * Ensure that all XLOG data through the given position is flushed to disk.
 *
 * NOTE: this differs from XLogWrite mainly in that the WALWriteLock is not
 * already held, and we try to avoid acquiring it if possible.
 */
export function XLogFlush(record: XLogRecPtr): void {
  let WriteRqstPtr: XLogRecPtr = 0;
  const insertTLI: TimeLineID = XLogCtl.InsertTimeLineID;
  // During REDO, we are reading not writing WAL.  Therefore, instead of
  // trying to flush the WAL, we should update minRecoveryPoint instead. We
  // test XLogInsertAllowed(), not InRecovery, because we need checkpointer
  // to act this way too, and because when it tries to write the
  // end-of-recovery checkpoint, it should indeed flush.
  if (!XLogInsertAllowed()) {
    UpdateMinRecoveryPoint(record, false);
    return;
  }
  // Quick exit if already known flushed
  if (record <= LogwrtResult.Flush) {
    return;
  }
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  // Since fsync is usually a horribly expensive operation, we try to
  // piggyback as much data as we can on each fsync: if we see any more data
  // entered into the xlog buffer, we'll write and fsync that too, so that
  // the final value of LogwrtResult.Flush is as large as possible. This
  // gives us some chance of avoiding another fsync immediately after.
  // initialize to given target; may increase below
  WriteRqstPtr = record;
  const WriteRqst = XLogwrtRqst.alloc();
  // Now wait until we get the write lock, or someone else does the flush
  // for us.
  for (;;) {
    let insertpos: XLogRecPtr = 0;
    // done already?
    LogwrtResult.Flush = Number(pg_atomic_read_u64(XLogCtl.logFlushResult));
    pg_read_barrier();
    LogwrtResult.Write = Number(pg_atomic_read_u64(XLogCtl.logWriteResult));
    if (record <= LogwrtResult.Flush) {
      break;
    }
    // Before actually performing the write, wait for all in-flight
    // insertions to the pages we're about to write to finish.
    spinOn(XLogCtl.$m, XLogCtl.$o + 448);
    if (WriteRqstPtr < XLogCtl.$m.getUn64(XLogCtl.$o + 184 /* LogwrtRqst.Write */)) {
      WriteRqstPtr = XLogCtl.$m.getUn64(XLogCtl.$o + 184 /* LogwrtRqst.Write */);
    }
    spinOff(XLogCtl.$m, XLogCtl.$o + 448);
    insertpos = WaitXLogInsertionsToFinish(WriteRqstPtr);
    // Try to get the write lock. If we can't get it immediately, wait
    // until it's released, and recheck if we still need to do the flush
    // or if the backend that held the lock did it for us already. This
    // helps to maintain a good rate of group committing when the system
    // is bottlenecked by the speed of fsyncing.
    if (!LWLockAcquireOrWait(LWLockPadded.at(MainLWLockArray, 8).lock, LW_EXCLUSIVE)) {
      // The lock is now free, but we didn't acquire it yet. Before we
      // do, loop back to check if someone else flushed the record for
      // us already.
      continue;
    }
    // Got the lock; recheck whether request is satisfied
    LogwrtResult.Flush = Number(pg_atomic_read_u64(XLogCtl.logFlushResult));
    pg_read_barrier();
    LogwrtResult.Write = Number(pg_atomic_read_u64(XLogCtl.logWriteResult));
    if (record <= LogwrtResult.Flush) {
      LWLockRelease(LWLockPadded.at(MainLWLockArray, 8).lock);
      break;
    }
    // Sleep before flush! By adding a delay here, we may give further
    // backends the opportunity to join the backlog of group commit
    // followers; this can significantly improve transaction throughput,
    // at the risk of increasing transaction latency.
    //
    // We do not sleep if enableFsync is not turned on, nor if there are
    // fewer than CommitSiblings other backends with active transactions.
    if (CommitDelay > 0 && enableFsync && MinimumActiveBackends(CommitSiblings)) {
      pgstat_report_wait_start(WAIT_EVENT_COMMIT_DELAY);
      pg_usleep(CommitDelay);
      pgstat_report_wait_end();
      // Re-check how far we can now flush the WAL. It's generally not
      // safe to call WaitXLogInsertionsToFinish while holding
      // WALWriteLock, because an in-progress insertion might need to
      // also grab WALWriteLock to make progress. But we know that all
      // the insertions up to insertpos have already finished, because
      // that's what the earlier WaitXLogInsertionsToFinish() returned.
      // We're only calling it again to allow insertpos to be moved
      // further forward, not to actually wait for anyone.
      insertpos = WaitXLogInsertionsToFinish(insertpos);
    }
    // try to write/flush later additions to XLOG as well
    WriteRqst.Write = insertpos;
    WriteRqst.Flush = insertpos;
    XLogWrite(setPlain(XLogwrtRqst.alloc(), WriteRqst, 16), insertTLI, false);
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 8).lock);
    // done
    break;
  }
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  // wake up walsenders now that we've released heavily contended locks
  WalSndWakeupProcessRequests(true, !RecoveryInProgress());
  // Wake up processes waiting for primary flush LSN to reach current flush
  // position.
  primaryFlushWakeupPending = false;
  WaitLSNWakeup(WAIT_LSN_TYPE_PRIMARY_FLUSH, LogwrtResult.Flush);
  // If we still haven't flushed to the request point then we have a
  // problem; most likely, the requested flush point is past end of XLOG.
  // This has been seen to occur when a disk page has a corrupted LSN.
  //
  // Formerly we treated this as a PANIC condition, but that hurts the
  // system's robustness rather than helping it: we do not want to take down
  // the whole system due to corruption on one data page.  In particular, if
  // the bad page is encountered again during recovery then we would be
  // unable to restart the database at all!  (This scenario actually
  // happened in the field several times with 7.1 releases.)  As of 8.4, bad
  // LSNs encountered during recovery are UpdateMinRecoveryPoint's problem;
  // the only time we can reach here during recovery is while flushing the
  // end-of-recovery checkpoint record, and we don't expect that to have a
  // bad LSN.
  //
  // Note that for calls from xact.c, the ERROR will be promoted to PANIC
  // since xact.c calls this routine inside a critical section.  However,
  // calls from bufmgr.c are not within critical sections and so we will not
  // force a restart for a bad LSN on a data page.
  if (LogwrtResult.Flush < record) {
    throw elog(21, $c, 2974, 'XLogFlush')("xlog flush request %X/%08X is not satisfied --- flushed only to %X/%08X", shr64(record, 32) >>> 0, record >>> 0, shr64(LogwrtResult.Flush, 32) >>> 0, LogwrtResult.Flush >>> 0);
  }
  // Cross-check XLogNeedsFlush().  Some of the checks of XLogFlush() and
  // XLogNeedsFlush() are duplicated, and this assertion ensures that these
  // remain consistent.
}

/**
 * Write & flush xlog, but without specifying exactly where to.
 *
 * We normally write only completed blocks; but if there is nothing to do on
 * that basis, we check for unwritten async commits in the current incomplete
 * block, and write through the latest one of those.  Thus, if async commits
 * are not being used, we will write complete blocks only.
 *
 * If, based on the above, there's anything to write we do so immediately. But
 * to avoid calling fsync, fdatasync et. al. at a rate that'd impact
 * concurrent IO, we only flush WAL every wal_writer_delay ms, or if there's
 * more than wal_writer_flush_after unflushed blocks.
 *
 * We can guarantee that async commits reach disk after at most three
 * wal_writer_delay cycles. (When flushing complete blocks, we allow XLogWrite
 * to write "flexibly", meaning it can stop at the end of the buffer ring;
 * this makes a difference only with very high load or long wal_writer_delay,
 * but imposes one extra cycle for the worst case for async commits.)
 *
 * This routine is invoked periodically by the background walwriter process.
 *
 * Returns true if there was any work to do, even if we skipped flushing due
 * to wal_writer_delay/wal_writer_flush_after.
 */
let XLogBackgroundFlush$lastflush: TimestampTz = 0n;

export function XLogBackgroundFlush(): boolean {
  let flexible: boolean = true;
  let now: TimestampTz = 0n;
  let flushblocks: number = 0;
  let insertTLI: TimeLineID = 0;
  // XLOG doesn't need flushing during recovery
  if (RecoveryInProgress()) {
    return false;
  }
  // Since we're not in recovery, InsertTimeLineID is set and can't change,
  // so we can read it without a lock.
  insertTLI = XLogCtl.InsertTimeLineID;
  // read updated LogwrtRqst
  spinOn(XLogCtl.$m, XLogCtl.$o + 448);
  let WriteRqst = XLogwrtRqst.alloc();
  setPlain(WriteRqst, XLogCtl.LogwrtRqst, 16);
  spinOff(XLogCtl.$m, XLogCtl.$o + 448);
  // back off to last completed page boundary
  WriteRqst.Write -= WriteRqst.Write % XLOG_BLCKSZ;
  // if we have already flushed that far, consider async commit records
  LogwrtResult.Flush = Number(pg_atomic_read_u64(XLogCtl.logFlushResult));
  pg_read_barrier();
  LogwrtResult.Write = Number(pg_atomic_read_u64(XLogCtl.logWriteResult));
  if (WriteRqst.Write <= LogwrtResult.Flush) {
    spinOn(XLogCtl.$m, XLogCtl.$o + 448);
    WriteRqst.Write = XLogCtl.asyncXactLSN;
    spinOff(XLogCtl.$m, XLogCtl.$o + 448);
    flexible = false; // ensure it all gets written
  }
  // If already known flushed, we're done. Just need to check if we are
  // holding an open file handle to a logfile that's no longer in use,
  // preventing the file from being deleted.
  if (WriteRqst.Write <= LogwrtResult.Flush) {
    if (openLogFile >= 0) {
      if (Math.trunc((LogwrtResult.Write - 1) / wal_segment_size) !== openLogSegNo) {
        XLogFileClose();
      }
    }
    return false;
  }
  // Determine how far to flush WAL, based on the wal_writer_delay and
  // wal_writer_flush_after GUCs.
  //
  // Note that XLogSetAsyncXactLSN() performs similar calculation based on
  // wal_writer_flush_after, to decide when to wake us up.  Make sure the
  // logic is the same in both places if you change this.
  now = GetCurrentTimestamp();
  flushblocks = Math.trunc(WriteRqst.Write / XLOG_BLCKSZ) - Math.trunc(LogwrtResult.Flush / XLOG_BLCKSZ) | 0;
  if (WalWriterFlushAfter === 0 || XLogBackgroundFlush$lastflush === 0n) {
    // first call, or block based limits disabled
    WriteRqst.Flush = WriteRqst.Write;
    XLogBackgroundFlush$lastflush = now;
  } else if (TimestampDifferenceExceeds(XLogBackgroundFlush$lastflush, now, WalWriterDelay)) {
    // Flush the writes at least every WalWriterDelay ms. This is
    // important to bound the amount of time it takes for an asynchronous
    // commit to hit disk.
    WriteRqst.Flush = WriteRqst.Write;
    XLogBackgroundFlush$lastflush = now;
  } else if (flushblocks >= WalWriterFlushAfter) {
    // exceeded wal_writer_flush_after blocks, flush
    WriteRqst.Flush = WriteRqst.Write;
    XLogBackgroundFlush$lastflush = now;
  } else {
    // no flushing, this time round
    WriteRqst.Flush = InvalidXLogRecPtr;
  }
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  // now wait for any in-progress insertions to finish and get write lock
  WaitXLogInsertionsToFinish(WriteRqst.Write);
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 8).lock, LW_EXCLUSIVE);
  LogwrtResult.Flush = Number(pg_atomic_read_u64(XLogCtl.logFlushResult));
  pg_read_barrier();
  LogwrtResult.Write = Number(pg_atomic_read_u64(XLogCtl.logWriteResult));
  if (WriteRqst.Write > LogwrtResult.Write || WriteRqst.Flush > LogwrtResult.Flush) {
    XLogWrite(setPlain(XLogwrtRqst.alloc(), WriteRqst, 16), insertTLI, flexible);
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 8).lock);
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  // wake up walsenders now that we've released heavily contended locks
  WalSndWakeupProcessRequests(true, !RecoveryInProgress());
  // Wake up processes waiting for primary flush LSN to reach current flush
  // position.
  primaryFlushWakeupPending = false;
  WaitLSNWakeup(WAIT_LSN_TYPE_PRIMARY_FLUSH, LogwrtResult.Flush);
  // Great, done. To take some work off the critical path, try to initialize
  // as many of the no-longer-needed WAL buffers for future use as we can.
  AdvanceXLInsertBuffer(InvalidXLogRecPtr, insertTLI, true);
  // If we determined that we need to write data, but somebody else
  // wrote/flushed already, it should be considered as being active, to
  // avoid hibernating too early.
  return true;
}

/**
 * Test whether XLOG data has been flushed up to (at least) the given
 * position, or whether the minimum recovery point has been updated past
 * the given position.
 *
 * Returns true if a flush is still needed, or if the minimum recovery point
 * must be updated.
 *
 * It is possible that someone else is already in the process of flushing
 * that far, or has updated the minimum recovery point up to the given
 * position.
 */
export function XLogNeedsFlush(record: XLogRecPtr): boolean {
  // During recovery, we don't flush WAL but update minRecoveryPoint
  // instead. So "needs flush" is taken to mean whether minRecoveryPoint
  // would need to be updated.
  //
  // Using XLogInsertAllowed() rather than RecoveryInProgress() matters for
  // the case of an end-of-recovery checkpoint, where WAL data is flushed.
  // This check should be consistent with the one in XLogFlush().
  if (!XLogInsertAllowed()) {
    // Quick exit if already known to be updated or cannot be updated
    if (!updateMinRecoveryPoint || record <= LocalMinRecoveryPoint) {
      return false;
    }
    // An invalid minRecoveryPoint means that we need to recover all the
    // WAL, i.e., we're doing crash recovery.  We never modify the control
    // file's value in that case, so we can short-circuit future checks
    // here too.  This triggers a quick exit path for the startup process,
    // which cannot update its local copy of minRecoveryPoint as long as
    // it has not replayed all WAL available when doing crash recovery.
    if (LocalMinRecoveryPoint === 0 && InRecovery) {
      updateMinRecoveryPoint = false;
      return false;
    }
    // Update local copy of minRecoveryPoint. But if the lock is busy,
    // just return a conservative guess.
    if (!LWLockConditionalAcquire(LWLockPadded.at(MainLWLockArray, 9).lock, LW_SHARED)) {
      return true;
    }
    LocalMinRecoveryPoint = ControlFile.minRecoveryPoint;
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 9).lock);
    // Check minRecoveryPoint for any other process than the startup
    // process doing crash recovery, which should not update the control
    // file value if crash recovery is still running.
    if (LocalMinRecoveryPoint === 0) {
      updateMinRecoveryPoint = false;
    }
    // check again
    if (record <= LocalMinRecoveryPoint || !updateMinRecoveryPoint) {
      return false;
    } else {
      return true;
    }
  }
  // Quick exit if already known flushed
  if (record <= LogwrtResult.Flush) {
    return false;
  }
  // read LogwrtResult and update local state
  LogwrtResult.Flush = Number(pg_atomic_read_u64(XLogCtl.logFlushResult));
  pg_read_barrier();
  LogwrtResult.Write = Number(pg_atomic_read_u64(XLogCtl.logWriteResult));
  // check again
  if (record <= LogwrtResult.Flush) {
    return false;
  }
  return true;
}

/**
 * Try to make a given XLOG file segment exist.
 *
 * logsegno: identify segment.
 *
 * *added: on return, true if this call raised the number of extant segments.
 *
 * path: on return, this char[MAXPGPATH] has the path to the logsegno file.
 *
 * Returns -1 or FD of opened file.  A -1 here is not an error; a caller
 * wanting an open segment should attempt to open "path", which usually will
 * succeed.  (This is weird, but it's efficient for the callers.)
 */
export function XLogFileInitInternal(logsegno: XLogSegNo, logtli: TimeLineID, added: Arr<boolean>, path: Ptr): number {
  const installed_segno = [0];
  let max_segno: XLogSegNo = 0;
  let fd: number = 0;
  let save_errno: number = 0;
  let open_flags: number = O_RDWR | O_CREAT | O_EXCL | PG_BINARY;
  XLogFilePath(path, logtli, logsegno, wal_segment_size);
  // Try to use existent file (checkpoint maker may have created it already)
  added[0] = false;
  fd = BasicOpenFile(path, O_RDWR | PG_BINARY | O_CLOEXEC | get_sync_bit(wal_sync_method));
  if (fd < 0) {
    if (errno !== ENOENT) {
      throw ereport(21, $c, 3275, 'XLogFileInitInternal')(errcode_for_file_access(), errmsg("could not open file \"%s\": %m", path));
    }
  } else {
    return fd;
  }
  // Initialize an empty (all zeroes) segment.  NOTE: it is possible that
  // another process is doing the same thing.  If so, we will end up
  // pre-creating an extra log segment.  That seems OK, and better than
  // holding the lock throughout this lengthy process.
  elog(13, $c, 3288, 'XLogFileInitInternal')?.("creating and filling new WAL file");
  const tmppath = newBytes(1024);
  pg_snprintf(tmppath, MAXPGPATH, "pg_wal/xlogtemp.%d", getpid());
  unlink(tmppath);
  if (io_direct_flags & IO_DIRECT_WAL_INIT) {
    open_flags |= PG_O_DIRECT;
  }
  // do not use get_sync_bit() here --- want to fsync only at end of fill
  fd = BasicOpenFile(tmppath, open_flags);
  if (fd < 0) {
    throw ereport(21, $c, 3300, 'XLogFileInitInternal')(errcode_for_file_access(), errmsg("could not create file \"%s\": %m", tmppath));
  }
  let io_start = new instr_time();
  // Measure I/O timing when initializing segment
  io_start.$set(pgstat_prepare_io_time(track_wal_io_timing));
  pgstat_report_wait_start(WAIT_EVENT_WAL_INIT_WRITE);
  save_errno = 0;
  if (wal_init_zero) {
    let rc: number = 0;
    // Zero-fill the file.  With this setting, we do this the hard way to
    // ensure that all the file space has really been allocated.  On
    // platforms that allow "holes" in files, just seeking to the end
    // doesn't allocate intermediate space.  This way, we know that we
    // have all the space and (after the fsync below) that all the
    // indirect blocks are down on disk.  Therefore, fdatasync(2) or
    // O_DSYNC will be sufficient to sync future writes to the log file.
    rc = pg_pwrite_zeros(fd, wal_segment_size, 0);
    if (rc < 0) {
      save_errno = errno;
    }
  } else {
    // Otherwise, seeking to the end and writing a solitary byte is
    // enough.
    set_errno(0);
    if (pwrite(fd, $("\u0000"), 1, wal_segment_size - 1) !== 1) {
      // if write didn't set errno, assume no disk space
      save_errno = errno ? errno : ENOSPC;
    }
  }
  pgstat_report_wait_end();
  if (save_errno) {
    // If we fail to make the file, delete it to release disk space
    unlink(tmppath);
    close(fd);
    set_errno(save_errno);
    throw ereport(21, $c, 3353, 'XLogFileInitInternal')(errcode_for_file_access(), errmsg("could not write to file \"%s\": %m", tmppath));
  }
  // A full segment worth of data is written when using wal_init_zero. One
  // byte is written when not using it.
  pgstat_count_io_op_time(IOOBJECT_WAL, IOCONTEXT_INIT, IOOP_WRITE, io_start.$clone(), 1, wal_init_zero ? wal_segment_size : 1);
  // Measure I/O timing when flushing segment
  io_start.$set(pgstat_prepare_io_time(track_wal_io_timing));
  pgstat_report_wait_start(WAIT_EVENT_WAL_INIT_SYNC);
  if (pg_fsync(fd) !== 0) {
    save_errno = errno;
    close(fd);
    set_errno(save_errno);
    throw ereport(21, $c, 3375, 'XLogFileInitInternal')(errcode_for_file_access(), errmsg("could not fsync file \"%s\": %m", tmppath));
  }
  pgstat_report_wait_end();
  pgstat_count_io_op_time(IOOBJECT_WAL, IOCONTEXT_INIT, IOOP_FSYNC, io_start.$clone(), 1, 0);
  if (close(fd) !== 0) {
    throw ereport(21, $c, 3385, 'XLogFileInitInternal')(errcode_for_file_access(), errmsg("could not close file \"%s\": %m", tmppath));
  }
  // Now move the segment into place with its final name.  Cope with
  // possibility that someone else has created the file while we were
  // filling ours: if so, use ours to pre-create a future log segment.
  installed_segno[0] = logsegno;
  // XXX: What should we use as max_segno? We used to use XLOGfileslop when
  // that was a constant, but that was always a bit dubious: normally, at a
  // checkpoint, XLOGfileslop was the offset from the checkpoint record, but
  // here, it was the offset from the insert location. We can't do the
  // normal XLOGfileslop calculation here because we don't have access to
  // the prior checkpoint's redo location. So somewhat arbitrarily, just use
  // CheckPointSegments.
  max_segno = logsegno + CheckPointSegments;
  if (InstallXLogFileSegment(installed_segno, tmppath, true, max_segno, logtli)) {
    added[0] = true;
    elog(13, $c, 3410, 'XLogFileInitInternal')?.("done creating and filling new WAL file");
  } else {
    // No need for any more future segments, or InstallXLogFileSegment()
    // failed to rename the file into place. If the rename failed, a
    // caller opening the file may fail.
    unlink(tmppath);
    elog(13, $c, 3420, 'XLogFileInitInternal')?.("abandoned new WAL file");
  }
  return -1;
}

/**
 * Create a new XLOG file segment, or open a pre-existing one.
 *
 * logsegno: identify segment to be created/opened.
 *
 * Returns FD of opened file.
 *
 * Note: errors here are ERROR not PANIC because we might or might not be
 * inside a critical section (eg, during checkpoint there is no reason to
 * take down the system on failure).  They will promote to PANIC if we are
 * in a critical section.
 */
export function XLogFileInit(logsegno: XLogSegNo, logtli: TimeLineID): number {
  const ignore_added = [false];
  let fd: number = 0;
  const path = newBytes(1024);
  fd = XLogFileInitInternal(logsegno, logtli, ignore_added, path);
  if (fd >= 0) {
    return fd;
  }
  // Now open original target segment (might not be file I just made)
  fd = BasicOpenFile(path, O_RDWR | PG_BINARY | O_CLOEXEC | get_sync_bit(wal_sync_method));
  if (fd < 0) {
    throw ereport(21, $c, 3455, 'XLogFileInit')(errcode_for_file_access(), errmsg("could not open file \"%s\": %m", path));
  }
  return fd;
}

/**
 * Create a new XLOG file segment by copying a pre-existing one.
 *
 * destsegno: identify segment to be created.
 *
 * srcTLI, srcsegno: identify segment to be copied (could be from
 *   a different timeline)
 *
 * upto: how much of the source file to copy (the rest is filled with
 *   zeros)
 *
 * Currently this is only used during recovery, and so there are no locking
 * considerations.  But we should be just as tense as XLogFileInit to avoid
 * emplacing a bogus file.
 */
export function XLogFileCopy(destTLI: TimeLineID, destsegno_in: XLogSegNo, srcTLI: TimeLineID, srcsegno: XLogSegNo, upto: number): void {
  const destsegno = [destsegno_in];
  let srcfd: number = 0;
  let fd: number = 0;
  let nbytes: number = 0;
  const path = newBytes(1024);
  // Open the source file
  XLogFilePath(path, srcTLI, srcsegno, wal_segment_size);
  srcfd = OpenTransientFile(path, O_RDONLY | PG_BINARY);
  if (srcfd < 0) {
    throw ereport(21, $c, 3494, 'XLogFileCopy')(errcode_for_file_access(), errmsg("could not open file \"%s\": %m", path));
  }
  const tmppath = newBytes(1024);
  // Copy into a temp file name.
  pg_snprintf(tmppath, MAXPGPATH, "pg_wal/xlogtemp.%d", getpid());
  unlink(tmppath);
  // do not use get_sync_bit() here --- want to fsync only at end of fill
  fd = OpenTransientFile(tmppath, O_RDWR | O_CREAT | O_EXCL | PG_BINARY);
  if (fd < 0) {
    throw ereport(21, $c, 3508, 'XLogFileCopy')(errcode_for_file_access(), errmsg("could not create file \"%s\": %m", tmppath));
  }
  const buffer = PGAlignedXLogBlock.alloc();
  // Do the data copying.
  for (nbytes = 0; nbytes < wal_segment_size; nbytes = nbytes + PGAlignedXLogBlock.$size | 0) {
    let nread: number = 0;
    nread = upto - nbytes;
    // The part that is not read from the source file is filled with
    // zeros.
    if (nread < PGAlignedXLogBlock.$size) {
      memset(buffer.data, 0, PGAlignedXLogBlock.$size);
    }
    if (nread > 0) {
      let r: number = 0;
      if (nread > PGAlignedXLogBlock.$size) {
        nread = PGAlignedXLogBlock.$size;
      }
      pgstat_report_wait_start(WAIT_EVENT_WAL_COPY_READ);
      r = read(srcfd, buffer.data, nread) | 0;
      if (r !== nread) {
        if (r < 0) {
          throw ereport(21, $c, 3539, 'XLogFileCopy')(errcode_for_file_access(), errmsg("could not read file \"%s\": %m", path));
        } else {
          throw ereport(21, $c, 3544, 'XLogFileCopy')(errcode(16779816), errmsg("could not read file \"%s\": read %d of %zu", path, r, nread));
        }
      }
      pgstat_report_wait_end();
    }
    set_errno(0);
    pgstat_report_wait_start(WAIT_EVENT_WAL_COPY_WRITE);
    if ((write(fd, buffer.data, PGAlignedXLogBlock.$size) | 0) !== PGAlignedXLogBlock.$size) {
      const save_errno: number = errno;
      // If we fail to make the file, delete it to release disk space
      unlink(tmppath);
      // if write didn't set errno, assume problem is no disk space
      set_errno(save_errno ? save_errno : ENOSPC);
      throw ereport(21, $c, 3564, 'XLogFileCopy')(errcode_for_file_access(), errmsg("could not write to file \"%s\": %m", tmppath));
    }
    pgstat_report_wait_end();
  }
  pgstat_report_wait_start(WAIT_EVENT_WAL_COPY_SYNC);
  if (pg_fsync(fd) !== 0) {
    ereport(data_sync_elevel(21), $c, 3573, 'XLogFileCopy')?.(errcode_for_file_access(), errmsg("could not fsync file \"%s\": %m", tmppath));
  }
  pgstat_report_wait_end();
  if (CloseTransientFile(fd) !== 0) {
    throw ereport(21, $c, 3579, 'XLogFileCopy')(errcode_for_file_access(), errmsg("could not close file \"%s\": %m", tmppath));
  }
  if (CloseTransientFile(srcfd) !== 0) {
    throw ereport(21, $c, 3584, 'XLogFileCopy')(errcode_for_file_access(), errmsg("could not close file \"%s\": %m", path));
  }
  // Now move the segment into place with its final name.
  if (!InstallXLogFileSegment(destsegno, tmppath, false, 0, destTLI)) {
    throw elog(21, $c, 3592, 'XLogFileCopy')("InstallXLogFileSegment should not have failed");
  }
}

/**
 * Install a new XLOG segment file as a current or future log segment.
 *
 * This is used both to install a newly-created segment (which has a temp
 * filename while it's being created) and to recycle an old segment.
 *
 * *segno: identify segment to install as (or first possible target).
 * When find_free is true, this is modified on return to indicate the
 * actual installation location or last segment searched.
 *
 * tmppath: initial name of file to install.  It will be renamed into place.
 *
 * find_free: if true, install the new segment at the first empty segno
 * number at or after the passed numbers.  If false, install the new segment
 * exactly where specified, deleting any existing segment file there.
 *
 * max_segno: maximum segment number to install the new file as.  Fail if no
 * free slot is found between *segno and max_segno. (Ignored when find_free
 * is false.)
 *
 * tli: The timeline on which the new segment should be installed.
 *
 * Returns true if the file was installed successfully.  false indicates that
 * max_segno limit was exceeded, the startup process has disabled this
 * function for now, or an error occurred while renaming the file into place.
 */
export function InstallXLogFileSegment(segno: Arr<XLogSegNo>, tmppath: Ptr, find_free: boolean, max_segno: XLogSegNo, tli: TimeLineID): boolean {
  const path = newBytes(1024);
  XLogFilePath(path, tli, segno[0], wal_segment_size);
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 9).lock, LW_EXCLUSIVE);
  if (!XLogCtl.InstallXLogFileSegmentActive) {
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 9).lock);
    return false;
  }
  if (!find_free) {
    // Force installation: get rid of any pre-existing segment file
    durable_unlink(path, DEBUG1);
  } else {
    const stat_buf = new stat_();
    // Find a free slot to put it in
    while (stat(path, stat_buf) === 0) {
      if (segno[0] >= max_segno) {
        // Failed to find a free slot within specified range
        LWLockRelease(LWLockPadded.at(MainLWLockArray, 9).lock);
        return false;
      }
      segno[0]++;
      XLogFilePath(path, tli, segno[0], wal_segment_size);
    }
  }
  if (durable_rename(tmppath, path, LOG) !== 0) {
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 9).lock);
    // durable_rename already emitted log message
    return false;
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 9).lock);
  return true;
}

/** Open a pre-existing logfile segment for writing. */
export function XLogFileOpen(segno: XLogSegNo, tli: TimeLineID): number {
  let fd: number = 0;
  const path = newBytes(1024);
  XLogFilePath(path, tli, segno, wal_segment_size);
  fd = BasicOpenFile(path, O_RDWR | PG_BINARY | O_CLOEXEC | get_sync_bit(wal_sync_method));
  if (fd < 0) {
    throw ereport(24, $c, 3687, 'XLogFileOpen')(errcode_for_file_access(), errmsg("could not open file \"%s\": %m", path));
  }
  return fd;
}

/** Close the current logfile segment for writing. */
export function XLogFileClose(): void {
  // WAL segment files will not be re-read in normal operation, so we advise
  // the OS to release any cached pages.  But do not do so if WAL archiving
  // or streaming is active, because archiver and walsender process could
  // use the cache to read the WAL segment.
  if (close(openLogFile) !== 0) {
    const save_errno: number = errno;
    const xlogfname = newBytes(64);
    XLogFileName(xlogfname, openLogTLI, openLogSegNo, wal_segment_size);
    set_errno(save_errno);
    throw ereport(24, $c, 3720, 'XLogFileClose')(errcode_for_file_access(), errmsg("could not close file \"%s\": %m", xlogfname));
  }
  openLogFile = -1;
  ReleaseExternalFD();
}

/**
 * Preallocate log files beyond the specified log endpoint.
 *
 * XXX this is currently extremely conservative, since it forces only one
 * future log segment to exist, and even that only if we are 75% done with
 * the current one.  This is only appropriate for very low-WAL-volume systems.
 * High-volume systems will be OK once they've built up a sufficient set of
 * recycled log segments, but the startup transient is likely to include
 * a lot of segment creations by foreground processes, which is not so good.
 *
 * XLogFileInitInternal() can ereport(ERROR).  All known causes indicate big
 * trouble; for example, a full filesystem is one cause.  The checkpoint WAL
 * and/or ControlFile updates already completed.  If a RequestCheckpoint()
 * initiated the present checkpoint and an ERROR ends this function, the
 * command that called RequestCheckpoint() fails.  That's not ideal, but it's
 * not worth contorting more functions to use caller-specified elevel values.
 * (With or without RequestCheckpoint(), an ERROR forestalls some inessential
 * reporting and resource reclamation.)
 */
export function PreallocXlogFiles(endptr: XLogRecPtr, tli: TimeLineID): void {
  let _logSegNo: XLogSegNo = 0;
  let lf: number = 0;
  const added = [false];
  let offset: bigint = 0n;
  if (!XLogCtl.InstallXLogFileSegmentActive) {
    return; // unlocked check says no
  }
  _logSegNo = Math.trunc((endptr - 1) / wal_segment_size);
  offset = BigInt(and64(endptr - 1, wal_segment_size - 1));
  if (offset >= BigInt(Math.trunc(0.75 * wal_segment_size) >>> 0)) {
    _logSegNo++;
    const path = newBytes(1024);
    lf = XLogFileInitInternal(_logSegNo, tli, added, path);
    if (lf >= 0) {
      close(lf);
    }
    if (added[0]) {
      CheckpointStats.ckpt_segs_added++;
    }
  }
}

/**
 * Throws an error if the given log segment has already been removed or
 * recycled. The caller should only pass a segment that it knows to have
 * existed while the server has been running, as this function always
 * succeeds if no WAL segments have been removed since startup.
 * 'tli' is only used in the error message.
 *
 * Note: this function guarantees to keep errno unchanged on return.
 * This supports callers that use this to possibly deliver a better
 * error message about a missing file, while still being able to throw
 * a normal file-access error afterwards, if this does return.
 */
export function CheckXLogRemoved(segno: XLogSegNo, tli: TimeLineID): void {
  const save_errno: number = errno;
  let lastRemovedSegNo: XLogSegNo = 0;
  spinOn(XLogCtl.$m, XLogCtl.$o + 448);
  lastRemovedSegNo = XLogCtl.lastRemovedSegNo;
  spinOff(XLogCtl.$m, XLogCtl.$o + 448);
  if (segno <= lastRemovedSegNo) {
    const filename = newBytes(64);
    XLogFileName(filename, tli, segno, wal_segment_size);
    set_errno(save_errno);
    throw ereport(21, $c, 3801, 'CheckXLogRemoved')(errcode_for_file_access(), errmsg("requested WAL segment %s has already been removed", filename));
  }
  set_errno(save_errno);
}

/**
 * Return the last WAL segment removed, or 0 if no segment has been removed
 * since startup.
 *
 * NB: the result can be out of date arbitrarily fast, the caller has to deal
 * with that.
 */
export function XLogGetLastRemovedSegno(): XLogSegNo {
  let lastRemovedSegNo: XLogSegNo = 0;
  spinOn(XLogCtl.$m, XLogCtl.$o + 448);
  lastRemovedSegNo = XLogCtl.lastRemovedSegNo;
  spinOff(XLogCtl.$m, XLogCtl.$o + 448);
  return lastRemovedSegNo;
}

/**
 * Return the oldest WAL segment on the given TLI that still exists in
 * XLOGDIR, or 0 if none.
 */
export function XLogGetOldestSegno(tli: TimeLineID): XLogSegNo {
  let xldir: DIR = null;
  let xlde: dirent = null;
  let oldest_segno: XLogSegNo = 0;
  xldir = AllocateDir($("pg_wal"));
  while ((xlde = ReadDir(xldir, $("pg_wal"))) !== null) {
    const file_tli = [0];
    const file_segno = [0];
    // Ignore files that are not XLOG segments.
    if (!IsXLogFileName(xlde.d_name)) {
      continue;
    }
    // Parse filename to get TLI and segno.
    XLogFromFileName(xlde.d_name, file_tli, file_segno, wal_segment_size);
    // Ignore anything that's not from the TLI of interest.
    if (tli !== file_tli[0]) {
      continue;
    }
    // If it's the oldest so far, update oldest_segno.
    if (oldest_segno === 0 || file_segno[0] < oldest_segno) {
      oldest_segno = file_segno[0];
    }
  }
  FreeDir(xldir);
  return oldest_segno;
}

/**
 * Update the last removed segno pointer in shared memory, to reflect that the
 * given XLOG file has been removed.
 */
export function UpdateLastRemovedPtr(filename: Ptr): void {
  const tli = [0];
  const segno = [0];
  XLogFromFileName(filename, tli, segno, wal_segment_size);
  spinOn(XLogCtl.$m, XLogCtl.$o + 448);
  if (segno[0] > XLogCtl.lastRemovedSegNo) {
    XLogCtl.lastRemovedSegNo = segno[0];
  }
  spinOff(XLogCtl.$m, XLogCtl.$o + 448);
}

/**
 * Remove all temporary log files in pg_wal
 *
 * This is called at the beginning of recovery after a previous crash,
 * at a point where no other processes write fresh WAL data.
 */
export function RemoveTempXlogFiles(): void {
  let xldir: DIR = null;
  let xlde: dirent = null;
  elog(13, $c, 3896, 'RemoveTempXlogFiles')?.("removing all temporary WAL segments");
  xldir = AllocateDir($("pg_wal"));
  while ((xlde = ReadDir(xldir, $("pg_wal"))) !== null) {
    if (strncmp(xlde.d_name, $("xlogtemp."), 9) !== 0) {
      continue;
    }
    const path = newBytes(1024);
    pg_snprintf(path, MAXPGPATH, "pg_wal/%s", xlde.d_name);
    unlink(path);
    elog(13, $c, 3908, 'RemoveTempXlogFiles')?.("removed temporary WAL segment \"%s\"", path);
  }
  FreeDir(xldir);
}

/**
 * Recycle or remove all log files older or equal to passed segno.
 *
 * endptr is current (or recent) end of xlog, and lastredoptr is the
 * redo pointer of the last checkpoint. These are used to determine
 * whether we want to recycle rather than delete no-longer-wanted log files.
 *
 * insertTLI is the current timeline for XLOG insertion. Any recycled
 * segments should be reused for this timeline.
 */
export function RemoveOldXlogFiles(segno: XLogSegNo, lastredoptr: XLogRecPtr, endptr: XLogRecPtr, insertTLI: TimeLineID): void {
  let xldir: DIR = null;
  let xlde: dirent = null;
  const endlogSegNo = [0];
  let recycleSegNo: XLogSegNo = 0;
  // Initialize info about where to try to recycle to
  endlogSegNo[0] = Math.trunc(endptr / wal_segment_size);
  recycleSegNo = XLOGfileslop(lastredoptr);
  const lastoff = newBytes(64);
  // Construct a filename of the last segment to be kept. The timeline ID
  // doesn't matter, we ignore that in the comparison. (During recovery,
  // InsertTimeLineID isn't set, so we can't use that.)
  XLogFileName(lastoff, 0, segno, wal_segment_size);
  elog(13, $c, 3944, 'RemoveOldXlogFiles')?.("attempting to remove WAL segments older than log file %s", lastoff);
  xldir = AllocateDir($("pg_wal"));
  while ((xlde = ReadDir(xldir, $("pg_wal"))) !== null) {
    // Ignore files that are not XLOG segments
    if (!IsXLogFileName(xlde.d_name) && !IsPartialXLogFileName(xlde.d_name)) {
      continue;
    }
    // We ignore the timeline part of the XLOG segment identifiers in
    // deciding whether a segment is still needed.  This ensures that we
    // won't prematurely remove a segment from a parent timeline. We could
    // probably be a little more proactive about removing segments of
    // non-parent timelines, but that would be a whole lot more
    // complicated.
    //
    // We use the alphanumeric sorting property of the filenames to decide
    // which ones are earlier than the lastoff segment.
    if (strcmp(xlde.d_name.$add(8), lastoff.$add(8)) <= 0) {
      if (XLogArchiveCheckDone(xlde.d_name)) {
        // Update the last removed location in shared memory first
        UpdateLastRemovedPtr(xlde.d_name);
        RemoveXlogFile(xlde, recycleSegNo, endlogSegNo, insertTLI);
      }
    }
  }
  FreeDir(xldir);
}

/**
 * Recycle or remove WAL files that are not part of the given timeline's
 * history.
 *
 * This is called during recovery, whenever we switch to follow a new
 * timeline, and at the end of recovery when we create a new timeline. We
 * wouldn't otherwise care about extra WAL files lying in pg_wal, but they
 * might be leftover pre-allocated or recycled WAL segments on the old timeline
 * that we haven't used yet, and contain garbage. If we just leave them in
 * pg_wal, they will eventually be archived, and we can't let that happen.
 * Files that belong to our timeline history are valid, because we have
 * successfully replayed them, but from others we can't be sure.
 *
 * 'switchpoint' is the current point in WAL where we switch to new timeline,
 * and 'newTLI' is the new timeline we switch to.
 */
export function RemoveNonParentXlogFiles(switchpoint: XLogRecPtr, newTLI: TimeLineID): void {
  let xldir: DIR = null;
  let xlde: dirent = null;
  const endLogSegNo = [0];
  let switchLogSegNo: XLogSegNo = 0;
  let recycleSegNo: XLogSegNo = 0;
  // Initialize info about where to begin the work.  This will recycle,
  // somewhat arbitrarily, 10 future segments.
  switchLogSegNo = Math.trunc((switchpoint - 1) / wal_segment_size);
  endLogSegNo[0] = Math.trunc(switchpoint / wal_segment_size);
  recycleSegNo = endLogSegNo[0] + 10;
  const switchseg = newBytes(64);
  // Construct a filename of the last segment to be kept.
  XLogFileName(switchseg, newTLI, switchLogSegNo, wal_segment_size);
  elog(13, $c, 4021, 'RemoveNonParentXlogFiles')?.("attempting to remove WAL segments newer than log file %s", switchseg);
  xldir = AllocateDir($("pg_wal"));
  while ((xlde = ReadDir(xldir, $("pg_wal"))) !== null) {
    // Ignore files that are not XLOG segments
    if (!IsXLogFileName(xlde.d_name)) {
      continue;
    }
    // Remove files that are on a timeline older than the new one we're
    // switching to, but with a segment number >= the first segment on the
    // new timeline.
    if (strncmp(xlde.d_name, switchseg, 8) < 0 && strcmp(xlde.d_name.$add(8), switchseg.$add(8)) > 0) {
      // If the file has already been marked as .ready, however, don't
      // remove it yet. It should be OK to remove it - files that are
      // not part of our timeline history are not required for recovery
      // - but seems safer to let them be archived and removed later.
      if (!XLogArchiveIsReady(xlde.d_name)) {
        RemoveXlogFile(xlde, recycleSegNo, endLogSegNo, newTLI);
      }
    }
  }
  FreeDir(xldir);
}

/**
 * Recycle or remove a log file that's no longer needed.
 *
 * segment_de is the dirent structure of the segment to recycle or remove.
 * recycleSegNo is the segment number to recycle up to.  endlogSegNo is
 * the segment number of the current (or recent) end of WAL.
 *
 * endlogSegNo gets incremented if the segment is recycled so as it is not
 * checked again with future callers of this function.
 *
 * insertTLI is the current timeline for XLOG insertion. Any recycled segments
 * should be used for this timeline.
 */
export function RemoveXlogFile(segment_de: dirent, recycleSegNo: XLogSegNo, endlogSegNo: Arr<XLogSegNo>, insertTLI: TimeLineID): void {
  const segname: Ptr = segment_de.d_name;
  const path = newBytes(1024);
  pg_snprintf(path, MAXPGPATH, "pg_wal/%s", segname);
  // Before deleting the file, see if it can be recycled as a future log
  // segment. Only recycle normal files, because we don't want to recycle
  // symbolic links pointing to a separate archive directory.
  if (wal_recycle && endlogSegNo[0] <= recycleSegNo && XLogCtl.InstallXLogFileSegmentActive && get_dirent_type(path, segment_de, false, DEBUG2) === PGFILETYPE_REG && InstallXLogFileSegment(endlogSegNo, path, true, recycleSegNo, insertTLI)) {
    // callee rechecks this
    ereport(13, $c, 4092, 'RemoveXlogFile')?.(errmsg_internal("recycled write-ahead log file \"%s\"", segname));
    CheckpointStats.ckpt_segs_recycled++;
    // Needn't recheck that slot on future iterations
    endlogSegNo[0]++;
  } else {
    // No need for any more future segments, or recycling failed ...
    let rc: number = 0;
    ereport(13, $c, 4104, 'RemoveXlogFile')?.(errmsg_internal("removing write-ahead log file \"%s\"", segname));
    rc = durable_unlink(path, LOG);
    if (rc !== 0) {
      // Message already logged by durable_unlink()
      return;
    }
    CheckpointStats.ckpt_segs_removed++;
  }
  XLogArchiveCleanup(segname);
}

/**
 * Verify whether pg_wal, pg_wal/archive_status, and pg_wal/summaries exist.
 * If the latter do not exist, recreate them.
 *
 * It is not the goal of this function to verify the contents of these
 * directories, but to help in cases where someone has performed a cluster
 * copy for PITR purposes but omitted pg_wal from the copy.
 *
 * We could also recreate pg_wal if it doesn't exist, but a deliberate
 * policy decision was made not to.  It is fairly common for pg_wal to be
 * a symlink, and if that was the DBA's intent then automatically making a
 * plain directory would result in degraded performance with no notice.
 */
export function ValidateXLOGDirectoryStructure(): void {
  const stat_buf = new stat_();
  // Check for pg_wal; if it doesn't exist, error out
  if (stat($("pg_wal"), stat_buf) !== 0 || !((stat_buf.st_mode & 61440) === 16384)) {
    throw ereport(22, $c, 4166, 'ValidateXLOGDirectoryStructure')(errcode_for_file_access(), errmsg("required WAL directory \"%s\" does not exist", "pg_wal"));
  }
  const path = newBytes(1024);
  // Check for archive_status
  pg_snprintf(path, MAXPGPATH, "pg_wal/archive_status");
  if (stat(path, stat_buf) === 0) {
    // Check for weird cases where it exists but isn't a directory
    if (!((stat_buf.st_mode & 61440) === 16384)) {
      throw ereport(22, $c, 4177, 'ValidateXLOGDirectoryStructure')(errcode_for_file_access(), errmsg("required WAL directory \"%s\" does not exist", path));
    }
  } else {
    ereport(15, $c, 4184, 'ValidateXLOGDirectoryStructure')?.(errmsg("creating missing WAL directory \"%s\"", path));
    if (MakePGDirectory(path) < 0) {
      throw ereport(22, $c, 4187, 'ValidateXLOGDirectoryStructure')(errcode_for_file_access(), errmsg("could not create missing directory \"%s\": %m", path));
    }
  }
  // Check for summaries
  pg_snprintf(path, MAXPGPATH, "pg_wal/summaries");
  if (stat(path, stat_buf) === 0) {
    // Check for weird cases where it exists but isn't a directory
    if (!((stat_buf.st_mode & 61440) === 16384)) {
      throw ereport(22, $c, 4199, 'ValidateXLOGDirectoryStructure')(errmsg("required WAL directory \"%s\" does not exist", path));
    }
  } else {
    ereport(15, $c, 4205, 'ValidateXLOGDirectoryStructure')?.(errmsg("creating missing WAL directory \"%s\"", path));
    if (MakePGDirectory(path) < 0) {
      throw ereport(22, $c, 4208, 'ValidateXLOGDirectoryStructure')(errmsg("could not create missing directory \"%s\": %m", path));
    }
  }
}

/**
 * Remove previous backup history files.  This also retries creation of
 * .ready files for any backup history files for which XLogArchiveNotify
 * failed earlier.
 */
export function CleanupBackupHistory(): void {
  let xldir: DIR = null;
  let xlde: dirent = null;
  xldir = AllocateDir($("pg_wal"));
  const path = newBytes(1031);
  while ((xlde = ReadDir(xldir, $("pg_wal"))) !== null) {
    if (IsBackupHistoryFileName(xlde.d_name)) {
      if (XLogArchiveCheckDone(xlde.d_name)) {
        elog(13, $c, 4234, 'CleanupBackupHistory')?.("removing WAL backup history file \"%s\"", xlde.d_name);
        pg_snprintf(path, 1031, "pg_wal/%s", xlde.d_name);
        unlink(path);
        XLogArchiveCleanup(xlde.d_name);
      }
    }
  }
  FreeDir(xldir);
}

/**
 * I/O routines for pg_control
 *
 * *ControlFile is a buffer in shared memory that holds an image of the
 * contents of pg_control.  WriteControlFile() initializes pg_control
 * given a preloaded buffer, ReadControlFile() loads the buffer from
 * the pg_control file (during postmaster or standalone-backend startup),
 * and UpdateControlFile() rewrites pg_control after we modify xlog state.
 * InitControlFile() fills the buffer with initial values.
 *
 * For simplicity, WriteControlFile() initializes the fields of pg_control
 * that are related to checking backend/database compatibility, and
 * ReadControlFile() verifies they are correct.  We could split out the
 * I/O and compatibility-check functions, but there seems no need currently.
 */
export function InitControlFile(sysidentifier: bigint, data_checksum_version: number): void {
  const mock_auth_nonce = newBytes(32);
  // Generate a random nonce. This is used for authentication requests that
  // will fail because the user does not exist. The nonce is used to create
  // a genuine-looking password challenge for the non-existent user, in lieu
  // of an actual stored password.
  if (!pg_strong_random(mock_auth_nonce, MOCK_AUTH_NONCE_LEN)) {
    throw ereport(24, $c, 4274, 'InitControlFile')(errcode(2600), errmsg("could not generate secret authorization token"));
  }
  memset(ControlFile, 0, ControlFileData.$size);
  // Initialize pg_control status fields
  ControlFile.system_identifier = sysidentifier;
  memcpy(ControlFile.mock_authentication_nonce, mock_auth_nonce, MOCK_AUTH_NONCE_LEN);
  ControlFile.state = DB_SHUTDOWNED;
  ControlFile.unloggedLSN = FirstNormalUnloggedLSN;
  // Set important parameter values for use when replaying WAL
  ControlFile.MaxConnections = MaxConnections;
  ControlFile.max_worker_processes = max_worker_processes;
  ControlFile.max_wal_senders = max_wal_senders;
  ControlFile.max_prepared_xacts = max_prepared_xacts;
  ControlFile.max_locks_per_xact = max_locks_per_xact;
  ControlFile.wal_level = wal_level;
  ControlFile.wal_log_hints = wal_log_hints;
  ControlFile.track_commit_timestamp = track_commit_timestamp;
  ControlFile.data_checksum_version = data_checksum_version;
  ControlFile.data_checksum_version_init = data_checksum_version;
}

export function WriteControlFile(): void {
  let fd: number = 0;
  // need not be aligned
  // Initialize version and compatibility-check fields
  ControlFile.pg_control_version = PG_CONTROL_VERSION;
  ControlFile.catalog_version_no = CATALOG_VERSION_NO;
  ControlFile.maxAlign = MAXIMUM_ALIGNOF;
  ControlFile.floatFormat = FLOATFORMAT_VALUE;
  ControlFile.blcksz = BLCKSZ;
  ControlFile.relseg_size = RELSEG_SIZE;
  ControlFile.slru_pages_per_segment = SLRU_PAGES_PER_SEGMENT;
  ControlFile.xlog_blcksz = XLOG_BLCKSZ;
  ControlFile.xlog_seg_size = wal_segment_size >>> 0;
  ControlFile.nameDataLen = NAMEDATALEN;
  ControlFile.indexMaxKeys = INDEX_MAX_KEYS;
  ControlFile.toast_max_chunk_size = TOAST_MAX_CHUNK_SIZE;
  ControlFile.loblksize = LOBLKSIZE;
  ControlFile.float8ByVal = true; // vestigial
  // Initialize the default 'char' signedness.
  //
  // The signedness of the char type is implementation-defined. For instance
  // on x86 architecture CPUs, the char data type is typically treated as
  // signed by default, whereas on aarch architecture CPUs, it is typically
  // treated as unsigned by default. In v17 or earlier, we accidentally let
  // C implementation signedness affect persistent data. This led to
  // inconsistent results when comparing char data across different
  // platforms.
  //
  // This flag can be used as a hint to ensure consistent behavior for
  // pre-v18 data files that store data sorted by the 'char' type on disk,
  // especially in cross-platform replication scenarios.
  //
  // Newly created database clusters unconditionally set the default char
  // signedness to true. pg_upgrade changes this flag for clusters that were
  // initialized on signedness=false platforms. As a result,
  // signedness=false setting will become rare over time. If we had known
  // about this problem during the last development cycle that forced initdb
  // (v8.3), we would have made all clusters signed or all clusters
  // unsigned. Making pg_upgrade the only source of signedness=false will
  // cause the population of database clusters to converge toward that
  // retrospective ideal.
  ControlFile.default_char_signedness = true;
  // Contents are protected with a CRC
  ControlFile.crc = 0xffffffff;
  ControlFile.crc = pg_comp_crc32c_sb8(ControlFile.crc, ControlFile, 308 /* crc */);
  ControlFile.crc = (ControlFile.crc ^ 0xffffffff) >>> 0;
  const buffer = newBytes(8192);
  // We write out PG_CONTROL_FILE_SIZE bytes into pg_control, zero-padding
  // the excess over sizeof(ControlFileData).  This reduces the odds of
  // premature-EOF errors when reading pg_control.  We'll still fail when we
  // check the contents of the file, but hopefully with a more specific
  // error than "couldn't read pg_control".
  memset(buffer, 0, PG_CONTROL_FILE_SIZE);
  memcpy(buffer, ControlFile, ControlFileData.$size);
  fd = BasicOpenFile($("global/pg_control"), O_RDWR | O_CREAT | O_EXCL | PG_BINARY);
  if (fd < 0) {
    throw ereport(24, $c, 4374, 'WriteControlFile')(errcode_for_file_access(), errmsg("could not create file \"%s\": %m", "global/pg_control"));
  }
  set_errno(0);
  pgstat_report_wait_start(WAIT_EVENT_CONTROL_FILE_WRITE);
  if (write(fd, buffer, PG_CONTROL_FILE_SIZE) !== PG_CONTROL_FILE_SIZE) {
    // if write didn't set errno, assume problem is no disk space
    if (errno === 0) {
      set_errno(ENOSPC);
    }
    throw ereport(24, $c, 4386, 'WriteControlFile')(errcode_for_file_access(), errmsg("could not write to file \"%s\": %m", "global/pg_control"));
  }
  pgstat_report_wait_end();
  pgstat_report_wait_start(WAIT_EVENT_CONTROL_FILE_SYNC);
  if (pg_fsync(fd) !== 0) {
    throw ereport(24, $c, 4395, 'WriteControlFile')(errcode_for_file_access(), errmsg("could not fsync file \"%s\": %m", "global/pg_control"));
  }
  pgstat_report_wait_end();
  if (close(fd) !== 0) {
    throw ereport(24, $c, 4402, 'WriteControlFile')(errcode_for_file_access(), errmsg("could not close file \"%s\": %m", "global/pg_control"));
  }
}

export function ReadControlFile(): void {
  let crc: pg_crc32c = 0;
  let fd: number = 0;
  let r: number = 0;
  // Read data...
  fd = BasicOpenFile($("global/pg_control"), O_RDWR | PG_BINARY);
  if (fd < 0) {
    throw ereport(24, $c, 4422, 'ReadControlFile')(errcode_for_file_access(), errmsg("could not open file \"%s\": %m", "global/pg_control"));
  }
  pgstat_report_wait_start(WAIT_EVENT_CONTROL_FILE_READ);
  r = read(fd, ControlFile, ControlFileData.$size) | 0;
  if (r !== ControlFileData.$size) {
    if (r < 0) {
      throw ereport(24, $c, 4432, 'ReadControlFile')(errcode_for_file_access(), errmsg("could not read file \"%s\": %m", "global/pg_control"));
    } else {
      throw ereport(24, $c, 4437, 'ReadControlFile')(errcode(16779816), errmsg("could not read file \"%s\": read %d of %zu", "global/pg_control", r, ControlFileData.$size));
    }
  }
  pgstat_report_wait_end();
  close(fd);
  // Check for expected pg_control format version.  If this is wrong, the
  // CRC check will likely fail because we'll be checking the wrong number
  // of bytes.  Complaining about wrong version will probably be more
  // enlightening than complaining about wrong CRC.
  if (ControlFile.pg_control_version !== PG_CONTROL_VERSION && ControlFile.pg_control_version % 65536 === 0 && (ControlFile.pg_control_version / 65536) >>> 0 !== 0) {
    throw ereport(22, $c, 4454, 'ReadControlFile')(errcode(325), errmsg("database files are incompatible with server"), errdetail("The database cluster was initialized with PG_CONTROL_VERSION %d (0x%08x), but the server was compiled with PG_CONTROL_VERSION %d (0x%08x).", ControlFile.pg_control_version, ControlFile.pg_control_version, 1905, 1905), errhint("This could be a problem of mismatched byte ordering.  It looks like you need to initdb."));
  }
  if (ControlFile.pg_control_version !== PG_CONTROL_VERSION) {
    throw ereport(22, $c, 4464, 'ReadControlFile')(errcode(325), errmsg("database files are incompatible with server"), errdetail("The database cluster was initialized with PG_CONTROL_VERSION %d, but the server was compiled with PG_CONTROL_VERSION %d.", ControlFile.pg_control_version, 1905), errhint("It looks like you need to initdb."));
  }
  // Now check the CRC.
  crc = 0xffffffff;
  crc = pg_comp_crc32c_sb8(crc, ControlFile, 308 /* crc */);
  crc = (crc ^ 0xffffffff) >>> 0;
  if (crc !== ControlFile.crc) {
    throw ereport(22, $c, 4480, 'ReadControlFile')(errcode(325), errmsg("incorrect checksum in control file"));
  }
  // Do compatibility checking immediately.  If the database isn't
  // compatible with the backend executable, we want to abort before we can
  // possibly do any damage.
  if (ControlFile.catalog_version_no !== CATALOG_VERSION_NO) {
    throw ereport(22, $c, 4490, 'ReadControlFile')(errcode(325), errmsg("database files are incompatible with server"), errdetail("The database cluster was initialized with %s %d, but the server was compiled with %s %d.", "CATALOG_VERSION_NO", ControlFile.catalog_version_no, "CATALOG_VERSION_NO", 202610061), errhint("It looks like you need to initdb."));
  }
  // translator: %s is a variable name and %d is its value
  if (ControlFile.maxAlign !== MAXIMUM_ALIGNOF) {
    throw ereport(22, $c, 4500, 'ReadControlFile')(errcode(325), errmsg("database files are incompatible with server"), errdetail("The database cluster was initialized with %s %d, but the server was compiled with %s %d.", "MAXALIGN", ControlFile.maxAlign, "MAXALIGN", 8), errhint("It looks like you need to initdb."));
  }
  // translator: %s is a variable name and %d is its value
  if (ControlFile.floatFormat !== FLOATFORMAT_VALUE) {
    throw ereport(22, $c, 4510, 'ReadControlFile')(errcode(325), errmsg("database files are incompatible with server"), errdetail("The database cluster appears to use a different floating-point number format than the server executable."), errhint("It looks like you need to initdb."));
  }
  if (ControlFile.blcksz !== BLCKSZ) {
    throw ereport(22, $c, 4516, 'ReadControlFile')(errcode(325), errmsg("database files are incompatible with server"), errdetail("The database cluster was initialized with %s %d, but the server was compiled with %s %d.", "BLCKSZ", ControlFile.blcksz, "BLCKSZ", 8192), errhint("It looks like you need to recompile or initdb."));
  }
  // translator: %s is a variable name and %d is its value
  if (ControlFile.relseg_size !== RELSEG_SIZE) {
    throw ereport(22, $c, 4526, 'ReadControlFile')(errcode(325), errmsg("database files are incompatible with server"), errdetail("The database cluster was initialized with %s %d, but the server was compiled with %s %d.", "RELSEG_SIZE", ControlFile.relseg_size, "RELSEG_SIZE", 131072), errhint("It looks like you need to recompile or initdb."));
  }
  // translator: %s is a variable name and %d is its value
  if (ControlFile.slru_pages_per_segment !== SLRU_PAGES_PER_SEGMENT) {
    throw ereport(22, $c, 4536, 'ReadControlFile')(errcode(325), errmsg("database files are incompatible with server"), errdetail("The database cluster was initialized with %s %d, but the server was compiled with %s %d.", "SLRU_PAGES_PER_SEGMENT", ControlFile.slru_pages_per_segment, "SLRU_PAGES_PER_SEGMENT", 32), errhint("It looks like you need to recompile or initdb."));
  }
  // translator: %s is a variable name and %d is its value
  if (ControlFile.xlog_blcksz !== XLOG_BLCKSZ) {
    throw ereport(22, $c, 4546, 'ReadControlFile')(errcode(325), errmsg("database files are incompatible with server"), errdetail("The database cluster was initialized with %s %d, but the server was compiled with %s %d.", "XLOG_BLCKSZ", ControlFile.xlog_blcksz, "XLOG_BLCKSZ", 8192), errhint("It looks like you need to recompile or initdb."));
  }
  // translator: %s is a variable name and %d is its value
  if (ControlFile.nameDataLen !== NAMEDATALEN) {
    throw ereport(22, $c, 4556, 'ReadControlFile')(errcode(325), errmsg("database files are incompatible with server"), errdetail("The database cluster was initialized with %s %d, but the server was compiled with %s %d.", "NAMEDATALEN", ControlFile.nameDataLen, "NAMEDATALEN", 64), errhint("It looks like you need to recompile or initdb."));
  }
  // translator: %s is a variable name and %d is its value
  if (ControlFile.indexMaxKeys !== INDEX_MAX_KEYS) {
    throw ereport(22, $c, 4566, 'ReadControlFile')(errcode(325), errmsg("database files are incompatible with server"), errdetail("The database cluster was initialized with %s %d, but the server was compiled with %s %d.", "INDEX_MAX_KEYS", ControlFile.indexMaxKeys, "INDEX_MAX_KEYS", 32), errhint("It looks like you need to recompile or initdb."));
  }
  // translator: %s is a variable name and %d is its value
  if (ControlFile.toast_max_chunk_size !== TOAST_MAX_CHUNK_SIZE) {
    throw ereport(22, $c, 4576, 'ReadControlFile')(errcode(325), errmsg("database files are incompatible with server"), errdetail("The database cluster was initialized with %s %d, but the server was compiled with %s %d.", "TOAST_MAX_CHUNK_SIZE", ControlFile.toast_max_chunk_size, "TOAST_MAX_CHUNK_SIZE", 1996), errhint("It looks like you need to recompile or initdb."));
  }
  // translator: %s is a variable name and %d is its value
  if (ControlFile.loblksize !== LOBLKSIZE) {
    throw ereport(22, $c, 4586, 'ReadControlFile')(errcode(325), errmsg("database files are incompatible with server"), errdetail("The database cluster was initialized with %s %d, but the server was compiled with %s %d.", "LOBLKSIZE", ControlFile.loblksize, "LOBLKSIZE", 2048), errhint("It looks like you need to recompile or initdb."));
  }
  // translator: %s is a variable name and %d is its value // vestigial, not worth an error msg
  wal_segment_size = ControlFile.xlog_seg_size | 0;
  if (!(wal_segment_size > 0 && (wal_segment_size & wal_segment_size - 1) === 0 && (wal_segment_size >= 1048576 && wal_segment_size <= 1073741824))) {
    throw ereport(21, $c, 4601, 'ReadControlFile')(errcode(50856066), errmsg_plural($("invalid WAL segment size in control file (%d byte)"), $("invalid WAL segment size in control file (%d bytes)"), wal_segment_size, wal_segment_size), errdetail("The WAL segment size must be a power of two between 1 MB and 1 GB."));
  }
  const wal_segsz_str = newBytes(20);
  pg_snprintf(wal_segsz_str, 20, "%d", wal_segment_size);
  SetConfigOption($("wal_segment_size"), wal_segsz_str, PGC_INTERNAL, PGC_S_DYNAMIC_DEFAULT);
  // check and update variables dependent on wal_segment_size
  if (Math.trunc(min_wal_size_mb / Math.trunc(wal_segment_size / 1048576)) < 2) {
    throw ereport(21, $c, 4614, 'ReadControlFile')(errcode(50856066), errmsg("\"%s\" must be at least twice \"%s\"", "min_wal_size", "wal_segment_size"));
  }
  // translator: both %s are GUC names
  if (Math.trunc(max_wal_size_mb / Math.trunc(wal_segment_size / 1048576)) < 2) {
    throw ereport(21, $c, 4620, 'ReadControlFile')(errcode(50856066), errmsg("\"%s\" must be at least twice \"%s\"", "max_wal_size", "wal_segment_size"));
  }
  // translator: both %s are GUC names
  UsableBytesInSegment = Math.trunc(wal_segment_size / XLOG_BLCKSZ) * UsableBytesInPage - (SizeOfXLogLongPHD - SizeOfXLogShortPHD) | 0;
  CalculateCheckpointSegments();
  // Make the initdb settings visible as GUC variables, too
  SetConfigOption($("data_checksums"), DataChecksumsEnabled() ? $("yes") : $("no"), PGC_INTERNAL, PGC_S_DYNAMIC_DEFAULT);
}

/**
 * Utility wrapper to update the control file.  Note that the control
 * file gets flushed.
 */
export function UpdateControlFile(): void {
  update_controlfile(DataDir, ControlFile, true);
}

/** Returns the unique system identifier from control file. */
export function GetSystemIdentifier(): bigint {
  return ControlFile.system_identifier;
}

/** Returns the random nonce from control file. */
export function GetMockAuthenticationNonce(): Ptr {
  return ControlFile.mock_authentication_nonce;
}

/** Are checksums enabled for data pages? */
export function DataChecksumsEnabled(): boolean {
  return ControlFile.data_checksum_version > 0;
}

/**
 * Return true if the cluster was initialized on a platform where the
 * default signedness of char is "signed". This function exists for code
 * that deals with pre-v18 data files that store data sorted by the 'char'
 * type on disk (e.g., GIN and GiST indexes). See the comments in
 * WriteControlFile() for details.
 */
export function GetDefaultCharSignedness(): boolean {
  return ControlFile.default_char_signedness;
}

/**
 * Returns a fake LSN for unlogged relations.
 *
 * Each call generates an LSN that is greater than any previous value
 * returned. The current counter value is saved and restored across clean
 * shutdowns, but like unlogged relations, does not survive a crash. This can
 * be used in lieu of real LSN values returned by XLogInsert, if you need an
 * LSN-like increasing sequence of numbers without writing any WAL.
 */
export function GetFakeLSNForUnloggedRel(): XLogRecPtr {
  return Number(pg_atomic_fetch_add_u64(XLogCtl.unloggedLSN, 1n));
}

/**
 * Auto-tune the number of XLOG buffers.
 *
 * The preferred setting for wal_buffers is about 3% of shared_buffers, with
 * a maximum of one XLOG segment (there is little reason to think that more
 * is helpful, at least so long as we force an fsync when switching log files)
 * and a minimum of 8 blocks (which was the default value prior to PostgreSQL
 * 9.1, when auto-tuning was added).
 *
 * This should not be called until NBuffers has received its final value.
 */
export function XLOGChooseNumBuffers(): number {
  let xbuffers: number = 0;
  xbuffers = Math.trunc(NBuffers / 32);
  if (xbuffers > Math.trunc(wal_segment_size / XLOG_BLCKSZ)) {
    xbuffers = Math.trunc(wal_segment_size / XLOG_BLCKSZ);
  }
  if (xbuffers < 8) {
    xbuffers = 8;
  }
  return xbuffers;
}

/** GUC check_hook for wal_buffers */
export function check_wal_buffers(newval: Arr<number>, extra: Arr<any>, source: GucSource): boolean {
  // -1 indicates a request for auto-tune.
  if (newval[0] === -1) {
    // If we haven't yet changed the boot_val default of -1, just let it
    // be.  We'll fix it when XLOGShmemRequest is called.
    if (XLOGbuffers === -1) {
      return true;
    }
    // Otherwise, substitute the auto-tune value
    newval[0] = XLOGChooseNumBuffers();
  }
  // We clamp manually-set values to at least 4 blocks.  Prior to PostgreSQL
  // 9.1, a minimum of 4 was enforced by guc.c, but since that is no longer
  // the case, we just silently treat such values as a request for the
  // minimum.  (We could throw an error instead, but that doesn't seem very
  // helpful.)
  if (newval[0] < 4) {
    newval[0] = 4;
  }
  return true;
}

/** GUC check_hook for wal_consistency_checking */
export function check_wal_consistency_checking(newval: Arr<Ptr>, extra: Arr<any>, source: GucSource): boolean {
  let rawstring: Ptr = null;
  const elemlist = [null] as Arr<List>;
  let l: ListCell = null;
  const newwalconsistency = newArray(256, false);
  // Initialize the array
  fillAs(newwalconsistency, "bool", 0, 256);
  // Need a modifiable copy of string
  rawstring = pstrdup(newval[0]);
  // Parse string into list of identifiers
  if (!SplitIdentifierString(rawstring, 44 /* ',' */, elemlist)) {
    // syntax error in list
    pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("List syntax is invalid."));
    pfree(rawstring);
    list_free(elemlist[0]);
    return false;
  }
  for (let l__state = { l: elemlist[0], i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const tok: Ptr = l.ptr_value;
    let rmid: number = 0;
    // Check for 'all'.
    if (pg_strcasecmp(tok, $("all")) === 0) {
      for (rmid = 0; rmid <= RM_MAX_ID; rmid++) {
        if (RmgrIdExists(rmid & 0xff) && GetRmgr(rmid & 0xff).rm_mask !== null) {
          newwalconsistency[rmid] = true;
        }
      }
    } else {
      // Check if the token matches any known resource manager.
      let found: boolean = false;
      for (rmid = 0; rmid <= RM_MAX_ID; rmid++) {
        if (RmgrIdExists(rmid & 0xff) && GetRmgr(rmid & 0xff).rm_mask !== null && pg_strcasecmp(tok, GetRmgr(rmid & 0xff).rm_name) === 0) {
          newwalconsistency[rmid] = true;
          found = true;
          break;
        }
      }
      if (!found) {
        // During startup, it might be a not-yet-loaded custom
        // resource manager.  Defer checking until
        // InitializeWalConsistencyChecking().
        if (!process_shared_preload_libraries_done) {
          check_wal_consistency_checking_deferred = true;
        } else {
          pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("Unrecognized key word: \"%s\".", tok));
          pfree(rawstring);
          list_free(elemlist[0]);
          return false;
        }
      }
    }
  }
  pfree(rawstring);
  list_free(elemlist[0]);
  // assign new value
  extra[0] = guc_malloc(LOG, 256);
  if (extra[0] === null) {
    return false;
  }
  copyAs(extra[0], "any", newwalconsistency, "bool", 256);
  return true;
}

/** GUC assign_hook for wal_consistency_checking */
export function assign_wal_consistency_checking(newval: Ptr, extra: any): void {
  // If some checks were deferred, it's possible that the checks will fail
  // later during InitializeWalConsistencyChecking(). But in that case, the
  // postmaster will exit anyway, so it's safe to proceed with the
  // assignment.
  //
  // Any built-in resource managers specified are assigned immediately,
  // which affects WAL created before shared_preload_libraries are
  // processed. Any custom resource managers specified won't be assigned
  // until after shared_preload_libraries are processed, but that's OK
  // because WAL for a custom resource manager can't be written before the
  // module is loaded anyway.
  wal_consistency_checking = asArr(extra, "bool");
}

/**
 * InitializeWalConsistencyChecking: run after loading custom resource managers
 *
 * If any unknown resource managers were specified in the
 * wal_consistency_checking GUC, processing was deferred.  Now that
 * shared_preload_libraries have been loaded, process wal_consistency_checking
 * again.
 */
export function InitializeWalConsistencyChecking(): void {
  if (check_wal_consistency_checking_deferred) {
    let guc: config_handle = null;
    guc = find_option($("wal_consistency_checking"), false, false, ERROR);
    check_wal_consistency_checking_deferred = false;
    set_config_option_ext($("wal_consistency_checking"), wal_consistency_checking_string, guc.scontext, guc.source, guc.srole, GUC_ACTION_SET, true, ERROR, false);
    // checking should not be deferred again
  }
}

/** GUC show_hook for archive_command */
export function show_archive_command(): Ptr {
  if (XLogArchiveMode > ARCHIVE_MODE_OFF) {
    return XLogArchiveCommand;
  } else {
    return $("(disabled)");
  }
}

/** GUC show_hook for in_hot_standby */
export function show_in_hot_standby(): Ptr {
  // We display the actual state based on shared memory, so that this GUC
  // reports up-to-date state if examined intra-query.  The underlying
  // variable (in_hot_standby_guc) changes only when we transmit a new value
  // to the client.
  return RecoveryInProgress() ? $("on") : $("off");
}

/** GUC show_hook for effective_wal_level */
export function show_effective_wal_level(): Ptr {
  if (wal_level === WAL_LEVEL_MINIMAL) {
    return $("minimal");
  }
  // During recovery, effective_wal_level reflects the primary's
  // configuration rather than the local wal_level value.
  if (RecoveryInProgress()) {
    return IsXLogLogicalInfoEnabled() ? $("logical") : $("replica");
  }
  return wal_level >= WAL_LEVEL_LOGICAL || XLogLogicalInfo ? $("logical") : $("replica");
}

/**
 * Read the control file, set respective GUCs.
 *
 * This is to be called during startup, including a crash recovery cycle,
 * unless in bootstrap mode, where no control file yet exists.  As there's no
 * usable shared memory yet (its sizing can depend on the contents of the
 * control file!), first store the contents in local memory. XLOGShmemInit()
 * will then copy it to shared memory later.
 *
 * reset just controls whether previous contents are to be expected (in the
 * reset case, there's a dangling pointer into old shared memory), or not.
 */
export function LocalProcessControlFile(reset: boolean): void {
  LocalControlFile = ControlFileData.palloc();
  ControlFile = LocalControlFile;
  ReadControlFile();
}

/**
 * Get the wal_level from the control file. For a standby, this value should be
 * considered as its active wal_level, because it may be different from what
 * was originally configured on standby.
 */
export function GetActiveWalLevelOnStandby(): WalLevel {
  return ControlFile.wal_level >>> 0;
}

/** Register shared memory for XLOG. */
export function XLOGShmemRequest(arg: any): void {
  let size: number = 0;
  // If the value of wal_buffers is -1, use the preferred auto-tune value.
  // This isn't an amazingly clean place to do this, but we must wait till
  // NBuffers has received its final value, and must do it before using the
  // value of XLOGbuffers to do anything important.
  //
  // We prefer to report this value's source as PGC_S_DYNAMIC_DEFAULT.
  // However, if the DBA explicitly set wal_buffers = -1 in the config file,
  // then PGC_S_DYNAMIC_DEFAULT will fail to override that and we must force
  // the matter with PGC_S_OVERRIDE.
  if (XLOGbuffers === -1) {
    const buf = newBytes(32);
    pg_snprintf(buf, 32, "%d", XLOGChooseNumBuffers());
    SetConfigOption($("wal_buffers"), buf, PGC_POSTMASTER, PGC_S_DYNAMIC_DEFAULT);
    if (XLOGbuffers === -1) {
      // failed to apply it?
      SetConfigOption($("wal_buffers"), buf, PGC_POSTMASTER, PGC_S_OVERRIDE);
    }
  }
  // XLogCtl
  size = sizeof(XLogCtlData);
  // WAL insertion locks, plus alignment
  size = add_size(size, mul_size(WALInsertLockPadded.$size, NUM_XLOGINSERT_LOCKS + 1));
  // xlblocks array
  size = add_size(size, mul_size(pg_atomic_uint64.$size, XLOGbuffers));
  // extra alignment padding for XLOG I/O buffers
  size = add_size(size, 8192);
  // and the buffers themselves
  size = add_size(size, mul_size(XLOG_BLCKSZ, XLOGbuffers));
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("XLOG Ctl"), size: signed64(size), ptr: viewRef(globalRef(() => XLogCtl, (v) => { XLogCtl = v; }, "ptr"), XLogCtlData) }));
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("Control File"), size: ControlFileData.$size, ptr: viewRef(globalRef(() => ControlFile, (v) => { ControlFile = v; }, "ptr"), ControlFileData) }));
}

/** XLOGShmemInit - initialize the XLogCtl shared memory area. */
export function XLOGShmemInit(arg: any): void {
  let $tmp: Ptr;
  let allocptr$: Mem = null, allocptr = 0;
  let i: number = 0;
  memset(XLogCtl, 0, sizeof(XLogCtlData));
  // Already have read control file locally, unless in bootstrap mode. Move
  // contents into shared memory.
  if (LocalControlFile) {
    memcpy(ControlFile, LocalControlFile, ControlFileData.$size);
    pfree(LocalControlFile);
    LocalControlFile = null;
  }
  // Since XLogCtlData contains XLogRecPtr fields, its sizeof should be a
  // multiple of the alignment for same, so no extra alignment padding is
  // needed here.
  allocptr$ = memOf($tmp = XLogCtl.$add(sizeof(XLogCtlData))), allocptr = offOf($tmp);
  XLogCtl.xlblocks = pg_atomic_uint64.of(ptrTo(allocptr$, allocptr));
  allocptr += pg_atomic_uint64.$size * XLOGbuffers;
  for (i = 0; i < XLOGbuffers; i++) {
    pg_atomic_init_u64(pg_atomic_uint64.at(XLogCtl.xlblocks, i), 0n);
  }
  // WAL insertion locks. Ensure they're aligned to the full padded size
  allocptr += WALInsertLockPadded.$size - addrOf(ptrTo(allocptr$, allocptr)) % WALInsertLockPadded.$size;
  WALInsertLocks = XLogCtl.WALInsertLocks = WALInsertLockPadded.of(ptrTo(allocptr$, allocptr));
  allocptr += WALInsertLockPadded.$size * NUM_XLOGINSERT_LOCKS;
  for (i = 0; i < NUM_XLOGINSERT_LOCKS; i++) {
    LWLockInitialize(WALInsertLockPadded.at(WALInsertLocks, i).l, LWTRANCHE_WAL_INSERT);
    pg_atomic_init_u64(WALInsertLockPadded.at(WALInsertLocks, i).l.insertingAt, 0n);
    WALInsertLockPadded.at(WALInsertLocks, i).l.lastImportantAt = InvalidXLogRecPtr;
  }
  // Align the start of the page buffers to a full xlog block size boundary.
  // This simplifies some calculations in XLOG insertion. It is also
  // required for O_DIRECT.
  allocptr$ = memOf($tmp = alignPtr(ptrTo(allocptr$, allocptr), 8192)), allocptr = offOf($tmp);
  XLogCtl.pages = ptrTo(allocptr$, allocptr);
  memset(XLogCtl.pages, 0, XLOG_BLCKSZ * XLOGbuffers);
  // Do basic initialization of XLogCtl shared data. (StartupXLOG will fill
  // in additional info.)
  XLogCtl.XLogCacheBlck = XLOGbuffers - 1;
  XLogCtl.SharedRecoveryState = RECOVERY_STATE_CRASH;
  XLogCtl.InstallXLogFileSegmentActive = false;
  XLogCtl.WalWriterSleeping = false;
  SpinLockInit(refAt(XLogCtl, 0, "i32"));
  SpinLockInit(refAt(XLogCtl, 448, "i32"));
  pg_atomic_init_u64(XLogCtl.logInsertResult, 0n);
  pg_atomic_init_u64(XLogCtl.logWriteResult, 0n);
  pg_atomic_init_u64(XLogCtl.logFlushResult, 0n);
  pg_atomic_init_u64(XLogCtl.unloggedLSN, 0n);
}

/** XLOGShmemAttach - re-establish WALInsertLocks pointer after attaching. */
export function XLOGShmemAttach(arg: any): void {
  WALInsertLocks = XLogCtl.WALInsertLocks;
}

// Initialize process-local state needed by wal_debug.
//
// This must be called before XLogInsertRecord().

/**
 * This func must be called ONCE on system install.  It creates pg_control
 * and the initial XLOG segment.
 */
export function BootStrapXLOG(data_checksum_version: number): void {
  let $tmp: Ptr;
  let page: XLogPageHeaderData = null;
  let longpage: XLogLongPageHeaderData = null;
  let record: XLogRecord = null;
  let recptr$: Mem = null, recptr = 0;
  let sysidentifier: bigint = 0n;
  let crc: pg_crc32c = 0;
  // allow ordinary WAL segment creation, like StartupXLOG() would
  SetInstallXLogFileSegmentActive();
  const tv = new timeval();
  // Select a hopefully-unique system identifier code for this installation.
  // We use the result of gettimeofday(), including the fractional seconds
  // field, as being about as unique as we can easily get.  (Think not to
  // use random(), since it hasn't been seeded and there's no portable way
  // to seed it other than the system clock value...)  The upper half of the
  // uint64 value is just the tv_sec part, while the lower half contains the
  // tv_usec part (which must fit in 20 bits), plus 12 bits from our current
  // PID for a little extra uniqueness.  A person knowing this encoding can
  // determine the initialization time of the installation, which could
  // perhaps be useful sometimes.
  gettimeofday(tv, null);
  sysidentifier = BigInt.asUintN(64, BigInt.asUintN(64, BigInt(tv.tv_sec)) << 32n);
  sysidentifier = sysidentifier | BigInt.asUintN(64, BigInt.asUintN(64, BigInt(tv.tv_usec)) << 12n);
  sysidentifier = sysidentifier | BigInt.asUintN(64, BigInt(getpid() & 0xfff));
  const buffer = PGAlignedXLogBlock.alloc();
  memset(buffer, 0, PGAlignedXLogBlock.$size);
  page = XLogPageHeaderData.of(buffer);
  const checkPoint = CheckPoint.alloc();
  // Set up information for the initial checkpoint record
  //
  // The initial checkpoint record is written to the beginning of the WAL
  // segment with logid=0 logseg=1. The very first WAL segment, 0/0, is not
  // used, so that we can use 0/0 to mean "before any valid WAL segment".
  checkPoint.redo = wal_segment_size + SizeOfXLogLongPHD;
  checkPoint.ThisTimeLineID = BootstrapTimeLineID;
  checkPoint.PrevTimeLineID = BootstrapTimeLineID;
  checkPoint.fullPageWrites = fullPageWrites;
  checkPoint.logicalDecodingEnabled = wal_level === WAL_LEVEL_LOGICAL;
  checkPoint.wal_level = wal_level;
  setPlain(checkPoint.nextXid, FullTransactionIdFromEpochAndXid(0, FirstNormalTransactionId), 8);
  checkPoint.nextOid = FirstGenbkiObjectId;
  checkPoint.nextMulti = FirstMultiXactId;
  checkPoint.nextMultiOffset = 1;
  checkPoint.oldestXid = FirstNormalTransactionId;
  checkPoint.oldestXidDB = Template1DbOid;
  checkPoint.oldestMulti = FirstMultiXactId;
  checkPoint.oldestMultiDB = Template1DbOid;
  checkPoint.oldestCommitTsXid = InvalidTransactionId;
  checkPoint.newestCommitTsXid = InvalidTransactionId;
  checkPoint.time = time(null);
  checkPoint.oldestActiveXid = InvalidTransactionId;
  setPlain(TransamVariables.nextXid, checkPoint.nextXid, 8);
  TransamVariables.nextOid = checkPoint.nextOid;
  TransamVariables.oidCount = 0;
  MultiXactSetNextMXact(checkPoint.nextMulti, checkPoint.nextMultiOffset);
  AdvanceOldestClogXid(checkPoint.oldestXid);
  SetTransactionIdLimit(checkPoint.oldestXid, checkPoint.oldestXidDB);
  SetMultiXactIdLimit(checkPoint.oldestMulti, checkPoint.oldestMultiDB);
  SetCommitTsLimit(InvalidTransactionId, InvalidTransactionId);
  // Set up the XLOG page header
  page.xlp_magic = XLOG_PAGE_MAGIC;
  page.xlp_info = XLP_LONG_HEADER;
  page.xlp_tli = BootstrapTimeLineID;
  page.xlp_pageaddr = wal_segment_size;
  longpage = XLogLongPageHeaderData.of(page);
  longpage.xlp_sysid = sysidentifier;
  longpage.xlp_seg_size = wal_segment_size >>> 0;
  longpage.xlp_xlog_blcksz = XLOG_BLCKSZ;
  // Insert the initial checkpoint record
  recptr$ = memOf($tmp = page.$add(SizeOfXLogLongPHD)), recptr = offOf($tmp);
  record = XLogRecord.of(ptrTo(recptr$, recptr));
  record.xl_prev = InvalidXLogRecPtr;
  record.xl_xid = InvalidTransactionId;
  record.xl_tot_len = 122;
  record.xl_info = XLOG_CHECKPOINT_SHUTDOWN;
  record.xl_rmid = RM_XLOG_ID;
  recptr += SizeOfXLogRecord;
  // fill the XLogRecordDataHeaderShort struct
  recptr$.i8[recptr++] = -1;
  recptr$.i8[recptr++] = CheckPoint.$size;
  memcpy(ptrTo(recptr$, recptr), checkPoint, CheckPoint.$size);
  recptr += CheckPoint.$size;
  crc = 0xffffffff;
  crc = pg_comp_crc32c_sb8(crc, record.$add(24), record.xl_tot_len - 24);
  crc = pg_comp_crc32c_sb8(crc, record, 20 /* xl_crc */);
  crc = (crc ^ 0xffffffff) >>> 0;
  record.xl_crc = crc;
  // Create first XLOG segment file
  openLogTLI = BootstrapTimeLineID;
  openLogFile = XLogFileInit(1, BootstrapTimeLineID);
  // We needn't bother with Reserve/ReleaseExternalFD here, since we'll
  // close the file again in a moment.
  // Write the first page with the initial record
  set_errno(0);
  pgstat_report_wait_start(WAIT_EVENT_WAL_BOOTSTRAP_WRITE);
  if (write(openLogFile, buffer, XLOG_BLCKSZ) !== XLOG_BLCKSZ) {
    // if write didn't set errno, assume problem is no disk space
    if (errno === 0) {
      set_errno(ENOSPC);
    }
    throw ereport(24, $c, 5269, 'BootStrapXLOG')(errcode_for_file_access(), errmsg("could not write bootstrap write-ahead log file: %m"));
  }
  pgstat_report_wait_end();
  pgstat_report_wait_start(WAIT_EVENT_WAL_BOOTSTRAP_SYNC);
  if (pg_fsync(openLogFile) !== 0) {
    throw ereport(24, $c, 5277, 'BootStrapXLOG')(errcode_for_file_access(), errmsg("could not fsync bootstrap write-ahead log file: %m"));
  }
  pgstat_report_wait_end();
  if (close(openLogFile) !== 0) {
    throw ereport(24, $c, 5283, 'BootStrapXLOG')(errcode_for_file_access(), errmsg("could not close bootstrap write-ahead log file: %m"));
  }
  openLogFile = -1;
  // Now create pg_control
  InitControlFile(sysidentifier, data_checksum_version);
  ControlFile.time = checkPoint.time;
  ControlFile.checkPoint = checkPoint.redo;
  setPlain(ControlFile.checkPointCopy, checkPoint, 96);
  // some additional ControlFile fields are set in WriteControlFile()
  WriteControlFile();
  // Bootstrap the commit log, too
  BootStrapCLOG();
  BootStrapCommitTs();
  BootStrapSUBTRANS();
  BootStrapMultiXact();
  // Force control file to be read - in contrast to normal processing we'd
  // otherwise never run the checks and GUC related initializations therein.
  ReadControlFile();
}

export function str_time(tnow_in: pg_time_t, buf: Ptr, bufsize: number): Ptr {
  const tnow = [tnow_in];
  pg_strftime(buf, bufsize, $("%Y-%m-%d %H:%M:%S %Z"), pg_localtime(tnow, log_timezone));
  return buf;
}

/** Initialize the first WAL segment on new timeline. */
export function XLogInitNewTimeline(endTLI: TimeLineID, endOfLog: XLogRecPtr, newTLI: TimeLineID): void {
  let endLogSegNo: XLogSegNo = 0;
  let startLogSegNo: XLogSegNo = 0;
  // we always switch to a new timeline after archive recovery
  // Update min recovery point one last time.
  UpdateMinRecoveryPoint(InvalidXLogRecPtr, true);
  // Calculate the last segment on the old timeline, and the first segment
  // on the new timeline. If the switch happens in the middle of a segment,
  // they are the same, but if the switch happens exactly at a segment
  // boundary, startLogSegNo will be endLogSegNo + 1.
  endLogSegNo = Math.trunc((endOfLog - 1) / wal_segment_size);
  startLogSegNo = Math.trunc(endOfLog / wal_segment_size);
  const xlogfname = newBytes(64);
  // Initialize the starting WAL segment for the new timeline. If the switch
  // happens in the middle of a segment, copy data from the last WAL segment
  // of the old timeline up to the switch point, to the starting WAL segment
  // on the new timeline.
  if (endLogSegNo === startLogSegNo) {
    // Make a copy of the file on the new timeline.
    //
    // Writing WAL isn't allowed yet, so there are no locking
    // considerations. But we should be just as tense as XLogFileInit to
    // avoid emplacing a bogus file.
    XLogFileCopy(newTLI, endLogSegNo, endTLI, endLogSegNo, and64(endOfLog, wal_segment_size - 1) | 0);
  } else {
    // The switch happened at a segment boundary, so just create the next
    // segment on the new timeline.
    let fd: number = 0;
    fd = XLogFileInit(startLogSegNo, newTLI);
    if (close(fd) !== 0) {
      const save_errno: number = errno;
      XLogFileName(xlogfname, newTLI, startLogSegNo, wal_segment_size);
      set_errno(save_errno);
      throw ereport(21, $c, 5382, 'XLogInitNewTimeline')(errcode_for_file_access(), errmsg("could not close file \"%s\": %m", xlogfname));
    }
  }
  // Let's just make real sure there are not .ready or .done flags posted
  // for the new segment.
  XLogFileName(xlogfname, newTLI, startLogSegNo, wal_segment_size);
  XLogArchiveCleanup(xlogfname);
}

/** Perform cleanup actions at the conclusion of archive recovery. */
export function CleanupAfterArchiveRecovery(EndOfLogTLI: TimeLineID, EndOfLog: XLogRecPtr, newTLI: TimeLineID): void {
  // Execute the recovery_end_command, if any.
  if (recoveryEndCommand !== null && strcmp(recoveryEndCommand, $("")) !== 0) {
    ExecuteRecoveryCommand(recoveryEndCommand, $("recovery_end_command"), true, WAIT_EVENT_RECOVERY_END_COMMAND);
  }
  // We switched to a new timeline. Clean up segments on the old timeline.
  //
  // If there are any higher-numbered segments on the old timeline, remove
  // them. They might contain valid WAL, but they might also be
  // pre-allocated files containing garbage. In any case, they are not part
  // of the new timeline's history so we don't need them.
  RemoveNonParentXlogFiles(EndOfLog, newTLI);
  // If the switch happened in the middle of a segment, what to do with the
  // last, partial segment on the old timeline? If we don't archive it, and
  // the server that created the WAL never archives it either (e.g. because
  // it was hit by a meteor), it will never make it to the archive. That's
  // OK from our point of view, because the new segment that we created with
  // the new TLI contains all the WAL from the old timeline up to the switch
  // point. But if you later try to do PITR to the "missing" WAL on the old
  // timeline, recovery won't find it in the archive. It's physically
  // present in the new file with new TLI, but recovery won't look there
  // when it's recovering to the older timeline. On the other hand, if we
  // archive the partial segment, and the original server on that timeline
  // is still running and archives the completed version of the same segment
  // later, it will fail. (We used to do that in 9.4 and below, and it
  // caused such problems).
  //
  // As a compromise, we rename the last segment with the .partial suffix,
  // and archive it. Archive recovery will never try to read .partial
  // segments, so they will normally go unused. But in the odd PITR case,
  // the administrator can copy them manually to the pg_wal directory
  // (removing the suffix). They can be useful in debugging, too.
  //
  // If a .done or .ready file already exists for the old timeline, however,
  // we had already determined that the segment is complete, so we can let
  // it be archived normally. (In particular, if it was restored from the
  // archive to begin with, it's expected to have a .done file).
  if (and64(EndOfLog, wal_segment_size - 1) !== 0 && XLogArchiveMode > ARCHIVE_MODE_OFF) {
    let endLogSegNo: XLogSegNo = 0;
    endLogSegNo = Math.trunc((EndOfLog - 1) / wal_segment_size);
    const origfname = newBytes(64);
    XLogFileName(origfname, EndOfLogTLI, endLogSegNo, wal_segment_size);
    if (!XLogArchiveIsReadyOrDone(origfname)) {
      // If we're summarizing WAL, we can't rename the partial file
      // until the summarizer finishes with it, else it will fail.
      if (summarize_wal) {
        WaitForWalSummarization(EndOfLog);
      }
      const origpath = newBytes(1024);
      XLogFilePath(origpath, EndOfLogTLI, endLogSegNo, wal_segment_size);
      const partialfname = newBytes(64);
      pg_snprintf(partialfname, MAXFNAMELEN, "%s.partial", origfname);
      const partialpath = newBytes(1024);
      pg_snprintf(partialpath, MAXPGPATH, "%s.partial", origpath);
      // Make sure there's no .done or .ready file for the .partial
      // file.
      XLogArchiveCleanup(partialfname);
      durable_rename(origpath, partialpath, ERROR);
      XLogArchiveNotify(partialfname);
    }
  }
}

/**
 * Check to see if required parameters are set high enough on this server
 * for various aspects of recovery operation.
 *
 * Note that all the parameters which this function tests need to be
 * listed in Administrator's Overview section in high-availability.sgml.
 * If you change them, don't forget to update the list.
 */
export function CheckRequiredParameterValues(): void {
  // For archive recovery, the WAL must be generated with at least 'replica'
  // wal_level.
  if (ArchiveRecoveryRequested && ControlFile.wal_level === WAL_LEVEL_MINIMAL) {
    throw ereport(22, $c, 5504, 'CheckRequiredParameterValues')(errcode(325), errmsg("WAL was generated with \"wal_level=minimal\", cannot continue recovering"), errdetail("This happens if you temporarily set \"wal_level=minimal\" on the server."), errhint("Use a backup taken after setting \"wal_level\" to higher than \"minimal\"."));
  }
  // For Hot Standby, the WAL must be generated with 'replica' mode, and we
  // must have at least as many backend slots as the primary.
  if (ArchiveRecoveryRequested && EnableHotStandby) {
    // We ignore autovacuum_worker_slots when we make this test.
    RecoveryRequiresIntParameter($("max_connections"), MaxConnections, ControlFile.MaxConnections);
    RecoveryRequiresIntParameter($("max_worker_processes"), max_worker_processes, ControlFile.max_worker_processes);
    RecoveryRequiresIntParameter($("max_wal_senders"), max_wal_senders, ControlFile.max_wal_senders);
    RecoveryRequiresIntParameter($("max_prepared_transactions"), max_prepared_xacts, ControlFile.max_prepared_xacts);
    RecoveryRequiresIntParameter($("max_locks_per_transaction"), max_locks_per_xact, ControlFile.max_locks_per_xact);
  }
}

/** This must be called ONCE during postmaster or standalone-backend startup */
export function StartupXLOG(): void {
  let Insert: XLogCtlInsert = null;
  const wasShutdown = [false];
  let didCrash: boolean = false;
  const haveTblspcMap = [false];
  const haveBackupLabel = [false];
  let EndOfLog: XLogRecPtr = 0;
  let EndOfLogTLI: TimeLineID = 0;
  let newTLI: TimeLineID = 0;
  let performedWalRecovery: boolean = false;
  let endOfRecoveryInfo: EndOfWalRecoveryInfo = null;
  let abortedRecPtr: XLogRecPtr = 0;
  let missingContrecPtr: XLogRecPtr = 0;
  let oldestActiveXID: TransactionId = 0;
  let promoted: boolean = false;
  // We should have an aux process resource owner to use, and we should not
  // be in a transaction that's installed some other resowner.
  set_CurrentResourceOwner(AuxProcessResourceOwner);
  // Check that contents look valid.
  if (!(ControlFile.checkPoint % 8192 >= 24)) {
    throw ereport(22, $c, 5572, 'StartupXLOG')(errcode(16779816), errmsg("control file contains invalid checkpoint location"));
  }
  const timebuf = newBytes(128);
  switch (ControlFile.state) {
    case DB_SHUTDOWNED:
      // This is the expected case, so don't be chatty in standalone
      // mode
      ereport(IsPostmasterEnvironment ? 15 : 18, $c, 5584, 'StartupXLOG')?.(errmsg("database system was shut down at %s", str_time(ControlFile.time, timebuf, 128)));
      break;
    case DB_SHUTDOWNED_IN_RECOVERY:
      ereport(15, $c, 5591, 'StartupXLOG')?.(errmsg("database system was shut down in recovery at %s", str_time(ControlFile.time, timebuf, 128)));
      break;
    case DB_SHUTDOWNING:
      ereport(15, $c, 5598, 'StartupXLOG')?.(errmsg("database system shutdown was interrupted; last known up at %s", str_time(ControlFile.time, timebuf, 128)));
      break;
    case DB_IN_CRASH_RECOVERY:
      ereport(15, $c, 5605, 'StartupXLOG')?.(errmsg("database system was interrupted while in recovery at %s", str_time(ControlFile.time, timebuf, 128)), errhint("This probably means that some data is corrupted and you will have to use the last backup for recovery."));
      break;
    case DB_IN_ARCHIVE_RECOVERY:
      ereport(15, $c, 5614, 'StartupXLOG')?.(errmsg("database system was interrupted while in recovery at log time %s", str_time(ControlFile.$m.getN64(ControlFile.$o + 112 /* checkPointCopy.time */), timebuf, 128)), errhint("If this has occurred more than once some data might be corrupted and you might need to choose an earlier recovery target."));
      break;
    case DB_IN_PRODUCTION:
      ereport(15, $c, 5623, 'StartupXLOG')?.(errmsg("database system was interrupted; last known up at %s", str_time(ControlFile.time, timebuf, 128)));
      break;
    default:
      throw ereport(22, $c, 5630, 'StartupXLOG')(errcode(16779816), errmsg("control file contains invalid database cluster state"));
  }
  // This is just to allow attaching to startup process with a debugger
  // Verify that pg_wal, pg_wal/archive_status, and pg_wal/summaries exist.
  // In cases where someone has performed a copy for PITR, these directories
  // may have been excluded and need to be re-created.
  ValidateXLOGDirectoryStructure();
  // Set up timeout handler needed to report startup progress.
  if (Mode !== BootstrapProcessing) {
    RegisterTimeout(STARTUP_PROGRESS_TIMEOUT, startup_progress_timeout_handler);
  }
  // If we previously crashed, perform a couple of actions:
  //
  // - The pg_wal directory may still include some temporary WAL segments
  //   used when creating a new segment, so perform some clean up to not
  //   bloat this path.  This is done first as there is no point to sync
  //   this temporary data.
  //
  // - There might be data which we had written, intending to fsync it, but
  //   which we had not actually fsync'd yet.  Therefore, a power failure in
  //   the near future might cause earlier unflushed writes to be lost, even
  //   though more recent data written to disk from here on would be
  //   persisted.  To avoid that, fsync the entire data directory.
  if (ControlFile.state !== DB_SHUTDOWNED && ControlFile.state !== DB_SHUTDOWNED_IN_RECOVERY) {
    RemoveTempXlogFiles();
    SyncDataDirectory();
    didCrash = true;
  } else {
    didCrash = false;
  }
  // Prepare for WAL recovery if needed.
  //
  // InitWalRecovery analyzes the control file and the backup label file, if
  // any.  It updates the in-memory ControlFile buffer according to the
  // starting checkpoint, and sets InRecovery and ArchiveRecoveryRequested.
  // It also applies the tablespace map file, if any.
  InitWalRecovery(ControlFile, wasShutdown, haveBackupLabel, haveTblspcMap);
  let checkPoint = CheckPoint.alloc();
  setPlain(checkPoint, ControlFile.checkPointCopy, 96);
  // initialize shared memory variables from the checkpoint record
  setPlain(TransamVariables.nextXid, checkPoint.nextXid, 8);
  TransamVariables.nextOid = checkPoint.nextOid;
  TransamVariables.oidCount = 0;
  MultiXactSetNextMXact(checkPoint.nextMulti, checkPoint.nextMultiOffset);
  AdvanceOldestClogXid(checkPoint.oldestXid);
  SetTransactionIdLimit(checkPoint.oldestXid, checkPoint.oldestXidDB);
  SetMultiXactIdLimit(checkPoint.oldestMulti, checkPoint.oldestMultiDB);
  SetCommitTsLimit(checkPoint.oldestCommitTsXid, checkPoint.newestCommitTsXid);
  // Clear out any old relcache cache files.  This is *necessary* if we do
  // any WAL replay, since that would probably result in the cache files
  // being out of sync with database reality.  In theory we could leave them
  // in place if the database had been cleanly shut down, but it seems
  // safest to just remove them always and let them be rebuilt during the
  // first backend startup.  These files needs to be removed from all
  // directories including pg_tblspc, however the symlinks are created only
  // after reading tablespace_map file in case of archive recovery from
  // backup, so needs to clear old relcache files here after creating
  // symlinks.
  RelationCacheInitFileRemove();
  // Initialize replication slots, before there's a chance to remove
  // required resources.
  StartupReplicationSlots();
  // Startup the logical decoding status with the last status stored in the
  // checkpoint record.
  StartupLogicalDecodingStatus(checkPoint.logicalDecodingEnabled);
  // Startup logical state, needs to be setup now so we have proper data
  // during crash recovery.
  StartupReorderBuffer();
  // Startup CLOG. This must be done after TransamVariables->nextXid has
  // been initialized and before we accept connections or begin WAL replay.
  StartupCLOG();
  // Startup MultiXact. We need to do this early to be able to replay
  // truncations.
  StartupMultiXact();
  // Ditto for commit timestamps.  Activate the facility if the setting is
  // enabled in the control file, as there should be no tracking of commit
  // timestamps done when the setting was disabled.  This facility can be
  // started or stopped when replaying a XLOG_PARAMETER_CHANGE record.
  if (ControlFile.track_commit_timestamp) {
    StartupCommitTs();
  }
  // Recover knowledge about replay progress of known replication partners.
  StartupReplicationOrigin();
  // Initialize unlogged LSN. On a clean shutdown, it's restored from the
  // control file. On recovery, all unlogged relations are blown away, so
  // the unlogged LSN counter can be reset too.
  if (ControlFile.state === DB_SHUTDOWNED) {
    pg_atomic_write_membarrier_u64(XLogCtl.unloggedLSN, BigInt(ControlFile.unloggedLSN));
  } else {
    pg_atomic_write_membarrier_u64(XLogCtl.unloggedLSN, 1000n);
  }
  // Copy any missing timeline history files between 'now' and the recovery
  // target timeline from archive to pg_wal. While we don't need those files
  // ourselves - the history file of the recovery target timeline covers all
  // the previous timelines in the history too - a cascading standby server
  // might be interested in them. Or, if you archive the WAL from this
  // server to a different archive than the primary, it'd be good for all
  // the history files to get archived there after failover, so that you can
  // use one of the old timelines as a PITR target. Timeline history files
  // are small, so it's better to copy them unnecessarily than not copy them
  // and regret later.
  restoreTimeLineHistoryFiles(checkPoint.ThisTimeLineID, recoveryTargetTLI);
  // Before running in recovery, scan pg_twophase and fill in its status to
  // be able to work on entries generated by redo.  Doing a scan before
  // taking any recovery action has the merit to discard any 2PC files that
  // are newer than the first record to replay, saving from any conflicts at
  // replay.  This avoids as well any subsequent scans when doing recovery
  // of the on-disk two-phase data.
  restoreTwoPhaseData();
  // When starting with crash recovery, reset pgstat data - it might not be
  // valid. Otherwise restore pgstat data. It's safe to do this here,
  // because postmaster will not yet have started any other processes.
  //
  // NB: Restoring replication slot stats relies on slot state to have
  // already been restored from disk.
  //
  // TODO: With a bit of extra work we could just start with a pgstat file
  // associated with the checkpoint redo location we're starting from.
  if (didCrash) {
    pgstat_discard_stats();
  } else {
    pgstat_restore_stats();
  }
  lastFullPageWrites = checkPoint.fullPageWrites;
  RedoRecPtr = XLogCtl.RedoRecPtr_ = XLogCtl.$m.setUn64(XLogCtl.$o + 152 /* Insert.RedoRecPtr */, checkPoint.redo);
  doPageWrites = lastFullPageWrites;
  // REDO
  if (InRecovery) {
    // Initialize state for RecoveryInProgress()
    spinOn(XLogCtl.$m, XLogCtl.$o + 448);
    if (InArchiveRecovery) {
      XLogCtl.SharedRecoveryState = RECOVERY_STATE_ARCHIVE;
    } else {
      XLogCtl.SharedRecoveryState = RECOVERY_STATE_CRASH;
    }
    spinOff(XLogCtl.$m, XLogCtl.$o + 448);
    // Update pg_control to show that we are recovering and to show the
    // selected checkpoint as the place we are starting from. We also mark
    // pg_control with any minimum recovery stop point obtained from a
    // backup history file.
    //
    // No need to hold ControlFileLock yet, we aren't up far enough.
    UpdateControlFile();
    // If there was a backup label file, it's done its job and the info
    // has now been propagated into pg_control.  We must get rid of the
    // label file so that if we crash during recovery, we'll pick up at
    // the latest recovery restartpoint instead of going all the way back
    // to the backup start point.  It seems prudent though to just rename
    // the file out of the way rather than delete it completely.
    if (haveBackupLabel[0]) {
      unlink($("backup_label.old"));
      durable_rename($("backup_label"), $("backup_label.old"), FATAL);
    }
    // If there was a tablespace_map file, it's done its job and the
    // symlinks have been created.  We must get rid of the map file so
    // that if we crash during recovery, we don't create symlinks again.
    // It seems prudent though to just rename the file out of the way
    // rather than delete it completely.
    if (haveTblspcMap[0]) {
      unlink($("tablespace_map.old"));
      durable_rename($("tablespace_map"), $("tablespace_map.old"), FATAL);
    }
    // Initialize our local copy of minRecoveryPoint.  When doing crash
    // recovery we want to replay up to the end of WAL.  Particularly, in
    // the case of a promoted standby minRecoveryPoint value in the
    // control file is only updated after the first checkpoint.  However,
    // if the instance crashes before the first post-recovery checkpoint
    // is completed then recovery will use a stale location causing the
    // startup process to think that there are still invalid page
    // references when checking for data consistency.
    if (InArchiveRecovery) {
      LocalMinRecoveryPoint = ControlFile.minRecoveryPoint;
    } else {
      LocalMinRecoveryPoint = InvalidXLogRecPtr;
    }
    // Check that the GUCs used to generate the WAL allow recovery
    CheckRequiredParameterValues();
    // We're in recovery, so unlogged relations may be trashed and must be
    // reset.  This should be done BEFORE allowing Hot Standby
    // connections, so that read-only backends don't try to read whatever
    // garbage is left over from before.
    ResetUnloggedRelations(UNLOGGED_RELATION_CLEANUP);
    // Likewise, delete any saved transaction snapshot files that got left
    // behind by crashed backends.
    DeleteAllExportedSnapshotFiles();
    // Initialize for Hot Standby, if enabled. We won't let backends in
    // yet, not until we've reached the min recovery point specified in
    // control file and we've established a recovery snapshot from a
    // running-xacts WAL record.
    if (ArchiveRecoveryRequested && EnableHotStandby) {
      const xids = [null] as Arr<Arr<TransactionId>>;
      const nxids = [0];
      ereport(14, $c, 5910, 'StartupXLOG')?.(errmsg_internal("initializing for hot standby"));
      InitRecoveryTransactionEnvironment();
      if (wasShutdown[0]) {
        oldestActiveXID = PrescanPreparedTransactions(xids, nxids);
      } else {
        oldestActiveXID = checkPoint.oldestActiveXid;
      }
      // Tell procarray about the range of xids it has to deal with
      ProcArrayInitRecovery(Number(BigInt.asUintN(32, TransamVariables.$m.getU64(TransamVariables.$o + 8 /* nextXid.value */))));
      // Startup subtrans only.  CLOG, MultiXact and commit timestamp
      // have already been started up and other SLRUs are not maintained
      // during recovery and need not be started yet.
      StartupSUBTRANS(oldestActiveXID);
      SetRecoverySubtransInitialized();
      // If we're beginning at a shutdown checkpoint, we know that
      // nothing was running on the primary at this point. So fake-up an
      // empty running-xacts record and use that here and now. Recover
      // additional standby state for prepared transactions.
      if (wasShutdown[0]) {
        let latestCompletedXid: TransactionId = 0;
        // Update pg_subtrans entries for any prepared transactions
        StandbyRecoverPreparedTransactions();
        const running = new RunningTransactionsData();
        // Construct a RunningTransactions snapshot representing a
        // shut down server, with only prepared transactions still
        // alive. We're never overflowed at this point because all
        // subxids are listed with their parent prepared transactions.
        running.xcnt = nxids[0];
        running.subxcnt = 0;
        running.subxid_status = SUBXIDS_IN_SUBTRANS;
        running.nextXid = Number(BigInt.asUintN(32, checkPoint.$m.getU64(checkPoint.$o + 32 /* nextXid.value */)));
        running.oldestRunningXid = oldestActiveXID;
        latestCompletedXid = Number(BigInt.asUintN(32, checkPoint.$m.getU64(checkPoint.$o + 32 /* nextXid.value */)));
        do {
          latestCompletedXid = (latestCompletedXid - 1) >>> 0;
        } while (latestCompletedXid < 3);
        running.latestCompletedXid = latestCompletedXid;
        running.xids = xids[0];
        ProcArrayApplyRecoveryInfo(running);
      }
    }
    // We're all set for replaying the WAL now. Do it.
    PerformWalRecovery();
    performedWalRecovery = true;
  } else {
    performedWalRecovery = false;
  }
  // Finish WAL recovery.
  endOfRecoveryInfo = FinishWalRecovery();
  EndOfLog = endOfRecoveryInfo.endOfLog;
  EndOfLogTLI = endOfRecoveryInfo.endOfLogTLI;
  abortedRecPtr = endOfRecoveryInfo.abortedRecPtr;
  missingContrecPtr = endOfRecoveryInfo.missingContrecPtr;
  // Reset ps status display, so as no information related to recovery shows
  // up.
  set_ps_display($(""));
  // When recovering from a backup (we are in recovery, and archive recovery
  // was requested), complain if we did not roll forward far enough to reach
  // the point where the database is consistent.  For regular online
  // backup-from-primary, that means reaching the end-of-backup WAL record
  // (at which point we reset backupStartPoint to be Invalid), for
  // backup-from-replica (which can't inject records into the WAL stream),
  // that point is when we reach the minRecoveryPoint in pg_control (which
  // we purposefully copy last when backing up from a replica).  For
  // pg_rewind (which creates a backup_label with a method of "pg_rewind")
  // or snapshot-style backups (which don't), backupEndRequired will be set
  // to false.
  //
  // Note: it is indeed okay to look at the local variable
  // LocalMinRecoveryPoint here, even though ControlFile->minRecoveryPoint
  // might be further ahead --- ControlFile->minRecoveryPoint cannot have
  // been advanced beyond the WAL we processed.
  if (InRecovery && (EndOfLog < LocalMinRecoveryPoint || ControlFile.backupStartPoint !== 0)) {
    // Ran off end of WAL before reaching end-of-backup WAL record, or
    // minRecoveryPoint. That's a bad sign, indicating that you tried to
    // recover from an online backup but never called pg_backup_stop(), or
    // you didn't archive all the WAL needed.
    if (ArchiveRecoveryRequested || ControlFile.backupEndRequired) {
      if (ControlFile.backupStartPoint !== 0 || ControlFile.backupEndRequired) {
        throw ereport(22, $c, 6022, 'StartupXLOG')(errcode(325), errmsg("WAL ends before end of online backup"), errhint("All WAL generated while online backup was taken must be available at recovery."));
      } else {
        throw ereport(22, $c, 6027, 'StartupXLOG')(errcode(325), errmsg("WAL ends before consistent recovery point"));
      }
    }
  }
  // Reset unlogged relations to the contents of their INIT fork. This is
  // done AFTER recovery is complete so as to include any unlogged relations
  // created during recovery, but BEFORE recovery is marked as having
  // completed successfully. Otherwise we'd not retry if any of the post
  // end-of-recovery steps fail.
  if (InRecovery) {
    ResetUnloggedRelations(UNLOGGED_RELATION_INIT);
  }
  // Pre-scan prepared transactions to find out the range of XIDs present.
  // This information is not quite needed yet, but it is positioned here so
  // as potential problems are detected before any on-disk change is done.
  oldestActiveXID = PrescanPreparedTransactions(null, null);
  // Allow ordinary WAL segment creation before possibly switching to a new
  // timeline, which creates a new segment, and after the last ReadRecord().
  SetInstallXLogFileSegmentActive();
  // Consider whether we need to assign a new timeline ID.
  //
  // If we did archive recovery, we always assign a new ID.  This handles a
  // couple of issues.  If we stopped short of the end of WAL during
  // recovery, then we are clearly generating a new timeline and must assign
  // it a unique new ID.  Even if we ran to the end, modifying the current
  // last segment is problematic because it may result in trying to
  // overwrite an already-archived copy of that segment, and we encourage
  // DBAs to make their archive_commands reject that.  We can dodge the
  // problem by making the new active segment have a new timeline ID.
  //
  // In a normal crash recovery, we can just extend the timeline we were in.
  newTLI = endOfRecoveryInfo.lastRecTLI;
  if (ArchiveRecoveryRequested) {
    newTLI = (findNewestTimeLine(recoveryTargetTLI) + 1) >>> 0;
    ereport(15, $c, 6074, 'StartupXLOG')?.(errmsg("selected new timeline ID: %u", newTLI));
    // Make a writable copy of the last WAL segment.  (Note that we also
    // have a copy of the last block of the old WAL in
    // endOfRecovery->lastPage; we will use that below.)
    XLogInitNewTimeline(EndOfLogTLI, EndOfLog, newTLI);
    // Remove the signal files out of the way, so that we don't
    // accidentally re-enter archive recovery mode in a subsequent crash.
    if (endOfRecoveryInfo.standby_signal_file_found) {
      durable_unlink($("standby.signal"), FATAL);
    }
    if (endOfRecoveryInfo.recovery_signal_file_found) {
      durable_unlink($("recovery.signal"), FATAL);
    }
    // Write the timeline history file, and have it archived. After this
    // point (or rather, as soon as the file is archived), the timeline
    // will appear as "taken" in the WAL archive and to any standby
    // servers.  If we crash before actually switching to the new
    // timeline, standby servers will nevertheless think that we switched
    // to the new timeline, and will try to connect to the new timeline.
    // To minimize the window for that, try to do as little as possible
    // between here and writing the end-of-recovery record.
    writeTimeLineHistory(newTLI, recoveryTargetTLI, EndOfLog, endOfRecoveryInfo.recoveryStopReason);
    ereport(15, $c, 6107, 'StartupXLOG')?.(errmsg("archive recovery complete"));
  }
  // Save the selected TimeLineID in shared memory, too
  spinOn(XLogCtl.$m, XLogCtl.$o + 448);
  XLogCtl.InsertTimeLineID = newTLI;
  XLogCtl.PrevTimeLineID = endOfRecoveryInfo.lastRecTLI;
  spinOff(XLogCtl.$m, XLogCtl.$o + 448);
  // Actually, if WAL ended in an incomplete record, skip the parts that
  // made it through and start writing after the portion that persisted.
  // (It's critical to first write an OVERWRITE_CONTRECORD message, which
  // we'll do as soon as we're open for writing new WAL.)
  if (missingContrecPtr !== 0) {
    // We should only have a missingContrecPtr if we're not switching to a
    // new timeline. When a timeline switch occurs, WAL is copied from the
    // old timeline to the new only up to the end of the last complete
    // record, so there can't be an incomplete WAL record that we need to
    // disregard.
    EndOfLog = missingContrecPtr;
  }
  // Prepare to write WAL starting at EndOfLog location, and init xlog
  // buffer cache using the block containing the last record from the
  // previous incarnation.
  Insert = XLogCtl;
  Insert.PrevBytePos = XLogRecPtrToBytePos(endOfRecoveryInfo.lastRec);
  Insert.CurrBytePos = XLogRecPtrToBytePos(EndOfLog);
  // Tricky point here: lastPage contains the *last* block that the LastRec
  // record spans, not the one it starts in.  The last block is indeed the
  // one we want to use.
  if (EndOfLog % XLOG_BLCKSZ !== 0) {
    let page: Ptr = null;
    let len: number = 0;
    let firstIdx: number = 0;
    firstIdx = Math.trunc(EndOfLog / 8192) % (XLogCtl.XLogCacheBlck + 1) | 0;
    len = EndOfLog - endOfRecoveryInfo.lastPageBeginPtr | 0;
    // Copy the valid part of the last block, and zero the rest
    page = XLogCtl.pages.$add(firstIdx * XLOG_BLCKSZ);
    memcpy(page, endOfRecoveryInfo.lastPage, len);
    memset(page.$add(len), 0, XLOG_BLCKSZ - len);
    pg_atomic_write_u64(pg_atomic_uint64.at(XLogCtl.xlblocks, firstIdx), BigInt(endOfRecoveryInfo.lastPageBeginPtr + XLOG_BLCKSZ));
    XLogCtl.InitializedUpTo = endOfRecoveryInfo.lastPageBeginPtr + XLOG_BLCKSZ;
  } else {
    // There is no partial block to copy. Just set InitializedUpTo, and
    // let the first attempt to insert a log record to initialize the next
    // buffer.
    XLogCtl.InitializedUpTo = EndOfLog;
  }
  // Update local and shared status.  This is OK to do without any locks
  // because no other process can be reading or writing WAL yet.
  LogwrtResult.Write = LogwrtResult.Flush = EndOfLog;
  pg_atomic_write_u64(XLogCtl.logInsertResult, BigInt(EndOfLog));
  pg_atomic_write_u64(XLogCtl.logWriteResult, BigInt(EndOfLog));
  pg_atomic_write_u64(XLogCtl.logFlushResult, BigInt(EndOfLog));
  XLogCtl.$m.setUn64(XLogCtl.$o + 184 /* LogwrtRqst.Write */, EndOfLog);
  XLogCtl.$m.setUn64(XLogCtl.$o + 192 /* LogwrtRqst.Flush */, EndOfLog);
  // Preallocate additional log files, if wanted.
  PreallocXlogFiles(EndOfLog, newTLI);
  // Okay, we're officially UP.
  set_InRecovery(false);
  // start the archive_timeout timer and LSN running
  XLogCtl.lastSegSwitchTime = time(null);
  XLogCtl.lastSegSwitchLSN = EndOfLog;
  // also initialize latestCompletedXid, to nextXid - 1
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_EXCLUSIVE);
  setPlain(TransamVariables.latestCompletedXid, TransamVariables.nextXid, 8);
  FullTransactionIdRetreat(TransamVariables.latestCompletedXid);
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
  // Start up subtrans, if not already done for hot standby.  (commit
  // timestamps are started below, if necessary.)
  if (standbyState === STANDBY_DISABLED) {
    StartupSUBTRANS(oldestActiveXID);
  }
  // Perform end of recovery actions for any SLRUs that need it.
  TrimCLOG();
  TrimMultiXact();
  // Reload shared-memory state for prepared transactions.  This needs to
  // happen before renaming the last partial segment of the old timeline as
  // it may be possible that we have to recover some transactions from it.
  RecoverPreparedTransactions();
  // Shut down xlogreader
  ShutdownWalRecovery();
  // Enable WAL writes for this backend only.
  LocalSetXLogInsertAllowed();
  // If necessary, write overwrite-contrecord before doing anything else
  if (abortedRecPtr !== 0) {
    CreateOverwriteContrecordRecord(abortedRecPtr, missingContrecPtr, newTLI);
  }
  // Update full_page_writes in shared memory and write an XLOG_FPW_CHANGE
  // record before resource manager writes cleanup WAL records or checkpoint
  // record is written.
  Insert.fullPageWrites = lastFullPageWrites;
  UpdateFullPageWrites();
  // Emit checkpoint or end-of-recovery record in XLOG, if required.
  if (performedWalRecovery) {
    promoted = PerformRecoveryXLogAction();
  }
  // If any of the critical GUCs have changed, log them before we allow
  // backends to write WAL.
  XLogReportParameters();
  // If this is archive recovery, perform post-recovery cleanup actions.
  if (ArchiveRecoveryRequested) {
    CleanupAfterArchiveRecovery(EndOfLogTLI, EndOfLog, newTLI);
  }
  if (testing) {
    InjectionPointRun($("promotion-after-wal-segment-cleanup"), null);
  }
  // Local WAL inserts enabled, so it's time to finish initialization of
  // commit timestamp.
  CompleteCommitTsInitialization();
  // Update logical decoding status in shared memory and write an
  // XLOG_LOGICAL_DECODING_STATUS_CHANGE, if necessary.
  UpdateLogicalDecodingStatusEndOfRecovery();
  // Clean up EndOfWalRecoveryInfo data to appease Valgrind leak checking
  if (endOfRecoveryInfo.lastPage) {
    pfree(endOfRecoveryInfo.lastPage);
  }
  pfree(endOfRecoveryInfo.recoveryStopReason);
  pfree(endOfRecoveryInfo);
  // All done with end-of-recovery actions.
  //
  // Now allow backends to write WAL and update the control file status in
  // consequence.  SharedRecoveryState, that controls if backends can write
  // WAL, is updated while holding ControlFileLock to prevent other backends
  // to look at an inconsistent state of the control file in shared memory.
  // There is still a small window during which backends can write WAL and
  // the control file is still referring to a system not in DB_IN_PRODUCTION
  // state while looking at the on-disk control file.
  //
  // Also, we use info_lck to update SharedRecoveryState to ensure that
  // there are no race conditions concerning visibility of other recent
  // updates to shared memory.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 9).lock, LW_EXCLUSIVE);
  ControlFile.state = DB_IN_PRODUCTION;
  spinOn(XLogCtl.$m, XLogCtl.$o + 448);
  XLogCtl.SharedRecoveryState = RECOVERY_STATE_DONE;
  spinOff(XLogCtl.$m, XLogCtl.$o + 448);
  UpdateControlFile();
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 9).lock);
  // Wake up the checkpointer process as there might be a request to disable
  // logical decoding by concurrent slot drop.
  WakeupCheckpointer();
  // Wake up all waiters.  They need to report an error that recovery was
  // ended before reaching the target LSN.
  WaitLSNWakeup(WAIT_LSN_TYPE_STANDBY_REPLAY, InvalidXLogRecPtr);
  WaitLSNWakeup(WAIT_LSN_TYPE_STANDBY_WRITE, InvalidXLogRecPtr);
  WaitLSNWakeup(WAIT_LSN_TYPE_STANDBY_FLUSH, InvalidXLogRecPtr);
  // Shutdown the recovery environment.  This must occur after
  // RecoverPreparedTransactions() (see notes in lock_twophase_recover())
  // and after switching SharedRecoveryState to RECOVERY_STATE_DONE so as
  // any session building a snapshot will not rely on KnownAssignedXids as
  // RecoveryInProgress() would return false at this stage.  This is
  // particularly critical for prepared 2PC transactions, that would still
  // need to be included in snapshots once recovery has ended.
  if (standbyState !== STANDBY_DISABLED) {
    ShutdownRecoveryTransactionEnvironment();
  }
  // If there were cascading standby servers connected to us, nudge any wal
  // sender processes to notice that we've been promoted.
  WalSndWakeup(true, true);
  // If this was a promotion, request an (online) checkpoint now. This isn't
  // required for consistency, but the last restartpoint might be far back,
  // and in case of a crash, recovering from it might take a longer than is
  // appropriate now that we're not in standby mode anymore.
  if (promoted) {
    RequestCheckpoint(CHECKPOINT_FORCE);
  }
}

/**
 * Callback from PerformWalRecovery(), called when we switch from crash
 * recovery to archive recovery mode.  Updates the control file accordingly.
 */
export function SwitchIntoArchiveRecovery(EndRecPtr: XLogRecPtr, replayTLI: TimeLineID): void {
  // initialize minRecoveryPoint to this record
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 9).lock, LW_EXCLUSIVE);
  ControlFile.state = DB_IN_ARCHIVE_RECOVERY;
  if (ControlFile.minRecoveryPoint < EndRecPtr) {
    ControlFile.minRecoveryPoint = EndRecPtr;
    ControlFile.minRecoveryPointTLI = replayTLI;
  }
  // update local copy
  LocalMinRecoveryPoint = ControlFile.minRecoveryPoint;
  // The startup process can update its local copy of minRecoveryPoint from
  // this point.
  updateMinRecoveryPoint = true;
  UpdateControlFile();
  // We update SharedRecoveryState while holding the lock on ControlFileLock
  // so both states are consistent in shared memory.
  spinOn(XLogCtl.$m, XLogCtl.$o + 448);
  XLogCtl.SharedRecoveryState = RECOVERY_STATE_ARCHIVE;
  spinOff(XLogCtl.$m, XLogCtl.$o + 448);
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 9).lock);
}

/**
 * Callback from PerformWalRecovery(), called when we reach the end of backup.
 * Updates the control file accordingly.
 */
export function ReachedEndOfBackup(EndRecPtr: XLogRecPtr, tli: TimeLineID): void {
  // We have reached the end of base backup, as indicated by pg_control. The
  // data on disk is now consistent (unless minRecoveryPoint is further
  // ahead, which can happen if we crashed during previous recovery).  Reset
  // backupStartPoint and backupEndPoint, and update minRecoveryPoint to
  // make sure we don't allow starting up at an earlier point even if
  // recovery is stopped and restarted soon after this.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 9).lock, LW_EXCLUSIVE);
  if (ControlFile.minRecoveryPoint < EndRecPtr) {
    ControlFile.minRecoveryPoint = EndRecPtr;
    ControlFile.minRecoveryPointTLI = tli;
  }
  ControlFile.backupStartPoint = InvalidXLogRecPtr;
  ControlFile.backupEndPoint = InvalidXLogRecPtr;
  ControlFile.backupEndRequired = false;
  UpdateControlFile();
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 9).lock);
}

/**
 * Perform whatever XLOG actions are necessary at end of REDO.
 *
 * The goal here is to make sure that we'll be able to recover properly if
 * we crash again. If we choose to write a checkpoint, we'll write a shutdown
 * checkpoint rather than an on-line one. This is not particularly critical,
 * but since we may be assigning a new TLI, using a shutdown checkpoint allows
 * us to have the rule that TLI only changes in shutdown checkpoints, which
 * allows some extra error checking in xlog_redo.
 */
export function PerformRecoveryXLogAction(): boolean {
  let promoted: boolean = false;
  // Perform a checkpoint to update all our recovery activity to disk.
  //
  // Note that we write a shutdown checkpoint rather than an on-line one.
  // This is not particularly critical, but since we may be assigning a new
  // TLI, using a shutdown checkpoint allows us to have the rule that TLI
  // only changes in shutdown checkpoints, which allows some extra error
  // checking in xlog_redo.
  //
  // In promotion, only create a lightweight end-of-recovery record instead
  // of a full checkpoint. A checkpoint is requested later, after we're
  // fully out of recovery mode and already accepting queries.
  if (ArchiveRecoveryRequested && IsUnderPostmaster && PromoteIsTriggered()) {
    promoted = true;
    // Insert a special WAL record to mark the end of recovery, since we
    // aren't doing a checkpoint. That means that the checkpointer process
    // may likely be in the middle of a time-smoothed restartpoint and
    // could continue to be for minutes after this.  That sounds strange,
    // but the effect is roughly the same and it would be stranger to try
    // to come out of the restartpoint and then checkpoint. We request a
    // checkpoint later anyway, just for safety.
    CreateEndOfRecoveryRecord();
  } else {
    RequestCheckpoint(CHECKPOINT_END_OF_RECOVERY | CHECKPOINT_FAST | CHECKPOINT_WAIT);
  }
  return promoted;
}

/**
 * Is the system still in recovery?
 *
 * Unlike testing InRecovery, this works in any process that's connected to
 * shared memory.
 */
export function RecoveryInProgress(): boolean {
  // We check shared state each time only until we leave recovery mode. We
  // can't re-enter recovery, so there's no need to keep checking after the
  // shared variable has once been seen false.
  if (!LocalRecoveryInProgress) {
    return false;
  } else {
    // use volatile pointer to make sure we make a fresh read of the
    // shared variable.
    const xlogctl: XLogCtlData = XLogCtl;
    LocalRecoveryInProgress = xlogctl.SharedRecoveryState !== RECOVERY_STATE_DONE;
    // Note: We don't need a memory barrier when we're still in recovery.
    // We might exit recovery immediately after return, so the caller
    // can't rely on 'true' meaning that we're still in recovery anyway.
    return LocalRecoveryInProgress;
  }
}

/**
 * Returns current recovery state from shared memory.
 *
 * This returned state is kept consistent with the contents of the control
 * file.  See details about the possible values of RecoveryState in xlog.h.
 */
export function GetRecoveryState(): RecoveryState {
  let retval: RecoveryState = 0;
  spinOn(XLogCtl.$m, XLogCtl.$o + 448);
  retval = XLogCtl.SharedRecoveryState;
  spinOff(XLogCtl.$m, XLogCtl.$o + 448);
  return retval;
}

/**
 * Is this process allowed to insert new WAL records?
 *
 * Ordinarily this is essentially equivalent to !RecoveryInProgress().
 * But we also have provisions for forcing the result "true" or "false"
 * within specific processes regardless of the global state.
 */
export function XLogInsertAllowed(): boolean {
  // If value is "unconditionally true" or "unconditionally false", just
  // return it.  This provides the normal fast path once recovery is known
  // done.
  if (LocalXLogInsertAllowed >= 0) {
    return LocalXLogInsertAllowed !== 0;
  }
  // Else, must check to see if we're still in recovery.
  if (RecoveryInProgress()) {
    return false;
  }
  // On exit from recovery, reset to "unconditionally true", since there is
  // no need to keep checking.
  LocalXLogInsertAllowed = 1;
  return true;
}

/**
 * Make XLogInsertAllowed() return true in the current process only.
 *
 * Note: it is allowed to switch LocalXLogInsertAllowed back to -1 later,
 * and even call LocalSetXLogInsertAllowed() again after that.
 *
 * Returns the previous value of LocalXLogInsertAllowed.
 */
export function LocalSetXLogInsertAllowed(): number {
  const oldXLogAllowed: number = LocalXLogInsertAllowed;
  LocalXLogInsertAllowed = 1;
  return oldXLogAllowed;
}

/**
 * Return the current Redo pointer from shared memory.
 *
 * As a side-effect, the local RedoRecPtr copy is updated.
 */
export function GetRedoRecPtr(): XLogRecPtr {
  let ptr: XLogRecPtr = 0;
  // The possibly not up-to-date copy in XlogCtl is enough. Even if we
  // grabbed a WAL insertion lock to read the authoritative value in
  // Insert->RedoRecPtr, someone might update it just after we've released
  // the lock.
  spinOn(XLogCtl.$m, XLogCtl.$o + 448);
  ptr = XLogCtl.RedoRecPtr_;
  spinOff(XLogCtl.$m, XLogCtl.$o + 448);
  if (RedoRecPtr < ptr) {
    RedoRecPtr = ptr;
  }
  return RedoRecPtr;
}

/**
 * Return information needed to decide whether a modified block needs a
 * full-page image to be included in the WAL record.
 *
 * The returned values are cached copies from backend-private memory, and
 * possibly out-of-date or, indeed, uninitialized, in which case they will
 * be InvalidXLogRecPtr and false, respectively.  XLogInsertRecord will
 * re-check them against up-to-date values, while holding the WAL insert lock.
 */
export function GetFullPageWriteInfo(RedoRecPtr_p: Arr<XLogRecPtr>, doPageWrites_p: Arr<boolean>): void {
  RedoRecPtr_p[0] = RedoRecPtr;
  doPageWrites_p[0] = doPageWrites;
}

/**
 * GetInsertRecPtr -- Returns the current insert position.
 *
 * NOTE: The value *actually* returned is the position of the last full
 * xlog page. It lags behind the real insert position by at most 1 page.
 * For that, we don't need to scan through WAL insertion locks, and an
 * approximation is enough for the current usage of this function.
 */
export function GetInsertRecPtr(): XLogRecPtr {
  let recptr: XLogRecPtr = 0;
  spinOn(XLogCtl.$m, XLogCtl.$o + 448);
  recptr = XLogCtl.$m.getUn64(XLogCtl.$o + 184 /* LogwrtRqst.Write */);
  spinOff(XLogCtl.$m, XLogCtl.$o + 448);
  return recptr;
}

/**
 * GetFlushRecPtr -- Returns the current flush position, ie, the last WAL
 * position known to be fsync'd to disk. This should only be used on a
 * system that is known not to be in recovery.
 */
export function GetFlushRecPtr(insertTLI: Arr<TimeLineID>): XLogRecPtr {
  LogwrtResult.Flush = Number(pg_atomic_read_u64(XLogCtl.logFlushResult));
  pg_read_barrier();
  LogwrtResult.Write = Number(pg_atomic_read_u64(XLogCtl.logWriteResult));
  // If we're writing and flushing WAL, the time line can't be changing, so
  // no lock is required.
  if (insertTLI) {
    insertTLI[0] = XLogCtl.InsertTimeLineID;
  }
  return LogwrtResult.Flush;
}

/**
 * GetWALInsertionTimeLine -- Returns the current timeline of a system that
 * is not in recovery.
 */
export function GetWALInsertionTimeLine(): TimeLineID {
  // Since the value can't be changing, no lock is required.
  return XLogCtl.InsertTimeLineID;
}

/**
 * GetWALInsertionTimeLineIfSet -- If the system is not in recovery, returns
 * the WAL insertion timeline; else, returns 0. Wherever possible, use
 * GetWALInsertionTimeLine() instead, since it's cheaper. Note that this
 * function decides recovery has ended as soon as the insert TLI is set, which
 * happens before we set XLogCtl->SharedRecoveryState to RECOVERY_STATE_DONE.
 */
export function GetWALInsertionTimeLineIfSet(): TimeLineID {
  let insertTLI: TimeLineID = 0;
  spinOn(XLogCtl.$m, XLogCtl.$o + 448);
  insertTLI = XLogCtl.InsertTimeLineID;
  spinOff(XLogCtl.$m, XLogCtl.$o + 448);
  return insertTLI;
}

/**
 * GetLastImportantRecPtr -- Returns the LSN of the last important record
 * inserted. All records not explicitly marked as unimportant are considered
 * important.
 *
 * The LSN is determined by computing the maximum of
 * WALInsertLocks[i].lastImportantAt.
 */
export function GetLastImportantRecPtr(): XLogRecPtr {
  let res: XLogRecPtr = InvalidXLogRecPtr;
  let i: number = 0;
  for (i = 0; i < NUM_XLOGINSERT_LOCKS; i++) {
    let last_important: XLogRecPtr = 0;
    // Need to take a lock to prevent torn reads of the LSN, which are
    // possible on some of the supported platforms. WAL insert locks only
    // support exclusive mode, so we have to use that.
    LWLockAcquire(WALInsertLockPadded.at(WALInsertLocks, i).l, LW_EXCLUSIVE);
    last_important = WALInsertLockPadded.at(WALInsertLocks, i).l.lastImportantAt;
    LWLockRelease(WALInsertLockPadded.at(WALInsertLocks, i).l);
    if (res < last_important) {
      res = last_important;
    }
  }
  return res;
}

/** Get the time and LSN of the last xlog segment switch */
export function GetLastSegSwitchData(lastSwitchLSN: Arr<XLogRecPtr>): pg_time_t {
  let result: pg_time_t = 0;
  // Need WALWriteLock, but shared lock is sufficient
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 8).lock, LW_SHARED);
  result = XLogCtl.lastSegSwitchTime;
  lastSwitchLSN[0] = XLogCtl.lastSegSwitchLSN;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 8).lock);
  return result;
}

/** This must be called ONCE during postmaster or standalone-backend shutdown */
export function ShutdownXLOG(code: number, arg: Datum): void {
  // We should have an aux process resource owner to use, and we should not
  // be in a transaction that's installed some other resowner.
  set_CurrentResourceOwner(AuxProcessResourceOwner);
  // Don't be chatty in standalone mode
  ereport(IsPostmasterEnvironment ? 15 : 18, $c, 6763, 'ShutdownXLOG')?.(errmsg("shutting down"));
  // Signal walsenders to move to stopping state.
  WalSndInitStopping();
  // Wait for WAL senders to be in stopping state.  This prevents commands
  // from writing new WAL.
  WalSndWaitStopping();
  if (RecoveryInProgress()) {
    CreateRestartPoint(CHECKPOINT_IS_SHUTDOWN | CHECKPOINT_FAST);
  } else {
    // If archiving is enabled, rotate the last XLOG file so that all the
    // remaining records are archived (postmaster wakes up the archiver
    // process one more time at the end of shutdown). The checkpoint
    // record will go to the next XLOG file and won't be archived (yet).
    if (XLogArchiveMode > ARCHIVE_MODE_OFF) {
      RequestXLogSwitch(false);
    }
    CreateCheckPoint(CHECKPOINT_IS_SHUTDOWN | CHECKPOINT_FAST);
  }
}

/**
 * Format checkpoint request flags as a space-separated string for
 * log messages.
 */
let CheckpointFlagsString$buf: Ptr = newBytes(128);

export function CheckpointFlagsString(flags: number): Ptr {
  pg_snprintf(CheckpointFlagsString$buf, 128, "%s%s%s%s%s%s%s%s", flags & CHECKPOINT_IS_SHUTDOWN ? $(" shutdown") : $(""), flags & CHECKPOINT_END_OF_RECOVERY ? $(" end-of-recovery") : $(""), flags & CHECKPOINT_FAST ? $(" fast") : $(""), flags & CHECKPOINT_FORCE ? $(" force") : $(""), flags & CHECKPOINT_WAIT ? $(" wait") : $(""), flags & CHECKPOINT_CAUSE_XLOG ? $(" wal") : $(""), flags & CHECKPOINT_CAUSE_TIME ? $(" time") : $(""), flags & CHECKPOINT_FLUSH_UNLOGGED ? $(" flush-unlogged") : $(""));
  return CheckpointFlagsString$buf;
}

/** Log start of a checkpoint. */
export function LogCheckpointStart(flags: number, restartpoint: boolean): void {
  if (restartpoint) {
    ereport(15, $c, 6823, 'LogCheckpointStart')?.(errmsg("restartpoint starting:%s", CheckpointFlagsString(flags)));
  } else {
    // translator: the placeholder shows checkpoint options
    ereport(15, $c, 6828, 'LogCheckpointStart')?.(errmsg("checkpoint starting:%s", CheckpointFlagsString(flags)));
  }
  // translator: the placeholder shows checkpoint options
}

/** Log end of a checkpoint. */
export function LogCheckpointEnd(restartpoint: boolean, flags: number): void {
  let write_msecs: number = 0;
  let sync_msecs: number = 0;
  let total_msecs: number = 0;
  let longest_msecs: number = 0;
  let average_msecs: number = 0;
  let average_sync_time: bigint = 0n;
  CheckpointStats.ckpt_end_t = GetCurrentTimestamp();
  write_msecs = TimestampDifferenceMilliseconds(CheckpointStats.ckpt_write_t, CheckpointStats.ckpt_sync_t);
  sync_msecs = TimestampDifferenceMilliseconds(CheckpointStats.ckpt_sync_t, CheckpointStats.ckpt_sync_end_t);
  // Accumulate checkpoint timing summary data, in milliseconds.
  PendingCheckpointerStats.write_time += write_msecs;
  PendingCheckpointerStats.sync_time += sync_msecs;
  // All of the published timing statistics are accounted for.  Only
  // continue if a log message is to be written.
  if (!log_checkpoints) {
    return;
  }
  total_msecs = TimestampDifferenceMilliseconds(CheckpointStats.ckpt_start_t, CheckpointStats.ckpt_end_t);
  // Timing values returned from CheckpointStats are in microseconds.
  // Convert to milliseconds for consistent printing.
  longest_msecs = Number(BigInt.asUintN(64, CheckpointStats.ckpt_longest_sync + 999n) / 1000n);
  average_sync_time = 0n;
  if (CheckpointStats.ckpt_sync_rels > 0) {
    average_sync_time = CheckpointStats.ckpt_agg_sync_time / BigInt.asUintN(64, BigInt(CheckpointStats.ckpt_sync_rels));
  }
  average_msecs = Number(BigInt.asUintN(64, average_sync_time + 999n) / 1000n);
  // ControlFileLock is not required to see ControlFile->checkPoint and
  // ->checkPointCopy here as we are the only updator of those variables at
  // this moment.
  if (restartpoint) {
    ereport(15, $c, 6887, 'LogCheckpointEnd')?.(errmsg("restartpoint complete:%s: wrote %d buffers (%.1f%%), wrote %d SLRU buffers; %d WAL file(s) added, %d removed, %d recycled; write=%ld.%03d s, sync=%ld.%03d s, total=%ld.%03d s; sync files=%d, longest=%ld.%03d s, average=%ld.%03d s; distance=%d kB, estimate=%d kB; lsn=%X/%08X, redo lsn=%X/%08X", CheckpointFlagsString(flags), CheckpointStats.ckpt_bufs_written, CheckpointStats.ckpt_bufs_written * 100 / NBuffers, CheckpointStats.ckpt_slru_written, CheckpointStats.ckpt_segs_added, CheckpointStats.ckpt_segs_removed, CheckpointStats.ckpt_segs_recycled, Math.trunc(write_msecs / 1000), write_msecs % 1000 | 0, Math.trunc(sync_msecs / 1000), sync_msecs % 1000 | 0, Math.trunc(total_msecs / 1000), total_msecs % 1000 | 0, CheckpointStats.ckpt_sync_rels, Math.trunc(longest_msecs / 1000), longest_msecs % 1000 | 0, Math.trunc(average_msecs / 1000), average_msecs % 1000 | 0, Math.trunc(PrevCheckPointDistance / 1024), Math.trunc(CheckPointDistanceEstimate / 1024), shr64(ControlFile.checkPoint, 32) >>> 0, ControlFile.checkPoint >>> 0, shr64(ControlFile.$m.getUn64(ControlFile.$o + 40 /* checkPointCopy.redo */), 32) >>> 0, ControlFile.$m.getUn64(ControlFile.$o + 40 /* checkPointCopy.redo */) >>> 0));
  } else {
    ereport(15, $c, 6912, 'LogCheckpointEnd')?.(errmsg("checkpoint complete:%s: wrote %d buffers (%.1f%%), wrote %d SLRU buffers; %d WAL file(s) added, %d removed, %d recycled; write=%ld.%03d s, sync=%ld.%03d s, total=%ld.%03d s; sync files=%d, longest=%ld.%03d s, average=%ld.%03d s; distance=%d kB, estimate=%d kB; lsn=%X/%08X, redo lsn=%X/%08X", CheckpointFlagsString(flags), CheckpointStats.ckpt_bufs_written, CheckpointStats.ckpt_bufs_written * 100 / NBuffers, CheckpointStats.ckpt_slru_written, CheckpointStats.ckpt_segs_added, CheckpointStats.ckpt_segs_removed, CheckpointStats.ckpt_segs_recycled, Math.trunc(write_msecs / 1000), write_msecs % 1000 | 0, Math.trunc(sync_msecs / 1000), sync_msecs % 1000 | 0, Math.trunc(total_msecs / 1000), total_msecs % 1000 | 0, CheckpointStats.ckpt_sync_rels, Math.trunc(longest_msecs / 1000), longest_msecs % 1000 | 0, Math.trunc(average_msecs / 1000), average_msecs % 1000 | 0, Math.trunc(PrevCheckPointDistance / 1024), Math.trunc(CheckPointDistanceEstimate / 1024), shr64(ControlFile.checkPoint, 32) >>> 0, ControlFile.checkPoint >>> 0, shr64(ControlFile.$m.getUn64(ControlFile.$o + 40 /* checkPointCopy.redo */), 32) >>> 0, ControlFile.$m.getUn64(ControlFile.$o + 40 /* checkPointCopy.redo */) >>> 0));
  }
}

/**
 * Update the estimate of distance between checkpoints.
 *
 * The estimate is used to calculate the number of WAL segments to keep
 * preallocated, see XLOGfileslop().
 */
export function UpdateCheckPointDistanceEstimate(nbytes: bigint): void {
  // To estimate the number of segments consumed between checkpoints, keep a
  // moving average of the amount of WAL generated in previous checkpoint
  // cycles. However, if the load is bursty, with quiet periods and busy
  // periods, we want to cater for the peak load. So instead of a plain
  // moving average, let the average decline slowly if the previous cycle
  // used less WAL than estimated, but bump it up immediately if it used
  // more.
  //
  // When checkpoints are triggered by max_wal_size, this should converge to
  // CheckpointSegments * wal_segment_size,
  //
  // Note: This doesn't pay any attention to what caused the checkpoint.
  // Checkpoints triggered manually with CHECKPOINT command, or by e.g.
  // starting a base backup, are counted the same as those created
  // automatically. The slow-decline will largely mask them out, if they are
  // not frequent. If they are frequent, it seems reasonable to count them
  // in as any others; if you issue a manual checkpoint every 5 minutes and
  // never let a timed checkpoint happen, it makes sense to base the
  // preallocation on that 5 minute interval rather than whatever
  // checkpoint_timeout is set to.
  PrevCheckPointDistance = Number(nbytes);
  if (CheckPointDistanceEstimate < Number(nbytes)) {
    CheckPointDistanceEstimate = Number(nbytes);
  } else {
    CheckPointDistanceEstimate = 0.9 * CheckPointDistanceEstimate + 0.1 * Number(nbytes);
  }
}

/**
 * Update the ps display for a process running a checkpoint.  Note that
 * this routine should not do any allocations so as it can be called
 * from a critical section.
 */
export function update_checkpoint_display(flags: number, restartpoint: boolean, reset: boolean): void {
  // The status is reported only for end-of-recovery and shutdown
  // checkpoints or shutdown restartpoints.  Updating the ps display is
  // useful in those situations as it may not be possible to rely on
  // pg_stat_activity to see the status of the checkpointer or the startup
  // process.
  if ((flags & (CHECKPOINT_END_OF_RECOVERY | CHECKPOINT_IS_SHUTDOWN)) === 0) {
    return;
  }
  if (reset) {
    set_ps_display($(""));
  } else {
    const activitymsg = newBytes(128);
    pg_snprintf(activitymsg, 128, "performing %s%s%s", flags & CHECKPOINT_END_OF_RECOVERY ? $("end-of-recovery ") : $(""), flags & CHECKPOINT_IS_SHUTDOWN ? $("shutdown ") : $(""), restartpoint ? $("restartpoint") : $("checkpoint"));
    set_ps_display(activitymsg);
  }
}

/**
 * Perform a checkpoint --- either during shutdown, or on-the-fly
 *
 * flags is a bitwise OR of the following:
 * CHECKPOINT_IS_SHUTDOWN: checkpoint is for database shutdown.
 * CHECKPOINT_END_OF_RECOVERY: checkpoint is for end of WAL recovery.
 * CHECKPOINT_FAST: finish the checkpoint ASAP, ignoring
 *   checkpoint_completion_target parameter.
 * CHECKPOINT_FORCE: force a checkpoint even if no XLOG activity has occurred
 *   since the last one (implied by CHECKPOINT_IS_SHUTDOWN or
 *   CHECKPOINT_END_OF_RECOVERY).
 * CHECKPOINT_FLUSH_UNLOGGED: also flush buffers of unlogged tables.
 *
 * Note: flags contains other bits, of interest here only for logging purposes.
 * In particular note that this routine is synchronous and does not pay
 * attention to CHECKPOINT_WAIT.
 *
 * If !shutdown then we are writing an online checkpoint. An XLOG_CHECKPOINT_REDO
 * record is inserted into WAL at the logical location of the checkpoint, before
 * flushing anything to disk, and when the checkpoint is eventually completed,
 * and it is from this point that WAL replay will begin in the case of a recovery
 * from this checkpoint. Once everything is written to disk, an
 * XLOG_CHECKPOINT_ONLINE record is written to complete the checkpoint, and
 * points back to the earlier XLOG_CHECKPOINT_REDO record. This mechanism allows
 * other write-ahead log records to be written while the checkpoint is in
 * progress, but we must be very careful about order of operations. This function
 * may take many minutes to execute on a busy system.
 *
 * On the other hand, when shutdown is true, concurrent insertion into the
 * write-ahead log is impossible, so there is no need for two separate records.
 * In this case, we only insert an XLOG_CHECKPOINT_SHUTDOWN record, and it's
 * both the record marking the completion of the checkpoint and the location
 * from which WAL replay would begin if needed.
 *
 * Returns true if a new checkpoint was performed, or false if it was skipped
 * because the system was idle.
 */
export function CreateCheckPoint(flags: number): boolean {
  let shutdown: boolean = false;
  let recptr: XLogRecPtr = 0;
  const _logSegNo = [0];
  const Insert: XLogCtlInsert = XLogCtl;
  let freespace: number = 0;
  let PriorRedoPtr: XLogRecPtr = 0;
  let last_important_lsn: XLogRecPtr = 0;
  let vxids: VirtualTransactionId = null;
  const nvxids = [0];
  let oldXLogAllowed: number = 0;
  // An end-of-recovery checkpoint is really a shutdown checkpoint, just
  // issued at a different time.
  if (flags & (CHECKPOINT_IS_SHUTDOWN | CHECKPOINT_END_OF_RECOVERY)) {
    shutdown = true;
  } else {
    shutdown = false;
  }
  // sanity check
  if (RecoveryInProgress() && (flags & CHECKPOINT_END_OF_RECOVERY) === 0) {
    throw elog(21, $c, 7073, 'CreateCheckPoint')("can't create a checkpoint during recovery");
  }
  // Prepare to accumulate statistics.
  //
  // Note: because it is possible for log_checkpoints to change while a
  // checkpoint proceeds, we always accumulate stats, even if
  // log_checkpoints is currently off.
  CheckpointStats.$zero();
  CheckpointStats.ckpt_start_t = GetCurrentTimestamp();
  // Let smgr prepare for checkpoint; this has to happen outside the
  // critical section and before we determine the REDO pointer.  Note that
  // smgr must not do anything that'd have to be undone if we decide no
  // checkpoint is needed.
  SyncPreCheckpoint();
  // Run these points outside the critical section.
  if (testing) {
    InjectionPointRun($("create-checkpoint-initial"), null);
  }
  if (testing) {
    InjectionPointLoad($("create-checkpoint-run"));
  }
  // Use a critical section to force system panic if we have trouble.
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  if (shutdown) {
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 9).lock, LW_EXCLUSIVE);
    ControlFile.state = DB_SHUTDOWNING;
    UpdateControlFile();
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 9).lock);
  }
  const checkPoint = CheckPoint.alloc();
  // Begin filling in the checkpoint WAL record
  memset(checkPoint, 0, CheckPoint.$size);
  checkPoint.time = time(null);
  // For Hot Standby, derive the oldestActiveXid before we fix the redo
  // pointer. This allows us to begin accumulating changes to assemble our
  // starting snapshot of locks and transactions.
  if (!shutdown && wal_level >= WAL_LEVEL_REPLICA) {
    checkPoint.oldestActiveXid = GetOldestActiveTransactionId(false, true);
  } else {
    checkPoint.oldestActiveXid = InvalidTransactionId;
  }
  // Get location of last important record before acquiring insert locks (as
  // GetLastImportantRecPtr() also locks WAL locks).
  last_important_lsn = GetLastImportantRecPtr();
  // If this isn't a shutdown or forced checkpoint, and if there has been no
  // WAL activity requiring a checkpoint, skip it.  The idea here is to
  // avoid inserting duplicate checkpoints when the system is idle.
  if ((flags & (CHECKPOINT_IS_SHUTDOWN | CHECKPOINT_END_OF_RECOVERY | CHECKPOINT_FORCE)) === 0) {
    if (last_important_lsn === ControlFile.checkPoint) {
      set_CritSectionCount((CritSectionCount - 1) >>> 0);
      ereport(14, $c, 7141, 'CreateCheckPoint')?.(errmsg_internal("checkpoint skipped because system is idle"));
      return false;
    }
  }
  // An end-of-recovery checkpoint is created before anyone is allowed to
  // write WAL. To allow us to write the checkpoint record, temporarily
  // enable XLogInsertAllowed.
  if (flags & CHECKPOINT_END_OF_RECOVERY) {
    oldXLogAllowed = LocalSetXLogInsertAllowed();
  }
  checkPoint.ThisTimeLineID = XLogCtl.InsertTimeLineID;
  if (flags & CHECKPOINT_END_OF_RECOVERY) {
    checkPoint.PrevTimeLineID = XLogCtl.PrevTimeLineID;
  } else {
    checkPoint.PrevTimeLineID = checkPoint.ThisTimeLineID;
  }
  // We must block concurrent insertions while examining insert state.
  WALInsertLockAcquireExclusive();
  checkPoint.fullPageWrites = Insert.fullPageWrites;
  checkPoint.wal_level = wal_level;
  if (shutdown) {
    let curInsert: XLogRecPtr = XLogBytePosToRecPtr(Insert.CurrBytePos);
    // Compute new REDO record ptr = location of next XLOG record.
    //
    // Since this is a shutdown checkpoint, there can't be any concurrent
    // WAL insertion.
    freespace = (curInsert % 8192 === 0 ? 0 : 8192 - curInsert % 8192) >>> 0;
    if (freespace === 0) {
      if (and64(curInsert, wal_segment_size - 1) === 0) {
        curInsert += 40;
      } else {
        curInsert += 24;
      }
    }
    checkPoint.redo = curInsert;
    // Here we update the shared RedoRecPtr for future XLogInsert calls;
    // this must be done while holding all the insertion locks.
    //
    // Note: if we fail to complete the checkpoint, RedoRecPtr will be
    // left pointing past where it really needs to point.  This is okay;
    // the only consequence is that XLogInsert might back up whole buffers
    // that it didn't really need to.  We can't postpone advancing
    // RedoRecPtr because XLogInserts that happen while we are dumping
    // buffers must assume that their buffer changes are not included in
    // the checkpoint.
    RedoRecPtr = XLogCtl.$m.setUn64(XLogCtl.$o + 152 /* Insert.RedoRecPtr */, checkPoint.redo);
  }
  // Now we can release the WAL insertion locks, allowing other xacts to
  // proceed while we are flushing disk buffers.
  WALInsertLockRelease();
  // If this is an online checkpoint, we have not yet determined the redo
  // point. We do so now by inserting the special XLOG_CHECKPOINT_REDO
  // record; the LSN at which it starts becomes the new redo pointer. We
  // don't do this for a shutdown checkpoint, because in that case no WAL
  // can be written between the redo point and the insertion of the
  // checkpoint record itself, so the checkpoint record itself serves to
  // mark the redo point.
  if (!shutdown) {
    WALInsertLockAcquire();
    const redo_rec = xl_checkpoint_redo.alloc();
    redo_rec.wal_level = wal_level;
    WALInsertLockRelease();
    // Include WAL level in record for WAL summarizer's benefit.
    XLogBeginInsert();
    XLogRegisterData(redo_rec, xl_checkpoint_redo.$size);
    XLogInsert(RM_XLOG_ID, XLOG_CHECKPOINT_REDO);
    // XLogInsertRecord will have updated XLogCtl->Insert.RedoRecPtr in
    // shared memory and RedoRecPtr in backend-local memory, but we need
    // to copy that into the record that will be inserted when the
    // checkpoint is complete.
    checkPoint.redo = RedoRecPtr;
  }
  // Update the info_lck-protected copy of RedoRecPtr as well
  spinOn(XLogCtl.$m, XLogCtl.$o + 448);
  XLogCtl.RedoRecPtr_ = checkPoint.redo;
  spinOff(XLogCtl.$m, XLogCtl.$o + 448);
  // If enabled, log checkpoint start.  We postpone this until now so as not
  // to log anything if we decided to skip the checkpoint.
  if (log_checkpoints) {
    LogCheckpointStart(flags, false);
  }
  if (testing) {
    InjectionPointCached($("create-checkpoint-run"), null);
  }
  // Update the process title
  update_checkpoint_display(flags, false, false);
  // Get the other info we need for the checkpoint record.
  //
  // We don't need to save oldestClogXid in the checkpoint, it only matters
  // for the short period in which clog is being truncated, and if we crash
  // during that we'll redo the clog truncation and fix up oldestClogXid
  // there.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 3).lock, LW_SHARED);
  setPlain(checkPoint.nextXid, TransamVariables.nextXid, 8);
  checkPoint.oldestXid = TransamVariables.oldestXid;
  checkPoint.oldestXidDB = TransamVariables.oldestXidDB;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 3).lock);
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 39).lock, LW_SHARED);
  checkPoint.oldestCommitTsXid = TransamVariables.oldestCommitTsXid;
  checkPoint.newestCommitTsXid = TransamVariables.newestCommitTsXid;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 39).lock);
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 2).lock, LW_SHARED);
  checkPoint.nextOid = TransamVariables.nextOid;
  if (!shutdown) {
    checkPoint.nextOid = (checkPoint.nextOid + TransamVariables.oidCount) >>> 0;
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 2).lock);
  checkPoint.logicalDecodingEnabled = IsLogicalDecodingEnabled();
  MultiXactGetCheckptMulti(shutdown, refAt(checkPoint, 44, "u32"), refAt(checkPoint, 48, "un64"), refAt(checkPoint, 64, "u32"), refAt(checkPoint, 68, "u32"));
  // Having constructed the checkpoint record, ensure all shmem disk buffers
  // and commit-log buffers are flushed to disk.
  //
  // This I/O could fail for various reasons.  If so, we will fail to
  // complete the checkpoint, but there is no reason to force a system
  // panic. Accordingly, exit critical section while doing it.
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  // In some cases there are groups of actions that must all occur on one
  // side or the other of a checkpoint record. Before flushing the
  // checkpoint record we must explicitly wait for any backend currently
  // performing those groups of actions.
  //
  // One example is end of transaction, so we must wait for any transactions
  // that are currently in commit critical sections.  If an xact inserted
  // its commit record into XLOG just before the REDO point, then a crash
  // restart from the REDO point would not replay that record, which means
  // that our flushing had better include the xact's update of pg_xact.  So
  // we wait till he's out of his commit critical section before proceeding.
  // See notes in RecordTransactionCommit().
  //
  // Because we've already released the insertion locks, this test is a bit
  // fuzzy: it is possible that we will wait for xacts we didn't really need
  // to wait for.  But the delay should be short and it seems better to make
  // checkpoint take a bit longer than to hold off insertions longer than
  // necessary. (In fact, the whole reason we have this issue is that xact.c
  // does commit record XLOG insertion and clog update as two separate steps
  // protected by different locks, but again that seems best on grounds of
  // minimizing lock contention.)
  //
  // A transaction that has not yet set delayChkptFlags when we look cannot
  // be at risk, since it has not inserted its commit record yet; and one
  // that's already cleared it is not at risk either, since it's done fixing
  // clog and we will correctly flush the update below.  So we cannot miss
  // any xacts we need to wait for.
  vxids = GetVirtualXIDsDelayingChkpt(nvxids, DELAY_CHKPT_START);
  if (nvxids[0] > 0) {
    do {
      // Keep absorbing fsync requests while we wait. There could even
      // be a deadlock if we don't, if the process that prevents the
      // checkpoint is trying to add a request to the queue.
      AbsorbSyncRequests();
      pgstat_report_wait_start(WAIT_EVENT_CHECKPOINT_DELAY_START);
      pg_usleep(10000); // wait for 10 msec
      pgstat_report_wait_end();
    } while (HaveVirtualXIDsDelayingChkpt(vxids, nvxids[0], DELAY_CHKPT_START));
  }
  pfree(vxids);
  CheckPointGuts(checkPoint.redo, flags);
  vxids = GetVirtualXIDsDelayingChkpt(nvxids, DELAY_CHKPT_COMPLETE);
  if (nvxids[0] > 0) {
    do {
      AbsorbSyncRequests();
      pgstat_report_wait_start(WAIT_EVENT_CHECKPOINT_DELAY_COMPLETE);
      pg_usleep(10000); // wait for 10 msec
      pgstat_report_wait_end();
    } while (HaveVirtualXIDsDelayingChkpt(vxids, nvxids[0], DELAY_CHKPT_COMPLETE));
  }
  pfree(vxids);
  // Take a snapshot of running transactions and write this to WAL. This
  // allows us to reconstruct the state of running transactions during
  // archive recovery, if required. Skip, if this info disabled.
  //
  // If we are shutting down, or Startup process is completing crash
  // recovery we don't need to write running xact data.
  if (!shutdown && wal_level >= WAL_LEVEL_REPLICA) {
    LogStandbySnapshot();
  }
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  // Now insert the checkpoint record into XLOG.
  XLogBeginInsert();
  XLogRegisterData(checkPoint, CheckPoint.$size);
  recptr = XLogInsert(RM_XLOG_ID, (shutdown ? XLOG_CHECKPOINT_SHUTDOWN : XLOG_CHECKPOINT_ONLINE) & 0xff);
  XLogFlush(recptr);
  // We mustn't write any new WAL after a shutdown checkpoint, or it will be
  // overwritten at next startup.  No-one should even try, this just allows
  // sanity-checking.  In the case of an end-of-recovery checkpoint, we want
  // to just temporarily disable writing until the system has exited
  // recovery.
  if (shutdown) {
    if (flags & CHECKPOINT_END_OF_RECOVERY) {
      LocalXLogInsertAllowed = oldXLogAllowed;
    } else {
      LocalXLogInsertAllowed = 0; // never again write WAL
    }
  }
  // We now have ProcLastRecPtr = start of actual checkpoint record, recptr
  // = end of actual checkpoint record.
  if (shutdown && checkPoint.redo !== ProcLastRecPtr) {
    throw ereport(24, $c, 7413, 'CreateCheckPoint')(errmsg("concurrent write-ahead log activity while database system is shutting down"));
  }
  // Remember the prior checkpoint's redo ptr for
  // UpdateCheckPointDistanceEstimate()
  PriorRedoPtr = ControlFile.$m.getUn64(ControlFile.$o + 40 /* checkPointCopy.redo */);
  // Update the control file.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 9).lock, LW_EXCLUSIVE);
  if (shutdown) {
    ControlFile.state = DB_SHUTDOWNED;
  }
  ControlFile.checkPoint = ProcLastRecPtr;
  setPlain(ControlFile.checkPointCopy, checkPoint, 96);
  // crash recovery should always recover to the end of WAL
  ControlFile.minRecoveryPoint = InvalidXLogRecPtr;
  ControlFile.minRecoveryPointTLI = 0;
  // Persist unloggedLSN value. It's reset on crash recovery, so this goes
  // unused on non-shutdown checkpoints, but seems useful to store it always
  // for debugging purposes.
  ControlFile.unloggedLSN = Number(pg_atomic_read_membarrier_u64(XLogCtl.unloggedLSN));
  UpdateControlFile();
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 9).lock);
  // We are now done with critical updates; no need for system panic if we
  // have trouble while fooling with old log segments.
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  // WAL summaries end when the next XLOG_CHECKPOINT_REDO or
  // XLOG_CHECKPOINT_SHUTDOWN record is reached. This is the first point
  // where (a) we're not inside of a critical section and (b) we can be
  // certain that the relevant record has been flushed to disk, which must
  // happen before it can be summarized.
  //
  // If this is a shutdown checkpoint, then this happens reasonably
  // promptly: we've only just inserted and flushed the
  // XLOG_CHECKPOINT_SHUTDOWN record. If this is not a shutdown checkpoint,
  // then this might not be very prompt at all: the XLOG_CHECKPOINT_REDO
  // record was written before we began flushing data to disk, and that
  // could be many minutes ago at this point. However, we don't XLogFlush()
  // after inserting that record, so we're not guaranteed that it's on disk
  // until after the above call that flushes the XLOG_CHECKPOINT_ONLINE
  // record.
  WakeupWalSummarizer();
  // Let smgr do post-checkpoint cleanup (eg, deleting old files).
  SyncPostCheckpoint();
  // Update the average distance between checkpoints if the prior checkpoint
  // exists.
  if (PriorRedoPtr !== 0) {
    UpdateCheckPointDistanceEstimate(BigInt(RedoRecPtr - PriorRedoPtr));
  }
  if (testing) {
    InjectionPointRun($("checkpoint-before-old-wal-removal"), null);
  }
  // Delete old log files, those no longer needed for last checkpoint to
  // prevent the disk holding the xlog from growing full.
  _logSegNo[0] = Math.trunc(RedoRecPtr / wal_segment_size);
  KeepLogSeg(recptr, _logSegNo);
  if (InvalidateObsoleteReplicationSlots(RS_INVAL_WAL_REMOVED | RS_INVAL_IDLE_TIMEOUT, _logSegNo[0], InvalidOid, InvalidTransactionId)) {
    // Some slots have been invalidated; recalculate the old-segment
    // horizon, starting again from RedoRecPtr.
    _logSegNo[0] = Math.trunc(RedoRecPtr / wal_segment_size);
    KeepLogSeg(recptr, _logSegNo);
  }
  _logSegNo[0]--;
  RemoveOldXlogFiles(_logSegNo[0], RedoRecPtr, recptr, checkPoint.ThisTimeLineID);
  // Make more log segments if needed.  (Do this after recycling old log
  // segments, since that may supply some of the needed files.)
  if (!shutdown) {
    PreallocXlogFiles(recptr, checkPoint.ThisTimeLineID);
  }
  // Truncate pg_subtrans if possible.  We can throw away all data before
  // the oldest XMIN of any running transaction.  No future transaction will
  // attempt to reference any pg_subtrans entry older than that (see Asserts
  // in subtrans.c).  During recovery, though, we mustn't do this because
  // StartupSUBTRANS hasn't been called yet.
  if (!RecoveryInProgress()) {
    TruncateSUBTRANS(GetOldestTransactionIdConsideredRunning());
  }
  // Real work is done; log and update stats.
  LogCheckpointEnd(false, flags);
  // Reset the process title
  update_checkpoint_display(flags, false, true);
  return true;
}

/**
 * Mark the end of recovery in WAL though without running a full checkpoint.
 * We can expect that a restartpoint is likely to be in progress as we
 * do this, though we are unwilling to wait for it to complete.
 *
 * CreateRestartPoint() allows for the case where recovery may end before
 * the restartpoint completes so there is no concern of concurrent behaviour.
 */
export function CreateEndOfRecoveryRecord(): void {
  let recptr: XLogRecPtr = 0;
  // sanity check
  if (!RecoveryInProgress()) {
    throw elog(21, $c, 7552, 'CreateEndOfRecoveryRecord')("can only be used to end recovery");
  }
  const xlrec = xl_end_of_recovery.alloc();
  xlrec.end_time = GetCurrentTimestamp();
  xlrec.wal_level = wal_level;
  WALInsertLockAcquireExclusive();
  xlrec.ThisTimeLineID = XLogCtl.InsertTimeLineID;
  xlrec.PrevTimeLineID = XLogCtl.PrevTimeLineID;
  WALInsertLockRelease();
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  XLogBeginInsert();
  XLogRegisterData(xlrec, xl_end_of_recovery.$size);
  recptr = XLogInsert(RM_XLOG_ID, XLOG_END_OF_RECOVERY);
  XLogFlush(recptr);
  // Update the control file so that crash recovery can follow the timeline
  // changes to this point.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 9).lock, LW_EXCLUSIVE);
  ControlFile.minRecoveryPoint = recptr;
  ControlFile.minRecoveryPointTLI = xlrec.ThisTimeLineID;
  UpdateControlFile();
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 9).lock);
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
}

/**
 * Write an OVERWRITE_CONTRECORD message.
 *
 * When on WAL replay we expect a continuation record at the start of a page
 * that is not there, recovery ends and WAL writing resumes at that point.
 * But it's wrong to resume writing new WAL back at the start of the record
 * that was broken, because downstream consumers of that WAL (physical
 * replicas) are not prepared to "rewind".  So the first action after
 * finishing replay of all valid WAL must be to write a record of this type
 * at the point where the contrecord was missing; to support xlogreader
 * detecting the special case, XLP_FIRST_IS_OVERWRITE_CONTRECORD is also added
 * to the page header where the record occurs.  xlogreader has an ad-hoc
 * mechanism to report metadata about the broken record, which is what we
 * use here.
 *
 * At replay time, XLP_FIRST_IS_OVERWRITE_CONTRECORD instructs xlogreader to
 * skip the record it was reading, and pass back the LSN of the skipped
 * record, so that its caller can verify (on "replay" of that record) that the
 * XLOG_OVERWRITE_CONTRECORD matches what was effectively overwritten.
 *
 * 'aborted_lsn' is the beginning position of the record that was incomplete.
 * It is included in the WAL record.  'pagePtr' and 'newTLI' point to the
 * beginning of the XLOG page where the record is to be inserted.  They must
 * match the current WAL insert position, they're passed here just so that we
 * can verify that.
 */
export function CreateOverwriteContrecordRecord(aborted_lsn: XLogRecPtr, pagePtr: XLogRecPtr, newTLI: TimeLineID): XLogRecPtr {
  let recptr: XLogRecPtr = 0;
  let pagehdr: XLogPageHeaderData = null;
  let startPos: XLogRecPtr = 0;
  // sanity checks
  if (!RecoveryInProgress()) {
    throw elog(21, $c, 7620, 'CreateOverwriteContrecordRecord')("can only be used at end of recovery");
  }
  if (pagePtr % XLOG_BLCKSZ !== 0) {
    throw elog(21, $c, 7622, 'CreateOverwriteContrecordRecord')("invalid position for missing continuation record %X/%08X", shr64(pagePtr, 32) >>> 0, pagePtr >>> 0);
  }
  // The current WAL insert position should be right after the page header
  startPos = pagePtr;
  if (and64(startPos, wal_segment_size - 1) === 0) {
    startPos += 40;
  } else {
    startPos += 24;
  }
  recptr = GetXLogInsertRecPtr();
  if (recptr !== startPos) {
    throw elog(21, $c, 7633, 'CreateOverwriteContrecordRecord')("invalid WAL insert position %X/%08X for OVERWRITE_CONTRECORD", shr64(recptr, 32) >>> 0, recptr >>> 0);
  }
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  // Initialize the XLOG page header (by GetXLogBuffer), and set the
  // XLP_FIRST_IS_OVERWRITE_CONTRECORD flag.
  //
  // No other backend is allowed to write WAL yet, so acquiring the WAL
  // insertion lock is just pro forma.
  WALInsertLockAcquire();
  pagehdr = XLogPageHeaderData.of(GetXLogBuffer(pagePtr, newTLI));
  pagehdr.xlp_info |= XLP_FIRST_IS_OVERWRITE_CONTRECORD;
  WALInsertLockRelease();
  // Insert the XLOG_OVERWRITE_CONTRECORD record as the first record on the
  // page.  We know it becomes the first record, because no other backend is
  // allowed to write WAL yet.
  XLogBeginInsert();
  const xlrec = xl_overwrite_contrecord.alloc();
  xlrec.overwritten_lsn = aborted_lsn;
  xlrec.overwrite_time = GetCurrentTimestamp();
  XLogRegisterData(xlrec, xl_overwrite_contrecord.$size);
  recptr = XLogInsert(RM_XLOG_ID, XLOG_OVERWRITE_CONTRECORD);
  // check that the record was inserted to the right place
  if (ProcLastRecPtr !== startPos) {
    throw elog(21, $c, 7663, 'CreateOverwriteContrecordRecord')("OVERWRITE_CONTRECORD was inserted to unexpected position %X/%08X", shr64(ProcLastRecPtr, 32) >>> 0, ProcLastRecPtr >>> 0);
  }
  XLogFlush(recptr);
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  return recptr;
}

/**
 * Flush all data in shared memory to disk, and fsync
 *
 * This is the common code shared between regular checkpoints and
 * recovery restartpoints.
 */
export function CheckPointGuts(checkPointRedo: XLogRecPtr, flags: number): void {
  CheckPointRelationMap();
  CheckPointReplicationSlots((flags & CHECKPOINT_IS_SHUTDOWN) !== 0);
  CheckPointSnapBuild();
  CheckPointLogicalRewriteHeap();
  CheckPointReplicationOrigin();
  // Write out all dirty data in SLRUs and the main buffer pool
  CheckpointStats.ckpt_write_t = GetCurrentTimestamp();
  CheckPointCLOG();
  CheckPointCommitTs();
  CheckPointSUBTRANS();
  CheckPointMultiXact();
  CheckPointPredicate();
  CheckPointBuffers(flags);
  // Perform all queued up fsyncs
  CheckpointStats.ckpt_sync_t = GetCurrentTimestamp();
  ProcessSyncRequests();
  CheckpointStats.ckpt_sync_end_t = GetCurrentTimestamp();
  // We deliberately delay 2PC checkpointing as long as possible
  CheckPointTwoPhase(checkPointRedo);
}

/**
 * Save a checkpoint for recovery restart if appropriate
 *
 * This function is called each time a checkpoint record is read from XLOG.
 * It must determine whether the checkpoint represents a safe restartpoint or
 * not.  If so, the checkpoint record is stashed in shared memory so that
 * CreateRestartPoint can consult it.  (Note that the latter function is
 * executed by the checkpointer, while this one will be executed by the
 * startup process.)
 */
export function RecoveryRestartPoint(checkPoint: CheckPoint, record: XLogReaderState): void {
  // Also refrain from creating a restartpoint if we have seen any
  // references to non-existent pages. Restarting recovery from the
  // restartpoint would not see the references, so we would lose the
  // cross-check that the pages belonged to a relation that was dropped
  // later.
  if (XLogHaveInvalidPages()) {
    elog(13, $c, 7731, 'RecoveryRestartPoint')?.("could not record restart point at %X/%08X because there are unresolved references to invalid pages", shr64(checkPoint.redo, 32) >>> 0, checkPoint.redo >>> 0);
    return;
  }
  // Copy the checkpoint record to shared memory, so that checkpointer can
  // work out the next time it wants to perform a restartpoint.
  spinOn(XLogCtl.$m, XLogCtl.$o + 448);
  XLogCtl.lastCheckPointRecPtr = record.ReadRecPtr;
  XLogCtl.lastCheckPointEndPtr = record.EndRecPtr;
  setPlain(XLogCtl.lastCheckPoint, checkPoint, 96);
  spinOff(XLogCtl.$m, XLogCtl.$o + 448);
}

/**
 * Establish a restartpoint if possible.
 *
 * This is similar to CreateCheckPoint, but is used during WAL recovery
 * to establish a point from which recovery can roll forward without
 * replaying the entire recovery log.
 *
 * Returns true if a new restartpoint was established. We can only establish
 * a restartpoint if we have replayed a safe checkpoint record since last
 * restartpoint.
 */
export function CreateRestartPoint(flags: number): boolean {
  let lastCheckPointRecPtr: XLogRecPtr = 0;
  let lastCheckPointEndPtr: XLogRecPtr = 0;
  let PriorRedoPtr: XLogRecPtr = 0;
  let receivePtr: XLogRecPtr = 0;
  let replayPtr: XLogRecPtr = 0;
  const replayTLI = [0];
  let endptr: XLogRecPtr = 0;
  const _logSegNo = [0];
  let xtime: TimestampTz = 0n;
  // Concurrent checkpoint/restartpoint cannot happen
  // Get a local copy of the last safe checkpoint record.
  spinOn(XLogCtl.$m, XLogCtl.$o + 448);
  lastCheckPointRecPtr = XLogCtl.lastCheckPointRecPtr;
  lastCheckPointEndPtr = XLogCtl.lastCheckPointEndPtr;
  let lastCheckPoint = CheckPoint.alloc();
  setPlain(lastCheckPoint, XLogCtl.lastCheckPoint, 96);
  spinOff(XLogCtl.$m, XLogCtl.$o + 448);
  // Check that we're still in recovery mode. It's ok if we exit recovery
  // mode after this check, the restart point is valid anyway.
  if (!RecoveryInProgress()) {
    ereport(13, $c, 7789, 'CreateRestartPoint')?.(errmsg_internal("skipping restartpoint, recovery has already ended"));
    return false;
  }
  // If the last checkpoint record we've replayed is already our last
  // restartpoint, we can't perform a new restart point. We still update
  // minRecoveryPoint in that case, so that if this is a shutdown restart
  // point, we won't start up earlier than before. That's not strictly
  // necessary, but when hot standby is enabled, it would be rather weird if
  // the database opened up for read-only connections at a point-in-time
  // before the last shutdown. Such time travel is still possible in case of
  // immediate shutdown, though.
  //
  // We don't explicitly advance minRecoveryPoint when we do create a
  // restartpoint. It's assumed that flushing the buffers will do that as a
  // side-effect.
  if (lastCheckPointRecPtr === 0 || lastCheckPoint.redo <= ControlFile.$m.getUn64(ControlFile.$o + 40 /* checkPointCopy.redo */)) {
    ereport(13, $c, 7811, 'CreateRestartPoint')?.(errmsg_internal("skipping restartpoint, already performed at %X/%08X", shr64(lastCheckPoint.redo, 32) >>> 0, lastCheckPoint.redo >>> 0));
    UpdateMinRecoveryPoint(InvalidXLogRecPtr, true);
    if (flags & CHECKPOINT_IS_SHUTDOWN) {
      LWLockAcquire(LWLockPadded.at(MainLWLockArray, 9).lock, LW_EXCLUSIVE);
      ControlFile.state = DB_SHUTDOWNED_IN_RECOVERY;
      UpdateControlFile();
      LWLockRelease(LWLockPadded.at(MainLWLockArray, 9).lock);
    }
    return false;
  }
  // Update the shared RedoRecPtr so that the startup process can calculate
  // the number of segments replayed since last restartpoint, and request a
  // restartpoint if it exceeds CheckPointSegments.
  //
  // Like in CreateCheckPoint(), hold off insertions to update it, although
  // during recovery this is just pro forma, because no WAL insertions are
  // happening.
  WALInsertLockAcquireExclusive();
  RedoRecPtr = XLogCtl.$m.setUn64(XLogCtl.$o + 152 /* Insert.RedoRecPtr */, lastCheckPoint.redo);
  WALInsertLockRelease();
  // Also update the info_lck-protected copy
  spinOn(XLogCtl.$m, XLogCtl.$o + 448);
  XLogCtl.RedoRecPtr_ = lastCheckPoint.redo;
  spinOff(XLogCtl.$m, XLogCtl.$o + 448);
  // Prepare to accumulate statistics.
  //
  // Note: because it is possible for log_checkpoints to change while a
  // checkpoint proceeds, we always accumulate stats, even if
  // log_checkpoints is currently off.
  CheckpointStats.$zero();
  CheckpointStats.ckpt_start_t = GetCurrentTimestamp();
  if (log_checkpoints) {
    LogCheckpointStart(flags, true);
  }
  // Update the process title
  update_checkpoint_display(flags, true, false);
  CheckPointGuts(lastCheckPoint.redo, flags);
  // This location needs to be after CheckPointGuts() to ensure that some
  // work has already happened during this checkpoint.
  if (testing) {
    InjectionPointRun($("create-restart-point"), null);
  }
  // Remember the prior checkpoint's redo ptr for
  // UpdateCheckPointDistanceEstimate()
  PriorRedoPtr = ControlFile.$m.getUn64(ControlFile.$o + 40 /* checkPointCopy.redo */);
  // Update pg_control, using current time.  Check that it still shows an
  // older checkpoint, else do nothing; this is a quick hack to make sure
  // nothing really bad happens if somehow we get here after the
  // end-of-recovery checkpoint.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 9).lock, LW_EXCLUSIVE);
  if (ControlFile.$m.getUn64(ControlFile.$o + 40 /* checkPointCopy.redo */) < lastCheckPoint.redo) {
    // Update the checkpoint information.  We do this even if the cluster
    // does not show DB_IN_ARCHIVE_RECOVERY to match with the set of WAL
    // segments recycled below.
    ControlFile.checkPoint = lastCheckPointRecPtr;
    setPlain(ControlFile.checkPointCopy, lastCheckPoint, 96);
    // Ensure minRecoveryPoint is past the checkpoint record and update it
    // if the control file still shows DB_IN_ARCHIVE_RECOVERY.  Normally,
    // this will have happened already while writing out dirty buffers,
    // but not necessarily - e.g. because no buffers were dirtied.  We do
    // this because a backup performed in recovery uses minRecoveryPoint
    // to determine which WAL files must be included in the backup, and
    // the file (or files) containing the checkpoint record must be
    // included, at a minimum.  Note that for an ordinary restart of
    // recovery there's no value in having the minimum recovery point any
    // earlier than this anyway, because redo will begin just after the
    // checkpoint record.
    if (ControlFile.state === DB_IN_ARCHIVE_RECOVERY) {
      if (ControlFile.minRecoveryPoint < lastCheckPointEndPtr) {
        ControlFile.minRecoveryPoint = lastCheckPointEndPtr;
        ControlFile.minRecoveryPointTLI = lastCheckPoint.ThisTimeLineID;
        // update local copy
        LocalMinRecoveryPoint = ControlFile.minRecoveryPoint;
      }
      if (flags & CHECKPOINT_IS_SHUTDOWN) {
        ControlFile.state = DB_SHUTDOWNED_IN_RECOVERY;
      }
    }
    UpdateControlFile();
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 9).lock);
  // Update the average distance between checkpoints/restartpoints if the
  // prior checkpoint exists.
  if (PriorRedoPtr !== 0) {
    UpdateCheckPointDistanceEstimate(BigInt(RedoRecPtr - PriorRedoPtr));
  }
  // Delete old log files, those no longer needed for last restartpoint to
  // prevent the disk holding the xlog from growing full.
  _logSegNo[0] = Math.trunc(RedoRecPtr / wal_segment_size);
  // Retreat _logSegNo using the current end of xlog replayed or received,
  // whichever is later.
  receivePtr = GetWalRcvFlushRecPtr(null, null);
  replayPtr = GetXLogReplayRecPtr(replayTLI);
  endptr = receivePtr < replayPtr ? replayPtr : receivePtr;
  KeepLogSeg(endptr, _logSegNo);
  if (testing) {
    InjectionPointRun($("restartpoint-before-slot-invalidation"), null);
  }
  if (InvalidateObsoleteReplicationSlots(RS_INVAL_WAL_REMOVED | RS_INVAL_IDLE_TIMEOUT, _logSegNo[0], InvalidOid, InvalidTransactionId)) {
    // Some slots have been invalidated; recalculate the old-segment
    // horizon, starting again from RedoRecPtr.
    _logSegNo[0] = Math.trunc(RedoRecPtr / wal_segment_size);
    KeepLogSeg(endptr, _logSegNo);
  }
  _logSegNo[0]--;
  // Try to recycle segments on a useful timeline. If we've been promoted
  // since the beginning of this restartpoint, use the new timeline chosen
  // at end of recovery.  If we're still in recovery, use the timeline we're
  // currently replaying.
  //
  // There is no guarantee that the WAL segments will be useful on the
  // current timeline; if recovery proceeds to a new timeline right after
  // this, the pre-allocated WAL segments on this timeline will not be used,
  // and will go wasted until recycled on the next restartpoint. We'll live
  // with that.
  if (!RecoveryInProgress()) {
    replayTLI[0] = XLogCtl.InsertTimeLineID;
  }
  RemoveOldXlogFiles(_logSegNo[0], RedoRecPtr, endptr, replayTLI[0]);
  // Make more log segments if needed.  (Do this after recycling old log
  // segments, since that may supply some of the needed files.)
  PreallocXlogFiles(endptr, replayTLI[0]);
  // Truncate pg_subtrans if possible.  We can throw away all data before
  // the oldest XMIN of any running transaction.  No future transaction will
  // attempt to reference any pg_subtrans entry older than that (see Asserts
  // in subtrans.c).  During recovery, don't truncate pg_subtrans until hot
  // standby initialization has started it.
  if (RecoverySubtransInitialized()) {
    TruncateSUBTRANS(GetOldestTransactionIdConsideredRunning());
  }
  // Real work is done; log and update stats.
  LogCheckpointEnd(true, flags);
  // Reset the process title
  update_checkpoint_display(flags, true, true);
  xtime = GetLatestXTime();
  ereport(log_checkpoints ? 15 : 13, $c, 7998, 'CreateRestartPoint')?.(errmsg("recovery restart point at %X/%08X", shr64(lastCheckPoint.redo, 32) >>> 0, lastCheckPoint.redo >>> 0), xtime ? errdetail("Last completed transaction was at log time %s.", timestamptz_to_str(xtime)) : 0);
  // Finally, execute archive_cleanup_command, if any.
  if (archiveCleanupCommand !== null && strcmp(archiveCleanupCommand, $("")) !== 0) {
    ExecuteRecoveryCommand(archiveCleanupCommand, $("archive_cleanup_command"), false, WAIT_EVENT_ARCHIVE_CLEANUP_COMMAND);
  }
  return true;
}

/**
 * Report availability of WAL for the given target LSN
 *   (typically a slot's restart_lsn)
 *
 * Returns one of the following enum values:
 *
 * * WALAVAIL_RESERVED means targetLSN is available and it is in the range of
 *   max_wal_size.
 *
 * * WALAVAIL_EXTENDED means it is still available by preserving extra
 *   segments beyond max_wal_size. If max_slot_wal_keep_size is smaller
 *   than max_wal_size, this state is not returned.
 *
 * * WALAVAIL_UNRESERVED means it is being lost and the next checkpoint will
 *   remove reserved segments. The walsender using this slot may return to the
 *   above.
 *
 * * WALAVAIL_REMOVED means it has been removed. A replication stream on
 *   a slot with this LSN cannot continue.  (Any associated walsender
 *   processes should have been terminated already.)
 *
 * * WALAVAIL_INVALID_LSN means the slot hasn't been set to reserve WAL.
 */
export function GetWALAvailability(targetLSN: XLogRecPtr): WALAvailability {
  let currpos: XLogRecPtr = 0; // current write LSN
  let currSeg: XLogSegNo = 0; // segid of currpos
  let targetSeg: XLogSegNo = 0; // segid of targetLSN
  let oldestSeg: XLogSegNo = 0; // actual oldest segid
  let oldestSegMaxWalSize: XLogSegNo = 0; // oldest segid kept by max_wal_size
  const oldestSlotSeg = [0]; // oldest segid kept by slot
  let keepSegs: bigint = 0n;
  // slot does not reserve WAL. Either deactivated, or has never been active
  if (targetLSN === 0) {
    return WALAVAIL_INVALID_LSN;
  }
  // Calculate the oldest segment currently reserved by all slots,
  // considering wal_keep_size and max_slot_wal_keep_size.  Initialize
  // oldestSlotSeg to the current segment.
  currpos = GetXLogWriteRecPtr();
  oldestSlotSeg[0] = Math.trunc(currpos / wal_segment_size);
  KeepLogSeg(currpos, oldestSlotSeg);
  // Find the oldest extant segment file. We get 1 until checkpoint removes
  // the first WAL segment file since startup, which causes the status being
  // wrong under certain abnormal conditions but that doesn't actually harm.
  oldestSeg = XLogGetLastRemovedSegno() + 1;
  // calculate oldest segment by max_wal_size
  currSeg = Math.trunc(currpos / wal_segment_size);
  keepSegs = BigInt.asUintN(64, BigInt(Math.trunc(max_wal_size_mb / Math.trunc(wal_segment_size / 1048576)) + 1));
  if (BigInt(currSeg) > keepSegs) {
    oldestSegMaxWalSize = Number(BigInt.asUintN(64, BigInt(currSeg) - keepSegs));
  } else {
    oldestSegMaxWalSize = 1;
  }
  // the segment we care about
  targetSeg = Math.trunc(targetLSN / wal_segment_size);
  // No point in returning reserved or extended status values if the
  // targetSeg is known to be lost.
  if (targetSeg >= oldestSlotSeg[0]) {
    // show "reserved" when targetSeg is within max_wal_size
    if (targetSeg >= oldestSegMaxWalSize) {
      return WALAVAIL_RESERVED;
    }
    // being retained by slots exceeding max_wal_size
    return WALAVAIL_EXTENDED;
  }
  // WAL segments are no longer retained but haven't been removed yet
  if (targetSeg >= oldestSeg) {
    return WALAVAIL_UNRESERVED;
  }
  // Definitely lost
  return WALAVAIL_REMOVED;
}

/**
 * Retreat *logSegNo to the last segment that we need to retain because of
 * either wal_keep_size or replication slots.
 *
 * This is calculated by subtracting wal_keep_size from the given xlog
 * location, recptr and by making sure that that result is below the
 * requirement of replication slots.  For the latter criterion we do consider
 * the effects of max_slot_wal_keep_size: reserve at most that much space back
 * from recptr.
 *
 * Note about replication slots: if this function calculates a value
 * that's further ahead than what slots need reserved, then affected
 * slots need to be invalidated and this function invoked again.
 * XXX it might be a good idea to rewrite this function so that
 * invalidation is optionally done here, instead.
 */
export function KeepLogSeg(recptr: XLogRecPtr, logSegNo: Arr<XLogSegNo>): void {
  let currSegNo: XLogSegNo = 0;
  let segno: XLogSegNo = 0;
  let keep: XLogRecPtr = 0;
  currSegNo = Math.trunc(recptr / wal_segment_size);
  segno = currSegNo;
  // Calculate how many segments are kept by slots.
  keep = XLogGetReplicationSlotMinimumLSN();
  if (keep !== 0 && keep < recptr) {
    segno = Math.trunc(keep / wal_segment_size);
    // Account for max_slot_wal_keep_size to avoid keeping more than
    // configured.  However, don't do that during a binary upgrade: if
    // slots were to be invalidated because of this, it would not be
    // possible to preserve logical ones during the upgrade.
    if (max_slot_wal_keep_size_mb >= 0 && !IsBinaryUpgrade) {
      let slot_keep_segs: bigint = 0n;
      slot_keep_segs = BigInt.asUintN(64, BigInt(Math.trunc(max_slot_wal_keep_size_mb / Math.trunc(wal_segment_size / 1048576))));
      if (BigInt(currSegNo - segno) > slot_keep_segs) {
        segno = Number(BigInt.asUintN(64, BigInt(currSegNo) - slot_keep_segs));
      }
    }
  }
  // If WAL summarization is in use, don't remove WAL that has yet to be
  // summarized.
  keep = GetOldestUnsummarizedLSN(null, null);
  if (keep !== 0) {
    let unsummarized_segno: XLogSegNo = 0;
    unsummarized_segno = Math.trunc(keep / wal_segment_size);
    if (unsummarized_segno < segno) {
      segno = unsummarized_segno;
    }
  }
  // but, keep at least wal_keep_size if that's set
  if (wal_keep_size_mb > 0) {
    let keep_segs: bigint = 0n;
    keep_segs = BigInt.asUintN(64, BigInt(Math.trunc(wal_keep_size_mb / Math.trunc(wal_segment_size / 1048576))));
    if (BigInt(currSegNo - segno) < keep_segs) {
      // avoid underflow, don't go below 1
      if (BigInt(currSegNo) <= keep_segs) {
        segno = 1;
      } else {
        segno = Number(BigInt.asUintN(64, BigInt(currSegNo) - keep_segs));
      }
    }
  }
  // don't delete WAL segments newer than the calculated segment
  if (segno < logSegNo[0]) {
    logSegNo[0] = segno;
  }
}

/** Write a NEXTOID log record */
export function XLogPutNextOid(nextOid_in: Oid): void {
  const nextOid = scalarBox("u32", nextOid_in);
  XLogBeginInsert();
  XLogRegisterData(typed(nextOid, "u32"), 4);
  XLogInsert(RM_XLOG_ID, XLOG_NEXTOID);
  // We need not flush the NEXTOID record immediately, because any of the
  // just-allocated OIDs could only reach disk as part of a tuple insert or
  // update that would have its own XLOG record that must follow the NEXTOID
  // record.  Therefore, the standard buffer LSN interlock applied to those
  // records will ensure no such OID reaches disk before the NEXTOID record
  // does.
  //
  // Note, however, that the above statement only covers state "within" the
  // database.  When we use a generated OID as a file or directory name, we
  // are in a sense violating the basic WAL rule, because that filesystem
  // change may reach disk before the NEXTOID WAL record does.  The impact
  // of this is that if a database crash occurs immediately afterward, we
  // might after restart re-generate the same OID and find that it conflicts
  // with the leftover file or directory.  But since for safety's sake we
  // always loop until finding a nonconflicting filename, this poses no real
  // problem in practice. See pgsql-hackers discussion 27-Sep-2006.
}

/**
 * Write an XLOG SWITCH record.
 *
 * Here we just blindly issue an XLogInsert request for the record.
 * All the magic happens inside XLogInsert.
 *
 * The return value is either the end+1 address of the switch record,
 * or the end+1 address of the prior segment if we did not need to
 * write a switch record because we are already at segment start.
 */
export function RequestXLogSwitch(mark_unimportant: boolean): XLogRecPtr {
  let RecPtr: XLogRecPtr = 0;
  // XLOG SWITCH has no data
  XLogBeginInsert();
  if (mark_unimportant) {
    XLogSetRecordFlags(XLOG_MARK_UNIMPORTANT);
  }
  RecPtr = XLogInsert(RM_XLOG_ID, XLOG_SWITCH);
  return RecPtr;
}

/** Write a RESTORE POINT record */
export function XLogRestorePoint(rpName: Ptr): XLogRecPtr {
  let RecPtr: XLogRecPtr = 0;
  const xlrec = xl_restore_point.alloc();
  xlrec.rp_time = GetCurrentTimestamp();
  strlcpy(xlrec.rp_name, rpName, MAXFNAMELEN);
  XLogBeginInsert();
  XLogRegisterData(xlrec, xl_restore_point.$size);
  RecPtr = XLogInsert(RM_XLOG_ID, XLOG_RESTORE_POINT);
  ereport(15, $c, 8264, 'XLogRestorePoint')?.(errmsg("restore point \"%s\" created at %X/%08X", rpName, shr64(RecPtr, 32) >>> 0, RecPtr >>> 0));
  return RecPtr;
}

/**
 * Write an empty XLOG record to assign a distinct LSN.
 *
 * This is used by some index AMs when building indexes on permanent relations
 * with wal_level=minimal.  In that scenario, WAL-logging will start after
 * commit, but the index AM needs distinct LSNs to detect concurrent page
 * modifications.  When the current WAL insert position hasn't advanced since
 * the last call, we emit a dummy record to ensure we get a new, distinct LSN.
 */
export function XLogAssignLSN(): XLogRecPtr {
  const dummy = scalarBox("i32", 0);
  // Records other than XLOG_SWITCH must have content.  We use an integer 0
  // to satisfy this restriction.
  XLogBeginInsert();
  XLogSetRecordFlags(XLOG_MARK_UNIMPORTANT);
  XLogRegisterData(typed(dummy, "i32"), 4);
  return XLogInsert(RM_XLOG_ID, XLOG_ASSIGN_LSN);
}

/**
 * Check if any of the GUC parameters that are critical for hot standby
 * have changed, and update the value in pg_control file if necessary.
 */
export function XLogReportParameters(): void {
  if (wal_level !== ControlFile.wal_level || wal_log_hints !== ControlFile.wal_log_hints || MaxConnections !== ControlFile.MaxConnections || max_worker_processes !== ControlFile.max_worker_processes || max_wal_senders !== ControlFile.max_wal_senders || max_prepared_xacts !== ControlFile.max_prepared_xacts || max_locks_per_xact !== ControlFile.max_locks_per_xact || track_commit_timestamp !== ControlFile.track_commit_timestamp) {
    // The change in number of backend slots doesn't need to be WAL-logged
    // if archiving is not enabled, as you can't start archive recovery
    // with wal_level=minimal anyway. We don't really care about the
    // values in pg_control either if wal_level=minimal, but seems better
    // to keep them up-to-date to avoid confusion.
    if (wal_level !== ControlFile.wal_level || wal_level >= WAL_LEVEL_REPLICA) {
      let recptr: XLogRecPtr = 0;
      const xlrec = xl_parameter_change.alloc();
      xlrec.MaxConnections = MaxConnections;
      xlrec.max_worker_processes = max_worker_processes;
      xlrec.max_wal_senders = max_wal_senders;
      xlrec.max_prepared_xacts = max_prepared_xacts;
      xlrec.max_locks_per_xact = max_locks_per_xact;
      xlrec.wal_level = wal_level;
      xlrec.wal_log_hints = wal_log_hints;
      xlrec.track_commit_timestamp = track_commit_timestamp;
      XLogBeginInsert();
      XLogRegisterData(xlrec, xl_parameter_change.$size);
      recptr = XLogInsert(RM_XLOG_ID, XLOG_PARAMETER_CHANGE);
      XLogFlush(recptr);
    }
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 9).lock, LW_EXCLUSIVE);
    ControlFile.MaxConnections = MaxConnections;
    ControlFile.max_worker_processes = max_worker_processes;
    ControlFile.max_wal_senders = max_wal_senders;
    ControlFile.max_prepared_xacts = max_prepared_xacts;
    ControlFile.max_locks_per_xact = max_locks_per_xact;
    ControlFile.wal_level = wal_level;
    ControlFile.wal_log_hints = wal_log_hints;
    ControlFile.track_commit_timestamp = track_commit_timestamp;
    UpdateControlFile();
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 9).lock);
  }
}

/**
 * Update full_page_writes in shared memory, and write an
 * XLOG_FPW_CHANGE record if necessary.
 *
 * Note: this function assumes there is no other process running
 * concurrently that could update it.
 */
export function UpdateFullPageWrites(): void {
  const Insert: XLogCtlInsert = XLogCtl;
  let recoveryInProgress: boolean = false;
  // Do nothing if full_page_writes has not been changed.
  //
  // It's safe to check the shared full_page_writes without the lock,
  // because we assume that there is no concurrently running process which
  // can update it.
  if (fullPageWrites === Insert.fullPageWrites) {
    return;
  }
  // Perform this outside critical section so that the WAL insert
  // initialization done by RecoveryInProgress() doesn't trigger an
  // assertion failure.
  recoveryInProgress = RecoveryInProgress();
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  // It's always safe to take full page images, even when not strictly
  // required, but not the other round. So if we're setting full_page_writes
  // to true, first set it true and then write the WAL record. If we're
  // setting it to false, first write the WAL record and then set the global
  // flag.
  if (fullPageWrites) {
    WALInsertLockAcquireExclusive();
    Insert.fullPageWrites = true;
    WALInsertLockRelease();
  }
  // Write an XLOG_FPW_CHANGE record. This allows us to keep track of
  // full_page_writes during archive recovery, if required.
  if (wal_level >= WAL_LEVEL_REPLICA && !recoveryInProgress) {
    XLogBeginInsert();
    XLogRegisterData(globalRef(() => fullPageWrites, (v) => { fullPageWrites = v; }, "bool"), 1);
    XLogInsert(RM_XLOG_ID, XLOG_FPW_CHANGE);
  }
  if (!fullPageWrites) {
    WALInsertLockAcquireExclusive();
    Insert.fullPageWrites = false;
    WALInsertLockRelease();
  }
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
}

/**
 * XLOG resource manager's routines
 *
 * Definitions of info values are in include/catalog/pg_control.h, though
 * not all record types are related to control file updates.
 *
 * NOTE: Some XLOG record types that are directly related to WAL recovery
 * are handled in xlogrecovery_redo().
 */
export function xlog_redo(record: XLogReaderState): void {
  const info: number = (record.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  const lsn: XLogRecPtr = record.EndRecPtr;
  // In XLOG rmgr, backup blocks are only used by XLOG_FPI and
  // XLOG_FPI_FOR_HINT records.
  if (info === XLOG_NEXTOID) {
    const nextOid = scalarBox("u32", 0);
    // We used to try to take the maximum of TransamVariables->nextOid and
    // the recorded nextOid, but that fails if the OID counter wraps
    // around.  Since no OID allocation should be happening during replay
    // anyway, better to just believe the record exactly.  We still take
    // OidGenLock while setting the variable, just in case.
    nextOid[0] = peek(record.record.main_data, "u32");
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 2).lock, LW_EXCLUSIVE);
    TransamVariables.nextOid = nextOid[0];
    TransamVariables.oidCount = 0;
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 2).lock);
  } else if (info === XLOG_CHECKPOINT_SHUTDOWN) {
    const replayTLI = [0];
    const checkPoint = CheckPoint.alloc();
    memcpy(checkPoint, record.record.main_data, CheckPoint.$size);
    // In a SHUTDOWN checkpoint, believe the counters exactly
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 3).lock, LW_EXCLUSIVE);
    setPlain(TransamVariables.nextXid, checkPoint.nextXid, 8);
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 3).lock);
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 2).lock, LW_EXCLUSIVE);
    TransamVariables.nextOid = checkPoint.nextOid;
    TransamVariables.oidCount = 0;
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 2).lock);
    MultiXactSetNextMXact(checkPoint.nextMulti, checkPoint.nextMultiOffset);
    MultiXactAdvanceOldest(checkPoint.oldestMulti, checkPoint.oldestMultiDB);
    // No need to set oldestClogXid here as well; it'll be set when we
    // redo an xl_clog_truncate if it changed since initialization.
    SetTransactionIdLimit(checkPoint.oldestXid, checkPoint.oldestXidDB);
    // If we see a shutdown checkpoint while waiting for an end-of-backup
    // record, the backup was canceled and the end-of-backup record will
    // never arrive.
    if (ArchiveRecoveryRequested && ControlFile.backupStartPoint !== 0 && ControlFile.backupEndPoint === 0) {
      throw ereport(24, $c, 8495, 'xlog_redo')(errmsg("online backup was canceled, recovery cannot continue"));
    }
    // If we see a shutdown checkpoint, we know that nothing was running
    // on the primary at this point. So fake-up an empty running-xacts
    // record and use that here and now. Recover additional standby state
    // for prepared transactions.
    if (standbyState >= STANDBY_INITIALIZED) {
      const xids = [null] as Arr<Arr<TransactionId>>;
      const nxids = [0];
      let oldestActiveXID: TransactionId = 0;
      let latestCompletedXid: TransactionId = 0;
      oldestActiveXID = PrescanPreparedTransactions(xids, nxids);
      // Update pg_subtrans entries for any prepared transactions
      StandbyRecoverPreparedTransactions();
      const running = new RunningTransactionsData();
      // Construct a RunningTransactions snapshot representing a shut
      // down server, with only prepared transactions still alive. We're
      // never overflowed at this point because all subxids are listed
      // with their parent prepared transactions.
      running.xcnt = nxids[0];
      running.subxcnt = 0;
      running.subxid_status = SUBXIDS_IN_SUBTRANS;
      running.nextXid = Number(BigInt.asUintN(32, checkPoint.$m.getU64(checkPoint.$o + 32 /* nextXid.value */)));
      running.oldestRunningXid = oldestActiveXID;
      latestCompletedXid = Number(BigInt.asUintN(32, checkPoint.$m.getU64(checkPoint.$o + 32 /* nextXid.value */)));
      do {
        latestCompletedXid = (latestCompletedXid - 1) >>> 0;
      } while (latestCompletedXid < 3);
      running.latestCompletedXid = latestCompletedXid;
      running.xids = xids[0];
      ProcArrayApplyRecoveryInfo(running);
    }
    // ControlFile->checkPointCopy always tracks the latest ckpt XID
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 9).lock, LW_EXCLUSIVE);
    setPlain(ControlFile.checkPointCopy.nextXid, checkPoint.nextXid, 8);
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 9).lock);
    // We should've already switched to the new TLI before replaying this
    // record.
    GetCurrentReplayRecPtr(replayTLI);
    if (checkPoint.ThisTimeLineID !== replayTLI[0]) {
      throw ereport(24, $c, 8548, 'xlog_redo')(errmsg("unexpected timeline ID %u (should be %u) in shutdown checkpoint record", checkPoint.ThisTimeLineID, replayTLI[0]));
    }
    RecoveryRestartPoint(checkPoint, record);
    // After replaying a checkpoint record, free all smgr objects.
    // Otherwise we would never do so for dropped relations, as the
    // startup does not process shared invalidation messages or call
    // AtEOXact_SMgr().
    smgrdestroyall();
  } else if (info === XLOG_CHECKPOINT_ONLINE) {
    const replayTLI = [0];
    const checkPoint = CheckPoint.alloc();
    memcpy(checkPoint, record.record.main_data, CheckPoint.$size);
    // In an ONLINE checkpoint, treat the XID counter as a minimum
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 3).lock, LW_EXCLUSIVE);
    if (TransamVariables.$m.getU64(TransamVariables.$o + 8 /* nextXid.value */) < checkPoint.$m.getU64(checkPoint.$o + 32 /* nextXid.value */)) {
      setPlain(TransamVariables.nextXid, checkPoint.nextXid, 8);
    }
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 3).lock);
    // We ignore the nextOid counter in an ONLINE checkpoint, preferring
    // to track OID assignment through XLOG_NEXTOID records.  The nextOid
    // counter is from the start of the checkpoint and might well be stale
    // compared to later XLOG_NEXTOID records.  We could try to take the
    // maximum of the nextOid counter and our latest value, but since
    // there's no particular guarantee about the speed with which the OID
    // counter wraps around, that's a risky thing to do.  In any case,
    // users of the nextOid counter are required to avoid assignment of
    // duplicates, so that a somewhat out-of-date value should be safe.
    // Handle multixact
    MultiXactAdvanceNextMXact(checkPoint.nextMulti, checkPoint.nextMultiOffset);
    // NB: This may perform multixact truncation when replaying WAL
    // generated by an older primary.
    MultiXactAdvanceOldest(checkPoint.oldestMulti, checkPoint.oldestMultiDB);
    if (TransactionIdPrecedes(TransamVariables.oldestXid, checkPoint.oldestXid)) {
      SetTransactionIdLimit(checkPoint.oldestXid, checkPoint.oldestXidDB);
    }
    // ControlFile->checkPointCopy always tracks the latest ckpt XID
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 9).lock, LW_EXCLUSIVE);
    setPlain(ControlFile.checkPointCopy.nextXid, checkPoint.nextXid, 8);
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 9).lock);
    // TLI should not change in an on-line checkpoint
    GetCurrentReplayRecPtr(replayTLI);
    if (checkPoint.ThisTimeLineID !== replayTLI[0]) {
      throw ereport(24, $c, 8609, 'xlog_redo')(errmsg("unexpected timeline ID %u (should be %u) in online checkpoint record", checkPoint.ThisTimeLineID, replayTLI[0]));
    }
    RecoveryRestartPoint(checkPoint, record);
    // After replaying a checkpoint record, free all smgr objects.
    // Otherwise we would never do so for dropped relations, as the
    // startup does not process shared invalidation messages or call
    // AtEOXact_SMgr().
    smgrdestroyall();
  } else if (info === XLOG_OVERWRITE_CONTRECORD) {
    // nothing to do here, handled in xlogrecovery_redo()
  } else if (info === XLOG_END_OF_RECOVERY) {
    const replayTLI = [0];
    const xlrec = xl_end_of_recovery.alloc();
    memcpy(xlrec, record.record.main_data, xl_end_of_recovery.$size);
    // For Hot Standby, we could treat this like a Shutdown Checkpoint,
    // but this case is rarer and harder to test, so the benefit doesn't
    // outweigh the potential extra cost of maintenance.
    // We should've already switched to the new TLI before replaying this
    // record.
    GetCurrentReplayRecPtr(replayTLI);
    if (xlrec.ThisTimeLineID !== replayTLI[0]) {
      throw ereport(24, $c, 8646, 'xlog_redo')(errmsg("unexpected timeline ID %u (should be %u) in end-of-recovery record", xlrec.ThisTimeLineID, replayTLI[0]));
    }
  } else if (info === XLOG_NOOP) {
    // nothing to do here
  } else if (info === XLOG_SWITCH) {
    // nothing to do here
  } else if (info === XLOG_RESTORE_POINT) {
    // nothing to do here, handled in xlogrecovery.c
  } else if (info === XLOG_ASSIGN_LSN) {
    // nothing to do here, see XLogGetFakeLSN()
  } else if (info === XLOG_FPI || info === XLOG_FPI_FOR_HINT) {
    // XLOG_FPI records contain nothing else but one or more block
    // references. Every block reference must include a full-page image
    // even if full_page_writes was disabled when the record was generated
    // - otherwise there would be no point in this record.
    //
    // XLOG_FPI_FOR_HINT records are generated when a page needs to be
    // WAL-logged because of a hint bit update. They are only generated
    // when checksums and/or wal_log_hints are enabled. They may include
    // no full-page images if full_page_writes was disabled when they were
    // generated. In this case there is nothing to do here.
    //
    // No recovery conflicts are generated by these generic records - if a
    // resource manager needs to generate conflicts, it has to define a
    // separate WAL record type and redo routine.
    for (let block_id: number = 0; block_id <= record.record.max_block_id; block_id++) {
      const buffer = [0];
      if (!record.record.blocks[block_id].has_image) {
        if (info === XLOG_FPI) {
          throw elog(21, $c, 8691, 'xlog_redo')("XLOG_FPI record did not contain a full-page image");
        }
        continue;
      }
      if (XLogReadBufferForRedo(record, block_id, buffer) !== BLK_RESTORED) {
        throw elog(21, $c, 8696, 'xlog_redo')("unexpected XLogReadBufferForRedo result when restoring backup block");
      }
      UnlockReleaseBuffer(buffer[0]);
    }
  } else if (info === XLOG_BACKUP_END) {
    // nothing to do here, handled in xlogrecovery_redo()
  } else if (info === XLOG_PARAMETER_CHANGE) {
    const xlrec = xl_parameter_change.alloc();
    // Update our copy of the parameters in pg_control
    memcpy(xlrec, record.record.main_data, xl_parameter_change.$size);
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 9).lock, LW_EXCLUSIVE);
    ControlFile.MaxConnections = xlrec.MaxConnections;
    ControlFile.max_worker_processes = xlrec.max_worker_processes;
    ControlFile.max_wal_senders = xlrec.max_wal_senders;
    ControlFile.max_prepared_xacts = xlrec.max_prepared_xacts;
    ControlFile.max_locks_per_xact = xlrec.max_locks_per_xact;
    ControlFile.wal_level = xlrec.wal_level;
    ControlFile.wal_log_hints = xlrec.wal_log_hints;
    // Update minRecoveryPoint to ensure that if recovery is aborted, we
    // recover back up to this point before allowing hot standby again.
    // This is important if the max_* settings are decreased, to ensure
    // you don't run queries against the WAL preceding the change. The
    // local copies cannot be updated as long as crash recovery is
    // happening and we expect all the WAL to be replayed.
    if (InArchiveRecovery) {
      LocalMinRecoveryPoint = ControlFile.minRecoveryPoint;
    }
    if (LocalMinRecoveryPoint !== 0 && LocalMinRecoveryPoint < lsn) {
      const replayTLI = [0];
      GetCurrentReplayRecPtr(replayTLI);
      ControlFile.minRecoveryPoint = lsn;
      ControlFile.minRecoveryPointTLI = replayTLI[0];
    }
    CommitTsParameterChange(xlrec.track_commit_timestamp, ControlFile.track_commit_timestamp);
    ControlFile.track_commit_timestamp = xlrec.track_commit_timestamp;
    UpdateControlFile();
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 9).lock);
    // Check to see if any parameter change gives a problem on recovery
    CheckRequiredParameterValues();
  } else if (info === XLOG_FPW_CHANGE) {
    const fpw = [false];
    copyAs(fpw, "bool", record.record.main_data, "mem", 1);
    // Update the LSN of the last replayed XLOG_FPW_CHANGE record so that
    // do_pg_backup_start() and do_pg_backup_stop() can check whether
    // full_page_writes has been disabled during online backup.
    if (!fpw[0]) {
      spinOn(XLogCtl.$m, XLogCtl.$o + 448);
      if (XLogCtl.lastFpwDisableRecPtr < record.ReadRecPtr) {
        XLogCtl.lastFpwDisableRecPtr = record.ReadRecPtr;
      }
      spinOff(XLogCtl.$m, XLogCtl.$o + 448);
    }
    // Keep track of full_page_writes
    lastFullPageWrites = fpw[0];
  } else if (info === XLOG_CHECKPOINT_REDO) {
    // nothing to do here, just for informational purposes
  } else if (info === XLOG_LOGICAL_DECODING_STATUS_CHANGE) {
    const status = [false];
    copyAs(status, "bool", record.record.main_data, "mem", 1);
    // We need to toggle the logical decoding status and update the
    // XLogLogicalInfo cache of processes synchronously because
    // XLogLogicalInfoActive() is used even during read-only queries
    // (e.g., via RelationIsAccessibleInLogicalDecoding()). In the
    // 'disable' case, it is safe to invalidate existing slots after
    // disabling logical decoding because logical decoding cannot process
    // subsequent WAL records, which may not contain logical information.
    if (status[0]) {
      EnableLogicalDecoding(lsn);
    } else {
      DisableLogicalDecoding();
    }
    elog(14, $c, 8797, 'xlog_redo')?.("update logical decoding status to %d during recovery", status[0]);
    if (InRecovery && standbyState >= STANDBY_SNAPSHOT_PENDING) {
      if (!status[0]) {
        // Invalidate logical slots if we are in hot standby and the
        // primary disabled logical decoding.
        InvalidateObsoleteReplicationSlots(RS_INVAL_WAL_LEVEL, 0, InvalidOid, InvalidTransactionId);
      } else if (sync_replication_slots) {
        // Signal the postmaster to launch the slotsync worker.
        //
        // XXX: For simplicity, we keep the slotsync worker running
        // even after logical decoding is disabled. A future
        // improvement can consider starting and stopping the worker
        // based on logical decoding status change.
        kill(PostmasterPid, SIGUSR1);
      }
    }
  }
}

/**
 * Return the extra open flags used for opening a file, depending on the
 * value of the GUCs wal_sync_method, fsync and debug_io_direct.
 */
export function get_sync_bit(method: number): number {
  let o_direct_flag: number = 0;
  // Use O_DIRECT if requested, except in walreceiver process.  The WAL
  // written by walreceiver is normally read by the startup process soon
  // after it's written.  Also, walreceiver performs unaligned writes, which
  // don't work with O_DIRECT, so it is required for correctness too.
  if ((io_direct_flags & IO_DIRECT_WAL) !== 0 && MyBackendType !== B_WAL_RECEIVER) {
    o_direct_flag = PG_O_DIRECT;
  }
  // If fsync is disabled, never open in sync mode
  if (!enableFsync) {
    return o_direct_flag;
  }
  switch (method) {
    // enum values for all sync options are defined even if they are
    // not supported on the current platform.  But if not, they are
    // not included in the enum option array, and therefore will never
    // be seen here.
    case WAL_SYNC_METHOD_FSYNC:
    case WAL_SYNC_METHOD_FSYNC_WRITETHROUGH:
    case WAL_SYNC_METHOD_FDATASYNC:
      return o_direct_flag;
    case WAL_SYNC_METHOD_OPEN:
      return O_SYNC | o_direct_flag;
    case WAL_SYNC_METHOD_OPEN_DSYNC:
      return O_DSYNC | o_direct_flag;
    default:
      // can't happen (unless we are out of sync with option array)
      throw elog(21, $c, 8872, 'get_sync_bit')("unrecognized \"wal_sync_method\": %d", method);
      return 0; // silence warning
  }
}

/** GUC support */
export function assign_wal_sync_method(new_wal_sync_method: number, extra: any): void {
  if (wal_sync_method !== new_wal_sync_method) {
    // To ensure that no blocks escape unsynced, force an fsync on the
    // currently open log segment (if any).  Also, if the open flag is
    // changing, close the log file so it will be reopened (with new flag
    // bit) at next use.
    if (openLogFile >= 0) {
      pgstat_report_wait_start(WAIT_EVENT_WAL_SYNC_METHOD_ASSIGN);
      if (pg_fsync(openLogFile) !== 0) {
        let save_errno: number = 0;
        save_errno = errno;
        const xlogfname = newBytes(64);
        XLogFileName(xlogfname, openLogTLI, openLogSegNo, wal_segment_size);
        set_errno(save_errno);
        throw ereport(24, $c, 8903, 'assign_wal_sync_method')(errcode_for_file_access(), errmsg("could not fsync file \"%s\": %m", xlogfname));
      }
      pgstat_report_wait_end();
      if (get_sync_bit(wal_sync_method) !== get_sync_bit(new_wal_sync_method)) {
        XLogFileClose();
      }
    }
  }
}

/**
 * Issue appropriate kind of fsync (if any) for an XLOG output file.
 *
 * 'fd' is a file descriptor for the XLOG file to be fsync'd.
 * 'segno' is for error reporting purposes.
 */
export function issue_xlog_fsync(fd: number, segno: XLogSegNo, tli: TimeLineID): void {
  let msg: Ptr = null;
  // Quick exit if fsync is disabled or write() has already synced the WAL
  // file.
  if (!enableFsync || wal_sync_method === WAL_SYNC_METHOD_OPEN || wal_sync_method === WAL_SYNC_METHOD_OPEN_DSYNC) {
    return;
  }
  let start = new instr_time();
  // Measure I/O timing to sync the WAL file for pg_stat_io.
  start.$set(pgstat_prepare_io_time(track_wal_io_timing));
  pgstat_report_wait_start(WAIT_EVENT_WAL_SYNC);
  switch (wal_sync_method) {
    case WAL_SYNC_METHOD_FSYNC:
      if (pg_fsync_no_writethrough(fd) !== 0) {
        msg = $("could not fsync file \"%s\": %m");
      }
      break;
    case WAL_SYNC_METHOD_FDATASYNC:
      if (pg_fdatasync(fd) !== 0) {
        msg = $("could not fdatasync file \"%s\": %m");
      }
      break;
    case WAL_SYNC_METHOD_OPEN:
    case WAL_SYNC_METHOD_OPEN_DSYNC:
      // not reachable
      break;
    default:
      throw ereport(24, $c, 8967, 'issue_xlog_fsync')(errcode(50856066), errmsg_internal("unrecognized \"wal_sync_method\": %d", wal_sync_method));
      break;
  }
  // PANIC if failed to fsync
  if (msg) {
    const save_errno: number = errno;
    const xlogfname = newBytes(64);
    XLogFileName(xlogfname, tli, segno, wal_segment_size);
    set_errno(save_errno);
    throw ereport(24, $c, 8981, 'issue_xlog_fsync')(errcode_for_file_access(), errmsg(msg, xlogfname));
  }
  pgstat_report_wait_end();
  pgstat_count_io_op_time(IOOBJECT_WAL, IOCONTEXT_NORMAL, IOOP_FSYNC, start.$clone(), 1, 0);
}

/**
 * do_pg_backup_start is the workhorse of the user-visible pg_backup_start()
 * function. It creates the necessary starting checkpoint and constructs the
 * backup state and tablespace map.
 *
 * Input parameters are "state" (the backup state), "fast" (if true, we do
 * the checkpoint in fast mode), and "tablespaces" (if non-NULL, indicates a
 * list of tablespaceinfo structs describing the cluster's tablespaces.).
 *
 * The tablespace map contents are appended to passed-in parameter
 * tablespace_map and the caller is responsible for including it in the backup
 * archive as 'tablespace_map'. The tablespace_map file is required mainly for
 * tar format in windows as native windows utilities are not able to create
 * symlinks while extracting files from tar. However for consistency and
 * platform-independence, we do it the same way everywhere.
 *
 * It fills in "state" with the information required for the backup, such
 * as the minimum WAL location that must be present to restore from this
 * backup (starttli) and the corresponding timeline ID (starttli).
 *
 * Every successfully started backup must be stopped by calling
 * do_pg_backup_stop() or do_pg_abort_backup(). There can be many
 * backups active at the same time.
 *
 * It is the responsibility of the caller of this function to verify the
 * permissions of the calling user!
 */
export function do_pg_backup_start(backupidstr: Ptr, fast: boolean, tablespaces: Arr<List>, state_: BackupState, tblspcmapfile: StringInfoData): void {
  let backup_started_in_recovery: boolean = false;
  backup_started_in_recovery = RecoveryInProgress();
  // During recovery, we don't need to check WAL level. Because, if WAL
  // level is not sufficient, it's impossible to get here during recovery.
  if (!backup_started_in_recovery && !(wal_level >= WAL_LEVEL_REPLICA)) {
    throw ereport(21, $c, 9033, 'do_pg_backup_start')(errcode(325), errmsg("WAL level not sufficient for making an online backup"), errhint("\"wal_level\" must be set to \"replica\" or \"logical\" at server start."));
  }
  if (strlen(backupidstr) > MAXPGPATH) {
    throw ereport(21, $c, 9039, 'do_pg_backup_start')(errcode(50856066), errmsg("backup label too long (max %d bytes)", 1024));
  }
  strlcpy(state_.name, backupidstr, 1025);
  // Mark backup active in shared memory.  We must do full-page WAL writes
  // during an on-line backup even if not doing so at other times, because
  // it's quite possible for the backup dump to obtain a "torn" (partially
  // written) copy of a database page if it reads the page concurrently with
  // our write to the same page.  This can be fixed as long as the first
  // write to the page in the WAL sequence is a full-page write. Hence, we
  // increment runningBackups then force a CHECKPOINT, to ensure there are
  // no dirty pages in shared memory that might get dumped while the backup
  // is in progress without having a corresponding WAL record.  (Once the
  // backup is complete, we need not force full-page writes anymore, since
  // we expect that any pages not modified during the backup interval must
  // have been correctly captured by the backup.)
  //
  // Note that forcing full-page writes has no effect during an online
  // backup from the standby.
  //
  // We must hold all the insertion locks to change the value of
  // runningBackups, to ensure adequate interlocking against
  // XLogInsertRecord().
  WALInsertLockAcquireExclusive();
  XLogCtl.$m.setI32(XLogCtl.$o + 164 /* Insert.runningBackups */, XLogCtl.$m.getI32(XLogCtl.$o + 164 /* Insert.runningBackups */) + 1);
  WALInsertLockRelease();
  // Ensure we decrement runningBackups if we fail below. NB -- for this to
  // work correctly, it is critical that sessionBackupState is only updated
  // after this block is over.
  before_shmem_exit(do_pg_abort_backup, BoolGetDatum(true));
  const $ctx1 = tryStart();
  try {
    {
      let gotUniqueStartpoint: boolean = false;
      let tblspcdir: DIR = null;
      let de: dirent = null;
      let ti: tablespaceinfo = null;
      let datadirpathlen: number = 0;
      // Force an XLOG file switch before the checkpoint, to ensure that the
      // WAL segment the checkpoint is written to doesn't contain pages with
      // old timeline IDs.  That would otherwise happen if you called
      // pg_backup_start() right after restoring from a PITR archive: the
      // first WAL segment containing the startup checkpoint has pages in
      // the beginning with the old timeline ID.  That can cause trouble at
      // recovery: we won't have a history file covering the old timeline if
      // pg_wal directory was not included in the base backup and the WAL
      // archive was cleared too before starting the backup.
      //
      // During recovery, we skip forcing XLOG file switch, which means that
      // the backup taken during recovery is not available for the special
      // recovery case described above.
      if (!backup_started_in_recovery) {
        RequestXLogSwitch(false);
      }
      do {
        let checkpointfpw: boolean = false;
        // Force a CHECKPOINT.  Aside from being necessary to prevent torn
        // page problems, this guarantees that two successive backup runs
        // will have different checkpoint positions and hence different
        // history file names, even if nothing happened in between.
        //
        // During recovery, establish a restartpoint if possible. We use
        // the last restartpoint as the backup starting checkpoint. This
        // means that two successive backup runs can have same checkpoint
        // positions.
        //
        // Since the fact that we are executing do_pg_backup_start()
        // during recovery means that checkpointer is running, we can use
        // RequestCheckpoint() to establish a restartpoint.
        //
        // We use CHECKPOINT_FAST only if requested by user (via passing
        // fast = true).  Otherwise this can take awhile.
        RequestCheckpoint(CHECKPOINT_FORCE | CHECKPOINT_WAIT | (fast ? CHECKPOINT_FAST : 0));
        // Now we need to fetch the checkpoint record location, and also
        // its REDO pointer.  The oldest point in WAL that would be needed
        // to restore starting from the checkpoint is precisely the REDO
        // pointer.
        LWLockAcquire(LWLockPadded.at(MainLWLockArray, 9).lock, LW_SHARED);
        state_.checkpointloc = ControlFile.checkPoint;
        state_.startpoint = ControlFile.$m.getUn64(ControlFile.$o + 40 /* checkPointCopy.redo */);
        state_.starttli = ControlFile.$m.getU32(ControlFile.$o + 48 /* checkPointCopy.ThisTimeLineID */);
        checkpointfpw = ControlFile.$m.getBool(ControlFile.$o + 56 /* checkPointCopy.fullPageWrites */);
        LWLockRelease(LWLockPadded.at(MainLWLockArray, 9).lock);
        if (backup_started_in_recovery) {
          let recptr: XLogRecPtr = 0;
          // Check to see if all WAL replayed during online backup
          // (i.e., since last restartpoint used as backup starting
          // checkpoint) contain full-page writes.
          spinOn(XLogCtl.$m, XLogCtl.$o + 448);
          recptr = XLogCtl.lastFpwDisableRecPtr;
          spinOff(XLogCtl.$m, XLogCtl.$o + 448);
          if (!checkpointfpw || state_.startpoint <= recptr) {
            throw ereport(21, $c, 9154, 'do_pg_backup_start')(errcode(325), errmsg("WAL generated with \"full_page_writes=off\" was replayed since last restartpoint"), errhint("This means that the backup being taken on the standby is corrupt and should not be used. Enable \"full_page_writes\" and run CHECKPOINT on the primary, and then try an online backup again."));
          }
          // During recovery, since we don't use the end-of-backup WAL
          // record and don't write the backup history file, the
          // starting WAL location doesn't need to be unique. This means
          // that two base backups started at the same time might use
          // the same checkpoint as starting locations.
          gotUniqueStartpoint = true;
        }
        // If two base backups are started at the same time (in WAL sender
        // processes), we need to make sure that they use different
        // checkpoints as starting locations, because we use the starting
        // WAL location as a unique identifier for the base backup in the
        // end-of-backup WAL record and when we write the backup history
        // file. Perhaps it would be better generate a separate unique ID
        // for each backup instead of forcing another checkpoint, but
        // taking a checkpoint right after another is not that expensive
        // either because only few buffers have been dirtied yet.
        WALInsertLockAcquireExclusive();
        if (XLogCtl.$m.getUn64(XLogCtl.$o + 168 /* Insert.lastBackupStart */) < state_.startpoint) {
          XLogCtl.$m.setUn64(XLogCtl.$o + 168 /* Insert.lastBackupStart */, state_.startpoint);
          gotUniqueStartpoint = true;
        }
        WALInsertLockRelease();
      } while (!gotUniqueStartpoint);
      // Construct tablespace_map file.
      datadirpathlen = strlen(DataDir) | 0;
      // Collect information about all tablespaces
      tblspcdir = AllocateDir($("pg_tblspc"));
      while ((de = ReadDir(tblspcdir, $("pg_tblspc"))) !== null) {
        let relpath: Ptr = null;
        let s$: Mem = null, s = 0;
        let de_type: PGFileType = 0;
        const badp = [null] as Arr<Ptr>;
        let tsoid: Oid = 0;
        // Try to parse the directory name as an unsigned integer.
        //
        // Tablespace directories should be positive integers that can be
        // represented in 32 bits, with no leading zeroes or trailing
        // garbage. If we come across a name that doesn't meet those
        // criteria, skip it.
        if (de.d_name.$i8(0) < 49 /* '1' */ || de.d_name.$i8(1) > 57 /* '9' */) {
          continue;
        }
        set_errno(0);
        tsoid = strtoul(de.d_name, badp, 10) >>> 0;
        if (badp[0].$i8(0) !== 0 /* \x0 */ || errno === EINVAL || errno === ERANGE) {
          continue;
        }
        const fullpath = newBytes(1034);
        pg_snprintf(fullpath, 1034, "%s/%s", "pg_tblspc", de.d_name);
        de_type = get_dirent_type(fullpath, de, false, ERROR);
        const linkpath = newBytes(1024);
        if (de_type === PGFILETYPE_LNK) {
          let rllen: number = 0;
          rllen = readlink(fullpath, linkpath, 1024) | 0;
          if (rllen < 0) {
            ereport(19, $c, 9237, 'do_pg_backup_start')?.(errmsg("could not read symbolic link \"%s\": %m", fullpath));
            continue;
          } else if (rllen >= 1024) {
            ereport(19, $c, 9244, 'do_pg_backup_start')?.(errmsg("symbolic link \"%s\" target is too long", fullpath));
            continue;
          }
          linkpath.$m.i8[linkpath.$o + rllen] = 0 /* \x0 */;
          // Relpath holds the relative path of the tablespace directory
          // when it's located within PGDATA, or NULL if it's located
          // elsewhere.
          if (rllen > datadirpathlen && strncmp(linkpath, DataDir, datadirpathlen) === 0 && linkpath.$m.i8[linkpath.$o + datadirpathlen] === 47 /* \x2f */) {
            relpath = pstrdup(linkpath.$add(datadirpathlen + 1));
          }
          const escapedpath = new StringInfoData();
          // Add a backslash-escaped version of the link path to the
          // tablespace map file.
          initStringInfo(escapedpath);
          for (s$ = memOf(linkpath), s = offOf(linkpath); s$.i8[s]; ptrTo(s$, s++)) {
            if (s$.i8[s] === 10 /* \xa */ || s$.i8[s] === 13 /* \xd */ || s$.i8[s] === 92 /* '\' */) {
              appendStringInfoChar(escapedpath, 92 /* '\' */);
            }
            appendStringInfoChar(escapedpath, s$.i8[s]);
          }
          appendStringInfo(tblspcmapfile, "%s %s\n", de.d_name, escapedpath.data);
          pfree(escapedpath.data);
        } else if (de_type === PGFILETYPE_DIR) {
          // It's possible to use allow_in_place_tablespaces to create
          // directories directly under pg_tblspc, for testing purposes
          // only.
          //
          // In this case, we store a relative path rather than an
          // absolute path into the tablespaceinfo.
          pg_snprintf(linkpath, 1024, "%s/%s", "pg_tblspc", de.d_name);
          relpath = pstrdup(linkpath);
        } else {
          // Skip any other file type that appears here.
          continue;
        }
        ti = new tablespaceinfo();
        ti.oid = tsoid;
        ti.path = pstrdup(linkpath);
        ti.rpath = relpath;
        ti.size = -1n;
        if (tablespaces) {
          tablespaces[0] = lappend(tablespaces[0], ti);
        }
      }
      FreeDir(tblspcdir);
      state_.starttime = time(null);
    }
    cancel_before_shmem_exit(do_pg_abort_backup, BoolGetDatum(true));
  } catch ($e) {
    catchError($e, $ctx1);
    {
      cancel_before_shmem_exit(do_pg_abort_backup, BoolGetDatum(true));
      do_pg_abort_backup(0, BoolGetDatum(true));
      throw rethrow();
    }
  }
  tryEnd($ctx1);
  state_.started_in_recovery = backup_started_in_recovery;
  // Mark that the start phase has correctly finished for the backup.
  sessionBackupState = SESSION_BACKUP_RUNNING;
}

/** Utility routine to fetch the session-level status of a backup running. */
export function get_backup_status(): SessionBackupState {
  return sessionBackupState;
}

/**
 * do_pg_backup_stop
 *
 * Utility function called at the end of an online backup.  It creates history
 * file (if required), resets sessionBackupState and so on.  It can optionally
 * wait for WAL segments to be archived.
 *
 * "state" is filled with the information necessary to restore from this
 * backup with its stop LSN (stoppoint), its timeline ID (stoptli), etc.
 *
 * It is the responsibility of the caller of this function to verify the
 * permissions of the calling user!
 */
export function do_pg_backup_stop(state_: BackupState, waitforarchive: boolean): void {
  let backup_stopped_in_recovery: boolean = false;
  let _logSegNo: XLogSegNo = 0;
  let fp: FILE = null;
  let seconds_before_warning: number = 0;
  let waits: number = 0;
  let reported_waiting: boolean = false;
  backup_stopped_in_recovery = RecoveryInProgress();
  // During recovery, we don't need to check WAL level. Because, if WAL
  // level is not sufficient, it's impossible to get here during recovery.
  if (!backup_stopped_in_recovery && !(wal_level >= WAL_LEVEL_REPLICA)) {
    throw ereport(21, $c, 9363, 'do_pg_backup_stop')(errcode(325), errmsg("WAL level not sufficient for making an online backup"), errhint("\"wal_level\" must be set to \"replica\" or \"logical\" at server start."));
  }
  // OK to update backup counter and session-level lock.
  //
  // Note that CHECK_FOR_INTERRUPTS() must not occur while updating them,
  // otherwise they can be updated inconsistently, which might cause
  // do_pg_abort_backup() to fail.
  WALInsertLockAcquireExclusive();
  // It is expected that each do_pg_backup_start() call is matched by
  // exactly one do_pg_backup_stop() call.
  XLogCtl.$m.setI32(XLogCtl.$o + 164 /* Insert.runningBackups */, XLogCtl.$m.getI32(XLogCtl.$o + 164 /* Insert.runningBackups */) - 1);
  // Clean up session-level lock.
  //
  // You might think that WALInsertLockRelease() can be called before
  // cleaning up session-level lock because session-level lock doesn't need
  // to be protected with WAL insertion lock. But since
  // CHECK_FOR_INTERRUPTS() can occur in it, session-level lock must be
  // cleaned up before it.
  sessionBackupState = SESSION_BACKUP_NONE;
  WALInsertLockRelease();
  // If we are taking an online backup from the standby, we confirm that the
  // standby has not been promoted during the backup.
  if (state_.started_in_recovery && !backup_stopped_in_recovery) {
    throw ereport(21, $c, 9402, 'do_pg_backup_stop')(errcode(325), errmsg("the standby was promoted during online backup"), errhint("This means that the backup being taken is corrupt and should not be used. Try taking another online backup."));
  }
  // During recovery, we don't write an end-of-backup record. We assume that
  // pg_control was backed up last and its minimum recovery point can be
  // available as the backup end location. Since we don't have an
  // end-of-backup record, we use the pg_control value to check whether
  // we've reached the end of backup when starting recovery from this
  // backup. We have no way of checking if pg_control wasn't backed up last
  // however.
  //
  // We don't force a switch to new WAL file but it is still possible to
  // wait for all the required files to be archived if waitforarchive is
  // true. This is okay if we use the backup to start a standby and fetch
  // the missing WAL using streaming replication. But in the case of an
  // archive recovery, a user should set waitforarchive to true and wait for
  // them to be archived to ensure that all the required files are
  // available.
  //
  // We return the current minimum recovery point as the backup end
  // location. Note that it can be greater than the exact backup end
  // location if the minimum recovery point is updated after the backup of
  // pg_control. This is harmless for current uses.
  //
  // XXX currently a backup history file is for informational and debug
  // purposes only. It's not essential for an online backup. Furthermore,
  // even if it's created, it will not be archived during recovery because
  // an archiver is not invoked. So it doesn't seem worthwhile to write a
  // backup history file during recovery.
  if (backup_stopped_in_recovery) {
    let recptr: XLogRecPtr = 0;
    // Check to see if all WAL replayed during online backup contain
    // full-page writes.
    spinOn(XLogCtl.$m, XLogCtl.$o + 448);
    recptr = XLogCtl.lastFpwDisableRecPtr;
    spinOff(XLogCtl.$m, XLogCtl.$o + 448);
    if (state_.startpoint <= recptr) {
      throw ereport(21, $c, 9450, 'do_pg_backup_stop')(errcode(325), errmsg("WAL generated with \"full_page_writes=off\" was replayed during online backup"), errhint("This means that the backup being taken on the standby is corrupt and should not be used. Enable \"full_page_writes\" and run CHECKPOINT on the primary, and then try an online backup again."));
    }
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 9).lock, LW_SHARED);
    state_.stoppoint = ControlFile.minRecoveryPoint;
    state_.stoptli = ControlFile.minRecoveryPointTLI;
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 9).lock);
  } else {
    let history_file: Ptr = null;
    // Write the backup-end xlog record
    XLogBeginInsert();
    XLogRegisterData(typed(state_.startpoint$, "un64"), 8);
    state_.stoppoint = XLogInsert(RM_XLOG_ID, XLOG_BACKUP_END);
    // Given that we're not in recovery, InsertTimeLineID is set and can't
    // change, so we can read it without a lock.
    state_.stoptli = XLogCtl.InsertTimeLineID;
    // Force a switch to a new xlog segment file, so that the backup is
    // valid as soon as archiver moves out the current segment file.
    RequestXLogSwitch(false);
    state_.stoptime = time(null);
    // Write the backup history file
    _logSegNo = Math.trunc(state_.startpoint / wal_segment_size);
    const histfilepath = newBytes(1024);
    BackupHistoryFilePath(histfilepath, state_.stoptli, _logSegNo, state_.startpoint, wal_segment_size);
    fp = AllocateFile(histfilepath, $("w"));
    if (fp === null) {
      throw ereport(21, $c, 9499, 'do_pg_backup_stop')(errcode_for_file_access(), errmsg("could not create file \"%s\": %m", histfilepath));
    }
    // Build and save the contents of the backup history file
    history_file = build_backup_content(state_, true);
    pg_fprintf(fp, "%s", history_file);
    pfree(history_file);
    if (fflush(fp) !== 0 || ferror(fp) !== 0 || FreeFile(fp) !== 0) {
      throw ereport(21, $c, 9510, 'do_pg_backup_stop')(errcode_for_file_access(), errmsg("could not write file \"%s\": %m", histfilepath));
    }
    // Clean out any no-longer-needed history files.  As a side effect,
    // this will post a .ready file for the newly created history file,
    // notifying the archiver that history file may be archived
    // immediately.
    CleanupBackupHistory();
  }
  // If archiving is enabled, wait for all the required WAL files to be
  // archived before returning. If archiving isn't enabled, the required WAL
  // needs to be transported via streaming replication (hopefully with
  // wal_keep_size set high enough), or some more exotic mechanism like
  // polling and copying files from pg_wal with script. We have no knowledge
  // of those mechanisms, so it's up to the user to ensure that he gets all
  // the required WAL.
  //
  // We wait until both the last WAL file filled during backup and the
  // history file have been archived, and assume that the alphabetic sorting
  // property of the WAL files ensures any earlier WAL files are safely
  // archived as well.
  //
  // We wait forever, since archive_command is supposed to work and we
  // assume the admin wanted his backup to work completely. If you don't
  // wish to wait, then either waitforarchive should be passed in as false,
  // or you can set statement_timeout.  Also, some notices are issued to
  // clue in anyone who might be doing this interactively.
  if (waitforarchive && (!backup_stopped_in_recovery && XLogArchiveMode > ARCHIVE_MODE_OFF || backup_stopped_in_recovery && XLogArchiveMode === ARCHIVE_MODE_ALWAYS)) {
    _logSegNo = Math.trunc((state_.stoppoint - 1) / wal_segment_size);
    const lastxlogfilename = newBytes(64);
    XLogFileName(lastxlogfilename, state_.stoptli, _logSegNo, wal_segment_size);
    _logSegNo = Math.trunc(state_.startpoint / wal_segment_size);
    const histfilename = newBytes(64);
    BackupHistoryFileName(histfilename, state_.stoptli, _logSegNo, state_.startpoint, wal_segment_size);
    seconds_before_warning = 60;
    waits = 0;
    while (XLogArchiveIsBusy(lastxlogfilename) || XLogArchiveIsBusy(histfilename)) {
      CHECK_FOR_INTERRUPTS();
      if (!reported_waiting && waits > 5) {
        ereport(18, $c, 9567, 'do_pg_backup_stop')?.(errmsg("base backup done, waiting for required WAL segments to be archived"));
        reported_waiting = true;
      }
      WaitLatch(MyLatch, WL_LATCH_SET | WL_TIMEOUT | WL_EXIT_ON_PM_DEATH, 1000, WAIT_EVENT_BACKUP_WAIT_WAL_ARCHIVE);
      ResetLatch(MyLatch);
      if (++waits >= seconds_before_warning) {
        seconds_before_warning = seconds_before_warning * 2; // This wraps in >10 years...
        ereport(19, $c, 9581, 'do_pg_backup_stop')?.(errmsg("still waiting for all required WAL segments to be archived (%d seconds elapsed)", waits), errhint("Check that your \"archive_command\" is executing properly.  You can safely cancel this backup, but the database backup will not be usable without all the WAL segments."));
      }
    }
    ereport(18, $c, 9590, 'do_pg_backup_stop')?.(errmsg("all required WAL segments have been archived"));
  } else if (waitforarchive) {
    ereport(18, $c, 9594, 'do_pg_backup_stop')?.(errmsg("WAL archiving is not enabled; you must ensure that all required WAL segments are copied through other means to complete the backup"));
  }
}

/**
 * do_pg_abort_backup: abort a running backup
 *
 * This does just the most basic steps of do_pg_backup_stop(), by taking the
 * system out of backup mode, thus making it a lot more safe to call from
 * an error handler.
 *
 * 'arg' indicates that it's being called during backup setup; so
 * sessionBackupState has not been modified yet, but runningBackups has
 * already been incremented.  When it's false, then it's invoked as a
 * before_shmem_exit handler, and therefore we must not change state
 * unless sessionBackupState indicates that a backup is actually running.
 *
 * NB: This gets used as a PG_ENSURE_ERROR_CLEANUP callback and
 * before_shmem_exit handler, hence the odd-looking signature.
 */
export function do_pg_abort_backup(code: number, arg: Datum): void {
  const during_backup_start: boolean = DatumGetBool(arg);
  // If called during backup start, there shouldn't be one already running
  if (during_backup_start || sessionBackupState !== SESSION_BACKUP_NONE) {
    WALInsertLockAcquireExclusive();
    XLogCtl.$m.setI32(XLogCtl.$o + 164 /* Insert.runningBackups */, XLogCtl.$m.getI32(XLogCtl.$o + 164 /* Insert.runningBackups */) - 1);
    sessionBackupState = SESSION_BACKUP_NONE;
    WALInsertLockRelease();
    if (!during_backup_start) {
      ereport(19, $c, 9633, 'do_pg_abort_backup')?.(errmsg("aborting backup due to backend exiting before pg_backup_stop was called"));
    }
  }
}

/**
 * Register a handler that will warn about unterminated backups at end of
 * session, unless this has already been done.
 */
let register_persistent_abort_backup_handler$already_done: boolean = false;

export function register_persistent_abort_backup_handler(): void {
  if (register_persistent_abort_backup_handler$already_done) {
    return;
  }
  before_shmem_exit(do_pg_abort_backup, BoolGetDatum(false));
  register_persistent_abort_backup_handler$already_done = true;
}

/** Get latest WAL insert pointer */
export function GetXLogInsertRecPtr(): XLogRecPtr {
  const Insert: XLogCtlInsert = XLogCtl;
  let current_bytepos: XLogRecPtr = 0;
  spinOn(Insert.$m, Insert.$o);
  current_bytepos = Insert.CurrBytePos;
  spinOff(Insert.$m, Insert.$o);
  return XLogBytePosToRecPtr(current_bytepos);
}

/** Get latest WAL record end pointer */
export function GetXLogInsertEndRecPtr(): XLogRecPtr {
  const Insert: XLogCtlInsert = XLogCtl;
  let current_bytepos: XLogRecPtr = 0;
  spinOn(Insert.$m, Insert.$o);
  current_bytepos = Insert.CurrBytePos;
  spinOff(Insert.$m, Insert.$o);
  return XLogBytePosToEndRecPtr(current_bytepos);
}

/** Get latest WAL write pointer */
export function GetXLogWriteRecPtr(): XLogRecPtr {
  LogwrtResult.Flush = Number(pg_atomic_read_u64(XLogCtl.logFlushResult));
  pg_read_barrier();
  LogwrtResult.Write = Number(pg_atomic_read_u64(XLogCtl.logWriteResult));
  return LogwrtResult.Write;
}

/**
 * Returns the redo pointer of the last checkpoint or restartpoint. This is
 * the oldest point in WAL that we still need, if we have to restart recovery.
 */
export function GetOldestRestartPoint(oldrecptr: Arr<XLogRecPtr>, oldtli: Arr<TimeLineID>): void {
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 9).lock, LW_SHARED);
  oldrecptr[0] = ControlFile.$m.getUn64(ControlFile.$o + 40 /* checkPointCopy.redo */);
  oldtli[0] = ControlFile.$m.getU32(ControlFile.$o + 48 /* checkPointCopy.ThisTimeLineID */);
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 9).lock);
}

/** Thin wrapper around ShutdownWalRcv(). */
export function XLogShutdownWalRcv(): void {
  ShutdownWalRcv();
  ResetInstallXLogFileSegmentActive();
}

/** Enable WAL file recycling and preallocation. */
export function SetInstallXLogFileSegmentActive(): void {
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 9).lock, LW_EXCLUSIVE);
  XLogCtl.InstallXLogFileSegmentActive = true;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 9).lock);
}

/** Disable WAL file recycling and preallocation. */
export function ResetInstallXLogFileSegmentActive(): void {
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 9).lock, LW_EXCLUSIVE);
  XLogCtl.InstallXLogFileSegmentActive = false;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 9).lock);
}

export function IsInstallXLogFileSegmentActive(): boolean {
  let result: boolean = false;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 9).lock, LW_SHARED);
  result = XLogCtl.InstallXLogFileSegmentActive;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 9).lock);
  return result;
}

/** Update the WalWriterSleeping flag. */
export function SetWalWriterSleeping(sleeping: boolean): void {
  spinOn(XLogCtl.$m, XLogCtl.$o + 448);
  XLogCtl.WalWriterSleeping = sleeping;
  spinOff(XLogCtl.$m, XLogCtl.$o + 448);
}

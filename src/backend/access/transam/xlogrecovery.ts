// xlogrecovery.c
//   Functions for WAL recovery, standby mode
//
// This source file contains functions controlling WAL recovery.
// InitWalRecovery() initializes the system for crash or archive recovery,
// or standby mode, depending on configuration options and the state of
// the control file and possible backup label file.  PerformWalRecovery()
// performs the actual WAL replay, calling the rmgr-specific redo routines.
// FinishWalRecovery() performs end-of-recovery checks and cleanup actions,
// and prepares information needed to initialize the WAL for writes.  In
// addition to these three main functions, there are a bunch of functions
// for interrogating recovery state and controlling the recovery process.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// src/backend/access/transam/xlogrecovery.c
import { ParseAbortRecord, ParseCommitRecord } from '../rmgrdesc/xactdesc.ts';
import { RmgrCleanup, RmgrStartup } from './rmgr.ts';
import { existsTimeLineHistory, findNewestTimeLine, readTimeLineHistory, restoreTimeLineHistoryFiles, tliInHistory, tliOfPointInHistory, tliSwitchPoint } from './timeline.ts';
import { AdvanceNextFullTransactionIdPastXid } from './varsup.ts';
import { EnableHotStandby, GetRedoRecPtr, ReachedEndOfBackup, RemoveNonParentXlogFiles, ResetInstallXLogFileSegmentActive, SetInstallXLogFileSegmentActive, SwitchIntoArchiveRecovery, XLogCheckpointNeeded, XLogShutdownWalRcv, track_wal_io_timing, wal_decode_buffer_size, wal_retrieve_retry_interval, wal_segment_size } from './xlog.ts';
import { KeepFileRestoredFromArchive, RestoreArchivedFile } from './xlogarchive.ts';
import { XLogPrefetchReconfigure, XLogPrefetcherAllocate, XLogPrefetcherBeginRead, XLogPrefetcherComputeStats, XLogPrefetcherFree, XLogPrefetcherGetReader, XLogPrefetcherReadRecord } from './xlogprefetcher.ts';
import { RestoreBlockImage, XLogReaderAllocate, XLogReaderFree, XLogReaderResetError, XLogReaderSetDecodeBuffer, XLogReaderValidatePageHeader, XLogRecGetBlockTagExtended } from './xlogreader.ts';
import { InRecovery, XLogCheckInvalidPages, XLogReadBufferExtended, set_InRecovery, standbyState, wal_segment_close } from './xlogutils.ts';
import { WaitLSNWakeup } from './xlogwait.ts';
import { allow_in_place_tablespaces, remove_tablespace_symlink } from '../../commands/tablespace.ts';
import { lappend, list_free_deep } from '../../nodes/list.ts';
import { RequestCheckpoint } from '../../postmaster/checkpointer.ts';
import { IsPromoteSignaled, ProcessStartupProcInterrupts, ResetPromoteSignaled, begin_startup_progress_phase, disable_startup_progress_timeout, has_startup_progress_timeout_expired } from '../../postmaster/startup.ts';
import { ShutDownSlotSync } from '../../replication/logical/slotsync.ts';
import { ReplicationSlotValidateNameInternal } from '../../replication/slot.ts';
import { WalRcvRequestApplyReply } from '../../replication/walreceiver.ts';
import { GetWalRcvFlushRecPtr, RequestXLogStreaming, WalRcvRunning, WalRcvStreaming } from '../../replication/walreceiverfuncs.ts';
import { WalSndWakeup, max_wal_senders } from '../../replication/walsender.ts';
import { UnlockReleaseBuffer } from '../../storage/buffer/bufmgr.ts';
import { AllocateDir, AllocateFile, BasicOpenFile, BasicOpenFilePerm, FreeDir, FreeFile, ReadDir, durable_rename, pg_fsync } from '../../storage/file/fd.ts';
import { proc_exit } from '../../storage/ipc/ipc.ts';
import { DisownLatch, InitSharedLatch, OwnLatch, ResetLatch, SetLatch, WaitLatch } from '../../storage/ipc/latch.ts';
import { SendPostmasterSignal } from '../../storage/ipc/pmsignal.ts';
import { KnownAssignedTransactionIdsIdleMaintenance, RecordKnownAssignedTransactionIds } from '../../storage/ipc/procarray.ts';
import { ShmemRequestStructWithOpts } from '../../storage/ipc/shmem.ts';
import { ConditionVariableBroadcast, ConditionVariableCancelSleep, ConditionVariableInit, ConditionVariableTimedSleep } from '../../storage/lmgr/condition_variable.ts';
import { pgstat_count_io_op_time, pgstat_prepare_io_time } from '../../utils/activity/pgstat_io.ts';
import { DecodeDateTime, ParseDateTime } from '../../utils/adt/datetime.ts';
import { pg_lsn_in_safe } from '../../utils/adt/pg_lsn.ts';
import { GetCurrentTimestamp, TimestampDifferenceExceeds, TimestampDifferenceMilliseconds, timestamptz_in, timestamptz_to_str, tm2timestamp } from '../../utils/adt/timestamp.ts';
import { errcode, errcode_for_file_access, errcontext_msg, errdetail, errhint, errmsg, errmsg_internal, error_context_stack, format_elog_string, pre_format_elog_string, set_error_context_stack } from '../../utils/error/elog.ts';
import { DirectFunctionCall3Coll } from '../../utils/fmgr/fmgr.ts';
import { DataDir, IsUnderPostmaster } from '../../utils/init/globals.ts';
import { Mode } from '../../utils/init/miscinit.ts';
import { GUC_check_errcode, set_GUC_check_errdetail_string, set_GUC_check_errhint_string } from '../../utils/misc/guc.ts';
import { pg_rusage_init, pg_rusage_show } from '../../utils/misc/pg_rusage.ts';
import { pstrdup } from '../../utils/mmgr/mcxt.ts';
import { get_dirent_type } from '../../../common/file_utils.ts';
import { psprintf } from '../../../common/psprintf.ts';
import { appendStringInfo, appendStringInfoChar, appendStringInfoString, initStringInfo } from '../../../common/stringinfo.ts';
import { RM_XACT_ID, RM_XLOG_ID } from '../../../include/access/rmgr.ts';
import { FirstNormalTransactionId, InvalidTransactionId } from '../../../include/access/transam.ts';
import { XLOG_XACT_ABORT, XLOG_XACT_ABORT_PREPARED, XLOG_XACT_COMMIT, XLOG_XACT_COMMIT_PREPARED, XLOG_XACT_OPMASK, xl_xact_abort, xl_xact_commit, xl_xact_parsed_abort, xl_xact_parsed_commit } from '../../../include/access/xact.ts';
import { CHECKPOINT_CAUSE_XLOG } from '../../../include/access/xlog.ts';
import { MAXFNAMELEN, XLogPageHeaderData, xl_end_of_recovery, xl_overwrite_contrecord, xl_restore_point } from '../../../include/access/xlog_internal.ts';
import { GetRmgr, XLogFileName, XLogFilePath } from '../../../include/access/xlog_internal.inline.ts';
import { InvalidXLogRecPtr } from '../../../include/access/xlogdefs.ts';
import { XLREAD_FAIL, XLREAD_SUCCESS, XLREAD_WOULDBLOCK, XLogReaderRoutine } from '../../../include/access/xlogreader.ts';
import { SizeOfXLogRecord, SizeOfXLogRecordDataHeaderShort, XLR_CHECK_CONSISTENCY, XLR_INFO_MASK } from '../../../include/access/xlogrecord.ts';
import { EndOfWalRecoveryInfo, RECOVERY_NOT_PAUSED, RECOVERY_PAUSED, RECOVERY_PAUSE_REQUESTED, RECOVERY_TARGET_ACTION_PAUSE, RECOVERY_TARGET_ACTION_PROMOTE, RECOVERY_TARGET_ACTION_SHUTDOWN, RECOVERY_TARGET_IMMEDIATE, RECOVERY_TARGET_LSN, RECOVERY_TARGET_NAME, RECOVERY_TARGET_TIME, RECOVERY_TARGET_TIMELINE_CONTROLFILE, RECOVERY_TARGET_TIMELINE_LATEST, RECOVERY_TARGET_TIMELINE_NUMERIC, RECOVERY_TARGET_UNSET, RECOVERY_TARGET_XID, XLogRecoveryCtlData } from '../../../include/access/xlogrecovery.ts';
import { STANDBY_INITIALIZED, STANDBY_SNAPSHOT_READY } from '../../../include/access/xlogutils.ts';
import { WAIT_LSN_TYPE_STANDBY_FLUSH, WAIT_LSN_TYPE_STANDBY_REPLAY, WAIT_LSN_TYPE_STANDBY_WRITE } from '../../../include/access/xlogwait.ts';
import { tablespaceinfo } from '../../../include/backup/basebackup.ts';
import { PG_BINARY, PG_UINT32_MAX } from '../../../include/c.ts';
import { CheckPoint, DB_IN_ARCHIVE_RECOVERY, DB_IN_CRASH_RECOVERY, DB_SHUTDOWNED, DB_SHUTDOWNED_IN_RECOVERY, XLOG_BACKUP_END, XLOG_CHECKPOINT_ONLINE, XLOG_CHECKPOINT_REDO, XLOG_CHECKPOINT_SHUTDOWN, XLOG_END_OF_RECOVERY, XLOG_OVERWRITE_CONTRECORD, XLOG_RESTORE_POINT } from '../../../include/catalog/pg_control.ts';
import { PGFILETYPE_LNK } from '../../../include/common/file_utils.ts';
import { MAIN_FORKNUM } from '../../../include/common/relpath.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { BootstrapProcessing } from '../../../include/miscadmin.ts';
import { ErrorSaveContext } from '../../../include/nodes/miscnodes.ts';
import { T_ErrorSaveContext } from '../../../include/nodes/nodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { BLCKSZ, XLOG_BLCKSZ } from '../../../include/pg_config.ts';
import { MAXPGPATH } from '../../../include/pg_config_manual.ts';
import { IOCONTEXT_NORMAL, IOOBJECT_WAL, IOOP_READ } from '../../../include/pgstat.ts';
import { pg_tm } from '../../../include/pgtime.ts';
import { instr_time } from '../../../include/portability/instr_time.ts';
import { InvalidBuffer } from '../../../include/storage/buf.ts';
import { BUFFER_LOCK_EXCLUSIVE, RBM_NORMAL_NO_LOG } from '../../../include/storage/bufmgr.ts';
import { BufferGetPage, BufferIsValid, LockBuffer } from '../../../include/storage/bufmgr.inline.ts';
import { PageGetLSN } from '../../../include/storage/bufpage.inline.ts';
import { PMSIGNAL_BEGIN_HOT_STANDBY, PMSIGNAL_RECOVERY_CONSISTENT, PMSIGNAL_RECOVERY_STARTED } from '../../../include/storage/pmsignal.ts';
import { RelFileLocator } from '../../../include/storage/relfilelocator.ts';
import { ShmemCallbacks, ShmemStructOpts } from '../../../include/storage/shmem.ts';
import { WL_EXIT_ON_PM_DEATH, WL_LATCH_SET, WL_TIMEOUT } from '../../../include/storage/waiteventset.ts';
import { EINVAL, ENOENT, ERANGE, O_RDONLY, O_RDWR, S_IRUSR, S_IWUSR, _ISspace, stat_ } from '../../../include/system.ts';
import { DTK_DATE, DateTimeErrorExtra, MAXDATEFIELDS } from '../../../include/utils/datetime.ts';
import { DEBUG1, ERROR, ErrorContextCallback, LOG, PANIC } from '../../../include/utils/elog.ts';
import { config_enum_entry } from '../../../include/utils/guc.ts';
import { PGRUsage } from '../../../include/utils/pg_rusage.ts';
import { set_ps_display } from '../../../include/utils/ps_status.inline.ts';
import { DatumGetTimestampTz } from '../../../include/utils/timestamp.inline.ts';
import { pgstat_report_wait_end, pgstat_report_wait_start } from '../../../include/utils/wait_event.inline.ts';
import { WAIT_EVENT_RECOVERY_APPLY_DELAY, WAIT_EVENT_RECOVERY_PAUSE, WAIT_EVENT_RECOVERY_RETRIEVE_RETRY_INTERVAL, WAIT_EVENT_RECOVERY_WAL_STREAM, WAIT_EVENT_WAL_READ } from '../../../include/utils/wait_event_types.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, and64, asArr, byteBox, elemAt, globalRef, memOf, memcmp, memcpy, memset, newArray, newBytes, numbers, offOf, peek, ptrTo, refAt, setPlain, shr64, struct, structArray, toInt8, typed, viewRef } from '../../../runtime/c.ts';
import { CStringGetDatum, Int32GetDatum, ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { close, pread, stat, symlink, unlink } from '../../../runtime/io.ts';
import { __ctype_b_loc, errno, set_errno, strcmp, strlcpy, strlen, strspn, strtoul, strtoull } from '../../../runtime/libc.ts';
import { palloc, pfree } from '../../../runtime/memory.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import { SpinLockInit, spinOff, spinOn } from '../../../runtime/process.ts';
import { ferror, fgetc, fscanf } from '../../../runtime/stdio.ts';
import type { XLogPrefetcher } from './xlogprefetcher.ts';
import type { TimeLineHistoryEntry } from '../../../include/access/timeline.ts';
import type { RmgrData } from '../../../include/access/xlog_internal.ts';
import type { TimeLineID, XLogRecPtr, XLogSegNo } from '../../../include/access/xlogdefs.ts';
import type { XLogPageReadResult, XLogReaderState } from '../../../include/access/xlogreader.ts';
import type { XLogRecord } from '../../../include/access/xlogrecord.ts';
import type { RecoveryPauseState, RecoveryTargetTimeLineGoal, RecoveryTargetType } from '../../../include/access/xlogrecovery.ts';
import type { TransactionId } from '../../../include/c.ts';
import type { ControlFileData, DBState } from '../../../include/catalog/pg_control.ts';
import type { ForkNumber } from '../../../include/common/relpath.ts';
import type { TimestampTz, fsec_t } from '../../../include/datatype/timestamp.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { DIR, dirent } from '../../../include/system.ts';
import type { GucSource } from '../../../include/utils/guc.ts';
import type { FILE } from '../../../runtime/stdio.ts';

/**
 * Codes indicating where we got a WAL file from during recovery, or where
 * to attempt to get one.
 */

export const XLOG_FROM_ANY: number = 0;
export const XLOG_FROM_ARCHIVE: number = 1;
export const XLOG_FROM_PG_WAL: number = 2;
export const XLOG_FROM_STREAM: number = 3;

export type XLogSource = number;

/** Parameters passed down from ReadRecord to the XLogPageRead callback. */
export class XLogPageReadPrivate extends Struct {
  emode: number = 0;
  /** are we fetching a checkpoint record? */
  fetching_ckpt: boolean = false;
  randAccess: boolean = false;
  replayTLI: TimeLineID = 0;
  $copy(s: any): void { this.emode = s.emode; this.fetching_ckpt = s.fetching_ckpt; this.randAccess = s.randAccess; this.replayTLI = s.replayTLI; }
  $clear(): void { this.emode = 0; this.fetching_ckpt = false; this.randAccess = false; this.replayTLI = 0; }
  static at(p: XLogPageReadPrivate, i: number): XLogPageReadPrivate { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 12;
  static $layout: Layout = [["emode", 0, "i32", 0], ["fetching_ckpt", 4, "bool", 0], ["randAccess", 5, "bool", 0], ["replayTLI", 8, "u32", 0]];
}

/** For error reports. */
const $c = 'xlogrecovery.c';

// Unsupported old recovery command file names (relative to $PGDATA)
// GUC support
export const recovery_target_action_options: config_enum_entry[] = structArray(config_enum_entry, 4, [{ name: $("pause"), val: RECOVERY_TARGET_ACTION_PAUSE, hidden: false }, { name: $("promote"), val: RECOVERY_TARGET_ACTION_PROMOTE, hidden: false }, { name: $("shutdown"), val: RECOVERY_TARGET_ACTION_SHUTDOWN, hidden: false }, { name: null, val: 0, hidden: false }]);

// options formerly taken from recovery.conf for archive recovery
export let recoveryRestoreCommand: Ptr = null;
export function set_recoveryRestoreCommand(v: Ptr): Ptr { return (recoveryRestoreCommand = v); }

export let recoveryEndCommand: Ptr = null;
export function set_recoveryEndCommand(v: Ptr): Ptr { return (recoveryEndCommand = v); }

export let archiveCleanupCommand: Ptr = null;
export function set_archiveCleanupCommand(v: Ptr): Ptr { return (archiveCleanupCommand = v); }

export let recoveryTarget: RecoveryTargetType = RECOVERY_TARGET_UNSET;
export function set_recoveryTarget(v: RecoveryTargetType): RecoveryTargetType { return (recoveryTarget = v); }

export let recoveryTargetInclusive: boolean = true;
export function set_recoveryTargetInclusive(v: boolean): boolean { return (recoveryTargetInclusive = v); }

export let recoveryTargetAction: number = RECOVERY_TARGET_ACTION_PAUSE;
export function set_recoveryTargetAction(v: number): number { return (recoveryTargetAction = v); }

export let recoveryTargetXid: TransactionId = 0;
export function set_recoveryTargetXid(v: TransactionId): TransactionId { return (recoveryTargetXid = v); }

export let recovery_target_time_string: Ptr = null;
export function set_recovery_target_time_string(v: Ptr): Ptr { return (recovery_target_time_string = v); }

export let recoveryTargetTime: TimestampTz = 0n;
export function set_recoveryTargetTime(v: TimestampTz): TimestampTz { return (recoveryTargetTime = v); }

export let recoveryTargetName: Ptr = null;
export function set_recoveryTargetName(v: Ptr): Ptr { return (recoveryTargetName = v); }

export let recoveryTargetLSN: XLogRecPtr = 0;
export function set_recoveryTargetLSN(v: XLogRecPtr): XLogRecPtr { return (recoveryTargetLSN = v); }

export let recovery_min_apply_delay: number = 0;
export function set_recovery_min_apply_delay(v: number): number { return (recovery_min_apply_delay = v); }

// options formerly taken from recovery.conf for XLOG streaming
export let PrimaryConnInfo: Ptr = null;
export function set_PrimaryConnInfo(v: Ptr): Ptr { return (PrimaryConnInfo = v); }

export let PrimarySlotName: Ptr = null;
export function set_PrimarySlotName(v: Ptr): Ptr { return (PrimarySlotName = v); }

export let wal_receiver_create_temp_slot: boolean = false;
export function set_wal_receiver_create_temp_slot(v: boolean): boolean { return (wal_receiver_create_temp_slot = v); }

// recoveryTargetTimeLineGoal: what the user requested, if any
//
// recoveryTargetTLIRequested: numeric value of requested timeline, if constant
//
// recoveryTargetTLI: the currently understood target timeline; changes
//
// expectedTLEs: a list of TimeLineHistoryEntries for recoveryTargetTLI and
// the timelines of its known parents, newest first (so recoveryTargetTLI is
// always the first list member).  Only these TLIs are expected to be seen in
// the WAL segments we read, and indeed only these TLIs will be considered as
// candidate WAL files to open at all.
//
// curFileTLI: the TLI appearing in the name of the current input WAL file.
// (This is not necessarily the same as the timeline from which we are
// replaying WAL, which StartupXLOG calls replayTLI, because we could be
// scanning data that was copied from an ancestor timeline when the current
// file was created.)  During a sequential scan we do not allow this value
// to decrease.
export let recoveryTargetTimeLineGoal: RecoveryTargetTimeLineGoal = RECOVERY_TARGET_TIMELINE_LATEST;
export function set_recoveryTargetTimeLineGoal(v: RecoveryTargetTimeLineGoal): RecoveryTargetTimeLineGoal { return (recoveryTargetTimeLineGoal = v); }

export let recoveryTargetTLIRequested: TimeLineID = 0;
export function set_recoveryTargetTLIRequested(v: TimeLineID): TimeLineID { return (recoveryTargetTLIRequested = v); }

export let recoveryTargetTLI: TimeLineID = 0;
export function set_recoveryTargetTLI(v: TimeLineID): TimeLineID { return (recoveryTargetTLI = v); }

export let expectedTLEs: List = null;
export function set_expectedTLEs(v: List): List { return (expectedTLEs = v); }

export let curFileTLI: TimeLineID = 0;
export function set_curFileTLI(v: TimeLineID): TimeLineID { return (curFileTLI = v); }

// When ArchiveRecoveryRequested is set, archive recovery was requested,
// ie. signal files were present.  When InArchiveRecovery is set, we are
// currently recovering using offline XLOG archives.  These variables are only
// valid in the startup process.
//
// When ArchiveRecoveryRequested is true, but InArchiveRecovery is false, we're
// currently performing crash recovery using only XLOG files in pg_wal, but
// will switch to using offline XLOG archives as soon as we reach the end of
// WAL in pg_wal.
export let ArchiveRecoveryRequested: boolean = false;
export function set_ArchiveRecoveryRequested(v: boolean): boolean { return (ArchiveRecoveryRequested = v); }

export let InArchiveRecovery: boolean = false;
export function set_InArchiveRecovery(v: boolean): boolean { return (InArchiveRecovery = v); }

// When StandbyModeRequested is set, standby mode was requested, i.e.
// standby.signal file was present.  When StandbyMode is set, we are currently
// in standby mode.  These variables are only valid in the startup process.
// They work similarly to ArchiveRecoveryRequested and InArchiveRecovery.
export let StandbyModeRequested: boolean = false;
export function set_StandbyModeRequested(v: boolean): boolean { return (StandbyModeRequested = v); }

export let StandbyMode: boolean = false;
export function set_StandbyMode(v: boolean): boolean { return (StandbyMode = v); }

// was a signal file present at startup?
export let standby_signal_file_found: boolean = false;
export function set_standby_signal_file_found(v: boolean): boolean { return (standby_signal_file_found = v); }

export let recovery_signal_file_found: boolean = false;
export function set_recovery_signal_file_found(v: boolean): boolean { return (recovery_signal_file_found = v); }

// CheckPointLoc is the position of the checkpoint record that determines
// where to start the replay.  It comes from the backup label file or the
// control file.
//
// RedoStartLSN is the checkpoint's REDO location, also from the backup label
// file or the control file.  In standby mode, XLOG streaming usually starts
// from the position where an invalid record was found.  But if we fail to
// read even the initial checkpoint record, we use the REDO location instead
// of the checkpoint location as the start position of XLOG streaming.
// Otherwise we would have to jump backwards to the REDO location after
// reading the checkpoint record, because the REDO record can precede the
// checkpoint record.
export let CheckPointLoc: XLogRecPtr = InvalidXLogRecPtr;
export function set_CheckPointLoc(v: XLogRecPtr): XLogRecPtr { return (CheckPointLoc = v); }

export let CheckPointTLI: TimeLineID = 0;
export function set_CheckPointTLI(v: TimeLineID): TimeLineID { return (CheckPointTLI = v); }

export let RedoStartLSN: XLogRecPtr = InvalidXLogRecPtr;
export function set_RedoStartLSN(v: XLogRecPtr): XLogRecPtr { return (RedoStartLSN = v); }

export let RedoStartTLI: TimeLineID = 0;
export function set_RedoStartTLI(v: TimeLineID): TimeLineID { return (RedoStartTLI = v); }

// Local copy of SharedHotStandbyActive variable. False actually means "not
// known, need to check the shared state".
export let LocalHotStandbyActive: boolean = false;
export function set_LocalHotStandbyActive(v: boolean): boolean { return (LocalHotStandbyActive = v); }

// Local copy of SharedPromoteIsTriggered variable. False actually means "not
// known, need to check the shared state".
export let LocalPromoteIsTriggered: boolean = false;
export function set_LocalPromoteIsTriggered(v: boolean): boolean { return (LocalPromoteIsTriggered = v); }

// Has the recovery code requested a walreceiver wakeup?
export let doRequestWalReceiverReply: boolean = false;
export function set_doRequestWalReceiverReply(v: boolean): boolean { return (doRequestWalReceiverReply = v); }

// XLogReader object used to parse the WAL records
export let xlogreader: XLogReaderState = null;
export function set_xlogreader(v: XLogReaderState): XLogReaderState { return (xlogreader = v); }

// XLogPrefetcher object used to consume WAL records with read-ahead
export let xlogprefetcher: XLogPrefetcher = null;
export function set_xlogprefetcher(v: XLogPrefetcher): XLogPrefetcher { return (xlogprefetcher = v); }

// Parameters passed down from ReadRecord to the XLogPageRead callback.
// are we fetching a checkpoint record?
// flag to tell XLogPageRead that we have started replaying
export let InRedo: boolean = false;
export function set_InRedo(v: boolean): boolean { return (InRedo = v); }

// Codes indicating where we got a WAL file from during recovery, or where
// to attempt to get one.
// request to read WAL from any source
// restored using restore_command
// existing file in pg_wal
// streamed from primary
// human-readable names for XLogSources, for debugging output
export const xlogSourceNames: Arr<Ptr> = [$("any"), $("archive"), $("pg_wal"), $("stream")];

// readFile is -1 or a kernel FD for the log file segment that's currently
// open for reading.  readSegNo identifies the segment.  readOff is the offset
// of the page just read, readLen indicates how much of it has been read into
// readBuf, and readSource indicates where we got the currently open file from.
//
// Note: we could use Reserve/ReleaseExternalFD to track consumption of this
// FD too (like for openLogFile in xlog.c); but it doesn't currently seem
// worthwhile, since the XLOG is not read by general-purpose sessions.
export let readFile: number = -1;
export function set_readFile(v: number): number { return (readFile = v); }

export let readSegNo: XLogSegNo = 0;
export function set_readSegNo(v: XLogSegNo): XLogSegNo { return (readSegNo = v); }

export let readOff: number = 0;
export function set_readOff(v: number): number { return (readOff = v); }

export let readLen: number = 0;
export function set_readLen(v: number): number { return (readLen = v); }

export let readSource: number = XLOG_FROM_ANY;
export function set_readSource(v: number): number { return (readSource = v); }

// Keeps track of which source we're currently reading from. This is
// different from readSource in that this is always set, even when we don't
// currently have a WAL file open. If lastSourceFailed is set, our last
// attempt to read from currentSource failed, and we should try another source
// next.
//
// pendingWalRcvRestart is set when a config change occurs that requires a
// walreceiver restart.  This is only valid in XLOG_FROM_STREAM state.
export let currentSource: number = XLOG_FROM_ANY;
export function set_currentSource(v: number): number { return (currentSource = v); }

export let lastSourceFailed: boolean = false;
export function set_lastSourceFailed(v: boolean): boolean { return (lastSourceFailed = v); }

export let pendingWalRcvRestart: boolean = false;
export function set_pendingWalRcvRestart(v: boolean): boolean { return (pendingWalRcvRestart = v); }

// These variables track when we last obtained some WAL data to process,
// and where we got it from.  (XLogReceiptSource is initially the same as
// readSource, but readSource gets reset to zero when we don't have data
// to process right now.  It is also different from currentSource, which
// also changes when we try to read from a source and fail, while
// XLogReceiptSource tracks where we last successfully read some WAL.)
export let XLogReceiptTime: TimestampTz = 0n;
export function set_XLogReceiptTime(v: TimestampTz): TimestampTz { return (XLogReceiptTime = v); }

export let XLogReceiptSource: number = XLOG_FROM_ANY;
export function set_XLogReceiptSource(v: number): number { return (XLogReceiptSource = v); }

// Local copy of WalRcv->flushedUpto
export let flushedUpto: XLogRecPtr = InvalidXLogRecPtr;
export function set_flushedUpto(v: XLogRecPtr): XLogRecPtr { return (flushedUpto = v); }

export let receiveTLI: TimeLineID = 0;
export function set_receiveTLI(v: TimeLineID): TimeLineID { return (receiveTLI = v); }

// Copy of minRecoveryPoint and backupEndPoint from the control file.
//
// In order to reach consistency, we must replay the WAL up to
// minRecoveryPoint.  If backupEndRequired is true, we must also reach
// backupEndPoint, or if it's invalid, an end-of-backup record corresponding
// to backupStartPoint.
//
// Note: In archive recovery, after consistency has been reached, the
// functions in xlog.c will start updating minRecoveryPoint in the control
// file.  But this copy of minRecoveryPoint variable reflects the value at the
// beginning of recovery, and is *not* updated after consistency is reached.
export let minRecoveryPoint: XLogRecPtr = 0;
export function set_minRecoveryPoint(v: XLogRecPtr): XLogRecPtr { return (minRecoveryPoint = v); }

export let minRecoveryPointTLI: TimeLineID = 0;
export function set_minRecoveryPointTLI(v: TimeLineID): TimeLineID { return (minRecoveryPointTLI = v); }

export let backupStartPoint: XLogRecPtr = 0;
export function set_backupStartPoint(v: XLogRecPtr): XLogRecPtr { return (backupStartPoint = v); }

export let backupEndPoint: XLogRecPtr = 0;
export function set_backupEndPoint(v: XLogRecPtr): XLogRecPtr { return (backupEndPoint = v); }

export let backupEndRequired: boolean = false;
export function set_backupEndRequired(v: boolean): boolean { return (backupEndRequired = v); }

// Have we reached a consistent database state?  In crash recovery, we have
// to replay all the WAL, so reachedConsistency is never set.  During archive
// recovery, the database is consistent once minRecoveryPoint is reached.
//
// Consistent state means that the system is internally consistent, all
// the WAL has been replayed up to a certain point, and importantly, there
// is no trace of later actions on disk.
//
// This flag is used only by the startup process and postmaster. When
// minRecoveryPoint is reached, the startup process sets it to true and
// sends a PMSIGNAL_RECOVERY_CONSISTENT signal to the postmaster,
// which then sets it to true upon receiving the signal.
export let reachedConsistency: boolean = false;
export function set_reachedConsistency(v: boolean): boolean { return (reachedConsistency = v); }

// Buffers dedicated to consistency checks of size BLCKSZ
export let replay_image_masked: Ptr = null;
export function set_replay_image_masked(v: Ptr): Ptr { return (replay_image_masked = v); }

export let primary_image_masked: Ptr = null;
export function set_primary_image_masked(v: Ptr): Ptr { return (primary_image_masked = v); }

export let XLogRecoveryCtl: XLogRecoveryCtlData = null;
export function set_XLogRecoveryCtl(v: XLogRecoveryCtlData): XLogRecoveryCtlData { return (XLogRecoveryCtl = v); }

export const XLogRecoveryShmemCallbacks: ShmemCallbacks = struct(ShmemCallbacks, { request_fn: XLogRecoveryShmemRequest, init_fn: XLogRecoveryShmemInit });

// abortedRecPtr is the start pointer of a broken record at end of WAL when
// recovery completes; missingContrecPtr is the location of the first
// contrecord that went missing.  See CreateOverwriteContrecordRecord for
// details.
export let abortedRecPtr: XLogRecPtr = 0;
export function set_abortedRecPtr(v: XLogRecPtr): XLogRecPtr { return (abortedRecPtr = v); }

export let missingContrecPtr: XLogRecPtr = 0;
export function set_missingContrecPtr(v: XLogRecPtr): XLogRecPtr { return (missingContrecPtr = v); }

// if recoveryStopsBefore/After returns true, it saves information of the stop
// point here
export let recoveryStopXid: TransactionId = 0;
export function set_recoveryStopXid(v: TransactionId): TransactionId { return (recoveryStopXid = v); }

export let recoveryStopTime: TimestampTz = 0n;
export function set_recoveryStopTime(v: TimestampTz): TimestampTz { return (recoveryStopTime = v); }

export let recoveryStopLSN: XLogRecPtr = 0;
export function set_recoveryStopLSN(v: XLogRecPtr): XLogRecPtr { return (recoveryStopLSN = v); }

export const recoveryStopName: Ptr = newBytes(64);

export let recoveryStopAfter: boolean = false;
export function set_recoveryStopAfter(v: boolean): boolean { return (recoveryStopAfter = v); }

// prototypes for local functions

/** Register shared memory for WAL recovery */
export function XLogRecoveryShmemRequest(arg: any): void {
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("XLOG Recovery Ctl"), size: XLogRecoveryCtlData.$size, ptr: viewRef(globalRef(() => XLogRecoveryCtl, (v) => { XLogRecoveryCtl = v; }, "ptr"), XLogRecoveryCtlData) }));
}

export function XLogRecoveryShmemInit(arg: any): void {
  memset(XLogRecoveryCtl, 0, XLogRecoveryCtlData.$size);
  SpinLockInit(refAt(XLogRecoveryCtl, 96, "i32"));
  InitSharedLatch(XLogRecoveryCtl.recoveryWakeupLatch);
  ConditionVariableInit(XLogRecoveryCtl.recoveryNotPausedCV);
}

/**
 * A thin wrapper to enable StandbyMode and do other preparatory work as
 * needed.
 */
export function EnableStandbyMode(): void {
  StandbyMode = true;
  // To avoid server log bloat, we don't report recovery progress in a
  // standby as it will always be in recovery unless promoted. We disable
  // startup progress timeout in standby mode to avoid calling
  // startup_progress_timeout_handler() unnecessarily.
  disable_startup_progress_timeout();
}

/**
 * Prepare the system for WAL recovery, if needed.
 *
 * This is called by StartupXLOG() which coordinates the server startup
 * sequence.  This function analyzes the control file and the backup label
 * file, if any, and figures out whether we need to perform crash recovery or
 * archive recovery, and how far we need to replay the WAL to reach a
 * consistent state.
 *
 * This doesn't yet change the on-disk state, except for creating the symlinks
 * from table space map file if any, and for fetching WAL files needed to find
 * the checkpoint record.  On entry, the caller has already read the control
 * file into memory, and passes it as argument.  This function updates it to
 * reflect the recovery state, and the caller is expected to write it back to
 * disk after initializing other subsystems, but before calling
 * PerformWalRecovery().
 *
 * This initializes some global variables like ArchiveRecoveryRequested, and
 * StandbyModeRequested and InRecovery.
 */
export function InitWalRecovery(ControlFile: ControlFileData, wasShutdown_ptr: Arr<boolean>, haveBackupLabel_ptr: Arr<boolean>, haveTblspcMap_ptr: Arr<boolean>): void {
  let private_: XLogPageReadPrivate = null;
  let wasShutdown: boolean = false;
  let record: XLogRecord = null;
  let dbstate_at_startup: DBState = 0;
  let haveTblspcMap: boolean = false;
  let haveBackupLabel: boolean = false;
  const backupFromStandby = [false];
  dbstate_at_startup = ControlFile.state;
  // A startup process always starts with an inconsistent database. Set the
  // flag accordingly, even if it was inherited from a postmaster that had
  // already marked the database as consistent. This keeps the invariant
  // local to the startup process without requiring every fork path to clear
  // the flag.
  reachedConsistency = false;
  // Initialize on the assumption we want to recover to the latest timeline
  // that's active according to pg_control.
  if (ControlFile.minRecoveryPointTLI > ControlFile.$m.getU32(ControlFile.$o + 48 /* checkPointCopy.ThisTimeLineID */)) {
    recoveryTargetTLI = ControlFile.minRecoveryPointTLI;
  } else {
    recoveryTargetTLI = ControlFile.$m.getU32(ControlFile.$o + 48 /* checkPointCopy.ThisTimeLineID */);
  }
  // Check for signal files, and if so set up state for offline recovery
  readRecoverySignalFile();
  validateRecoveryParameters();
  // Take ownership of the wakeup latch if we're going to sleep during
  // recovery, if required.
  if (ArchiveRecoveryRequested) {
    OwnLatch(XLogRecoveryCtl.recoveryWakeupLatch);
  }
  // Set the WAL reading processor now, as it will be needed when reading
  // the checkpoint record required (backup_label or not).
  private_ = new XLogPageReadPrivate();
  xlogreader = XLogReaderAllocate(wal_segment_size, null, struct(XLogReaderRoutine, { page_read: XLogPageRead, segment_open: null, segment_close: wal_segment_close }), private_);
  if (xlogreader === null) {
    throw ereport(21, $c, 516, 'InitWalRecovery')(errcode(8389), errmsg("out of memory"), errdetail("Failed while allocating a WAL reading processor."));
  }
  xlogreader.system_identifier = ControlFile.system_identifier;
  // Set the WAL decode buffer size.  This limits how far ahead we can read
  // in the WAL.
  XLogReaderSetDecodeBuffer(xlogreader, null, wal_decode_buffer_size);
  // Create a WAL prefetcher.
  xlogprefetcher = XLogPrefetcherAllocate(xlogreader);
  // Allocate two page buffers dedicated to WAL consistency checks.  We do
  // it this way, rather than just making static arrays, for two reasons:
  // (1) no need to waste the storage in most instantiations of the backend;
  // (2) a static char array isn't guaranteed to have any particular
  // alignment, whereas palloc() will provide MAXALIGN'd storage.
  replay_image_masked = palloc(BLCKSZ);
  primary_image_masked = palloc(BLCKSZ);
  const checkPoint = CheckPoint.alloc();
  // Read the backup_label file.  We want to run this part of the recovery
  // process after checking for signal files and after performing validation
  // of the recovery parameters.
  if (read_backup_label(globalRef(() => CheckPointLoc, (v) => { CheckPointLoc = v; }, "un64"), globalRef(() => CheckPointTLI, (v) => { CheckPointTLI = v; }, "u32"), globalRef(() => backupEndRequired, (v) => { backupEndRequired = v; }, "bool"), backupFromStandby)) {
    const tablespaces = [null] as Arr<List>;
    // Archive recovery was requested, and thanks to the backup label
    // file, we know how far we need to replay to reach consistency. Enter
    // archive recovery directly.
    InArchiveRecovery = true;
    if (StandbyModeRequested) {
      EnableStandbyMode();
    }
    // Omitting backup_label when creating a new replica, PITR node etc.
    // unfortunately is a common cause of corruption.  Logging that
    // backup_label was used makes it a bit easier to exclude that as the
    // cause of observed corruption.
    //
    // Do so before we try to read the checkpoint record (which can fail),
    // as otherwise it can be hard to understand why a checkpoint other
    // than ControlFile->checkPoint is used.
    ereport(15, $c, 570, 'InitWalRecovery')?.(errmsg("starting backup recovery with redo LSN %X/%08X, checkpoint LSN %X/%08X, on timeline ID %u", shr64(RedoStartLSN, 32) >>> 0, RedoStartLSN >>> 0, shr64(CheckPointLoc, 32) >>> 0, CheckPointLoc >>> 0, CheckPointTLI));
    // When a backup_label file is present, we want to roll forward from
    // the checkpoint it identifies, rather than using pg_control.
    record = ReadCheckpointRecord(xlogprefetcher, CheckPointLoc, CheckPointTLI);
    if (record !== null) {
      memcpy(checkPoint, xlogreader.record.main_data, CheckPoint.$size);
      wasShutdown = (record.xl_info & ~XLR_INFO_MASK) === XLOG_CHECKPOINT_SHUTDOWN;
      ereport(14, $c, 586, 'InitWalRecovery')?.(errmsg_internal("checkpoint record is at %X/%08X", shr64(CheckPointLoc, 32) >>> 0, CheckPointLoc >>> 0));
      set_InRecovery(true); // force recovery even if SHUTDOWNED
      // Make sure that REDO location exists. This may not be the case
      // if there was a crash during an online backup, which left a
      // backup_label around that references a WAL segment that's
      // already been archived.
      if (checkPoint.redo < CheckPointLoc) {
        XLogPrefetcherBeginRead(xlogprefetcher, checkPoint.redo);
        if (ReadRecord(xlogprefetcher, LOG, false, checkPoint.ThisTimeLineID) === null) {
          throw ereport(22, $c, 602, 'InitWalRecovery')(errmsg("could not find redo location %X/%08X referenced by checkpoint record at %X/%08X", shr64(checkPoint.redo, 32) >>> 0, checkPoint.redo >>> 0, shr64(CheckPointLoc, 32) >>> 0, CheckPointLoc >>> 0), errhint("If you are restoring from a backup, touch \"%s/recovery.signal\" or \"%s/standby.signal\" and add required recovery options.\nIf you are not restoring from a backup, try removing the file \"%s/backup_label\".\nBe careful: removing \"%s/backup_label\" will result in a corrupt cluster if restoring from a backup.", DataDir, DataDir, DataDir, DataDir));
        }
      }
    } else {
      throw ereport(22, $c, 613, 'InitWalRecovery')(errmsg("could not locate required checkpoint record at %X/%08X", shr64(CheckPointLoc, 32) >>> 0, CheckPointLoc >>> 0), errhint("If you are restoring from a backup, touch \"%s/recovery.signal\" or \"%s/standby.signal\" and add required recovery options.\nIf you are not restoring from a backup, try removing the file \"%s/backup_label\".\nBe careful: removing \"%s/backup_label\" will result in a corrupt cluster if restoring from a backup.", DataDir, DataDir, DataDir, DataDir));
      wasShutdown = false; // keep compiler quiet
    }
    // Read the tablespace_map file if present and create symlinks.
    if (read_tablespace_map(tablespaces)) {
      let lc: ListCell = null;
      for (let lc__state = { l: tablespaces[0], i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        const ti: tablespaceinfo = lc.ptr_value;
        let linkloc: Ptr = null;
        linkloc = psprintf("%s/%u", "pg_tblspc", ti.oid);
        // Remove the existing symlink if any and Create the symlink
        // under PGDATA.
        remove_tablespace_symlink(linkloc);
        if (symlink(ti.path, linkloc) < 0) {
          throw ereport(21, $c, 642, 'InitWalRecovery')(errcode_for_file_access(), errmsg("could not create symbolic link \"%s\": %m", linkloc));
        }
        pfree(ti.path);
        pfree(ti);
      }
      // tell the caller to delete it later
      haveTblspcMap = true;
    }
    // tell the caller to delete it later
    haveBackupLabel = true;
  } else {
    const st = new stat_();
    // No backup_label file has been found if we are here.
    // If tablespace_map file is present without backup_label file, there
    // is no use of such file.  There is no harm in retaining it, but it
    // is better to get rid of the map file so that we don't have any
    // redundant file in data directory and it will avoid any sort of
    // confusion.  It seems prudent though to just rename the file out of
    // the way rather than delete it completely, also we ignore any error
    // that occurs in rename operation as even if map file is present
    // without backup_label file, it is harmless.
    if (stat($("tablespace_map"), st) === 0) {
      unlink($("tablespace_map.old"));
      if (durable_rename($("tablespace_map"), $("tablespace_map.old"), DEBUG1) === 0) {
        ereport(15, $c, 676, 'InitWalRecovery')?.(errmsg("ignoring file \"%s\" because no file \"%s\" exists", "tablespace_map", "backup_label"), errdetail("File \"%s\" was renamed to \"%s\".", "tablespace_map", "tablespace_map.old"));
      } else {
        ereport(15, $c, 682, 'InitWalRecovery')?.(errmsg("ignoring file \"%s\" because no file \"%s\" exists", "tablespace_map", "backup_label"), errdetail("Could not rename file \"%s\" to \"%s\": %m.", "tablespace_map", "tablespace_map.old"));
      }
    }
    // It's possible that archive recovery was requested, but we don't
    // know how far we need to replay the WAL before we reach consistency.
    // This can happen for example if a base backup is taken from a
    // running server using an atomic filesystem snapshot, without calling
    // pg_backup_start/stop. Or if you just kill a running primary server
    // and put it into archive recovery by creating a recovery signal
    // file.
    //
    // Our strategy in that case is to perform crash recovery first,
    // replaying all the WAL present in pg_wal, and only enter archive
    // recovery after that.
    //
    // But usually we already know how far we need to replay the WAL (up
    // to minRecoveryPoint, up to backupEndPoint, or until we see an
    // end-of-backup record), and we can enter archive recovery directly.
    if (ArchiveRecoveryRequested && (ControlFile.minRecoveryPoint !== 0 || ControlFile.backupEndRequired || ControlFile.backupEndPoint !== 0 || ControlFile.state === DB_SHUTDOWNED)) {
      InArchiveRecovery = true;
      if (StandbyModeRequested) {
        EnableStandbyMode();
      }
    }
    // For the same reason as when starting up with backup_label present,
    // emit a log message when we continue initializing from a base
    // backup.
    if (ControlFile.backupStartPoint !== 0) {
      ereport(15, $c, 723, 'InitWalRecovery')?.(errmsg("restarting backup recovery with redo LSN %X/%08X", shr64(ControlFile.backupStartPoint, 32) >>> 0, ControlFile.backupStartPoint >>> 0));
    }
    // Get the last valid checkpoint record.
    CheckPointLoc = ControlFile.checkPoint;
    CheckPointTLI = ControlFile.$m.getU32(ControlFile.$o + 48 /* checkPointCopy.ThisTimeLineID */);
    RedoStartLSN = ControlFile.$m.getUn64(ControlFile.$o + 40 /* checkPointCopy.redo */);
    RedoStartTLI = ControlFile.$m.getU32(ControlFile.$o + 48 /* checkPointCopy.ThisTimeLineID */);
    record = ReadCheckpointRecord(xlogprefetcher, CheckPointLoc, CheckPointTLI);
    if (record !== null) {
      ereport(14, $c, 736, 'InitWalRecovery')?.(errmsg_internal("checkpoint record is at %X/%08X", shr64(CheckPointLoc, 32) >>> 0, CheckPointLoc >>> 0));
    } else {
      // We used to attempt to go back to a secondary checkpoint record
      // here, but only when not in standby mode. We now just fail if we
      // can't read the last checkpoint because this allows us to
      // simplify processing around checkpoints.
      throw ereport(22, $c, 748, 'InitWalRecovery')(errmsg("could not locate a valid checkpoint record at %X/%08X", shr64(CheckPointLoc, 32) >>> 0, CheckPointLoc >>> 0));
    }
    memcpy(checkPoint, xlogreader.record.main_data, CheckPoint.$size);
    wasShutdown = (record.xl_info & ~XLR_INFO_MASK) === XLOG_CHECKPOINT_SHUTDOWN;
    // Make sure that REDO location exists.
    if (checkPoint.redo < CheckPointLoc) {
      XLogPrefetcherBeginRead(xlogprefetcher, checkPoint.redo);
      if (ReadRecord(xlogprefetcher, LOG, false, checkPoint.ThisTimeLineID) === null) {
        throw ereport(22, $c, 760, 'InitWalRecovery')(errmsg("could not find redo location %X/%08X referenced by checkpoint record at %X/%08X", shr64(checkPoint.redo, 32) >>> 0, checkPoint.redo >>> 0, shr64(CheckPointLoc, 32) >>> 0, CheckPointLoc >>> 0));
      }
    }
  }
  if (ArchiveRecoveryRequested) {
    if (StandbyModeRequested) {
      ereport(15, $c, 769, 'InitWalRecovery')?.(errmsg("entering standby mode"));
    } else if (recoveryTarget === RECOVERY_TARGET_XID) {
      ereport(15, $c, 772, 'InitWalRecovery')?.(errmsg("starting point-in-time recovery to XID %u", recoveryTargetXid));
    } else if (recoveryTarget === RECOVERY_TARGET_TIME) {
      ereport(15, $c, 776, 'InitWalRecovery')?.(errmsg("starting point-in-time recovery to %s", timestamptz_to_str(recoveryTargetTime)));
    } else if (recoveryTarget === RECOVERY_TARGET_NAME) {
      ereport(15, $c, 780, 'InitWalRecovery')?.(errmsg("starting point-in-time recovery to \"%s\"", recoveryTargetName));
    } else if (recoveryTarget === RECOVERY_TARGET_LSN) {
      ereport(15, $c, 784, 'InitWalRecovery')?.(errmsg("starting point-in-time recovery to WAL location (LSN) \"%X/%08X\"", shr64(recoveryTargetLSN, 32) >>> 0, recoveryTargetLSN >>> 0));
    } else if (recoveryTarget === RECOVERY_TARGET_IMMEDIATE) {
      ereport(15, $c, 788, 'InitWalRecovery')?.(errmsg("starting point-in-time recovery to earliest consistent point"));
    } else {
      ereport(15, $c, 791, 'InitWalRecovery')?.(errmsg("starting archive recovery"));
    }
  }
  // If the location of the checkpoint record is not on the expected
  // timeline in the history of the requested timeline, we cannot proceed:
  // the backup is not part of the history of the requested timeline.
  // was initialized by reading checkpoint
  // record
  if (tliOfPointInHistory(CheckPointLoc, expectedTLEs) !== CheckPointTLI) {
    let switchpoint: XLogRecPtr = 0;
    // tliSwitchPoint will throw an error if the checkpoint's timeline is
    // not in expectedTLEs at all.
    switchpoint = tliSwitchPoint(CheckPointTLI, expectedTLEs, null);
    throw ereport(22, $c, 812, 'InitWalRecovery')(errmsg("requested timeline %u is not a child of this server's history", recoveryTargetTLI), errdetail("Latest checkpoint in file \"%s\" is at %X/%08X on timeline %u, but in the history of the requested timeline, the server forked off from that timeline at %X/%08X.", haveBackupLabel ? $("backup_label") : $("pg_control"), shr64(CheckPointLoc, 32) >>> 0, CheckPointLoc >>> 0, CheckPointTLI, shr64(switchpoint, 32) >>> 0, switchpoint >>> 0));
    // translator: %s is a backup_label file or a pg_control file
  }
  // The min recovery point should be part of the requested timeline's
  // history, too.
  if (ControlFile.minRecoveryPoint !== 0 && tliOfPointInHistory(ControlFile.minRecoveryPoint - 1, expectedTLEs) !== ControlFile.minRecoveryPointTLI) {
    throw ereport(22, $c, 830, 'InitWalRecovery')(errmsg("requested timeline %u does not contain minimum recovery point %X/%08X on timeline %u", recoveryTargetTLI, shr64(ControlFile.minRecoveryPoint, 32) >>> 0, ControlFile.minRecoveryPoint >>> 0, ControlFile.minRecoveryPointTLI));
  }
  ereport(14, $c, 836, 'InitWalRecovery')?.(errmsg_internal("redo record is at %X/%08X; shutdown %s", shr64(checkPoint.redo, 32) >>> 0, checkPoint.redo >>> 0, wasShutdown ? $("true") : $("false")));
  ereport(14, $c, 840, 'InitWalRecovery')?.(errmsg_internal("next transaction ID: %lu; next OID: %u", checkPoint.$m.getU64(checkPoint.$o + 32 /* nextXid.value */), checkPoint.nextOid));
  ereport(14, $c, 844, 'InitWalRecovery')?.(errmsg_internal("next MultiXactId: %u; next MultiXactOffset: %lu", checkPoint.nextMulti, checkPoint.nextMultiOffset));
  ereport(14, $c, 847, 'InitWalRecovery')?.(errmsg_internal("oldest unfrozen transaction ID: %u, in database %u", checkPoint.oldestXid, checkPoint.oldestXidDB));
  ereport(14, $c, 850, 'InitWalRecovery')?.(errmsg_internal("oldest MultiXactId: %u, in database %u", checkPoint.oldestMulti, checkPoint.oldestMultiDB));
  ereport(14, $c, 853, 'InitWalRecovery')?.(errmsg_internal("commit timestamp Xid oldest/newest: %u/%u", checkPoint.oldestCommitTsXid, checkPoint.newestCommitTsXid));
  if (!(Number(BigInt.asUintN(32, checkPoint.$m.getU64(checkPoint.$o + 32 /* nextXid.value */))) >= 3)) {
    throw ereport(24, $c, 858, 'InitWalRecovery')(errmsg("invalid next transaction ID"));
  }
  // sanity check
  if (checkPoint.redo > CheckPointLoc) {
    throw ereport(24, $c, 863, 'InitWalRecovery')(errmsg("invalid redo in checkpoint record"));
  }
  // Check whether we need to force recovery from WAL.  If it appears to
  // have been a clean shutdown and we did not have a recovery signal file,
  // then assume no recovery needed.
  if (checkPoint.redo < CheckPointLoc) {
    if (wasShutdown) {
      throw ereport(24, $c, 874, 'InitWalRecovery')(errmsg("invalid redo record in shutdown checkpoint"));
    }
    set_InRecovery(true);
  } else if (ControlFile.state !== DB_SHUTDOWNED) {
    set_InRecovery(true);
  } else if (ArchiveRecoveryRequested) {
    // force recovery due to presence of recovery signal file
    set_InRecovery(true);
  }
  // If recovery is needed, update our in-memory copy of pg_control to show
  // that we are recovering and to show the selected checkpoint as the place
  // we are starting from. We also mark pg_control with any minimum recovery
  // stop point obtained from a backup history file.
  //
  // We don't write the changes to disk yet, though. Only do that after
  // initializing various subsystems.
  if (InRecovery) {
    if (InArchiveRecovery) {
      ControlFile.state = DB_IN_ARCHIVE_RECOVERY;
    } else {
      ereport(15, $c, 903, 'InitWalRecovery')?.(errmsg("database system was not properly shut down; automatic recovery in progress"));
      if (recoveryTargetTLI > ControlFile.$m.getU32(ControlFile.$o + 48 /* checkPointCopy.ThisTimeLineID */)) {
        ereport(15, $c, 907, 'InitWalRecovery')?.(errmsg("crash recovery starts in timeline %u and has target timeline %u", ControlFile.$m.getU32(ControlFile.$o + 48 /* checkPointCopy.ThisTimeLineID */), recoveryTargetTLI));
      }
      ControlFile.state = DB_IN_CRASH_RECOVERY;
    }
    ControlFile.checkPoint = CheckPointLoc;
    setPlain(ControlFile.checkPointCopy, checkPoint, 96);
    if (InArchiveRecovery) {
      // initialize minRecoveryPoint if not set yet
      if (ControlFile.minRecoveryPoint < checkPoint.redo) {
        ControlFile.minRecoveryPoint = checkPoint.redo;
        ControlFile.minRecoveryPointTLI = checkPoint.ThisTimeLineID;
      }
    }
    // Set backupStartPoint if we're starting recovery from a base backup.
    //
    // Also set backupEndPoint and use minRecoveryPoint as the backup end
    // location if we're starting recovery from a base backup which was
    // taken from a standby. In this case, the database system status in
    // pg_control must indicate that the database was already in recovery.
    // Usually that will be DB_IN_ARCHIVE_RECOVERY but also can be
    // DB_SHUTDOWNED_IN_RECOVERY if recovery previously was interrupted
    // before reaching this point; e.g. because restore_command or
    // primary_conninfo were faulty.
    //
    // Any other state indicates that the backup somehow became corrupted
    // and we can't sensibly continue with recovery.
    if (haveBackupLabel) {
      ControlFile.backupStartPoint = checkPoint.redo;
      ControlFile.backupEndRequired = backupEndRequired;
      if (backupFromStandby[0]) {
        if (dbstate_at_startup !== DB_IN_ARCHIVE_RECOVERY && dbstate_at_startup !== DB_SHUTDOWNED_IN_RECOVERY) {
          throw ereport(22, $c, 950, 'InitWalRecovery')(errmsg("backup_label contains data inconsistent with control file"), errhint("This means that the backup is corrupted and you will have to use another backup for recovery."));
        }
        ControlFile.backupEndPoint = ControlFile.minRecoveryPoint;
      }
    }
  }
  // remember these, so that we know when we have reached consistency
  backupStartPoint = ControlFile.backupStartPoint;
  backupEndRequired = ControlFile.backupEndRequired;
  backupEndPoint = ControlFile.backupEndPoint;
  if (InArchiveRecovery) {
    minRecoveryPoint = ControlFile.minRecoveryPoint;
    minRecoveryPointTLI = ControlFile.minRecoveryPointTLI;
  } else {
    minRecoveryPoint = InvalidXLogRecPtr;
    minRecoveryPointTLI = 0;
  }
  // Start recovery assuming that the final record isn't lost.
  abortedRecPtr = InvalidXLogRecPtr;
  missingContrecPtr = InvalidXLogRecPtr;
  wasShutdown_ptr[0] = wasShutdown;
  haveBackupLabel_ptr[0] = haveBackupLabel;
  haveTblspcMap_ptr[0] = haveTblspcMap;
}

/**
 * See if there are any recovery signal files and if so, set state for
 * recovery.
 *
 * See if there is a recovery command file (recovery.conf), and if so
 * throw an ERROR since as of PG12 we no longer recognize that.
 */
export function readRecoverySignalFile(): void {
  if (Mode === BootstrapProcessing) {
    return;
  }
  const stat_buf = new stat_();
  // Check for old recovery API file: recovery.conf
  if (stat($("recovery.conf"), stat_buf) === 0) {
    throw ereport(22, $c, 1004, 'readRecoverySignalFile')(errcode_for_file_access(), errmsg("using recovery command file \"%s\" is not supported", "recovery.conf"));
  }
  // Remove unused .done file, if present. Ignore if absent.
  unlink($("recovery.done"));
  // Check for recovery signal files and if found, fsync them since they
  // represent server state information.  We don't sweat too much about the
  // possibility of fsync failure, however.
  if (stat($("standby.signal"), stat_buf) === 0) {
    let fd: number = 0;
    fd = BasicOpenFilePerm($("standby.signal"), O_RDWR | PG_BINARY, S_IRUSR | S_IWUSR);
    if (fd >= 0) {
      pg_fsync(fd);
      close(fd);
    }
    standby_signal_file_found = true;
  }
  if (stat($("recovery.signal"), stat_buf) === 0) {
    let fd: number = 0;
    fd = BasicOpenFilePerm($("recovery.signal"), O_RDWR | PG_BINARY, S_IRUSR | S_IWUSR);
    if (fd >= 0) {
      pg_fsync(fd);
      close(fd);
    }
    recovery_signal_file_found = true;
  }
  // If both signal files are present, standby signal file takes precedence.
  // If neither is present then we won't enter archive recovery.
  StandbyModeRequested = false;
  ArchiveRecoveryRequested = false;
  if (standby_signal_file_found) {
    StandbyModeRequested = true;
    ArchiveRecoveryRequested = true;
  } else if (recovery_signal_file_found) {
    StandbyModeRequested = false;
    ArchiveRecoveryRequested = true;
  } else {
    return;
  }
  // We don't support standby mode in standalone backends; that requires
  // other processes such as the WAL receiver to be alive.
  if (StandbyModeRequested && !IsUnderPostmaster) {
    throw ereport(22, $c, 1071, 'readRecoverySignalFile')(errcode(1088), errmsg("standby mode is not supported by single-user servers"));
  }
}

export function validateRecoveryParameters(): void {
  if (!ArchiveRecoveryRequested) {
    return;
  }
  // Check for compulsory parameters
  if (StandbyModeRequested) {
    if ((PrimaryConnInfo === null || strcmp(PrimaryConnInfo, $("")) === 0) && (recoveryRestoreCommand === null || strcmp(recoveryRestoreCommand, $("")) === 0)) {
      ereport(19, $c, 1089, 'validateRecoveryParameters')?.(errmsg("specified neither \"primary_conninfo\" nor \"restore_command\""), errhint("The database server will regularly poll the pg_wal subdirectory to check for files placed there."));
    }
  } else {
    if (recoveryRestoreCommand === null || strcmp(recoveryRestoreCommand, $("")) === 0) {
      throw ereport(22, $c, 1097, 'validateRecoveryParameters')(errcode(50856066), errmsg("must specify \"restore_command\" when standby mode is not enabled"));
    }
  }
  // Override any inconsistent requests. Note that this is a change of
  // behaviour in 9.5; prior to this we simply ignored a request to pause if
  // hot_standby = off, which was surprising behaviour.
  if (recoveryTargetAction === RECOVERY_TARGET_ACTION_PAUSE && !EnableHotStandby) {
    recoveryTargetAction = RECOVERY_TARGET_ACTION_SHUTDOWN;
  }
  // Final parsing of recovery_target_time string; see also
  // check_recovery_target_time().
  if (recoveryTarget === RECOVERY_TARGET_TIME) {
    recoveryTargetTime = DatumGetTimestampTz(DirectFunctionCall3Coll(timestamptz_in, 0, CStringGetDatum(recovery_target_time_string), ObjectIdGetDatum(0), Int32GetDatum(-1)));
  }
  // If user specified recovery_target_timeline, validate it or compute the
  // "latest" value.  We can't do this until after we've gotten the restore
  // command and set InArchiveRecovery, because we need to fetch timeline
  // history files from the archive.
  if (recoveryTargetTimeLineGoal === RECOVERY_TARGET_TIMELINE_NUMERIC) {
    const rtli: TimeLineID = recoveryTargetTLIRequested;
    // Timeline 1 does not have a history file, all else should
    if (rtli !== 1 && !existsTimeLineHistory(rtli)) {
      throw ereport(22, $c, 1135, 'validateRecoveryParameters')(errcode(50856066), errmsg("recovery target timeline %u does not exist", rtli));
    }
    recoveryTargetTLI = rtli;
  } else if (recoveryTargetTimeLineGoal === RECOVERY_TARGET_TIMELINE_LATEST) {
    // We start the "latest" search from pg_control's timeline
    recoveryTargetTLI = findNewestTimeLine(recoveryTargetTLI);
  } else {
    // else we just use the recoveryTargetTLI as already read from
    // ControlFile
  }
}

/**
 * read_backup_label: check to see if a backup_label file is present
 *
 * If we see a backup_label during recovery, we assume that we are recovering
 * from a backup dump file, and we therefore roll forward from the checkpoint
 * identified by the label file, NOT what pg_control says.  This avoids the
 * problem that pg_control might have been archived one or more checkpoints
 * later than the start of the dump, and so if we rely on it as the start
 * point, we will fail to restore a consistent database state.
 *
 * Returns true if a backup_label was found (and fills the checkpoint
 * location and TLI into *checkPointLoc and *backupLabelTLI, respectively);
 * returns false if not. If this backup_label came from a streamed backup,
 * *backupEndRequired is set to true. If this backup_label was created during
 * recovery, *backupFromStandby is set to true.
 *
 * Also sets the global variables RedoStartLSN and RedoStartTLI with the LSN
 * and TLI read from the backup file.
 */
export function read_backup_label(checkPointLoc: Arr<XLogRecPtr>, backupLabelTLI: Arr<TimeLineID>, backupEndRequired: Arr<boolean>, backupFromStandby: Arr<boolean>): boolean {
  const tli_from_walseg = [0];
  const tli_from_file = [0];
  let lfp: FILE = null;
  const ch = byteBox(0);
  const hi = [0];
  const lo = [0];
  // suppress possible uninitialized-variable warnings
  checkPointLoc[0] = InvalidXLogRecPtr;
  backupLabelTLI[0] = 0;
  backupEndRequired[0] = false;
  backupFromStandby[0] = false;
  // See if label file is present
  lfp = AllocateFile($("backup_label"), $("r"));
  if (lfp === null) {
    if (errno !== ENOENT) {
      throw ereport(22, $c, 1204, 'read_backup_label')(errcode_for_file_access(), errmsg("could not read file \"%s\": %m", "backup_label"));
    }
    return false; // it's not there, all is fine
  }
  const startxlogfilename = newBytes(64);
  // Read and parse the START WAL LOCATION and CHECKPOINT lines (this code
  // is pretty crude, but we are not expecting any variability in the file
  // format).
  if (fscanf(lfp, "START WAL LOCATION: %X/%08X (file %08X%16s)%c", hi, lo, tli_from_walseg, startxlogfilename, ch) !== 5 || ch.$m.i8[ch.$o] !== 10 /* \xa */) {
    throw ereport(22, $c, 1218, 'read_backup_label')(errcode(325), errmsg("invalid data in file \"%s\"", "backup_label"));
  }
  RedoStartLSN = Number(BigInt.asUintN(64, BigInt(hi[0]) << 32n) | BigInt(lo[0]));
  RedoStartTLI = tli_from_walseg[0];
  if (fscanf(lfp, "CHECKPOINT LOCATION: %X/%08X%c", hi, lo, ch) !== 3 || ch.$m.i8[ch.$o] !== 10 /* \xa */) {
    throw ereport(22, $c, 1225, 'read_backup_label')(errcode(325), errmsg("invalid data in file \"%s\"", "backup_label"));
  }
  checkPointLoc[0] = Number(BigInt.asUintN(64, BigInt(hi[0]) << 32n) | BigInt(lo[0]));
  backupLabelTLI[0] = tli_from_walseg[0];
  const backuptype = newBytes(20);
  // BACKUP METHOD lets us know if this was a typical backup ("streamed",
  // which could mean either pg_basebackup or the pg_backup_start/stop
  // method was used) or if this label came from somewhere else (the only
  // other option today being from pg_rewind).  If this was a streamed
  // backup then we know that we need to play through until we get to the
  // end of the WAL which was generated during the backup (at which point we
  // will have reached consistency and backupEndRequired will be reset to be
  // false).
  if (fscanf(lfp, "BACKUP METHOD: %19s\n", backuptype) === 1) {
    if (strcmp(backuptype, $("streamed")) === 0) {
      backupEndRequired[0] = true;
    }
  }
  const backupfrom = newBytes(20);
  // BACKUP FROM lets us know if this was from a primary or a standby.  If
  // it was from a standby, we'll double-check that the control file state
  // matches that of a standby.
  if (fscanf(lfp, "BACKUP FROM: %19s\n", backupfrom) === 1) {
    if (strcmp(backupfrom, $("standby")) === 0) {
      backupFromStandby[0] = true;
    }
  }
  const backuptime = newBytes(128);
  // Parse START TIME and LABEL. Those are not mandatory fields for recovery
  // but checking for their presence is useful for debugging and the next
  // sanity checks. Cope also with the fact that the result buffers have a
  // pre-allocated size, hence if the backup_label file has been generated
  // with strings longer than the maximum assumed here an incorrect parsing
  // happens. That's fine as only minor consistency checks are done
  // afterwards.
  if (fscanf(lfp, "START TIME: %127[^\n]\n", backuptime) === 1) {
    ereport(14, $c, 1268, 'read_backup_label')?.(errmsg_internal("backup time %s in file \"%s\"", backuptime, "backup_label"));
  }
  const backuplabel = newBytes(1024);
  if (fscanf(lfp, "LABEL: %1023[^\n]\n", backuplabel) === 1) {
    ereport(14, $c, 1273, 'read_backup_label')?.(errmsg_internal("backup label %s in file \"%s\"", backuplabel, "backup_label"));
  }
  // START TIMELINE is new as of 11. Its parsing is not mandatory, still use
  // it as a sanity check if present.
  if (fscanf(lfp, "START TIMELINE: %u\n", tli_from_file) === 1) {
    if (tli_from_walseg[0] !== tli_from_file[0]) {
      throw ereport(22, $c, 1284, 'read_backup_label')(errcode(325), errmsg("invalid data in file \"%s\"", "backup_label"), errdetail("Timeline ID parsed is %u, but expected %u.", tli_from_file[0], tli_from_walseg[0]));
    }
    ereport(14, $c, 1290, 'read_backup_label')?.(errmsg_internal("backup timeline %u in file \"%s\"", tli_from_file[0], "backup_label"));
  }
  if (fscanf(lfp, "INCREMENTAL FROM LSN: %X/%08X\n", hi, lo) > 0) {
    throw ereport(22, $c, 1296, 'read_backup_label')(errcode(325), errmsg("this is an incremental backup, not a data directory"), errhint("Use pg_combinebackup to reconstruct a valid data directory."));
  }
  if (ferror(lfp) !== 0 || FreeFile(lfp) !== 0) {
    throw ereport(22, $c, 1302, 'read_backup_label')(errcode_for_file_access(), errmsg("could not read file \"%s\": %m", "backup_label"));
  }
  return true;
}

/**
 * read_tablespace_map: check to see if a tablespace_map file is present
 *
 * If we see a tablespace_map file during recovery, we assume that we are
 * recovering from a backup dump file, and we therefore need to create symlinks
 * as per the information present in tablespace_map file.
 *
 * Returns true if a tablespace_map file was found (and fills *tablespaces
 * with a tablespaceinfo struct for each tablespace listed in the file);
 * returns false if not.
 */
export function read_tablespace_map(tablespaces: Arr<List>): boolean {
  let ti: tablespaceinfo = null;
  let lfp: FILE = null;
  let ch: number = 0;
  let i: number = 0;
  let n: number = 0;
  let was_backslash: boolean = false;
  // See if tablespace_map file is present
  lfp = AllocateFile($("tablespace_map"), $("r"));
  if (lfp === null) {
    if (errno !== ENOENT) {
      throw ereport(22, $c, 1339, 'read_tablespace_map')(errcode_for_file_access(), errmsg("could not read file \"%s\": %m", "tablespace_map"));
    }
    return false; // it's not there, all is fine
  }
  // Read and parse the link name and path lines from tablespace_map file
  // (this code is pretty crude, but we are not expecting any variability in
  // the file format).  De-escape any backslashes that were inserted.
  i = 0;
  was_backslash = false;
  const str = newBytes(1024);
  while ((ch = fgetc(lfp)) !== -1) {
    if (!was_backslash && (ch === 10 /* \xa */ || ch === 13 /* \xd */)) {
      const endp = [null] as Arr<Ptr>;
      if (i === 0) {
        continue;
      }
      // \r immediately followed by \n
      // The de-escaped line should contain an OID followed by exactly
      // one space followed by a path.  The path might start with
      // spaces, so don't be too liberal about parsing.
      str.$m.i8[str.$o + i] = 0 /* \x0 */;
      n = 0;
      while (str.$m.i8[str.$o + n] !== 0 && str.$m.i8[str.$o + n] !== 32 /* ' ' */) {
        n++;
      }
      if (n < 1 || n >= i - 1) {
        throw ereport(22, $c, 1372, 'read_tablespace_map')(errcode(325), errmsg("invalid data in file \"%s\"", "tablespace_map"));
      }
      str.$m.i8[str.$o + n++] = 0 /* \x0 */;
      ti = new tablespaceinfo();
      set_errno(0);
      ti.oid = strtoul(str, endp, 10) >>> 0;
      if (endp[0].$i8(0) !== 0 /* \x0 */ || errno === EINVAL || errno === ERANGE) {
        throw ereport(22, $c, 1381, 'read_tablespace_map')(errcode(325), errmsg("invalid data in file \"%s\"", "tablespace_map"));
      }
      ti.path = pstrdup(str.$add(n));
      tablespaces[0] = lappend(tablespaces[0], ti);
      i = 0;
      continue;
    } else if (!was_backslash && ch === 92 /* '\' */) {
      was_backslash = true;
    } else {
      if (i < 1023) {
        str.$m.i8[str.$o + i++] = toInt8(ch);
      }
      was_backslash = false;
    }
  }
  if (i !== 0 || was_backslash) {
    // last line not terminated?
    throw ereport(22, $c, 1401, 'read_tablespace_map')(errcode(325), errmsg("invalid data in file \"%s\"", "tablespace_map"));
  }
  if (ferror(lfp) !== 0 || FreeFile(lfp) !== 0) {
    throw ereport(22, $c, 1406, 'read_tablespace_map')(errcode_for_file_access(), errmsg("could not read file \"%s\": %m", "tablespace_map"));
  }
  return true;
}

/**
 * Finish WAL recovery.
 *
 * This does not close the 'xlogreader' yet, because in some cases the caller
 * still wants to re-read the last checkpoint record by calling
 * ReadCheckpointRecord().
 *
 * Returns the position of the last valid or applied record, after which new
 * WAL should be appended, information about why recovery was ended, and some
 * other things. See the EndOfWalRecoveryInfo struct for details.
 */
export function FinishWalRecovery(): EndOfWalRecoveryInfo {
  const result: EndOfWalRecoveryInfo = new EndOfWalRecoveryInfo();
  let lastRec: XLogRecPtr = 0;
  let lastRecTLI: TimeLineID = 0;
  let endOfLog: XLogRecPtr = 0;
  // Kill WAL receiver, if it's still running, before we continue to write
  // the startup checkpoint and aborted-contrecord records. It will trump
  // over these records and subsequent ones if it's still alive when we
  // start writing WAL.
  XLogShutdownWalRcv();
  // Shutdown the slot sync worker to drop any temporary slots acquired by
  // it and to prevent it from keep trying to fetch the failover slots.
  //
  // We do not update the 'synced' column in 'pg_replication_slots' system
  // view from true to false here, as any failed update could leave 'synced'
  // column false for some slots. This could cause issues during slot sync
  // after restarting the server as a standby. While updating the 'synced'
  // column after switching to the new timeline is an option, it does not
  // simplify the handling for the 'synced' column. Therefore, we retain the
  // 'synced' column as true after promotion as it may provide useful
  // information about the slot origin.
  ShutDownSlotSync();
  // We are now done reading the xlog from stream. Turn off streaming
  // recovery to force fetching the files (which would be required at end of
  // recovery, e.g., timeline history file) from archive or pg_wal.
  //
  // Note that standby mode must be turned off after killing WAL receiver,
  // i.e., calling XLogShutdownWalRcv().
  StandbyMode = false;
  // Determine where to start writing WAL next.
  //
  // Re-fetch the last valid or last applied record, so we can identify the
  // exact endpoint of what we consider the valid portion of WAL.  There may
  // be an incomplete continuation record after that, in which case
  // 'abortedRecPtr' and 'missingContrecPtr' are set and the caller will
  // write a special OVERWRITE_CONTRECORD message to mark that the rest of
  // it is intentionally missing.  See CreateOverwriteContrecordRecord().
  //
  // An important side-effect of this is to load the last page into
  // xlogreader. The caller uses it to initialize the WAL for writing.
  if (!InRecovery) {
    lastRec = CheckPointLoc;
    lastRecTLI = CheckPointTLI;
  } else {
    lastRec = XLogRecoveryCtl.lastReplayedReadRecPtr;
    lastRecTLI = XLogRecoveryCtl.lastReplayedTLI;
  }
  XLogPrefetcherBeginRead(xlogprefetcher, lastRec);
  ReadRecord(xlogprefetcher, PANIC, false, lastRecTLI);
  endOfLog = xlogreader.EndRecPtr;
  // Remember the TLI in the filename of the XLOG segment containing the
  // end-of-log.  It could be different from the timeline that endOfLog
  // nominally belongs to, if there was a timeline switch in that segment,
  // and we were reading the old WAL from a segment belonging to a higher
  // timeline.
  result.endOfLogTLI = xlogreader.seg.ws_tli;
  if (ArchiveRecoveryRequested) {
    // We are no longer in archive recovery state.
    //
    // We are now done reading the old WAL.  Turn off archive fetching if
    // it was active.
    InArchiveRecovery = false;
    // If the ending log segment is still open, close it (to avoid
    // problems on Windows with trying to rename or delete an open file).
    if (readFile >= 0) {
      close(readFile);
      readFile = -1;
    }
  }
  // Copy the last partial block to the caller, for initializing the WAL
  // buffer for appending new WAL.
  if (endOfLog % XLOG_BLCKSZ !== 0) {
    let page: Ptr = null;
    let len: number = 0;
    let pageBeginPtr: XLogRecPtr = 0;
    pageBeginPtr = endOfLog - endOfLog % XLOG_BLCKSZ;
    // Copy the valid part of the last block
    len = endOfLog % XLOG_BLCKSZ | 0;
    page = palloc(len);
    memcpy(page, xlogreader.readBuf, len);
    result.lastPageBeginPtr = pageBeginPtr;
    result.lastPage = page;
  } else {
    // There is no partial block to copy.
    result.lastPageBeginPtr = endOfLog;
    result.lastPage = null;
  }
  // Create a comment for the history file to explain why and where timeline
  // changed.
  result.recoveryStopReason = getRecoveryStopReason();
  result.lastRec = lastRec;
  result.lastRecTLI = lastRecTLI;
  result.endOfLog = endOfLog;
  result.abortedRecPtr = abortedRecPtr;
  result.missingContrecPtr = missingContrecPtr;
  result.standby_signal_file_found = standby_signal_file_found;
  result.recovery_signal_file_found = recovery_signal_file_found;
  return result;
}

/** Clean up the WAL reader and leftovers from restoring WAL from archive */
export function ShutdownWalRecovery(): void {
  // Final update of pg_stat_recovery_prefetch.
  XLogPrefetcherComputeStats(xlogprefetcher);
  // Shut down xlogreader
  if (readFile >= 0) {
    close(readFile);
    readFile = -1;
  }
  pfree(xlogreader.private_data);
  XLogReaderFree(xlogreader);
  XLogPrefetcherFree(xlogprefetcher);
  if (ArchiveRecoveryRequested) {
    const recoveryPath = newBytes(1024);
    // Since there might be a partial WAL segment named RECOVERYXLOG, get
    // rid of it.
    pg_snprintf(recoveryPath, MAXPGPATH, "pg_wal/RECOVERYXLOG");
    unlink(recoveryPath); // ignore any error
    // Get rid of any remaining recovered timeline-history file, too
    pg_snprintf(recoveryPath, MAXPGPATH, "pg_wal/RECOVERYHISTORY");
    unlink(recoveryPath); // ignore any error
  }
  // We don't need the latch anymore. It's not strictly necessary to disown
  // it, but let's do it for the sake of tidiness.
  if (ArchiveRecoveryRequested) {
    DisownLatch(XLogRecoveryCtl.recoveryWakeupLatch);
  }
}

/**
 * Perform WAL recovery.
 *
 * If the system was shut down cleanly, this is never called.
 */
export function PerformWalRecovery(): void {
  let record: XLogRecord = null;
  let reachedRecoveryTarget: boolean = false;
  const replayTLI = [0];
  // Initialize shared variables for tracking progress of WAL replay, as if
  // we had just replayed the record before the REDO location (or the
  // checkpoint record itself, if it's a shutdown checkpoint).
  spinOn(XLogRecoveryCtl.$m, XLogRecoveryCtl.$o + 96);
  if (RedoStartLSN < CheckPointLoc) {
    XLogRecoveryCtl.lastReplayedReadRecPtr = InvalidXLogRecPtr;
    XLogRecoveryCtl.lastReplayedEndRecPtr = RedoStartLSN;
    XLogRecoveryCtl.lastReplayedTLI = RedoStartTLI;
  } else {
    XLogRecoveryCtl.lastReplayedReadRecPtr = xlogreader.ReadRecPtr;
    XLogRecoveryCtl.lastReplayedEndRecPtr = xlogreader.EndRecPtr;
    XLogRecoveryCtl.lastReplayedTLI = CheckPointTLI;
  }
  XLogRecoveryCtl.replayEndRecPtr = XLogRecoveryCtl.lastReplayedEndRecPtr;
  XLogRecoveryCtl.replayEndTLI = XLogRecoveryCtl.lastReplayedTLI;
  XLogRecoveryCtl.recoveryLastXTime = 0n;
  XLogRecoveryCtl.currentChunkStartTime = 0n;
  XLogRecoveryCtl.recoveryPauseState = RECOVERY_NOT_PAUSED;
  spinOff(XLogRecoveryCtl.$m, XLogRecoveryCtl.$o + 96);
  // Also ensure XLogReceiptTime has a sane value
  XLogReceiptTime = GetCurrentTimestamp();
  // Let postmaster know we've started redo now, so that it can launch the
  // archiver if necessary.
  if (IsUnderPostmaster) {
    SendPostmasterSignal(PMSIGNAL_RECOVERY_STARTED);
  }
  // Allow read-only connections immediately if we're consistent already.
  CheckRecoveryConsistency();
  // Find the first record that logically follows the checkpoint --- it
  // might physically precede it, though.
  if (RedoStartLSN < CheckPointLoc) {
    // back up to find the record
    replayTLI[0] = RedoStartTLI;
    XLogPrefetcherBeginRead(xlogprefetcher, RedoStartLSN);
    record = ReadRecord(xlogprefetcher, PANIC, false, replayTLI[0]);
    // If a checkpoint record's redo pointer points back to an earlier
    // LSN, the record at that LSN should be an XLOG_CHECKPOINT_REDO
    // record.
    if (record.xl_rmid !== RM_XLOG_ID || (record.xl_info & ~XLR_INFO_MASK) !== XLOG_CHECKPOINT_REDO) {
      throw ereport(22, $c, 1685, 'PerformWalRecovery')(errmsg("unexpected record type found at redo point %X/%08X", shr64(xlogreader.ReadRecPtr, 32) >>> 0, xlogreader.ReadRecPtr >>> 0));
    }
  } else {
    // just have to read next record after CheckPoint
    replayTLI[0] = CheckPointTLI;
    record = ReadRecord(xlogprefetcher, LOG, false, replayTLI[0]);
  }
  if (record !== null) {
    let xtime: TimestampTz = 0n;
    const ru0 = new PGRUsage();
    pg_rusage_init(ru0);
    InRedo = true;
    RmgrStartup();
    ereport(15, $c, 1708, 'PerformWalRecovery')?.(errmsg("redo starts at %X/%08X", shr64(xlogreader.ReadRecPtr, 32) >>> 0, xlogreader.ReadRecPtr >>> 0));
    // Prepare to report progress of the redo phase.
    if (!StandbyMode) {
      begin_startup_progress_phase();
    }
    // main redo apply loop
    do {
      if (!StandbyMode) {
        {
          const secs = [0];
          const usecs = [0];
          if (has_startup_progress_timeout_expired(secs, usecs)) {
            ereport(15, $c, 1722, 'PerformWalRecovery')?.(errmsg("redo in progress, elapsed time: %ld.%02d s, current LSN: %X/%08X", secs[0], Math.trunc(usecs[0] / 10000), shr64(xlogreader.ReadRecPtr, 32) >>> 0, xlogreader.ReadRecPtr >>> 0));
          }
        }
      }
      // Handle interrupt signals of startup process
      ProcessStartupProcInterrupts();
      // Pause WAL replay, if requested by a hot-standby session via
      // SetRecoveryPause().
      //
      // Note that we intentionally don't take the info_lck spinlock
      // here.  We might therefore read a slightly stale value of the
      // recoveryPause flag, but it can't be very stale (no worse than
      // the last spinlock we did acquire).  Since a pause request is a
      // pretty asynchronous thing anyway, possibly responding to it one
      // WAL record later than we otherwise would is a minor issue, so
      // it doesn't seem worth adding another spinlock cycle to prevent
      // that.
      if (XLogRecoveryCtl.recoveryPauseState !== RECOVERY_NOT_PAUSED) {
        recoveryPausesHere(false);
      }
      // Have we reached our recovery target?
      if (recoveryStopsBefore(xlogreader)) {
        reachedRecoveryTarget = true;
        break;
      }
      // If we've been asked to lag the primary, wait on latch until
      // enough time has passed.
      if (recoveryApplyDelay(xlogreader)) {
        // We test for paused recovery again here. If user sets
        // delayed apply, it may be because they expect to pause
        // recovery in case of problems, so we must test again here
        // otherwise pausing during the delay-wait wouldn't work.
        if (XLogRecoveryCtl.recoveryPauseState !== RECOVERY_NOT_PAUSED) {
          recoveryPausesHere(false);
        }
      }
      // Apply the record
      ApplyWalRecord(xlogreader, record, replayTLI);
      // Wake up processes waiting for standby replay, write, or flush
      // LSN to reach current replay position.  Replay implies that the
      // WAL was already written and flushed to disk, so write and flush
      // waiters can be woken at the replay position too.
      WaitLSNWakeup(WAIT_LSN_TYPE_STANDBY_REPLAY, XLogRecoveryCtl.lastReplayedEndRecPtr);
      WaitLSNWakeup(WAIT_LSN_TYPE_STANDBY_WRITE, XLogRecoveryCtl.lastReplayedEndRecPtr);
      WaitLSNWakeup(WAIT_LSN_TYPE_STANDBY_FLUSH, XLogRecoveryCtl.lastReplayedEndRecPtr);
      // Exit loop if we reached inclusive recovery target
      if (recoveryStopsAfter(xlogreader)) {
        reachedRecoveryTarget = true;
        break;
      }
      // Else, try to fetch the next WAL record
      record = ReadRecord(xlogprefetcher, LOG, false, replayTLI[0]);
    } while (record !== null);
    // end of main redo apply loop
    if (reachedRecoveryTarget) {
      if (!reachedConsistency) {
        throw ereport(22, $c, 1824, 'PerformWalRecovery')(errmsg("requested recovery stop point is before consistent recovery point"));
      }
      // This is the last point where we can restart recovery with a new
      // recovery target, if we shutdown and begin again. After this,
      // Resource Managers may choose to do permanent corrective actions
      // at end of recovery.
      switch (recoveryTargetAction) {
        case RECOVERY_TARGET_ACTION_SHUTDOWN:
          // exit with special return code to request shutdown of
          // postmaster.  Log messages issued from postmaster.
          proc_exit(3);
        case RECOVERY_TARGET_ACTION_PAUSE:
          SetRecoveryPause(true);
          recoveryPausesHere(true);
          // drop into promote
        case RECOVERY_TARGET_ACTION_PROMOTE:
          break;
      }
    }
    RmgrCleanup();
    ereport(15, $c, 1857, 'PerformWalRecovery')?.(errmsg("redo done at %X/%08X system usage: %s", shr64(xlogreader.ReadRecPtr, 32) >>> 0, xlogreader.ReadRecPtr >>> 0, pg_rusage_show(ru0)));
    xtime = GetLatestXTime();
    if (xtime) {
      ereport(15, $c, 1863, 'PerformWalRecovery')?.(errmsg("last completed transaction was at log time %s", timestamptz_to_str(xtime)));
    }
    InRedo = false;
  } else {
    // there are no WAL records following the checkpoint
    ereport(15, $c, 1872, 'PerformWalRecovery')?.(errmsg("redo is not required"));
  }
  // This check is intentionally after the above log messages that indicate
  // how far recovery went.
  if (ArchiveRecoveryRequested && recoveryTarget !== RECOVERY_TARGET_UNSET && !reachedRecoveryTarget) {
    throw ereport(22, $c, 1883, 'PerformWalRecovery')(errcode(22), errmsg("recovery ended before configured recovery target was reached"));
  }
}

/** Subroutine of PerformWalRecovery, to apply one WAL record. */
export function ApplyWalRecord(xlogreader: XLogReaderState, record: XLogRecord, replayTLI: Arr<TimeLineID>): void {
  let switchedTLI: boolean = false;
  const errcallback = new ErrorContextCallback();
  // Setup error traceback support for ereport()
  errcallback.callback = rm_redo_error_callback;
  errcallback.arg = xlogreader;
  errcallback.previous = error_context_stack;
  set_error_context_stack(errcallback);
  // TransamVariables->nextXid must be beyond record's xid.
  AdvanceNextFullTransactionIdPastXid(record.xl_xid);
  // Before replaying this record, check if this record causes the current
  // timeline to change. The record is already considered to be part of the
  // new timeline, so we update replayTLI before replaying it. That's
  // important so that replayEndTLI, which is recorded as the minimum
  // recovery point's TLI if recovery stops after this record, is set
  // correctly.
  if (record.xl_rmid === RM_XLOG_ID) {
    let newReplayTLI: TimeLineID = replayTLI[0];
    let prevReplayTLI: TimeLineID = replayTLI[0];
    const info: number = (record.xl_info & ~XLR_INFO_MASK) & 0xff;
    if (info === XLOG_CHECKPOINT_SHUTDOWN) {
      const checkPoint = CheckPoint.alloc();
      memcpy(checkPoint, xlogreader.record.main_data, CheckPoint.$size);
      newReplayTLI = checkPoint.ThisTimeLineID;
      prevReplayTLI = checkPoint.PrevTimeLineID;
    } else if (info === XLOG_END_OF_RECOVERY) {
      const xlrec = xl_end_of_recovery.alloc();
      memcpy(xlrec, xlogreader.record.main_data, xl_end_of_recovery.$size);
      newReplayTLI = xlrec.ThisTimeLineID;
      prevReplayTLI = xlrec.PrevTimeLineID;
    }
    if (newReplayTLI !== replayTLI[0]) {
      // Check that it's OK to switch to this TLI
      checkTimeLineSwitch(xlogreader.EndRecPtr, newReplayTLI, prevReplayTLI, replayTLI[0]);
      // Following WAL records should be run with new TLI
      replayTLI[0] = newReplayTLI;
      switchedTLI = true;
    }
  }
  // Update shared replayEndRecPtr before replaying this record, so that
  // XLogFlush will update minRecoveryPoint correctly.
  spinOn(XLogRecoveryCtl.$m, XLogRecoveryCtl.$o + 96);
  XLogRecoveryCtl.replayEndRecPtr = xlogreader.EndRecPtr;
  XLogRecoveryCtl.replayEndTLI = replayTLI[0];
  spinOff(XLogRecoveryCtl.$m, XLogRecoveryCtl.$o + 96);
  // If we are attempting to enter Hot Standby mode, process XIDs we see
  if (standbyState >= STANDBY_INITIALIZED && record.xl_xid !== 0) {
    RecordKnownAssignedTransactionIds(record.xl_xid);
  }
  // Some XLOG record types that are related to recovery are processed
  // directly here, rather than in xlog_redo()
  if (record.xl_rmid === RM_XLOG_ID) {
    xlogrecovery_redo(xlogreader, replayTLI[0]);
  }
  // Now apply the WAL record itself
  GetRmgr(record.xl_rmid).rm_redo(xlogreader);
  // After redo, check whether the backup pages associated with the WAL
  // record are consistent with the existing pages. This check is done only
  // if consistency check is enabled for this record.
  if ((record.xl_info & XLR_CHECK_CONSISTENCY) !== 0) {
    verifyBackupPageConsistency(xlogreader);
  }
  // Pop the error context stack
  set_error_context_stack(errcallback.previous);
  // Update lastReplayedEndRecPtr after this record has been successfully
  // replayed.
  spinOn(XLogRecoveryCtl.$m, XLogRecoveryCtl.$o + 96);
  XLogRecoveryCtl.lastReplayedReadRecPtr = xlogreader.ReadRecPtr;
  XLogRecoveryCtl.lastReplayedEndRecPtr = xlogreader.EndRecPtr;
  XLogRecoveryCtl.lastReplayedTLI = replayTLI[0];
  spinOff(XLogRecoveryCtl.$m, XLogRecoveryCtl.$o + 96);
  // Wakeup walsenders:
  //
  // On the standby, the WAL is flushed first (which will only wake up
  // physical walsenders) and then applied, which will only wake up logical
  // walsenders.
  //
  // Indeed, logical walsenders on standby can't decode and send data until
  // it's been applied.
  //
  // Physical walsenders don't need to be woken up during replay unless
  // cascading replication is allowed and time line change occurred (so that
  // they can notice that they are on a new time line).
  //
  // That's why the wake up conditions are for:
  //
  //  - physical walsenders in case of new time line and cascade
  //    replication is allowed
  //  - logical walsenders in case cascade replication is allowed (could not
  //    be created otherwise)
  if (EnableHotStandby && max_wal_senders > 0) {
    WalSndWakeup(switchedTLI, true);
  }
  // If rm_redo called XLogRequestWalReceiverReply, then we wake up the
  // receiver so that it notices the updated lastReplayedEndRecPtr and sends
  // a reply to the primary.
  if (doRequestWalReceiverReply) {
    doRequestWalReceiverReply = false;
    WalRcvRequestApplyReply();
  }
  // Allow read-only connections if we're consistent now
  CheckRecoveryConsistency();
  // Is this a timeline switch?
  if (switchedTLI) {
    // Before we continue on the new timeline, clean up any (possibly
    // bogus) future WAL segments on the old timeline.
    RemoveNonParentXlogFiles(xlogreader.EndRecPtr, replayTLI[0]);
    // Reset the prefetcher.
    XLogPrefetchReconfigure();
  }
}

/**
 * Some XLOG RM record types that are directly related to WAL recovery are
 * handled here rather than in the xlog_redo()
 */
export function xlogrecovery_redo(record: XLogReaderState, replayTLI: TimeLineID): void {
  const info: number = (record.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  const lsn: XLogRecPtr = record.EndRecPtr;
  if (info === XLOG_OVERWRITE_CONTRECORD) {
    // Verify the payload of a XLOG_OVERWRITE_CONTRECORD record.
    const xlrec = xl_overwrite_contrecord.alloc();
    memcpy(xlrec, record.record.main_data, xl_overwrite_contrecord.$size);
    if (xlrec.overwritten_lsn !== record.overwrittenRecPtr) {
      throw elog(22, $c, 2070, 'xlogrecovery_redo')("mismatching overwritten LSN %X/%08X -> %X/%08X", shr64(xlrec.overwritten_lsn, 32) >>> 0, xlrec.overwritten_lsn >>> 0, shr64(record.overwrittenRecPtr, 32) >>> 0, record.overwrittenRecPtr >>> 0);
    }
    // We have safely skipped the aborted record
    abortedRecPtr = InvalidXLogRecPtr;
    missingContrecPtr = InvalidXLogRecPtr;
    ereport(15, $c, 2078, 'xlogrecovery_redo')?.(errmsg("successfully skipped missing contrecord at %X/%08X, overwritten at %s", shr64(xlrec.overwritten_lsn, 32) >>> 0, xlrec.overwritten_lsn >>> 0, timestamptz_to_str(xlrec.overwrite_time)));
    // Verifying the record should only happen once
    record.overwrittenRecPtr = InvalidXLogRecPtr;
  } else if (info === XLOG_BACKUP_END) {
    const startpoint = [0];
    startpoint[0] = peek(record.record.main_data, "un64");
    if (backupStartPoint === startpoint[0]) {
      // We have reached the end of base backup, the point where
      // pg_backup_stop() was done.  The data on disk is now consistent
      // (assuming we have also reached minRecoveryPoint).  Set
      // backupEndPoint to the current LSN, so that the next call to
      // CheckRecoveryConsistency() will notice it and do the
      // end-of-backup processing.
      elog(14, $c, 2102, 'xlogrecovery_redo')?.("end of backup record reached");
      backupEndPoint = lsn;
    } else {
      elog(14, $c, 2107, 'xlogrecovery_redo')?.("saw end-of-backup record for backup starting at %X/%08X, waiting for %X/%08X", shr64(startpoint[0], 32) >>> 0, startpoint[0] >>> 0, shr64(backupStartPoint, 32) >>> 0, backupStartPoint >>> 0);
    }
  }
}

/**
 * Verify that, in non-test mode, ./pg_tblspc doesn't contain any real
 * directories.
 *
 * Replay of database creation XLOG records for databases that were later
 * dropped can create fake directories in pg_tblspc.  By the time consistency
 * is reached these directories should have been removed; here we verify
 * that this did indeed happen.  This is to be called at the point where
 * consistent state is reached.
 *
 * allow_in_place_tablespaces turns the PANIC into a WARNING, which is
 * useful for testing purposes, and also allows for an escape hatch in case
 * things go south.
 */
export function CheckTablespaceDirectory(): void {
  let dir: DIR = null;
  let de: dirent = null;
  dir = AllocateDir($("pg_tblspc"));
  while ((de = ReadDir(dir, $("pg_tblspc"))) !== null) {
    // Skip entries of non-oid names
    if (strspn(de.d_name, $("0123456789")) !== strlen(de.d_name)) {
      continue;
    }
    const path = newBytes(1034);
    pg_snprintf(path, 1034, "%s/%s", "pg_tblspc", de.d_name);
    if (get_dirent_type(path, de, false, ERROR) !== PGFILETYPE_LNK) {
      ereport(allow_in_place_tablespaces ? 19 : 24, $c, 2144, 'CheckTablespaceDirectory')?.(errcode(16779816), errmsg("unexpected directory entry \"%s\" found in %s", de.d_name, "pg_tblspc"), errdetail("All directory entries in %s/ should be symbolic links.", "pg_tblspc"), errhint("Remove those directories, or set \"allow_in_place_tablespaces\" to ON transiently to let recovery complete."));
    }
  }
  FreeDir(dir);
}

/**
 * Checks if recovery has reached a consistent state. When consistency is
 * reached and we have a valid starting standby snapshot, tell postmaster
 * that it can start accepting read-only connections.
 */
export function CheckRecoveryConsistency(): void {
  let lastReplayedEndRecPtr: XLogRecPtr = 0;
  let lastReplayedTLI: TimeLineID = 0;
  // During crash recovery, we don't reach a consistent state until we've
  // replayed all the WAL.
  if (minRecoveryPoint === 0) {
    return;
  }
  // assume that we are called in the startup process, and hence don't need
  // a lock to read lastReplayedEndRecPtr
  lastReplayedEndRecPtr = XLogRecoveryCtl.lastReplayedEndRecPtr;
  lastReplayedTLI = XLogRecoveryCtl.lastReplayedTLI;
  // Have we reached the point where our base backup was completed?
  if (backupEndPoint !== 0 && backupEndPoint <= lastReplayedEndRecPtr) {
    const saveBackupStartPoint: XLogRecPtr = backupStartPoint;
    const saveBackupEndPoint: XLogRecPtr = backupEndPoint;
    elog(14, $c, 2191, 'CheckRecoveryConsistency')?.("end of backup reached");
    // We have reached the end of base backup, as indicated by pg_control.
    // Update the control file accordingly.
    ReachedEndOfBackup(lastReplayedEndRecPtr, lastReplayedTLI);
    backupStartPoint = InvalidXLogRecPtr;
    backupEndPoint = InvalidXLogRecPtr;
    backupEndRequired = false;
    ereport(15, $c, 2202, 'CheckRecoveryConsistency')?.(errmsg("completed backup recovery with redo LSN %X/%08X and end LSN %X/%08X", shr64(saveBackupStartPoint, 32) >>> 0, saveBackupStartPoint >>> 0, shr64(saveBackupEndPoint, 32) >>> 0, saveBackupEndPoint >>> 0));
  }
  // Have we passed our safe starting point? Note that minRecoveryPoint is
  // known to be incorrectly set if recovering from a backup, until the
  // XLOG_BACKUP_END arrives to advise us of the correct minRecoveryPoint.
  // All we know prior to that is that we're not consistent yet.
  if (!reachedConsistency && !backupEndRequired && minRecoveryPoint <= lastReplayedEndRecPtr) {
    // Check to see if the XLOG sequence contained any unresolved
    // references to uninitialized pages.
    XLogCheckInvalidPages();
    // Check that pg_tblspc doesn't contain any real directories. Replay
    // of Database/CREATE_* records may have created fictitious tablespace
    // directories that should have been removed by the time consistency
    // was reached.
    CheckTablespaceDirectory();
    reachedConsistency = true;
    SendPostmasterSignal(PMSIGNAL_RECOVERY_CONSISTENT);
    ereport(15, $c, 2233, 'CheckRecoveryConsistency')?.(errmsg("consistent recovery state reached at %X/%08X", shr64(lastReplayedEndRecPtr, 32) >>> 0, lastReplayedEndRecPtr >>> 0));
  }
  // Have we got a valid starting snapshot that will allow queries to be
  // run? If so, we can tell postmaster that the database is consistent now,
  // enabling connections.
  if (standbyState === STANDBY_SNAPSHOT_READY && !LocalHotStandbyActive && reachedConsistency && IsUnderPostmaster) {
    spinOn(XLogRecoveryCtl.$m, XLogRecoveryCtl.$o + 96);
    XLogRecoveryCtl.SharedHotStandbyActive = true;
    spinOff(XLogRecoveryCtl.$m, XLogRecoveryCtl.$o + 96);
    LocalHotStandbyActive = true;
    SendPostmasterSignal(PMSIGNAL_BEGIN_HOT_STANDBY);
  }
}

/** Error context callback for errors occurring during rm_redo(). */
export function rm_redo_error_callback(arg: any): void {
  const record: XLogReaderState = arg;
  const buf = new StringInfoData();
  initStringInfo(buf);
  xlog_outdesc(buf, record);
  xlog_block_info(buf, record);
  // translator: %s is a WAL record description
  errcontext_msg("WAL redo at %X/%08X for %s", shr64(record.ReadRecPtr, 32) >>> 0, record.ReadRecPtr >>> 0, buf.data);
  pfree(buf.data);
}

/**
 * Returns a string describing an XLogRecord, consisting of its identity
 * optionally followed by a colon, a space, and a further description.
 */
export function xlog_outdesc(buf: StringInfoData, record: XLogReaderState): void {
  const rmgr = GetRmgr(record.record.header.xl_rmid);
  const info: number = record.record.header.xl_info;
  let id: Ptr = null;
  appendStringInfoString(buf, rmgr.rm_name);
  appendStringInfoChar(buf, 47 /* \x2f */);
  id = rmgr.rm_identify(info);
  if (id === null) {
    appendStringInfo(buf, "UNKNOWN (%X): ", info & ~XLR_INFO_MASK);
  } else {
    appendStringInfo(buf, "%s: ", id);
  }
  rmgr.rm_desc(buf, record);
}

// WAL_DEBUG

/**
 * Returns a string giving information about all the blocks in an
 * XLogRecord.
 */
export function xlog_block_info(buf: StringInfoData, record: XLogReaderState): void {
  let block_id: number = 0;
  // decode block references
  for (block_id = 0; block_id <= record.record.max_block_id; block_id++) {
    const forknum = [0];
    const blk = [0];
    const rlocator = RelFileLocator.alloc();
    if (!XLogRecGetBlockTagExtended(record, block_id & 0xff, rlocator, forknum, blk, null)) {
      continue;
    }
    if ((forknum[0] | 0) !== MAIN_FORKNUM) {
      appendStringInfo(buf, "; blkref #%d: rel %u/%u/%u, fork %u, blk %u", block_id, rlocator.spcOid, rlocator.dbOid, rlocator.relNumber, forknum[0] | 0, blk[0]);
    } else {
      appendStringInfo(buf, "; blkref #%d: rel %u/%u/%u, blk %u", block_id, rlocator.spcOid, rlocator.dbOid, rlocator.relNumber, blk[0]);
    }
    if (record.record.blocks[block_id].has_image) {
      appendStringInfoString(buf, $(" FPW"));
    }
  }
}

/**
 * Check that it's OK to switch to new timeline during recovery.
 *
 * 'lsn' is the address of the shutdown checkpoint record we're about to
 * replay. (Currently, timeline can only change at a shutdown checkpoint).
 */
export function checkTimeLineSwitch(lsn: XLogRecPtr, newTLI: TimeLineID, prevTLI: TimeLineID, replayTLI: TimeLineID): void {
  // Check that the record agrees on what the current (old) timeline is
  if (prevTLI !== replayTLI) {
    throw ereport(24, $c, 2369, 'checkTimeLineSwitch')(errmsg("unexpected previous timeline ID %u (current timeline ID %u) in checkpoint record", prevTLI, replayTLI));
  }
  // The new timeline better be in the list of timelines we expect to see,
  // according to the timeline history. It should also not decrease.
  if (newTLI < replayTLI || !tliInHistory(newTLI, expectedTLEs)) {
    throw ereport(24, $c, 2378, 'checkTimeLineSwitch')(errmsg("unexpected timeline ID %u (after %u) in checkpoint record", newTLI, replayTLI));
  }
  // If we have not yet reached min recovery point, and we're about to
  // switch to a timeline greater than the timeline of the min recovery
  // point: trouble. After switching to the new timeline, we could not
  // possibly visit the min recovery point on the correct timeline anymore.
  // This can happen if there is a newer timeline in the archive that
  // branched before the timeline the min recovery point is on, and you
  // attempt to do PITR to the new timeline.
  if (minRecoveryPoint !== 0 && lsn < minRecoveryPoint && newTLI > minRecoveryPointTLI) {
    throw ereport(24, $c, 2394, 'checkTimeLineSwitch')(errmsg("unexpected timeline ID %u in checkpoint record, before reaching minimum recovery point %X/%08X on timeline %u", newTLI, shr64(minRecoveryPoint, 32) >>> 0, minRecoveryPoint >>> 0, minRecoveryPointTLI));
  }
  // Looks good
}

/**
 * Extract timestamp from WAL record.
 *
 * If the record contains a timestamp, returns true, and saves the timestamp
 * in *recordXtime. If the record type has no timestamp, returns false.
 * Currently, only transaction commit/abort records and restore points contain
 * timestamps.
 */
export function getRecordTimestamp(record: XLogReaderState, recordXtime: Arr<TimestampTz>): boolean {
  const info: number = (record.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  const xact_info: number = (info & XLOG_XACT_OPMASK) & 0xff;
  const rmid: number = record.record.header.xl_rmid;
  if (rmid === RM_XLOG_ID && info === XLOG_RESTORE_POINT) {
    recordXtime[0] = xl_restore_point.of(record.record.main_data).rp_time;
    return true;
  }
  if (rmid === RM_XACT_ID && (xact_info === XLOG_XACT_COMMIT || xact_info === XLOG_XACT_COMMIT_PREPARED)) {
    recordXtime[0] = xl_xact_commit.of(record.record.main_data).xact_time;
    return true;
  }
  if (rmid === RM_XACT_ID && (xact_info === XLOG_XACT_ABORT || xact_info === XLOG_XACT_ABORT_PREPARED)) {
    recordXtime[0] = xl_xact_abort.of(record.record.main_data).xact_time;
    return true;
  }
  return false;
}

/**
 * Checks whether the current buffer page and backup page stored in the
 * WAL record are consistent or not. Before comparing the two pages, a
 * masking can be applied to the pages to ignore certain areas like hint bits,
 * unused space between pd_lower and pd_upper among other things. This
 * function should be called once WAL replay has been completed for a
 * given record.
 */
export function verifyBackupPageConsistency(record: XLogReaderState): void {
  const rmgr = GetRmgr(record.record.header.xl_rmid);
  const forknum = [0];
  const blkno = [0];
  let block_id: number = 0;
  // Records with no backup blocks have no need for consistency checks.
  if (!(record.record.max_block_id >= 0)) {
    return;
  }
  const rlocator = RelFileLocator.alloc();
  for (block_id = 0; block_id <= record.record.max_block_id; block_id++) {
    let buf: Buffer = 0;
    let page: Ptr = null;
    if (!XLogRecGetBlockTagExtended(record, block_id & 0xff, rlocator, forknum, blkno, null)) {
      // WAL record doesn't contain a block reference with the given id.
      // Do nothing.
      continue;
    }
    // Blocks registered with REGBUF_NO_CHANGE may have no image, see
    // XLogRecordAssemble().  Nothing to compare for these.
    if (!record.record.blocks[block_id].has_image) {
      continue;
    }
    if (record.record.blocks[block_id].apply_image) {
      // WAL record has already applied the page, so bypass the
      // consistency check as that would result in comparing the full
      // page stored in the record with itself.
      continue;
    }
    // Read the contents from the current buffer and store it in a
    // temporary page.
    buf = XLogReadBufferExtended(setPlain(RelFileLocator.alloc(), rlocator, 12), forknum[0], blkno[0], RBM_NORMAL_NO_LOG, InvalidBuffer);
    if (!BufferIsValid(buf)) {
      continue;
    }
    LockBuffer(buf, BUFFER_LOCK_EXCLUSIVE);
    page = BufferGetPage(buf);
    // Take a copy of the local page where WAL has been applied to have a
    // comparison base before masking it...
    memcpy(replay_image_masked, page, BLCKSZ);
    // No need for this page anymore now that a copy is in.
    UnlockReleaseBuffer(buf);
    // If the block LSN is already ahead of this WAL record, we can't
    // expect contents to match.  This can happen if recovery is
    // restarted.
    if (PageGetLSN(replay_image_masked) > record.EndRecPtr) {
      continue;
    }
    // Read the contents from the backup copy, stored in WAL record and
    // store it in a temporary page. There is no need to allocate a new
    // page here, a local buffer is fine to hold its contents and a mask
    // can be directly applied on it.
    if (!RestoreBlockImage(record, block_id & 0xff, primary_image_masked)) {
      throw ereport(21, $c, 2531, 'verifyBackupPageConsistency')(errcode(2600), errmsg_internal("%s", record.errormsg_buf));
    }
    // If masking function is defined, mask both the primary and replay
    // images
    if (rmgr.rm_mask !== null) {
      rmgr.rm_mask(replay_image_masked, blkno[0]);
      rmgr.rm_mask(primary_image_masked, blkno[0]);
    }
    // Time to compare the primary and replay images.
    if (memcmp(replay_image_masked, primary_image_masked, BLCKSZ) !== 0) {
      throw elog(22, $c, 2548, 'verifyBackupPageConsistency')("inconsistent page found, rel %u/%u/%u, forknum %u, blkno %u", rlocator.spcOid, rlocator.dbOid, rlocator.relNumber, forknum[0] | 0, blkno[0]);
    }
  }
}

/**
 * For point-in-time recovery, this function decides whether we want to
 * stop applying the XLOG before the current record.
 *
 * Returns true if we are stopping, false otherwise. If stopping, some
 * information is saved in recoveryStopXid et al for use in annotating the
 * new timeline's history file.
 */
export function recoveryStopsBefore(record: XLogReaderState): boolean {
  let stopsHere: boolean = false;
  let xact_info: number = 0;
  let isCommit: boolean = false;
  const recordXtime = [0n];
  let recordXid: TransactionId = 0;
  // Ignore recovery target settings when not in archive recovery (meaning
  // we are in crash recovery).
  if (!ArchiveRecoveryRequested) {
    return false;
  }
  // Check if we should stop as soon as reaching consistency
  if (recoveryTarget === RECOVERY_TARGET_IMMEDIATE && reachedConsistency) {
    ereport(15, $c, 2583, 'recoveryStopsBefore')?.(errmsg("recovery stopping after reaching consistency"));
    recoveryStopAfter = false;
    recoveryStopXid = InvalidTransactionId;
    recoveryStopLSN = InvalidXLogRecPtr;
    recoveryStopTime = 0n;
    recoveryStopName.$m.i8[recoveryStopName.$o] = 0 /* \x0 */;
    return true;
  }
  // Check if target LSN has been reached
  if (recoveryTarget === RECOVERY_TARGET_LSN && !recoveryTargetInclusive && record.ReadRecPtr >= recoveryTargetLSN) {
    recoveryStopAfter = false;
    recoveryStopXid = InvalidTransactionId;
    recoveryStopLSN = record.ReadRecPtr;
    recoveryStopTime = 0n;
    recoveryStopName.$m.i8[recoveryStopName.$o] = 0 /* \x0 */;
    ereport(15, $c, 2604, 'recoveryStopsBefore')?.(errmsg("recovery stopping before WAL location (LSN) \"%X/%08X\"", shr64(recoveryStopLSN, 32) >>> 0, recoveryStopLSN >>> 0));
    return true;
  }
  // Otherwise we only consider stopping before COMMIT or ABORT records.
  if (record.record.header.xl_rmid !== RM_XACT_ID) {
    return false;
  }
  xact_info = (record.record.header.xl_info & XLOG_XACT_OPMASK) & 0xff;
  if (xact_info === XLOG_XACT_COMMIT) {
    isCommit = true;
    recordXid = record.record.header.xl_xid;
  } else if (xact_info === XLOG_XACT_COMMIT_PREPARED) {
    const xlrec: xl_xact_commit = xl_xact_commit.of(record.record.main_data);
    isCommit = true;
    const parsed = xl_xact_parsed_commit.alloc();
    ParseCommitRecord(record.record.header.xl_info, xlrec, parsed);
    recordXid = parsed.twophase_xid;
  } else if (xact_info === XLOG_XACT_ABORT) {
    isCommit = false;
    recordXid = record.record.header.xl_xid;
  } else if (xact_info === XLOG_XACT_ABORT_PREPARED) {
    const xlrec: xl_xact_abort = xl_xact_abort.of(record.record.main_data);
    isCommit = false;
    const parsed = xl_xact_parsed_abort.alloc();
    ParseAbortRecord(record.record.header.xl_info, xlrec, parsed);
    recordXid = parsed.twophase_xid;
  } else {
    return false;
  }
  if (recoveryTarget === RECOVERY_TARGET_XID && !recoveryTargetInclusive) {
    // There can be only one transaction end record with this exact
    // transactionid
    //
    // when testing for an xid, we MUST test for equality only, since
    // transactions are numbered in the order they start, not the order
    // they complete. A higher numbered xid will complete before you about
    // 50% of the time...
    stopsHere = recordXid === recoveryTargetXid;
  }
  // Note: we must fetch recordXtime regardless of recoveryTarget setting.
  // We don't expect getRecordTimestamp ever to fail, since we already know
  // this is a commit or abort record; but test its result anyway.
  if (getRecordTimestamp(record, recordXtime) && recoveryTarget === RECOVERY_TARGET_TIME) {
    // There can be many transactions that share the same commit time, so
    // we stop after the last one, if we are inclusive, or stop at the
    // first one if we are exclusive
    if (recoveryTargetInclusive) {
      stopsHere = recordXtime[0] > recoveryTargetTime;
    } else {
      stopsHere = recordXtime[0] >= recoveryTargetTime;
    }
  }
  if (stopsHere) {
    recoveryStopAfter = false;
    recoveryStopXid = recordXid;
    recoveryStopTime = recordXtime[0];
    recoveryStopLSN = InvalidXLogRecPtr;
    recoveryStopName.$m.i8[recoveryStopName.$o] = 0 /* \x0 */;
    if (isCommit) {
      ereport(15, $c, 2694, 'recoveryStopsBefore')?.(errmsg("recovery stopping before commit of transaction %u, time %s", recoveryStopXid, timestamptz_to_str(recoveryStopTime)));
    } else {
      ereport(15, $c, 2701, 'recoveryStopsBefore')?.(errmsg("recovery stopping before abort of transaction %u, time %s", recoveryStopXid, timestamptz_to_str(recoveryStopTime)));
    }
  }
  return stopsHere;
}

/**
 * Same as recoveryStopsBefore, but called after applying the record.
 *
 * We also track the timestamp of the latest applied COMMIT/ABORT
 * record in XLogRecoveryCtl->recoveryLastXTime.
 */
export function recoveryStopsAfter(record: XLogReaderState): boolean {
  let info: number = 0;
  let xact_info: number = 0;
  let rmid: number = 0;
  const recordXtime = [0n];
  // Ignore recovery target settings when not in archive recovery (meaning
  // we are in crash recovery).
  if (!ArchiveRecoveryRequested) {
    return false;
  }
  info = (record.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  rmid = record.record.header.xl_rmid;
  // There can be many restore points that share the same name; we stop at
  // the first one.
  if (recoveryTarget === RECOVERY_TARGET_NAME && rmid === RM_XLOG_ID && info === XLOG_RESTORE_POINT) {
    let recordRestorePointData: xl_restore_point = null;
    recordRestorePointData = xl_restore_point.of(record.record.main_data);
    if (strcmp(recordRestorePointData.rp_name, recoveryTargetName) === 0) {
      recoveryStopAfter = true;
      recoveryStopXid = InvalidTransactionId;
      recoveryStopLSN = InvalidXLogRecPtr;
      getRecordTimestamp(record, globalRef(() => recoveryStopTime, (v) => { recoveryStopTime = v; }, "i64"));
      strlcpy(recoveryStopName, recordRestorePointData.rp_name, MAXFNAMELEN);
      ereport(15, $c, 2754, 'recoveryStopsAfter')?.(errmsg("recovery stopping at restore point \"%s\", time %s", recoveryStopName, timestamptz_to_str(recoveryStopTime)));
      return true;
    }
  }
  // Check if the target LSN has been reached
  if (recoveryTarget === RECOVERY_TARGET_LSN && recoveryTargetInclusive && record.ReadRecPtr >= recoveryTargetLSN) {
    recoveryStopAfter = true;
    recoveryStopXid = InvalidTransactionId;
    recoveryStopLSN = record.ReadRecPtr;
    recoveryStopTime = 0n;
    recoveryStopName.$m.i8[recoveryStopName.$o] = 0 /* \x0 */;
    ereport(15, $c, 2772, 'recoveryStopsAfter')?.(errmsg("recovery stopping after WAL location (LSN) \"%X/%08X\"", shr64(recoveryStopLSN, 32) >>> 0, recoveryStopLSN >>> 0));
    return true;
  }
  if (rmid !== RM_XACT_ID) {
    return false;
  }
  xact_info = (info & XLOG_XACT_OPMASK) & 0xff;
  if (xact_info === XLOG_XACT_COMMIT || xact_info === XLOG_XACT_COMMIT_PREPARED || xact_info === XLOG_XACT_ABORT || xact_info === XLOG_XACT_ABORT_PREPARED) {
    let recordXid: TransactionId = 0;
    // Update the last applied transaction timestamp
    if (getRecordTimestamp(record, recordXtime)) {
      SetLatestXTime(recordXtime[0]);
    }
    // Extract the XID of the committed/aborted transaction
    if (xact_info === XLOG_XACT_COMMIT_PREPARED) {
      const xlrec: xl_xact_commit = xl_xact_commit.of(record.record.main_data);
      const parsed = xl_xact_parsed_commit.alloc();
      ParseCommitRecord(record.record.header.xl_info, xlrec, parsed);
      recordXid = parsed.twophase_xid;
    } else if (xact_info === XLOG_XACT_ABORT_PREPARED) {
      const xlrec: xl_xact_abort = xl_xact_abort.of(record.record.main_data);
      const parsed = xl_xact_parsed_abort.alloc();
      ParseAbortRecord(record.record.header.xl_info, xlrec, parsed);
      recordXid = parsed.twophase_xid;
    } else {
      recordXid = record.record.header.xl_xid;
    }
    // There can be only one transaction end record with this exact
    // transactionid
    //
    // when testing for an xid, we MUST test for equality only, since
    // transactions are numbered in the order they start, not the order
    // they complete. A higher numbered xid will complete before you about
    // 50% of the time...
    if (recoveryTarget === RECOVERY_TARGET_XID && recoveryTargetInclusive && recordXid === recoveryTargetXid) {
      recoveryStopAfter = true;
      recoveryStopXid = recordXid;
      recoveryStopTime = recordXtime[0];
      recoveryStopLSN = InvalidXLogRecPtr;
      recoveryStopName.$m.i8[recoveryStopName.$o] = 0 /* \x0 */;
      if (xact_info === XLOG_XACT_COMMIT || xact_info === XLOG_XACT_COMMIT_PREPARED) {
        ereport(15, $c, 2839, 'recoveryStopsAfter')?.(errmsg("recovery stopping after commit of transaction %u, time %s", recoveryStopXid, timestamptz_to_str(recoveryStopTime)));
      } else if (xact_info === XLOG_XACT_ABORT || xact_info === XLOG_XACT_ABORT_PREPARED) {
        ereport(15, $c, 2847, 'recoveryStopsAfter')?.(errmsg("recovery stopping after abort of transaction %u, time %s", recoveryStopXid, timestamptz_to_str(recoveryStopTime)));
      }
      return true;
    }
  }
  // Check if we should stop as soon as reaching consistency
  if (recoveryTarget === RECOVERY_TARGET_IMMEDIATE && reachedConsistency) {
    ereport(15, $c, 2859, 'recoveryStopsAfter')?.(errmsg("recovery stopping after reaching consistency"));
    recoveryStopAfter = true;
    recoveryStopXid = InvalidTransactionId;
    recoveryStopTime = 0n;
    recoveryStopLSN = InvalidXLogRecPtr;
    recoveryStopName.$m.i8[recoveryStopName.$o] = 0 /* \x0 */;
    return true;
  }
  return false;
}

/**
 * Create a comment for the history file to explain why and where
 * timeline changed.
 */
export function getRecoveryStopReason(): Ptr {
  const reason = newBytes(200);
  if (recoveryTarget === RECOVERY_TARGET_XID) {
    pg_snprintf(reason, 200, "%s transaction %u", recoveryStopAfter ? $("after") : $("before"), recoveryStopXid);
  } else if (recoveryTarget === RECOVERY_TARGET_TIME) {
    pg_snprintf(reason, 200, "%s %s\n", recoveryStopAfter ? $("after") : $("before"), timestamptz_to_str(recoveryStopTime));
  } else if (recoveryTarget === RECOVERY_TARGET_LSN) {
    pg_snprintf(reason, 200, "%s LSN %X/%08X\n", recoveryStopAfter ? $("after") : $("before"), shr64(recoveryStopLSN, 32) >>> 0, recoveryStopLSN >>> 0);
  } else if (recoveryTarget === RECOVERY_TARGET_NAME) {
    pg_snprintf(reason, 200, "at restore point \"%s\"", recoveryStopName);
  } else if (recoveryTarget === RECOVERY_TARGET_IMMEDIATE) {
    pg_snprintf(reason, 200, "reached consistency");
  } else {
    pg_snprintf(reason, 200, "no recovery target specified");
  }
  return pstrdup(reason);
}

/**
 * Wait until shared recoveryPauseState is set to RECOVERY_NOT_PAUSED.
 *
 * endOfRecovery is true if the recovery target is reached and
 * the paused state starts at the end of recovery because of
 * recovery_target_action=pause, and false otherwise.
 */
export function recoveryPausesHere(endOfRecovery: boolean): void {
  // Don't pause unless users can connect!
  if (!LocalHotStandbyActive) {
    return;
  }
  // Don't pause after standby promotion has been triggered
  if (LocalPromoteIsTriggered) {
    return;
  }
  if (endOfRecovery) {
    ereport(15, $c, 2928, 'recoveryPausesHere')?.(errmsg("pausing at the end of recovery"), errhint("Execute pg_wal_replay_resume() to promote."));
  } else {
    ereport(15, $c, 2932, 'recoveryPausesHere')?.(errmsg("recovery has paused"), errhint("Execute pg_wal_replay_resume() to continue."));
  }
  // loop until recoveryPauseState is set to RECOVERY_NOT_PAUSED
  while (GetRecoveryPauseState() !== RECOVERY_NOT_PAUSED) {
    ProcessStartupProcInterrupts();
    if (CheckForStandbyTrigger()) {
      return;
    }
    // If recovery pause is requested then set it paused.  While we are in
    // the loop, user might resume and pause again so set this every time.
    ConfirmRecoveryPaused();
    // We wait on a condition variable that will wake us as soon as the
    // pause ends, but we use a timeout so we can check the above exit
    // condition periodically too.
    ConditionVariableTimedSleep(XLogRecoveryCtl.recoveryNotPausedCV, 1000, WAIT_EVENT_RECOVERY_PAUSE);
  }
  ConditionVariableCancelSleep();
}

/**
 * When recovery_min_apply_delay is set, we wait long enough to make sure
 * certain record types are applied at least that interval behind the primary.
 *
 * Returns true if we waited.
 *
 * Note that the delay is calculated between the WAL record log time and
 * the current time on standby. We would prefer to keep track of when this
 * standby received each WAL record, which would allow a more consistent
 * approach and one not affected by time synchronisation issues, but that
 * is significantly more effort and complexity for little actual gain in
 * usability.
 */
export function recoveryApplyDelay(record: XLogReaderState): boolean {
  let xact_info: number = 0;
  const xtime = [0n];
  let delayUntil: TimestampTz = 0n;
  let msecs: number = 0;
  // nothing to do if no delay configured
  if (recovery_min_apply_delay <= 0) {
    return false;
  }
  // no delay is applied on a database not yet consistent
  if (!reachedConsistency) {
    return false;
  }
  // nothing to do if crash recovery is requested
  if (!ArchiveRecoveryRequested) {
    return false;
  }
  // Is it a COMMIT record?
  //
  // We deliberately choose not to delay aborts since they have no effect on
  // MVCC. We already allow replay of records that don't have a timestamp,
  // so there is already opportunity for issues caused by early conflicts on
  // standbys.
  if (record.record.header.xl_rmid !== RM_XACT_ID) {
    return false;
  }
  xact_info = (record.record.header.xl_info & XLOG_XACT_OPMASK) & 0xff;
  if (xact_info !== XLOG_XACT_COMMIT && xact_info !== XLOG_XACT_COMMIT_PREPARED) {
    return false;
  }
  if (!getRecordTimestamp(record, xtime)) {
    return false;
  }
  delayUntil = BigInt.asIntN(64, xtime[0] + BigInt.asIntN(64, BigInt(recovery_min_apply_delay) * 1000n));
  // Exit without arming the latch if it's already past time to apply this
  // record
  msecs = TimestampDifferenceMilliseconds(GetCurrentTimestamp(), delayUntil);
  if (msecs <= 0) {
    return false;
  }
  while (true) {
    ResetLatch(XLogRecoveryCtl.recoveryWakeupLatch);
    // This might change recovery_min_apply_delay.
    ProcessStartupProcInterrupts();
    if (CheckForStandbyTrigger()) {
      break;
    }
    // Recalculate delayUntil as recovery_min_apply_delay could have
    // changed while waiting in this loop.
    delayUntil = BigInt.asIntN(64, xtime[0] + BigInt.asIntN(64, BigInt(recovery_min_apply_delay) * 1000n));
    // Wait for difference between GetCurrentTimestamp() and delayUntil.
    msecs = TimestampDifferenceMilliseconds(GetCurrentTimestamp(), delayUntil);
    if (msecs <= 0) {
      break;
    }
    elog(13, $c, 3048, 'recoveryApplyDelay')?.("recovery apply delay %ld milliseconds", msecs);
    WaitLatch(XLogRecoveryCtl.recoveryWakeupLatch, WL_LATCH_SET | WL_TIMEOUT | WL_EXIT_ON_PM_DEATH, msecs, WAIT_EVENT_RECOVERY_APPLY_DELAY);
  }
  return true;
}

/** Get the current state of the recovery pause request. */
export function GetRecoveryPauseState(): RecoveryPauseState {
  let state_: RecoveryPauseState = 0;
  spinOn(XLogRecoveryCtl.$m, XLogRecoveryCtl.$o + 96);
  state_ = XLogRecoveryCtl.recoveryPauseState;
  spinOff(XLogRecoveryCtl.$m, XLogRecoveryCtl.$o + 96);
  return state_;
}

/**
 * Set the recovery pause state.
 *
 * If recovery pause is requested then sets the recovery pause state to
 * 'pause requested' if it is not already 'paused'.  Otherwise, sets it
 * to 'not paused' to resume the recovery.  The recovery pause will be
 * confirmed by the ConfirmRecoveryPaused.
 */
export function SetRecoveryPause(recoveryPause: boolean): void {
  spinOn(XLogRecoveryCtl.$m, XLogRecoveryCtl.$o + 96);
  if (!recoveryPause) {
    XLogRecoveryCtl.recoveryPauseState = RECOVERY_NOT_PAUSED;
  } else if (XLogRecoveryCtl.recoveryPauseState === RECOVERY_NOT_PAUSED) {
    XLogRecoveryCtl.recoveryPauseState = RECOVERY_PAUSE_REQUESTED;
  }
  spinOff(XLogRecoveryCtl.$m, XLogRecoveryCtl.$o + 96);
  if (!recoveryPause) {
    ConditionVariableBroadcast(XLogRecoveryCtl.recoveryNotPausedCV);
  }
}

/**
 * Confirm the recovery pause by setting the recovery pause state to
 * RECOVERY_PAUSED.
 */
export function ConfirmRecoveryPaused(): void {
  // If recovery pause is requested then set it paused
  spinOn(XLogRecoveryCtl.$m, XLogRecoveryCtl.$o + 96);
  if (XLogRecoveryCtl.recoveryPauseState === RECOVERY_PAUSE_REQUESTED) {
    XLogRecoveryCtl.recoveryPauseState = RECOVERY_PAUSED;
  }
  spinOff(XLogRecoveryCtl.$m, XLogRecoveryCtl.$o + 96);
}

/**
 * Attempt to read the next XLOG record.
 *
 * Before first call, the reader needs to be positioned to the first record
 * by calling XLogPrefetcherBeginRead().
 *
 * If no valid record is available, returns NULL, or fails if emode is PANIC.
 * (emode must be either PANIC, LOG). In standby mode, retries until a valid
 * record is available.
 */
export function ReadRecord(xlogprefetcher: XLogPrefetcher, emode: number, fetching_ckpt: boolean, replayTLI: TimeLineID): XLogRecord {
  let record: XLogRecord = null;
  const xlogreader: XLogReaderState = XLogPrefetcherGetReader(xlogprefetcher);
  const private_: XLogPageReadPrivate = xlogreader.private_data;
  // Pass through parameters to XLogPageRead
  private_.fetching_ckpt = fetching_ckpt;
  private_.emode = emode;
  private_.randAccess = xlogreader.ReadRecPtr === 0;
  private_.replayTLI = replayTLI;
  // This is the first attempt to read this page.
  lastSourceFailed = false;
  for (;;) {
    const errormsg = [null] as Arr<Ptr>;
    record = XLogPrefetcherReadRecord(xlogprefetcher, errormsg);
    if (record === null) {
      // When we find that WAL ends in an incomplete record, keep track
      // of that record.  After recovery is done, we'll write a record
      // to indicate to downstream WAL readers that that portion is to
      // be ignored.
      //
      // However, when ArchiveRecoveryRequested = true, we're going to
      // switch to a new timeline at the end of recovery. We will only
      // copy WAL over to the new timeline up to the end of the last
      // complete record, so if we did this, we would later create an
      // overwrite contrecord in the wrong place, breaking everything.
      if (!ArchiveRecoveryRequested && xlogreader.abortedRecPtr !== 0) {
        abortedRecPtr = xlogreader.abortedRecPtr;
        missingContrecPtr = xlogreader.missingContrecPtr;
      }
      if (readFile >= 0) {
        close(readFile);
        readFile = -1;
      }
      // We only end up here without a message when XLogPageRead()
      // failed - in that case we already logged something. In
      // StandbyMode that only happens if we have been triggered, so we
      // shouldn't loop anymore in that case.
      if (errormsg[0]) {
        ereport(emode_for_corrupt_record(emode, xlogreader.EndRecPtr), $c, 3180, 'ReadRecord')?.(errmsg_internal("%s", errormsg[0]));
      }
      // already translated
    // Check page TLI is one of the expected values.
    } else if (!tliInHistory(xlogreader.latestPageTLI, expectedTLEs)) {
      let segno: XLogSegNo = 0;
      let offset: number = 0;
      segno = Math.trunc(xlogreader.latestPagePtr / wal_segment_size);
      offset = and64(xlogreader.latestPagePtr, wal_segment_size - 1) | 0;
      const fname = newBytes(64);
      XLogFileName(fname, xlogreader.seg.ws_tli, segno, wal_segment_size);
      ereport(emode_for_corrupt_record(emode, xlogreader.EndRecPtr), $c, 3198, 'ReadRecord')?.(errmsg("unexpected timeline ID %u in WAL segment %s, LSN %X/%08X, offset %u", xlogreader.latestPageTLI, fname, shr64(xlogreader.latestPagePtr, 32) >>> 0, xlogreader.latestPagePtr >>> 0, offset));
      record = null;
    }
    if (record) {
      // Great, got a record
      return record;
    } else {
      // No valid record available from this source
      lastSourceFailed = true;
      // If archive recovery was requested, but we were still doing
      // crash recovery, switch to archive recovery and retry using the
      // offline archive. We have now replayed all the valid WAL in
      // pg_wal, so we are presumably now consistent.
      //
      // We require that there's at least some valid WAL present in
      // pg_wal, however (!fetching_ckpt).  We could recover using the
      // WAL from the archive, even if pg_wal is completely empty, but
      // we'd have no idea how far we'd have to replay to reach
      // consistency.  So err on the safe side and give up.
      if (!InArchiveRecovery && ArchiveRecoveryRequested && !fetching_ckpt) {
        ereport(14, $c, 3232, 'ReadRecord')?.(errmsg_internal("reached end of WAL in pg_wal, entering archive recovery"));
        InArchiveRecovery = true;
        if (StandbyModeRequested) {
          EnableStandbyMode();
        }
        SwitchIntoArchiveRecovery(xlogreader.EndRecPtr, replayTLI);
        minRecoveryPoint = xlogreader.EndRecPtr;
        minRecoveryPointTLI = replayTLI;
        CheckRecoveryConsistency();
        // Before we retry, reset lastSourceFailed and currentSource
        // so that we will check the archive next.
        lastSourceFailed = false;
        currentSource = XLOG_FROM_ANY;
        continue;
      }
      // In standby mode, loop back to retry. Otherwise, give up.
      if (StandbyMode && !CheckForStandbyTrigger()) {
        continue;
      } else {
        return null;
      }
    }
  }
}

/**
 * Read the XLOG page containing targetPagePtr into readBuf (if not read
 * already).  Returns number of bytes read, if the page is read successfully,
 * or XLREAD_FAIL in case of errors.  When errors occur, they are ereport'ed,
 * but only if they have not been previously reported.
 *
 * See XLogReaderRoutine.page_read for more details.
 *
 * While prefetching, xlogreader->nonblocking may be set.  In that case,
 * returns XLREAD_WOULDBLOCK if we'd otherwise have to wait for more WAL.
 *
 * This is responsible for restoring files from archive as needed, as well
 * as for waiting for the requested WAL record to arrive in standby mode.
 *
 * xlogreader->private_data->emode specifies the log level used for reporting
 * "file not found" or "end of WAL" situations in archive recovery, or in
 * standby mode when promotion is triggered. If set to WARNING or below,
 * XLogPageRead() returns XLREAD_FAIL in those situations, on higher log
 * levels the ereport() won't return.
 *
 * In standby mode, if after a successful return of XLogPageRead() the
 * caller finds the record it's interested in to be broken, it should
 * ereport the error with the level determined by
 * emode_for_corrupt_record(), and then set lastSourceFailed
 * and call XLogPageRead() again with the same arguments. This lets
 * XLogPageRead() to try fetching the record from another source, or to
 * sleep and retry.
 */
export function XLogPageRead(xlogreader: XLogReaderState, targetPagePtr: XLogRecPtr, reqLen: number, targetRecPtr: XLogRecPtr, readBuf: Ptr): number {
  let private_: XLogPageReadPrivate = null;
  let emode: number = 0;
  let targetPageOff: number = 0;
  let targetSegNo: XLogSegNo = 0;
  let r: number = 0;
  let io_start: instr_time;
  private_ = xlogreader.private_data;
  emode = private_.emode;
  io_start = new instr_time();
  targetSegNo = Math.trunc(targetPagePtr / wal_segment_size);
  targetPageOff = and64(targetPagePtr, wal_segment_size - 1) >>> 0;
  // See if we need to switch to a new segment because the requested record
  // is not in the currently open one.
  if (readFile >= 0 && Math.trunc(targetPagePtr / wal_segment_size) !== readSegNo) {
    // Request a restartpoint if we've replayed too much xlog since the
    // last one.
    if (ArchiveRecoveryRequested && IsUnderPostmaster) {
      if (XLogCheckpointNeeded(readSegNo)) {
        GetRedoRecPtr();
        if (XLogCheckpointNeeded(readSegNo)) {
          RequestCheckpoint(CHECKPOINT_CAUSE_XLOG);
        }
      }
    }
    close(readFile);
    readFile = -1;
    readSource = XLOG_FROM_ANY;
  }
  readSegNo = Math.trunc(targetPagePtr / wal_segment_size);
  retry$again: for (;;) {
    next_record_is_invalid: {
      // See if we need to retrieve more data
      if (readFile < 0 || readSource === XLOG_FROM_STREAM && flushedUpto < targetPagePtr + reqLen) {
        if (readFile >= 0 && xlogreader.nonblocking && readSource === XLOG_FROM_STREAM && flushedUpto < targetPagePtr + reqLen) {
          return XLREAD_WOULDBLOCK;
        }
        switch (WaitForWALToBecomeAvailable(targetPagePtr + reqLen, private_.randAccess, private_.fetching_ckpt, targetRecPtr, private_.replayTLI, xlogreader.EndRecPtr, xlogreader.nonblocking) | 0) {
          case XLREAD_WOULDBLOCK:
            return XLREAD_WOULDBLOCK;
          case XLREAD_FAIL:
            if (readFile >= 0) {
              close(readFile);
            }
            readFile = -1;
            readLen = 0;
            readSource = XLOG_FROM_ANY;
            return XLREAD_FAIL;
          case XLREAD_SUCCESS:
            break;
        }
      }
      // At this point, we have the right segment open and if we're streaming we
      // know the requested record is in it.
      // If the current segment is being streamed from the primary, calculate
      // how much of the current page we have received already. We know the
      // requested record has been received, but this is for the benefit of
      // future calls, to allow quick exit at the top of this function.
      if (readSource === XLOG_FROM_STREAM) {
        if (Math.trunc(targetPagePtr / XLOG_BLCKSZ) !== Math.trunc(flushedUpto / XLOG_BLCKSZ)) {
          readLen = XLOG_BLCKSZ;
        } else {
          readLen = and64(flushedUpto, wal_segment_size - 1) - targetPageOff >>> 0;
        }
      } else {
        readLen = XLOG_BLCKSZ;
      }
      // Read the requested page
      readOff = targetPageOff;
      // Measure I/O timing when reading segment
      io_start.$set(pgstat_prepare_io_time(track_wal_io_timing));
      pgstat_report_wait_start(WAIT_EVENT_WAL_READ);
      r = pread(readFile, readBuf, XLOG_BLCKSZ, readOff) | 0;
      if (r !== XLOG_BLCKSZ) {
        const save_errno: number = errno;
        pgstat_report_wait_end();
        // Count I/O stats only for successful short reads
        if (r > 0) {
          pgstat_count_io_op_time(IOOBJECT_WAL, IOCONTEXT_NORMAL, IOOP_READ, io_start.$clone(), 1, r);
        }
        const fname = newBytes(64);
        XLogFileName(fname, curFileTLI, readSegNo, wal_segment_size);
        if (r < 0) {
          set_errno(save_errno);
          ereport(emode_for_corrupt_record(emode, targetPagePtr + reqLen), $c, 3417, 'XLogPageRead')?.(errcode_for_file_access(), errmsg("could not read from WAL segment %s, LSN %X/%08X, offset %u: %m", fname, shr64(targetPagePtr, 32) >>> 0, targetPagePtr >>> 0, readOff));
        } else {
          ereport(emode_for_corrupt_record(emode, targetPagePtr + reqLen), $c, 3424, 'XLogPageRead')?.(errcode(16779816), errmsg("could not read from WAL segment %s, LSN %X/%08X, offset %u: read %d of %zu", fname, shr64(targetPagePtr, 32) >>> 0, targetPagePtr >>> 0, readOff, r, 8192));
        }
        break next_record_is_invalid;
      }
      pgstat_report_wait_end();
      pgstat_count_io_op_time(IOOBJECT_WAL, IOCONTEXT_NORMAL, IOOP_READ, io_start.$clone(), 1, r);
      xlogreader.seg.ws_tli = curFileTLI;
      // Check the page header immediately, so that we can retry immediately if
      // it's not valid. This may seem unnecessary, because ReadPageInternal()
      // validates the page header anyway, and would propagate the failure up to
      // ReadRecord(), which would retry. However, there's a corner case with
      // continuation records, if a record is split across two pages such that
      // we would need to read the two pages from different sources across two
      // WAL segments.
      //
      // The first page is only available locally, in pg_wal, because it's
      // already been recycled on the primary. The second page, however, is not
      // present in pg_wal, and we should stream it from the primary. There is a
      // recycled WAL segment present in pg_wal, with garbage contents, however.
      // We would read the first page from the local WAL segment, but when
      // reading the second page, we would read the bogus, recycled, WAL
      // segment. If we didn't catch that case here, we would never recover,
      // because ReadRecord() would retry reading the whole record from the
      // beginning.
      //
      // Of course, this only catches errors in the page header, which is what
      // happens in the case of a recycled WAL segment. Other kinds of errors or
      // corruption still has the same problem. But this at least fixes the
      // common case, which can happen as part of normal operation.
      //
      // Validating the page header is cheap enough that doing it twice
      // shouldn't be a big deal from a performance point of view.
      //
      // When not in standby mode, an invalid page header should cause recovery
      // to end, not retry reading the page, so we don't need to validate the
      // page header here for the retry. Instead, ReadPageInternal() is
      // responsible for the validation.
      if (StandbyMode && targetPagePtr % wal_segment_size === 0 && !XLogReaderValidatePageHeader(xlogreader, targetPagePtr, readBuf)) {
        // Emit this error right now then retry this page immediately. Use
        // errmsg_internal() because the message was already translated.
        if (xlogreader.errormsg_buf.$i8(0)) {
          ereport(emode_for_corrupt_record(emode, xlogreader.EndRecPtr), $c, 3483, 'XLogPageRead')?.(errmsg_internal("%s", xlogreader.errormsg_buf));
        }
        // reset any error XLogReaderValidatePageHeader() might have set
        XLogReaderResetError(xlogreader);
        break next_record_is_invalid;
      }
      return readLen | 0;
    }
    // If we're reading ahead, give up fast.  Retries and error reporting will
    // be handled by a later read when recovery catches up to this point.
    if (xlogreader.nonblocking) {
      return XLREAD_WOULDBLOCK;
    }
    lastSourceFailed = true;
    if (readFile >= 0) {
      close(readFile);
    }
    readFile = -1;
    readLen = 0;
    readSource = XLOG_FROM_ANY;
    // In standby-mode, keep trying
    if (StandbyMode) {
      continue retry$again;
    } else {
      return XLREAD_FAIL;
    }
    break;
  }
}

/**
 * Open the WAL segment containing WAL location 'RecPtr'.
 *
 * The segment can be fetched via restore_command, or via walreceiver having
 * streamed the record, or it can already be present in pg_wal. Checking
 * pg_wal is mainly for crash recovery, but it will be polled in standby mode
 * too, in case someone copies a new segment directly to pg_wal. That is not
 * documented or recommended, though.
 *
 * If 'fetching_ckpt' is true, we're fetching a checkpoint record, and should
 * prepare to read WAL starting from RedoStartLSN after this.
 *
 * 'RecPtr' might not point to the beginning of the record we're interested
 * in, it might also point to the page or segment header. In that case,
 * 'tliRecPtr' is the position of the WAL record we're interested in. It is
 * used to decide which timeline to stream the requested WAL from.
 *
 * 'replayLSN' is the current replay LSN, so that if we scan for new
 * timelines, we can reject a switch to a timeline that branched off before
 * this point.
 *
 * If the record is not immediately available, the function returns XLREAD_FAIL
 * if we're not in standby mode. In standby mode, the function waits for it to
 * become available.
 *
 * When the requested record becomes available, the function opens the file
 * containing it (if not open already), and returns XLREAD_SUCCESS. When end
 * of standby mode is triggered by the user, and there is no more WAL
 * available, returns XLREAD_FAIL.
 *
 * If nonblocking is true, then give up immediately if we can't satisfy the
 * request, returning XLREAD_WOULDBLOCK instead of waiting.
 */
let WaitForWALToBecomeAvailable$last_fail_time: TimestampTz = 0n;

export function WaitForWALToBecomeAvailable(RecPtr: XLogRecPtr, randAccess: boolean, fetching_ckpt: boolean, tliRecPtr: XLogRecPtr, replayTLI: TimeLineID, replayLSN: XLogRecPtr, nonblocking: boolean): XLogPageReadResult {
  let now: TimestampTz = 0n;
  let streaming_reply_sent: boolean = false;
  // Standby mode is implemented by a state machine:
  //
  // 1. Read from either archive or pg_wal (XLOG_FROM_ARCHIVE), or just
  //   pg_wal (XLOG_FROM_PG_WAL)
  // 2. Check for promotion trigger request
  // 3. Read from primary server via walreceiver (XLOG_FROM_STREAM)
  // 4. Rescan timelines
  // 5. Sleep wal_retrieve_retry_interval milliseconds, and loop back to 1.
  //
  // Failure to read from the current source advances the state machine to
  // the next state.
  //
  // 'currentSource' indicates the current state. There are no currentSource
  // values for "check trigger", "rescan timelines", and "sleep" states,
  // those actions are taken when reading from the previous source fails, as
  // part of advancing to the next state.
  //
  // If standby mode is turned off while reading WAL from stream, we move
  // to XLOG_FROM_ARCHIVE and reset lastSourceFailed, to force fetching
  // the files (which would be required at end of recovery, e.g., timeline
  // history file) from archive or pg_wal. We don't need to kill WAL receiver
  // here because it's already stopped when standby mode is turned off at
  // the end of recovery.
  if (!InArchiveRecovery) {
    currentSource = XLOG_FROM_PG_WAL;
  } else if (currentSource === XLOG_FROM_ANY || !StandbyMode && currentSource === XLOG_FROM_STREAM) {
    lastSourceFailed = false;
    currentSource = XLOG_FROM_ARCHIVE;
  }
  for (;;) {
    const oldSource: number = currentSource;
    let startWalReceiver: boolean = false;
    // First check if we failed to read from the current source, and
    // advance the state machine if so. The failure to read might've
    // happened outside this function, e.g when a CRC check fails on a
    // record, or within this loop.
    if (lastSourceFailed) {
      // Don't allow any retry loops to occur during nonblocking
      // readahead.  Let the caller process everything that has been
      // decoded already first.
      if (nonblocking) {
        return 4294967294;
      }
      switch (currentSource) {
        case XLOG_FROM_ARCHIVE:
        case XLOG_FROM_PG_WAL:
          // Check to see if promotion is requested. Note that we do
          // this only after failure, so when you promote, we still
          // finish replaying as much as we can from archive and
          // pg_wal before failover.
          if (StandbyMode && CheckForStandbyTrigger()) {
            XLogShutdownWalRcv();
            return 4294967295;
          }
          // Not in standby mode, and we've now tried the archive
          // and pg_wal.
          if (!StandbyMode) {
            return 4294967295;
          }
          // Move to XLOG_FROM_STREAM state, and set to start a
          // walreceiver if necessary.
          currentSource = XLOG_FROM_STREAM;
          startWalReceiver = true;
          break;
        case XLOG_FROM_STREAM:
          // Failure while streaming. Most likely, we got here
          // because streaming replication was terminated, or
          // promotion was triggered. But we also get here if we
          // find an invalid record in the WAL streamed from the
          // primary, in which case something is seriously wrong.
          // There's little chance that the problem will just go
          // away, but PANIC is not good for availability either,
          // especially in hot standby mode. So, we treat that the
          // same as disconnection, and retry from archive/pg_wal
          // again. The WAL in the archive should be identical to
          // what was streamed, so it's unlikely that it helps, but
          // one can hope...
          // We should be able to move to XLOG_FROM_STREAM only in
          // standby mode.
          // Before we leave XLOG_FROM_STREAM state, make sure that
          // walreceiver is not active, so that it won't overwrite
          // WAL that we restore from archive.
          //
          // If walreceiver is actively streaming (or attempting to
          // connect), we must shut it down. However, if it's
          // already in WAITING state (e.g., due to timeline
          // divergence), we only need to reset the install flag to
          // allow archive restoration.
          if (WalRcvStreaming()) {
            XLogShutdownWalRcv();
          } else {
            // WALRCV_STOPPING state is a transient state while
            // the startup process is in ShutdownWalRcv().  It
            // should never appear here since we would be waiting
            // for the walreceiver to reach WALRCV_STOPPED in that
            // case.
            ResetInstallXLogFileSegmentActive();
          }
          // Before we sleep, re-scan for possible new timelines if
          // we were requested to recover to the latest timeline.
          if (recoveryTargetTimeLineGoal === RECOVERY_TARGET_TIMELINE_LATEST) {
            if (rescanLatestTimeLine(replayTLI, replayLSN)) {
              currentSource = XLOG_FROM_ARCHIVE;
              break;
            }
          }
          // XLOG_FROM_STREAM is the last state in our state
          // machine, so we've exhausted all the options for
          // obtaining the requested WAL. We're going to loop back
          // and retry from the archive, but if it hasn't been long
          // since last attempt, sleep wal_retrieve_retry_interval
          // milliseconds to avoid busy-waiting.
          now = GetCurrentTimestamp();
          if (!TimestampDifferenceExceeds(WaitForWALToBecomeAvailable$last_fail_time, now, wal_retrieve_retry_interval)) {
            let wait_time: number = 0;
            wait_time = wal_retrieve_retry_interval - TimestampDifferenceMilliseconds(WaitForWALToBecomeAvailable$last_fail_time, now);
            elog(15, $c, 3727, 'WaitForWALToBecomeAvailable')?.("waiting for WAL to become available at %X/%08X", shr64(RecPtr, 32) >>> 0, RecPtr >>> 0);
            // Do background tasks that might benefit us later.
            KnownAssignedTransactionIdsIdleMaintenance();
            WaitLatch(XLogRecoveryCtl.recoveryWakeupLatch, WL_LATCH_SET | WL_TIMEOUT | WL_EXIT_ON_PM_DEATH, wait_time, WAIT_EVENT_RECOVERY_RETRIEVE_RETRY_INTERVAL);
            ResetLatch(XLogRecoveryCtl.recoveryWakeupLatch);
            now = GetCurrentTimestamp();
            // Handle interrupt signals of startup process
            ProcessStartupProcInterrupts();
          }
          WaitForWALToBecomeAvailable$last_fail_time = now;
          currentSource = XLOG_FROM_ARCHIVE;
          break;
        default:
          throw elog(21, $c, 3749, 'WaitForWALToBecomeAvailable')("unexpected WAL source %d", currentSource);
      }
    } else if (currentSource === XLOG_FROM_PG_WAL) {
      // We just successfully read a file in pg_wal. We prefer files in
      // the archive over ones in pg_wal, so try the next file again
      // from the archive first.
      if (InArchiveRecovery) {
        currentSource = XLOG_FROM_ARCHIVE;
      }
    }
    if (currentSource !== oldSource) {
      elog(13, $c, 3764, 'WaitForWALToBecomeAvailable')?.("switched WAL source from %s to %s after %s", xlogSourceNames[oldSource], xlogSourceNames[currentSource], lastSourceFailed ? $("failure") : $("success"));
    }
    // We've now handled possible failure. Try to read from the chosen
    // source.
    lastSourceFailed = false;
    switch (currentSource) {
      case XLOG_FROM_ARCHIVE:
      case XLOG_FROM_PG_WAL:
        // WAL receiver must not be running when reading WAL from
        // archive or pg_wal.
        // Close any old file we might have open.
        if (readFile >= 0) {
          close(readFile);
          readFile = -1;
        }
        // Reset curFileTLI if random fetch.
        if (randAccess) {
          curFileTLI = 0;
        }
        // Try to restore the file from archive, or read an existing
        // file from pg_wal.
        readFile = XLogFileReadAnyTLI(readSegNo, currentSource === XLOG_FROM_ARCHIVE ? XLOG_FROM_ANY : currentSource);
        if (readFile >= 0) {
          return XLREAD_SUCCESS; // success!
        }
        // Nope, not found in archive or pg_wal.
        lastSourceFailed = true;
        break;
      case XLOG_FROM_STREAM:
        {
          let havedata: boolean = false;
          // We should be able to move to XLOG_FROM_STREAM only in
          // standby mode.
          // First, shutdown walreceiver if its restart has been
          // requested -- but no point if we're already slated for
          // starting it.
          if (pendingWalRcvRestart && !startWalReceiver) {
            XLogShutdownWalRcv();
            // Re-scan for possible new timelines if we were
            // requested to recover to the latest timeline.
            if (recoveryTargetTimeLineGoal === RECOVERY_TARGET_TIMELINE_LATEST) {
              rescanLatestTimeLine(replayTLI, replayLSN);
            }
            startWalReceiver = true;
          }
          pendingWalRcvRestart = false;
          // Launch walreceiver if needed.
          //
          // If fetching_ckpt is true, RecPtr points to the initial
          // checkpoint location. In that case, we use RedoStartLSN
          // as the streaming start position instead of RecPtr, so
          // that when we later jump backwards to start redo at
          // RedoStartLSN, we will have the logs streamed already.
          if (startWalReceiver && PrimaryConnInfo !== null && strcmp(PrimaryConnInfo, $("")) !== 0) {
            let ptr: XLogRecPtr = 0;
            let tli: TimeLineID = 0;
            if (fetching_ckpt) {
              ptr = RedoStartLSN;
              tli = RedoStartTLI;
            } else {
              ptr = RecPtr;
              // Use the record begin position to determine the
              // TLI, rather than the position we're reading.
              tli = tliOfPointInHistory(tliRecPtr, expectedTLEs);
              if (curFileTLI > 0 && tli < curFileTLI) {
                throw elog(21, $c, 3873, 'WaitForWALToBecomeAvailable')("according to history file, WAL location %X/%08X belongs to timeline %u, but previous recovered WAL file came from timeline %u", shr64(tliRecPtr, 32) >>> 0, tliRecPtr >>> 0, tli, curFileTLI);
              }
            }
            curFileTLI = tli;
            SetInstallXLogFileSegmentActive();
            RequestXLogStreaming(tli, ptr, PrimaryConnInfo, PrimarySlotName, wal_receiver_create_temp_slot);
            flushedUpto = InvalidXLogRecPtr;
          }
          // Check if WAL receiver is active or wait to start up.
          if (!WalRcvStreaming()) {
            lastSourceFailed = true;
            break;
          }
          // Walreceiver is active, so see if new data has arrived.
          //
          // We only advance XLogReceiptTime when we obtain fresh
          // WAL from walreceiver and observe that we had already
          // processed everything before the most recent "chunk"
          // that it flushed to disk.  In steady state where we are
          // keeping up with the incoming data, XLogReceiptTime will
          // be updated on each cycle. When we are behind,
          // XLogReceiptTime will not advance, so the grace time
          // allotted to conflicting queries will decrease.
          if (RecPtr < flushedUpto) {
            havedata = true;
          } else {
            const latestChunkStart = [0];
            flushedUpto = GetWalRcvFlushRecPtr(latestChunkStart, globalRef(() => receiveTLI, (v) => { receiveTLI = v; }, "u32"));
            if (RecPtr < flushedUpto && receiveTLI === curFileTLI) {
              havedata = true;
              if (latestChunkStart[0] <= RecPtr) {
                XLogReceiptTime = GetCurrentTimestamp();
                SetCurrentChunkStartTime(XLogReceiptTime);
              }
            } else {
              havedata = false;
            }
          }
          if (havedata) {
            // Great, streamed far enough.  Open the file if it's
            // not open already.  Also read the timeline history
            // file if we haven't initialized timeline history
            // yet; it should be streamed over and present in
            // pg_wal by now.  Use XLOG_FROM_STREAM so that source
            // info is set correctly and XLogReceiptTime isn't
            // changed.
            //
            // NB: We must set readTimeLineHistory based on
            // recoveryTargetTLI, not receiveTLI. Normally they'll
            // be the same, but if recovery_target_timeline is
            // 'latest' and archiving is configured, then it's
            // possible that we managed to retrieve one or more
            // new timeline history files from the archive,
            // updating recoveryTargetTLI.
            if (readFile < 0) {
              if (expectedTLEs === null) {
                expectedTLEs = readTimeLineHistory(recoveryTargetTLI);
              }
              readFile = XLogFileRead(readSegNo, receiveTLI, XLOG_FROM_STREAM, false);
            } else {
              // just make sure source info is correct...
              readSource = XLOG_FROM_STREAM;
              XLogReceiptSource = XLOG_FROM_STREAM;
              return XLREAD_SUCCESS;
            }
            break;
          }
          // In nonblocking mode, return rather than sleeping.
          if (nonblocking) {
            return 4294967294;
          }
          // Data not here yet. Check for trigger, then wait for
          // walreceiver to wake us up when new WAL arrives.
          if (CheckForStandbyTrigger()) {
            // Note that we don't return XLREAD_FAIL immediately
            // here. After being triggered, we still want to
            // replay all the WAL that was already streamed. It's
            // in pg_wal now, so we just treat this as a failure,
            // and the state machine will move on to replay the
            // streamed WAL from pg_wal, and then recheck the
            // trigger and exit replay.
            lastSourceFailed = true;
            break;
          }
          // Since we have replayed everything we have received so
          // far and are about to start waiting for more WAL, let's
          // tell the upstream server our replay location now so
          // that pg_stat_replication doesn't show stale
          // information.
          if (!streaming_reply_sent) {
            WalRcvRequestApplyReply();
            streaming_reply_sent = true;
          }
          // Do any background tasks that might benefit us later.
          KnownAssignedTransactionIdsIdleMaintenance();
          // Update pg_stat_recovery_prefetch before sleeping.
          XLogPrefetcherComputeStats(xlogprefetcher);
          // Wait for more WAL to arrive, when we will be woken
          // immediately by the WAL receiver.
          WaitLatch(XLogRecoveryCtl.recoveryWakeupLatch, WL_LATCH_SET | WL_EXIT_ON_PM_DEATH, -1, WAIT_EVENT_RECOVERY_WAL_STREAM);
          ResetLatch(XLogRecoveryCtl.recoveryWakeupLatch);
          break;
        }
      default:
        throw elog(21, $c, 4017, 'WaitForWALToBecomeAvailable')("unexpected WAL source %d", currentSource);
    }
    // Check for recovery pause here so that we can confirm more quickly
    // that a requested pause has actually taken effect.
    if (XLogRecoveryCtl.recoveryPauseState !== RECOVERY_NOT_PAUSED) {
      recoveryPausesHere(false);
    }
    // This possibly-long loop needs to handle interrupts of startup
    // process.
    ProcessStartupProcInterrupts();
  }
  return 4294967295; // not reached
}

/**
 * Determine what log level should be used to report a corrupt WAL record
 * in the current WAL page, previously read by XLogPageRead().
 *
 * 'emode' is the error mode that would be used to report a file-not-found
 * or legitimate end-of-WAL situation.   Generally, we use it as-is, but if
 * we're retrying the exact same record that we've tried previously, only
 * complain the first time to keep the noise down.  However, we only do when
 * reading from pg_wal, because we don't expect any invalid records in archive
 * or in records streamed from the primary. Files in the archive should be complete,
 * and we should never hit the end of WAL because we stop and wait for more WAL
 * to arrive before replaying it.
 *
 * NOTE: This function remembers the RecPtr value it was last called with,
 * to suppress repeated messages about the same record. Only call this when
 * you are about to ereport(), or you might cause a later message to be
 * erroneously suppressed.
 */
let emode_for_corrupt_record$lastComplaint: XLogRecPtr = InvalidXLogRecPtr;

export function emode_for_corrupt_record(emode: number, RecPtr: XLogRecPtr): number {
  if (readSource === XLOG_FROM_PG_WAL && emode === LOG) {
    if (RecPtr === emode_for_corrupt_record$lastComplaint) {
      emode = DEBUG1;
    } else {
      emode_for_corrupt_record$lastComplaint = RecPtr;
    }
  }
  return emode;
}

/** Subroutine to try to fetch and validate a prior checkpoint record. */
export function ReadCheckpointRecord(xlogprefetcher: XLogPrefetcher, RecPtr: XLogRecPtr, replayTLI: TimeLineID): XLogRecord {
  let record: XLogRecord = null;
  let info: number = 0;
  if (!(RecPtr % 8192 >= 24)) {
    ereport(15, $c, 4087, 'ReadCheckpointRecord')?.(errmsg("invalid checkpoint location"));
    return null;
  }
  XLogPrefetcherBeginRead(xlogprefetcher, RecPtr);
  record = ReadRecord(xlogprefetcher, LOG, true, replayTLI);
  if (record === null) {
    ereport(15, $c, 4097, 'ReadCheckpointRecord')?.(errmsg("invalid checkpoint record"));
    return null;
  }
  if (record.xl_rmid !== RM_XLOG_ID) {
    ereport(15, $c, 4103, 'ReadCheckpointRecord')?.(errmsg("invalid resource manager ID in checkpoint record"));
    return null;
  }
  info = (record.xl_info & ~XLR_INFO_MASK) & 0xff;
  if (info !== XLOG_CHECKPOINT_SHUTDOWN && info !== XLOG_CHECKPOINT_ONLINE) {
    ereport(15, $c, 4111, 'ReadCheckpointRecord')?.(errmsg("invalid xl_info in checkpoint record"));
    return null;
  }
  if (record.xl_tot_len !== 122) {
    ereport(15, $c, 4117, 'ReadCheckpointRecord')?.(errmsg("invalid length of checkpoint record"));
    return null;
  }
  return record;
}

/**
 * Scan for new timelines that might have appeared in the archive since we
 * started recovery.
 *
 * If there are any, the function changes recovery target TLI to the latest
 * one and returns 'true'.
 */
export function rescanLatestTimeLine(replayTLI: TimeLineID, replayLSN: XLogRecPtr): boolean {
  let newExpectedTLEs: List = null;
  let found: boolean = false;
  let cell: ListCell = null;
  let newtarget: TimeLineID = 0;
  const oldtarget: TimeLineID = recoveryTargetTLI;
  let currentTle: TimeLineHistoryEntry = null;
  newtarget = findNewestTimeLine(recoveryTargetTLI);
  if (newtarget === recoveryTargetTLI) {
    // No new timelines found
    return false;
  }
  // Determine the list of expected TLIs for the new TLI
  newExpectedTLEs = readTimeLineHistory(newtarget);
  // If the current timeline is not part of the history of the new timeline,
  // we cannot proceed to it.
  found = false;
  for (let cell__state = { l: newExpectedTLEs, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    currentTle = cell.ptr_value;
    if (currentTle.tli === recoveryTargetTLI) {
      found = true;
      break;
    }
  }
  if (!found) {
    ereport(15, $c, 4171, 'rescanLatestTimeLine')?.(errmsg("new timeline %u is not a child of database system timeline %u", newtarget, replayTLI));
    return false;
  }
  // The current timeline was found in the history file, but check that the
  // next timeline was forked off from it *after* the current recovery
  // location.
  if (currentTle.end < replayLSN) {
    ereport(15, $c, 4185, 'rescanLatestTimeLine')?.(errmsg("new timeline %u forked off current database system timeline %u before current recovery point %X/%08X", newtarget, replayTLI, shr64(replayLSN, 32) >>> 0, replayLSN >>> 0));
    return false;
  }
  // The new timeline history seems valid. Switch target
  recoveryTargetTLI = newtarget;
  list_free_deep(expectedTLEs);
  expectedTLEs = newExpectedTLEs;
  // As in StartupXLOG(), try to ensure we have all the history files
  // between the old target and new target in pg_wal.
  restoreTimeLineHistoryFiles((oldtarget + 1) >>> 0, newtarget);
  ereport(15, $c, 4204, 'rescanLatestTimeLine')?.(errmsg("new target timeline is %u", recoveryTargetTLI));
  return true;
}

/**
 * Open a logfile segment for reading (during recovery).
 *
 * If source == XLOG_FROM_ARCHIVE, the segment is retrieved from archive.
 * Otherwise, it's assumed to be already available in pg_wal.
 */
export function XLogFileRead(segno: XLogSegNo, tli: TimeLineID, source: number, notfoundOk: boolean): number {
  let fd: number = 0;
  const xlogfname = newBytes(64);
  XLogFileName(xlogfname, tli, segno, wal_segment_size);
  const path = newBytes(1024);
  const activitymsg = newBytes(80);
  switch (source) {
    case XLOG_FROM_ARCHIVE:
      // Report recovery progress in PS display
      pg_snprintf(activitymsg, 80, "waiting for %s", xlogfname);
      set_ps_display(activitymsg);
      if (!RestoreArchivedFile(path, xlogfname, $("RECOVERYXLOG"), wal_segment_size, InRedo)) {
        return -1;
      }
      break;
    case XLOG_FROM_PG_WAL:
    case XLOG_FROM_STREAM:
      XLogFilePath(path, tli, segno, wal_segment_size);
      break;
    default:
      throw elog(21, $c, 4250, 'XLogFileRead')("invalid XLogFileRead source %d", source);
  }
  // If the segment was fetched from archival storage, replace the existing
  // xlog segment (if any) with the archival version.
  if (source === XLOG_FROM_ARCHIVE) {
    KeepFileRestoredFromArchive(path, xlogfname);
    // Set path to point at the new file in pg_wal.
    pg_snprintf(path, MAXPGPATH, "pg_wal/%s", xlogfname);
  }
  fd = BasicOpenFile(path, O_RDONLY | PG_BINARY);
  if (fd >= 0) {
    // Success!
    curFileTLI = tli;
    // Report recovery progress in PS display
    pg_snprintf(activitymsg, 80, "recovering %s", xlogfname);
    set_ps_display(activitymsg);
    // Track source of data in assorted state variables
    readSource = source;
    XLogReceiptSource = source;
    // In FROM_STREAM case, caller tracks receipt time, not me
    if (source !== XLOG_FROM_STREAM) {
      XLogReceiptTime = GetCurrentTimestamp();
    }
    return fd;
  }
  if (errno !== ENOENT || !notfoundOk) {
    // unexpected failure?
    throw ereport(24, $c, 4289, 'XLogFileRead')(errcode_for_file_access(), errmsg("could not open file \"%s\": %m", path));
  }
  return -1;
}

/**
 * Open a logfile segment for reading (during recovery).
 *
 * This version searches for the segment with any TLI listed in expectedTLEs.
 */
export function XLogFileReadAnyTLI(segno: XLogSegNo, source: number): number {
  let cell: ListCell = null;
  let fd: number = 0;
  let tles: List = null;
  // Loop looking for a suitable timeline ID: we might need to read any of
  // the timelines listed in expectedTLEs.
  //
  // We expect curFileTLI on entry to be the TLI of the preceding file in
  // sequence, or 0 if there was no predecessor.  We do not allow curFileTLI
  // to go backwards; this prevents us from picking up the wrong file when a
  // parent timeline extends to higher segment numbers than the child we
  // want to read.
  //
  // If we haven't read the timeline history file yet, read it now, so that
  // we know which TLIs to scan.  We don't save the list in expectedTLEs,
  // however, unless we actually find a valid segment.  That way if there is
  // neither a timeline history file nor a WAL segment in the archive, and
  // streaming replication is set up, we'll read the timeline history file
  // streamed from the primary when we start streaming, instead of
  // recovering with a dummy history generated here.
  if (expectedTLEs) {
    tles = expectedTLEs;
  } else {
    tles = readTimeLineHistory(recoveryTargetTLI);
  }
  for (let cell__state = { l: tles, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const hent: TimeLineHistoryEntry = cell.ptr_value;
    const tli: TimeLineID = hent.tli;
    if (tli < curFileTLI) {
      break;
    }
    // don't bother looking at too-old TLIs
    // Skip scanning the timeline ID that the logfile segment to read
    // doesn't belong to
    if (hent.begin !== 0) {
      let beginseg: XLogSegNo = 0;
      beginseg = Math.trunc(hent.begin / wal_segment_size);
      // The logfile segment that doesn't belong to the timeline is
      // older or newer than the segment that the timeline started or
      // ended at, respectively. It's sufficient to check only the
      // starting segment of the timeline here. Since the timelines are
      // scanned in descending order in this loop, any segments newer
      // than the ending segment should belong to newer timeline and
      // have already been read before. So it's not necessary to check
      // the ending segment of the timeline here.
      if (segno < beginseg) {
        continue;
      }
    }
    if (source === XLOG_FROM_ANY || source === XLOG_FROM_ARCHIVE) {
      fd = XLogFileRead(segno, tli, XLOG_FROM_ARCHIVE, true);
      if (fd !== -1) {
        elog(14, $c, 4368, 'XLogFileReadAnyTLI')?.("got WAL segment from archive");
        if (expectedTLEs === null) {
          expectedTLEs = tles;
        }
        return fd;
      }
    }
    if (source === XLOG_FROM_ANY || source === XLOG_FROM_PG_WAL) {
      fd = XLogFileRead(segno, tli, XLOG_FROM_PG_WAL, true);
      if (fd !== -1) {
        if (expectedTLEs === null) {
          expectedTLEs = tles;
        }
        return fd;
      }
    }
  }
  const path = newBytes(1024);
  // Couldn't find it.  For simplicity, complain about front timeline
  XLogFilePath(path, recoveryTargetTLI, segno, wal_segment_size);
  set_errno(ENOENT);
  ereport(13, $c, 4390, 'XLogFileReadAnyTLI')?.(errcode_for_file_access(), errmsg("could not open file \"%s\": %m", path));
  return -1;
}

/**
 * Set flag to signal the walreceiver to restart.  (The startup process calls
 * this on noticing a relevant configuration change.)
 */
export function StartupRequestWalReceiverRestart(): void {
  if (currentSource === XLOG_FROM_STREAM && WalRcvRunning()) {
    ereport(15, $c, 4405, 'StartupRequestWalReceiverRestart')?.(errmsg("WAL receiver process shutdown requested"));
    pendingWalRcvRestart = true;
  }
}

/**
 * Has a standby promotion already been triggered?
 *
 * Unlike CheckForStandbyTrigger(), this works in any process
 * that's connected to shared memory.
 */
export function PromoteIsTriggered(): boolean {
  // We check shared state each time only until a standby promotion is
  // triggered. We can't trigger a promotion again, so there's no need to
  // keep checking after the shared variable has once been seen true.
  if (LocalPromoteIsTriggered) {
    return true;
  }
  spinOn(XLogRecoveryCtl.$m, XLogRecoveryCtl.$o + 96);
  LocalPromoteIsTriggered = XLogRecoveryCtl.SharedPromoteIsTriggered;
  spinOff(XLogRecoveryCtl.$m, XLogRecoveryCtl.$o + 96);
  return LocalPromoteIsTriggered;
}

export function SetPromoteIsTriggered(): void {
  spinOn(XLogRecoveryCtl.$m, XLogRecoveryCtl.$o + 96);
  XLogRecoveryCtl.SharedPromoteIsTriggered = true;
  spinOff(XLogRecoveryCtl.$m, XLogRecoveryCtl.$o + 96);
  // Mark the recovery pause state as 'not paused' because the paused state
  // ends and promotion continues if a promotion is triggered while recovery
  // is paused. Otherwise pg_get_wal_replay_pause_state() can mistakenly
  // return 'paused' while a promotion is ongoing.
  SetRecoveryPause(false);
  LocalPromoteIsTriggered = true;
}

/** Check whether a promote request has arrived. */
export function CheckForStandbyTrigger(): boolean {
  if (LocalPromoteIsTriggered) {
    return true;
  }
  if (IsPromoteSignaled() && CheckPromoteSignal()) {
    ereport(15, $c, 4466, 'CheckForStandbyTrigger')?.(errmsg("received promote request"));
    RemovePromoteSignalFiles();
    ResetPromoteSignaled();
    SetPromoteIsTriggered();
    return true;
  }
  return false;
}

/** Remove the files signaling a standby promotion request. */
export function RemovePromoteSignalFiles(): void {
  unlink($("promote"));
}

/** Check to see if a promote request has arrived. */
export function CheckPromoteSignal(): boolean {
  const stat_buf = new stat_();
  if (stat($("promote"), stat_buf) === 0) {
    return true;
  }
  return false;
}

/** Has hot standby initialization started pg_subtrans? */
export function RecoverySubtransInitialized(): boolean {
  let result: boolean = false;
  spinOn(XLogRecoveryCtl.$m, XLogRecoveryCtl.$o + 96);
  result = XLogRecoveryCtl.SharedRecoverySubtransInitialized;
  spinOff(XLogRecoveryCtl.$m, XLogRecoveryCtl.$o + 96);
  return result;
}

/** Remember that hot standby initialization has started pg_subtrans. */
export function SetRecoverySubtransInitialized(): void {
  spinOn(XLogRecoveryCtl.$m, XLogRecoveryCtl.$o + 96);
  XLogRecoveryCtl.SharedRecoverySubtransInitialized = true;
  spinOff(XLogRecoveryCtl.$m, XLogRecoveryCtl.$o + 96);
}

/**
 * Wake up startup process to replay newly arrived WAL, or to notice that
 * failover has been requested.
 */
export function WakeupRecovery(): void {
  SetLatch(XLogRecoveryCtl.recoveryWakeupLatch);
}

/** Schedule a walreceiver wakeup in the main recovery loop. */
export function XLogRequestWalReceiverReply(): void {
  doRequestWalReceiverReply = true;
}

/**
 * Is HotStandby active yet? This is only important in special backends
 * since normal backends won't ever be able to connect until this returns
 * true. Postmaster knows this by way of signal, not via shared memory.
 *
 * Unlike testing standbyState, this works in any process that's connected to
 * shared memory.  (And note that standbyState alone doesn't tell the truth
 * anyway.)
 */
export function HotStandbyActive(): boolean {
  // We check shared state each time only until Hot Standby is active. We
  // can't de-activate Hot Standby, so there's no need to keep checking
  // after the shared variable has once been seen true.
  if (LocalHotStandbyActive) {
    return true;
  } else {
    // spinlock is essential on machines with weak memory ordering!
    spinOn(XLogRecoveryCtl.$m, XLogRecoveryCtl.$o + 96);
    LocalHotStandbyActive = XLogRecoveryCtl.SharedHotStandbyActive;
    spinOff(XLogRecoveryCtl.$m, XLogRecoveryCtl.$o + 96);
    return LocalHotStandbyActive;
  }
}

/**
 * Like HotStandbyActive(), but to be used only in WAL replay code,
 * where we don't need to ask any other process what the state is.
 */
export function HotStandbyActiveInReplay(): boolean {
  return LocalHotStandbyActive;
}

/**
 * Get latest redo apply position.
 *
 * Exported to allow WALReceiver to read the pointer directly.
 */
export function GetXLogReplayRecPtr(replayTLI: Arr<TimeLineID>): XLogRecPtr {
  let recptr: XLogRecPtr = 0;
  let tli: TimeLineID = 0;
  spinOn(XLogRecoveryCtl.$m, XLogRecoveryCtl.$o + 96);
  recptr = XLogRecoveryCtl.lastReplayedEndRecPtr;
  tli = XLogRecoveryCtl.lastReplayedTLI;
  spinOff(XLogRecoveryCtl.$m, XLogRecoveryCtl.$o + 96);
  if (replayTLI) {
    replayTLI[0] = tli;
  }
  return recptr;
}

/**
 * Get position of last applied, or the record being applied.
 *
 * This is different from GetXLogReplayRecPtr() in that if a WAL
 * record is currently being applied, this includes that record.
 */
export function GetCurrentReplayRecPtr(replayEndTLI: Arr<TimeLineID>): XLogRecPtr {
  let recptr: XLogRecPtr = 0;
  let tli: TimeLineID = 0;
  spinOn(XLogRecoveryCtl.$m, XLogRecoveryCtl.$o + 96);
  recptr = XLogRecoveryCtl.replayEndRecPtr;
  tli = XLogRecoveryCtl.replayEndTLI;
  spinOff(XLogRecoveryCtl.$m, XLogRecoveryCtl.$o + 96);
  if (replayEndTLI) {
    replayEndTLI[0] = tli;
  }
  return recptr;
}

/**
 * Save timestamp of latest processed commit/abort record.
 *
 * We keep this in XLogRecoveryCtl, not a simple static variable, so that it can be
 * seen by processes other than the startup process.  Note in particular
 * that CreateRestartPoint is executed in the checkpointer.
 */
export function SetLatestXTime(xtime: TimestampTz): void {
  spinOn(XLogRecoveryCtl.$m, XLogRecoveryCtl.$o + 96);
  XLogRecoveryCtl.recoveryLastXTime = xtime;
  spinOff(XLogRecoveryCtl.$m, XLogRecoveryCtl.$o + 96);
}

/** Fetch timestamp of latest processed commit/abort record. */
export function GetLatestXTime(): TimestampTz {
  let xtime: TimestampTz = 0n;
  spinOn(XLogRecoveryCtl.$m, XLogRecoveryCtl.$o + 96);
  xtime = XLogRecoveryCtl.recoveryLastXTime;
  spinOff(XLogRecoveryCtl.$m, XLogRecoveryCtl.$o + 96);
  return xtime;
}

/**
 * Save timestamp of the next chunk of WAL records to apply.
 *
 * We keep this in XLogRecoveryCtl, not a simple static variable, so that it can be
 * seen by all backends.
 */
export function SetCurrentChunkStartTime(xtime: TimestampTz): void {
  spinOn(XLogRecoveryCtl.$m, XLogRecoveryCtl.$o + 96);
  XLogRecoveryCtl.currentChunkStartTime = xtime;
  spinOff(XLogRecoveryCtl.$m, XLogRecoveryCtl.$o + 96);
}

/**
 * Fetch timestamp of latest processed commit/abort record.
 * Startup process maintains an accurate local copy in XLogReceiptTime
 */
export function GetCurrentChunkReplayStartTime(): TimestampTz {
  let xtime: TimestampTz = 0n;
  spinOn(XLogRecoveryCtl.$m, XLogRecoveryCtl.$o + 96);
  xtime = XLogRecoveryCtl.currentChunkStartTime;
  spinOff(XLogRecoveryCtl.$m, XLogRecoveryCtl.$o + 96);
  return xtime;
}

/**
 * Returns time of receipt of current chunk of XLOG data, as well as
 * whether it was received from streaming replication or from archives.
 */
export function GetXLogReceiptTime(rtime: Arr<TimestampTz>, fromStream: Arr<boolean>): void {
  // This must be executed in the startup process, since we don't export the
  // relevant state to shared memory.
  rtime[0] = XLogReceiptTime;
  fromStream[0] = XLogReceiptSource === XLOG_FROM_STREAM;
}

/**
 * Note that text field supplied is a parameter name and does not require
 * translation
 */
export function RecoveryRequiresIntParameter(param_name: Ptr, currValue: number, minValue: number): void {
  if (currValue < minValue) {
    if (HotStandbyActiveInReplay()) {
      let warned_for_promote: boolean = false;
      ereport(19, $c, 4719, 'RecoveryRequiresIntParameter')?.(errcode(50856066), errmsg("hot standby is not possible because of insufficient parameter settings"), errdetail("%s = %d is a lower setting than on the primary server, where its value was %d.", param_name, currValue, minValue));
      SetRecoveryPause(true);
      ereport(15, $c, 4729, 'RecoveryRequiresIntParameter')?.(errmsg("recovery has paused"), errdetail("If recovery is unpaused, the server will shut down."), errhint("You can then restart the server after making the necessary configuration changes."));
      while (GetRecoveryPauseState() !== RECOVERY_NOT_PAUSED) {
        ProcessStartupProcInterrupts();
        if (CheckForStandbyTrigger()) {
          if (!warned_for_promote) {
            ereport(19, $c, 4741, 'RecoveryRequiresIntParameter')?.(errcode(50856066), errmsg("promotion is not possible because of insufficient parameter settings"), errdetail("%s = %d is a lower setting than on the primary server, where its value was %d.", param_name, currValue, minValue), errhint("Restart the server after making the necessary configuration changes."));
          }
          // Repeat the detail from above so it's easy to find
          // in the log.
          warned_for_promote = true;
        }
        // If recovery pause is requested then set it paused.  While
        // we are in the loop, user might resume and pause again so
        // set this every time.
        ConfirmRecoveryPaused();
        // We wait on a condition variable that will wake us as soon
        // as the pause ends, but we use a timeout so we can check the
        // above conditions periodically too.
        ConditionVariableTimedSleep(XLogRecoveryCtl.recoveryNotPausedCV, 1000, WAIT_EVENT_RECOVERY_PAUSE);
      }
      ConditionVariableCancelSleep();
    }
    throw ereport(22, $c, 4775, 'RecoveryRequiresIntParameter')(errcode(50856066), errmsg("recovery aborted because of insufficient parameter settings"), errdetail("%s = %d is a lower setting than on the primary server, where its value was %d.", param_name, currValue, minValue), errhint("You can restart the server after making the necessary configuration changes."));
    // Repeat the detail from above so it's easy to find in the log.
  }
}

/** GUC check_hook for primary_slot_name */
export function check_primary_slot_name(newval: Arr<Ptr>, extra: Arr<any>, source: GucSource): boolean {
  const err_code = [0];
  const err_msg = [null] as Arr<Ptr>;
  const err_hint = [null] as Arr<Ptr>;
  if (newval[0] !== null && strcmp(newval[0], $("")) !== 0 && !ReplicationSlotValidateNameInternal(newval[0], false, err_code, err_msg, err_hint)) {
    GUC_check_errcode(err_code[0]);
    pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("%s", err_msg[0]));
    if (err_hint[0] !== null) {
      pre_format_elog_string(errno, null), set_GUC_check_errhint_string(format_elog_string("%s", err_hint[0]));
    }
    return false;
  }
  return true;
}

/**
 * Recovery target settings: Only one of the several recovery_target* settings
 * may be set.  Setting a second one results in an error.  The global variable
 * recoveryTarget tracks which kind of recovery target was chosen.  Other
 * variables store the actual target value (for example a string or a xid).
 * The assign functions of the parameters check whether a competing parameter
 * was already set.  But we want to allow setting the same parameter multiple
 * times.  We also want to allow unsetting a parameter and setting a different
 * one, so we unset recoveryTarget when the parameter is set to an empty
 * string.
 *
 * XXX this code is broken by design.  Throwing an error from a GUC assign
 * hook breaks fundamental assumptions of guc.c.  So long as all the variables
 * for which this can happen are PGC_POSTMASTER, the consequences are limited,
 * since we'd just abort postmaster startup anyway.  Nonetheless it's likely
 * that we have odd behaviors such as unexpected GUC ordering dependencies.
 */
export function error_multiple_recovery_targets(): never {
  throw ereport(21, $c, 4833, 'error_multiple_recovery_targets')(errcode(50856066), errmsg("multiple recovery targets specified"), errdetail("At most one of \"recovery_target\", \"recovery_target_lsn\", \"recovery_target_name\", \"recovery_target_time\", \"recovery_target_xid\" may be set."));
}

/** GUC check_hook for recovery_target */
export function check_recovery_target(newval: Arr<Ptr>, extra: Arr<any>, source: GucSource): boolean {
  if (strcmp(newval[0], $("immediate")) !== 0 && strcmp(newval[0], $("")) !== 0) {
    pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("The only allowed value is \"immediate\"."));
    return false;
  }
  return true;
}

/** GUC assign_hook for recovery_target */
export function assign_recovery_target(newval: Ptr, extra: any): void {
  if (recoveryTarget !== RECOVERY_TARGET_UNSET && recoveryTarget !== RECOVERY_TARGET_IMMEDIATE) {
    error_multiple_recovery_targets();
  }
  if (newval !== null && strcmp(newval, $("")) !== 0) {
    recoveryTarget = RECOVERY_TARGET_IMMEDIATE;
  } else {
    recoveryTarget = RECOVERY_TARGET_UNSET;
  }
}

/** GUC check_hook for recovery_target_lsn */
export function check_recovery_target_lsn(newval: Arr<Ptr>, extra: Arr<any>, source: GucSource): boolean {
  if (strcmp(newval[0], $("")) !== 0) {
    let lsn: XLogRecPtr = 0;
    let myextra: Arr<XLogRecPtr> = null;
    const escontext = new ErrorSaveContext();
    escontext.type = T_ErrorSaveContext;
    lsn = Number(pg_lsn_in_safe(newval[0], escontext as any as Node));
    if (escontext.error_occurred) {
      return false;
    }
    myextra = newArray(1, 0);
    if (myextra === null) {
      return false;
    }
    myextra[0] = lsn;
    extra[0] = typed(myextra, "un64");
  }
  return true;
}

/** GUC assign_hook for recovery_target_lsn */
export function assign_recovery_target_lsn(newval: Ptr, extra: any): void {
  if (recoveryTarget !== RECOVERY_TARGET_UNSET && recoveryTarget !== RECOVERY_TARGET_LSN) {
    error_multiple_recovery_targets();
  }
  if (newval !== null && strcmp(newval, $("")) !== 0) {
    recoveryTarget = RECOVERY_TARGET_LSN;
    recoveryTargetLSN = asArr(extra, "un64")[0];
  } else {
    recoveryTarget = RECOVERY_TARGET_UNSET;
  }
}

/** GUC check_hook for recovery_target_name */
export function check_recovery_target_name(newval: Arr<Ptr>, extra: Arr<any>, source: GucSource): boolean {
  // Use the value of newval directly
  if (strlen(newval[0]) >= MAXFNAMELEN) {
    pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("\"%s\" is too long (maximum %d characters).", "recovery_target_name", MAXFNAMELEN - 1));
    return false;
  }
  return true;
}

/** GUC assign_hook for recovery_target_name */
export function assign_recovery_target_name(newval: Ptr, extra: any): void {
  if (recoveryTarget !== RECOVERY_TARGET_UNSET && recoveryTarget !== RECOVERY_TARGET_NAME) {
    error_multiple_recovery_targets();
  }
  if (newval !== null && strcmp(newval, $("")) !== 0) {
    recoveryTarget = RECOVERY_TARGET_NAME;
    recoveryTargetName = newval;
  } else {
    recoveryTarget = RECOVERY_TARGET_UNSET;
  }
}

/**
 * GUC check_hook for recovery_target_time
 *
 * The interpretation of the recovery_target_time string can depend on the
 * time zone setting, so we need to wait until after all GUC processing is
 * done before we can do the final parsing of the string.  This check function
 * only does a parsing pass to catch syntax errors, but we store the string
 * and parse it again when we need to use it.
 */
export function check_recovery_target_time(newval: Arr<Ptr>, extra: Arr<any>, source: GucSource): boolean {
  if (strcmp(newval[0], $("")) !== 0) {
    // reject some special values
    if (strcmp(newval[0], $("now")) === 0 || strcmp(newval[0], $("today")) === 0 || strcmp(newval[0], $("tomorrow")) === 0 || strcmp(newval[0], $("yesterday")) === 0) {
      return false;
    }
    {
      // parse timestamp value (see also timestamptz_in())
      const str: Ptr = newval[0];
      const fsec = [0];
      const tt = new pg_tm();
      const tm: pg_tm = tt;
      const tz = [0];
      const dtype = [0];
      const nf = [0];
      let dterr: number = 0;
      const timestamp = [0n];
      const workbuf = newBytes(153);
      const ftype = numbers(Int32Array, 25);
      const field: Arr<Ptr> = newArray(25, null);
      dterr = ParseDateTime(str, workbuf, 153, field, ftype, MAXDATEFIELDS, nf);
      if (dterr === 0) {
        const dtextra = new DateTimeErrorExtra();
        dterr = DecodeDateTime(field, ftype, nf[0], dtype, tm, fsec, tz, dtextra);
      }
      if (dterr !== 0) {
        return false;
      }
      if (dtype[0] !== DTK_DATE) {
        return false;
      }
      if (tm2timestamp(tm, fsec[0], tz, timestamp) !== 0) {
        pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("Timestamp out of range: \"%s\".", str));
        return false;
      }
    }
  }
  return true;
}

/** GUC assign_hook for recovery_target_time */
export function assign_recovery_target_time(newval: Ptr, extra: any): void {
  if (recoveryTarget !== RECOVERY_TARGET_UNSET && recoveryTarget !== RECOVERY_TARGET_TIME) {
    error_multiple_recovery_targets();
  }
  if (newval !== null && strcmp(newval, $("")) !== 0) {
    recoveryTarget = RECOVERY_TARGET_TIME;
  } else {
    recoveryTarget = RECOVERY_TARGET_UNSET;
  }
}

/** GUC check_hook for recovery_target_timeline */
export function check_recovery_target_timeline(newval: Arr<Ptr>, extra: Arr<any>, source: GucSource): boolean {
  let rttg: RecoveryTargetTimeLineGoal = 0;
  let myextra: Arr<RecoveryTargetTimeLineGoal> = null;
  if (strcmp(newval[0], $("current")) === 0) {
    rttg = RECOVERY_TARGET_TIMELINE_CONTROLFILE;
  } else if (strcmp(newval[0], $("latest")) === 0) {
    rttg = RECOVERY_TARGET_TIMELINE_LATEST;
  } else {
    const endp = [null] as Arr<Ptr>;
    let timeline: bigint = 0n;
    rttg = RECOVERY_TARGET_TIMELINE_NUMERIC;
    set_errno(0);
    timeline = strtoull(newval[0], endp, 0);
    if (endp[0].$i8(0) !== 0 /* \x0 */ || errno === EINVAL || errno === ERANGE) {
      pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("\"%s\" is not a valid number.", "recovery_target_timeline"));
      return false;
    }
    if (timeline < 1n || timeline > 4294967295n) {
      pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("\"%s\" must be between %u and %u.", "recovery_target_timeline", 1, PG_UINT32_MAX));
      return false;
    }
  }
  myextra = numbers(Int32Array, 1);
  if (myextra === null) {
    return false;
  }
  myextra[0] = rttg;
  extra[0] = typed(myextra, "e32");
  return true;
}

/** GUC assign_hook for recovery_target_timeline */
export function assign_recovery_target_timeline(newval: Ptr, extra: any): void {
  recoveryTargetTimeLineGoal = asArr(extra, "e32")[0];
  if (recoveryTargetTimeLineGoal === RECOVERY_TARGET_TIMELINE_NUMERIC) {
    recoveryTargetTLIRequested = strtoul(newval, null, 0) >>> 0;
  } else {
    recoveryTargetTLIRequested = 0;
  }
}

/** GUC check_hook for recovery_target_xid */
export function check_recovery_target_xid(newval: Arr<Ptr>, extra: Arr<any>, source: GucSource): boolean {
  let $tmp: Ptr;
  if (strcmp(newval[0], $("")) !== 0) {
    let xid: TransactionId = 0;
    let myextra: Arr<TransactionId> = null;
    const endp = [null] as Arr<Ptr>;
    let val$: Mem = null, val = 0;
    set_errno(0);
    // Consume leading whitespace to determine if number is negative
    val$ = memOf($tmp = newval[0]), val = offOf($tmp);
    while (__ctype_b_loc()[0][val$.i8[val] & 0xff] & _ISspace) {
      val++;
    }
    // This cast will remove the epoch, if any
    xid = Number(BigInt.asUintN(32, strtoull(ptrTo(val$, val), endp, 0)));
    if (endp[0].$i8(0) !== 0 /* \x0 */ || errno === EINVAL || errno === ERANGE || val$.i8[val] === 45 /* '-' */) {
      pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("\"%s\" is not a valid number.", "recovery_target_xid"));
      return false;
    }
    if (xid < FirstNormalTransactionId) {
      pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("\"%s\" without epoch must be greater than or equal to %u.", "recovery_target_xid", FirstNormalTransactionId));
      return false;
    }
    myextra = numbers(Uint32Array, 1);
    if (myextra === null) {
      return false;
    }
    myextra[0] = xid;
    extra[0] = typed(myextra, "u32");
  }
  return true;
}

/** GUC assign_hook for recovery_target_xid */
export function assign_recovery_target_xid(newval: Ptr, extra: any): void {
  if (recoveryTarget !== RECOVERY_TARGET_UNSET && recoveryTarget !== RECOVERY_TARGET_XID) {
    error_multiple_recovery_targets();
  }
  if (newval !== null && strcmp(newval, $("")) !== 0) {
    recoveryTarget = RECOVERY_TARGET_XID;
    recoveryTargetXid = asArr(extra, "u32")[0];
  } else {
    recoveryTarget = RECOVERY_TARGET_UNSET;
  }
}

// xlogfuncs.c
//
// PostgreSQL write-ahead log manager user interface functions
//
// This file contains WAL control and information functions.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// src/backend/access/transam/xlogfuncs.c
import { heap_form_tuple } from '../common/heaptuple.ts';
import { CreateTemplateTupleDesc, TupleDescFinalize, TupleDescInitEntry } from '../common/tupdesc.ts';
import { GetFlushRecPtr, GetWALInsertionTimeLine, GetXLogInsertRecPtr, GetXLogWriteRecPtr, RecoveryInProgress, RequestXLogSwitch, XLogRestorePoint, do_pg_backup_start, do_pg_backup_stop, get_backup_status, register_persistent_abort_backup_handler, wal_level, wal_segment_size } from './xlog.ts';
import { build_backup_content } from './xlogbackup.ts';
import { GetLatestXTime, GetRecoveryPauseState, GetXLogReplayRecPtr, PromoteIsTriggered, SetRecoveryPause, WakeupRecovery, XLogRecoveryCtl } from './xlogrecovery.ts';
import { BlessTupleDesc } from '../../executor/execTuples.ts';
import { GetWalRcvFlushRecPtr } from '../../replication/walreceiverfuncs.ts';
import { AllocateFile, FreeFile } from '../../storage/file/fd.ts';
import { ResetLatch, WaitLatch } from '../../storage/ipc/latch.ts';
import { LogStandbySnapshot } from '../../storage/ipc/standby.ts';
import { has_privs_of_role } from '../../utils/adt/acl.ts';
import { numeric_in } from '../../utils/adt/numeric.ts';
import { pg_lsn_mi } from '../../utils/adt/pg_lsn.ts';
import { GetCurrentTimestamp } from '../../utils/adt/timestamp.ts';
import { cstring_to_text, text_to_cstring } from '../../utils/adt/varlena.ts';
import { errcode, errcode_for_file_access, errcontext_msg, errhint, errmsg, errmsg_plural } from '../../utils/error/elog.ts';
import { DirectFunctionCall2Coll, DirectFunctionCall3Coll, pg_detoast_datum_packed } from '../../utils/fmgr/fmgr.ts';
import { get_call_result_type } from '../../utils/fmgr/funcapi.ts';
import { MyLatch, PostmasterPid } from '../../utils/init/globals.ts';
import { GetUserId } from '../../utils/init/miscinit.ts';
import { MemoryContextDelete, MemoryContextReset, TopMemoryContext, pstrdup } from '../../utils/mmgr/mcxt.ts';
import { makeStringInfo } from '../../../common/stringinfo.ts';
import { SESSION_BACKUP_RUNNING, WAL_LEVEL_REPLICA } from '../../../include/access/xlog.ts';
import { MAXFNAMELEN } from '../../../include/access/xlog_internal.ts';
import { IsXLogFileName, XLogFileName, XLogFromFileName } from '../../../include/access/xlog_internal.inline.ts';
import { BackupState } from '../../../include/access/xlogbackup.ts';
import { RECOVERY_NOT_PAUSED, RECOVERY_PAUSED, RECOVERY_PAUSE_REQUESTED } from '../../../include/access/xlogrecovery.ts';
import { ROLE_PG_READ_ALL_STATS } from '../../../include/catalog/pg_authid_d.ts';
import { INT4OID, TEXTOID } from '../../../include/catalog/pg_type_d.ts';
import { TYPEFUNC_COMPOSITE } from '../../../include/funcapi.ts';
import { HeapTupleGetDatum } from '../../../include/funcapi.inline.ts';
import { pg_ascii_toupper } from '../../../include/port.inline.ts';
import { WL_LATCH_SET, WL_POSTMASTER_DEATH, WL_TIMEOUT } from '../../../include/storage/waiteventset.ts';
import { SIGUSR1 } from '../../../include/system.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { DatumGetLSN, LSNGetDatum } from '../../../include/utils/pg_lsn.inline.ts';
import { TimestampTzGetDatum } from '../../../include/utils/timestamp.inline.ts';
import { WAIT_EVENT_PROMOTE } from '../../../include/utils/wait_event_types.ts';
import { $, Arr, Datum, Mem, Ptr, and64, memOf, newArray, newBytes, offOf, padArray, ptrTo, refAt, toInt8 } from '../../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetBool, DatumGetInt32, DatumGetPointer, Int32GetDatum, Int64GetDatum, ObjectIdGetDatum, UInt32GetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { unlink } from '../../../runtime/io.ts';
import { strlen } from '../../../runtime/libc.ts';
import { AllocSetContextCreateInternal, pfree } from '../../../runtime/memory.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import { CHECK_FOR_INTERRUPTS, kill, spinOff, spinOn } from '../../../runtime/process.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { SessionBackupState } from '../../../include/access/xlog.ts';
import type { TimeLineID, XLogRecPtr, XLogSegNo } from '../../../include/access/xlogdefs.ts';
import type { RecoveryPauseState } from '../../../include/access/xlogrecovery.ts';
import type { TimestampTz } from '../../../include/datatype/timestamp.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { StringInfoData } from '../../../include/lib/stringinfo.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { FILE } from '../../../runtime/stdio.ts';

/** For error reports. */
const $c = 'xlogfuncs.c';

// Backup-related variables.
export let backup_state: BackupState = null;
export function set_backup_state(v: BackupState): BackupState { return (backup_state = v); }

export let tablespace_map: StringInfoData = null;
export function set_tablespace_map(v: StringInfoData): StringInfoData { return (tablespace_map = v); }

// Session-level context for the SQL-callable backup functions
export let backupcontext: MemoryContextData = null;
export function set_backupcontext(v: MemoryContextData): MemoryContextData { return (backupcontext = v); }

/**
 * Return a string constant representing the recovery pause state. This is
 * used in system functions and views, and should *not* be translated.
 */
export function GetRecoveryPauseStateString(pause_state: RecoveryPauseState): Ptr {
  let statestr: Ptr = null;
  switch (pause_state) {
    case RECOVERY_NOT_PAUSED:
      statestr = $("not paused");
      break;
    case RECOVERY_PAUSE_REQUESTED:
      statestr = $("pause requested");
      break;
    case RECOVERY_PAUSED:
      statestr = $("paused");
      break;
  }
  return statestr;
}

/**
 * pg_backup_start: set up for taking an on-line backup dump
 *
 * Essentially what this does is to create the contents required for the
 * backup_label file and the tablespace map.
 *
 * Permission checking for this function is managed through the normal
 * GRANT system.
 */
export function pg_backup_start(fcinfo: FunctionCallInfoBaseData): Datum {
  const backupid: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const fast: boolean = DatumGetBool(fcinfo.args[1].value);
  let backupidstr: Ptr = null;
  const status: SessionBackupState = get_backup_status();
  let oldcontext: MemoryContextData = null;
  backupidstr = text_to_cstring(backupid);
  if (status === SESSION_BACKUP_RUNNING) {
    throw ereport(21, $c, 98, 'pg_backup_start')(errcode(325), errmsg("a backup is already in progress in this session"));
  }
  // backup_state and tablespace_map need to be long-lived as they are used
  // in pg_backup_stop().  These are allocated in a dedicated memory context
  // child of TopMemoryContext, deleted at the end of pg_backup_stop().  If
  // an error happens before ending the backup, memory would be leaked in
  // this context until pg_backup_start() is called again.
  if (backupcontext === null) {
    backupcontext = AllocSetContextCreateInternal(TopMemoryContext, $("on-line backup context"), 0, 1024, 8388608);
  } else {
    backup_state = null;
    tablespace_map = null;
    MemoryContextReset(backupcontext);
  }
  oldcontext = MemoryContextSwitchTo(backupcontext);
  backup_state = new BackupState();
  tablespace_map = makeStringInfo();
  MemoryContextSwitchTo(oldcontext);
  register_persistent_abort_backup_handler();
  do_pg_backup_start(backupidstr, fast, null, backup_state, tablespace_map);
  return LSNGetDatum(backup_state.startpoint);
}

/**
 * pg_backup_stop: finish taking an on-line backup.
 *
 * The first parameter (variable 'waitforarchive'), which is optional,
 * allows the user to choose if they want to wait for the WAL to be archived
 * or if we should just return as soon as the WAL record is written.
 *
 * This function stops an in-progress backup, creates backup_label contents and
 * it returns the backup stop LSN, backup_label and tablespace_map contents.
 *
 * The backup_label contains the user-supplied label string (typically this
 * would be used to tell where the backup dump will be stored), the starting
 * time, starting WAL location for the dump and so on.  It is the caller's
 * responsibility to write the backup_label and tablespace_map files in the
 * data folder that will be restored from this backup.
 *
 * Permission checking for this function is managed through the normal
 * GRANT system.
 */
export function pg_backup_stop(fcinfo: FunctionCallInfoBaseData): Datum {
  const tupdesc = [null] as Arr<TupleDescData>;
  const waitforarchive: boolean = DatumGetBool(fcinfo.args[0].value);
  let backup_label: Ptr = null;
  const status: SessionBackupState = get_backup_status();
  // Initialize attributes information in the tuple descriptor
  if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
    throw elog(21, $c, 166, 'pg_backup_stop')("return type must be a row type");
  }
  if (status !== SESSION_BACKUP_RUNNING) {
    throw ereport(21, $c, 169, 'pg_backup_stop')(errcode(325), errmsg("backup is not in progress"), errhint("Did you call pg_backup_start()?"));
  }
  // Stop the backup
  do_pg_backup_stop(backup_state, waitforarchive);
  // Build the contents of backup_label
  backup_label = build_backup_content(backup_state, false);
  const values = padArray(newArray<Datum>(3, 0), [0]);
  values[0] = LSNGetDatum(backup_state.stoppoint);
  values[1] = cstring_to_text(backup_label) ?? 0;
  values[2] = cstring_to_text(tablespace_map.data) ?? 0;
  // Deallocate backup-related variables
  pfree(backup_label);
  // Clean up the session-level state and its memory context
  backup_state = null;
  tablespace_map = null;
  MemoryContextDelete(backupcontext);
  backupcontext = null;
  const nulls = padArray(newArray(3, false), [false]);
  // Returns the record as Datum
  return HeapTupleGetDatum(heap_form_tuple(tupdesc[0], values, nulls));
}

/**
 * pg_switch_wal: switch to next xlog file
 *
 * Permission checking for this function is managed through the normal
 * GRANT system.
 */
export function pg_switch_wal(fcinfo: FunctionCallInfoBaseData): Datum {
  let switchpoint: XLogRecPtr = 0;
  if (RecoveryInProgress()) {
    throw ereport(21, $c, 212, 'pg_switch_wal')(errcode(325), errmsg("recovery is in progress"), errhint("WAL control functions cannot be executed during recovery."));
  }
  switchpoint = RequestXLogSwitch(false);
  // As a convenience, return the WAL location of the switch record
  return LSNGetDatum(switchpoint);
}

/**
 * pg_log_standby_snapshot: call LogStandbySnapshot()
 *
 * Permission checking for this function is managed through the normal
 * GRANT system.
 */
export function pg_log_standby_snapshot(fcinfo: FunctionCallInfoBaseData): Datum {
  let recptr: XLogRecPtr = 0;
  if (RecoveryInProgress()) {
    throw ereport(21, $c, 237, 'pg_log_standby_snapshot')(errcode(325), errmsg("recovery is in progress"), errhint("%s cannot be executed during recovery.", "pg_log_standby_snapshot()"));
  }
  if (!(wal_level >= WAL_LEVEL_REPLICA)) {
    throw ereport(21, $c, 244, 'pg_log_standby_snapshot')(errcode(325), errmsg("pg_log_standby_snapshot() can only be used if \"wal_level\" >= \"replica\""));
  }
  recptr = LogStandbySnapshot();
  // As a convenience, return the WAL location of the last inserted record
  return LSNGetDatum(recptr);
}

/**
 * pg_create_restore_point: a named point for restore
 *
 * Permission checking for this function is managed through the normal
 * GRANT system.
 */
export function pg_create_restore_point(fcinfo: FunctionCallInfoBaseData): Datum {
  const restore_name: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let restore_name_str: Ptr = null;
  let restorepoint: XLogRecPtr = 0;
  if (RecoveryInProgress()) {
    throw ereport(21, $c, 270, 'pg_create_restore_point')(errcode(325), errmsg("recovery is in progress"), errhint("WAL control functions cannot be executed during recovery."));
  }
  if (!(wal_level >= WAL_LEVEL_REPLICA)) {
    throw ereport(21, $c, 276, 'pg_create_restore_point')(errcode(325), errmsg("WAL level not sufficient for creating a restore point"), errhint("\"wal_level\" must be set to \"replica\" or \"logical\" at server start."));
  }
  restore_name_str = text_to_cstring(restore_name);
  if (strlen(restore_name_str) >= MAXFNAMELEN) {
    throw ereport(21, $c, 284, 'pg_create_restore_point')(errcode(50856066), errmsg("value too long for restore point (maximum %d characters)", 63));
  }
  restorepoint = XLogRestorePoint(restore_name_str);
  // As a convenience, return the WAL location of the restore point record
  return LSNGetDatum(restorepoint);
}

/**
 * Report the current WAL write location (same format as pg_backup_start etc)
 *
 * This is useful for determining how much of WAL is visible to an external
 * archiving process.  Note that the data before this point is written out
 * to the kernel, but is not necessarily synced to disk.
 */
export function pg_current_wal_lsn(fcinfo: FunctionCallInfoBaseData): Datum {
  let current_recptr: XLogRecPtr = 0;
  if (RecoveryInProgress()) {
    throw ereport(21, $c, 309, 'pg_current_wal_lsn')(errcode(325), errmsg("recovery is in progress"), errhint("WAL control functions cannot be executed during recovery."));
  }
  current_recptr = GetXLogWriteRecPtr();
  return LSNGetDatum(current_recptr);
}

/**
 * Report the current WAL insert location (same format as pg_backup_start etc)
 *
 * This function is mostly for debugging purposes.
 */
export function pg_current_wal_insert_lsn(fcinfo: FunctionCallInfoBaseData): Datum {
  let current_recptr: XLogRecPtr = 0;
  if (RecoveryInProgress()) {
    throw ereport(21, $c, 330, 'pg_current_wal_insert_lsn')(errcode(325), errmsg("recovery is in progress"), errhint("WAL control functions cannot be executed during recovery."));
  }
  current_recptr = GetXLogInsertRecPtr();
  return LSNGetDatum(current_recptr);
}

/**
 * Report the current WAL flush location (same format as pg_backup_start etc)
 *
 * This function is mostly for debugging purposes.
 */
export function pg_current_wal_flush_lsn(fcinfo: FunctionCallInfoBaseData): Datum {
  let current_recptr: XLogRecPtr = 0;
  if (RecoveryInProgress()) {
    throw ereport(21, $c, 351, 'pg_current_wal_flush_lsn')(errcode(325), errmsg("recovery is in progress"), errhint("WAL control functions cannot be executed during recovery."));
  }
  current_recptr = GetFlushRecPtr(null);
  return LSNGetDatum(current_recptr);
}

/**
 * Report the last WAL receive location (same format as pg_backup_start etc)
 *
 * This is useful for determining how much of WAL is guaranteed to be received
 * and synced to disk by walreceiver.
 */
export function pg_last_wal_receive_lsn(fcinfo: FunctionCallInfoBaseData): Datum {
  let recptr: XLogRecPtr = 0;
  recptr = GetWalRcvFlushRecPtr(null, null);
  if (recptr === 0) {
    fcinfo.isnull = true;
    return 0;
  }
  return LSNGetDatum(recptr);
}

/**
 * Report the last WAL replay location (same format as pg_backup_start etc)
 *
 * This is useful for determining how much of WAL is visible to read-only
 * connections during recovery.
 */
export function pg_last_wal_replay_lsn(fcinfo: FunctionCallInfoBaseData): Datum {
  let recptr: XLogRecPtr = 0;
  recptr = GetXLogReplayRecPtr(null);
  if (recptr === 0) {
    fcinfo.isnull = true;
    return 0;
  }
  return LSNGetDatum(recptr);
}

/**
 * Compute an xlog file name and decimal byte offset given a WAL location,
 * such as is returned by pg_backup_stop() or pg_switch_wal().
 */
export function pg_walfile_name_offset(fcinfo: FunctionCallInfoBaseData): Datum {
  let xlogsegno: XLogSegNo = 0;
  let xrecoff: number = 0;
  const locationpoint: XLogRecPtr = DatumGetLSN(fcinfo.args[0].value);
  let resultTupleDesc: TupleDescData = null;
  let resultHeapTuple: HeapTupleData = null;
  let result: Datum = 0;
  if (RecoveryInProgress()) {
    throw ereport(21, $c, 417, 'pg_walfile_name_offset')(errcode(325), errmsg("recovery is in progress"), errhint("%s cannot be executed during recovery.", "pg_walfile_name_offset()"));
  }
  // Construct a tuple descriptor for the result row.  This must match this
  // function's pg_proc entry!
  resultTupleDesc = CreateTemplateTupleDesc(2);
  TupleDescInitEntry(resultTupleDesc, 1, $("file_name"), TEXTOID, -1, 0);
  TupleDescInitEntry(resultTupleDesc, 2, $("file_offset"), INT4OID, -1, 0);
  TupleDescFinalize(resultTupleDesc);
  resultTupleDesc = BlessTupleDesc(resultTupleDesc);
  // xlogfilename
  xlogsegno = Math.trunc(locationpoint / wal_segment_size);
  const xlogfilename = newBytes(64);
  XLogFileName(xlogfilename, GetWALInsertionTimeLine(), xlogsegno, wal_segment_size);
  const values = newArray<Datum>(2, 0);
  values[0] = cstring_to_text(xlogfilename) ?? 0;
  const isnull = newArray(2, false);
  isnull[0] = false;
  // offset
  xrecoff = and64(locationpoint, wal_segment_size - 1) >>> 0;
  values[1] = UInt32GetDatum(xrecoff);
  isnull[1] = false;
  // Tuple jam: Having first prepared your Datums, then squash together
  resultHeapTuple = heap_form_tuple(resultTupleDesc, values, isnull);
  result = HeapTupleGetDatum(resultHeapTuple);
  return result;
}

/**
 * Compute an xlog file name given a WAL location,
 * such as is returned by pg_backup_stop() or pg_switch_wal().
 */
export function pg_walfile_name(fcinfo: FunctionCallInfoBaseData): Datum {
  let xlogsegno: XLogSegNo = 0;
  const locationpoint: XLogRecPtr = DatumGetLSN(fcinfo.args[0].value);
  if (RecoveryInProgress()) {
    throw ereport(21, $c, 476, 'pg_walfile_name')(errcode(325), errmsg("recovery is in progress"), errhint("%s cannot be executed during recovery.", "pg_walfile_name()"));
  }
  xlogsegno = Math.trunc(locationpoint / wal_segment_size);
  const xlogfilename = newBytes(64);
  XLogFileName(xlogfilename, GetWALInsertionTimeLine(), xlogsegno, wal_segment_size);
  return cstring_to_text(xlogfilename) ?? 0;
}

/**
 * Extract the sequence number and the timeline ID from given a WAL file
 * name.
 */
export function pg_split_walfile_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const fname: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  let fname_upper: Ptr = null;
  let p$: Mem = null, p = 0;
  const tli = [0];
  const segno = [0];
  const tupdesc = [null] as Arr<TupleDescData>;
  let tuple: HeapTupleData = null;
  let result: Datum = 0;
  fname_upper = pstrdup(fname);
  // Capitalize WAL file name.
  for (p$ = memOf(fname_upper), p = offOf(fname_upper); p$.i8[p]; ptrTo(p$, p++)) {
    p$.i8[p] = toInt8(pg_ascii_toupper(p$.i8[p] & 0xff));
  }
  if (!IsXLogFileName(fname_upper)) {
    throw ereport(21, $c, 516, 'pg_split_walfile_name')(errcode(50856066), errmsg("invalid WAL file name \"%s\"", fname));
  }
  XLogFromFileName(fname_upper, tli, segno, wal_segment_size);
  if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
    throw elog(21, $c, 523, 'pg_split_walfile_name')("return type must be a row type");
  }
  const buf = newBytes(256);
  // Convert to numeric.
  pg_snprintf(buf, 256, "%lu", segno[0]);
  const values = padArray(newArray<Datum>(2, 0), [0]);
  values[0] = DirectFunctionCall3Coll(numeric_in, 0, CStringGetDatum(buf), ObjectIdGetDatum(0), Int32GetDatum(-1));
  values[1] = Int64GetDatum(BigInt(tli[0]));
  const isnull = padArray(newArray(2, false), [false]);
  tuple = heap_form_tuple(tupdesc[0], values, isnull);
  result = HeapTupleGetDatum(tuple);
  return result;
}

/**
 * pg_wal_replay_pause - Request to pause recovery
 *
 * Permission checking for this function is managed through the normal
 * GRANT system.
 */
export function pg_wal_replay_pause(fcinfo: FunctionCallInfoBaseData): Datum {
  if (!RecoveryInProgress()) {
    throw ereport(21, $c, 552, 'pg_wal_replay_pause')(errcode(325), errmsg("recovery is not in progress"), errhint("Recovery control functions can only be executed during recovery."));
  }
  if (PromoteIsTriggered()) {
    throw ereport(21, $c, 558, 'pg_wal_replay_pause')(errcode(325), errmsg("standby promotion is ongoing"), errhint("%s cannot be executed after promotion is triggered.", "pg_wal_replay_pause()"));
  }
  SetRecoveryPause(true);
  // wake up the recovery process so that it can process the pause request
  WakeupRecovery();
  return 0;
}

/**
 * pg_wal_replay_resume - resume recovery now
 *
 * Permission checking for this function is managed through the normal
 * GRANT system.
 */
export function pg_wal_replay_resume(fcinfo: FunctionCallInfoBaseData): Datum {
  if (!RecoveryInProgress()) {
    throw ereport(21, $c, 582, 'pg_wal_replay_resume')(errcode(325), errmsg("recovery is not in progress"), errhint("Recovery control functions can only be executed during recovery."));
  }
  if (PromoteIsTriggered()) {
    throw ereport(21, $c, 588, 'pg_wal_replay_resume')(errcode(325), errmsg("standby promotion is ongoing"), errhint("%s cannot be executed after promotion is triggered.", "pg_wal_replay_resume()"));
  }
  SetRecoveryPause(false);
  return 0;
}

/** pg_is_wal_replay_paused */
export function pg_is_wal_replay_paused(fcinfo: FunctionCallInfoBaseData): Datum {
  if (!RecoveryInProgress()) {
    throw ereport(21, $c, 606, 'pg_is_wal_replay_paused')(errcode(325), errmsg("recovery is not in progress"), errhint("Recovery control functions can only be executed during recovery."));
  }
  return BoolGetDatum(GetRecoveryPauseState() !== RECOVERY_NOT_PAUSED);
}

/**
 * pg_get_wal_replay_pause_state - Returns the recovery pause state.
 *
 * Returned values:
 *
 * 'not paused' - if pause is not requested
 * 'pause requested' - if pause is requested but recovery is not yet paused
 * 'paused' - if recovery is paused
 */
export function pg_get_wal_replay_pause_state(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: RecoveryPauseState = 0;
  if (!RecoveryInProgress()) {
    throw ereport(21, $c, 629, 'pg_get_wal_replay_pause_state')(errcode(325), errmsg("recovery is not in progress"), errhint("Recovery control functions can only be executed during recovery."));
  }
  state_ = GetRecoveryPauseState();
  // get the recovery pause state
  return cstring_to_text(GetRecoveryPauseStateString(state_)) ?? 0;
}

/**
 * Returns timestamp of latest processed commit/abort record.
 *
 * When the server has been started normally without recovery the function
 * returns NULL.
 */
export function pg_last_xact_replay_timestamp(fcinfo: FunctionCallInfoBaseData): Datum {
  let xtime: TimestampTz = 0n;
  xtime = GetLatestXTime();
  if (xtime === 0n) {
    fcinfo.isnull = true;
    return 0;
  }
  return TimestampTzGetDatum(xtime);
}

/** Returns bool with current recovery mode, a global state. */
export function pg_is_in_recovery(fcinfo: FunctionCallInfoBaseData): Datum {
  return BoolGetDatum(RecoveryInProgress());
}

/** Compute the difference in bytes between two WAL locations. */
export function pg_wal_lsn_diff(fcinfo: FunctionCallInfoBaseData): Datum {
  let result: Datum = 0;
  result = DirectFunctionCall2Coll(pg_lsn_mi, 0, fcinfo.args[0].value, fcinfo.args[1].value);
  return result;
}

/**
 * Promotes a standby server.
 *
 * A result of "true" means that promotion has been completed if "wait" is
 * "true", or initiated if "wait" is false.
 */
export function pg_promote(fcinfo: FunctionCallInfoBaseData): Datum {
  const wait: boolean = DatumGetBool(fcinfo.args[0].value);
  const wait_seconds: number = DatumGetInt32(fcinfo.args[1].value);
  let promote_file: FILE = null;
  let end_time: TimestampTz = 0n;
  if (!RecoveryInProgress()) {
    throw ereport(21, $c, 697, 'pg_promote')(errcode(325), errmsg("recovery is not in progress"), errhint("Recovery control functions can only be executed during recovery."));
  }
  if (wait_seconds <= 0) {
    throw ereport(21, $c, 703, 'pg_promote')(errcode(50331778), errmsg("\"wait_seconds\" must not be negative or zero"));
  }
  // create the promote signal file
  promote_file = AllocateFile($("promote"), $("w"));
  if (promote_file === null) {
    throw ereport(21, $c, 710, 'pg_promote')(errcode_for_file_access(), errmsg("could not create file \"%s\": %m", "promote"));
  }
  if (FreeFile(promote_file)) {
    throw ereport(21, $c, 716, 'pg_promote')(errcode_for_file_access(), errmsg("could not write file \"%s\": %m", "promote"));
  }
  // signal the postmaster
  if (kill(PostmasterPid, SIGUSR1) !== 0) {
    unlink($("promote"));
    throw ereport(21, $c, 725, 'pg_promote')(errcode(517), errmsg("failed to send signal to postmaster: %m"));
  }
  // return immediately if waiting was not requested
  if (!wait) {
    return BoolGetDatum(true);
  }
  // wait for the amount of time wanted until promotion
  end_time = BigInt.asIntN(64, GetCurrentTimestamp() + BigInt.asIntN(64, BigInt(wait_seconds) * 1000000n));
  while (GetCurrentTimestamp() < end_time) {
    let rc: number = 0;
    ResetLatch(MyLatch);
    if (!RecoveryInProgress()) {
      return BoolGetDatum(true);
    }
    CHECK_FOR_INTERRUPTS();
    rc = WaitLatch(MyLatch, WL_LATCH_SET | WL_TIMEOUT | WL_POSTMASTER_DEATH, 100, WAIT_EVENT_PROMOTE);
    // Emergency bailout if postmaster has died.  This is to avoid the
    // necessity for manual cleanup of all postmaster children.
    if (rc & WL_POSTMASTER_DEATH) {
      throw ereport(22, $c, 757, 'pg_promote')(errcode(16908741), errmsg("terminating connection due to unexpected postmaster exit"), errcontext_msg("while waiting on promotion"));
    }
  }
  ereport(19, $c, 763, 'pg_promote')?.(errmsg_plural($("server did not promote within %d second"), $("server did not promote within %d seconds"), wait_seconds, wait_seconds));
  return BoolGetDatum(false);
}

/**
 * pg_stat_get_recovery - returns information about WAL recovery state
 *
 * Returns NULL when not in recovery or when the caller lacks
 * pg_read_all_stats privileges; one row otherwise.
 */
export function pg_stat_get_recovery(fcinfo: FunctionCallInfoBaseData): Datum {
  const tupdesc = [null] as Arr<TupleDescData>;
  let values: Arr<Datum> = null;
  let nulls: Arr<boolean> = null;
  // Local copies of shared state
  let promote_triggered: boolean = false;
  let last_replayed_read_lsn: XLogRecPtr = 0;
  let last_replayed_end_lsn: XLogRecPtr = 0;
  let last_replayed_tli: TimeLineID = 0;
  let replay_end_lsn: XLogRecPtr = 0;
  let replay_end_tli: TimeLineID = 0;
  let recovery_last_xact_time: TimestampTz = 0n;
  let current_chunk_start_time: TimestampTz = 0n;
  let pause_state: RecoveryPauseState = 0;
  if (!RecoveryInProgress()) {
    fcinfo.isnull = true;
    return 0;
  }
  if (!has_privs_of_role(GetUserId(), ROLE_PG_READ_ALL_STATS)) {
    fcinfo.isnull = true;
    return 0;
  }
  // Take a lock to ensure value consistency
  spinOn(XLogRecoveryCtl.$m, XLogRecoveryCtl.$o + 96);
  promote_triggered = XLogRecoveryCtl.SharedPromoteIsTriggered;
  last_replayed_read_lsn = XLogRecoveryCtl.lastReplayedReadRecPtr;
  last_replayed_end_lsn = XLogRecoveryCtl.lastReplayedEndRecPtr;
  last_replayed_tli = XLogRecoveryCtl.lastReplayedTLI;
  replay_end_lsn = XLogRecoveryCtl.replayEndRecPtr;
  replay_end_tli = XLogRecoveryCtl.replayEndTLI;
  recovery_last_xact_time = XLogRecoveryCtl.recoveryLastXTime;
  current_chunk_start_time = XLogRecoveryCtl.currentChunkStartTime;
  pause_state = XLogRecoveryCtl.recoveryPauseState;
  spinOff(XLogRecoveryCtl.$m, XLogRecoveryCtl.$o + 96);
  if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
    throw elog(21, $c, 815, 'pg_stat_get_recovery')("return type must be a row type");
  }
  values = newArray<Datum>(tupdesc[0].natts, 0);
  nulls = newArray(tupdesc[0].natts, false);
  values[0] = BoolGetDatum(promote_triggered);
  if (last_replayed_read_lsn !== 0) {
    values[1] = LSNGetDatum(last_replayed_read_lsn);
  } else {
    nulls[1] = true;
  }
  if (last_replayed_end_lsn !== 0) {
    values[2] = LSNGetDatum(last_replayed_end_lsn);
  } else {
    nulls[2] = true;
  }
  if (last_replayed_end_lsn !== 0) {
    values[3] = Int32GetDatum(last_replayed_tli | 0);
  } else {
    nulls[3] = true;
  }
  if (replay_end_lsn !== 0) {
    values[4] = LSNGetDatum(replay_end_lsn);
  } else {
    nulls[4] = true;
  }
  if (replay_end_lsn !== 0) {
    values[5] = Int32GetDatum(replay_end_tli | 0);
  } else {
    nulls[5] = true;
  }
  if (recovery_last_xact_time !== 0n) {
    values[6] = TimestampTzGetDatum(recovery_last_xact_time);
  } else {
    nulls[6] = true;
  }
  if (current_chunk_start_time !== 0n) {
    values[7] = TimestampTzGetDatum(current_chunk_start_time);
  } else {
    nulls[7] = true;
  }
  values[8] = cstring_to_text(GetRecoveryPauseStateString(pause_state)) ?? 0;
  return HeapTupleGetDatum(heap_form_tuple(tupdesc[0], values, nulls));
}

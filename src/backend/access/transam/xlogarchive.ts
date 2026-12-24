// xlogarchive.c
//   Functions for archiving WAL files and restoring from the archive.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// src/backend/access/transam/xlogarchive.c
import { GetOldestRestartPoint, GetRecoveryState, XLogArchiveMode, wal_segment_size } from './xlog.ts';
import { ArchiveRecoveryRequested, StandbyMode, recoveryRestoreCommand } from './xlogrecovery.ts';
import { PgArchForceDirScan, PgArchWakeup } from '../../postmaster/pgarch.ts';
import { PostRestoreCommand, PreRestoreCommand } from '../../postmaster/startup.ts';
import { WalSndRqstFileReload, WalSndWakeup } from '../../replication/walsender.ts';
import { AllocateFile, FreeFile, durable_rename } from '../../storage/file/fd.ts';
import { proc_exit } from '../../storage/ipc/ipc.ts';
import { errcode_for_file_access, errdetail, errmsg, errmsg_internal } from '../../utils/error/elog.ts';
import { IsUnderPostmaster } from '../../utils/init/globals.ts';
import { BuildRestoreCommand } from '../../../common/archive.ts';
import { replace_percent_placeholders } from '../../../common/percentrepl.ts';
import { wait_result_is_any_signal, wait_result_is_signal, wait_result_to_str } from '../../../common/wait_error.ts';
import { ARCHIVE_MODE_ALWAYS, ARCHIVE_MODE_OFF, RECOVERY_STATE_ARCHIVE } from '../../../include/access/xlog.ts';
import { IsTLHistoryFileName, StatusFilePath, XLogFileName } from '../../../include/access/xlog_internal.inline.ts';
import { MAXPGPATH } from '../../../include/pg_config_manual.ts';
import { ENOENT, SIGTERM, stat_ } from '../../../include/system.ts';
import { DEBUG1, ERROR, FATAL, LOG, WARNING } from '../../../include/utils/elog.ts';
import { pgstat_report_wait_end, pgstat_report_wait_start } from '../../../include/utils/wait_event.inline.ts';
import { WAIT_EVENT_RESTORE_COMMAND } from '../../../include/utils/wait_event_types.ts';
import { $, Ptr, newBytes } from '../../../runtime/c.ts';
import { ereport } from '../../../runtime/error.ts';
import { stat, unlink } from '../../../runtime/io.ts';
import { errno, strcmp, strcpy, strlcpy } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import { fflush, system } from '../../../runtime/stdio.ts';
import type { TimeLineID, XLogRecPtr, XLogSegNo } from '../../../include/access/xlogdefs.ts';
import type { FILE } from '../../../runtime/stdio.ts';

/** For error reports. */
const $c = 'xlogarchive.c';

/**
 * Attempt to retrieve the specified file from off-line archival storage.
 * If successful, fill "path" with its complete path (note that this will be
 * a temp file name that doesn't follow the normal naming convention), and
 * return true.
 *
 * If not successful, fill "path" with the name of the normal on-line file
 * (which may or may not actually exist, but we'll try to use it), and return
 * false.
 *
 * For fixed-size files, the caller may pass the expected size as an
 * additional crosscheck on successful recovery.  If the file size is not
 * known, set expectedSize = 0.
 *
 * When 'cleanupEnabled' is false, refrain from deleting any old WAL segments
 * in the archive. This is used when fetching the initial checkpoint record,
 * when we are not yet sure how far back we need the WAL.
 */
export function RestoreArchivedFile(path: Ptr, xlogfname: Ptr, recovername: Ptr, expectedSize: number, cleanupEnabled: boolean): boolean {
  let xlogpath: Ptr;
  let xlogRestoreCmd: Ptr = null;
  let lastRestartPointFname: Ptr;
  let rc: number = 0;
  let stat_buf: stat_;
  let restartSegNo: XLogSegNo = 0;
  let restartRedoPtr = [0];
  let restartTli = [0];
  not_available: {
    xlogpath = newBytes(1024);
    lastRestartPointFname = newBytes(1024);
    stat_buf = new stat_();
    // Ignore restore_command when not in archive recovery (meaning we are in
    // crash recovery).
    if (!ArchiveRecoveryRequested) {
      break not_available;
    }
    // In standby mode, restore_command might not be supplied
    if (recoveryRestoreCommand === null || strcmp(recoveryRestoreCommand, $("")) === 0) {
      break not_available;
    }
    // When doing archive recovery, we always prefer an archived log file even
    // if a file of the same name exists in XLOGDIR.  The reason is that the
    // file in XLOGDIR could be an old, un-filled or partly-filled version
    // that was copied and restored as part of backing up $PGDATA.
    //
    // We could try to optimize this slightly by checking the local copy
    // lastchange timestamp against the archived copy, but we have no API to
    // do this, nor can we guarantee that the lastchange timestamp was
    // preserved correctly when we copied to archive. Our aim is robustness,
    // so we elect not to do this.
    //
    // If we cannot obtain the log file from the archive, however, we will try
    // to use the XLOGDIR file if it exists.  This is so that we can make use
    // of log segments that weren't yet transferred to the archive.
    //
    // Notice that we don't actually overwrite any files when we copy back
    // from archive because the restore_command may inadvertently restore
    // inappropriate xlogs, or they may be corrupt, so we may wish to fallback
    // to the segments remaining in current XLOGDIR later. The
    // copy-from-archive filename is always the same, ensuring that we don't
    // run out of disk space on long recoveries.
    pg_snprintf(xlogpath, MAXPGPATH, "pg_wal/%s", recovername);
    // Make sure there is no existing file named recovername.
    if (stat(xlogpath, stat_buf) !== 0) {
      if (errno !== ENOENT) {
        throw ereport(22, $c, 110, 'RestoreArchivedFile')(errcode_for_file_access(), errmsg("could not stat file \"%s\": %m", xlogpath));
      }
    } else {
      if (unlink(xlogpath) !== 0) {
        throw ereport(22, $c, 118, 'RestoreArchivedFile')(errcode_for_file_access(), errmsg("could not remove file \"%s\": %m", xlogpath));
      }
    }
    // Calculate the archive file cutoff point for use during log shipping
    // replication. All files earlier than this point can be deleted from the
    // archive, though there is no requirement to do so.
    //
    // If cleanup is not enabled, initialise this with the filename of
    // InvalidXLogRecPtr, which will prevent the deletion of any WAL files
    // from the archive because of the alphabetic sorting property of WAL
    // filenames.
    //
    // Once we have successfully located the redo pointer of the checkpoint
    // from which we start recovery we never request a file prior to the redo
    // pointer of the last restartpoint. When redo begins we know that we have
    // successfully located it, so there is no need for additional status
    // flags to signify the point when we can begin deleting WAL files from
    // the archive.
    if (cleanupEnabled) {
      GetOldestRestartPoint(restartRedoPtr, restartTli);
      restartSegNo = Math.trunc(restartRedoPtr[0] / wal_segment_size);
      XLogFileName(lastRestartPointFname, restartTli[0], restartSegNo, wal_segment_size);
      // we shouldn't need anything earlier than last restart point
    } else {
      XLogFileName(lastRestartPointFname, 0, 0, wal_segment_size);
    }
    // Build the restore command to execute
    xlogRestoreCmd = BuildRestoreCommand(recoveryRestoreCommand, xlogpath, xlogfname, lastRestartPointFname);
    ereport(12, $c, 158, 'RestoreArchivedFile')?.(errmsg_internal("executing restore command \"%s\"", xlogRestoreCmd));
    fflush(null);
    pgstat_report_wait_start(WAIT_EVENT_RESTORE_COMMAND);
    // PreRestoreCommand() informs the SIGTERM handler for the startup process
    // that it should proc_exit() right away.  This is done for the duration
    // of the system() call because there isn't a good way to break out while
    // it is executing.  Since we might call proc_exit() in a signal handler,
    // it is best to put any additional logic before or after the
    // PreRestoreCommand()/PostRestoreCommand() section.
    PreRestoreCommand();
    // Copy xlog from archival storage to XLOGDIR
    rc = system(xlogRestoreCmd);
    PostRestoreCommand();
    pgstat_report_wait_end();
    pfree(xlogRestoreCmd);
    if (rc === 0) {
      // command apparently succeeded, but let's make sure the file is
      // really there now and has the correct size.
      if (stat(xlogpath, stat_buf) === 0) {
        if (expectedSize > 0 && stat_buf.st_size !== expectedSize) {
          let elevel: number = 0;
          // If we find a partial file in standby mode, we assume it's
          // because it's just being copied to the archive, and keep
          // trying.
          //
          // Otherwise treat a wrong-sized file as FATAL to ensure the
          // DBA would notice it, but is that too strong? We could try
          // to plow ahead with a local copy of the file ... but the
          // problem is that there probably isn't one, and we'd
          // incorrectly conclude we've reached the end of WAL and we're
          // done recovering ...
          if (StandbyMode && stat_buf.st_size < expectedSize) {
            elevel = DEBUG1;
          } else {
            elevel = FATAL;
          }
          ereport(elevel, $c, 213, 'RestoreArchivedFile')?.(errmsg("archive file \"%s\" has wrong size: %lld instead of %lld", xlogfname, stat_buf.st_size, expectedSize));
          return false;
        } else {
          ereport(15, $c, 222, 'RestoreArchivedFile')?.(errmsg("restored log file \"%s\" from archive", xlogfname));
          strcpy(path, xlogpath);
          return true;
        }
      } else {
        // stat failed
        const elevel: number = errno === ENOENT ? LOG : FATAL;
        ereport(elevel, $c, 234, 'RestoreArchivedFile')?.(errcode_for_file_access(), errmsg("could not stat file \"%s\": %m", xlogpath), errdetail("\"restore_command\" returned a zero exit status, but stat() failed."));
      }
    }
    // Remember, we rollforward UNTIL the restore fails so failure here is
    // just part of the process... that makes it difficult to determine
    // whether the restore failed because there isn't an archive to restore,
    // or because the administrator has specified the restore program
    // incorrectly.  We have to assume the former.
    //
    // However, if the failure was due to any sort of signal, it's best to
    // punt and abort recovery.  (If we "return false" here, upper levels will
    // assume that recovery is complete and start up the database!) It's
    // essential to abort on child SIGINT and SIGQUIT, because per spec
    // system() ignores SIGINT and SIGQUIT while waiting; if we see one of
    // those it's a good bet we should have gotten it too.
    //
    // On SIGTERM, assume we have received a fast shutdown request, and exit
    // cleanly. It's pure chance whether we receive the SIGTERM first, or the
    // child process. If we receive it first, the signal handler will call
    // proc_exit, otherwise we do it here. If we or the child process received
    // SIGTERM for any other reason than a fast shutdown request, postmaster
    // will perform an immediate shutdown when it sees us exiting
    // unexpectedly.
    //
    // We treat hard shell errors such as "command not found" as fatal, too.
    if (wait_result_is_signal(rc, SIGTERM)) {
      proc_exit(1);
    }
    ereport(wait_result_is_any_signal(rc, true) ? 22 : 13, $c, 268, 'RestoreArchivedFile')?.(errmsg("could not restore file \"%s\" from archive: %s", xlogfname, wait_result_to_str(rc)));
  }
  // if an archived file is not available, there might still be a version of
  // this file in XLOGDIR, so return that as the filename to open.
  //
  // In many recovery scenarios we expect this to fail also, but if so that
  // just means we've reached the end of WAL.
  pg_snprintf(path, MAXPGPATH, "pg_wal/%s", xlogfname);
  return false;
}

/**
 * Attempt to execute an external shell command during recovery.
 *
 * 'command' is the shell command to be executed, 'commandName' is a
 * human-readable name describing the command emitted in the logs. If
 * 'failOnSignal' is true and the command is killed by a signal, a FATAL
 * error is thrown. Otherwise a WARNING is emitted.
 *
 * This is currently used for recovery_end_command and archive_cleanup_command.
 */
export function ExecuteRecoveryCommand(command: Ptr, commandName: Ptr, failOnSignal: boolean, wait_event_info: number): void {
  let xlogRecoveryCmd: Ptr = null;
  let rc: number = 0;
  let restartSegNo: XLogSegNo = 0;
  const restartRedoPtr = [0];
  const restartTli = [0];
  // Calculate the archive file cutoff point for use during log shipping
  // replication. All files earlier than this point can be deleted from the
  // archive, though there is no requirement to do so.
  GetOldestRestartPoint(restartRedoPtr, restartTli);
  restartSegNo = Math.trunc(restartRedoPtr[0] / wal_segment_size);
  const lastRestartPointFname = newBytes(1024);
  XLogFileName(lastRestartPointFname, restartTli[0], restartSegNo, wal_segment_size);
  // construct the command to be executed
  xlogRecoveryCmd = replace_percent_placeholders(command, commandName, "r", lastRestartPointFname);
  ereport(12, $c, 323, 'ExecuteRecoveryCommand')?.(errmsg_internal("executing %s \"%s\"", commandName, command));
  // execute the constructed command
  fflush(null);
  pgstat_report_wait_start(wait_event_info);
  rc = system(xlogRecoveryCmd);
  pgstat_report_wait_end();
  pfree(xlogRecoveryCmd);
  if (rc !== 0) {
    // If the failure was due to any sort of signal, it's best to punt and
    // abort recovery.  See comments in RestoreArchivedFile().
    ereport(failOnSignal && wait_result_is_any_signal(rc, true) ? 22 : 19, $c, 342, 'ExecuteRecoveryCommand')?.(errmsg("%s \"%s\": %s", commandName, command, wait_result_to_str(rc)));
    // translator: First %s represents a postgresql.conf parameter name like
    // "recovery_end_command", the 2nd is the value of that parameter, the
    // third an already translated error message.
  }
}

/**
 * A file was restored from the archive under a temporary filename (path),
 * and now we want to keep it. Rename it under the permanent filename in
 * pg_wal (xlogfname), replacing any existing file with the same name.
 */
export function KeepFileRestoredFromArchive(path: Ptr, xlogfname: Ptr): void {
  let reload: boolean = false;
  const xlogfpath = newBytes(1024);
  pg_snprintf(xlogfpath, MAXPGPATH, "pg_wal/%s", xlogfname);
  const statbuf = new stat_();
  if (stat(xlogfpath, statbuf) === 0) {
    const oldpath = newBytes(1024);
    // same-size buffers, so this never truncates
    strlcpy(oldpath, xlogfpath, MAXPGPATH);
    if (unlink(oldpath) !== 0) {
      throw ereport(22, $c, 398, 'KeepFileRestoredFromArchive')(errcode_for_file_access(), errmsg("could not remove file \"%s\": %m", xlogfpath));
    }
    reload = true;
  }
  durable_rename(path, xlogfpath, ERROR);
  // Create .done file forcibly to prevent the restored segment from being
  // archived again later.
  if (XLogArchiveMode !== ARCHIVE_MODE_ALWAYS) {
    XLogArchiveForceDone(xlogfname);
  } else {
    XLogArchiveNotify(xlogfname);
  }
  // If the existing file was replaced, since walsenders might have it open,
  // request them to reload a currently-open segment. This is only required
  // for WAL segments, walsenders don't hold other files open, but there's
  // no harm in doing this too often, and we don't know what kind of a file
  // we're dealing with here.
  if (reload) {
    WalSndRqstFileReload();
  }
  // Signal walsender that new WAL has arrived. Again, this isn't necessary
  // if we restored something other than a WAL segment, but it does no harm
  // either.
  WalSndWakeup(true, false);
}

/**
 * XLogArchiveNotify
 *
 * Create an archive notification file
 *
 * The name of the notification file is the message that will be picked up
 * by the archiver, e.g. we write 0000000100000001000000C6.ready
 * and the archiver then knows to archive XLOGDIR/0000000100000001000000C6,
 * then when complete, rename it to 0000000100000001000000C6.done
 */
export function XLogArchiveNotify(xlog: Ptr): void {
  let fd: FILE = null;
  const archiveStatusPath = newBytes(1024);
  // insert an otherwise empty file called <XLOG>.ready
  StatusFilePath(archiveStatusPath, xlog, $(".ready"));
  fd = AllocateFile(archiveStatusPath, $("w"));
  if (fd === null) {
    ereport(15, $c, 455, 'XLogArchiveNotify')?.(errcode_for_file_access(), errmsg("could not create archive status file \"%s\": %m", archiveStatusPath));
    return;
  }
  if (FreeFile(fd)) {
    ereport(15, $c, 463, 'XLogArchiveNotify')?.(errcode_for_file_access(), errmsg("could not write archive status file \"%s\": %m", archiveStatusPath));
    return;
  }
  // Timeline history files are given the highest archival priority to lower
  // the chance that a promoted standby will choose a timeline that is
  // already in use.  However, the archiver ordinarily tries to gather
  // multiple files to archive from each scan of the archive_status
  // directory, which means that newly created timeline history files could
  // be left unarchived for a while.  To ensure that the archiver picks up
  // timeline history files as soon as possible, we force the archiver to
  // scan the archive_status directory the next time it looks for a file to
  // archive.
  if (IsTLHistoryFileName(xlog)) {
    PgArchForceDirScan();
  }
  // Notify archiver that it's got something to do
  if (IsUnderPostmaster) {
    PgArchWakeup();
  }
}

/** Convenience routine to notify using segment number representation of filename */
export function XLogArchiveNotifySeg(segno: XLogSegNo, tli: TimeLineID): void {
  const xlog = newBytes(64);
  XLogFileName(xlog, tli, segno, wal_segment_size);
  XLogArchiveNotify(xlog);
}

/**
 * XLogArchiveForceDone
 *
 * Emit notification forcibly that an XLOG segment file has been successfully
 * archived, by creating <XLOG>.done regardless of whether <XLOG>.ready
 * exists or not.
 */
export function XLogArchiveForceDone(xlog: Ptr): void {
  let fd: FILE = null;
  const archiveDone = newBytes(1024);
  // Exit if already known done
  StatusFilePath(archiveDone, xlog, $(".done"));
  const stat_buf = new stat_();
  if (stat(archiveDone, stat_buf) === 0) {
    return;
  }
  const archiveReady = newBytes(1024);
  // If .ready exists, rename it to .done
  StatusFilePath(archiveReady, xlog, $(".ready"));
  if (stat(archiveReady, stat_buf) === 0) {
    durable_rename(archiveReady, archiveDone, WARNING);
    return;
  }
  // insert an otherwise empty file called <XLOG>.done
  fd = AllocateFile(archiveDone, $("w"));
  if (fd === null) {
    ereport(15, $c, 535, 'XLogArchiveForceDone')?.(errcode_for_file_access(), errmsg("could not create archive status file \"%s\": %m", archiveDone));
    return;
  }
  if (FreeFile(fd)) {
    ereport(15, $c, 543, 'XLogArchiveForceDone')?.(errcode_for_file_access(), errmsg("could not write archive status file \"%s\": %m", archiveDone));
    return;
  }
}

/**
 * XLogArchiveCheckDone
 *
 * This is called when we are ready to delete or recycle an old XLOG segment
 * file or backup history file.  If it is okay to delete it then return true.
 * If it is not time to delete it, make sure a .ready file exists, and return
 * false.
 *
 * If <XLOG>.done exists, then return true; else if <XLOG>.ready exists,
 * then return false; else create <XLOG>.ready and return false.
 *
 * The reason we do things this way is so that if the original attempt to
 * create <XLOG>.ready fails, we'll retry during subsequent checkpoints.
 */
export function XLogArchiveCheckDone(xlog: Ptr): boolean {
  // The file is always deletable if archive_mode is "off".
  if (!(XLogArchiveMode > ARCHIVE_MODE_OFF)) {
    return true;
  }
  // During archive recovery, the file is deletable if archive_mode is not
  // "always".
  if (XLogArchiveMode !== ARCHIVE_MODE_ALWAYS && GetRecoveryState() === RECOVERY_STATE_ARCHIVE) {
    return true;
  }
  const archiveStatusPath = newBytes(1024);
  // At this point of the logic, note that we are either a primary with
  // archive_mode set to "on" or "always", or a standby with archive_mode
  // set to "always".
  // First check for .done --- this means archiver is done with it
  StatusFilePath(archiveStatusPath, xlog, $(".done"));
  const stat_buf = new stat_();
  if (stat(archiveStatusPath, stat_buf) === 0) {
    return true;
  }
  // check for .ready --- this means archiver is still busy with it
  StatusFilePath(archiveStatusPath, xlog, $(".ready"));
  if (stat(archiveStatusPath, stat_buf) === 0) {
    return false;
  }
  // Race condition --- maybe archiver just finished, so recheck
  StatusFilePath(archiveStatusPath, xlog, $(".done"));
  if (stat(archiveStatusPath, stat_buf) === 0) {
    return true;
  }
  // Retry creation of the .ready file
  XLogArchiveNotify(xlog);
  return false;
}

/**
 * XLogArchiveIsBusy
 *
 * Check to see if an XLOG segment file is still unarchived.
 * This is almost but not quite the inverse of XLogArchiveCheckDone: in
 * the first place we aren't chartered to recreate the .ready file, and
 * in the second place we should consider that if the file is already gone
 * then it's not busy.  (This check is needed to handle the race condition
 * that a checkpoint already deleted the no-longer-needed file.)
 */
export function XLogArchiveIsBusy(xlog: Ptr): boolean {
  const archiveStatusPath = newBytes(1024);
  // First check for .done --- this means archiver is done with it
  StatusFilePath(archiveStatusPath, xlog, $(".done"));
  const stat_buf = new stat_();
  if (stat(archiveStatusPath, stat_buf) === 0) {
    return false;
  }
  // check for .ready --- this means archiver is still busy with it
  StatusFilePath(archiveStatusPath, xlog, $(".ready"));
  if (stat(archiveStatusPath, stat_buf) === 0) {
    return true;
  }
  // Race condition --- maybe archiver just finished, so recheck
  StatusFilePath(archiveStatusPath, xlog, $(".done"));
  if (stat(archiveStatusPath, stat_buf) === 0) {
    return false;
  }
  // Check to see if the WAL file has been removed by checkpoint, which
  // implies it has already been archived, and explains why we can't see a
  // status file for it.
  pg_snprintf(archiveStatusPath, MAXPGPATH, "pg_wal/%s", xlog);
  if (stat(archiveStatusPath, stat_buf) !== 0 && errno === ENOENT) {
    return false;
  }
  return true;
}

/**
 * XLogArchiveIsReadyOrDone
 *
 * Check to see if an XLOG segment file has a .ready or .done file.
 * This is similar to XLogArchiveIsBusy(), but returns true if the file
 * is already archived or is about to be archived.
 *
 * This is currently only used at recovery.  During normal operation this
 * would be racy: the file might get removed or marked with .ready as we're
 * checking it, or immediately after we return.
 */
export function XLogArchiveIsReadyOrDone(xlog: Ptr): boolean {
  const archiveStatusPath = newBytes(1024);
  // First check for .done --- this means archiver is done with it
  StatusFilePath(archiveStatusPath, xlog, $(".done"));
  const stat_buf = new stat_();
  if (stat(archiveStatusPath, stat_buf) === 0) {
    return true;
  }
  // check for .ready --- this means archiver is still busy with it
  StatusFilePath(archiveStatusPath, xlog, $(".ready"));
  if (stat(archiveStatusPath, stat_buf) === 0) {
    return true;
  }
  // Race condition --- maybe archiver just finished, so recheck
  StatusFilePath(archiveStatusPath, xlog, $(".done"));
  if (stat(archiveStatusPath, stat_buf) === 0) {
    return true;
  }
  return false;
}

/**
 * XLogArchiveIsReady
 *
 * Check to see if an XLOG segment file has an archive notification (.ready)
 * file.
 */
export function XLogArchiveIsReady(xlog: Ptr): boolean {
  const archiveStatusPath = newBytes(1024);
  StatusFilePath(archiveStatusPath, xlog, $(".ready"));
  const stat_buf = new stat_();
  if (stat(archiveStatusPath, stat_buf) === 0) {
    return true;
  }
  return false;
}

/**
 * XLogArchiveCleanup
 *
 * Cleanup archive notification file(s) for a particular xlog segment
 */
export function XLogArchiveCleanup(xlog: Ptr): void {
  const archiveStatusPath = newBytes(1024);
  // Remove the .done file
  StatusFilePath(archiveStatusPath, xlog, $(".done"));
  unlink(archiveStatusPath);
  // should we complain about failure?
  // Remove the .ready file if present --- normally it shouldn't be
  StatusFilePath(archiveStatusPath, xlog, $(".ready"));
  unlink(archiveStatusPath);
  // should we complain about failure?
}

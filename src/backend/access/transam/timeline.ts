// timeline.c
//   Functions for reading and writing timeline history files.
//
// A timeline history file lists the timeline changes of the timeline, in
// a simple text format. They are archived along with the WAL segments.
//
// The files are named like "<tli>.history". For example, if the database
// starts up and switches to timeline 5, the timeline history file would be
// called "00000005.history".
//
// Each line in the file represents a timeline switch:
//
// <parentTLI> <switchpoint> <reason>
//
// parentTLI  ID of the parent timeline
// switchpoint XLogRecPtr of the WAL location where the switch happened
// reason    human-readable explanation of why the timeline was changed
//
// The fields are separated by tabs. Lines beginning with # are comments, and
// are ignored. Empty lines are also ignored.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// src/backend/access/transam/timeline.c
import { XLogArchiveMode } from './xlog.ts';
import { KeepFileRestoredFromArchive, RestoreArchivedFile, XLogArchiveNotify } from './xlogarchive.ts';
import { ArchiveRecoveryRequested } from './xlogrecovery.ts';
import { lcons, list_make1_impl } from '../../nodes/list.ts';
import { AllocateFile, CloseTransientFile, FreeFile, OpenTransientFile, data_sync_elevel, durable_rename, pg_fsync } from '../../storage/file/fd.ts';
import { errcode_for_file_access, errhint, errmsg } from '../../utils/error/elog.ts';
import { TimeLineHistoryEntry } from '../../../include/access/timeline.ts';
import { ARCHIVE_MODE_OFF } from '../../../include/access/xlog.ts';
import { TLHistoryFileName, TLHistoryFilePath } from '../../../include/access/xlog_internal.inline.ts';
import { InvalidXLogRecPtr } from '../../../include/access/xlogdefs.ts';
import { T_List } from '../../../include/nodes/nodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_make_ptr_cell } from '../../../include/nodes/pg_list.inline.ts';
import { MAXPGPATH } from '../../../include/pg_config_manual.ts';
import { ENOENT, ENOSPC, O_CREAT, O_EXCL, O_RDONLY, O_RDWR, _ISspace } from '../../../include/system.ts';
import { ERROR } from '../../../include/utils/elog.ts';
import { pgstat_report_wait_end, pgstat_report_wait_start } from '../../../include/utils/wait_event.inline.ts';
import { WAIT_EVENT_TIMELINE_HISTORY_FILE_SYNC, WAIT_EVENT_TIMELINE_HISTORY_FILE_WRITE, WAIT_EVENT_TIMELINE_HISTORY_READ, WAIT_EVENT_TIMELINE_HISTORY_SYNC, WAIT_EVENT_TIMELINE_HISTORY_WRITE } from '../../../include/utils/wait_event_types.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, elemAt, memOf, newBytes, offOf, ptrTo, shr64 } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { read, unlink, write } from '../../../runtime/io.ts';
import { __ctype_b_loc, errno, set_errno, strlen } from '../../../runtime/libc.ts';
import { pg_snprintf, sscanf } from '../../../runtime/printf.ts';
import { getpid } from '../../../runtime/process.ts';
import { ferror, fgets } from '../../../runtime/stdio.ts';
import type { TimeLineID, XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { FILE } from '../../../runtime/stdio.ts';

/** For error reports. */
const $c = 'timeline.c';

/**
 * Copies all timeline history files with id's between 'begin' and 'end'
 * from archive to pg_wal.
 */
export function restoreTimeLineHistoryFiles(begin: TimeLineID, end: TimeLineID): void {
  let tli: TimeLineID = 0;
  const histfname = newBytes(64);
  const path = newBytes(1024);
  for (tli = begin; tli < end; tli++) {
    if (tli === 1) {
      continue;
    }
    TLHistoryFileName(histfname, tli);
    if (RestoreArchivedFile(path, histfname, $("RECOVERYHISTORY"), 0, false)) {
      KeepFileRestoredFromArchive(path, histfname);
    }
  }
}

/**
 * Try to read a timeline's history file.
 *
 * If successful, return the list of component TLIs (the given TLI followed by
 * its ancestor TLIs).  If we can't find the history file, assume that the
 * timeline has no parents, and return a list of just the specified timeline
 * ID.
 */
export function readTimeLineHistory(targetTLI: TimeLineID): List {
  let result: List = null;
  let fd: FILE = null;
  let entry: TimeLineHistoryEntry = null;
  let lasttli: TimeLineID = 0;
  let prevend: XLogRecPtr = 0;
  let fromArchive: boolean = false;
  // Timeline 1 does not have a history file, so no need to check
  if (targetTLI === 1) {
    entry = new TimeLineHistoryEntry();
    entry.tli = targetTLI;
    entry.begin = entry.end = InvalidXLogRecPtr;
    return list_make1_impl(T_List, list_make_ptr_cell(entry));
  }
  const histfname = newBytes(64);
  const path = newBytes(1024);
  if (ArchiveRecoveryRequested) {
    TLHistoryFileName(histfname, targetTLI);
    fromArchive = RestoreArchivedFile(path, histfname, $("RECOVERYHISTORY"), 0, false);
  } else {
    TLHistoryFilePath(path, targetTLI);
  }
  fd = AllocateFile(path, $("r"));
  if (fd === null) {
    if (errno !== ENOENT) {
      throw ereport(22, $c, 110, 'readTimeLineHistory')(errcode_for_file_access(), errmsg("could not open file \"%s\": %m", path));
    }
    // Not there, so assume no parents
    entry = new TimeLineHistoryEntry();
    entry.tli = targetTLI;
    entry.begin = entry.end = InvalidXLogRecPtr;
    return list_make1_impl(T_List, list_make_ptr_cell(entry));
  }
  result = null;
  // Parse the file...
  prevend = InvalidXLogRecPtr;
  for (;;) {
    let res: Ptr = null;
    let ptr$: Mem = null, ptr = 0;
    const tli = [0];
    const switchpoint_hi = [0];
    const switchpoint_lo = [0];
    let nfields: number = 0;
    pgstat_report_wait_start(WAIT_EVENT_TIMELINE_HISTORY_READ);
    const fline = newBytes(1024);
    res = fgets(fline, 1024, fd);
    pgstat_report_wait_end();
    if (res === null) {
      if (ferror(fd)) {
        throw ereport(21, $c, 142, 'readTimeLineHistory')(errcode_for_file_access(), errmsg("could not read file \"%s\": %m", path));
      }
      break;
    }
    // skip leading whitespace and check for # comment
    for (ptr$ = memOf(fline), ptr = offOf(fline); ptr$.i8[ptr]; ptrTo(ptr$, ptr++)) {
      if ((__ctype_b_loc()[0][ptr$.i8[ptr] & 0xff] & _ISspace) === 0) {
        break;
      }
    }
    if (ptr$.i8[ptr] === 0 /* \x0 */ || ptr$.i8[ptr] === 35 /* '#' */) {
      continue;
    }
    nfields = sscanf(fline, "%u\t%X/%08X", tli, switchpoint_hi, switchpoint_lo);
    if (nfields < 1) {
      // expect a numeric timeline ID as first field of line
      throw ereport(22, $c, 163, 'readTimeLineHistory')(errmsg("syntax error in history file: %s", fline), errhint("Expected a numeric timeline ID."));
    }
    if (nfields !== 3) {
      throw ereport(22, $c, 168, 'readTimeLineHistory')(errmsg("syntax error in history file: %s", fline), errhint("Expected a write-ahead log switchpoint location."));
    }
    if (result !== null && tli[0] <= lasttli) {
      throw ereport(22, $c, 173, 'readTimeLineHistory')(errmsg("invalid data in history file: %s", fline), errhint("Timeline IDs must be in increasing sequence."));
    }
    lasttli = tli[0];
    entry = new TimeLineHistoryEntry();
    entry.tli = tli[0];
    entry.begin = prevend;
    entry.end = Number(BigInt.asUintN(64, BigInt(switchpoint_hi[0]) << 32n) | BigInt(switchpoint_lo[0]));
    prevend = entry.end;
    // Build list with newest item first
    result = lcons(entry, result);
    // we ignore the remainder of each line
  }
  FreeFile(fd);
  if (result !== null && targetTLI <= lasttli) {
    throw ereport(22, $c, 194, 'readTimeLineHistory')(errmsg("invalid data in history file \"%s\"", path), errhint("Timeline IDs must be less than child timeline's ID."));
  }
  // Create one more entry for the "tip" of the timeline, which has no entry
  // in the history file.
  entry = new TimeLineHistoryEntry();
  entry.tli = targetTLI;
  entry.begin = prevend;
  entry.end = InvalidXLogRecPtr;
  result = lcons(entry, result);
  // If the history file was fetched from archive, save it in pg_wal for
  // future reference.
  if (fromArchive) {
    KeepFileRestoredFromArchive(path, histfname);
  }
  return result;
}

/** Probe whether a timeline history file exists for the given timeline ID */
export function existsTimeLineHistory(probeTLI: TimeLineID): boolean {
  let fd: FILE = null;
  // Timeline 1 does not have a history file, so no need to check
  if (probeTLI === 1) {
    return false;
  }
  const path = newBytes(1024);
  if (ArchiveRecoveryRequested) {
    const histfname = newBytes(64);
    TLHistoryFileName(histfname, probeTLI);
    RestoreArchivedFile(path, histfname, $("RECOVERYHISTORY"), 0, false);
  } else {
    TLHistoryFilePath(path, probeTLI);
  }
  fd = AllocateFile(path, $("r"));
  if (fd !== null) {
    FreeFile(fd);
    return true;
  } else {
    if (errno !== ENOENT) {
      throw ereport(22, $c, 250, 'existsTimeLineHistory')(errcode_for_file_access(), errmsg("could not open file \"%s\": %m", path));
    }
    return false;
  }
}

/**
 * Find the newest existing timeline, assuming that startTLI exists.
 *
 * Note: while this is somewhat heuristic, it does positively guarantee
 * that (result + 1) is not a known timeline, and therefore it should
 * be safe to assign that ID to a new timeline.
 */
export function findNewestTimeLine(startTLI: TimeLineID): TimeLineID {
  let newestTLI: TimeLineID = 0;
  let probeTLI: TimeLineID = 0;
  // The algorithm is just to probe for the existence of timeline history
  // files.  XXX is it useful to allow gaps in the sequence?
  newestTLI = startTLI;
  for (probeTLI = (startTLI + 1) >>> 0; ; probeTLI++) {
    if (existsTimeLineHistory(probeTLI)) {
      newestTLI = probeTLI; // probeTLI exists
    } else {
      // doesn't exist, assume we're done
      break;
    }
  }
  return newestTLI;
}

/**
 * Create a new timeline history file.
 *
 * newTLI: ID of the new timeline
 * parentTLI: ID of its immediate parent
 * switchpoint: WAL location where the system switched to the new timeline
 * reason: human-readable explanation of why the timeline was switched
 *
 * Currently this is only used at the end recovery, and so there are no locking
 * considerations.  But we should be just as tense as XLogFileInit to avoid
 * emplacing a bogus file.
 */
export function writeTimeLineHistory(newTLI: TimeLineID, parentTLI: TimeLineID, switchpoint: XLogRecPtr, reason: Ptr): void {
  let srcfd: number = 0;
  let fd: number = 0;
  let nbytes: number = 0; // else bad selection of newTLI
  const tmppath = newBytes(1024);
  // Write into a temp file name.
  pg_snprintf(tmppath, MAXPGPATH, "pg_wal/xlogtemp.%d", getpid());
  unlink(tmppath);
  // do not use get_sync_bit() here --- want to fsync only at end of fill
  fd = OpenTransientFile(tmppath, O_RDWR | O_CREAT | O_EXCL);
  if (fd < 0) {
    throw ereport(21, $c, 328, 'writeTimeLineHistory')(errcode_for_file_access(), errmsg("could not create file \"%s\": %m", tmppath));
  }
  const histfname = newBytes(64);
  const path = newBytes(1024);
  // If a history file exists for the parent, copy it verbatim
  if (ArchiveRecoveryRequested) {
    TLHistoryFileName(histfname, parentTLI);
    RestoreArchivedFile(path, histfname, $("RECOVERYHISTORY"), 0, false);
  } else {
    TLHistoryFilePath(path, parentTLI);
  }
  srcfd = OpenTransientFile(path, O_RDONLY);
  const buffer = newBytes(8192);
  if (srcfd < 0) {
    if (errno !== ENOENT) {
      throw ereport(21, $c, 347, 'writeTimeLineHistory')(errcode_for_file_access(), errmsg("could not open file \"%s\": %m", path));
    }
    // Not there, so assume parent has no parents
  } else {
    for (;;) {
      set_errno(0);
      pgstat_report_wait_start(WAIT_EVENT_TIMELINE_HISTORY_READ);
      nbytes = read(srcfd, buffer, 8192) | 0;
      pgstat_report_wait_end();
      if (nbytes < 0 || errno !== 0) {
        throw ereport(21, $c, 361, 'writeTimeLineHistory')(errcode_for_file_access(), errmsg("could not read file \"%s\": %m", path));
      }
      if (nbytes === 0) {
        break;
      }
      set_errno(0);
      pgstat_report_wait_start(WAIT_EVENT_TIMELINE_HISTORY_WRITE);
      if ((write(fd, buffer, nbytes) | 0) !== nbytes) {
        const save_errno: number = errno;
        // If we fail to make the file, delete it to release disk
        // space
        unlink(tmppath);
        // if write didn't set errno, assume problem is no disk space
        set_errno(save_errno ? save_errno : ENOSPC);
        throw ereport(21, $c, 383, 'writeTimeLineHistory')(errcode_for_file_access(), errmsg("could not write to file \"%s\": %m", tmppath));
      }
      pgstat_report_wait_end();
    }
    if (CloseTransientFile(srcfd) !== 0) {
      throw ereport(21, $c, 391, 'writeTimeLineHistory')(errcode_for_file_access(), errmsg("could not close file \"%s\": %m", path));
    }
  }
  // Append one line with the details of this timeline split.
  //
  // If we did have a parent file, insert an extra newline just in case the
  // parent file failed to end with one.
  pg_snprintf(buffer, 8192, "%s%u\t%X/%08X\t%s\n", srcfd < 0 ? $("") : $("\n"), parentTLI, shr64(switchpoint, 32) >>> 0, switchpoint >>> 0, reason);
  nbytes = strlen(buffer) | 0;
  set_errno(0);
  pgstat_report_wait_start(WAIT_EVENT_TIMELINE_HISTORY_WRITE);
  if ((write(fd, buffer, nbytes) | 0) !== nbytes) {
    const save_errno: number = errno;
    // If we fail to make the file, delete it to release disk space
    unlink(tmppath);
    // if write didn't set errno, assume problem is no disk space
    set_errno(save_errno ? save_errno : ENOSPC);
    throw ereport(21, $c, 423, 'writeTimeLineHistory')(errcode_for_file_access(), errmsg("could not write to file \"%s\": %m", tmppath));
  }
  pgstat_report_wait_end();
  pgstat_report_wait_start(WAIT_EVENT_TIMELINE_HISTORY_SYNC);
  if (pg_fsync(fd) !== 0) {
    ereport(data_sync_elevel(21), $c, 431, 'writeTimeLineHistory')?.(errcode_for_file_access(), errmsg("could not fsync file \"%s\": %m", tmppath));
  }
  pgstat_report_wait_end();
  if (CloseTransientFile(fd) !== 0) {
    throw ereport(21, $c, 437, 'writeTimeLineHistory')(errcode_for_file_access(), errmsg("could not close file \"%s\": %m", tmppath));
  }
  // Now move the completed history file into place with its final name.
  TLHistoryFilePath(path, newTLI);
  durable_rename(tmppath, path, ERROR);
  // The history file can be archived immediately.
  if (XLogArchiveMode > ARCHIVE_MODE_OFF) {
    TLHistoryFileName(histfname, newTLI);
    XLogArchiveNotify(histfname);
  }
}

/**
 * Writes a history file for given timeline and contents.
 *
 * Currently this is only used in the walreceiver process, and so there are
 * no locking considerations.  But we should be just as tense as XLogFileInit
 * to avoid emplacing a bogus file.
 */
export function writeTimeLineHistoryFile(tli: TimeLineID, content: Ptr, size: number): void {
  let fd: number = 0;
  const tmppath = newBytes(1024);
  // Write into a temp file name.
  pg_snprintf(tmppath, MAXPGPATH, "pg_wal/xlogtemp.%d", getpid());
  unlink(tmppath);
  // do not use get_sync_bit() here --- want to fsync only at end of fill
  fd = OpenTransientFile(tmppath, O_RDWR | O_CREAT | O_EXCL);
  if (fd < 0) {
    throw ereport(21, $c, 480, 'writeTimeLineHistoryFile')(errcode_for_file_access(), errmsg("could not create file \"%s\": %m", tmppath));
  }
  set_errno(0);
  pgstat_report_wait_start(WAIT_EVENT_TIMELINE_HISTORY_FILE_WRITE);
  if ((write(fd, content, size) | 0) !== size) {
    const save_errno: number = errno;
    // If we fail to make the file, delete it to release disk space
    unlink(tmppath);
    // if write didn't set errno, assume problem is no disk space
    set_errno(save_errno ? save_errno : ENOSPC);
    throw ereport(21, $c, 497, 'writeTimeLineHistoryFile')(errcode_for_file_access(), errmsg("could not write to file \"%s\": %m", tmppath));
  }
  pgstat_report_wait_end();
  pgstat_report_wait_start(WAIT_EVENT_TIMELINE_HISTORY_FILE_SYNC);
  if (pg_fsync(fd) !== 0) {
    ereport(data_sync_elevel(21), $c, 505, 'writeTimeLineHistoryFile')?.(errcode_for_file_access(), errmsg("could not fsync file \"%s\": %m", tmppath));
  }
  pgstat_report_wait_end();
  if (CloseTransientFile(fd) !== 0) {
    throw ereport(21, $c, 511, 'writeTimeLineHistoryFile')(errcode_for_file_access(), errmsg("could not close file \"%s\": %m", tmppath));
  }
  const path = newBytes(1024);
  // Now move the completed history file into place with its final name,
  // replacing any existing file with the same name.
  TLHistoryFilePath(path, tli);
  durable_rename(tmppath, path, ERROR);
}

/** Returns true if 'expectedTLEs' contains a timeline with id 'tli' */
export function tliInHistory(tli: TimeLineID, expectedTLEs: List): boolean {
  let cell: ListCell = null;
  for (let cell__state = { l: expectedTLEs, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    if (cell.ptr_value.tli === tli) {
      return true;
    }
  }
  return false;
}

/**
 * Returns the ID of the timeline in use at a particular point in time, in
 * the given timeline history.
 */
export function tliOfPointInHistory(ptr: XLogRecPtr, history: List): TimeLineID {
  let cell: ListCell = null;
  for (let cell__state = { l: history, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const tle: TimeLineHistoryEntry = cell.ptr_value;
    if ((tle.begin === 0 || tle.begin <= ptr) && (tle.end === 0 || ptr < tle.end)) {
      // found it
      return tle.tli;
    }
  }
  // shouldn't happen.
  throw elog(21, $c, 562, 'tliOfPointInHistory')("timeline history was not contiguous");
  return 0; // keep compiler quiet
}

/**
 * Returns the point in history where we branched off the given timeline,
 * and the timeline we branched to (*nextTLI). Returns InvalidXLogRecPtr if
 * the timeline is current, ie. we have not branched off from it, and throws
 * an error if the timeline is not part of this server's history.
 */
export function tliSwitchPoint(tli: TimeLineID, history: List, nextTLI: Arr<TimeLineID>): XLogRecPtr {
  let cell: ListCell = null;
  if (nextTLI) {
    nextTLI[0] = 0;
  }
  for (let cell__state = { l: history, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const tle: TimeLineHistoryEntry = cell.ptr_value;
    if (tle.tli === tli) {
      return tle.end;
    }
    if (nextTLI) {
      nextTLI[0] = tle.tli;
    }
  }
  throw ereport(21, $c, 589, 'tliSwitchPoint')(errmsg("requested timeline %u is not in this server's history", tli));
  return InvalidXLogRecPtr; // keep compiler quiet
}

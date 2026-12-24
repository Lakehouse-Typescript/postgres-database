// walsummary.c
//   Functions for accessing and managing WAL summary data.
//
// Portions Copyright (c) 2010-2026, PostgreSQL Global Development Group
//
// src/backend/backup/walsummary.c
import { lappend, list_copy, list_sort } from '../nodes/list.ts';
import { AllocateDir, FilePathName, FreeDir, PathNameOpenFile, ReadDir } from '../storage/file/fd.ts';
import { errcode, errcode_for_file_access, errhint, errmsg, errmsg_internal } from '../utils/error/elog.ts';
import { appendStringInfoVA, enlargeStringInfo, initStringInfo } from '../../common/stringinfo.ts';
import { InvalidXLogRecPtr } from '../../include/access/xlogdefs.ts';
import { WalSummaryFile } from '../../include/backup/walsummary.ts';
import { pg_cmp_u64 } from '../../include/common/int.inline.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { MAXPGPATH } from '../../include/pg_config_manual.ts';
import { FileRead, FileWrite } from '../../include/storage/fd.inline.ts';
import { ENOENT, O_RDONLY, stat_ } from '../../include/system.ts';
import { WAIT_EVENT_WAL_SUMMARY_READ, WAIT_EVENT_WAL_SUMMARY_WRITE } from '../../include/utils/wait_event_types.ts';
import { $, Arr, Layout, Ptr, Struct, VaList, elemAt, newBytes, shr64, subArr } from '../../runtime/c.ts';
import { ereport } from '../../runtime/error.ts';
import { lstat, unlink } from '../../runtime/io.ts';
import { errno, strcmp, strspn } from '../../runtime/libc.ts';
import { pg_snprintf, sscanf } from '../../runtime/printf.ts';
import type { TimeLineID, XLogRecPtr } from '../../include/access/xlogdefs.ts';
import type { WalSummaryIO } from '../../include/backup/walsummary.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { File } from '../../include/storage/fd.ts';
import type { DIR, dirent } from '../../include/system.ts';

/** For error reports. */
const $c = 'walsummary.c';

/**
 * Get a list of WAL summaries.
 *
 * If tli != 0, only WAL summaries with the indicated TLI will be included.
 *
 * If start_lsn != InvalidXLogRecPtr, only summaries that end after the
 * indicated LSN will be included.
 *
 * If end_lsn != InvalidXLogRecPtr, only summaries that start before the
 * indicated LSN will be included.
 *
 * The intent is that you can call GetWalSummaries(tli, start_lsn, end_lsn)
 * to get all WAL summaries on the indicated timeline that overlap the
 * specified LSN range.
 */
export function GetWalSummaries(tli: TimeLineID, start_lsn: XLogRecPtr, end_lsn: XLogRecPtr): List {
  let sdir: DIR = null;
  let dent: dirent = null;
  let result: List = null;
  sdir = AllocateDir($("pg_wal/summaries"));
  while ((dent = ReadDir(sdir, $("pg_wal/summaries"))) !== null) {
    let ws: WalSummaryFile = null;
    let file_tli: TimeLineID = 0;
    let file_start_lsn: XLogRecPtr = 0;
    let file_end_lsn: XLogRecPtr = 0;
    // Decode filename, or skip if it's not in the expected format.
    if (!IsWalSummaryFilename(dent.d_name)) {
      continue;
    }
    const tmp = new Uint32Array(5);
    sscanf(dent.d_name, "%08X%08X%08X%08X%08X", tmp, subArr(tmp, 1), subArr(tmp, 2), subArr(tmp, 3), subArr(tmp, 4));
    file_tli = tmp[0];
    file_start_lsn = Number(BigInt.asUintN(64, BigInt(tmp[1]) << 32n) | BigInt(tmp[2]));
    file_end_lsn = Number(BigInt.asUintN(64, BigInt(tmp[3]) << 32n) | BigInt(tmp[4]));
    // Skip if it doesn't match the filter criteria.
    if (tli !== 0 && tli !== file_tli) {
      continue;
    }
    if (start_lsn !== 0 && start_lsn >= file_end_lsn) {
      continue;
    }
    if (end_lsn !== 0 && end_lsn <= file_start_lsn) {
      continue;
    }
    // Add it to the list.
    ws = new WalSummaryFile();
    ws.tli = file_tli;
    ws.start_lsn = file_start_lsn;
    ws.end_lsn = file_end_lsn;
    result = lappend(result, ws);
  }
  FreeDir(sdir);
  return result;
}

/**
 * Build a new list of WAL summaries based on an existing list, but filtering
 * out summaries that don't match the search parameters.
 *
 * If tli != 0, only WAL summaries with the indicated TLI will be included.
 *
 * If start_lsn != InvalidXLogRecPtr, only summaries that end after the
 * indicated LSN will be included.
 *
 * If end_lsn != InvalidXLogRecPtr, only summaries that start before the
 * indicated LSN will be included.
 */
export function FilterWalSummaries(wslist: List, tli: TimeLineID, start_lsn: XLogRecPtr, end_lsn: XLogRecPtr): List {
  let result: List = null;
  let lc: ListCell = null;
  // Loop over input.
  for (let lc__state = { l: wslist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const ws: WalSummaryFile = lc.ptr_value;
    // Skip if it doesn't match the filter criteria.
    if (tli !== 0 && tli !== ws.tli) {
      continue;
    }
    if (start_lsn !== 0 && start_lsn >= ws.end_lsn) {
      continue;
    }
    if (end_lsn !== 0 && end_lsn <= ws.start_lsn) {
      continue;
    }
    // Add it to the result list.
    result = lappend(result, ws);
  }
  return result;
}

/**
 * Check whether the supplied list of WalSummaryFile objects covers the
 * whole range of LSNs from start_lsn to end_lsn. This function ignores
 * timelines, so the caller should probably filter using the appropriate
 * timeline before calling this.
 *
 * If the whole range of LSNs is covered, returns true, otherwise false.
 * If false is returned, *missing_lsn is set either to InvalidXLogRecPtr
 * if there are no WAL summary files in the input list, or to the first LSN
 * in the range that is not covered by a WAL summary file in the input list.
 */
export function WalSummariesAreComplete(wslist: List, start_lsn: XLogRecPtr, end_lsn: XLogRecPtr, missing_lsn: Arr<XLogRecPtr>): boolean {
  let current_lsn: XLogRecPtr = start_lsn;
  let lc: ListCell = null;
  // Special case for empty list.
  if (wslist === null) {
    missing_lsn[0] = InvalidXLogRecPtr;
    return false;
  }
  // Make a private copy of the list and sort it by start LSN.
  wslist = list_copy(wslist);
  list_sort(wslist, ListComparatorForWalSummaryFiles);
  // Consider summary files in order of increasing start_lsn, advancing the
  // known-summarized range from start_lsn toward end_lsn.
  //
  // Normally, the summary files should cover non-overlapping WAL ranges,
  // but this algorithm is intended to be correct even in case of overlap.
  for (let lc__state = { l: wslist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const ws: WalSummaryFile = lc.ptr_value;
    if (ws.start_lsn > current_lsn) {
      // We found a gap.
      break;
    }
    if (ws.end_lsn > current_lsn) {
      // Next summary extends beyond end of previous summary, so extend
      // the end of the range known to be summarized.
      current_lsn = ws.end_lsn;
      // If the range we know to be summarized has reached the required
      // end LSN, we have proved completeness.
      if (current_lsn >= end_lsn) {
        return true;
      }
    }
  }
  // We either ran out of summary files without reaching the end LSN, or we
  // hit a gap in the sequence that resulted in us bailing out of the loop
  // above.
  missing_lsn[0] = current_lsn;
  return false;
}

/**
 * Open a WAL summary file.
 *
 * This will throw an error in case of trouble. As an exception, if
 * missing_ok = true and the trouble is specifically that the file does
 * not exist, it will not throw an error and will return a value less than 0.
 */
export function OpenWalSummaryFile(ws: WalSummaryFile, missing_ok: boolean): File {
  let file: File = 0;
  const path = newBytes(1024);
  pg_snprintf(path, MAXPGPATH, "pg_wal/summaries/%08X%08X%08X%08X%08X.summary", ws.tli, shr64(ws.start_lsn, 32) >>> 0, ws.start_lsn >>> 0, shr64(ws.end_lsn, 32) >>> 0, ws.end_lsn >>> 0);
  file = PathNameOpenFile(path, O_RDONLY);
  if (file < 0 && (errno !== ENOENT || !missing_ok)) {
    throw ereport(21, $c, 218, 'OpenWalSummaryFile')(errcode_for_file_access(), errmsg("could not open file \"%s\": %m", path));
  }
  return file;
}

/**
 * Remove a WAL summary file if the last modification time precedes the
 * cutoff time.
 */
export function RemoveWalSummaryIfOlderThan(ws: WalSummaryFile, cutoff_time: number): void {
  const path = newBytes(1024);
  pg_snprintf(path, MAXPGPATH, "pg_wal/summaries/%08X%08X%08X%08X%08X.summary", ws.tli, shr64(ws.start_lsn, 32) >>> 0, ws.start_lsn >>> 0, shr64(ws.end_lsn, 32) >>> 0, ws.end_lsn >>> 0);
  const statbuf = new stat_();
  if (lstat(path, statbuf) !== 0) {
    if (errno === ENOENT) {
      return;
    }
    throw ereport(21, $c, 245, 'RemoveWalSummaryIfOlderThan')(errcode_for_file_access(), errmsg("could not stat file \"%s\": %m", path));
  }
  if (statbuf.st_mtim.tv_sec >= cutoff_time) {
    return;
  }
  if (unlink(path) !== 0) {
    throw ereport(21, $c, 252, 'RemoveWalSummaryIfOlderThan')(errcode_for_file_access(), errmsg("could not remove file \"%s\": %m", path));
  }
  ereport(13, $c, 255, 'RemoveWalSummaryIfOlderThan')?.(errmsg_internal("removing file \"%s\"", path));
}

/** Test whether a filename looks like a WAL summary file. */
export function IsWalSummaryFilename(filename: Ptr): boolean {
  return strspn(filename, $("0123456789ABCDEF")) === 40 && strcmp(filename.$add(40), $(".summary")) === 0;
}

/** Data read callback for use with CreateBlockRefTableReader. */
export function ReadWalSummary(wal_summary_io: any, data: any, length: number): number {
  const io: WalSummaryIO = wal_summary_io;
  let nbytes: number = 0;
  nbytes = FileRead(io.file, data, length, io.filepos, WAIT_EVENT_WAL_SUMMARY_READ) | 0;
  if (nbytes < 0) {
    throw ereport(21, $c, 281, 'ReadWalSummary')(errcode_for_file_access(), errmsg("could not read file \"%s\": %m", FilePathName(io.file)));
  }
  io.filepos += nbytes;
  return nbytes;
}

/** Data write callback for use with WriteBlockRefTable. */
export function WriteWalSummary(wal_summary_io: any, data: any, length: number): number {
  const io: WalSummaryIO = wal_summary_io;
  let nbytes: number = 0;
  nbytes = FileWrite(io.file, data, length, io.filepos, WAIT_EVENT_WAL_SUMMARY_WRITE) | 0;
  if (nbytes < 0) {
    throw ereport(21, $c, 302, 'WriteWalSummary')(errcode_for_file_access(), errmsg("could not write file \"%s\": %m", FilePathName(io.file)));
  }
  if (nbytes !== length) {
    throw ereport(21, $c, 307, 'WriteWalSummary')(errcode_for_file_access(), errmsg("could not write file \"%s\": wrote only %d of %d bytes at offset %u", FilePathName(io.file), nbytes, length, io.filepos >>> 0), errhint("Check free disk space."));
  }
  io.filepos += nbytes;
  return nbytes;
}

/** Error-reporting callback for use with CreateBlockRefTableReader. */
export function ReportWalSummaryError(callback_arg: any, fmt: Ptr | string, ...$args: any[]): void {
  let ap: VaList = null;
  let needed: number = 0;
  const buf = new StringInfoData();
  initStringInfo(buf);
  for (;;) {
    ap = new VaList($args);
    needed = appendStringInfoVA(buf, fmt, ap);
    void 0;
    if (needed === 0) {
      break;
    }
    enlargeStringInfo(buf, needed);
  }
  throw ereport(21, $c, 338, 'ReportWalSummaryError')(errcode(16779816), errmsg_internal("%s", buf.data));
}

/** Comparator to sort a List of WalSummaryFile objects by start_lsn. */
export function ListComparatorForWalSummaryFiles(a: ListCell, b: ListCell): number {
  const ws1: WalSummaryFile = a.ptr_value;
  const ws2: WalSummaryFile = b.ptr_value;
  return pg_cmp_u64(BigInt(ws1.start_lsn), BigInt(ws2.start_lsn));
}

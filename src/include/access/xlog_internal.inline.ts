import { RmgrNotFound, RmgrTable } from '../../backend/access/transam/rmgr.ts';
import { MAXFNAMELEN, XLOG_FNAME_LEN } from './xlog_internal.ts';
import { MAXPGPATH } from '../pg_config_manual.ts';
import { $, Arr, Ptr, and64 } from '../../runtime/c.ts';
import { strcmp, strlen, strspn } from '../../runtime/libc.ts';
import { pg_snprintf, sscanf } from '../../runtime/printf.ts';
import type { RmgrId } from './rmgr.ts';
import type { RmgrData } from './xlog_internal.ts';
import type { TimeLineID, XLogRecPtr, XLogSegNo } from './xlogdefs.ts';

/**
 * Generate a WAL segment file name.  Do not use this function in a helper
 * function allocating the result generated.
 */
export function XLogFileName(fname: Ptr, tli: TimeLineID, logSegNo: XLogSegNo, wal_segsz_bytes: number): void {
  pg_snprintf(fname, MAXFNAMELEN, "%08X%08X%08X", tli, Math.trunc(logSegNo / Math.trunc(0x100000000 / wal_segsz_bytes)) >>> 0, logSegNo % Math.trunc(0x100000000 / wal_segsz_bytes) >>> 0);
}

export function IsXLogFileName(fname: Ptr): boolean {
  return strlen(fname) === XLOG_FNAME_LEN && strspn(fname, $("0123456789ABCDEF")) === XLOG_FNAME_LEN;
}

/**
 * XLOG segment with .partial suffix.  Used by pg_receivewal and at end of
 * archive recovery, when we want to archive a WAL segment but it might not
 * be complete yet.
 */
export function IsPartialXLogFileName(fname: Ptr): boolean {
  return strlen(fname) === XLOG_FNAME_LEN + strlen($(".partial")) && strspn(fname, $("0123456789ABCDEF")) === XLOG_FNAME_LEN && strcmp(fname.$add(XLOG_FNAME_LEN), $(".partial")) === 0;
}

export function XLogFromFileName(fname: Ptr, tli: Arr<TimeLineID>, logSegNo: Arr<XLogSegNo>, wal_segsz_bytes: number): void {
  const log = [0];
  const seg = [0];
  sscanf(fname, "%08X%08X%08X", tli, log, seg);
  logSegNo[0] = Number(BigInt.asUintN(64, BigInt.asUintN(64, BigInt(log[0]) * BigInt(Math.trunc(0x100000000 / wal_segsz_bytes))) + BigInt(seg[0])));
}

export function XLogFilePath(path: Ptr, tli: TimeLineID, logSegNo: XLogSegNo, wal_segsz_bytes: number): void {
  pg_snprintf(path, MAXPGPATH, "pg_wal/%08X%08X%08X", tli, Math.trunc(logSegNo / Math.trunc(0x100000000 / wal_segsz_bytes)) >>> 0, logSegNo % Math.trunc(0x100000000 / wal_segsz_bytes) >>> 0);
}

export function TLHistoryFileName(fname: Ptr, tli: TimeLineID): void {
  pg_snprintf(fname, MAXFNAMELEN, "%08X.history", tli);
}

export function IsTLHistoryFileName(fname: Ptr): boolean {
  return strlen(fname) === 8 + strlen($(".history")) && strspn(fname, $("0123456789ABCDEF")) === 8 && strcmp(fname.$add(8), $(".history")) === 0;
}

export function TLHistoryFilePath(path: Ptr, tli: TimeLineID): void {
  pg_snprintf(path, MAXPGPATH, "pg_wal/%08X.history", tli);
}

export function StatusFilePath(path: Ptr, xlog: Ptr, suffix: Ptr): void {
  pg_snprintf(path, MAXPGPATH, "pg_wal/archive_status/%s%s", xlog, suffix);
}

export function BackupHistoryFileName(fname: Ptr, tli: TimeLineID, logSegNo: XLogSegNo, startpoint: XLogRecPtr, wal_segsz_bytes: number): void {
  pg_snprintf(fname, MAXFNAMELEN, "%08X%08X%08X.%08X.backup", tli, Math.trunc(logSegNo / Math.trunc(0x100000000 / wal_segsz_bytes)) >>> 0, logSegNo % Math.trunc(0x100000000 / wal_segsz_bytes) >>> 0, and64(startpoint, wal_segsz_bytes - 1) >>> 0);
}

export function IsBackupHistoryFileName(fname: Ptr): boolean {
  return strlen(fname) > XLOG_FNAME_LEN && strspn(fname, $("0123456789ABCDEF")) === XLOG_FNAME_LEN && strcmp(fname.$add(strlen(fname) + -strlen($(".backup"))), $(".backup")) === 0;
}

export function BackupHistoryFilePath(path: Ptr, tli: TimeLineID, logSegNo: XLogSegNo, startpoint: XLogRecPtr, wal_segsz_bytes: number): void {
  pg_snprintf(path, MAXPGPATH, "pg_wal/%08X%08X%08X.%08X.backup", tli, Math.trunc(logSegNo / Math.trunc(0x100000000 / wal_segsz_bytes)) >>> 0, logSegNo % Math.trunc(0x100000000 / wal_segsz_bytes) >>> 0, and64(startpoint, wal_segsz_bytes - 1) >>> 0);
}

export function RmgrIdExists(rmid: RmgrId): boolean {
  return RmgrTable[rmid].rm_name !== null;
}

export function GetRmgr(rmid: RmgrId): RmgrData {
  if (!RmgrIdExists(rmid)) {
    RmgrNotFound(rmid);
  }
  return RmgrTable[rmid].$clone();
}

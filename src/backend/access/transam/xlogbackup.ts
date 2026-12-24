// xlogbackup.c
//   Internal routines for base backups.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//      src/backend/access/transam/xlogbackup.c
import { wal_segment_size } from './xlog.ts';
import { appendStringInfo, appendStringInfoString, initStringInfo } from '../../../common/stringinfo.ts';
import { XLogFileName } from '../../../include/access/xlog_internal.inline.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { $, Layout, Ptr, Struct, elemAt, newBytes, shr64 } from '../../../runtime/c.ts';
import { pg_localtime } from '../../../timezone/localtime.ts';
import { log_timezone } from '../../../timezone/pgtz.ts';
import { pg_strftime } from '../../../timezone/strftime.ts';
import type { BackupState } from '../../../include/access/xlogbackup.ts';
import type { XLogSegNo } from '../../../include/access/xlogdefs.ts';

/**
 * Build contents for backup_label or backup history file.
 *
 * When ishistoryfile is true, it creates the contents for a backup history
 * file, otherwise it creates contents for a backup_label file.
 *
 * Returns the result generated as a palloc'd string.
 */
export function build_backup_content(state_: BackupState, ishistoryfile: boolean): Ptr {
  // backup start WAL file
  let startsegno: XLogSegNo = 0;
  const result = new StringInfoData();
  initStringInfo(result);
  const startstrbuf = newBytes(128);
  // Use the log timezone here, not the session timezone
  pg_strftime(startstrbuf, 128, $("%Y-%m-%d %H:%M:%S %Z"), pg_localtime(state_.starttime$, log_timezone));
  startsegno = Math.trunc(state_.startpoint / wal_segment_size);
  const startxlogfile = newBytes(64);
  XLogFileName(startxlogfile, state_.starttli, startsegno, wal_segment_size);
  appendStringInfo(result, "START WAL LOCATION: %X/%08X (file %s)\n", shr64(state_.startpoint, 32) >>> 0, state_.startpoint >>> 0, startxlogfile);
  if (ishistoryfile) {
    // backup stop WAL file
    let stopsegno: XLogSegNo = 0;
    stopsegno = Math.trunc(state_.stoppoint / wal_segment_size);
    const stopxlogfile = newBytes(64);
    XLogFileName(stopxlogfile, state_.stoptli, stopsegno, wal_segment_size);
    appendStringInfo(result, "STOP WAL LOCATION: %X/%08X (file %s)\n", shr64(state_.stoppoint, 32) >>> 0, state_.stoppoint >>> 0, stopxlogfile);
  }
  appendStringInfo(result, "CHECKPOINT LOCATION: %X/%08X\n", shr64(state_.checkpointloc, 32) >>> 0, state_.checkpointloc >>> 0);
  appendStringInfoString(result, $("BACKUP METHOD: streamed\n"));
  appendStringInfo(result, "BACKUP FROM: %s\n", state_.started_in_recovery ? $("standby") : $("primary"));
  appendStringInfo(result, "START TIME: %s\n", startstrbuf);
  appendStringInfo(result, "LABEL: %s\n", state_.name);
  appendStringInfo(result, "START TIMELINE: %u\n", state_.starttli);
  if (ishistoryfile) {
    const stopstrfbuf = newBytes(128);
    // Use the log timezone here, not the session timezone
    pg_strftime(stopstrfbuf, 128, $("%Y-%m-%d %H:%M:%S %Z"), pg_localtime(state_.stoptime$, log_timezone));
    appendStringInfo(result, "STOP TIME: %s\n", stopstrfbuf);
    appendStringInfo(result, "STOP TIMELINE: %u\n", state_.stoptli);
  }
  // either both istartpoint and istarttli should be set, or neither
  if (state_.istartpoint !== 0) {
    appendStringInfo(result, "INCREMENTAL FROM LSN: %X/%08X\n", shr64(state_.istartpoint, 32) >>> 0, state_.istartpoint >>> 0);
    appendStringInfo(result, "INCREMENTAL FROM TLI: %u\n", state_.istarttli);
  }
  return result.data;
}

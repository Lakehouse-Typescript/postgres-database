// controldata_utils.c
//   Common code for control data file output.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/common/controldata_utils.c
import { BasicOpenFile, CloseTransientFile, OpenTransientFile, pg_fsync } from '../backend/storage/file/fd.ts';
import { errcode, errcode_for_file_access, errmsg } from '../backend/utils/error/elog.ts';
import { PG_BINARY } from '../include/c.ts';
import { ControlFileData, PG_CONTROL_FILE_SIZE } from '../include/catalog/pg_control.ts';
import { MAXPGPATH } from '../include/pg_config_manual.ts';
import { ENOSPC, O_RDONLY, O_RDWR } from '../include/system.ts';
import { pgstat_report_wait_end, pgstat_report_wait_start } from '../include/utils/wait_event.inline.ts';
import { WAIT_EVENT_CONTROL_FILE_SYNC_UPDATE, WAIT_EVENT_CONTROL_FILE_WRITE_UPDATE } from '../include/utils/wait_event_types.ts';
import { Arr, Ptr, memcpy, memset, newBytes } from '../runtime/c.ts';
import { elog, ereport } from '../runtime/error.ts';
import { close, read, write } from '../runtime/io.ts';
import { errno, set_errno } from '../runtime/libc.ts';
import { pg_snprintf } from '../runtime/printf.ts';
import { pg_comp_crc32c_sb8 } from '../runtime/sums.ts';
import { time } from '../runtime/sys.ts';
import type { pg_crc32c } from '../include/port/pg_crc32c.ts';

/** For error reports. */
const $c = 'controldata_utils.c';

/**
 * get_controlfile()
 *
 * Get controlfile values.  The result is returned as a palloc'd copy of the
 * control file data.
 *
 * crc_ok_p can be used by the caller to see whether the CRC of the control
 * file data is correct.
 */
export function get_controlfile(DataDir: Ptr, crc_ok_p: Arr<boolean>): ControlFileData {
  const ControlFilePath = newBytes(1024);
  pg_snprintf(ControlFilePath, MAXPGPATH, "%s/%s", DataDir, "global/pg_control");
  return get_controlfile_by_exact_path(ControlFilePath, crc_ok_p);
}

/**
 * get_controlfile_by_exact_path()
 *
 * As above, but the caller specifies the path to the control file itself,
 * rather than the path to the data directory.
 */
export function get_controlfile_by_exact_path(ControlFilePath: Ptr, crc_ok_p: Arr<boolean>): ControlFileData {
  let ControlFile: ControlFileData = null;
  let fd: number = 0;
  let crc: pg_crc32c = 0;
  let r: number = 0;
  ControlFile = ControlFileData.palloc();
  if ((fd = OpenTransientFile(ControlFilePath, O_RDONLY | PG_BINARY)) === -1) {
    throw ereport(21, $c, 92, 'get_controlfile_by_exact_path')(errcode_for_file_access(), errmsg("could not open file \"%s\" for reading: %m", ControlFilePath));
  }
  r = read(fd, ControlFile, ControlFileData.$size) | 0;
  if (r !== ControlFileData.$size) {
    if (r < 0) {
      throw ereport(21, $c, 107, 'get_controlfile_by_exact_path')(errcode_for_file_access(), errmsg("could not read file \"%s\": %m", ControlFilePath));
    } else {
      throw ereport(21, $c, 115, 'get_controlfile_by_exact_path')(errcode(16779816), errmsg("could not read file \"%s\": read %d of %zu", ControlFilePath, r, ControlFileData.$size));
    }
  }
  if (CloseTransientFile(fd) !== 0) {
    throw ereport(21, $c, 127, 'get_controlfile_by_exact_path')(errcode_for_file_access(), errmsg("could not close file \"%s\": %m", ControlFilePath));
  }
  // Check the CRC.
  crc = 0xffffffff;
  crc = pg_comp_crc32c_sb8(crc, ControlFile, 308 /* crc */);
  crc = (crc ^ 0xffffffff) >>> 0;
  crc_ok_p[0] = crc === ControlFile.crc;
  // Make sure the control file is valid byte order.
  if (ControlFile.pg_control_version % 65536 === 0 && (ControlFile.pg_control_version / 65536) >>> 0 !== 0) {
    throw elog(21, $c, 169, 'get_controlfile_by_exact_path')("byte ordering mismatch");
  }
  return ControlFile;
}

/**
 * update_controlfile()
 *
 * Update controlfile values with the contents given by caller.  The
 * contents to write are included in "ControlFile". "do_sync" can be
 * optionally used to flush the updated control file.  Note that it is up
 * to the caller to properly lock ControlFileLock when calling this
 * routine in the backend.
 */
export function update_controlfile(DataDir: Ptr, ControlFile: ControlFileData, do_sync: boolean): void {
  let fd: number = 0;
  // Update timestamp
  ControlFile.time = time(null);
  // Recalculate CRC of control file
  ControlFile.crc = 0xffffffff;
  ControlFile.crc = pg_comp_crc32c_sb8(ControlFile.crc, ControlFile, 308 /* crc */);
  ControlFile.crc = (ControlFile.crc ^ 0xffffffff) >>> 0;
  const buffer = newBytes(8192);
  // Write out PG_CONTROL_FILE_SIZE bytes into pg_control by zero-padding
  // the excess over sizeof(ControlFileData), to avoid premature EOF related
  // errors when reading it.
  memset(buffer, 0, PG_CONTROL_FILE_SIZE);
  memcpy(buffer, ControlFile, ControlFileData.$size);
  const ControlFilePath = newBytes(1024);
  pg_snprintf(ControlFilePath, 1024, "%s/%s", DataDir, "global/pg_control");
  // All errors issue a PANIC, so no need to use OpenTransientFile() and to
  // worry about file descriptor leaks.
  if ((fd = BasicOpenFile(ControlFilePath, O_RDWR | PG_BINARY)) < 0) {
    throw ereport(24, $c, 224, 'update_controlfile')(errcode_for_file_access(), errmsg("could not open file \"%s\": %m", ControlFilePath));
  }
  set_errno(0);
  pgstat_report_wait_start(WAIT_EVENT_CONTROL_FILE_WRITE_UPDATE);
  if (write(fd, buffer, PG_CONTROL_FILE_SIZE) !== PG_CONTROL_FILE_SIZE) {
    // if write didn't set errno, assume problem is no disk space
    if (errno === 0) {
      set_errno(ENOSPC);
    }
    throw ereport(24, $c, 245, 'update_controlfile')(errcode_for_file_access(), errmsg("could not write file \"%s\": %m", ControlFilePath));
  }
  pgstat_report_wait_end();
  if (do_sync) {
    pgstat_report_wait_start(WAIT_EVENT_CONTROL_FILE_SYNC_UPDATE);
    if (pg_fsync(fd) !== 0) {
      throw ereport(24, $c, 262, 'update_controlfile')(errcode_for_file_access(), errmsg("could not fsync file \"%s\": %m", ControlFilePath));
    }
    pgstat_report_wait_end();
  }
  if (close(fd) !== 0) {
    throw ereport(24, $c, 276, 'update_controlfile')(errcode_for_file_access(), errmsg("could not close file \"%s\": %m", ControlFilePath));
  }
}

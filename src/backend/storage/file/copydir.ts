// copydir.c
//   copies a directory
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// While "xcopy /e /i /q" works fine for copying directories, on Windows XP
// it requires a Window handle which prevents it from working when invoked
// as a service.
//
// IDENTIFICATION
//   src/backend/storage/file/copydir.c
import { AllocateDir, CloseTransientFile, FreeDir, MakePGDirectory, OpenTransientFile, ReadDir, fsync_fname } from './fd.ts';
import { errcode_for_file_access, errmsg } from '../../utils/error/elog.ts';
import { enableFsync } from '../../utils/init/globals.ts';
import { get_dirent_type } from '../../../common/file_utils.ts';
import { PG_BINARY } from '../../../include/c.ts';
import { PGFILETYPE_DIR, PGFILETYPE_REG } from '../../../include/common/file_utils.ts';
import { FILE_COPY_METHOD_CLONE, FILE_COPY_METHOD_COPY } from '../../../include/storage/copydir.ts';
import { ENOSPC, O_CREAT, O_EXCL, O_RDONLY, O_RDWR } from '../../../include/system.ts';
import { ERROR } from '../../../include/utils/elog.ts';
import { pgstat_report_wait_end, pgstat_report_wait_start } from '../../../include/utils/wait_event.inline.ts';
import { WAIT_EVENT_COPY_FILE_READ, WAIT_EVENT_COPY_FILE_WRITE } from '../../../include/utils/wait_event_types.ts';
import { $, Ptr, newBytes } from '../../../runtime/c.ts';
import { ereport } from '../../../runtime/error.ts';
import { pg_flush_data, read, write } from '../../../runtime/io.ts';
import { errno, set_errno, strcmp } from '../../../runtime/libc.ts';
import { palloc, pfree } from '../../../runtime/memory.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import { CHECK_FOR_INTERRUPTS, abort } from '../../../runtime/process.ts';
import type { PGFileType } from '../../../include/common/file_utils.ts';
import type { DIR, dirent } from '../../../include/system.ts';

export const COPY_BUF_SIZE = 65536;
export const FLUSH_DISTANCE = 1048576;

/** For error reports. */
const $c = 'copydir.c';

// GUCs
export let file_copy_method: number = FILE_COPY_METHOD_COPY;
export function set_file_copy_method(v: number): number { return (file_copy_method = v); }

/**
 * copydir: copy a directory
 *
 * If recurse is false, subdirectories are ignored.  Anything that's not
 * a directory or a regular file is ignored.
 *
 * This function uses the file_copy_method GUC.  New uses of this function must
 * be documented in doc/src/sgml/config.sgml.
 */
export function copydir(fromdir: Ptr, todir: Ptr, recurse: boolean): void {
  let xldir: DIR = null;
  let xlde: dirent = null;
  if (MakePGDirectory(todir) !== 0) {
    throw ereport(21, $c, 57, 'copydir')(errcode_for_file_access(), errmsg("could not create directory \"%s\": %m", todir));
  }
  xldir = AllocateDir(fromdir);
  const tofile = newBytes(2048);
  const fromfile = newBytes(2048);
  while ((xlde = ReadDir(xldir, fromdir)) !== null) {
    let xlde_type: PGFileType = 0;
    // If we got a cancel signal during the copy of the directory, quit
    CHECK_FOR_INTERRUPTS();
    if (strcmp(xlde.d_name, $(".")) === 0 || strcmp(xlde.d_name, $("..")) === 0) {
      continue;
    }
    pg_snprintf(fromfile, 2048, "%s/%s", fromdir, xlde.d_name);
    pg_snprintf(tofile, 2048, "%s/%s", todir, xlde.d_name);
    xlde_type = get_dirent_type(fromfile, xlde, false, ERROR);
    if (xlde_type === PGFILETYPE_DIR) {
      // recurse to handle subdirectories
      if (recurse) {
        copydir(fromfile, tofile, true);
      }
    } else if (xlde_type === PGFILETYPE_REG) {
      if (file_copy_method === FILE_COPY_METHOD_CLONE) {
        clone_file(fromfile, tofile);
      } else {
        copy_file(fromfile, tofile);
      }
    }
  }
  FreeDir(xldir);
  // Be paranoid here and fsync all files to ensure the copy is really done.
  // But if fsync is disabled, we're done.
  if (!enableFsync) {
    return;
  }
  xldir = AllocateDir(todir);
  while ((xlde = ReadDir(xldir, todir)) !== null) {
    if (strcmp(xlde.d_name, $(".")) === 0 || strcmp(xlde.d_name, $("..")) === 0) {
      continue;
    }
    pg_snprintf(tofile, 2048, "%s/%s", todir, xlde.d_name);
    // We don't need to sync subdirectories here since the recursive
    // copydir will do it before it returns
    if (get_dirent_type(tofile, xlde, false, ERROR) === PGFILETYPE_REG) {
      fsync_fname(tofile, false);
    }
  }
  FreeDir(xldir);
  // It's important to fsync the destination directory itself as individual
  // file fsyncs don't guarantee that the directory entry for the file is
  // synced. Recent versions of ext4 have made the window much wider but
  // it's been true for ext3 and other filesystems in the past.
  fsync_fname(todir, true);
}

/** copy one file */
export function copy_file(fromfile: Ptr, tofile: Ptr): void {
  let buffer: Ptr = null;
  let srcfd: number = 0;
  let dstfd: number = 0;
  let nbytes: number = 0;
  let offset: number = 0;
  let flush_offset: number = 0;
  // Size of copy buffer (read and write requests)
  // Size of data flush requests.  It seems beneficial on most platforms to
  // do this every 1MB or so.  But macOS, at least with early releases of
  // APFS, is really unfriendly to small mmap/msync requests, so there do it
  // only every 32MB.
  // Use palloc to ensure we get a maxaligned buffer
  buffer = palloc(COPY_BUF_SIZE);
  // Open the files
  srcfd = OpenTransientFile(fromfile, O_RDONLY | PG_BINARY);
  if (srcfd < 0) {
    throw ereport(21, $c, 166, 'copy_file')(errcode_for_file_access(), errmsg("could not open file \"%s\": %m", fromfile));
  }
  dstfd = OpenTransientFile(tofile, O_RDWR | O_CREAT | O_EXCL | PG_BINARY);
  if (dstfd < 0) {
    throw ereport(21, $c, 172, 'copy_file')(errcode_for_file_access(), errmsg("could not create file \"%s\": %m", tofile));
  }
  // Do the data copying.
  flush_offset = 0;
  for (offset = 0; ; offset += nbytes) {
    // If we got a cancel signal during the copy of the file, quit
    CHECK_FOR_INTERRUPTS();
    // We fsync the files later, but during the copy, flush them every so
    // often to avoid spamming the cache and hopefully get the kernel to
    // start writing them out before the fsync comes.
    if (offset - flush_offset >= FLUSH_DISTANCE) {
      pg_flush_data(dstfd, flush_offset, offset - flush_offset);
      flush_offset = offset;
    }
    pgstat_report_wait_start(WAIT_EVENT_COPY_FILE_READ);
    nbytes = read(srcfd, buffer, COPY_BUF_SIZE) | 0;
    pgstat_report_wait_end();
    if (nbytes < 0) {
      throw ereport(21, $c, 200, 'copy_file')(errcode_for_file_access(), errmsg("could not read file \"%s\": %m", fromfile));
    }
    if (nbytes === 0) {
      break;
    }
    set_errno(0);
    pgstat_report_wait_start(WAIT_EVENT_COPY_FILE_WRITE);
    if ((write(dstfd, buffer, nbytes) | 0) !== nbytes) {
      // if write didn't set errno, assume problem is no disk space
      if (errno === 0) {
        set_errno(ENOSPC);
      }
      throw ereport(21, $c, 212, 'copy_file')(errcode_for_file_access(), errmsg("could not write to file \"%s\": %m", tofile));
    }
    pgstat_report_wait_end();
  }
  if (offset > flush_offset) {
    pg_flush_data(dstfd, flush_offset, offset - flush_offset);
  }
  if (CloseTransientFile(dstfd) !== 0) {
    throw ereport(21, $c, 223, 'copy_file')(errcode_for_file_access(), errmsg("could not close file \"%s\": %m", tofile));
  }
  if (CloseTransientFile(srcfd) !== 0) {
    throw ereport(21, $c, 228, 'copy_file')(errcode_for_file_access(), errmsg("could not close file \"%s\": %m", fromfile));
  }
  pfree(buffer);
}

/** clone one file */
export function clone_file(fromfile: Ptr, tofile: Ptr): void {
  // If there is no CLONE support this function should not be called.
  abort();
}

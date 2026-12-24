// File-processing utility routines.
//
// Assorted utility functions to work on files.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// src/common/file_utils.c
import { errcode_for_file_access, errmsg } from '../backend/utils/error/elog.ts';
import { PGIOAlignedBlock } from '../include/c.ts';
import { PGFILETYPE_DIR, PGFILETYPE_ERROR, PGFILETYPE_LNK, PGFILETYPE_REG, PGFILETYPE_UNKNOWN } from '../include/common/file_utils.ts';
import { BLCKSZ } from '../include/pg_config.ts';
import { PG_IOV_MAX } from '../include/port/pg_iovec.ts';
import { DT_DIR, DT_LNK, DT_REG, EINVAL, iovec, stat_ } from '../include/system.ts';
import { Layout, Ptr, Struct, byteArray, elemAt, memmove, samePtr, struct } from '../runtime/c.ts';
import { ereport } from '../runtime/error.ts';
import { lstat, pg_pwritev, stat } from '../runtime/io.ts';
import { set_errno } from '../runtime/libc.ts';
import type { PGFileType } from '../include/common/file_utils.ts';
import type { dirent } from '../include/system.ts';

/** For error reports. */
const $c = 'file_utils.c';

// FRONTEND

/**
 * Return the type of a directory entry.
 *
 * In frontend code, elevel should be a level from logging.h; in backend code
 * it should be a level from elog.h.
 */
export function get_dirent_type(path: Ptr, de: dirent, look_through_symlinks: boolean, elevel: number): PGFileType {
  let result: PGFileType = 0;
  // Some systems tell us the type directly in the dirent struct, but that's
  // a BSD and Linux extension not required by POSIX.  Even when the
  // interface is present, sometimes the type is unknown, depending on the
  // filesystem.
  if (de.d_type === DT_REG) {
    result = PGFILETYPE_REG;
  } else if (de.d_type === DT_DIR) {
    result = PGFILETYPE_DIR;
  } else if (de.d_type === DT_LNK && !look_through_symlinks) {
    result = PGFILETYPE_LNK;
  } else {
    result = PGFILETYPE_UNKNOWN;
  }
  if (result === PGFILETYPE_UNKNOWN) {
    let sret: number = 0;
    const fst = new stat_();
    if (look_through_symlinks) {
      sret = stat(path, fst);
    } else {
      sret = lstat(path, fst);
    }
    if (sret < 0) {
      result = PGFILETYPE_ERROR;
      ereport(elevel, $c, 590, 'get_dirent_type')?.(errcode_for_file_access(), errmsg("could not stat file \"%s\": %m", path));
    } else if ((fst.st_mode & 61440) === 32768) {
      result = PGFILETYPE_REG;
    } else if ((fst.st_mode & 61440) === 16384) {
      result = PGFILETYPE_DIR;
    } else if ((fst.st_mode & 61440) === 40960) {
      result = PGFILETYPE_LNK;
    }
  }
  return result;
}

/**
 * Compute what remains to be done after a possibly partial vectored read or
 * write.  The part of 'source' beginning after 'transferred' bytes is copied
 * to 'destination', and its length is returned.  'source' and 'destination'
 * may point to the same array, for in-place adjustment.  A return value of
 * zero indicates completion (for callers without a cheaper way to know that).
 */
export function compute_remaining_iovec(destination: iovec, source: iovec, iovcnt: number, transferred: number): number {
  // Skip wholly transferred iovecs.
  while (source.iov_len <= transferred) {
    transferred -= source.iov_len;
    source = iovec.at(source, 1);
    iovcnt--;
    // All iovecs transferred?
    if (iovcnt === 0) {
      // We don't expect the kernel to transfer more than we asked it
      // to, or something is out of sync.
      return 0;
    }
  }
  // Copy the remaining iovecs to the front of the array.
  if (!samePtr(source, destination)) {
    memmove(destination, source, 16 * iovcnt);
  }
  // Adjust leading iovec, which may have been partially transferred.
  destination.iov_base = destination.iov_base.$add(transferred);
  destination.iov_len -= transferred;
  return iovcnt;
}

/**
 * pg_pwritev_with_retry
 *
 * Convenience wrapper for pg_pwritev() that retries on partial write.  If an
 * error is returned, it is unspecified how much has been written.
 */
export function pg_pwritev_with_retry(fd: number, iov: iovec, iovcnt: number, offset: number): number {
  let sum: number = 0;
  let part: number = 0;
  // We'd better have space to make a copy, in case we need to retry.
  if (iovcnt > PG_IOV_MAX) {
    set_errno(EINVAL);
    return -1;
  }
  const iov_copy = iovec.array(128);
  do {
    // Write as much as we can.
    part = pg_pwritev(fd, iov, iovcnt, offset);
    if (part < 0) {
      return -1;
    }
    // Count our progress.
    sum += part;
    offset += part;
    // See what is left.  On the first loop we used the caller's array,
    // but in later loops we'll use our local copy that we are allowed to
    // mutate.
    iovcnt = compute_remaining_iovec(iov_copy, iov, iovcnt, part);
    iov = iov_copy;
  } while (iovcnt > 0);
  return sum;
}

/**
 * pg_pwrite_zeros
 *
 * Writes zeros to file worth "size" bytes at "offset" (from the start of the
 * file), using vectored I/O.
 *
 * Returns the total amount of data written.  On failure, a negative value
 * is returned with errno set.
 */
let pg_pwrite_zeros$zbuffer: PGIOAlignedBlock = struct(PGIOAlignedBlock, { data: byteArray([0], 8192) });

export function pg_pwrite_zeros(fd: number, size: number, offset: number): number {
  // worth BLCKSZ
  const zerobuf_addr: any = pg_pwrite_zeros$zbuffer.data;
  let remaining_size: number = size;
  let total_written: number = 0;
  const iov = iovec.array(128);
  // Loop, writing as many blocks as we can for each system call.
  while (remaining_size > 0) {
    let iovcnt: number = 0;
    let written: number = 0;
    for (; iovcnt < PG_IOV_MAX && remaining_size > 0; iovcnt++) {
      let this_iov_size: number = 0;
      iovec.at(iov, iovcnt).iov_base = zerobuf_addr;
      if (remaining_size < BLCKSZ) {
        this_iov_size = remaining_size;
      } else {
        this_iov_size = BLCKSZ;
      }
      iovec.at(iov, iovcnt).iov_len = this_iov_size;
      remaining_size -= this_iov_size;
    }
    written = pg_pwritev_with_retry(fd, iov, iovcnt, offset);
    if (written < 0) {
      return written;
    }
    offset += written;
    total_written += written;
  }
  return total_written;
}

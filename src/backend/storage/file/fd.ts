// fd.c
//   Virtual file descriptor code.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/storage/file/fd.c
//
// NOTES:
//
// This code manages a cache of 'virtual' file descriptors (VFDs).
// The server opens many file descriptors for a variety of reasons,
// including base tables, scratch files (e.g., sort and hash spool
// files), and random calls to C library routines like system(3); it
// is quite easy to exceed system limits on the number of open files a
// single process can have.  (This is around 1024 on many modern
// operating systems, but may be lower on others.)
//
// VFDs are managed as an LRU pool, with actual OS file descriptors
// being opened and closed as needed.  Obviously, if a routine is
// opened using these interfaces, all subsequent operations must also
// be through these interfaces (the File type is not a real file
// descriptor).
//
// For this scheme to work, most (if not all) routines throughout the
// server should use these interfaces instead of calling the C library
// routines (e.g., open(2) and fopen(3)) themselves.  Otherwise, we
// may find ourselves short of real file descriptors anyway.
//
// INTERFACE ROUTINES
//
// PathNameOpenFile and OpenTemporaryFile are used to open virtual files.
// A File opened with OpenTemporaryFile is automatically deleted when the
// File is closed, either explicitly or implicitly at end of transaction or
// process exit. PathNameOpenFile is intended for files that are held open
// for a long time, like relation files. It is the caller's responsibility
// to close them, there is no automatic mechanism in fd.c for that.
//
// PathName(Create|Open|Delete)Temporary(File|Dir) are used to manage
// temporary files that have names so that they can be shared between
// backends.  Such files are automatically closed and count against the
// temporary file limit of the backend that creates them, but unlike anonymous
// files they are not automatically deleted.  See sharedfileset.c for a shared
// ownership mechanism that provides automatic cleanup for shared files when
// the last of a group of backends detaches.
//
// AllocateFile, AllocateDir, OpenPipeStream and OpenTransientFile are
// wrappers around fopen(3), opendir(3), popen(3) and open(2), respectively.
// They behave like the corresponding native functions, except that the handle
// is registered with the current subtransaction, and will be automatically
// closed at abort. These are intended mainly for short operations like
// reading a configuration file; there is a limit on the number of files that
// can be opened using these functions at any one time.
//
// Finally, BasicOpenFile is just a thin wrapper around open() that can
// release file descriptors in use by the virtual file descriptors if
// necessary. There is no automatic cleanup of file descriptors returned by
// BasicOpenFile, it is solely the caller's responsibility to close the file
// descriptor by calling close(2).
//
// If a non-virtual file descriptor needs to be held open for any length of
// time, report it to fd.c by calling AcquireExternalFD or ReserveExternalFD
// (and eventually ReleaseExternalFD), so that we can take it into account
// while deciding how many VFDs can be open.  This applies to FDs obtained
// with BasicOpenFile as well as those obtained without use of any fd.c API.
import { GetCurrentSubTransactionId } from '../../access/transam/xact.ts';
import { begin_startup_progress_phase, has_startup_progress_timeout_expired } from '../../postmaster/startup.ts';
import { pgaio_closing_fd } from '../aio/aio.ts';
import { pgaio_io_start_readv } from '../aio/aio_io.ts';
import { before_shmem_exit } from '../ipc/ipc.ts';
import { pgstat_report_tempfile } from '../../utils/activity/pgstat_database.ts';
import { errcode, errcode_for_file_access, errdetail, errmsg, format_elog_string, pre_format_elog_string } from '../../utils/error/elog.ts';
import { MyDatabaseTableSpace, MyProcPid, enableFsync } from '../../utils/init/globals.ts';
import { guc_malloc, set_GUC_check_errdetail_string } from '../../utils/misc/guc.ts';
import { log_temp_files, temp_file_limit } from '../../utils/misc/guc_tables.ts';
import { CurrentResourceOwner, ResourceOwnerEnlarge, ResourceOwnerForget, ResourceOwnerRemember } from '../../utils/resowner/resowner.ts';
import { pg_dir_create_mode, pg_file_create_mode } from '../../../common/file_perm.ts';
import { get_dirent_type, pg_pwrite_zeros } from '../../../common/file_utils.ts';
import { pg_global_prng_state, pg_prng_uint64_range } from '../../../common/pg_prng.ts';
import { psprintf } from '../../../common/psprintf.ts';
import { forkname_chars } from '../../../common/relpath.ts';
import { PG_BINARY } from '../../../include/c.ts';
import { DEFAULTTABLESPACE_OID, GLOBALTABLESPACE_OID } from '../../../include/catalog/pg_tablespace_d.ts';
import { DATA_DIR_SYNC_METHOD_FSYNC, PGFILETYPE_DIR, PGFILETYPE_ERROR, PGFILETYPE_REG } from '../../../include/common/file_utils.ts';
import { MAXPGPATH } from '../../../include/pg_config_manual.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { DEFAULT_FILE_EXTEND_METHOD, PG_O_DIRECT } from '../../../include/storage/fd.ts';
import { EACCES, EBADF, EEXIST, EINTR, EINVAL, EISDIR, EMFILE, ENFILE, ENOENT, ENOSPC, ENOSYS, ENOTDIR, O_CLOEXEC, O_CREAT, O_EXCL, O_RDONLY, O_RDWR, O_TRUNC, RLIMIT_NOFILE, SEEK_END, SIGPIPE, _ISdigit, iovec, rlimit, stat_ } from '../../../include/system.ts';
import { DEBUG1, ERROR, LOG, PANIC } from '../../../include/utils/elog.ts';
import { RELEASE_PRIO_FILES, RESOURCE_RELEASE_AFTER_LOCKS, ResourceOwnerDesc } from '../../../include/utils/resowner.ts';
import { pgstat_report_wait_end, pgstat_report_wait_start } from '../../../include/utils/wait_event.inline.ts';
import { get_parent_directory } from '../../../port/path.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, allocObjs, asArr, elemAt, intPtr, newBytes, numbers, reallocArr, reallocOf, struct, typed } from '../../../runtime/c.ts';
import { DatumGetInt32, Int32GetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { close, closedir, dup, fdatasync, fsync, ftruncate, lseek, lstat, mkdir, open, opendir, pg_flush_data, pg_preadv, pg_pwritev, readdir, rename, rmdir, stat, truncate, unlink } from '../../../runtime/io.ts';
import { __ctype_b_loc, errno, free, set_errno, strcmp, strdup, strlcpy, strlen, strncmp, strspn } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import { CHECK_FOR_INTERRUPTS, pqsignal_be } from '../../../runtime/process.ts';
import { fclose, fflush, fopen, pclose, popen } from '../../../runtime/stdio.ts';
import { getrlimit } from '../../../runtime/sys.ts';
import type { Index, SubTransactionId } from '../../../include/c.ts';
import type { PGFileType } from '../../../include/common/file_utils.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { PgAioHandle } from '../../../include/storage/aio_internal.ts';
import type { File } from '../../../include/storage/fd.ts';
import type { DIR, dirent } from '../../../include/system.ts';
import type { GucSource } from '../../../include/utils/guc.ts';
import type { ResourceOwnerData } from '../../../include/utils/resowner.ts';
import type { FILE } from '../../../runtime/stdio.ts';

export const FD_MINFREE = 48;
export const VFD_CLOSED = -1;
export const NUM_RESERVED_FDS = 10;
export const FD_CLOSE_AT_EOXACT = 2;
export const FD_DELETE_AT_CLOSE = 1;
export const FD_TEMP_FILE_LIMIT = 4;

/**
 * List of OS handles opened with AllocateFile, AllocateDir and
 * OpenTransientFile.
 */

export const AllocateDescFile: number = 0;
export const AllocateDescPipe: number = 1;
export const AllocateDescDir: number = 2;
export const AllocateDescRawFD: number = 3;

export type AllocateDescKind = number;

export class Vfd extends Struct {
  /** current FD, or VFD_CLOSED if none */
  fd: number = 0;
  /** bitflags for VFD's state */
  fdstate: number = 0;
  /** owner, for automatic cleanup */
  resowner: ResourceOwnerData = null;
  /** link to next free VFD, if in freelist */
  nextFree: File = 0;
  /** doubly linked recency-of-use list */
  lruMoreRecently: File = 0;
  lruLessRecently: File = 0;
  /** current size of file (0 if not temporary) */
  fileSize: number = 0;
  /** name of file, or NULL for unused VFD */
  fileName: Ptr = null;
  /** open(2) flags for (re)opening the file */
  fileFlags: number = 0;
  /** mode to pass to open(2) */
  fileMode: number = 0;
  $copy(s: any): void { this.fd = s.fd; this.fdstate = s.fdstate; this.resowner = s.resowner; this.nextFree = s.nextFree; this.lruMoreRecently = s.lruMoreRecently; this.lruLessRecently = s.lruLessRecently; this.fileSize = s.fileSize; this.fileName = s.fileName; this.fileFlags = s.fileFlags; this.fileMode = s.fileMode; }
  $clear(): void { this.fd = 0; this.fdstate = 0; this.resowner = null; this.nextFree = 0; this.lruMoreRecently = 0; this.lruLessRecently = 0; this.fileSize = 0; this.fileName = null; this.fileFlags = 0; this.fileMode = 0; }
  static at(p: Vfd, i: number): Vfd { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["fd", 0, "i32", 0], ["fdstate", 4, "u16", 0], ["resowner", 8, "ptr", 0], ["nextFree", 16, "i32", 0], ["lruMoreRecently", 20, "i32", 0], ["lruLessRecently", 24, "i32", 0], ["fileSize", 32, "n64", 0], ["fileName", 40, "ptr", 0], ["fileFlags", 48, "i32", 0], ["fileMode", 52, "u32", 0]];
}

export class AllocateDesc extends Struct {
  kind: number = 0;
  create_subid: SubTransactionId = 0;
  desc: AllocateDesc_desc = new AllocateDesc_desc();
  $copy(s: any): void { this.kind = s.kind; this.create_subid = s.create_subid; this.desc.$set(s.desc); }
  $clear(): void { this.kind = 0; this.create_subid = 0; this.desc.$zero(); }
  static at(p: AllocateDesc, i: number): AllocateDesc { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["kind", 0, "e32", 0], ["create_subid", 4, "u32", 0], ["desc", 8, "obj", 0, () => AllocateDesc_desc]];
}

export class AllocateDesc_desc extends Struct {
  file: FILE = null;
  dir: DIR = null;
  fd: number = 0;
  $copy(s: any): void { this.file = s.file; this.dir = s.dir; this.fd = s.fd; }
  $clear(): void { this.file = null; this.dir = null; this.fd = 0; }
  static at(p: AllocateDesc_desc, i: number): AllocateDesc_desc { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["file", 0, "ptr", 0], ["dir", 0, "ptr", 0], ["fd", 0, "i32", 0]];
}

/** For error reports. */
const $c = 'fd.c';

// for getrlimit
// Define PG_FLUSH_DATA_WORKS if we have an implementation for pg_flush_data
// We must leave some file descriptors free for system(), the dynamic loader,
// and other code that tries to open files without consulting fd.c.  This
// is the number left free.  (While we try fairly hard to prevent EMFILE
// errors, there's never any guarantee that we won't get ENFILE due to
// other processes chewing up FDs.  So it's a bad idea to try to open files
// without consulting fd.c.  Nonetheless we cannot control all code.)
//
// Because this is just a fixed setting, we are effectively assuming that
// no such code will leave FDs open over the long term; otherwise the slop
// is likely to be insufficient.  Note in particular that we expect that
// loading a shared library does not result in any permanent increase in
// the number of open files.  (This appears to be true on most if not
// all platforms as of Feb 2004.)
// If we have fewer than this many usable FDs after allowing for the reserved
// ones, choke.  (This value is chosen to work with "ulimit -n 64", but not
// much less than that.  Note that this value ensures numExternalFDs can be
// at least 16; as of this writing, the contrib/postgres_fdw regression tests
// will not pass unless that can grow to at least 14.)
// A number of platforms allow individual processes to open many more files
// than they can really support when *many* processes do the same thing.
// This GUC parameter lets the DBA limit max_safe_fds to something less than
// what the postmaster's initial probe suggests will work.
export let max_files_per_process: number = 1000;
export function set_max_files_per_process(v: number): number { return (max_files_per_process = v); }

// Maximum number of file descriptors to open for operations that fd.c knows
// about (VFDs, AllocateFile etc, or "external" FDs).  This is initialized
// to a conservative value, and remains that way indefinitely in bootstrap or
// standalone-backend cases.  In normal postmaster operation, the postmaster
// calls set_max_safe_fds() late in initialization to update the value, and
// that value is then inherited by forked subprocesses.
//
// Note: the value of max_files_per_process is taken into account while
// setting this variable, and so need not be tested separately.
export let max_safe_fds: number = FD_MINFREE; // default if not changed
export function set_max_safe_fds_var(v: number): number { return (max_safe_fds = v); }

// Whether it is safe to continue running after fsync() fails.
export let data_sync_retry: boolean = false;
export function set_data_sync_retry(v: boolean): boolean { return (data_sync_retry = v); }

// How SyncDataDirectory() should do its job.
export let recovery_init_sync_method: number = DATA_DIR_SYNC_METHOD_FSYNC;
export function set_recovery_init_sync_method(v: number): number { return (recovery_init_sync_method = v); }

// How data files should be bulk-extended with zeros.
export let file_extend_method: number = DEFAULT_FILE_EXTEND_METHOD;
export function set_file_extend_method(v: number): number { return (file_extend_method = v); }

// Which kinds of files should be opened with PG_O_DIRECT.
export let io_direct_flags: number = 0;
export function set_io_direct_flags(v: number): number { return (io_direct_flags = v); }

// Debugging....
// these are the assigned bits in fdstate below:
// T = delete when closed
// T = close at eoXact
// T = respect temp_file_limit
// current FD, or VFD_CLOSED if none
// bitflags for VFD's state
// owner, for automatic cleanup
// link to next free VFD, if in freelist
// doubly linked recency-of-use list
// current size of file (0 if not temporary)
// name of file, or NULL for unused VFD
// NB: fileName is malloc'd, and must be free'd when closing the VFD
// open(2) flags for (re)opening the file
// mode to pass to open(2)
// Virtual File Descriptor array pointer and size.  This grows as
// needed.  'File' values are indexes into this array.
// Note that VfdCache[0] is not a usable VFD, just a list header.
export let VfdCache: Vfd = null;
export function set_VfdCache(v: Vfd): Vfd { return (VfdCache = v); }

export let SizeVfdCache: number = 0;
export function set_SizeVfdCache(v: number): number { return (SizeVfdCache = v); }

// Number of file descriptors known to be in use by VFD entries.
export let nfile: number = 0;
export function set_nfile(v: number): number { return (nfile = v); }

// Flag to tell whether it's worth scanning VfdCache looking for temp files
// to close
export let have_xact_temporary_files: boolean = false;
export function set_have_xact_temporary_files(v: boolean): boolean { return (have_xact_temporary_files = v); }

// Tracks the total size of all temporary files.  Note: when temp_file_limit
// is being enforced, this cannot overflow since the limit cannot be more
// than INT_MAX kilobytes.  When not enforcing, it could theoretically
// overflow, but we don't care.
export let temporary_files_size: bigint = 0n;
export function set_temporary_files_size(v: bigint): bigint { return (temporary_files_size = v); }

// Temporary file access initialized and not yet shut down?
// List of OS handles opened with AllocateFile, AllocateDir and
// OpenTransientFile.
export let numAllocatedDescs: number = 0;
export function set_numAllocatedDescs(v: number): number { return (numAllocatedDescs = v); }

export let maxAllocatedDescs: number = 0;
export function set_maxAllocatedDescs(v: number): number { return (maxAllocatedDescs = v); }

export let allocatedDescs: AllocateDesc = null;
export function set_allocatedDescs(v: AllocateDesc): AllocateDesc { return (allocatedDescs = v); }

// Number of open "external" FDs reported to Reserve/ReleaseExternalFD.
export let numExternalFDs: number = 0;
export function set_numExternalFDs(v: number): number { return (numExternalFDs = v); }

// Number of temporary files opened during the current session;
// this is used in generation of tempfile names.
export let tempFileCounter: number = 0;
export function set_tempFileCounter(v: number): number { return (tempFileCounter = v); }

// Array of OIDs of temp tablespaces.  (Some entries may be InvalidOid,
// indicating that the current database's default tablespace should be used.)
// When numTempTableSpaces is -1, this has not been set in the current
// transaction.
export let tempTableSpaces: Arr<Oid> = null;
export function set_tempTableSpaces(v: Arr<Oid>): Arr<Oid> { return (tempTableSpaces = v); }

export let numTempTableSpaces: number = -1;
export function set_numTempTableSpaces(v: number): number { return (numTempTableSpaces = v); }

export let nextTempTableSpace: number = 0;
export function set_nextTempTableSpace(v: number): number { return (nextTempTableSpace = v); }

// Private Routines
//
// Delete       - delete a file from the Lru ring
// LruDelete     - remove a file from the Lru ring and close its FD
// Insert       - put a file at the front of the Lru ring
// LruInsert     - put a file at the front of the Lru ring and open it
// ReleaseLruFile  - Release an fd by closing the last entry in the Lru ring
// ReleaseLruFiles - Release fd(s) until we're under the max_safe_fds limit
// AllocateVfd     - grab a free (or new) file record (from VfdCache)
// FreeVfd       - free a file record
//
// The Least Recently Used ring is a doubly linked list that begins and
// ends on element zero.  Element zero is special -- it doesn't represent
// a file and its "fd" field always == VFD_CLOSED.  Element zero is just an
// anchor that shows us the beginning/end of the ring.
// Only VFD elements that are currently really open (have an FD assigned) are
// in the Lru ring.  Elements that are "virtually" open can be recognized
// by having a non-null fileName field.
//
// example:
//
//    /--less----\           /---------\
//    v       \        v        \
//  #0 --more---> LeastRecentlyUsed --more-\ \
//   ^\                  | |
//    \\less--> MostRecentlyUsedFile  <---/ |
//   \more---/           \--less--/
// ResourceOwner callbacks to hold virtual file descriptors
export const file_resowner_desc: ResourceOwnerDesc = struct(ResourceOwnerDesc, { name: $("File"), release_phase: RESOURCE_RELEASE_AFTER_LOCKS, release_priority: RELEASE_PRIO_FILES, ReleaseResource: ResOwnerReleaseFile, DebugPrint: ResOwnerPrintFile });

/** Convenience wrappers over ResourceOwnerRemember/Forget */
export function ResourceOwnerRememberFile(owner: ResourceOwnerData, file: File): void {
  ResourceOwnerRemember(owner, Int32GetDatum(file), file_resowner_desc);
}

export function ResourceOwnerForgetFile(owner: ResourceOwnerData, file: File): void {
  ResourceOwnerForget(owner, Int32GetDatum(file), file_resowner_desc);
}

/** pg_fsync --- do fsync with or without writethrough */
export function pg_fsync(fd: number): number {
  // #if is to skip the wal_sync_method test if there's no need for it
  return pg_fsync_no_writethrough(fd);
}

/**
 * pg_fsync_no_writethrough --- same as fsync except does nothing if
 * enableFsync is off
 */
export function pg_fsync_no_writethrough(fd: number): number {
  let rc: number = 0;
  if (!enableFsync) {
    return 0;
  }
  retry$again: for (;;) {
    rc = fsync(fd);
    if (rc === -1 && errno === EINTR) {
      continue retry$again;
    }
    return rc;
  }
}

/** pg_fsync_writethrough */
export function pg_fsync_writethrough(fd: number): number {
  if (enableFsync) {
    set_errno(ENOSYS);
    return -1;
  } else {
    return 0;
  }
}

/** pg_fdatasync --- same as fdatasync except does nothing if enableFsync is off */
export function pg_fdatasync(fd: number): number {
  let rc: number = 0;
  if (!enableFsync) {
    return 0;
  }
  retry$again: for (;;) {
    rc = fdatasync(fd);
    if (rc === -1 && errno === EINTR) {
      continue retry$again;
    }
    return rc;
  }
}

/**
 * pg_file_exists -- check that a file exists.
 *
 * This requires an absolute path to the file.  Returns true if the file is
 * not a directory, false otherwise.
 */
export function pg_file_exists(name: Ptr): boolean {
  const st = new stat_();
  if (stat(name, st) === 0) {
    return !((st.st_mode & 61440) === 16384);
  } else if (!(errno === ENOENT || errno === ENOTDIR || errno === EACCES)) {
    throw ereport(21, $c, 513, 'pg_file_exists')(errcode_for_file_access(), errmsg("could not access file \"%s\": %m", name));
  }
  return false;
}

// pg_flush_data --- advise OS that the described dirty data should be flushed
//
// offset of 0 with nbytes 0 means that the entire file should be flushed

// Right now file flushing is primarily used to avoid making later
// fsync()/fdatasync() calls have less impact. Thus don't trigger flushes
// if fsyncs are disabled - that's a decision we might want to make
// configurable at some point.

// We compile all alternatives that are supported on the current platform,
// to find portability problems more easily.

// On several OSs msync(MS_ASYNC) on a mmap'ed file triggers
// writeback. On linux it only does so if MS_SYNC is specified, but
// then it does the writeback synchronously. Luckily all common linux
// systems have sync_file_range().  This is preferable over
// FADV_DONTNEED because it doesn't flush out clean data.
//
// We map the file (mmap()), tell the kernel to sync back the contents
// (msync()), and then remove the mapping again (munmap()).

// mmap() needs actual length if we want to map whole file

// Some platforms reject partial-page mmap() attempts.  To deal with
// that, just truncate the request to a page boundary.  If any extra
// bytes don't get flushed, well, it's only a hint anyway.

// fetch pagesize only once

// align length to pagesize, dropping any fractional page

// fractional-page request is a no-op

// mmap could well fail, particularly on 32-bit platforms where there
// may simply not be enough address space.  If so, silently fall
// through to the next implementation.

// NB: need to fall through to munmap()!

// FATAL error because mapping would remain

/** Truncate an open file to a given length. */
export function pg_ftruncate(fd: number, length: number): number {
  let ret: number = 0;
  retry$again: for (;;) {
    ret = ftruncate(fd, length);
    if (ret === -1 && errno === EINTR) {
      continue retry$again;
    }
    return ret;
  }
}

/** Truncate a file to a given length by name. */
export function pg_truncate(path: Ptr, length: number): number {
  let ret: number = 0;
  retry$again: for (;;) {
    ret = truncate(path, length);
    if (ret === -1 && errno === EINTR) {
      continue retry$again;
    }
    return ret;
  }
}

/**
 * fsync_fname -- fsync a file or directory, handling errors properly
 *
 * Try to fsync a file or directory. When doing the latter, ignore errors that
 * indicate the OS just doesn't allow/require fsyncing directories.
 */
export function fsync_fname(fname: Ptr, isdir: boolean): void {
  fsync_fname_ext(fname, isdir, false, data_sync_elevel(ERROR));
}

/**
 * durable_rename -- rename(2) wrapper, issuing fsyncs required for durability
 *
 * This routine ensures that, after returning, the effect of renaming file
 * persists in case of a crash. A crash while this routine is running will
 * leave you with either the pre-existing or the moved file in place of the
 * new file; no mixed state or truncated files are possible.
 *
 * It does so by using fsync on the old filename and the possibly existing
 * target filename before the rename, and the target file and directory after.
 *
 * Note that rename() cannot be used across arbitrary directories, as they
 * might not be on the same filesystem. Therefore this routine does not
 * support renaming across directories.
 *
 * Log errors with the caller specified severity.
 *
 * Returns 0 if the operation succeeded, -1 otherwise. Note that errno is not
 * valid upon return.
 */
export function durable_rename(oldfile: Ptr, newfile: Ptr, elevel: number): number {
  let fd: number = 0;
  // First fsync the old and target path (if it exists), to ensure that they
  // are properly persistent on disk. Syncing the target file is not
  // strictly necessary, but it makes it easier to reason about crashes;
  // because it's then guaranteed that either source or target file exists
  // after a crash.
  if (fsync_fname_ext(oldfile, false, false, elevel) !== 0) {
    return -1;
  }
  fd = OpenTransientFile(newfile, PG_BINARY | O_RDWR);
  if (fd < 0) {
    if (errno !== ENOENT) {
      ereport(elevel, $c, 805, 'durable_rename')?.(errcode_for_file_access(), errmsg("could not open file \"%s\": %m", newfile));
      return -1;
    }
  } else {
    if (pg_fsync(fd) !== 0) {
      let save_errno: number = 0;
      // close file upon error, might not be in transaction context
      save_errno = errno;
      CloseTransientFile(fd);
      set_errno(save_errno);
      ereport(elevel, $c, 822, 'durable_rename')?.(errcode_for_file_access(), errmsg("could not fsync file \"%s\": %m", newfile));
      return -1;
    }
    if (CloseTransientFile(fd) !== 0) {
      ereport(elevel, $c, 830, 'durable_rename')?.(errcode_for_file_access(), errmsg("could not close file \"%s\": %m", newfile));
      return -1;
    }
  }
  // Time to do the real deal...
  if (rename(oldfile, newfile) < 0) {
    ereport(elevel, $c, 840, 'durable_rename')?.(errcode_for_file_access(), errmsg("could not rename file \"%s\" to \"%s\": %m", oldfile, newfile));
    return -1;
  }
  // To guarantee renaming the file is persistent, fsync the file with its
  // new name, and its containing directory.
  if (fsync_fname_ext(newfile, false, false, elevel) !== 0) {
    return -1;
  }
  if (fsync_parent_path(newfile, elevel) !== 0) {
    return -1;
  }
  return 0;
}

/**
 * durable_unlink -- remove a file in a durable manner
 *
 * This routine ensures that, after returning, the effect of removing file
 * persists in case of a crash. A crash while this routine is running will
 * leave the system in no mixed state.
 *
 * It does so by using fsync on the parent directory of the file after the
 * actual removal is done.
 *
 * Log errors with the severity specified by caller.
 *
 * Returns 0 if the operation succeeded, -1 otherwise. Note that errno is not
 * valid upon return.
 */
export function durable_unlink(fname: Ptr, elevel: number): number {
  if (unlink(fname) < 0) {
    ereport(elevel, $c, 880, 'durable_unlink')?.(errcode_for_file_access(), errmsg("could not remove file \"%s\": %m", fname));
    return -1;
  }
  // To guarantee that the removal of the file is persistent, fsync its
  // parent directory.
  if (fsync_parent_path(fname, elevel) !== 0) {
    return -1;
  }
  return 0;
}

/**
 * InitFileAccess --- initialize this module during backend startup
 *
 * This is called during either normal or standalone backend start.
 * It is *not* called in the postmaster.
 *
 * Note that this does not initialize temporary file access, that is
 * separately initialized via InitTemporaryFileAccess().
 */
export function InitFileAccess(): void {
  // call me only once
  // initialize cache header entry
  VfdCache = new Vfd();
  if (VfdCache === null) {
    throw ereport(22, $c, 914, 'InitFileAccess')(errcode(8389), errmsg("out of memory"));
  }
  VfdCache.$zero();
  VfdCache.fd = VFD_CLOSED;
  SizeVfdCache = 1;
}

/**
 * InitTemporaryFileAccess --- initialize temporary file access during startup
 *
 * This is called during either normal or standalone backend start.
 * It is *not* called in the postmaster.
 *
 * This is separate from InitFileAccess() because temporary file cleanup can
 * cause pgstat reporting. As pgstat is shut down during before_shmem_exit(),
 * our reporting has to happen before that. Low level file access should be
 * available for longer, hence the separate initialization / shutdown of
 * temporary file handling.
 */
export function InitTemporaryFileAccess(): void {
  // InitFileAccess() needs to have run // call me only once
  // Register before-shmem-exit hook to ensure temp files are dropped while
  // we can still report stats.
  before_shmem_exit(BeforeShmemExit_Files, 0);
}

/**
 * count_usable_fds --- count how many FDs the system will let us open,
 *   and estimate how many are already open.
 *
 * We stop counting if usable_fds reaches max_to_probe.  Note: a small
 * value of max_to_probe might result in an underestimate of already_open;
 * we must fill in any "gaps" in the set of used FDs before the calculation
 * of already_open will give the right answer.  In practice, max_to_probe
 * of a couple of dozen should be enough to ensure good results.
 *
 * We assume stderr (FD 2) is available for dup'ing.  While the calling
 * script could theoretically close that, it would be a really bad idea,
 * since then one risks loss of error messages from, e.g., libc.
 */
export function count_usable_fds(max_to_probe: number, usable_fds: Arr<number>, already_open: Arr<number>): void {
  let fd: Arr<number> = null;
  let size: number = 0;
  let used: number = 0;
  let highestfd: number = 0;
  let j: number = 0;
  let getrlimit_status: number = 0;
  size = 1024;
  fd = numbers(Int32Array, size);
  const rlim = new rlimit();
  getrlimit_status = getrlimit(RLIMIT_NOFILE, rlim);
  if (getrlimit_status !== 0) {
    ereport(19, $c, 987, 'count_usable_fds')?.(errmsg("getrlimit failed: %m"));
  }
  // HAVE_GETRLIMIT
  // dup until failure or probe limit reached
  for (;;) {
    let thisfd: number = 0;
    // don't go beyond RLIMIT_NOFILE; causes irritating kernel logs on
    // some platforms
    if (getrlimit_status === 0 && highestfd >= rlim.rlim_cur - 1) {
      break;
    }
    thisfd = dup(2);
    if (thisfd < 0) {
      // Expect EMFILE or ENFILE, else it's fishy
      if (errno !== EMFILE && errno !== ENFILE) {
        elog(19, $c, 1010, 'count_usable_fds')?.("duplicating stderr file descriptor failed after %d successes: %m", used);
      }
      break;
    }
    if (used >= size) {
      size = size * 2;
      fd = reallocArr(fd, "i32", size * 4);
    }
    fd[used++] = thisfd;
    if (highestfd < thisfd) {
      highestfd = thisfd;
    }
    if (used >= max_to_probe) {
      break;
    }
  }
  // release the files we opened
  for (j = 0; j < used; j++) {
    close(fd[j]);
  }
  pfree(typed(fd, "i32"));
  // Return results.  usable_fds is just the number of successful dups. We
  // assume that the system limit is highestfd+1 (remember 0 is a legal FD
  // number) and so already_open is highestfd+1 - usable_fds.
  usable_fds[0] = used;
  already_open[0] = highestfd + 1 - used;
}

/**
 * set_max_safe_fds
 *   Determine number of file descriptors that fd.c is allowed to use
 */
export function set_max_safe_fds(): void {
  const usable_fds = [0];
  const already_open = [0];
  // We want to set max_safe_fds to
  //     MIN(usable_fds, max_files_per_process)
  // less the slop factor for files that are opened without consulting
  // fd.c.  This ensures that we won't allow to open more than
  // max_files_per_process, or the experimentally-determined EMFILE limit,
  // additional files.
  count_usable_fds(max_files_per_process, usable_fds, already_open);
  max_safe_fds = usable_fds[0] < max_files_per_process ? usable_fds[0] : max_files_per_process;
  // Take off the FDs reserved for system() etc.
  max_safe_fds -= NUM_RESERVED_FDS;
  // Make sure we still have enough to get by.
  if (max_safe_fds < FD_MINFREE) {
    throw ereport(22, $c, 1076, 'set_max_safe_fds')(errcode(197), errmsg("insufficient file descriptors available to start server process"), errdetail("System allows %d, server needs at least %d, %d files are already open.", max_safe_fds + 10, 58, already_open[0]));
  }
  elog(13, $c, 1084, 'set_max_safe_fds')?.("max_safe_fds = %d, usable_fds = %d, already_open = %d", max_safe_fds, usable_fds[0], already_open[0]);
}

/**
 * Open a file with BasicOpenFilePerm() and pass default file mode for the
 * fileMode parameter.
 */
export function BasicOpenFile(fileName: Ptr, fileFlags: number): number {
  return BasicOpenFilePerm(fileName, fileFlags, pg_file_create_mode >>> 0);
}

/**
 * BasicOpenFilePerm --- same as open(2) except can free other FDs if needed
 *
 * This is exported for use by places that really want a plain kernel FD,
 * but need to be proof against running out of FDs.  Once an FD has been
 * successfully returned, it is the caller's responsibility to ensure that
 * it will not be leaked on ereport()!  Most users should *not* call this
 * routine directly, but instead use the VFD abstraction level, which
 * provides protection against descriptor leaks as well as management of
 * files that need to be open for more than a short period of time.
 *
 * Ideally this should be the *only* direct call of open() in the backend.
 * In practice, the postmaster calls open() directly, and there are some
 * direct open() calls done early in backend startup.  Those are OK since
 * this module wouldn't have any open files to close at that point anyway.
 */
export function BasicOpenFilePerm(fileName: Ptr, fileFlags: number, fileMode: number): number {
  let fd: number = 0;
  tryAgain$again: for (;;) {
    fd = open(fileName, fileFlags, fileMode);
    if (fd >= 0) {
      return fd; // success!
    }
    if (errno === EMFILE || errno === ENFILE) {
      const save_errno: number = errno;
      ereport(15, $c, 1149, 'BasicOpenFilePerm')?.(errcode(197), errmsg("out of file descriptors: %m; release and retry"));
      set_errno(0);
      if (ReleaseLruFile()) {
        continue tryAgain$again;
      }
      set_errno(save_errno);
    }
    return -1; // failure
  }
}

/**
 * AcquireExternalFD - attempt to reserve an external file descriptor
 *
 * This should be used by callers that need to hold a file descriptor open
 * over more than a short interval, but cannot use any of the other facilities
 * provided by this module.
 *
 * The difference between this and the underlying ReserveExternalFD function
 * is that this will report failure (by setting errno and returning false)
 * if "too many" external FDs are already reserved.  This should be used in
 * any code where the total number of FDs to be reserved is not predictable
 * and small.
 */
export function AcquireExternalFD(): boolean {
  // We don't want more than max_safe_fds / 3 FDs to be consumed for
  // "external" FDs.
  if (numExternalFDs < Math.trunc(max_safe_fds / 3)) {
    ReserveExternalFD();
    return true;
  }
  set_errno(EMFILE);
  return false;
}

/**
 * ReserveExternalFD - report external consumption of a file descriptor
 *
 * This should be used by callers that need to hold a file descriptor open
 * over more than a short interval, but cannot use any of the other facilities
 * provided by this module.  This just tracks the use of the FD and closes
 * VFDs if needed to ensure we keep NUM_RESERVED_FDS FDs available.
 *
 * Call this directly only in code where failure to reserve the FD would be
 * fatal; for example, the WAL-writing code does so, since the alternative is
 * session failure.  Also, it's very unwise to do so in code that could
 * consume more than one FD per process.
 *
 * Note: as long as everybody plays nice so that NUM_RESERVED_FDS FDs remain
 * available, it doesn't matter too much whether this is called before or
 * after actually opening the FD; but doing so beforehand reduces the risk of
 * an EMFILE failure if not everybody played nice.  In any case, it's solely
 * caller's responsibility to keep the external-FD count in sync with reality.
 */
export function ReserveExternalFD(): void {
  // Release VFDs if needed to stay safe.  Because we do this before
  // incrementing numExternalFDs, the final state will be as desired, i.e.,
  // nfile + numAllocatedDescs + numExternalFDs <= max_safe_fds.
  ReleaseLruFiles();
  numExternalFDs++;
}

/**
 * ReleaseExternalFD - report release of an external file descriptor
 *
 * This is guaranteed not to change errno, so it can be used in failure paths.
 */
export function ReleaseExternalFD(): void {
  numExternalFDs--;
}

/** FDDEBUG */
export function Delete(file: File): void {
  let vfdP: Vfd = null;
  vfdP = Vfd.at(VfdCache, file);
  Vfd.at(VfdCache, vfdP.lruLessRecently).lruMoreRecently = vfdP.lruMoreRecently;
  Vfd.at(VfdCache, vfdP.lruMoreRecently).lruLessRecently = vfdP.lruLessRecently;
}

export function LruDelete(file: File): void {
  let vfdP: Vfd = null;
  vfdP = Vfd.at(VfdCache, file);
  pgaio_closing_fd(vfdP.fd);
  // Close the file.  We aren't expecting this to fail; if it does, better
  // to leak the FD than to mess up our internal state.
  if (close(vfdP.fd) !== 0) {
    elog(vfdP.fdstate & 4 ? 15 : data_sync_elevel(15), $c, 1294, 'LruDelete')?.("could not close file \"%s\": %m", vfdP.fileName);
  }
  vfdP.fd = VFD_CLOSED;
  --nfile;
  // delete the vfd record from the LRU ring
  Delete(file);
}

export function Insert(file: File): void {
  let vfdP: Vfd = null;
  vfdP = Vfd.at(VfdCache, file);
  vfdP.lruMoreRecently = 0;
  vfdP.lruLessRecently = VfdCache.lruLessRecently;
  VfdCache.lruLessRecently = file;
  Vfd.at(VfdCache, vfdP.lruLessRecently).lruMoreRecently = file;
}

/** returns 0 on success, -1 on re-open failure (with errno set) */
export function LruInsert(file: File): number {
  let vfdP: Vfd = null;
  vfdP = Vfd.at(VfdCache, file);
  if (Vfd.at(VfdCache, file).fd === -1) {
    // Close excess kernel FDs.
    ReleaseLruFiles();
    // The open could still fail for lack of file descriptors, eg due to
    // overall system file table being full.  So, be prepared to release
    // another FD if necessary...
    vfdP.fd = BasicOpenFilePerm(vfdP.fileName, vfdP.fileFlags, vfdP.fileMode);
    if (vfdP.fd < 0) {
      return -1;
    } else {
      ++nfile;
    }
  }
  // put it at the head of the Lru ring
  Insert(file);
  return 0;
}

/** Release one kernel FD by closing the least-recently-used VFD. */
export function ReleaseLruFile(): boolean {
  if (nfile > 0) {
    // There are opened files and so there should be at least one used vfd
    // in the ring.
    LruDelete(VfdCache.lruMoreRecently);
    return true; // freed a file
  }
  return false; // no files available to free
}

/**
 * Release kernel FDs as needed to get under the max_safe_fds limit.
 * After calling this, it's OK to try to open another file.
 */
export function ReleaseLruFiles(): void {
  while (nfile + numAllocatedDescs + numExternalFDs >= max_safe_fds) {
    if (!ReleaseLruFile()) {
      break;
    }
  }
}

export function AllocateVfd(): File {
  let i: Index = 0;
  let file: File = 0; // InitFileAccess not called?
  if (VfdCache.nextFree === 0) {
    // The free list is empty so it is time to increase the size of the
    // array.  We choose to double it each time this happens. However,
    // there's not much point in starting *real* small.
    let newCacheSize: number = SizeVfdCache * 2;
    let newVfdCache: Vfd = null;
    if (newCacheSize < 32) {
      newCacheSize = 32;
    }
    // Be careful not to clobber VfdCache ptr if realloc fails.
    newVfdCache = reallocOf(VfdCache, Vfd, Vfd.$size * newCacheSize);
    if (newVfdCache === null) {
      throw ereport(21, $c, 1432, 'AllocateVfd')(errcode(8389), errmsg("out of memory"));
    }
    VfdCache = newVfdCache;
    // Initialize the new entries and link them into the free list.
    for (i = SizeVfdCache >>> 0; i < newCacheSize; i++) {
      (Vfd.at(VfdCache, i)).$zero();
      Vfd.at(VfdCache, i).nextFree = (i + 1) >>> 0 | 0;
      Vfd.at(VfdCache, i).fd = VFD_CLOSED;
    }
    Vfd.at(VfdCache, newCacheSize - 1).nextFree = 0;
    VfdCache.nextFree = SizeVfdCache | 0;
    // Record the new size
    SizeVfdCache = newCacheSize;
  }
  file = VfdCache.nextFree;
  VfdCache.nextFree = Vfd.at(VfdCache, file).nextFree;
  return file;
}

export function FreeVfd(file: File): void {
  const vfdP: Vfd = Vfd.at(VfdCache, file);
  if (vfdP.fileName !== null) {
    free(vfdP.fileName);
    vfdP.fileName = null;
  }
  vfdP.fdstate = 0x0;
  vfdP.nextFree = VfdCache.nextFree;
  VfdCache.nextFree = file;
}

/** returns 0 on success, -1 on re-open failure (with errno set) */
export function FileAccess(file: File): number {
  let returnValue: number = 0;
  // Is the file open?  If not, open it and put it at the head of the LRU
  // ring (possibly closing the least recently used file to get an FD).
  if (Vfd.at(VfdCache, file).fd === -1) {
    returnValue = LruInsert(file);
    if (returnValue !== 0) {
      return returnValue;
    }
  } else if (VfdCache.lruLessRecently !== file) {
    // We now know that the file is open and that it is not the last one
    // accessed, so we need to move it to the head of the Lru ring.
    Delete(file);
    Insert(file);
  }
  return 0;
}

/** Called whenever a temporary file is deleted to report its size. */
export function ReportTemporaryFileUsage(path: Ptr, size: number): void {
  pgstat_report_tempfile(size);
  if (log_temp_files >= 0) {
    if (Math.trunc(size / 1024) >= log_temp_files) {
      ereport(15, $c, 1526, 'ReportTemporaryFileUsage')?.(errmsg("temporary file: path \"%s\", size %lu", path, size));
    }
  }
}

/**
 * Called to register a temporary file for automatic close.
 * ResourceOwnerEnlarge(CurrentResourceOwner) must have been called
 * before the file was opened.
 */
export function RegisterTemporaryFile(file: File): void {
  ResourceOwnerRememberFile(CurrentResourceOwner, file);
  Vfd.at(VfdCache, file).resowner = CurrentResourceOwner;
  // Backup mechanism for closing at end of xact.
  Vfd.at(VfdCache, file).fdstate |= FD_CLOSE_AT_EOXACT;
  have_xact_temporary_files = true;
}

// Called when we get a shared invalidation message on some relation.

/**
 * Open a file with PathNameOpenFilePerm() and pass default file mode for the
 * fileMode parameter.
 */
export function PathNameOpenFile(fileName: Ptr, fileFlags: number): File {
  return PathNameOpenFilePerm(fileName, fileFlags, pg_file_create_mode >>> 0);
}

/**
 * open a file in an arbitrary directory
 *
 * NB: if the passed pathname is relative (which it usually is),
 * it will be interpreted relative to the process' working directory
 * (which should always be $PGDATA when this code is running).
 */
export function PathNameOpenFilePerm(fileName: Ptr, fileFlags: number, fileMode: number): File {
  let fnamecopy: Ptr = null;
  let file: File = 0;
  let vfdP: Vfd = null;
  // We need a malloc'd copy of the file name; fail cleanly if no room.
  fnamecopy = strdup(fileName);
  if (fnamecopy === null) {
    throw ereport(21, $c, 1593, 'PathNameOpenFilePerm')(errcode(8389), errmsg("out of memory"));
  }
  file = AllocateVfd();
  vfdP = Vfd.at(VfdCache, file);
  // Close excess kernel FDs.
  ReleaseLruFiles();
  // Descriptors managed by VFDs are implicitly marked O_CLOEXEC.  The
  // client shouldn't be expected to know which kernel descriptors are
  // currently open, so it wouldn't make sense for them to be inherited by
  // executed subprograms.
  fileFlags |= O_CLOEXEC;
  vfdP.fd = BasicOpenFilePerm(fileName, fileFlags, fileMode);
  if (vfdP.fd < 0) {
    const save_errno: number = errno;
    FreeVfd(file);
    free(fnamecopy);
    set_errno(save_errno);
    return -1;
  }
  ++nfile;
  vfdP.fileName = fnamecopy;
  // Saved flags are adjusted to be OK for re-opening file
  vfdP.fileFlags = fileFlags & -705;
  vfdP.fileMode = fileMode;
  vfdP.fileSize = 0;
  vfdP.fdstate = 0x0;
  vfdP.resowner = null;
  Insert(file);
  return file;
}

/**
 * Create directory 'directory'.  If necessary, create 'basedir', which must
 * be the directory above it.  This is designed for creating the top-level
 * temporary directory on demand before creating a directory underneath it.
 * Do nothing if the directory already exists.
 *
 * Directories created within the top-level temporary directory should begin
 * with PG_TEMP_FILE_PREFIX, so that they can be identified as temporary and
 * deleted at startup by RemovePgTempFiles().  Further subdirectories below
 * that do not need any particular prefix.
 */
export function PathNameCreateTemporaryDir(basedir: Ptr, directory: Ptr): void {
  if (MakePGDirectory(directory) < 0) {
    if (errno === EEXIST) {
      return;
    }
    // Failed.  Try to create basedir first in case it's missing. Tolerate
    // EEXIST to close a race against another process following the same
    // algorithm.
    if (MakePGDirectory(basedir) < 0 && errno !== EEXIST) {
      throw ereport(21, $c, 1664, 'PathNameCreateTemporaryDir')(errcode_for_file_access(), errmsg("cannot create temporary directory \"%s\": %m", basedir));
    }
    // Try again.
    if (MakePGDirectory(directory) < 0 && errno !== EEXIST) {
      throw ereport(21, $c, 1671, 'PathNameCreateTemporaryDir')(errcode_for_file_access(), errmsg("cannot create temporary subdirectory \"%s\": %m", directory));
    }
  }
}

/** Delete a directory and everything in it, if it exists. */
export function PathNameDeleteTemporaryDir(dirname: Ptr): void {
  const statbuf = new stat_();
  // Silently ignore missing directory.
  if (stat(dirname, statbuf) !== 0 && errno === ENOENT) {
    return;
  }
  // Currently, walkdir doesn't offer a way for our passed in function to
  // maintain state.  Perhaps it should, so that we could tell the caller
  // whether this operation succeeded or failed.  Since this operation is
  // used in a cleanup path, we wouldn't actually behave differently: we'll
  // just log failures.
  walkdir(dirname, unlink_if_exists_fname, false, LOG);
}

/**
 * Open a temporary file that will disappear when we close it.
 *
 * This routine takes care of generating an appropriate tempfile name.
 * There's no need to pass in fileFlags or fileMode either, since only
 * one setting makes any sense for a temp file.
 *
 * Unless interXact is true, the file is remembered by CurrentResourceOwner
 * to ensure it's closed and deleted when it's no longer needed, typically at
 * the end-of-transaction. In most cases, you don't want temporary files to
 * outlive the transaction that created them, so this should be false -- but
 * if you need "somewhat" temporary storage, this might be useful. In either
 * case, the file is removed when the File is explicitly closed.
 */
export function OpenTemporaryFile(interXact: boolean): File {
  let file: File = 0; // check temp file access is up
  // Make sure the current resource owner has space for this File before we
  // open it, if we'll be registering it below.
  if (!interXact) {
    ResourceOwnerEnlarge(CurrentResourceOwner);
  }
  // If some temp tablespace(s) have been given to us, try to use the next
  // one.  If a given tablespace can't be found, we silently fall back to
  // the database's default tablespace.
  //
  // BUT: if the temp file is slated to outlive the current transaction,
  // force it into the database's default tablespace, so that it will not
  // pose a threat to possible tablespace drop attempts.
  if (numTempTableSpaces > 0 && !interXact) {
    const tblspcOid: Oid = GetNextTempTableSpace();
    if (tblspcOid !== 0) {
      file = OpenTemporaryFileInTablespace(tblspcOid, false);
    }
  }
  // If not, or if tablespace is bad, create in database's default
  // tablespace.  MyDatabaseTableSpace should normally be set before we get
  // here, but just in case it isn't, fall back to pg_default tablespace.
  if (file <= 0) {
    file = OpenTemporaryFileInTablespace(MyDatabaseTableSpace ? MyDatabaseTableSpace : DEFAULTTABLESPACE_OID, true);
  }
  // Mark it for deletion at close and temporary file size limit
  Vfd.at(VfdCache, file).fdstate |= FD_DELETE_AT_CLOSE | FD_TEMP_FILE_LIMIT;
  // Register it with the current resource owner
  if (!interXact) {
    RegisterTemporaryFile(file);
  }
  return file;
}

/** Return the path of the temp directory in a given tablespace. */
export function TempTablespacePath(path: Ptr, tablespace: Oid): void {
  // Identify the tempfile directory for this tablespace.
  //
  // If someone tries to specify pg_global, use pg_default instead.
  if (tablespace === InvalidOid || tablespace === DEFAULTTABLESPACE_OID || tablespace === GLOBALTABLESPACE_OID) {
    pg_snprintf(path, MAXPGPATH, "base/%s", "pgsql_tmp");
  } else {
    // All other tablespaces are accessed via symlinks
    pg_snprintf(path, MAXPGPATH, "%s/%u/%s/%s", "pg_tblspc", tablespace, "PG_19_202610061", "pgsql_tmp");
  }
}

/**
 * Open a temporary file in a specific tablespace.
 * Subroutine for OpenTemporaryFile, which see for details.
 */
export function OpenTemporaryFileInTablespace(tblspcOid: Oid, rejectError: boolean): File {
  let file: File = 0;
  const tempdirpath = newBytes(1024);
  TempTablespacePath(tempdirpath, tblspcOid);
  const tempfilepath = newBytes(1024);
  // Generate a tempfile name that should be unique within the current
  // database instance.
  pg_snprintf(tempfilepath, 1024, "%s/%s%d.%ld", tempdirpath, "pgsql_tmp", MyProcPid, tempFileCounter++);
  // Open the file.  Note: we don't use O_EXCL, in case there is an orphaned
  // temp file that can be reused.
  file = PathNameOpenFile(tempfilepath, O_RDWR | O_CREAT | O_TRUNC | PG_BINARY);
  if (file <= 0) {
    // We might need to create the tablespace's tempfile directory, if no
    // one has yet done so.
    //
    // Don't check for an error from MakePGDirectory; it could fail if
    // someone else just did the same thing.  If it doesn't work then
    // we'll bomb out on the second create attempt, instead.
    MakePGDirectory(tempdirpath);
    file = PathNameOpenFile(tempfilepath, O_RDWR | O_CREAT | O_TRUNC | PG_BINARY);
    if (file <= 0 && rejectError) {
      throw elog(21, $c, 1831, 'OpenTemporaryFileInTablespace')("could not create temporary file \"%s\": %m", tempfilepath);
    }
  }
  return file;
}

/**
 * Create a new file.  The directory containing it must already exist.  Files
 * created this way are subject to temp_file_limit and are automatically
 * closed at end of transaction, but are not automatically deleted on close
 * because they are intended to be shared between cooperating backends.
 *
 * If the file is inside the top-level temporary directory, its name should
 * begin with PG_TEMP_FILE_PREFIX so that it can be identified as temporary
 * and deleted at startup by RemovePgTempFiles().  Alternatively, it can be
 * inside a directory created with PathNameCreateTemporaryDir(), in which case
 * the prefix isn't needed.
 */
export function PathNameCreateTemporaryFile(path: Ptr, error_on_failure: boolean): File {
  let file: File = 0; // check temp file access is up
  ResourceOwnerEnlarge(CurrentResourceOwner);
  // Open the file.  Note: we don't use O_EXCL, in case there is an orphaned
  // temp file that can be reused.
  file = PathNameOpenFile(path, O_RDWR | O_CREAT | O_TRUNC | PG_BINARY);
  if (file <= 0) {
    if (error_on_failure) {
      throw ereport(21, $c, 1868, 'PathNameCreateTemporaryFile')(errcode_for_file_access(), errmsg("could not create temporary file \"%s\": %m", path));
    } else {
      return file;
    }
  }
  // Mark it for temp_file_limit accounting.
  Vfd.at(VfdCache, file).fdstate |= FD_TEMP_FILE_LIMIT;
  // Register it for automatic close.
  RegisterTemporaryFile(file);
  return file;
}

/**
 * Open a file that was created with PathNameCreateTemporaryFile, possibly in
 * another backend.  Files opened this way don't count against the
 * temp_file_limit of the caller, are automatically closed at the end of the
 * transaction but are not deleted on close.
 */
export function PathNameOpenTemporaryFile(path: Ptr, mode: number): File {
  let file: File = 0; // check temp file access is up
  ResourceOwnerEnlarge(CurrentResourceOwner);
  file = PathNameOpenFile(path, mode | PG_BINARY);
  // If no such file, then we don't raise an error.
  if (file <= 0 && errno !== ENOENT) {
    throw ereport(21, $c, 1904, 'PathNameOpenTemporaryFile')(errcode_for_file_access(), errmsg("could not open temporary file \"%s\": %m", path));
  }
  if (file > 0) {
    // Register it for automatic close.
    RegisterTemporaryFile(file);
  }
  return file;
}

/**
 * Delete a file by pathname.  Return true if the file existed, false if
 * didn't.
 */
export function PathNameDeleteTemporaryFile(path: Ptr, error_on_failure: boolean): boolean {
  let stat_errno: number = 0;
  const filestats = new stat_();
  // Get the final size for pgstat reporting.
  if (stat(path, filestats) !== 0) {
    stat_errno = errno;
  } else {
    stat_errno = 0;
  }
  // Unlike FileClose's automatic file deletion code, we tolerate
  // non-existence to support BufFileDeleteFileSet which doesn't know how
  // many segments it has to delete until it runs out.
  if (stat_errno === ENOENT) {
    return false;
  }
  if (unlink(path) < 0) {
    if (errno !== ENOENT) {
      ereport(error_on_failure ? 21 : 15, $c, 1945, 'PathNameDeleteTemporaryFile')?.(errcode_for_file_access(), errmsg("could not unlink temporary file \"%s\": %m", path));
    }
    return false;
  }
  if (stat_errno === 0) {
    ReportTemporaryFileUsage(path, filestats.st_size);
  } else {
    set_errno(stat_errno);
    ereport(15, $c, 1957, 'PathNameDeleteTemporaryFile')?.(errcode_for_file_access(), errmsg("could not stat file \"%s\": %m", path));
  }
  return true;
}

/** close a file when done with it */
export function FileClose(file: File): void {
  let vfdP: Vfd = null;
  vfdP = Vfd.at(VfdCache, file);
  if (!(Vfd.at(VfdCache, file).fd === -1)) {
    pgaio_closing_fd(vfdP.fd);
    // close the file
    if (close(vfdP.fd) !== 0) {
      // We may need to panic on failure to close non-temporary files;
      // see LruDelete.
      elog(vfdP.fdstate & 4 ? 15 : data_sync_elevel(15), $c, 1991, 'FileClose')?.("could not close file \"%s\": %m", vfdP.fileName);
    }
    --nfile;
    vfdP.fd = VFD_CLOSED;
    // remove the file from the lru ring
    Delete(file);
  }
  if (vfdP.fdstate & FD_TEMP_FILE_LIMIT) {
    // Subtract its size from current usage (do first in case of error)
    temporary_files_size = BigInt.asUintN(64, temporary_files_size - BigInt.asUintN(64, BigInt(vfdP.fileSize)));
    vfdP.fileSize = 0;
  }
  // Delete the file if it was temporary, and make a log entry if wanted
  if (vfdP.fdstate & FD_DELETE_AT_CLOSE) {
    let stat_errno: number = 0;
    // If we get an error, as could happen within the ereport/elog calls,
    // we'll come right back here during transaction abort.  Reset the
    // flag to ensure that we can't get into an infinite loop.  This code
    // is arranged to ensure that the worst-case consequence is failing to
    // emit log message(s), not failing to attempt the unlink.
    vfdP.fdstate &= ~FD_DELETE_AT_CLOSE;
    const filestats = new stat_();
    // first try the stat()
    if (stat(vfdP.fileName, filestats)) {
      stat_errno = errno;
    } else {
      stat_errno = 0;
    }
    // in any case do the unlink
    if (unlink(vfdP.fileName)) {
      ereport(15, $c, 2035, 'FileClose')?.(errcode_for_file_access(), errmsg("could not delete file \"%s\": %m", vfdP.fileName));
    }
    // and last report the stat results
    if (stat_errno === 0) {
      ReportTemporaryFileUsage(vfdP.fileName, filestats.st_size);
    } else {
      set_errno(stat_errno);
      ereport(15, $c, 2045, 'FileClose')?.(errcode_for_file_access(), errmsg("could not stat file \"%s\": %m", vfdP.fileName));
    }
  }
  // Unregister it from the resource owner
  if (vfdP.resowner) {
    ResourceOwnerForgetFile(vfdP.resowner, file);
  }
  // Return the Vfd slot to the free list
  FreeVfd(file);
}

/**
 * FilePrefetch - initiate asynchronous read of a given range of the file.
 *
 * Returns 0 on success, otherwise an errno error code (like posix_fadvise()).
 *
 * posix_fadvise() is the simplest standardized interface that accomplishes
 * this.
 */
export function FilePrefetch(file: File, offset: number, amount: number, wait_event_info: number): number {
  return 0;
}

export function FileWriteback(file: File, offset: number, nbytes: number, wait_event_info: number): void {
  let returnCode: number = 0;
  if (nbytes <= 0) {
    return;
  }
  if (Vfd.at(VfdCache, file).fileFlags & PG_O_DIRECT) {
    return;
  }
  returnCode = FileAccess(file);
  if (returnCode < 0) {
    return;
  }
  pgstat_report_wait_start(wait_event_info);
  pg_flush_data(Vfd.at(VfdCache, file).fd, offset, nbytes);
  pgstat_report_wait_end();
}

export function FileReadV(file: File, iov: iovec, iovcnt: number, offset: number, wait_event_info: number): number {
  let returnCode: number = 0;
  let vfdP: Vfd = null;
  returnCode = FileAccess(file);
  if (returnCode < 0) {
    return returnCode;
  }
  vfdP = Vfd.at(VfdCache, file);
  retry$again: for (;;) {
    pgstat_report_wait_start(wait_event_info);
    returnCode = pg_preadv(vfdP.fd, iov, iovcnt, offset);
    pgstat_report_wait_end();
    if (returnCode < 0) {
      // Windows may run out of kernel buffers and return "Insufficient
      // system resources" error.  Wait a bit and retry to solve it.
      //
      // It is rumored that EINTR is also possible on some Unix filesystems,
      // in which case immediate retry is indicated.
      // OK to retry if interrupted
      if (errno === EINTR) {
        continue retry$again;
      }
    }
    return returnCode;
  }
}

export function FileStartReadV(ioh: PgAioHandle, file: File, iovcnt: number, offset: number, wait_event_info: number): number {
  let returnCode: number = 0;
  let vfdP: Vfd = null;
  returnCode = FileAccess(file);
  if (returnCode < 0) {
    return returnCode;
  }
  vfdP = Vfd.at(VfdCache, file);
  pgaio_io_start_readv(ioh, vfdP.fd, iovcnt, BigInt.asUintN(64, BigInt(offset)));
  return 0;
}

export function FileWriteV(file: File, iov: iovec, iovcnt: number, offset: number, wait_event_info: number): number {
  let returnCode: number = 0;
  let vfdP: Vfd = null;
  returnCode = FileAccess(file);
  if (returnCode < 0) {
    return returnCode;
  }
  vfdP = Vfd.at(VfdCache, file);
  // If enforcing temp_file_limit and it's a temp file, check to see if the
  // write would overrun temp_file_limit, and throw error if so.  Note: it's
  // really a modularity violation to throw error here; we should set errno
  // and return -1.  However, there's no way to report a suitable error
  // message if we do that.  All current callers would just throw error
  // immediately anyway, so this is safe at present.
  if (temp_file_limit >= 0 && (vfdP.fdstate & FD_TEMP_FILE_LIMIT) !== 0) {
    let past_write: number = offset;
    for (let i: number = 0; i < iovcnt; ++i) {
      past_write += iovec.at(iov, i).iov_len;
    }
    if (past_write > vfdP.fileSize) {
      let newTotal: bigint = temporary_files_size;
      newTotal = BigInt.asUintN(64, newTotal + BigInt.asUintN(64, BigInt(past_write - vfdP.fileSize)));
      if (newTotal > BigInt.asUintN(64, BigInt.asUintN(64, BigInt(temp_file_limit)) * 1024n)) {
        throw ereport(21, $c, 2274, 'FileWriteV')(errcode(16581), errmsg("temporary file size exceeds \"temp_file_limit\" (%dkB)", temp_file_limit));
      }
    }
  }
  retry$again: for (;;) {
    pgstat_report_wait_start(wait_event_info);
    returnCode = pg_pwritev(vfdP.fd, iov, iovcnt, offset);
    pgstat_report_wait_end();
    if (returnCode >= 0) {
      // Some callers expect short writes to set errno, and traditionally we
      // have assumed that they imply disk space shortage.  We don't want to
      // waste CPU cycles adding up the total size here, so we'll just set
      // it for all successful writes in case such a caller determines that
      // the write was short and ereports "%m".
      set_errno(ENOSPC);
      // Maintain fileSize and temporary_files_size if it's a temp file.
      if (vfdP.fdstate & FD_TEMP_FILE_LIMIT) {
        const past_write: number = offset + returnCode;
        if (past_write > vfdP.fileSize) {
          temporary_files_size = BigInt.asUintN(64, temporary_files_size + BigInt.asUintN(64, BigInt(past_write - vfdP.fileSize)));
          vfdP.fileSize = past_write;
        }
      }
    } else {
      // See comments in FileReadV()
      // OK to retry if interrupted
      if (errno === EINTR) {
        continue retry$again;
      }
    }
    return returnCode;
  }
}

export function FileSync(file: File, wait_event_info: number): number {
  let returnCode: number = 0;
  returnCode = FileAccess(file);
  if (returnCode < 0) {
    return returnCode;
  }
  pgstat_report_wait_start(wait_event_info);
  returnCode = pg_fsync(Vfd.at(VfdCache, file).fd);
  pgstat_report_wait_end();
  return returnCode;
}

/**
 * Zero a region of the file.
 *
 * Returns 0 on success, -1 otherwise. In the latter case errno is set to the
 * appropriate error.
 */
export function FileZero(file: File, offset: number, amount: number, wait_event_info: number): number {
  let returnCode: number = 0;
  let written: number = 0;
  returnCode = FileAccess(file);
  if (returnCode < 0) {
    return returnCode;
  }
  pgstat_report_wait_start(wait_event_info);
  written = pg_pwrite_zeros(Vfd.at(VfdCache, file).fd, amount, offset);
  pgstat_report_wait_end();
  if (written < 0) {
    return -1;
  } else if (written !== amount) {
    // if errno is unset, assume problem is no disk space
    if (errno === 0) {
      set_errno(ENOSPC);
    }
    return -1;
  }
  return 0;
}

/**
 * Try to reserve file space with posix_fallocate(). If posix_fallocate() is
 * not implemented on the operating system or fails with EINVAL / EOPNOTSUPP,
 * use FileZero() instead.
 *
 * Note that at least glibc() implements posix_fallocate() in userspace if not
 * implemented by the filesystem. That's not the case for all environments
 * though.
 *
 * Returns 0 on success, -1 otherwise. In the latter case errno is set to the
 * appropriate error.
 */
export function FileFallocate(file: File, offset: number, amount: number, wait_event_info: number): number {
  return FileZero(file, offset, amount, wait_event_info);
}

export function FileSize(file: File): number {
  if (Vfd.at(VfdCache, file).fd === -1) {
    if (FileAccess(file) < 0) {
      return -1;
    }
  }
  return lseek(Vfd.at(VfdCache, file).fd, 0, SEEK_END);
}

export function FileTruncate(file: File, offset: number, wait_event_info: number): number {
  let returnCode: number = 0;
  returnCode = FileAccess(file);
  if (returnCode < 0) {
    return returnCode;
  }
  pgstat_report_wait_start(wait_event_info);
  returnCode = pg_ftruncate(Vfd.at(VfdCache, file).fd, offset);
  pgstat_report_wait_end();
  if (returnCode === 0 && Vfd.at(VfdCache, file).fileSize > offset) {
    // adjust our state for truncation of a temp file
    temporary_files_size = BigInt.asUintN(64, temporary_files_size - BigInt.asUintN(64, BigInt(Vfd.at(VfdCache, file).fileSize - offset)));
    Vfd.at(VfdCache, file).fileSize = offset;
  }
  return returnCode;
}

/**
 * Return the pathname associated with an open file.
 *
 * The returned string points to an internal buffer, which is valid until
 * the file is closed.
 */
export function FilePathName(file: File): Ptr {
  return Vfd.at(VfdCache, file).fileName;
}

/**
 * Return the raw file descriptor of an opened file.
 *
 * The returned file descriptor will be valid until the file is closed, but
 * there are a lot of things that can make that happen.  So the caller should
 * be careful not to do much of anything else before it finishes using the
 * returned file descriptor.
 */
export function FileGetRawDesc(file: File): number {
  let returnCode: number = 0;
  returnCode = FileAccess(file);
  if (returnCode < 0) {
    return returnCode;
  }
  return Vfd.at(VfdCache, file).fd;
}

/** FileGetRawFlags - returns the file flags on open(2) */
export function FileGetRawFlags(file: File): number {
  return Vfd.at(VfdCache, file).fileFlags;
}

/** FileGetRawMode - returns the mode bitmask passed to open(2) */
export function FileGetRawMode(file: File): number {
  return Vfd.at(VfdCache, file).fileMode;
}

/**
 * Make room for another allocatedDescs[] array entry if needed and possible.
 * Returns true if an array element is available.
 */
export function reserveAllocatedDesc(): boolean {
  let newDescs: AllocateDesc = null;
  let newMax: number = 0;
  // Quick out if array already has a free slot.
  if (numAllocatedDescs < maxAllocatedDescs) {
    return true;
  }
  // If the array hasn't yet been created in the current process, initialize
  // it with FD_MINFREE / 3 elements.  In many scenarios this is as many as
  // we will ever need, anyway.  We don't want to look at max_safe_fds
  // immediately because set_max_safe_fds() may not have run yet.
  if (allocatedDescs === null) {
    newMax = Math.trunc(FD_MINFREE / 3);
    newDescs = allocObjs(AllocateDesc, newMax);
    // Out of memory already?  Treat as fatal error.
    if (newDescs === null) {
      throw ereport(21, $c, 2577, 'reserveAllocatedDesc')(errcode(8389), errmsg("out of memory"));
    }
    allocatedDescs = newDescs;
    maxAllocatedDescs = newMax;
    return true;
  }
  // Consider enlarging the array beyond the initial allocation used above.
  // By the time this happens, max_safe_fds should be known accurately.
  //
  // We mustn't let allocated descriptors hog all the available FDs, and in
  // practice we'd better leave a reasonable number of FDs for VFD use.  So
  // set the maximum to max_safe_fds / 3.  (This should certainly be at
  // least as large as the initial size, FD_MINFREE / 3, so we aren't
  // tightening the restriction here.)  Recall that "external" FDs are
  // allowed to consume another third of max_safe_fds.
  newMax = Math.trunc(max_safe_fds / 3);
  if (newMax > maxAllocatedDescs) {
    newDescs = reallocOf(allocatedDescs, AllocateDesc, newMax * AllocateDesc.$size);
    // Treat out-of-memory as a non-fatal error.
    if (newDescs === null) {
      return false;
    }
    allocatedDescs = newDescs;
    maxAllocatedDescs = newMax;
    return true;
  }
  // Can't enlarge allocatedDescs[] any more.
  return false;
}

/**
 * Routines that want to use stdio (ie, FILE*) should use AllocateFile
 * rather than plain fopen().  This lets fd.c deal with freeing FDs if
 * necessary to open the file.  When done, call FreeFile rather than fclose.
 *
 * Note that files that will be open for any significant length of time
 * should NOT be handled this way, since they cannot share kernel file
 * descriptors with other files; there is grave risk of running out of FDs
 * if anyone locks down too many FDs.  Most callers of this routine are
 * simply reading a config file that they will read and close immediately.
 *
 * fd.c will automatically close all files opened with AllocateFile at
 * transaction commit or abort; this prevents FD leakage if a routine
 * that calls AllocateFile is terminated prematurely by ereport(ERROR).
 *
 * Ideally this should be the *only* direct call of fopen() in the backend.
 */
export function AllocateFile(name: Ptr, mode: Ptr): FILE {
  let file: FILE = null;
  // Can we allocate another non-virtual FD?
  if (!reserveAllocatedDesc()) {
    throw ereport(21, $c, 2640, 'AllocateFile')(errcode(197), errmsg("exceeded maxAllocatedDescs (%d) while trying to open file \"%s\"", maxAllocatedDescs, name));
  }
  // Close excess kernel FDs.
  ReleaseLruFiles();
  TryAgain$again: for (;;) {
    if ((file = fopen(name, mode)) !== null) {
      const desc: AllocateDesc = AllocateDesc.at(allocatedDescs, numAllocatedDescs);
      desc.kind = AllocateDescFile;
      desc.desc.file = file;
      desc.create_subid = GetCurrentSubTransactionId();
      numAllocatedDescs++;
      return desc.desc.file;
    }
    if (errno === EMFILE || errno === ENFILE) {
      const save_errno: number = errno;
      ereport(15, $c, 2664, 'AllocateFile')?.(errcode(197), errmsg("out of file descriptors: %m; release and retry"));
      set_errno(0);
      if (ReleaseLruFile()) {
        continue TryAgain$again;
      }
      set_errno(save_errno);
    }
    return null;
  }
}

/**
 * Open a file with OpenTransientFilePerm() and pass default file mode for
 * the fileMode parameter.
 */
export function OpenTransientFile(fileName: Ptr, fileFlags: number): number {
  return OpenTransientFilePerm(fileName, fileFlags, pg_file_create_mode >>> 0);
}

/** Like AllocateFile, but returns an unbuffered fd like open(2) */
export function OpenTransientFilePerm(fileName: Ptr, fileFlags: number, fileMode: number): number {
  let fd: number = 0;
  // Can we allocate another non-virtual FD?
  if (!reserveAllocatedDesc()) {
    throw ereport(21, $c, 2699, 'OpenTransientFilePerm')(errcode(197), errmsg("exceeded maxAllocatedDescs (%d) while trying to open file \"%s\"", maxAllocatedDescs, fileName));
  }
  // Close excess kernel FDs.
  ReleaseLruFiles();
  fd = BasicOpenFilePerm(fileName, fileFlags, fileMode);
  if (fd >= 0) {
    const desc: AllocateDesc = AllocateDesc.at(allocatedDescs, numAllocatedDescs);
    desc.kind = AllocateDescRawFD;
    desc.desc.fd = fd;
    desc.create_subid = GetCurrentSubTransactionId();
    numAllocatedDescs++;
    return fd;
  }
  return -1; // failure
}

/**
 * Routines that want to initiate a pipe stream should use OpenPipeStream
 * rather than plain popen().  This lets fd.c deal with freeing FDs if
 * necessary.  When done, call ClosePipeStream rather than pclose.
 *
 * This function also ensures that the popen'd program is run with default
 * SIGPIPE processing, rather than the SIG_IGN setting the backend normally
 * uses.  This ensures desirable response to, eg, closing a read pipe early.
 */
export function OpenPipeStream(command: Ptr, mode: Ptr): FILE {
  let file: FILE = null;
  let save_errno: number = 0;
  // Can we allocate another non-virtual FD?
  if (!reserveAllocatedDesc()) {
    throw ereport(21, $c, 2744, 'OpenPipeStream')(errcode(197), errmsg("exceeded maxAllocatedDescs (%d) while trying to execute command \"%s\"", maxAllocatedDescs, command));
  }
  // Close excess kernel FDs.
  ReleaseLruFiles();
  TryAgain$again: for (;;) {
    fflush(null);
    pqsignal_be(SIGPIPE, null);
    set_errno(0);
    file = popen(command, mode);
    save_errno = errno;
    pqsignal_be(SIGPIPE, intPtr(1) as any as any);
    set_errno(save_errno);
    if (file !== null) {
      const desc: AllocateDesc = AllocateDesc.at(allocatedDescs, numAllocatedDescs);
      desc.kind = AllocateDescPipe;
      desc.desc.file = file;
      desc.create_subid = GetCurrentSubTransactionId();
      numAllocatedDescs++;
      return desc.desc.file;
    }
    if (errno === EMFILE || errno === ENFILE) {
      ereport(15, $c, 2773, 'OpenPipeStream')?.(errcode(197), errmsg("out of file descriptors: %m; release and retry"));
      if (ReleaseLruFile()) {
        continue TryAgain$again;
      }
      set_errno(save_errno);
    }
    return null;
  }
}

/**
 * Free an AllocateDesc of any type.
 *
 * The argument *must* point into the allocatedDescs[] array.
 */
export function FreeDesc(desc: AllocateDesc): number {
  let result: number = 0;
  // Close the underlying object
  switch (desc.kind) {
    case AllocateDescFile:
      result = fclose(desc.desc.file);
      break;
    case AllocateDescPipe:
      result = pclose(desc.desc.file);
      break;
    case AllocateDescDir:
      result = closedir(desc.desc.dir);
      break;
    case AllocateDescRawFD:
      pgaio_closing_fd(desc.desc.fd);
      result = close(desc.desc.fd);
      break;
    default:
      throw elog(21, $c, 2811, 'FreeDesc')("AllocateDesc kind not recognized");
      result = 0; // keep compiler quiet
      break;
  }
  // Compact storage in the allocatedDescs array
  numAllocatedDescs--;
  desc.$set(AllocateDesc.at(allocatedDescs, numAllocatedDescs));
  return result;
}

/**
 * Close a file returned by AllocateFile.
 *
 * Note we do not check fclose's return value --- it is up to the caller
 * to handle close errors.
 */
export function FreeFile(file: FILE): number {
  let i: number = 0;
  // Remove file from list of allocated files, if it's present
  for (i = numAllocatedDescs; --i >= 0; ) {
    const desc: AllocateDesc = AllocateDesc.at(allocatedDescs, i);
    if (desc.kind === AllocateDescFile && desc.desc.file === file) {
      return FreeDesc(desc);
    }
  }
  // Only get here if someone passes us a file not in allocatedDescs
  elog(19, $c, 2846, 'FreeFile')?.("file passed to FreeFile was not obtained from AllocateFile");
  return fclose(file);
}

/**
 * Close a file returned by OpenTransientFile.
 *
 * Note we do not check close's return value --- it is up to the caller
 * to handle close errors.
 */
export function CloseTransientFile(fd: number): number {
  let i: number = 0;
  // Remove fd from list of allocated files, if it's present
  for (i = numAllocatedDescs; --i >= 0; ) {
    const desc: AllocateDesc = AllocateDesc.at(allocatedDescs, i);
    if (desc.kind === AllocateDescRawFD && desc.desc.fd === fd) {
      return FreeDesc(desc);
    }
  }
  // Only get here if someone passes us a file not in allocatedDescs
  elog(19, $c, 2874, 'CloseTransientFile')?.("fd passed to CloseTransientFile was not obtained from OpenTransientFile");
  pgaio_closing_fd(fd);
  return close(fd);
}

/**
 * Routines that want to use <dirent.h> (ie, DIR*) should use AllocateDir
 * rather than plain opendir().  This lets fd.c deal with freeing FDs if
 * necessary to open the directory, and with closing it after an elog.
 * When done, call FreeDir rather than closedir.
 *
 * Returns NULL, with errno set, on failure.  Note that failure detection
 * is commonly left to the following call of ReadDir or ReadDirExtended;
 * see the comments for ReadDir.
 *
 * Ideally this should be the *only* direct call of opendir() in the backend.
 */
export function AllocateDir(dirname: Ptr): DIR {
  let dir: DIR = null;
  // Can we allocate another non-virtual FD?
  if (!reserveAllocatedDesc()) {
    throw ereport(21, $c, 2903, 'AllocateDir')(errcode(197), errmsg("exceeded maxAllocatedDescs (%d) while trying to open directory \"%s\"", maxAllocatedDescs, dirname));
  }
  // Close excess kernel FDs.
  ReleaseLruFiles();
  TryAgain$again: for (;;) {
    if ((dir = opendir(dirname)) !== null) {
      const desc: AllocateDesc = AllocateDesc.at(allocatedDescs, numAllocatedDescs);
      desc.kind = AllocateDescDir;
      desc.desc.dir = dir;
      desc.create_subid = GetCurrentSubTransactionId();
      numAllocatedDescs++;
      return desc.desc.dir;
    }
    if (errno === EMFILE || errno === ENFILE) {
      const save_errno: number = errno;
      ereport(15, $c, 2927, 'AllocateDir')?.(errcode(197), errmsg("out of file descriptors: %m; release and retry"));
      set_errno(0);
      if (ReleaseLruFile()) {
        continue TryAgain$again;
      }
      set_errno(save_errno);
    }
    return null;
  }
}

/**
 * Read a directory opened with AllocateDir, ereport'ing any error.
 *
 * This is easier to use than raw readdir() since it takes care of some
 * otherwise rather tedious and error-prone manipulation of errno.  Also,
 * if you are happy with a generic error message for AllocateDir failure,
 * you can just do
 *
 *   dir = AllocateDir(path);
 *   while ((dirent = ReadDir(dir, path)) != NULL)
 *     process dirent;
 *   FreeDir(dir);
 *
 * since a NULL dir parameter is taken as indicating AllocateDir failed.
 * (Make sure errno isn't changed between AllocateDir and ReadDir if you
 * use this shortcut.)
 *
 * The pathname passed to AllocateDir must be passed to this routine too,
 * but it is only used for error reporting.
 */
export function ReadDir(dir: DIR, dirname: Ptr): dirent {
  return ReadDirExtended(dir, dirname, ERROR);
}

/**
 * Alternate version of ReadDir that allows caller to specify the elevel
 * for any error report (whether it's reporting an initial failure of
 * AllocateDir or a subsequent directory read failure).
 *
 * If elevel < ERROR, returns NULL after any error.  With the normal coding
 * pattern, this will result in falling out of the loop immediately as
 * though the directory contained no (more) entries.
 */
export function ReadDirExtended(dir: DIR, dirname: Ptr, elevel: number): dirent {
  let dent: dirent = null;
  // Give a generic message for AllocateDir failure, if caller didn't
  if (dir === null) {
    ereport(elevel, $c, 2982, 'ReadDirExtended')?.(errcode_for_file_access(), errmsg("could not open directory \"%s\": %m", dirname));
    return null;
  }
  set_errno(0);
  if ((dent = readdir(dir)) !== null) {
    return dent;
  }
  if (errno) {
    ereport(elevel, $c, 2994, 'ReadDirExtended')?.(errcode_for_file_access(), errmsg("could not read directory \"%s\": %m", dirname));
  }
  return null;
}

/**
 * Close a directory opened with AllocateDir.
 *
 * Returns closedir's return value (with errno set if it's not 0).
 * Note we do not check the return value --- it is up to the caller
 * to handle close errors if wanted.
 *
 * Does nothing if dir == NULL; we assume that directory open failure was
 * already reported if desired.
 */
export function FreeDir(dir: DIR): number {
  let i: number = 0;
  // Nothing to do if AllocateDir failed
  if (dir === null) {
    return 0;
  }
  // Remove dir from list of allocated dirs, if it's present
  for (i = numAllocatedDescs; --i >= 0; ) {
    const desc: AllocateDesc = AllocateDesc.at(allocatedDescs, i);
    if (desc.kind === AllocateDescDir && desc.desc.dir === dir) {
      return FreeDesc(desc);
    }
  }
  // Only get here if someone passes us a dir not in allocatedDescs
  elog(19, $c, 3032, 'FreeDir')?.("dir passed to FreeDir was not obtained from AllocateDir");
  return closedir(dir);
}

/** Close a pipe stream returned by OpenPipeStream. */
export function ClosePipeStream(file: FILE): number {
  let i: number = 0;
  // Remove file from list of allocated files, if it's present
  for (i = numAllocatedDescs; --i >= 0; ) {
    const desc: AllocateDesc = AllocateDesc.at(allocatedDescs, i);
    if (desc.kind === AllocateDescPipe && desc.desc.file === file) {
      return FreeDesc(desc);
    }
  }
  // Only get here if someone passes us a file not in allocatedDescs
  elog(19, $c, 3058, 'ClosePipeStream')?.("file passed to ClosePipeStream was not obtained from OpenPipeStream");
  return pclose(file);
}

/**
 * closeAllVfds
 *
 * Force all VFDs into the physically-closed state, so that the fewest
 * possible number of kernel file descriptors are in use.  There is no
 * change in the logical state of the VFDs.
 */
export function closeAllVfds(): void {
  let i: Index = 0;
  if (SizeVfdCache > 0) { // Make sure ring not corrupted
    for (i = 1; i < SizeVfdCache; i++) {
      if (!(Vfd.at(VfdCache, i).fd === -1)) {
        LruDelete(i | 0);
      }
    }
  }
}

/**
 * SetTempTablespaces
 *
 * Define a list (actually an array) of OIDs of tablespaces to use for
 * temporary files.  This list will be used until end of transaction,
 * unless this function is called again before then.  It is caller's
 * responsibility that the passed-in array has adequate lifespan (typically
 * it'd be allocated in TopTransactionContext).
 *
 * Some entries of the array may be InvalidOid, indicating that the current
 * database's default tablespace should be used.
 */
export function SetTempTablespaces(tableSpaces: Arr<Oid>, numSpaces: number): void {
  tempTableSpaces = tableSpaces;
  numTempTableSpaces = numSpaces;
  // Select a random starting point in the list.  This is to minimize
  // conflicts between backends that are most likely sharing the same list
  // of temp tablespaces.  Note that if we create multiple temp files in the
  // same transaction, we'll advance circularly through the list --- this
  // ensures that large temporary sort files are nicely spread across all
  // available tablespaces.
  if (numSpaces > 1) {
    nextTempTableSpace = Number(BigInt.asIntN(32, pg_prng_uint64_range(pg_global_prng_state, 0n, BigInt.asUintN(64, BigInt(numSpaces - 1)))));
  } else {
    nextTempTableSpace = 0;
  }
}

/**
 * TempTablespacesAreSet
 *
 * Returns true if SetTempTablespaces has been called in current transaction.
 * (This is just so that tablespaces.c doesn't need its own per-transaction
 * state.)
 */
export function TempTablespacesAreSet(): boolean {
  return numTempTableSpaces >= 0;
}

/**
 * GetTempTablespaces
 *
 * Populate an array with the OIDs of the tablespaces that should be used for
 * temporary files.  (Some entries may be InvalidOid, indicating that the
 * current database's default tablespace should be used.)  At most numSpaces
 * entries will be filled.
 * Returns the number of OIDs that were copied into the output array.
 */
export function GetTempTablespaces(tableSpaces: Arr<Oid>, numSpaces: number): number {
  let i: number = 0;
  for (i = 0; i < numTempTableSpaces && i < numSpaces; ++i) {
    tableSpaces[i] = tempTableSpaces[i];
  }
  return i;
}

/**
 * GetNextTempTableSpace
 *
 * Select the next temp tablespace to use.  A result of InvalidOid means
 * to use the current database's default tablespace.
 */
export function GetNextTempTableSpace(): Oid {
  if (numTempTableSpaces > 0) {
    // Advance nextTempTableSpace counter with wraparound
    if (++nextTempTableSpace >= numTempTableSpaces) {
      nextTempTableSpace = 0;
    }
    return tempTableSpaces[nextTempTableSpace];
  }
  return InvalidOid;
}

/**
 * AtEOSubXact_Files
 *
 * Take care of subtransaction commit/abort.  At abort, we close AllocateDescs
 * that the subtransaction may have opened.  At commit, we reassign them to
 * the parent subtransaction.  (Temporary files are tracked by ResourceOwners
 * instead.)
 */
export function AtEOSubXact_Files(isCommit: boolean, mySubid: SubTransactionId, parentSubid: SubTransactionId): void {
  let i: Index = 0;
  for (i = 0; i < numAllocatedDescs >>> 0; i++) {
    if (AllocateDesc.at(allocatedDescs, i).create_subid === mySubid) {
      if (isCommit) {
        AllocateDesc.at(allocatedDescs, i).create_subid = parentSubid;
      } else {
        // have to recheck the item after FreeDesc (ugly)
        FreeDesc(AllocateDesc.at(allocatedDescs, i--));
      }
    }
  }
}

/**
 * AtEOXact_Files
 *
 * This routine is called during transaction commit or abort.  All still-open
 * per-transaction temporary file VFDs are closed, which also causes the
 * underlying files to be deleted (although they should've been closed already
 * by the ResourceOwner cleanup). Furthermore, all "allocated" stdio files are
 * closed. We also forget any transaction-local temp tablespace list.
 *
 * The isCommit flag is used only to decide whether to emit warnings about
 * unclosed files.
 */
export function AtEOXact_Files(isCommit: boolean): void {
  CleanupTempFiles(isCommit, false);
  tempTableSpaces = null;
  numTempTableSpaces = -1;
}

/**
 * BeforeShmemExit_Files
 *
 * before_shmem_exit hook to clean up temp files during backend shutdown.
 * Here, we want to clean up *all* temp files including interXact ones.
 */
export function BeforeShmemExit_Files(code: number, arg: Datum): void {
  CleanupTempFiles(false, true);
  // prevent further temp files from being created
}

/**
 * Close temporary files and delete their underlying files.
 *
 * isCommit: if true, this is normal transaction commit, and we don't
 * expect any remaining files; warn if there are some.
 *
 * isProcExit: if true, this is being called as the backend process is
 * exiting. If that's the case, we should remove all temporary files; if
 * that's not the case, we are being called for transaction commit/abort
 * and should only remove transaction-local temp files.  In either case,
 * also clean up "allocated" stdio files, dirs and fds.
 */
export function CleanupTempFiles(isCommit: boolean, isProcExit: boolean): void {
  let i: Index = 0;
  // Careful here: at proc_exit we need extra cleanup, not just
  // xact_temporary files.
  if (isProcExit || have_xact_temporary_files) { // Make sure ring not corrupted
    for (i = 1; i < SizeVfdCache; i++) {
      const fdstate: number = Vfd.at(VfdCache, i).fdstate;
      if (((fdstate & FD_DELETE_AT_CLOSE) !== 0 || (fdstate & FD_CLOSE_AT_EOXACT) !== 0) && Vfd.at(VfdCache, i).fileName !== null) {
        // If we're in the process of exiting a backend process, close
        // all temporary files. Otherwise, only close temporary files
        // local to the current transaction. They should be closed by
        // the ResourceOwner mechanism already, so this is just a
        // debugging cross-check.
        if (isProcExit) {
          FileClose(i | 0);
        } else if (fdstate & FD_CLOSE_AT_EOXACT) {
          elog(19, $c, 3283, 'CleanupTempFiles')?.("temporary file %s not closed at end-of-transaction", Vfd.at(VfdCache, i).fileName);
          FileClose(i | 0);
        }
      }
    }
    have_xact_temporary_files = false;
  }
  // Complain if any allocated files remain open at commit.
  if (isCommit && numAllocatedDescs > 0) {
    elog(19, $c, 3296, 'CleanupTempFiles')?.("%d temporary files and directories not closed at end-of-transaction", numAllocatedDescs);
  }
  // Clean up "allocated" stdio files, dirs and fds.
  while (numAllocatedDescs > 0) {
    FreeDesc(allocatedDescs);
  }
}

/**
 * Remove temporary and temporary relation files left over from a prior
 * postmaster session
 *
 * This should be called during postmaster startup.  It will forcibly
 * remove any leftover files created by OpenTemporaryFile and any leftover
 * temporary relation files created by mdcreate.
 *
 * During post-backend-crash restart cycle, this routine is called when
 * remove_temp_files_after_crash GUC is enabled. Multiple crashes while
 * queries are using temp files could result in useless storage usage that can
 * only be reclaimed by a service restart. The argument against enabling it is
 * that someone might want to examine the temporary files for debugging
 * purposes. This does however mean that OpenTemporaryFile had better allow for
 * collision with an existing temp file name.
 *
 * NOTE: this function and its subroutines generally report syscall failures
 * with ereport(LOG) and keep going.  Removing temp files is not so critical
 * that we should fail to start the database when we can't do it.
 */
export function RemovePgTempFiles(): void {
  let spc_dir: DIR = null;
  let spc_de: dirent = null;
  const temp_path = newBytes(1060);
  // First process temp files in pg_default ($PGDATA/base)
  pg_snprintf(temp_path, 1060, "base/%s", "pgsql_tmp");
  RemovePgTempFilesInDir(temp_path, true, false);
  RemovePgTempRelationFiles($("base"));
  // Cycle through temp directories for all non-default tablespaces.
  spc_dir = AllocateDir($("pg_tblspc"));
  while ((spc_de = ReadDirExtended(spc_dir, $("pg_tblspc"), LOG)) !== null) {
    if (strcmp(spc_de.d_name, $(".")) === 0 || strcmp(spc_de.d_name, $("..")) === 0) {
      continue;
    }
    pg_snprintf(temp_path, 1060, "%s/%s/%s/%s", "pg_tblspc", spc_de.d_name, "PG_19_202610061", "pgsql_tmp");
    RemovePgTempFilesInDir(temp_path, true, false);
    pg_snprintf(temp_path, 1060, "%s/%s/%s", "pg_tblspc", spc_de.d_name, "PG_19_202610061");
    RemovePgTempRelationFiles(temp_path);
  }
  FreeDir(spc_dir);
  // In EXEC_BACKEND case there is a pgsql_tmp directory at the top level of
  // DataDir as well.  However, that is *not* cleaned here because doing so
  // would create a race condition.  It's done separately, earlier in
  // postmaster startup.
}

/**
 * Process one pgsql_tmp directory for RemovePgTempFiles.
 *
 * If missing_ok is true, it's all right for the named directory to not exist.
 * Any other problem results in a LOG message.  (missing_ok should be true at
 * the top level, since pgsql_tmp directories are not created until needed.)
 *
 * At the top level, this should be called with unlink_all = false, so that
 * only files matching the temporary name prefix will be unlinked.  When
 * recursing it will be called with unlink_all = true to unlink everything
 * under a top-level temporary directory.
 *
 * (These two flags could be replaced by one, but it seems clearer to keep
 * them separate.)
 */
export function RemovePgTempFilesInDir(tmpdirname: Ptr, missing_ok: boolean, unlink_all: boolean): void {
  let temp_dir: DIR = null;
  let temp_de: dirent = null;
  temp_dir = AllocateDir(tmpdirname);
  if (temp_dir === null && errno === ENOENT && missing_ok) {
    return;
  }
  const rm_path = newBytes(2048);
  while ((temp_de = ReadDirExtended(temp_dir, tmpdirname, LOG)) !== null) {
    if (strcmp(temp_de.d_name, $(".")) === 0 || strcmp(temp_de.d_name, $("..")) === 0) {
      continue;
    }
    pg_snprintf(rm_path, 2048, "%s/%s", tmpdirname, temp_de.d_name);
    if (unlink_all || strncmp(temp_de.d_name, $("pgsql_tmp"), strlen($("pgsql_tmp"))) === 0) {
      const type: PGFileType = get_dirent_type(rm_path, temp_de, false, LOG);
      if (type === PGFILETYPE_ERROR) {
        continue;
      } else if (type === PGFILETYPE_DIR) {
        // recursively remove contents, then directory itself
        RemovePgTempFilesInDir(rm_path, false, true);
        if (rmdir(rm_path) < 0) {
          ereport(15, $c, 3421, 'RemovePgTempFilesInDir')?.(errcode_for_file_access(), errmsg("could not remove directory \"%s\": %m", rm_path));
        }
      } else {
        if (unlink(rm_path) < 0) {
          ereport(15, $c, 3429, 'RemovePgTempFilesInDir')?.(errcode_for_file_access(), errmsg("could not remove file \"%s\": %m", rm_path));
        }
      }
    } else {
      ereport(15, $c, 3436, 'RemovePgTempFilesInDir')?.(errmsg("unexpected file found in temporary-files directory: \"%s\"", rm_path));
    }
  }
  FreeDir(temp_dir);
}

/** Process one tablespace directory, look for per-DB subdirectories */
export function RemovePgTempRelationFiles(tsdirname: Ptr): void {
  let ts_dir: DIR = null;
  let de: dirent = null;
  ts_dir = AllocateDir(tsdirname);
  const dbspace_path = newBytes(2048);
  while ((de = ReadDirExtended(ts_dir, tsdirname, LOG)) !== null) {
    // We're only interested in the per-database directories, which have
    // numeric names.  Note that this code will also (properly) ignore "."
    // and "..".
    if (strspn(de.d_name, $("0123456789")) !== strlen(de.d_name)) {
      continue;
    }
    pg_snprintf(dbspace_path, 2048, "%s/%s", tsdirname, de.d_name);
    RemovePgTempRelationFilesInDbspace(dbspace_path);
  }
  FreeDir(ts_dir);
}

/** Process one per-dbspace directory for RemovePgTempRelationFiles */
export function RemovePgTempRelationFilesInDbspace(dbspacedirname: Ptr): void {
  let dbspace_dir: DIR = null;
  let de: dirent = null;
  dbspace_dir = AllocateDir(dbspacedirname);
  const rm_path = newBytes(2048);
  while ((de = ReadDirExtended(dbspace_dir, dbspacedirname, LOG)) !== null) {
    if (!looks_like_temp_rel_name(de.d_name)) {
      continue;
    }
    pg_snprintf(rm_path, 2048, "%s/%s", dbspacedirname, de.d_name);
    if (unlink(rm_path) < 0) {
      ereport(15, $c, 3491, 'RemovePgTempRelationFilesInDbspace')?.(errcode_for_file_access(), errmsg("could not remove file \"%s\": %m", rm_path));
    }
  }
  FreeDir(dbspace_dir);
}

/** t<digits>_<digits>, or t<digits>_<digits>_<forkname> */
export function looks_like_temp_rel_name(name: Ptr): boolean {
  let pos: number = 0;
  let savepos: number = 0;
  // Must start with "t".
  if (name.$m.i8[name.$o] !== 116 /* 't' */) {
    return false;
  }
  // Followed by a non-empty string of digits and then an underscore.
  for (pos = 1; __ctype_b_loc()[0][name.$m.i8[name.$o + pos] & 0xff] & _ISdigit; ++pos) {
  }
  if (pos === 1 || name.$m.i8[name.$o + pos] !== 95 /* '_' */) {
    return false;
  }
  // Followed by another nonempty string of digits.
  for (savepos = ++pos; __ctype_b_loc()[0][name.$m.i8[name.$o + pos] & 0xff] & _ISdigit; ++pos) {
  }
  if (savepos === pos) {
    return false;
  }
  // We might have _forkname or .segment or both.
  if (name.$m.i8[name.$o + pos] === 95 /* '_' */) {
    const forkchar: number = forkname_chars(name.$add(pos + 1), null);
    if (forkchar <= 0) {
      return false;
    }
    pos += forkchar + 1;
  }
  if (name.$m.i8[name.$o + pos] === 46 /* '.' */) {
    let segchar: number = 0;
    for (segchar = 1; __ctype_b_loc()[0][name.$m.i8[name.$o + (pos + segchar)] & 0xff] & _ISdigit; ++segchar) {
    }
    if (segchar <= 1) {
      return false;
    }
    pos += segchar;
  }
  // Now we should be at the end.
  if (name.$m.i8[name.$o + pos] !== 0 /* \x0 */) {
    return false;
  }
  return true;
}

/**
 * Issue fsync recursively on PGDATA and all its contents, or issue syncfs for
 * all potential filesystem, depending on recovery_init_sync_method setting.
 *
 * We fsync regular files and directories wherever they are, but we
 * follow symlinks only for pg_wal and immediately under pg_tblspc.
 * Other symlinks are presumed to point at files we're not responsible
 * for fsyncing, and might not have privileges to write at all.
 *
 * Errors are logged but not considered fatal; that's because this is used
 * only during database startup, to deal with the possibility that there are
 * issued-but-unsynced writes pending against the data directory.  We want to
 * ensure that such writes reach disk before anything that's done in the new
 * run.  However, aborting on error would result in failure to start for
 * harmless cases such as read-only files in the data directory, and that's
 * not good either.
 *
 * Note that if we previously crashed due to a PANIC on fsync(), we'll be
 * rewriting all changes again during recovery.
 *
 * Note we assume we're chdir'd into PGDATA to begin with.
 */
export function SyncDataDirectory(): void {
  let xlog_is_symlink: boolean = false;
  // We can skip this whole thing if fsync is disabled.
  if (!enableFsync) {
    return;
  }
  // If pg_wal is a symlink, we'll need to recurse into it separately,
  // because the first walkdir below will ignore it.
  xlog_is_symlink = false;
  {
    const st = new stat_();
    if (lstat($("pg_wal"), st) < 0) {
      ereport(15, $c, 3615, 'SyncDataDirectory')?.(errcode_for_file_access(), errmsg("could not stat file \"%s\": %m", "pg_wal"));
    } else if ((st.st_mode & 61440) === 40960) {
      xlog_is_symlink = true;
    }
  }
  // !HAVE_SYNCFS
  // Prepare to report progress of the pre-fsync phase.
  begin_startup_progress_phase();
  // If possible, hint to the kernel that we're soon going to fsync the data
  // directory and its contents.  Errors in this step are even less
  // interesting than normal, so log them only at DEBUG1.
  walkdir($("."), pre_sync_fname, false, DEBUG1);
  if (xlog_is_symlink) {
    walkdir($("pg_wal"), pre_sync_fname, false, DEBUG1);
  }
  walkdir($("pg_tblspc"), pre_sync_fname, true, DEBUG1);
  // Prepare to report progress syncing the data directory via fsync.
  begin_startup_progress_phase();
  // Now we do the fsync()s in the same order.
  //
  // The main call ignores symlinks, so in addition to specially processing
  // pg_wal if it's a symlink, pg_tblspc has to be visited separately with
  // process_symlinks = true.  Note that if there are any plain directories
  // in pg_tblspc, they'll get fsync'd twice.  That's not an expected case
  // so we don't worry about optimizing it.
  walkdir($("."), datadir_fsync_fname, false, LOG);
  if (xlog_is_symlink) {
    walkdir($("pg_wal"), datadir_fsync_fname, false, LOG);
  }
  walkdir($("pg_tblspc"), datadir_fsync_fname, true, LOG);
}

/**
 * walkdir: recursively walk a directory, applying the action to each
 * regular file and directory (including the named directory itself).
 *
 * If process_symlinks is true, the action and recursion are also applied
 * to regular files and directories that are pointed to by symlinks in the
 * given directory; otherwise symlinks are ignored.  Symlinks are always
 * ignored in subdirectories, ie we intentionally don't pass down the
 * process_symlinks flag to recursive calls.
 *
 * Errors are reported at level elevel, which might be ERROR or less.
 *
 * See also walkdir in file_utils.c, which is a frontend version of this
 * logic.
 */
export function walkdir(path: Ptr, action: (a0: Ptr, a1: boolean, a2: number) => void, process_symlinks: boolean, elevel: number): void {
  let dir: DIR = null;
  let de: dirent = null;
  dir = AllocateDir(path);
  while ((de = ReadDirExtended(dir, path, elevel)) !== null) {
    CHECK_FOR_INTERRUPTS();
    if (strcmp(de.d_name, $(".")) === 0 || strcmp(de.d_name, $("..")) === 0) {
      continue;
    }
    const subpath = newBytes(2048);
    pg_snprintf(subpath, 2048, "%s/%s", path, de.d_name);
    switch (get_dirent_type(subpath, de, process_symlinks, elevel)) {
      case PGFILETYPE_REG:
        action(subpath, false, elevel);
        break;
      case PGFILETYPE_DIR:
        walkdir(subpath, action, false, elevel);
        break;
      default:
        // Errors are already reported directly by get_dirent_type(),
        // and any remaining symlinks and unknown file types are
        // ignored.
        break;
    }
  }
  FreeDir(dir); // we ignore any error here
  // It's important to fsync the destination directory itself as individual
  // file fsyncs don't guarantee that the directory entry for the file is
  // synced.  However, skip this if AllocateDir failed; the action function
  // might not be robust against that.
  if (dir) {
    action(path, true, elevel);
  }
}

/**
 * Hint to the OS that it should get ready to fsync() this file.
 *
 * Ignores errors trying to open unreadable files, and logs other errors at a
 * caller-specified level.
 */
export function pre_sync_fname(fname: Ptr, isdir: boolean, elevel: number): void {
  let fd: number = 0;
  // Don't try to flush directories, it'll likely just fail
  if (isdir) {
    return;
  }
  {
    const secs = [0];
    const usecs = [0];
    if (has_startup_progress_timeout_expired(secs, usecs)) {
      ereport(15, $c, 3782, 'pre_sync_fname')?.(errmsg("syncing data directory (pre-fsync), elapsed time: %ld.%02d s, current path: %s", secs[0], Math.trunc(usecs[0] / 10000), fname));
    }
  }
  fd = OpenTransientFile(fname, O_RDONLY | PG_BINARY);
  if (fd < 0) {
    if (errno === EACCES) {
      return;
    }
    ereport(elevel, $c, 3791, 'pre_sync_fname')?.(errcode_for_file_access(), errmsg("could not open file \"%s\": %m", fname));
    return;
  }
  // pg_flush_data() ignores errors, which is ok because this is only a
  // hint.
  pg_flush_data(fd, 0, 0);
  if (CloseTransientFile(fd) !== 0) {
    ereport(elevel, $c, 3804, 'pre_sync_fname')?.(errcode_for_file_access(), errmsg("could not close file \"%s\": %m", fname));
  }
}

/** PG_FLUSH_DATA_WORKS */
export function datadir_fsync_fname(fname: Ptr, isdir: boolean, elevel: number): void {
  {
    const secs = [0];
    const usecs = [0];
    if (has_startup_progress_timeout_expired(secs, usecs)) {
      ereport(15, $c, 3814, 'datadir_fsync_fname')?.(errmsg("syncing data directory (fsync), elapsed time: %ld.%02d s, current path: %s", secs[0], Math.trunc(usecs[0] / 10000), fname));
    }
  }
  // We want to silently ignoring errors about unreadable files.  Pass that
  // desire on to fsync_fname_ext().
  fsync_fname_ext(fname, isdir, true, elevel);
}

export function unlink_if_exists_fname(fname: Ptr, isdir: boolean, elevel: number): void {
  if (isdir) {
    if (rmdir(fname) !== 0 && errno !== ENOENT) {
      ereport(elevel, $c, 3830, 'unlink_if_exists_fname')?.(errcode_for_file_access(), errmsg("could not remove directory \"%s\": %m", fname));
    }
  } else {
    // Use PathNameDeleteTemporaryFile to report filesize
    PathNameDeleteTemporaryFile(fname, false);
  }
}

/**
 * fsync_fname_ext -- Try to fsync a file or directory
 *
 * If ignore_perm is true, ignore errors upon trying to open unreadable
 * files. Logs other errors at a caller-specified level.
 *
 * Returns 0 if the operation succeeded, -1 otherwise.
 */
export function fsync_fname_ext(fname: Ptr, isdir: boolean, ignore_perm: boolean, elevel: number): number {
  let fd: number = 0;
  let flags: number = 0;
  let returncode: number = 0;
  // Some OSs require directories to be opened read-only whereas other
  // systems don't allow us to fsync files opened read-only; so we need both
  // cases here.  Using O_RDWR will cause us to fail to fsync files that are
  // not writable by our userid, but we assume that's OK.
  flags = PG_BINARY;
  if (!isdir) {
    flags |= O_RDWR;
  } else {
    flags |= O_RDONLY;
  }
  fd = OpenTransientFile(fname, flags);
  // Some OSs don't allow us to open directories at all (Windows returns
  // EACCES), just ignore the error in that case.  If desired also silently
  // ignoring errors about unreadable files. Log others.
  if (fd < 0 && isdir && (errno === EISDIR || errno === EACCES)) {
    return 0;
  } else if (fd < 0 && ignore_perm && errno === EACCES) {
    return 0;
  } else if (fd < 0) {
    ereport(elevel, $c, 3881, 'fsync_fname_ext')?.(errcode_for_file_access(), errmsg("could not open file \"%s\": %m", fname));
    return -1;
  }
  returncode = pg_fsync(fd);
  // Some OSes don't allow us to fsync directories at all, so we can ignore
  // those errors. Anything else needs to be logged.
  if (returncode !== 0 && !(isdir && (errno === EBADF || errno === EINVAL))) {
    let save_errno: number = 0;
    // close file upon error, might not be in transaction context
    save_errno = errno;
    CloseTransientFile(fd);
    set_errno(save_errno);
    ereport(elevel, $c, 3902, 'fsync_fname_ext')?.(errcode_for_file_access(), errmsg("could not fsync file \"%s\": %m", fname));
    return -1;
  }
  if (CloseTransientFile(fd) !== 0) {
    ereport(elevel, $c, 3910, 'fsync_fname_ext')?.(errcode_for_file_access(), errmsg("could not close file \"%s\": %m", fname));
    return -1;
  }
  return 0;
}

/**
 * fsync_parent_path -- fsync the parent path of a file or directory
 *
 * This is aimed at making file operations persistent on disk in case of
 * an OS crash or power failure.
 */
export function fsync_parent_path(fname: Ptr, elevel: number): number {
  const parentpath = newBytes(1024);
  strlcpy(parentpath, fname, MAXPGPATH);
  get_parent_directory(parentpath);
  // get_parent_directory() returns an empty string if the input argument is
  // just a file name (see comments in path.c), so handle that as being the
  // current directory.
  if (strlen(parentpath) === 0) {
    strlcpy(parentpath, $("."), MAXPGPATH);
  }
  if (fsync_fname_ext(parentpath, true, false, elevel) !== 0) {
    return -1;
  }
  return 0;
}

/**
 * Create a PostgreSQL data sub-directory
 *
 * The data directory itself, and most of its sub-directories, are created at
 * initdb time, but we do have some occasions when we create directories in
 * the backend (CREATE TABLESPACE, for example).  In those cases, we want to
 * make sure that those directories are created consistently.  Today, that means
 * making sure that the created directory has the correct permissions, which is
 * what pg_dir_create_mode tracks for us.
 *
 * Note that we also set the umask() based on what we understand the correct
 * permissions to be (see file_perm.c).
 *
 * For permissions other than the default, mkdir() can be used directly, but
 * be sure to consider carefully such cases -- a sub-directory with incorrect
 * permissions in a PostgreSQL data directory could cause backups and other
 * processes to fail.
 */
export function MakePGDirectory(directoryName: Ptr): number {
  return mkdir(directoryName, pg_dir_create_mode >>> 0);
}

/**
 * Return the passed-in error level, or PANIC if data_sync_retry is off.
 *
 * Failure to fsync any data file is cause for immediate panic, unless
 * data_sync_retry is enabled.  Data may have been written to the operating
 * system and removed from our buffer pool already, and if we are running on
 * an operating system that forgets dirty data on write-back failure, there
 * may be only one copy of the data remaining: in the WAL.  A later attempt to
 * fsync again might falsely report success.  Therefore we must not allow any
 * further checkpoints to be attempted.  data_sync_retry can in theory be
 * enabled on systems known not to drop dirty buffered data on write-back
 * failure (with the likely outcome that checkpoints will continue to fail
 * until the underlying problem is fixed).
 *
 * Any code that reports a failure from fsync() or related functions should
 * filter the error level with this function.
 */
export function data_sync_elevel(elevel: number): number {
  return data_sync_retry ? elevel : PANIC;
}

export function check_debug_io_direct(newval: Arr<Ptr>, extra: Arr<any>, source: GucSource): boolean {
  let result: boolean = true;
  let flags: number = 0;
  if (strcmp(newval[0], $("")) !== 0) {
    pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("\"%s\" is not supported on this platform.", "debug_io_direct"));
    result = false;
  }
  flags = 0;
  if (!result) {
    return result;
  }
  // Save the flags in *extra, for use by assign_debug_io_direct
  extra[0] = guc_malloc(LOG, 4);
  if (extra[0] === null) {
    return false;
  }
  asArr(extra[0], "i32")[0] = flags;
  return result;
}

export function assign_debug_io_direct(newval: Ptr, extra: any): void {
  const flags: Arr<number> = asArr(extra, "i32");
  io_direct_flags = flags[0];
}

/** ResourceOwner callbacks */
export function ResOwnerReleaseFile(res: Datum): void {
  const file: File = DatumGetInt32(res);
  let vfdP: Vfd = null;
  vfdP = Vfd.at(VfdCache, file);
  vfdP.resowner = null;
  FileClose(file);
}

export function ResOwnerPrintFile(res: Datum): Ptr {
  return psprintf("File %d", DatumGetInt32(res));
}

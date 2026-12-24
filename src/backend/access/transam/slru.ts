// slru.c
//   Simple LRU buffering for wrap-around-able permanent metadata
//
// This module is used to maintain various pieces of transaction status
// indexed by TransactionId (such as commit status, parent transaction ID,
// commit timestamp), as well as storage for multixacts, serializable
// isolation locks and NOTIFY traffic.  Extensions can define their own
// SLRUs, too.
//
// Under ordinary circumstances we expect that write traffic will occur
// mostly to the latest page (and to the just-prior page, soon after a
// page transition).  Read traffic will probably touch a larger span of
// pages, but a relatively small number of buffers should be sufficient.
//
// We use a simple least-recently-used scheme to manage a pool of shared
// page buffers, split in banks by the lowest bits of the page number, and
// the management algorithm only processes the bank to which the desired
// page belongs, so a linear search is sufficient; there's no need for a
// hashtable or anything fancy.  The algorithm is straight LRU except that
// we will never swap out the latest page (since we know it's going to be
// hit again eventually).
//
// We use per-bank control LWLocks to protect the shared data structures,
// plus per-buffer LWLocks that synchronize I/O for each buffer.  The
// bank's control lock must be held to examine or modify any of the bank's
// shared state.  A process that is reading in or writing out a page
// buffer does not hold the control lock, only the per-buffer lock for the
// buffer it is working on.  One exception is latest_page_number, which is
// read and written using atomic ops.
//
// "Holding the bank control lock" means exclusive lock in all cases
// except for SimpleLruReadPage_ReadOnly(); see comments for
// SlruRecentlyUsed() for the implications of that.
//
// When initiating I/O on a buffer, we acquire the per-buffer lock exclusively
// before releasing the control lock.  The per-buffer lock is released after
// completing the I/O, re-acquiring the control lock, and updating the shared
// state.  (Deadlock is not possible here, because we never try to initiate
// I/O when someone else is already doing I/O on the same buffer.)
// To wait for I/O to complete, release the control lock, acquire the
// per-buffer lock in shared mode, immediately release the per-buffer lock,
// reacquire the control lock, and then recheck state (since arbitrary things
// could have happened while we didn't have the lock).
//
// As with the regular buffer manager, it is possible for another process
// to re-dirty a page that is currently being written out.  This is handled
// by re-setting the page's page_dirty flag.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// src/backend/access/transam/slru.c
import { CheckpointStats, XLogFlush } from './xlog.ts';
import { InRecovery } from './xlogutils.ts';
import { AllocateDir, CloseTransientFile, FreeDir, OpenTransientFile, ReadDir, data_sync_elevel, fsync_fname, pg_fsync } from '../../storage/file/fd.ts';
import { ShmemRequestInternal } from '../../storage/ipc/shmem.ts';
import { LWLockAcquire, LWLockConditionalAcquire, LWLockInitialize, LWLockNewTrancheId, LWLockRelease } from '../../storage/lmgr/lwlock.ts';
import { RegisterSyncRequest } from '../../storage/sync/sync.ts';
import { PendingCheckpointerStats } from '../../utils/activity/pgstat_checkpointer.ts';
import { pgstat_count_slru_blocks_exists, pgstat_count_slru_blocks_hit, pgstat_count_slru_blocks_read, pgstat_count_slru_blocks_written, pgstat_count_slru_blocks_zeroed, pgstat_count_slru_flush, pgstat_count_slru_truncate, pgstat_get_slru_index } from '../../utils/activity/pgstat_slru.ts';
import { errcode_for_file_access, errmsg, errmsg_internal, format_elog_string, pre_format_elog_string } from '../../utils/error/elog.ts';
import { CritSectionCount, NBuffers, set_CritSectionCount } from '../../utils/init/globals.ts';
import { set_GUC_check_errdetail_string } from '../../utils/misc/guc.ts';
import { TopMemoryContext } from '../../utils/mmgr/mcxt.ts';
import { SLRU_PAGE_EMPTY, SLRU_PAGE_READ_IN_PROGRESS, SLRU_PAGE_VALID, SLRU_PAGE_WRITE_IN_PROGRESS, SlruOpts, SlruSharedData } from '../../../include/access/slru.ts';
import { SimpleLruGetBankLock } from '../../../include/access/slru.inline.ts';
import { PG_BINARY } from '../../../include/c.ts';
import { BLCKSZ } from '../../../include/pg_config.ts';
import { MAXPGPATH, SLRU_PAGES_PER_SEGMENT } from '../../../include/pg_config_manual.ts';
import { LWLockPadded, LW_EXCLUSIVE, LW_SHARED } from '../../../include/storage/lwlock.ts';
import { SHMEM_KIND_SLRU } from '../../../include/storage/shmem_internal.ts';
import { FileTag, SYNC_FORGET_REQUEST, SYNC_HANDLER_NONE, SYNC_REQUEST } from '../../../include/storage/sync.ts';
import { ENOENT, ENOSPC, O_CREAT, O_RDONLY, O_RDWR, SEEK_END } from '../../../include/system.ts';
import { pgstat_report_wait_end, pgstat_report_wait_start } from '../../../include/utils/wait_event.inline.ts';
import { WAIT_EVENT_SLRU_FLUSH_SYNC, WAIT_EVENT_SLRU_READ, WAIT_EVENT_SLRU_SYNC, WAIT_EVENT_SLRU_WRITE } from '../../../include/utils/wait_event_types.ts';
import { pg_atomic_init_u64, pg_atomic_read_u64, pg_atomic_write_u64 } from '../../../runtime/atomics.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, alignDown, arrAt, asArr, elemAt, fillAs, memOf, memset, newBytes, numbers, offOf, ptrTo, scalarBox, setArr, sizeof, subArr, toInt16, typed, zeroArr } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { lseek, pread, pwrite, unlink } from '../../../runtime/io.ts';
import { errno, set_errno, strlen, strspn, strtol, strtoll } from '../../../runtime/libc.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import type { SlruDesc, SlruScanCallback } from '../../../include/access/slru.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { LWLock } from '../../../include/storage/lwlock.ts';
import type { ShmemStructOpts } from '../../../include/storage/shmem.ts';
import type { DIR, dirent } from '../../../include/system.ts';

export const SLRU_BANK_SIZE = 16;
export const MAX_WRITEALL_BUFFERS = 16;

/** Saved info for SlruReportIOError */

export const SLRU_OPEN_FAILED: number = 0;
export const SLRU_SEEK_FAILED: number = 1;
export const SLRU_READ_FAILED: number = 2;
export const SLRU_WRITE_FAILED: number = 3;
export const SLRU_FSYNC_FAILED: number = 4;
export const SLRU_CLOSE_FAILED: number = 5;

export type SlruErrorCause = number;

export class SlruWriteAllData extends Struct {
  /** # files actually open */
  num_files: number = 0;
  /** their FD's */
  fd: Arr<number> = new Int32Array(16);
  /** their log seg#s */
  segno: Arr<bigint> = numbers(BigInt64Array, 16);
  $copy(s: any): void { this.num_files = s.num_files; setArr(this.fd, s.fd, 16); setArr(this.segno, s.segno, 16); }
  $clear(): void { this.num_files = 0; zeroArr(this.fd, "i32", 16, null); zeroArr(this.segno, "i64", 16, null); }
  static at(p: SlruWriteAllData, i: number): SlruWriteAllData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 200;
  static $layout: Layout = [["num_files", 0, "i32", 0], ["fd", 4, "i32[]", 16], ["segno", 72, "i64[]", 16]];
}

/** For error reports. */
const $c = 'slru.c';

/**
 * Converts segment number to the filename of the segment.
 *
 * "path" should point to a buffer at least MAXPGPATH characters long.
 *
 * If ctl->long_segment_names is true, segno can be in the range [0, 2^60-1].
 * The resulting file name is made of 15 characters, e.g. dir/123456789ABCDEF.
 *
 * If ctl->long_segment_names is false, segno can be in the range [0, 2^24-1].
 * The resulting file name is made of 4 to 6 characters, as of:
 *
 *  dir/1234   for [0, 2^16-1]
 *  dir/12345  for [2^16, 2^20-1]
 *  dir/123456 for [2^20, 2^24-1]
 */
export function SlruFileName(ctl: SlruDesc, path: Ptr, segno: bigint): number {
  if (ctl.long_segment_names) {
    // We could use 16 characters here but the disadvantage would be that
    // the SLRU segments will be hard to distinguish from WAL segments.
    //
    // For this reason we use 15 characters. It is enough but also means
    // that in the future we can't decrease SLRU_PAGES_PER_SEGMENT easily.
    return pg_snprintf(path, MAXPGPATH, "%s/%015lX", ctl.Dir, segno);
  } else {
    // Despite the fact that %04X format string is used up to 24 bit
    // integers are allowed. See SlruCorrectSegmentFilenameLength()
    return pg_snprintf(path, MAXPGPATH, "%s/%04X", ctl.Dir, Number(BigInt.asUintN(32, segno)));
  }
}

// During SimpleLruWriteAll(), we will usually not need to write more than one
// or two physical files, but we may need to write several pages per file.  We
// can consolidate the I/O requests by leaving files open until control returns
// to SimpleLruWriteAll().  This data structure remembers which files are open.
// # files actually open
// their FD's
// their log seg#s
// Bank size for the slot array.  Pages are assigned a bank according to their
// page number, with each bank being this size.  We want a power of 2 so that
// we can determine the bank number for a page with just bit shifting; we also
// want to keep the bank size small so that LRU victim search is fast.  16
// buffers per bank seems a good number.
// Macro to get the bank number to which the slot belongs.
// Populate a file tag describing a segment file.  We only use the segment
// number, since we can derive everything else we need by having separate
// sync handler functions for clog, multixact etc.
// Saved info for SlruReportIOError
export let slru_errcause: number = 0;
export function set_slru_errcause(v: number): number { return (slru_errcause = v); }

export let slru_errno: number = 0;
export function set_slru_errno(v: number): number { return (slru_errno = v); }

/** Initialization of shared memory */
export function SimpleLruShmemSize(nslots: number, nlsns: number): number {
  const nbanks: number = Math.trunc(nslots / SLRU_BANK_SIZE);
  let sz: number = 0;
  // we assume nslots isn't so large as to risk overflow
  sz = 104;
  sz += alignDown(nslots * 8 + 7, 8); // page_buffer[]
  sz += alignDown(nslots * 4 + 7, 8); // page_status[]
  sz += alignDown(nslots * 1 + 7, 8); // page_dirty[]
  sz += alignDown(nslots * 8 + 7, 8); // page_number[]
  sz += alignDown(nslots * 4 + 7, 8); // page_lru_count[]
  sz += alignDown(nslots * LWLockPadded.$size + 7, 8); // buffer_locks[]
  sz += alignDown(nbanks * LWLockPadded.$size + 7, 8); // bank_locks[]
  sz += alignDown(nbanks * 4 + 7, 8); // bank_cur_lru_count[]
  if (nlsns > 0) {
    sz += alignDown(nslots * nlsns * 8 + 7, 8); // group_lsn[]
  }
  return alignDown(sz + 31, 32) + BLCKSZ * nslots;
}

/**
 * Determine a number of SLRU buffers to use.
 *
 * We simply divide shared_buffers by the divisor given and cap
 * that at the maximum given; but always at least SLRU_BANK_SIZE.
 * Round down to the nearest multiple of SLRU_BANK_SIZE.
 */
export function SimpleLruAutotuneBuffers(divisor: number, max: number): number {
  return max - max % 16 < (16 > Math.trunc(NBuffers / divisor) - Math.trunc(NBuffers / divisor) % 16 ? 16 : Math.trunc(NBuffers / divisor) - Math.trunc(NBuffers / divisor) % 16) ? max - max % 16 : 16 > Math.trunc(NBuffers / divisor) - Math.trunc(NBuffers / divisor) % 16 ? 16 : Math.trunc(NBuffers / divisor) - Math.trunc(NBuffers / divisor) % 16;
}

/** Register a simple LRU cache in shared memory. */
export function SimpleLruRequestWithOpts(options: SlruOpts): void {
  let options_copy: SlruOpts = null;
  options_copy = new SlruOpts();
  options_copy.$set(options);
  options_copy.name = options.name_;
  options_copy.size = SimpleLruShmemSize(options_copy.nslots, options_copy.nlsns);
  ShmemRequestInternal(options_copy, SHMEM_KIND_SLRU);
}

/** Initialize locks and shared memory area */
export function shmem_slru_init(location: any, base_options: ShmemStructOpts): void {
  const options: SlruOpts = base_options as any as SlruOpts;
  const desc: SlruDesc = options.desc;
  let shared: SlruSharedData = null;
  const nslots: number = options.nslots;
  const nbanks: number = Math.trunc(nslots / SLRU_BANK_SIZE);
  const nlsns: number = options.nlsns;
  let ptr$: Mem = null, ptr = 0;
  let offset: number = 0;
  shared = SlruSharedData.of(location);
  desc.shared = shared;
  desc.nbanks = nbanks & 0xffff;
  desc.$set(options);
  const namebuf = newBytes(64);
  // assign new tranche IDs, if not given
  if (desc.buffer_tranche_id === 0) {
    pg_snprintf(namebuf, 64, "%s buffer", desc.name_);
    desc.buffer_tranche_id = LWLockNewTrancheId(namebuf);
  }
  if (desc.bank_tranche_id === 0) {
    pg_snprintf(namebuf, 64, "%s bank", desc.name_);
    desc.bank_tranche_id = LWLockNewTrancheId(namebuf);
  }
  memset(shared, 0, SlruSharedData.$size);
  shared.num_slots = nslots;
  shared.lsn_groups_per_page = nlsns;
  pg_atomic_init_u64(shared.latest_page_number, 0n);
  shared.slru_stats_idx = pgstat_get_slru_index(desc.name_);
  ptr$ = memOf(shared), ptr = offOf(shared);
  offset = 104;
  shared.page_buffer = arrAt(ptrTo(ptr$, ptr + offset), "ptr");
  offset += alignDown(nslots * 8 + 7, 8);
  shared.page_status = arrAt(ptrTo(ptr$, ptr + offset), "e32");
  offset += alignDown(nslots * 4 + 7, 8);
  shared.page_dirty = arrAt(ptrTo(ptr$, ptr + offset), "bool");
  offset += alignDown(nslots * 1 + 7, 8);
  shared.page_number = arrAt(ptrTo(ptr$, ptr + offset), "i64");
  offset += alignDown(nslots * 8 + 7, 8);
  shared.page_lru_count = arrAt(ptrTo(ptr$, ptr + offset), "i32");
  offset += alignDown(nslots * 4 + 7, 8);
  // Initialize LWLocks
  shared.buffer_locks = LWLockPadded.of(ptrTo(ptr$, ptr + offset));
  offset += alignDown(nslots * LWLockPadded.$size + 7, 8);
  shared.bank_locks = LWLockPadded.of(ptrTo(ptr$, ptr + offset));
  offset += alignDown(nbanks * LWLockPadded.$size + 7, 8);
  shared.bank_cur_lru_count = arrAt(ptrTo(ptr$, ptr + offset), "i32");
  offset += alignDown(nbanks * 4 + 7, 8);
  if (nlsns > 0) {
    shared.group_lsn = arrAt(ptrTo(ptr$, ptr + offset), "un64");
    offset += alignDown(nslots * nlsns * 8 + 7, 8);
  }
  ptr += alignDown(offset + 31, 32);
  for (let slotno: number = 0; slotno < nslots; slotno++) {
    LWLockInitialize(LWLockPadded.at(shared.buffer_locks, slotno).lock, desc.buffer_tranche_id);
    shared.page_buffer[slotno] = ptrTo(ptr$, ptr);
    shared.page_status[slotno] = SLRU_PAGE_EMPTY;
    shared.page_dirty[slotno] = false;
    shared.page_lru_count[slotno] = 0;
    ptr += BLCKSZ;
  }
  // Initialize the slot banks.
  for (let bankno: number = 0; bankno < nbanks; bankno++) {
    LWLockInitialize(LWLockPadded.at(shared.bank_locks, bankno).lock, desc.bank_tranche_id);
    shared.bank_cur_lru_count[bankno] = 0;
  }
  // Should fit to estimated shmem size
}

export function shmem_slru_attach(location: any, base_options: ShmemStructOpts): void {
  const options: SlruOpts = base_options as any as SlruOpts;
  const desc: SlruDesc = options.desc;
  const nslots: number = options.nslots;
  const nbanks: number = Math.trunc(nslots / SLRU_BANK_SIZE);
  desc.shared = SlruSharedData.of(location);
  desc.nbanks = nbanks & 0xffff;
  desc.$set(options);
}

/**
 * Helper function for GUC check_hook to check whether slru buffers are in
 * multiples of SLRU_BANK_SIZE.
 */
export function check_slru_buffers(name: Ptr, newval: Arr<number>): boolean {
  // Valid values are multiples of SLRU_BANK_SIZE
  if (newval[0] % SLRU_BANK_SIZE === 0) {
    return true;
  }
  pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("\"%s\" must be a multiple of %d.", name, SLRU_BANK_SIZE));
  return false;
}

/**
 * Initialize (or reinitialize) a page to zeroes.
 *
 * The page is not actually written, just set up in shared memory.
 * The slot number of the new page is returned.
 *
 * Bank lock must be held at entry, and will be held at exit.
 */
export function SimpleLruZeroPage(ctl: SlruDesc, pageno: bigint): number {
  const shared: SlruSharedData = ctl.shared;
  let slotno: number = 0;
  // Find a suitable buffer slot for the page
  slotno = SlruSelectLRUPage(ctl, pageno);
  // Mark the slot as containing this page
  shared.page_number[slotno] = pageno;
  shared.page_status[slotno] = SLRU_PAGE_VALID;
  shared.page_dirty[slotno] = true;
  SlruRecentlyUsed(shared, slotno);
  // Set the buffer to zeroes
  memset(shared.page_buffer[slotno], 0, 8192);
  // Set the LSNs for this new page to zero
  SimpleLruZeroLSNs(ctl, slotno);
  // Assume this page is now the latest active page.
  //
  // Note that because both this routine and SlruSelectLRUPage run with a
  // SLRU bank lock held, it is not possible for this to be zeroing a page
  // that SlruSelectLRUPage is going to evict simultaneously.  Therefore,
  // there's no memory barrier here.
  pg_atomic_write_u64(shared.latest_page_number, BigInt.asUintN(64, pageno));
  // update the stats counter of zeroed pages
  pgstat_count_slru_blocks_zeroed(shared.slru_stats_idx);
  return slotno;
}

/**
 * Zero all the LSNs we store for this slru page.
 *
 * This should be called each time we create a new page, and each time we read
 * in a page from disk into an existing buffer.  (Such an old page cannot
 * have any interesting LSNs, since we'd have flushed them before writing
 * the page in the first place.)
 *
 * This assumes that InvalidXLogRecPtr is bitwise-all-0.
 */
export function SimpleLruZeroLSNs(ctl: SlruDesc, slotno: number): void {
  const shared: SlruSharedData = ctl.shared;
  if (shared.lsn_groups_per_page > 0) {
    fillAs(subArr(shared.group_lsn, slotno * shared.lsn_groups_per_page), "un64", 0, shared.lsn_groups_per_page * 8);
  }
}

/**
 * This is a convenience wrapper for the common case of zeroing a page and
 * immediately flushing it to disk.
 *
 * SLRU bank lock is acquired and released here.
 */
export function SimpleLruZeroAndWritePage(ctl: SlruDesc, pageno: bigint): void {
  let slotno: number = 0;
  let lock: LWLock = null;
  lock = SimpleLruGetBankLock(ctl, pageno);
  LWLockAcquire(lock, LW_EXCLUSIVE);
  // Create and zero the page
  slotno = SimpleLruZeroPage(ctl, pageno);
  // Make sure it's written out
  SimpleLruWritePage(ctl, slotno);
  LWLockRelease(lock);
}

/**
 * Wait for any active I/O on a page slot to finish.  (This does not
 * guarantee that new I/O hasn't been started before we return, though.
 * In fact the slot might not even contain the same page anymore.)
 *
 * Bank lock must be held at entry, and will be held at exit.
 */
export function SimpleLruWaitIO(ctl: SlruDesc, slotno: number): void {
  const shared: SlruSharedData = ctl.shared;
  const bankno: number = slotno >> 4;
  // See notes at top of file
  LWLockRelease(LWLockPadded.at(shared.bank_locks, bankno).lock);
  LWLockAcquire(LWLockPadded.at(shared.buffer_locks, slotno).lock, LW_SHARED);
  LWLockRelease(LWLockPadded.at(shared.buffer_locks, slotno).lock);
  LWLockAcquire(LWLockPadded.at(shared.bank_locks, bankno).lock, LW_EXCLUSIVE);
  // If the slot is still in an io-in-progress state, then either someone
  // already started a new I/O on the slot, or a previous I/O failed and
  // neglected to reset the page state.  That shouldn't happen, really, but
  // it seems worth a few extra cycles to check and recover from it. We can
  // cheaply test for failure by seeing if the buffer lock is still held (we
  // assume that transaction abort would release the lock).
  if (shared.page_status[slotno] === SLRU_PAGE_READ_IN_PROGRESS || shared.page_status[slotno] === SLRU_PAGE_WRITE_IN_PROGRESS) {
    if (LWLockConditionalAcquire(LWLockPadded.at(shared.buffer_locks, slotno).lock, LW_SHARED)) {
      // indeed, the I/O must have failed
      if (shared.page_status[slotno] === SLRU_PAGE_READ_IN_PROGRESS) {
        shared.page_status[slotno] = SLRU_PAGE_EMPTY;
      } else {
        // write_in_progress
        shared.page_status[slotno] = SLRU_PAGE_VALID;
        shared.page_dirty[slotno] = true;
      }
      LWLockRelease(LWLockPadded.at(shared.buffer_locks, slotno).lock);
    }
  }
}

/**
 * Find a page in a shared buffer, reading it in if necessary.
 * The page number must correspond to an already-initialized page.
 *
 * If write_ok is true then it is OK to return a page that is in
 * WRITE_IN_PROGRESS state; it is the caller's responsibility to be sure
 * that modification of the page is safe.  If write_ok is false then we
 * will not return the page until it is not undergoing active I/O.
 *
 * On error, the passed-in 'opaque_data' is passed to the
 * 'errdetail_for_io_error' callback, to provide details on the operation that
 * failed.  It is only used for error reporting.
 *
 * Return value is the shared-buffer slot number now holding the page.
 * The buffer's LRU access info is updated.
 *
 * The correct bank lock must be held at entry, and will be held at exit.
 */
export function SimpleLruReadPage(ctl: SlruDesc, pageno: bigint, write_ok: boolean, opaque_data: any): number {
  const shared: SlruSharedData = ctl.shared;
  const banklock: LWLock = SimpleLruGetBankLock(ctl, pageno);
  // Outer loop handles restart if we must wait for someone else's I/O
  for (;;) {
    let slotno: number = 0;
    let ok: boolean = false;
    // See if page already is in memory; if not, pick victim slot
    slotno = SlruSelectLRUPage(ctl, pageno);
    // Did we find the page in memory?
    if (shared.page_status[slotno] !== SLRU_PAGE_EMPTY && shared.page_number[slotno] === pageno) {
      // If page is still being read in, we must wait for I/O.  Likewise
      // if the page is being written and the caller said that's not OK.
      if (shared.page_status[slotno] === SLRU_PAGE_READ_IN_PROGRESS || shared.page_status[slotno] === SLRU_PAGE_WRITE_IN_PROGRESS && !write_ok) {
        SimpleLruWaitIO(ctl, slotno);
        // Now we must recheck state from the top
        continue;
      }
      // Otherwise, it's ready to use
      SlruRecentlyUsed(shared, slotno);
      // update the stats counter of pages found in the SLRU
      pgstat_count_slru_blocks_hit(shared.slru_stats_idx);
      return slotno;
    }
    // We found no match; assert we selected a freeable slot
    // Mark the slot read-busy
    shared.page_number[slotno] = pageno;
    shared.page_status[slotno] = SLRU_PAGE_READ_IN_PROGRESS;
    shared.page_dirty[slotno] = false;
    // Acquire per-buffer lock (cannot deadlock, see notes at top)
    LWLockAcquire(LWLockPadded.at(shared.buffer_locks, slotno).lock, LW_EXCLUSIVE);
    // Release bank lock while doing I/O
    LWLockRelease(banklock);
    // Do the read
    ok = SlruPhysicalReadPage(ctl, pageno, slotno);
    // Set the LSNs for this newly read-in page to zero
    SimpleLruZeroLSNs(ctl, slotno);
    // Re-acquire bank control lock and update page state
    LWLockAcquire(banklock, LW_EXCLUSIVE);
    shared.page_status[slotno] = (ok ? SLRU_PAGE_VALID : SLRU_PAGE_EMPTY) >>> 0;
    LWLockRelease(LWLockPadded.at(shared.buffer_locks, slotno).lock);
    // Now it's okay to ereport if we failed
    if (!ok) {
      SlruReportIOError(ctl, pageno, opaque_data);
    }
    SlruRecentlyUsed(shared, slotno);
    // update the stats counter of pages not found in SLRU
    pgstat_count_slru_blocks_read(shared.slru_stats_idx);
    return slotno;
  }
}

/**
 * Find a page in a shared buffer, reading it in if necessary.
 * The page number must correspond to an already-initialized page.
 * The caller must intend only read-only access to the page.
 *
 * On error, the passed-in 'opaque_data' is passed to the
 * 'errdetail_for_io_error' callback, to provide details on the operation that
 * failed.  It is only used for error reporting.
 *
 * Return value is the shared-buffer slot number now holding the page.
 * The buffer's LRU access info is updated.
 *
 * Bank control lock must NOT be held at entry, but will be held at exit.
 * It is unspecified whether the lock will be shared or exclusive.
 */
export function SimpleLruReadPage_ReadOnly(ctl: SlruDesc, pageno: bigint, opaque_data: any): number {
  const shared: SlruSharedData = ctl.shared;
  const banklock: LWLock = SimpleLruGetBankLock(ctl, pageno);
  const bankno: number = Number(BigInt.asIntN(32, pageno % BigInt(ctl.nbanks)));
  const bankstart: number = bankno * SLRU_BANK_SIZE;
  const bankend: number = bankstart + SLRU_BANK_SIZE;
  // Try to find the page while holding only shared lock
  LWLockAcquire(banklock, LW_SHARED);
  // See if page is already in a buffer
  for (let slotno: number = bankstart; slotno < bankend; slotno++) {
    if (shared.page_status[slotno] !== SLRU_PAGE_EMPTY && shared.page_number[slotno] === pageno && shared.page_status[slotno] !== SLRU_PAGE_READ_IN_PROGRESS) {
      // See comments for SlruRecentlyUsed()
      SlruRecentlyUsed(shared, slotno);
      // update the stats counter of pages found in the SLRU
      pgstat_count_slru_blocks_hit(shared.slru_stats_idx);
      return slotno;
    }
  }
  // No luck, so switch to normal exclusive lock and do regular read
  LWLockRelease(banklock);
  LWLockAcquire(banklock, LW_EXCLUSIVE);
  return SimpleLruReadPage(ctl, pageno, true, opaque_data);
}

/**
 * Write a page from a shared buffer, if necessary.
 * Does nothing if the specified slot is not dirty.
 *
 * NOTE: only one write attempt is made here.  Hence, it is possible that
 * the page is still dirty at exit (if someone else re-dirtied it during
 * the write).  However, we *do* attempt a fresh write even if the page
 * is already being written; this is for checkpoints.
 *
 * Bank lock must be held at entry, and will be held at exit.
 */
export function SlruInternalWritePage(ctl: SlruDesc, slotno: number, fdata: SlruWriteAllData): void {
  const shared: SlruSharedData = ctl.shared;
  const pageno: bigint = shared.page_number[slotno];
  const bankno: number = slotno >> 4;
  let ok: boolean = false;
  // If a write is in progress, wait for it to finish
  while (shared.page_status[slotno] === SLRU_PAGE_WRITE_IN_PROGRESS && shared.page_number[slotno] === pageno) {
    SimpleLruWaitIO(ctl, slotno);
  }
  // Do nothing if page is not dirty, or if buffer no longer contains the
  // same page we were called for.
  if (!shared.page_dirty[slotno] || shared.page_status[slotno] !== SLRU_PAGE_VALID || shared.page_number[slotno] !== pageno) {
    return;
  }
  // Mark the slot write-busy, and clear the dirtybit.  After this point, a
  // transaction status update on this page will mark it dirty again.
  shared.page_status[slotno] = SLRU_PAGE_WRITE_IN_PROGRESS;
  shared.page_dirty[slotno] = false;
  // Acquire per-buffer lock (cannot deadlock, see notes at top)
  LWLockAcquire(LWLockPadded.at(shared.buffer_locks, slotno).lock, LW_EXCLUSIVE);
  // Release bank lock while doing I/O
  LWLockRelease(LWLockPadded.at(shared.bank_locks, bankno).lock);
  // Do the write
  ok = SlruPhysicalWritePage(ctl, pageno, slotno, fdata);
  // If we failed, and we're in a flush, better close the files
  if (!ok && fdata !== null) {
    for (let i: number = 0; i < fdata.num_files; i++) {
      CloseTransientFile(fdata.fd[i]);
    }
  }
  // Re-acquire bank lock and update page state
  LWLockAcquire(LWLockPadded.at(shared.bank_locks, bankno).lock, LW_EXCLUSIVE);
  // If we failed to write, mark the page dirty again
  if (!ok) {
    shared.page_dirty[slotno] = true;
  }
  shared.page_status[slotno] = SLRU_PAGE_VALID;
  LWLockRelease(LWLockPadded.at(shared.buffer_locks, slotno).lock);
  // Now it's okay to ereport if we failed
  if (!ok) {
    SlruReportIOError(ctl, pageno, null);
  }
  // If part of a checkpoint, count this as a SLRU buffer written.
  if (fdata) {
    CheckpointStats.ckpt_slru_written++;
    PendingCheckpointerStats.slru_written++;
  }
}

/**
 * Wrapper of SlruInternalWritePage, for external callers.
 * fdata is always passed a NULL here.
 */
export function SimpleLruWritePage(ctl: SlruDesc, slotno: number): void {
  SlruInternalWritePage(ctl, slotno, null);
}

/**
 * Return whether the given page exists on disk.
 *
 * A false return means that either the file does not exist, or that it's not
 * large enough to contain the given page.
 */
export function SimpleLruDoesPhysicalPageExist(ctl: SlruDesc, pageno: bigint): boolean {
  const segno: bigint = pageno / 32n;
  const rpageno: number = Number(BigInt.asIntN(32, pageno % 32n));
  const offset: number = rpageno * BLCKSZ;
  let fd: number = 0;
  let result: boolean = false;
  let endpos: number = 0;
  // update the stats counter of checked pages
  pgstat_count_slru_blocks_exists(ctl.shared.slru_stats_idx);
  const path = newBytes(1024);
  SlruFileName(ctl, path, segno);
  fd = OpenTransientFile(path, O_RDONLY | PG_BINARY);
  if (fd < 0) {
    // expected: file doesn't exist
    if (errno === ENOENT) {
      return false;
    }
    // report error normally
    slru_errcause = SLRU_OPEN_FAILED;
    slru_errno = errno;
    SlruReportIOError(ctl, pageno, null);
  }
  if ((endpos = lseek(fd, 0, SEEK_END)) < 0) {
    slru_errcause = SLRU_SEEK_FAILED;
    slru_errno = errno;
    SlruReportIOError(ctl, pageno, null);
  }
  result = endpos >= offset + BLCKSZ;
  if (CloseTransientFile(fd) !== 0) {
    slru_errcause = SLRU_CLOSE_FAILED;
    slru_errno = errno;
    return false;
  }
  return result;
}

/**
 * Physical read of a (previously existing) page into a buffer slot
 *
 * On failure, we cannot just ereport(ERROR) since caller has put state in
 * shared memory that must be undone.  So, we return false and save enough
 * info in static variables to let SlruReportIOError make the report.
 *
 * For now, assume it's not worth keeping a file pointer open across
 * read/write operations.  We could cache one virtual file pointer ...
 */
export function SlruPhysicalReadPage(ctl: SlruDesc, pageno: bigint, slotno: number): boolean {
  const shared: SlruSharedData = ctl.shared;
  const segno: bigint = pageno / 32n;
  const rpageno: number = Number(BigInt.asIntN(32, pageno % 32n));
  const offset: number = rpageno * BLCKSZ;
  let fd: number = 0;
  const path = newBytes(1024);
  SlruFileName(ctl, path, segno);
  // In a crash-and-restart situation, it's possible for us to receive
  // commands to set the commit status of transactions whose bits are in
  // already-truncated segments of the commit log (see notes in
  // SlruPhysicalWritePage).  Hence, if we are InRecovery, allow the case
  // where the file doesn't exist, and return zeroes instead.
  fd = OpenTransientFile(path, O_RDONLY | PG_BINARY);
  if (fd < 0) {
    if (errno !== ENOENT || !InRecovery) {
      slru_errcause = SLRU_OPEN_FAILED;
      slru_errno = errno;
      return false;
    }
    ereport(15, $c, 881, 'SlruPhysicalReadPage')?.(errmsg("file \"%s\" doesn't exist, reading as zeroes", path));
    memset(shared.page_buffer[slotno], 0, 8192);
    return true;
  }
  set_errno(0);
  pgstat_report_wait_start(WAIT_EVENT_SLRU_READ);
  if (pread(fd, shared.page_buffer[slotno], BLCKSZ, offset) !== BLCKSZ) {
    pgstat_report_wait_end();
    slru_errcause = SLRU_READ_FAILED;
    slru_errno = errno;
    CloseTransientFile(fd);
    return false;
  }
  pgstat_report_wait_end();
  if (CloseTransientFile(fd) !== 0) {
    slru_errcause = SLRU_CLOSE_FAILED;
    slru_errno = errno;
    return false;
  }
  return true;
}

/**
 * Physical write of a page from a buffer slot
 *
 * On failure, we cannot just ereport(ERROR) since caller has put state in
 * shared memory that must be undone.  So, we return false and save enough
 * info in static variables to let SlruReportIOError make the report.
 *
 * For now, assume it's not worth keeping a file pointer open across
 * independent read/write operations.  We do batch operations during
 * SimpleLruWriteAll, though.
 *
 * fdata is NULL for a standalone write, pointer to open-file info during
 * SimpleLruWriteAll.
 */
export function SlruPhysicalWritePage(ctl: SlruDesc, pageno: bigint, slotno: number, fdata: SlruWriteAllData): boolean {
  const shared: SlruSharedData = ctl.shared;
  const segno: bigint = pageno / 32n;
  const rpageno: number = Number(BigInt.asIntN(32, pageno % 32n));
  const offset: number = rpageno * BLCKSZ;
  let fd: number = -1;
  // update the stats counter of written pages
  pgstat_count_slru_blocks_written(shared.slru_stats_idx);
  // Honor the write-WAL-before-data rule, if appropriate, so that we do not
  // write out data before associated WAL records.  This is the same action
  // performed during FlushBuffer() in the main buffer manager.
  if (shared.group_lsn !== null) {
    // We must determine the largest async-commit LSN for the page. This
    // is a bit tedious, but since this entire function is a slow path
    // anyway, it seems better to do this here than to maintain a per-page
    // LSN variable (which'd need an extra comparison in the
    // transaction-commit path).
    let max_lsn: XLogRecPtr = 0;
    let lsnindex: number = 0;
    lsnindex = slotno * shared.lsn_groups_per_page;
    max_lsn = shared.group_lsn[lsnindex++];
    for (let lsnoff: number = 1; lsnoff < shared.lsn_groups_per_page; lsnoff++) {
      const this_lsn: XLogRecPtr = shared.group_lsn[lsnindex++];
      if (max_lsn < this_lsn) {
        max_lsn = this_lsn;
      }
    }
    if (max_lsn !== 0) {
      // As noted above, elog(ERROR) is not acceptable here, so if
      // XLogFlush were to fail, we must PANIC.  This isn't much of a
      // restriction because XLogFlush is just about all critical
      // section anyway, but let's make sure.
      set_CritSectionCount((CritSectionCount + 1) >>> 0);
      XLogFlush(max_lsn);
      set_CritSectionCount((CritSectionCount - 1) >>> 0);
    }
  }
  // During a SimpleLruWriteAll, we may already have the desired file open.
  if (fdata) {
    for (let i: number = 0; i < fdata.num_files; i++) {
      if (fdata.segno[i] === segno) {
        fd = fdata.fd[i];
        break;
      }
    }
  }
  if (fd < 0) {
    const path = newBytes(1024);
    // If the file doesn't already exist, we should create it.  It is
    // possible for this to need to happen when writing a page that's not
    // first in its segment; we assume the OS can cope with that. (Note:
    // it might seem that it'd be okay to create files only when
    // SimpleLruZeroPage is called for the first page of a segment.
    // However, if after a crash and restart the REDO logic elects to
    // replay the log from a checkpoint before the latest one, then it's
    // possible that we will get commands to set transaction status of
    // transactions that have already been truncated from the commit log.
    // Easiest way to deal with that is to accept references to
    // nonexistent files here and in SlruPhysicalReadPage.)
    //
    // Note: it is possible for more than one backend to be executing this
    // code simultaneously for different pages of the same file. Hence,
    // don't use O_EXCL or O_TRUNC or anything like that.
    SlruFileName(ctl, path, segno);
    fd = OpenTransientFile(path, O_RDWR | O_CREAT | PG_BINARY);
    if (fd < 0) {
      slru_errcause = SLRU_OPEN_FAILED;
      slru_errno = errno;
      return false;
    }
    if (fdata) {
      if (fdata.num_files < MAX_WRITEALL_BUFFERS) {
        fdata.fd[fdata.num_files] = fd;
        fdata.segno[fdata.num_files] = segno;
        fdata.num_files++;
      } else {
        // In the unlikely event that we exceed MAX_WRITEALL_BUFFERS,
        // fall back to treating it as a standalone write.
        fdata = null;
      }
    }
  }
  set_errno(0);
  pgstat_report_wait_start(WAIT_EVENT_SLRU_WRITE);
  if (pwrite(fd, shared.page_buffer[slotno], BLCKSZ, offset) !== BLCKSZ) {
    pgstat_report_wait_end();
    // if write didn't set errno, assume problem is no disk space
    if (errno === 0) {
      set_errno(ENOSPC);
    }
    slru_errcause = SLRU_WRITE_FAILED;
    slru_errno = errno;
    if (fdata === null) {
      CloseTransientFile(fd);
    }
    return false;
  }
  pgstat_report_wait_end();
  // Queue up a sync request for the checkpointer.
  if (ctl.sync_handler !== SYNC_HANDLER_NONE) {
    const tag = FileTag.alloc();
    memset(tag, 0, FileTag.$size), tag.handler = toInt16(ctl.sync_handler), tag.segno = BigInt.asUintN(64, segno);
    if (!RegisterSyncRequest(tag, SYNC_REQUEST, false)) {
      // No space to enqueue sync request.  Do it synchronously.
      pgstat_report_wait_start(WAIT_EVENT_SLRU_SYNC);
      if (pg_fsync(fd) !== 0) {
        pgstat_report_wait_end();
        slru_errcause = SLRU_FSYNC_FAILED;
        slru_errno = errno;
        CloseTransientFile(fd);
        return false;
      }
      pgstat_report_wait_end();
    }
  }
  // Close file, unless part of flush request.
  if (fdata === null) {
    if (CloseTransientFile(fd) !== 0) {
      slru_errcause = SLRU_CLOSE_FAILED;
      slru_errno = errno;
      return false;
    }
  }
  return true;
}

/**
 * Issue the error message after failure of SlruPhysicalReadPage or
 * SlruPhysicalWritePage.  Call this after cleaning up shared-memory state.
 */
export function SlruReportIOError(ctl: SlruDesc, pageno: bigint, opaque_data: any): void {
  const segno: bigint = pageno / 32n;
  const rpageno: number = Number(BigInt.asIntN(32, pageno % 32n));
  const offset: number = rpageno * BLCKSZ;
  const path = newBytes(1024);
  SlruFileName(ctl, path, segno);
  set_errno(slru_errno);
  switch (slru_errcause) {
    case SLRU_OPEN_FAILED:
      throw ereport(21, $c, 1109, 'SlruReportIOError')(errcode_for_file_access(), errmsg("could not open file \"%s\": %m", path), opaque_data ? ctl.errdetail_for_io_error(opaque_data) : 0);
      break;
    case SLRU_SEEK_FAILED:
      throw ereport(21, $c, 1115, 'SlruReportIOError')(errcode_for_file_access(), errmsg("could not seek in file \"%s\" to offset %d: %m", path, offset), opaque_data ? ctl.errdetail_for_io_error(opaque_data) : 0);
      break;
    case SLRU_READ_FAILED:
      if (errno) {
        throw ereport(21, $c, 1123, 'SlruReportIOError')(errcode_for_file_access(), errmsg("could not read from file \"%s\" at offset %d: %m", path, offset), opaque_data ? ctl.errdetail_for_io_error(opaque_data) : 0);
      } else {
        throw ereport(21, $c, 1129, 'SlruReportIOError')(errmsg("could not read from file \"%s\" at offset %d: read too few bytes", path, offset), opaque_data ? ctl.errdetail_for_io_error(opaque_data) : 0);
      }
      break;
    case SLRU_WRITE_FAILED:
      if (errno) {
        throw ereport(21, $c, 1136, 'SlruReportIOError')(errcode_for_file_access(), errmsg("could not write to file \"%s\" at offset %d: %m", path, offset), opaque_data ? ctl.errdetail_for_io_error(opaque_data) : 0);
      } else {
        throw ereport(21, $c, 1142, 'SlruReportIOError')(errmsg("could not write to file \"%s\" at offset %d: wrote too few bytes", path, offset), opaque_data ? ctl.errdetail_for_io_error(opaque_data) : 0);
      }
      break;
    case SLRU_FSYNC_FAILED:
      ereport(data_sync_elevel(21), $c, 1148, 'SlruReportIOError')?.(errcode_for_file_access(), errmsg("could not fsync file \"%s\": %m", path), opaque_data ? ctl.errdetail_for_io_error(opaque_data) : 0);
      break;
    case SLRU_CLOSE_FAILED:
      throw ereport(21, $c, 1155, 'SlruReportIOError')(errcode_for_file_access(), errmsg("could not close file \"%s\": %m", path), opaque_data ? ctl.errdetail_for_io_error(opaque_data) : 0);
      break;
    default:
      // can't get here, we trust
      throw elog(21, $c, 1163, 'SlruReportIOError')("unrecognized SimpleLru error cause: %d", slru_errcause | 0);
      break;
  }
}

/** Mark a buffer slot "most recently used". */
export function SlruRecentlyUsed(shared: SlruSharedData, slotno: number): void {
  const bankno: number = slotno >> 4;
  let new_lru_count: number = shared.bank_cur_lru_count[bankno];
  // The reason for the if-test is that there are often many consecutive
  // accesses to the same page (particularly the latest page).  By
  // suppressing useless increments of bank_cur_lru_count, we reduce the
  // probability that old pages' counts will "wrap around" and make them
  // appear recently used.
  //
  // We allow this code to be executed concurrently by multiple processes
  // within SimpleLruReadPage_ReadOnly().  As long as int reads and writes
  // are atomic, this should not cause any completely-bogus values to enter
  // the computation.  However, it is possible for either bank_cur_lru_count
  // or individual page_lru_count entries to be "reset" to lower values than
  // they should have, in case a process is delayed while it executes this
  // function.  With care in SlruSelectLRUPage(), this does little harm, and
  // in any case the absolute worst possible consequence is a nonoptimal
  // choice of page to evict.  The gain from allowing concurrent reads of
  // SLRU pages seems worth it.
  if (new_lru_count !== shared.page_lru_count[slotno]) {
    shared.bank_cur_lru_count[bankno] = ++new_lru_count;
    shared.page_lru_count[slotno] = new_lru_count;
  }
}

/**
 * Select the slot to re-use when we need a free slot for the given page.
 *
 * The target page number is passed not only because we need to know the
 * correct bank to use, but also because we need to consider the possibility
 * that some other process reads in the target page while we are doing I/O to
 * free a slot.  Hence, check or recheck to see if any slot already holds the
 * target page, and return that slot if so.  Thus, the returned slot is
 * *either* a slot already holding the pageno (could be any state except
 * EMPTY), *or* a freeable slot (state EMPTY or CLEAN).
 *
 * The correct bank lock must be held at entry, and will be held at exit.
 */
export function SlruSelectLRUPage(ctl: SlruDesc, pageno: bigint): number {
  const shared: SlruSharedData = ctl.shared;
  // Outer loop handles restart after I/O
  for (;;) {
    let cur_count: number = 0;
    let bestvalidslot: number = 0; // keep compiler quiet
    let best_valid_delta: number = -1;
    let best_valid_page_number: bigint = 0n; // keep compiler quiet
    let bestinvalidslot: number = 0; // keep compiler quiet
    let best_invalid_delta: number = -1;
    let best_invalid_page_number: bigint = 0n; // keep compiler quiet
    const bankno: number = Number(BigInt.asIntN(32, pageno % BigInt(ctl.nbanks)));
    const bankstart: number = bankno * SLRU_BANK_SIZE;
    const bankend: number = bankstart + SLRU_BANK_SIZE;
    // See if page already has a buffer assigned
    for (let slotno: number = bankstart; slotno < bankend; slotno++) {
      if (shared.page_status[slotno] !== SLRU_PAGE_EMPTY && shared.page_number[slotno] === pageno) {
        return slotno;
      }
    }
    // If we find any EMPTY slot, just select that one. Else choose a
    // victim page to replace.  We normally take the least recently used
    // valid page, but we will never take the slot containing
    // latest_page_number, even if it appears least recently used.  We
    // will select a slot that is already I/O busy only if there is no
    // other choice: a read-busy slot will not be least recently used once
    // the read finishes, and waiting for an I/O on a write-busy slot is
    // inferior to just picking some other slot.  Testing shows the slot
    // we pick instead will often be clean, allowing us to begin a read at
    // once.
    //
    // Normally the page_lru_count values will all be different and so
    // there will be a well-defined LRU page.  But since we allow
    // concurrent execution of SlruRecentlyUsed() within
    // SimpleLruReadPage_ReadOnly(), it is possible that multiple pages
    // acquire the same lru_count values.  In that case we break ties by
    // choosing the furthest-back page.
    //
    // Notice that this next line forcibly advances cur_lru_count to a
    // value that is certainly beyond any value that will be in the
    // page_lru_count array after the loop finishes.  This ensures that
    // the next execution of SlruRecentlyUsed will mark the page newly
    // used, even if it's for a page that has the current counter value.
    // That gets us back on the path to having good data when there are
    // multiple pages with the same lru_count.
    cur_count = shared.bank_cur_lru_count[bankno]++;
    for (let slotno: number = bankstart; slotno < bankend; slotno++) {
      let this_delta: number = 0;
      let this_page_number: bigint = 0n;
      if (shared.page_status[slotno] === SLRU_PAGE_EMPTY) {
        return slotno;
      }
      this_delta = cur_count - shared.page_lru_count[slotno];
      if (this_delta < 0) {
        // Clean up in case shared updates have caused cur_count
        // increments to get "lost".  We back off the page counts,
        // rather than trying to increase cur_count, to avoid any
        // question of infinite loops or failure in the presence of
        // wrapped-around counts.
        shared.page_lru_count[slotno] = cur_count;
        this_delta = 0;
      }
      // If this page is the one most recently zeroed, don't consider it
      // an eviction candidate. See comments in SimpleLruZeroPage for an
      // explanation about the lack of a memory barrier here.
      this_page_number = shared.page_number[slotno];
      if (BigInt.asUintN(64, this_page_number) === pg_atomic_read_u64(shared.latest_page_number)) {
        continue;
      }
      if (shared.page_status[slotno] === SLRU_PAGE_VALID) {
        if (this_delta > best_valid_delta || this_delta === best_valid_delta && ctl.PagePrecedes(this_page_number, best_valid_page_number)) {
          bestvalidslot = slotno;
          best_valid_delta = this_delta;
          best_valid_page_number = this_page_number;
        }
      } else {
        if (this_delta > best_invalid_delta || this_delta === best_invalid_delta && ctl.PagePrecedes(this_page_number, best_invalid_page_number)) {
          bestinvalidslot = slotno;
          best_invalid_delta = this_delta;
          best_invalid_page_number = this_page_number;
        }
      }
    }
    // If all pages (except possibly the latest one) are I/O busy, we'll
    // have to wait for an I/O to complete and then retry.  In that
    // unhappy case, we choose to wait for the I/O on the least recently
    // used slot, on the assumption that it was likely initiated first of
    // all the I/Os in progress and may therefore finish first.
    if (best_valid_delta < 0) {
      SimpleLruWaitIO(ctl, bestinvalidslot);
      continue;
    }
    // If the selected page is clean, we're set.
    if (!shared.page_dirty[bestvalidslot]) {
      return bestvalidslot;
    }
    // Write the page.
    SlruInternalWritePage(ctl, bestvalidslot, null);
    // Now loop back and try again.  This is the easiest way of dealing
    // with corner cases such as the victim page being re-dirtied while we
    // wrote it.
  }
}

/**
 * Write dirty pages to disk during checkpoint or database shutdown.  Flushing
 * is deferred until the next call to ProcessSyncRequests(), though we do fsync
 * the containing directory here to make sure that newly created directory
 * entries are on disk.
 */
export function SimpleLruWriteAll(ctl: SlruDesc, allow_redirtied: boolean): void {
  const shared: SlruSharedData = ctl.shared;
  let pageno: bigint = 0n;
  let prevbank: number = 0;
  let ok: boolean = false;
  // update the stats counter of flushes
  pgstat_count_slru_flush(shared.slru_stats_idx);
  const fdata = new SlruWriteAllData();
  // Find and write dirty pages
  fdata.num_files = 0;
  LWLockAcquire(LWLockPadded.at(shared.bank_locks, prevbank).lock, LW_EXCLUSIVE);
  for (let slotno: number = 0; slotno < shared.num_slots; slotno++) {
    const curbank: number = slotno >> 4;
    // If the current bank lock is not same as the previous bank lock then
    // release the previous lock and acquire the new lock.
    if (curbank !== prevbank) {
      LWLockRelease(LWLockPadded.at(shared.bank_locks, prevbank).lock);
      LWLockAcquire(LWLockPadded.at(shared.bank_locks, curbank).lock, LW_EXCLUSIVE);
      prevbank = curbank;
    }
    // Do nothing if slot is unused
    if (shared.page_status[slotno] === SLRU_PAGE_EMPTY) {
      continue;
    }
    SlruInternalWritePage(ctl, slotno, fdata);
    // In some places (e.g. checkpoints), we cannot assert that the slot
    // is clean now, since another process might have re-dirtied it
    // already.  That's okay.
  }
  LWLockRelease(LWLockPadded.at(shared.bank_locks, prevbank).lock);
  // Now close any files that were open
  ok = true;
  for (let i: number = 0; i < fdata.num_files; i++) {
    if (CloseTransientFile(fdata.fd[i]) !== 0) {
      slru_errcause = SLRU_CLOSE_FAILED;
      slru_errno = errno;
      pageno = BigInt.asIntN(64, fdata.segno[i] * 32n);
      ok = false;
    }
  }
  if (!ok) {
    SlruReportIOError(ctl, pageno, null);
  }
  // Ensure that directory entries for new files are on disk.
  if (ctl.sync_handler !== SYNC_HANDLER_NONE) {
    fsync_fname(ctl.Dir, true);
  }
}

/**
 * Remove all segments before the one holding the passed page number
 *
 * All SLRUs prevent concurrent calls to this function, either with an LWLock
 * or by calling it only as part of a checkpoint.  Mutual exclusion must begin
 * before computing cutoffPage.  Mutual exclusion must end after any limit
 * update that would permit other backends to write fresh data into the
 * segment immediately preceding the one containing cutoffPage.  Otherwise,
 * when the SLRU is quite full, SimpleLruTruncate() might delete that segment
 * after it has accrued freshly-written data.
 */
export function SimpleLruTruncate(ctl: SlruDesc, cutoffPage_in: bigint): void {
  const cutoffPage = scalarBox("i64", cutoffPage_in);
  let shared: SlruSharedData = null;
  let prevbank: number = 0;
  shared = ctl.shared;
  // update the stats counter of truncates
  pgstat_count_slru_truncate(shared.slru_stats_idx);
  restart$again: for (;;) {
    // Scan shared memory and remove any pages preceding the cutoff page, to
    // ensure we won't rewrite them later.  (Since this is normally called in
    // or just after a checkpoint, any dirty pages should have been flushed
    // already ... we're just being extra careful here.)
    // An important safety check: the current endpoint page must not be
    // eligible for removal.  This check is just a backstop against wraparound
    // bugs elsewhere in SLRU handling, so we don't care if we read a slightly
    // outdated value; therefore we don't add a memory barrier.
    if (ctl.PagePrecedes(BigInt.asIntN(64, pg_atomic_read_u64(shared.latest_page_number)), cutoffPage[0])) {
      ereport(15, $c, 1483, 'SimpleLruTruncate')?.(errmsg("could not truncate directory \"%s\": apparent wraparound", ctl.Dir));
      return;
    }
    prevbank = 0;
    LWLockAcquire(LWLockPadded.at(shared.bank_locks, prevbank).lock, LW_EXCLUSIVE);
    for (let slotno: number = 0; slotno < shared.num_slots; slotno++) {
      const curbank: number = slotno >> 4;
      // If the current bank lock is not same as the previous bank lock then
      // release the previous lock and acquire the new lock.
      if (curbank !== prevbank) {
        LWLockRelease(LWLockPadded.at(shared.bank_locks, prevbank).lock);
        LWLockAcquire(LWLockPadded.at(shared.bank_locks, curbank).lock, LW_EXCLUSIVE);
        prevbank = curbank;
      }
      if (shared.page_status[slotno] === SLRU_PAGE_EMPTY) {
        continue;
      }
      if (!ctl.PagePrecedes(shared.page_number[slotno], cutoffPage[0])) {
        continue;
      }
      // If page is clean, just change state to EMPTY (expected case).
      if (shared.page_status[slotno] === SLRU_PAGE_VALID && !shared.page_dirty[slotno]) {
        shared.page_status[slotno] = SLRU_PAGE_EMPTY;
        continue;
      }
      // Hmm, we have (or may have) I/O operations acting on the page, so
      // we've got to wait for them to finish and then start again. This is
      // the same logic as in SlruSelectLRUPage.  (XXX if page is dirty,
      // wouldn't it be OK to just discard it without writing it?
      // SlruMayDeleteSegment() uses a stricter qualification, so we might
      // not delete this page in the end; even if we don't delete it, we
      // won't have cause to read its data again.  For now, keep the logic
      // the same as it was.)
      if (shared.page_status[slotno] === SLRU_PAGE_VALID) {
        SlruInternalWritePage(ctl, slotno, null);
      } else {
        SimpleLruWaitIO(ctl, slotno);
      }
      LWLockRelease(LWLockPadded.at(shared.bank_locks, prevbank).lock);
      continue restart$again;
    }
    LWLockRelease(LWLockPadded.at(shared.bank_locks, prevbank).lock);
    // Now we can remove the old segment(s)
    SlruScanDirectory(ctl, SlruScanDirCbDeleteCutoff, typed(cutoffPage, "i64"));
    break;
  }
}

/**
 * Delete an individual SLRU segment.
 *
 * NB: This does not touch the SLRU buffers themselves, callers have to ensure
 * they either can't yet contain anything, or have already been cleaned out.
 */
export function SlruInternalDeleteSegment(ctl: SlruDesc, segno: bigint): void {
  // Forget any fsync requests queued for this segment.
  if (ctl.sync_handler !== SYNC_HANDLER_NONE) {
    const tag = FileTag.alloc();
    memset(tag, 0, FileTag.$size), tag.handler = toInt16(ctl.sync_handler), tag.segno = BigInt.asUintN(64, segno);
    RegisterSyncRequest(tag, SYNC_FORGET_REQUEST, true);
  }
  const path = newBytes(1024);
  // Unlink the file.
  SlruFileName(ctl, path, segno);
  ereport(13, $c, 1568, 'SlruInternalDeleteSegment')?.(errmsg_internal("removing file \"%s\"", path));
  unlink(path);
}

/** Delete an individual SLRU segment, identified by the segment number. */
export function SlruDeleteSegment(ctl: SlruDesc, segno: bigint): void {
  let shared: SlruSharedData = null;
  let prevbank: number = 0;
  let did_write: boolean = false;
  shared = ctl.shared;
  prevbank = 0;
  // Clean out any possibly existing references to the segment.
  LWLockAcquire(LWLockPadded.at(shared.bank_locks, prevbank).lock, LW_EXCLUSIVE);
  restart$again: for (;;) {
    did_write = false;
    for (let slotno: number = 0; slotno < shared.num_slots; slotno++) {
      let pagesegno: bigint = 0n;
      const curbank: number = slotno >> 4;
      // If the current bank lock is not same as the previous bank lock then
      // release the previous lock and acquire the new lock.
      if (curbank !== prevbank) {
        LWLockRelease(LWLockPadded.at(shared.bank_locks, prevbank).lock);
        LWLockAcquire(LWLockPadded.at(shared.bank_locks, curbank).lock, LW_EXCLUSIVE);
        prevbank = curbank;
      }
      if (shared.page_status[slotno] === SLRU_PAGE_EMPTY) {
        continue;
      }
      pagesegno = shared.page_number[slotno] / 32n;
      // not the segment we're looking for
      if (pagesegno !== segno) {
        continue;
      }
      // If page is clean, just change state to EMPTY (expected case).
      if (shared.page_status[slotno] === SLRU_PAGE_VALID && !shared.page_dirty[slotno]) {
        shared.page_status[slotno] = SLRU_PAGE_EMPTY;
        continue;
      }
      // Same logic as SimpleLruTruncate()
      if (shared.page_status[slotno] === SLRU_PAGE_VALID) {
        SlruInternalWritePage(ctl, slotno, null);
      } else {
        SimpleLruWaitIO(ctl, slotno);
      }
      did_write = true;
    }
    // Be extra careful and re-check. The IO functions release the control
    // lock, so new pages could have been read in.
    if (did_write) {
      continue restart$again;
    }
    SlruInternalDeleteSegment(ctl, segno);
    LWLockRelease(LWLockPadded.at(shared.bank_locks, prevbank).lock);
    break;
  }
}

/**
 * Determine whether a segment is okay to delete.
 *
 * segpage is the first page of the segment, and cutoffPage is the oldest (in
 * PagePrecedes order) page in the SLRU containing still-useful data.  Since
 * every core PagePrecedes callback implements "wrap around", check the
 * segment's first and last pages:
 *
 * first<cutoff  && last<cutoff:  yes
 * first<cutoff  && last>=cutoff: no; cutoff falls inside this segment
 * first>=cutoff && last<cutoff:  no; wrap point falls inside this segment
 * first>=cutoff && last>=cutoff: no; every page of this segment is too young
 */
export function SlruMayDeleteSegment(ctl: SlruDesc, segpage: bigint, cutoffPage: bigint): boolean {
  const seg_last_page: bigint = BigInt.asIntN(64, BigInt.asIntN(64, segpage + 32n) - 1n);
  return ctl.PagePrecedes(segpage, cutoffPage) && ctl.PagePrecedes(seg_last_page, cutoffPage);
}

/**
 * SlruScanDirectory callback
 *   This callback reports true if there's any segment wholly prior to the
 *   one containing the page passed as "data".
 */
export function SlruScanDirCbReportPresence(ctl: SlruDesc, filename: Ptr, segpage: bigint, data: any): boolean {
  const cutoffPage: bigint = asArr(data, "i64")[0];
  if (SlruMayDeleteSegment(ctl, segpage, cutoffPage)) {
    return true; // found one; don't iterate any more
  }
  return false; // keep going
}

/**
 * SlruScanDirectory callback.
 *   This callback deletes segments prior to the one passed in as "data".
 */
export function SlruScanDirCbDeleteCutoff(ctl: SlruDesc, filename: Ptr, segpage: bigint, data: any): boolean {
  const cutoffPage: bigint = asArr(data, "i64")[0];
  if (SlruMayDeleteSegment(ctl, segpage, cutoffPage)) {
    SlruInternalDeleteSegment(ctl, segpage / 32n);
  }
  return false; // keep going
}

/**
 * SlruScanDirectory callback.
 *   This callback deletes all segments.
 */
export function SlruScanDirCbDeleteAll(ctl: SlruDesc, filename: Ptr, segpage: bigint, data: any): boolean {
  SlruInternalDeleteSegment(ctl, segpage / 32n);
  return false; // keep going
}

/**
 * An internal function used by SlruScanDirectory().
 *
 * Returns true if a file with a name of a given length may be a correct
 * SLRU segment.
 */
export function SlruCorrectSegmentFilenameLength(ctl: SlruDesc, len: number): boolean {
  if (ctl.long_segment_names) {
    return len === 15; // see SlruFileName()
  } else {
    // Commit 638cf09e76d allowed 5-character lengths. Later commit
    // 73c986adde5 allowed 6-character length.
    //
    // Note: There is an ongoing plan to migrate all SLRUs to 64-bit page
    // numbers, and the corresponding 15-character file names, which may
    // eventually deprecate the support for 4, 5, and 6-character names.
    return len === 4 || len === 5 || len === 6;
  }
}

/**
 * Scan the SimpleLru directory and apply a callback to each file found in it.
 *
 * If the callback returns true, the scan is stopped.  The last return value
 * from the callback is returned.
 *
 * The callback receives the following arguments: 1. the SlruCtl struct for the
 * slru being truncated; 2. the filename being considered; 3. the page number
 * for the first page of that file; 4. a pointer to the opaque data given to us
 * by the caller.
 *
 * Note that the ordering in which the directory is scanned is not guaranteed.
 *
 * Note that no locking is applied.
 */
export function SlruScanDirectory(ctl: SlruDesc, callback: SlruScanCallback, data: any): boolean {
  let retval: boolean = false;
  let cldir: DIR = null;
  let clde: dirent = null;
  let segno: bigint = 0n;
  let segpage: bigint = 0n;
  cldir = AllocateDir(ctl.Dir);
  while ((clde = ReadDir(cldir, ctl.Dir)) !== null) {
    let len: number = 0;
    len = strlen(clde.d_name);
    if (SlruCorrectSegmentFilenameLength(ctl, len) && strspn(clde.d_name, $("0123456789ABCDEF")) === len) {
      segno = strtoll(clde.d_name, null, 16);
      segpage = BigInt.asIntN(64, segno * 32n);
      elog(13, $c, 1865, 'SlruScanDirectory')?.("SlruScanDirectory invoking callback on %s/%s", ctl.Dir, clde.d_name);
      retval = callback(ctl, clde.d_name, segpage, data);
      if (retval) {
        break;
      }
    }
  }
  FreeDir(cldir);
  return retval;
}

/**
 * Individual SLRUs (clog, ...) have to provide a sync.c handler function so
 * that they can provide the correct "SlruCtl" (otherwise we don't know how to
 * build the path), but they just forward to this common implementation that
 * performs the fsync.
 */
export function SlruSyncFileTag(ctl: SlruDesc, ftag: FileTag, path: Ptr): number {
  let fd: number = 0;
  let save_errno: number = 0;
  let result: number = 0;
  SlruFileName(ctl, path, BigInt.asIntN(64, ftag.segno));
  fd = OpenTransientFile(path, O_RDWR | PG_BINARY);
  if (fd < 0) {
    return -1;
  }
  pgstat_report_wait_start(WAIT_EVENT_SLRU_FLUSH_SYNC);
  result = pg_fsync(fd);
  pgstat_report_wait_end();
  save_errno = errno;
  CloseTransientFile(fd);
  set_errno(save_errno);
  return result;
}

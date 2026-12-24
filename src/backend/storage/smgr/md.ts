// md.c
//   This code manages relations that reside on magnetic disk.
//
// Or at least, that was what the Berkeley folk had in mind when they named
// this file.  In reality, what this code provides is an interface from
// the smgr API to Unix-like filesystem APIs, so it will work with any type
// of device for which the operating system provides filesystem support.
// It doesn't matter whether the bits are on spinning rust or some other
// storage technology.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/storage/smgr/md.c
import { InRecovery, XLogDropRelation } from '../../access/transam/xlogutils.ts';
import { TablespaceCreateDbspace } from '../../commands/tablespace.ts';
import { pgaio_io_set_flag } from '../aio/aio.ts';
import { pgaio_io_register_callbacks, pgaio_result_report } from '../aio/aio_callback.ts';
import { pgaio_io_get_iovec } from '../aio/aio_io.ts';
import { pgaio_io_get_target_data } from '../aio/aio_target.ts';
import { track_io_timing, zero_damaged_pages } from '../buffer/bufmgr.ts';
import { FileClose, FileGetRawDesc, FilePathName, FileReadV, FileSize, FileStartReadV, FileSync, FileTruncate, FileWriteV, FileWriteback, FileZero, PathNameOpenFile, data_sync_elevel, file_extend_method, io_direct_flags, pg_truncate } from '../file/fd.ts';
import { pgaio_io_set_target_smgr, smgrclose, smgrdounlinkall, smgropen } from './smgr.ts';
import { RegisterSyncRequest } from '../sync/sync.ts';
import { pgstat_count_io_op_time, pgstat_prepare_io_time } from '../../utils/activity/pgstat_io.ts';
import { errcode, errcode_for_file_access, errhint, errmsg, errmsg_internal } from '../../utils/error/elog.ts';
import { IsBinaryUpgrade, MyProcNumber } from '../../utils/init/globals.ts';
import { TopMemoryContext } from '../../utils/mmgr/mcxt.ts';
import { compute_remaining_iovec } from '../../../common/file_utils.ts';
import { GetRelationPath } from '../../../common/relpath.ts';
import { PG_BINARY } from '../../../include/c.ts';
import { InvalidForkNumber, MAIN_FORKNUM, MAX_FORKNUM, RelPathStr } from '../../../include/common/relpath.ts';
import { BLCKSZ, RELSEG_SIZE } from '../../../include/pg_config.ts';
import { MAXPGPATH, PG_IO_ALIGN_SIZE } from '../../../include/pg_config_manual.ts';
import { IOCONTEXT_NORMAL, IOOBJECT_RELATION, IOOP_FSYNC } from '../../../include/pgstat.ts';
import { instr_time } from '../../../include/portability/instr_time.ts';
import { PGAIO_HCB_MD_READV, PGAIO_HF_BUFFERED, PgAioHandleCallbacks } from '../../../include/storage/aio.ts';
import { PGAIO_RS_ERROR, PGAIO_RS_PARTIAL, PgAioResult } from '../../../include/storage/aio_types.ts';
import { InvalidBlockNumber } from '../../../include/storage/block.ts';
import { FILE_EXTEND_METHOD_WRITE_ZEROS, IO_DIRECT_DATA, PG_O_DIRECT } from '../../../include/storage/fd.ts';
import { FileWrite } from '../../../include/storage/fd.inline.ts';
import { RelFileLocator, RelFileLocatorBackend } from '../../../include/storage/relfilelocator.ts';
import { FileTag, SYNC_FILTER_REQUEST, SYNC_FORGET_REQUEST, SYNC_HANDLER_MD, SYNC_REQUEST, SYNC_UNLINK_REQUEST } from '../../../include/storage/sync.ts';
import { ENOENT, ENOSPC, O_CREAT, O_EXCL, O_RDWR, iovec } from '../../../include/system.ts';
import { LOG_SERVER_ONLY } from '../../../include/utils/elog.ts';
import { MCXT_ALLOC_ZERO } from '../../../include/utils/palloc.ts';
import { WAIT_EVENT_DATA_FILE_EXTEND, WAIT_EVENT_DATA_FILE_FLUSH, WAIT_EVENT_DATA_FILE_IMMEDIATE_SYNC, WAIT_EVENT_DATA_FILE_READ, WAIT_EVENT_DATA_FILE_SYNC, WAIT_EVENT_DATA_FILE_TRUNCATE, WAIT_EVENT_DATA_FILE_WRITE } from '../../../include/utils/wait_event_types.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, View, allocObjs, allocator, asView, elemAt, fillAs, memset, newArray, reallocOf, reserve, reserved, samePtr, setArr, setPlain, struct, subArr, toInt16 } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { unlink } from '../../../runtime/io.ts';
import { errno, set_errno, strcpy, strlcpy } from '../../../runtime/libc.ts';
import { AllocSetContextCreateInternal, palloc_aligned, pfree } from '../../../runtime/memory.ts';
import { pg_sprintf } from '../../../runtime/printf.ts';
import type { ForkNumber } from '../../../include/common/relpath.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { PgAioHandle } from '../../../include/storage/aio_internal.ts';
import type { PgAioTargetData } from '../../../include/storage/aio_types.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { File } from '../../../include/storage/fd.ts';
import type { SMgrRelationData } from '../../../include/storage/smgr.ts';

export const EXTENSION_RETURN_NULL = 2;
export const EXTENSION_CREATE = 4;
export const EXTENSION_FAIL = 1;
export const EXTENSION_CREATE_RECOVERY = 8;
export const EXTENSION_DONT_OPEN = 32;
export const MD_PATH_STR_MAXLEN = 82;

export class MdfdVec extends Struct {
  /** fd number in fd.c's pool */
  mdfd_vfd: File = 0;
  /** segment number, from 0 */
  mdfd_segno: BlockNumber = 0;
  $copy(s: any): void { this.mdfd_vfd = s.mdfd_vfd; this.mdfd_segno = s.mdfd_segno; }
  $clear(): void { this.mdfd_vfd = 0; this.mdfd_segno = 0; }
  static at(p: MdfdVec, i: number): MdfdVec { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["mdfd_vfd", 0, "i32", 0], ["mdfd_segno", 4, "u32", 0]];
}

export class MdPathStr extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  str$at(i: number): number { return this.$m.getI8(this.$o + i); }
  str$put(i: number, v: number): number { this.$m.setI8(this.$o + i, v); return v; }
  get str(): Ptr { return new Ptr(this.$m, this.$o); }
  set str(v: Ptr) { setArr(this.str, v, 83); }
  static of(p: any): MdPathStr { return p === null || p.constructor === MdPathStr ? p : p.$m !== undefined ? new MdPathStr(p.$m, p.$o) : asView(MdPathStr, p); }
  static at(p: Ptr, i: number): MdPathStr { return new MdPathStr(p.$m, p.$o + i * 83); }
  static from(p: Ptr, n: number): MdPathStr { return new MdPathStr(p.$m, p.$o + n); }
  static alloc(n: number = 83): MdPathStr { const o = reserve(n); return new MdPathStr(reserved, o); }
  static palloc(n: number = 83): MdPathStr { const o = allocator.take(allocator.current(), n); return new MdPathStr(reserved, o); }
  static $size = 83;
}

/** For error reports. */
const $c = 'md.c';

// The magnetic disk storage manager keeps track of open file
// descriptors in its own descriptor pool.  This is done to make it
// easier to support relations that are larger than the operating
// system's file size limit (often 2GBytes).  In order to do that,
// we break relations up into "segment" files that are each shorter than
// the OS file size limit.  The segment size is set by the RELSEG_SIZE
// configuration constant in pg_config.h.
//
// On disk, a relation must consist of consecutively numbered segment
// files in the pattern
// -- Zero or more full segments of exactly RELSEG_SIZE blocks each
// -- Exactly one partial segment of size 0 <= size < RELSEG_SIZE blocks
// -- Optionally, any number of inactive segments of size 0 blocks.
// The full and partial segments are collectively the "active" segments.
// Inactive segments are those that once contained data but are currently
// not needed because of an mdtruncate() operation.  The reason for leaving
// them present at size zero, rather than unlinking them, is that other
// backends and/or the checkpointer might be holding open file references to
// such segments.  If the relation expands again after mdtruncate(), such
// that a deactivated segment becomes active again, it is important that
// such file references still be valid --- else data might get written
// out to an unlinked old copy of a segment file that will eventually
// disappear.
//
// RELSEG_SIZE must fit into BlockNumber; but since we expose its value
// as an integer GUC, it actually needs to fit in signed int.  It's worth
// having a cross-check for this since configure's --with-segsize options
// could let people select insane values.
// File descriptors are stored in the per-fork md_seg_fds arrays inside
// SMgrRelation. The length of these arrays is stored in md_num_open_segs.
// Note that a fork's md_num_open_segs having a specific value does not
// necessarily mean the relation doesn't have additional segments; we may
// just not have opened the next segment yet.  (We could not have "all
// segments are in the array" as an invariant anyway, since another backend
// could extend the relation while we aren't looking.)  We do not have
// entries for inactive segments, however; as soon as we find a partial
// segment, we assume that any subsequent segments are inactive.
//
// The entire MdfdVec array is palloc'd in the MdCxt memory context.
// fd number in fd.c's pool
// segment number, from 0
export let MdCxt: MemoryContextData = null; // context for all MdfdVec objects
export function set_MdCxt(v: MemoryContextData): MemoryContextData { return (MdCxt = v); }

// Populate a file tag describing an md.c segment file.
// behavior for mdopen & _mdfd_getseg
// ereport if segment not present
// return NULL if segment not present
// create new segments as needed
// create new segments if needed during recovery
// don't try to open a segment, if not already open
// Fixed-length string to represent paths to files that need to be built by
// md.c.
//
// The maximum number of segments is MaxBlockNumber / RELSEG_SIZE, where
// RELSEG_SIZE can be set to 1 (for testing only).
// local routines
export const aio_md_readv_cb: PgAioHandleCallbacks = struct(PgAioHandleCallbacks, { complete_shared: md_readv_complete, report: md_readv_report });

export function _mdfd_open_flags(): number {
  let flags: number = O_RDWR | PG_BINARY;
  if (io_direct_flags & IO_DIRECT_DATA) {
    flags |= PG_O_DIRECT;
  }
  return flags;
}

/** mdinit() -- Initialize private state for magnetic disk storage manager. */
export function mdinit(): void {
  MdCxt = AllocSetContextCreateInternal(TopMemoryContext, $("MdSmgr"), 0, 8192, 8388608);
}

/**
 * mdexists() -- Does the physical file exist?
 *
 * Note: this will return true for lingering files, with pending deletions
 */
export function mdexists(reln: SMgrRelationData, forknum: ForkNumber): boolean {
  // Close it first, to ensure that we notice if the fork has been unlinked
  // since we opened it.  As an optimization, we can skip that in recovery,
  // which already closes relations when dropping them.
  if (!InRecovery) {
    mdclose(reln, forknum);
  }
  return mdopenfork(reln, forknum, EXTENSION_RETURN_NULL) !== null;
}

/**
 * mdcreate() -- Create a new relation on magnetic disk.
 *
 * If isRedo is true, it's okay for the relation to exist already.
 */
export function mdcreate(reln: SMgrRelationData, forknum: ForkNumber, isRedo: boolean): void {
  let mdfd: MdfdVec = null;
  let fd: File = 0;
  if (isRedo && reln.md_num_open_segs[forknum] > 0) {
    return; // created and opened already...
  }
  // We may be using the target table space for the first time in this
  // database, so create a per-database subdirectory if needed.
  //
  // XXX this is a fairly ugly violation of module layering, but this seems
  // to be the best place to put the check.  Maybe TablespaceCreateDbspace
  // should be here and not in commands/tablespace.c?  But that would imply
  // importing a lot of stuff that smgr.c oughtn't know, either.
  TablespaceCreateDbspace(reln.smgr_rlocator.spcOid, reln.smgr_rlocator.dbOid, isRedo);
  let path = RelPathStr.alloc();
  setPlain(path, GetRelationPath(reln.smgr_rlocator.dbOid, reln.smgr_rlocator.spcOid, reln.smgr_rlocator.relNumber, reln.smgr_rlocator.backend, forknum), 72);
  fd = PathNameOpenFile(path.str, _mdfd_open_flags() | O_CREAT | O_EXCL);
  if (fd < 0) {
    const save_errno: number = errno;
    if (isRedo) {
      fd = PathNameOpenFile(path.str, _mdfd_open_flags());
    }
    if (fd < 0) {
      // be sure to report the error reported by create, not open
      set_errno(save_errno);
      throw ereport(21, $c, 261, 'mdcreate')(errcode_for_file_access(), errmsg("could not create file \"%s\": %m", path.str));
    }
  }
  _fdvec_resize(reln, forknum, 1);
  mdfd = reln.md_seg_fds[forknum];
  mdfd.mdfd_vfd = fd;
  mdfd.mdfd_segno = 0;
  if (reln.smgr_rlocator.backend === -1) {
    register_dirty_segment(reln, forknum, mdfd);
  }
}

/**
 * mdunlink() -- Unlink a relation.
 *
 * Note that we're passed a RelFileLocatorBackend --- by the time this is called,
 * there won't be an SMgrRelation hashtable entry anymore.
 *
 * forknum can be a fork number to delete a specific fork, or InvalidForkNumber
 * to delete all forks.
 *
 * For regular relations, we don't unlink the first segment file of the rel,
 * but just truncate it to zero length, and record a request to unlink it after
 * the next checkpoint.  Additional segments can be unlinked immediately,
 * however.  Leaving the empty file in place prevents that relfilenumber
 * from being reused.  The scenario this protects us from is:
 * 1. We delete a relation (and commit, and actually remove its file).
 * 2. We create a new relation, which by chance gets the same relfilenumber as
 *   the just-deleted one (OIDs must've wrapped around for that to happen).
 * 3. We crash before another checkpoint occurs.
 * During replay, we would delete the file and then recreate it, which is fine
 * if the contents of the file were repopulated by subsequent WAL entries.
 * But if we didn't WAL-log insertions, but instead relied on fsyncing the
 * file after populating it (as we do at wal_level=minimal), the contents of
 * the file would be lost forever.  By leaving the empty file until after the
 * next checkpoint, we prevent reassignment of the relfilenumber until it's
 * safe, because relfilenumber assignment skips over any existing file.
 *
 * Additional segments, if any, are truncated and then unlinked.  The reason
 * for truncating is that other backends may still hold open FDs for these at
 * the smgr level, so that the kernel can't remove the file yet.  We want to
 * reclaim the disk space right away despite that.
 *
 * We do not need to go through this dance for temp relations, though, because
 * we never make WAL entries for temp rels, and so a temp rel poses no threat
 * to the health of a regular rel that has taken over its relfilenumber.
 * The fact that temp rels and regular rels have different file naming
 * patterns provides additional safety.  Other backends shouldn't have open
 * FDs for them, either.
 *
 * We also don't do it while performing a binary upgrade.  There is no reuse
 * hazard in that case, since after a crash or even a simple ERROR, the
 * upgrade fails and the whole cluster must be recreated from scratch.
 * Furthermore, it is important to remove the files from disk immediately,
 * because we may be about to reuse the same relfilenumber.
 *
 * All the above applies only to the relation's main fork; other forks can
 * just be removed immediately, since they are not needed to prevent the
 * relfilenumber from being recycled.  Also, we do not carefully
 * track whether other forks have been created or not, but just attempt to
 * unlink them unconditionally; so we should never complain about ENOENT.
 *
 * If isRedo is true, it's unsurprising for the relation to be already gone.
 * Also, we should remove the file immediately instead of queuing a request
 * for later, since during redo there's no possibility of creating a
 * conflicting relation.
 *
 * Note: we currently just never warn about ENOENT at all.  We could warn in
 * the main-fork, non-isRedo case, but it doesn't seem worth the trouble.
 *
 * Note: any failure should be reported as WARNING not ERROR, because
 * we are usually not in a transaction anymore when this is called.
 */
export function mdunlink(rlocator: RelFileLocatorBackend, forknum: ForkNumber, isRedo: boolean): void {
  // Now do the per-fork work
  if ((forknum | 0) === InvalidForkNumber) {
    for (forknum = 0; (forknum | 0) <= MAX_FORKNUM; forknum++) {
      mdunlinkfork(setPlain(RelFileLocatorBackend.alloc(), rlocator, 16), forknum, isRedo);
    }
  } else {
    mdunlinkfork(setPlain(RelFileLocatorBackend.alloc(), rlocator, 16), forknum, isRedo);
  }
}

/** Truncate a file to release disk space. */
export function do_truncate(path: Ptr): number {
  let save_errno: number = 0;
  let ret: number = 0;
  ret = pg_truncate(path, 0);
  // Log a warning here to avoid repetition in callers.
  if (ret < 0 && errno !== ENOENT) {
    save_errno = errno;
    ereport(19, $c, 365, 'do_truncate')?.(errcode_for_file_access(), errmsg("could not truncate file \"%s\": %m", path));
    set_errno(save_errno);
  }
  return ret;
}

export function mdunlinkfork(rlocator: RelFileLocatorBackend, forknum: ForkNumber, isRedo: boolean): void {
  let ret: number = 0;
  let save_errno: number = 0;
  let path = RelPathStr.alloc();
  setPlain(path, GetRelationPath(rlocator.$m.getU32(rlocator.$o + 4 /* locator.dbOid */), rlocator.$m.getU32(rlocator.$o /* locator.spcOid */), rlocator.$m.getU32(rlocator.$o + 8 /* locator.relNumber */), rlocator.backend, forknum), 72);
  // Truncate and then unlink the first segment, or just register a request
  // to unlink it later, as described in the comments for mdunlink().
  if (isRedo || IsBinaryUpgrade || (forknum | 0) !== MAIN_FORKNUM || rlocator.backend !== -1) {
    if (rlocator.backend === -1) {
      // Prevent other backends' fds from holding on to the disk space
      ret = do_truncate(path.str);
      // Forget any pending sync requests for the first segment
      save_errno = errno;
      register_forget_request(setPlain(RelFileLocatorBackend.alloc(), rlocator, 16), forknum, 0); // first seg
      set_errno(save_errno);
    } else {
      ret = 0;
    }
    // Next unlink the file, unless it was already found to be missing
    if (ret >= 0 || errno !== ENOENT) {
      ret = unlink(path.str);
      if (ret < 0 && errno !== ENOENT) {
        save_errno = errno;
        ereport(19, $c, 410, 'mdunlinkfork')?.(errcode_for_file_access(), errmsg("could not remove file \"%s\": %m", path.str));
        set_errno(save_errno);
      }
    }
  } else {
    // Prevent other backends' fds from holding on to the disk space
    ret = do_truncate(path.str);
    // Register request to unlink first segment later
    save_errno = errno;
    register_unlink_segment(setPlain(RelFileLocatorBackend.alloc(), rlocator, 16), forknum, 0); // first seg
    set_errno(save_errno);
  }
  // Delete any additional segments.
  //
  // Note that because we loop until getting ENOENT, we will correctly
  // remove all inactive segments as well as active ones.  Ideally we'd
  // continue the loop until getting exactly that errno, but that risks an
  // infinite loop if the problem is directory-wide (for instance, if we
  // suddenly can't read the data directory itself).  We compromise by
  // continuing after a non-ENOENT truncate error, but stopping after any
  // unlink error.  If there is indeed a directory-wide problem, additional
  // unlink attempts wouldn't work anyway.
  if (ret >= 0 || errno !== ENOENT) {
    let segno: BlockNumber = 0;
    const segpath = MdPathStr.alloc();
    for (segno = 1; ; segno++) {
      pg_sprintf(segpath.str, "%s.%u", path.str, segno);
      if (rlocator.backend === -1) {
        // Prevent other backends' fds from holding on to the disk
        // space.  We're done if we see ENOENT, though.
        if (do_truncate(segpath.str) < 0 && errno === ENOENT) {
          break;
        }
        // Forget any pending sync requests for this segment before we
        // try to unlink.
        register_forget_request(setPlain(RelFileLocatorBackend.alloc(), rlocator, 16), forknum, segno);
      }
      if (unlink(segpath.str) < 0) {
        // ENOENT is expected after the last segment...
        if (errno !== ENOENT) {
          ereport(19, $c, 469, 'mdunlinkfork')?.(errcode_for_file_access(), errmsg("could not remove file \"%s\": %m", segpath.str));
        }
        break;
      }
    }
  }
}

/**
 * mdextend() -- Add a block to the specified relation.
 *
 * The semantics are nearly the same as mdwrite(): write at the
 * specified position.  However, this is to be used for the case of
 * extending a relation (i.e., blocknum is at or beyond the current
 * EOF).  Note that we assume writing a block beyond current EOF
 * causes intervening file space to become filled with zeroes.
 */
export function mdextend(reln: SMgrRelationData, forknum: ForkNumber, blocknum: BlockNumber, buffer: any, skipFsync: boolean): void {
  let seekpos: number = 0;
  let nbytes: number = 0;
  let v: MdfdVec = null;
  // If this build supports direct I/O, the buffer must be I/O aligned.
  // This assert is too expensive to have on normally ...
  // If a relation manages to grow to 2^32-1 blocks, refuse to extend it any
  // more --- we mustn't create a block whose number actually is
  // InvalidBlockNumber.  (Note that this failure should be unreachable
  // because of upstream checks in bufmgr.c.)
  if (blocknum === InvalidBlockNumber) {
    throw ereport(21, $c, 511, 'mdextend')(errcode(261), errmsg("cannot extend file \"%s\" beyond %u blocks", GetRelationPath(reln.smgr_rlocator.dbOid, reln.smgr_rlocator.spcOid, reln.smgr_rlocator.relNumber, reln.smgr_rlocator.backend, forknum).str, 0xffffffff));
  }
  v = _mdfd_getseg(reln, forknum, blocknum, skipFsync, EXTENSION_CREATE);
  seekpos = BLCKSZ * (blocknum % RELSEG_SIZE);
  if ((nbytes = FileWrite(v.mdfd_vfd, buffer, BLCKSZ, seekpos, WAIT_EVENT_DATA_FILE_EXTEND) | 0) !== BLCKSZ) {
    if (nbytes < 0) {
      throw ereport(21, $c, 526, 'mdextend')(errcode_for_file_access(), errmsg("could not extend file \"%s\": %m", FilePathName(v.mdfd_vfd)), errhint("Check free disk space."));
    }
    // short write: complain appropriately
    throw ereport(21, $c, 532, 'mdextend')(errcode(4293), errmsg("could not extend file \"%s\": wrote only %d of %d bytes at block %u", FilePathName(v.mdfd_vfd), nbytes, 8192, blocknum), errhint("Check free disk space."));
  }
  if (!skipFsync && reln.smgr_rlocator.backend === -1) {
    register_dirty_segment(reln, forknum, v);
  }
}

/**
 * mdzeroextend() -- Add new zeroed out blocks to the specified relation.
 *
 * Similar to mdextend(), except the relation can be extended by multiple
 * blocks at once and the added blocks will be filled with zeroes.
 */
export function mdzeroextend(reln: SMgrRelationData, forknum: ForkNumber, blocknum: BlockNumber, nblocks: number, skipFsync: boolean): void {
  let v: MdfdVec = null;
  let curblocknum: BlockNumber = blocknum;
  let remblocks: number = nblocks;
  // This assert is too expensive to have on normally ...
  // If a relation manages to grow to 2^32-1 blocks, refuse to extend it any
  // more --- we mustn't create a block whose number actually is
  // InvalidBlockNumber or larger.
  if (BigInt.asUintN(64, BigInt(blocknum) + BigInt.asUintN(64, BigInt(nblocks))) >= 4294967295n) {
    throw ereport(21, $c, 573, 'mdzeroextend')(errcode(261), errmsg("cannot extend file \"%s\" beyond %u blocks", GetRelationPath(reln.smgr_rlocator.dbOid, reln.smgr_rlocator.spcOid, reln.smgr_rlocator.relNumber, reln.smgr_rlocator.backend, forknum).str, 0xffffffff));
  }
  while (remblocks > 0) {
    const segstartblock: BlockNumber = curblocknum % RELSEG_SIZE;
    const seekpos: number = BLCKSZ * segstartblock;
    let numblocks: number = 0;
    if ((segstartblock + (remblocks >>> 0)) >>> 0 > RELSEG_SIZE) {
      numblocks = (RELSEG_SIZE - segstartblock) >>> 0 | 0;
    } else {
      numblocks = remblocks;
    }
    v = _mdfd_getseg(reln, forknum, curblocknum, skipFsync, EXTENSION_CREATE);
    // If available and useful, use posix_fallocate() (via
    // FileFallocate()) to extend the relation. That's often more
    // efficient than using write(), as it commonly won't cause the kernel
    // to allocate page cache space for the extended pages.
    //
    // However, we don't use FileFallocate() for small extensions, as it
    // defeats delayed allocation on some filesystems. Not clear where
    // that decision should be made though? For now just use a cutoff of
    // 8, anything between 4 and 8 worked OK in some local testing.
    if (numblocks > 8 && file_extend_method !== FILE_EXTEND_METHOD_WRITE_ZEROS) {
      const ret: number = 0;
      {
        throw elog(21, $c, 621, 'mdzeroextend')("unsupported file_extend_method: %d", file_extend_method);
      }
      if (ret !== 0) {
        throw ereport(21, $c, 626, 'mdzeroextend')(errcode_for_file_access(), errmsg("could not extend file \"%s\" with FileFallocate(): %m", FilePathName(v.mdfd_vfd)), errhint("Check free disk space."));
      }
    } else {
      let ret: number = 0;
      // Even if we don't want to use fallocate, we can still extend a
      // bit more efficiently than writing each 8kB block individually.
      // pg_pwrite_zeros() (via FileZero()) uses pg_pwritev_with_retry()
      // to avoid multiple writes or needing a zeroed buffer for the
      // whole length of the extension.
      ret = FileZero(v.mdfd_vfd, seekpos, BLCKSZ * numblocks, WAIT_EVENT_DATA_FILE_EXTEND);
      if (ret < 0) {
        throw ereport(21, $c, 648, 'mdzeroextend')(errcode_for_file_access(), errmsg("could not extend file \"%s\": %m", FilePathName(v.mdfd_vfd)), errhint("Check free disk space."));
      }
    }
    if (!skipFsync && reln.smgr_rlocator.backend === -1) {
      register_dirty_segment(reln, forknum, v);
    }
    remblocks -= numblocks;
    curblocknum = (curblocknum + (numblocks >>> 0)) >>> 0;
  }
}

/**
 * mdopenfork() -- Open one fork of the specified relation.
 *
 * Note we only open the first segment, when there are multiple segments.
 *
 * If first segment is not present, either ereport or return NULL according
 * to "behavior".  We treat EXTENSION_CREATE the same as EXTENSION_FAIL;
 * EXTENSION_CREATE means it's OK to extend an existing relation, not to
 * invent one out of whole cloth.
 */
export function mdopenfork(reln: SMgrRelationData, forknum: ForkNumber, behavior: number): MdfdVec {
  let mdfd: MdfdVec = null;
  let fd: File = 0;
  // No work if already open
  if (reln.md_num_open_segs[forknum] > 0) {
    return reln.md_seg_fds[forknum];
  }
  let path = RelPathStr.alloc();
  setPlain(path, GetRelationPath(reln.smgr_rlocator.dbOid, reln.smgr_rlocator.spcOid, reln.smgr_rlocator.relNumber, reln.smgr_rlocator.backend, forknum), 72);
  fd = PathNameOpenFile(path.str, _mdfd_open_flags());
  if (fd < 0) {
    if ((behavior & EXTENSION_RETURN_NULL) !== 0 && errno === 2) {
      return null;
    }
    throw ereport(21, $c, 695, 'mdopenfork')(errcode_for_file_access(), errmsg("could not open file \"%s\": %m", path.str));
  }
  _fdvec_resize(reln, forknum, 1);
  mdfd = reln.md_seg_fds[forknum];
  mdfd.mdfd_vfd = fd;
  mdfd.mdfd_segno = 0;
  return mdfd;
}

/** mdopen() -- Initialize newly-opened relation. */
export function mdopen(reln: SMgrRelationData): void {
  // mark it not open
  for (let forknum: number = 0; forknum <= MAX_FORKNUM; forknum++) {
    reln.md_num_open_segs[forknum] = 0;
  }
}

/** mdclose() -- Close the specified relation, if it isn't closed already. */
export function mdclose(reln: SMgrRelationData, forknum: ForkNumber): void {
  let nopensegs: number = reln.md_num_open_segs[forknum];
  // No work if already closed
  if (nopensegs === 0) {
    return;
  }
  // close segments starting from the end
  while (nopensegs > 0) {
    const v: MdfdVec = MdfdVec.at(reln.md_seg_fds[forknum], nopensegs - 1);
    FileClose(v.mdfd_vfd);
    _fdvec_resize(reln, forknum, nopensegs - 1);
    nopensegs--;
  }
}

/** mdprefetch() -- Initiate asynchronous read of the specified blocks of a relation */
export function mdprefetch(reln: SMgrRelationData, forknum: ForkNumber, blocknum: BlockNumber, nblocks: number): boolean {
  // USE_PREFETCH
  return true;
}

/**
 * Convert an array of buffer address into an array of iovec objects, and
 * return the number that were required.  'iov' must have enough space for up
 * to 'nblocks' elements, but the number used may be less depending on
 * merging.  In the case of a run of fully contiguous buffers, a single iovec
 * will be populated that can be handled as a plain non-vectored I/O.
 */
export function buffers_to_iovec(iov: iovec, buffers: Arr<any>, nblocks: number): number {
  let iovp: iovec = null;
  let iovcnt: number = 0;
  // If this build supports direct I/O, buffers must be I/O aligned.
  for (let i: number = 0; i < nblocks; ++i) {
  }
  // Start the first iovec off with the first buffer.
  iovp = iov;
  iovp.iov_base = buffers[0];
  iovp.iov_len = BLCKSZ;
  iovcnt = 1;
  // Try to merge the rest.
  for (let i: number = 1; i < nblocks; ++i) {
    const buffer: any = buffers[i];
    if (samePtr(iovp.iov_base.$add(iovp.iov_len), buffer)) {
      // Contiguous with the last iovec.
      iovp.iov_len += 8192;
    } else {
      // Need a new iovec.
      iovp = iovec.at(iovp, 1);
      iovp.iov_base = buffer;
      iovp.iov_len = BLCKSZ;
      iovcnt++;
    }
  }
  return iovcnt;
}

/**
 * mdmaxcombine() -- Return the maximum number of total blocks that can be
 *        combined with an IO starting at blocknum.
 */
export function mdmaxcombine(reln: SMgrRelationData, forknum: ForkNumber, blocknum: BlockNumber): number {
  let segoff: BlockNumber = 0;
  segoff = blocknum % RELSEG_SIZE;
  return (RELSEG_SIZE - segoff) >>> 0;
}

/** mdreadv() -- Read the specified blocks from a relation. */
export function mdreadv(reln: SMgrRelationData, forknum: ForkNumber, blocknum: BlockNumber, buffers_in: Arr<any>, nblocks: BlockNumber): void {
  let buffers$ = buffers_in, buffers = 0;
  while (nblocks > 0) {
    let iovcnt: number = 0;
    let seekpos: number = 0;
    let nbytes: number = 0;
    let v: MdfdVec = null;
    let nblocks_this_segment: BlockNumber = 0;
    let transferred_this_segment: number = 0;
    let size_this_segment: number = 0;
    v = _mdfd_getseg(reln, forknum, blocknum, false, EXTENSION_FAIL | EXTENSION_CREATE_RECOVERY);
    seekpos = BLCKSZ * (blocknum % RELSEG_SIZE);
    nblocks_this_segment = nblocks < (131072 - blocknum % 131072) >>> 0 ? nblocks : (131072 - blocknum % 131072) >>> 0;
    nblocks_this_segment = (nblocks_this_segment < 128 ? nblocks_this_segment : 128) >>> 0;
    if (nblocks_this_segment !== nblocks) {
      throw elog(21, $c, 886, 'mdreadv')("read crosses segment boundary");
    }
    const iov = iovec.array(128);
    iovcnt = buffers_to_iovec(iov, subArr(buffers$, buffers), nblocks_this_segment | 0);
    size_this_segment = Math.imul(nblocks_this_segment, BLCKSZ) >>> 0;
    transferred_this_segment = 0;
    // Inner loop to continue after a short read.  We'll keep going until
    // we hit EOF rather than assuming that a short read means we hit the
    // end.
    for (;;) {
      nbytes = FileReadV(v.mdfd_vfd, iov, iovcnt, seekpos, WAIT_EVENT_DATA_FILE_READ) | 0;
      if (nbytes < 0) {
        throw ereport(21, $c, 919, 'mdreadv')(errcode_for_file_access(), errmsg("could not read blocks %u..%u in file \"%s\": %m", blocknum, (((blocknum + nblocks_this_segment) >>> 0) - 1) >>> 0, FilePathName(v.mdfd_vfd)));
      }
      if (nbytes === 0) {
        // We are at or past EOF, or we read a partial block at EOF.
        // Normally this is an error; upper levels should never try to
        // read a nonexistent block.  However, if zero_damaged_pages
        // is ON or we are InRecovery, we should instead return zeroes
        // without complaining.  This allows, for example, the case of
        // trying to update a block that was later truncated away.
        //
        // NB: We think that this codepath is unreachable in recovery
        // and incomplete with zero_damaged_pages, as missing segments
        // are not created. Putting blocks into the buffer-pool that
        // do not exist on disk is rather problematic, as it will not
        // be found by scans that rely on smgrnblocks(), as they are
        // beyond EOF. It also can cause weird problems with relation
        // extension, as relation extension does not expect blocks
        // beyond EOF to exist.
        //
        // Therefore we do not want to copy the logic into
        // mdstartreadv(), where it would have to be more complicated
        // due to potential differences in the zero_damaged_pages
        // setting between the definer and completor of IO.
        //
        // For PG 18, we are putting an Assert(false) in mdreadv()
        // (triggering failures in assertion-enabled builds, but
        // continuing to work in production builds). Afterwards we
        // plan to remove this code entirely.
        if (zero_damaged_pages || InRecovery) { // see comment above
          for (let i: BlockNumber = Math.trunc(transferred_this_segment / BLCKSZ) >>> 0; i < nblocks_this_segment; ++i) {
            fillAs(buffers$[buffers + i], "any", 0, BLCKSZ);
          }
          break;
        } else {
          throw ereport(21, $c, 966, 'mdreadv')(errcode(16779816), errmsg("could not read blocks %u..%u in file \"%s\": read only %zu of %zu bytes", blocknum, (((blocknum + nblocks_this_segment) >>> 0) - 1) >>> 0, FilePathName(v.mdfd_vfd), transferred_this_segment, size_this_segment));
        }
      }
      // One loop should usually be enough.
      transferred_this_segment += nbytes;
      if (transferred_this_segment === size_this_segment) {
        break;
      }
      // Adjust position and vectors after a short read.
      seekpos += nbytes;
      iovcnt = compute_remaining_iovec(iov, iov, iovcnt, nbytes);
    }
    nblocks = (nblocks - nblocks_this_segment) >>> 0;
    buffers += nblocks_this_segment;
    blocknum = (blocknum + nblocks_this_segment) >>> 0;
  }
}

/** mdstartreadv() -- Asynchronous version of mdreadv(). */
export function mdstartreadv(ioh: PgAioHandle, reln: SMgrRelationData, forknum: ForkNumber, blocknum: BlockNumber, buffers: Arr<any>, nblocks: BlockNumber): void {
  let seekpos: number = 0;
  let v: MdfdVec = null;
  let nblocks_this_segment: BlockNumber = 0;
  const iov = [null] as Arr<iovec>;
  let iovcnt: number = 0;
  let ret: number = 0;
  v = _mdfd_getseg(reln, forknum, blocknum, false, EXTENSION_FAIL | EXTENSION_CREATE_RECOVERY);
  seekpos = BLCKSZ * (blocknum % RELSEG_SIZE);
  nblocks_this_segment = nblocks < (131072 - blocknum % 131072) >>> 0 ? nblocks : (131072 - blocknum % 131072) >>> 0;
  if (nblocks_this_segment !== nblocks) {
    throw elog(21, $c, 1020, 'mdstartreadv')("read crossing segment boundary");
  }
  iovcnt = pgaio_io_get_iovec(ioh, iov);
  iovcnt = buffers_to_iovec(iov[0], buffers, nblocks_this_segment | 0);
  if ((io_direct_flags & IO_DIRECT_DATA) === 0) {
    pgaio_io_set_flag(ioh, PGAIO_HF_BUFFERED);
  }
  pgaio_io_set_target_smgr(ioh, reln, forknum, blocknum, nblocks | 0, false);
  pgaio_io_register_callbacks(ioh, PGAIO_HCB_MD_READV, 0);
  ret = FileStartReadV(ioh, v.mdfd_vfd, iovcnt, seekpos, WAIT_EVENT_DATA_FILE_READ);
  if (ret !== 0) {
    throw ereport(21, $c, 1043, 'mdstartreadv')(errcode_for_file_access(), errmsg("could not start reading blocks %u..%u in file \"%s\": %m", blocknum, (((blocknum + nblocks_this_segment) >>> 0) - 1) >>> 0, FilePathName(v.mdfd_vfd)));
  }
  // The error checks corresponding to the post-read checks in mdreadv() are
  // in md_readv_complete().
  //
  // However we chose, at least for now, to not implement the
  // zero_damaged_pages logic present in mdreadv(). As outlined in mdreadv()
  // that logic is rather problematic, and we want to get rid of it. Here
  // equivalent logic would have to be more complicated due to potential
  // differences in the zero_damaged_pages setting between the definer and
  // completor of IO.
}

/**
 * mdwritev() -- Write the supplied blocks at the appropriate location.
 *
 * This is to be used only for updating already-existing blocks of a
 * relation (ie, those before the current EOF).  To extend a relation,
 * use mdextend().
 */
export function mdwritev(reln: SMgrRelationData, forknum: ForkNumber, blocknum: BlockNumber, buffers_in: Arr<any>, nblocks: BlockNumber, skipFsync: boolean): void {
  let buffers$ = buffers_in, buffers = 0;
  // This assert is too expensive to have on normally ...
  while (nblocks > 0) {
    let iovcnt: number = 0;
    let seekpos: number = 0;
    let nbytes: number = 0;
    let v: MdfdVec = null;
    let nblocks_this_segment: BlockNumber = 0;
    let transferred_this_segment: number = 0;
    let size_this_segment: number = 0;
    v = _mdfd_getseg(reln, forknum, blocknum, skipFsync, EXTENSION_FAIL | EXTENSION_CREATE_RECOVERY);
    seekpos = BLCKSZ * (blocknum % RELSEG_SIZE);
    nblocks_this_segment = nblocks < (131072 - blocknum % 131072) >>> 0 ? nblocks : (131072 - blocknum % 131072) >>> 0;
    nblocks_this_segment = (nblocks_this_segment < 128 ? nblocks_this_segment : 128) >>> 0;
    if (nblocks_this_segment !== nblocks) {
      throw elog(21, $c, 1103, 'mdwritev')("write crosses segment boundary");
    }
    const iov = iovec.array(128);
    iovcnt = buffers_to_iovec(iov, subArr(buffers$, buffers), nblocks_this_segment | 0);
    size_this_segment = Math.imul(nblocks_this_segment, BLCKSZ) >>> 0;
    transferred_this_segment = 0;
    // Inner loop to continue after a short write.  If the reason is that
    // we're out of disk space, a future attempt should get an ENOSPC
    // error from the kernel.
    for (;;) {
      nbytes = FileWriteV(v.mdfd_vfd, iov, iovcnt, seekpos, WAIT_EVENT_DATA_FILE_WRITE) | 0;
      if (nbytes < 0) {
        const enospc: boolean = errno === ENOSPC;
        throw ereport(21, $c, 1139, 'mdwritev')(errcode_for_file_access(), errmsg("could not write blocks %u..%u in file \"%s\": %m", blocknum, (((blocknum + nblocks_this_segment) >>> 0) - 1) >>> 0, FilePathName(v.mdfd_vfd)), enospc ? errhint("Check free disk space.") : 0);
      }
      // One loop should usually be enough.
      transferred_this_segment += nbytes;
      if (transferred_this_segment === size_this_segment) {
        break;
      }
      // Adjust position and iovecs after a short write.
      seekpos += nbytes;
      iovcnt = compute_remaining_iovec(iov, iov, iovcnt, nbytes);
    }
    if (!skipFsync && reln.smgr_rlocator.backend === -1) {
      register_dirty_segment(reln, forknum, v);
    }
    nblocks = (nblocks - nblocks_this_segment) >>> 0;
    buffers += nblocks_this_segment;
    blocknum = (blocknum + nblocks_this_segment) >>> 0;
  }
}

/**
 * mdwriteback() -- Tell the kernel to write pages back to storage.
 *
 * This accepts a range of blocks because flushing several pages at once is
 * considerably more efficient than doing so individually.
 */
export function mdwriteback(reln: SMgrRelationData, forknum: ForkNumber, blocknum: BlockNumber, nblocks: BlockNumber): void {
  // Issue flush requests in as few requests as possible; have to split at
  // segment boundaries though, since those are actually separate files.
  while (nblocks > 0) {
    let nflush: BlockNumber = nblocks;
    let seekpos: number = 0;
    let v: MdfdVec = null;
    let segnum_start: number = 0;
    let segnum_end: number = 0;
    v = _mdfd_getseg(reln, forknum, blocknum, true, EXTENSION_DONT_OPEN);
    // not used
    // We might be flushing buffers of already removed relations, that's
    // ok, just ignore that case.  If the segment file wasn't open already
    // (ie from a recent mdwrite()), then we don't want to re-open it, to
    // avoid a race with PROCSIGNAL_BARRIER_SMGRRELEASE that might leave
    // us with a descriptor to a file that is about to be unlinked.
    if (v === null) {
      return;
    }
    // compute offset inside the current segment
    segnum_start = (blocknum / RELSEG_SIZE) >>> 0 | 0;
    // compute number of desired writes within the current segment
    segnum_end = (((((blocknum + nblocks) >>> 0) - 1) >>> 0) / RELSEG_SIZE) >>> 0 | 0;
    if (segnum_start !== segnum_end) {
      nflush = (RELSEG_SIZE - blocknum % RELSEG_SIZE) >>> 0;
    }
    seekpos = BLCKSZ * (blocknum % RELSEG_SIZE);
    FileWriteback(v.mdfd_vfd, seekpos, BLCKSZ * nflush, WAIT_EVENT_DATA_FILE_FLUSH);
    nblocks = (nblocks - nflush) >>> 0;
    blocknum = (blocknum + nflush) >>> 0;
  }
}

/**
 * mdnblocks() -- Get the number of blocks stored in a relation.
 *
 * Important side effect: all active segments of the relation are opened
 * and added to the md_seg_fds array.  If this routine has not been
 * called, then only segments up to the last one actually touched
 * are present in the array.
 */
export function mdnblocks(reln: SMgrRelationData, forknum: ForkNumber): BlockNumber {
  let v: MdfdVec = null;
  let nblocks: BlockNumber = 0;
  let segno: BlockNumber = 0;
  mdopenfork(reln, forknum, EXTENSION_FAIL);
  // mdopen has opened the first segment
  // Start from the last open segments, to avoid redundant seeks.  We have
  // previously verified that these segments are exactly RELSEG_SIZE long,
  // and it's useless to recheck that each time.
  //
  // NOTE: this assumption could only be wrong if another backend has
  // truncated the relation.  We rely on higher code levels to handle that
  // scenario by closing and re-opening the md fd, which is handled via
  // relcache flush.  (Since the checkpointer doesn't participate in
  // relcache flush, it could have segment entries for inactive segments;
  // that's OK because the checkpointer never needs to compute relation
  // size.)
  segno = reln.md_num_open_segs[forknum] - 1 >>> 0;
  v = MdfdVec.at(reln.md_seg_fds[forknum], segno);
  for (;;) {
    nblocks = _mdnblocks(reln, forknum, v);
    if (nblocks > RELSEG_SIZE) {
      throw elog(22, $c, 1266, 'mdnblocks')("segment too big");
    }
    if (nblocks < RELSEG_SIZE) {
      return ((Math.imul(segno, RELSEG_SIZE) >>> 0) + nblocks) >>> 0;
    }
    // If segment is exactly RELSEG_SIZE, advance to next one.
    segno = (segno + 1) >>> 0;
    // We used to pass O_CREAT here, but that has the disadvantage that it
    // might create a segment which has vanished through some operating
    // system misadventure.  In such a case, creating the segment here
    // undermines _mdfd_getseg's attempts to notice and report an error
    // upon access to a missing segment.
    v = _mdfd_openseg(reln, forknum, segno, 0);
    if (v === null) {
      return Math.imul(segno, RELSEG_SIZE) >>> 0;
    }
  }
}

/**
 * mdtruncate() -- Truncate relation to specified number of blocks.
 *
 * Guaranteed not to allocate memory, so it can be used in a critical section.
 * Caller must have called smgrnblocks() to obtain curnblk while holding a
 * sufficient lock to prevent a change in relation size, and not used any smgr
 * functions for this relation or handled interrupts in between.  This makes
 * sure we have opened all active segments, so that truncate loop will get
 * them all!
 *
 * If nblocks > curnblk, the request is ignored when we are InRecovery,
 * otherwise, an error is raised.
 */
export function mdtruncate(reln: SMgrRelationData, forknum: ForkNumber, curnblk: BlockNumber, nblocks: BlockNumber): void {
  let priorblocks: BlockNumber = 0;
  let curopensegs: number = 0;
  if (nblocks > curnblk) {
    // Bogus request ... but no complaint if InRecovery
    if (InRecovery) {
      return;
    }
    throw ereport(21, $c, 1313, 'mdtruncate')(errmsg("could not truncate file \"%s\" to %u blocks: it's only %u blocks now", GetRelationPath(reln.smgr_rlocator.dbOid, reln.smgr_rlocator.spcOid, reln.smgr_rlocator.relNumber, reln.smgr_rlocator.backend, forknum).str, nblocks, curnblk));
  }
  if (nblocks === curnblk) {
    return; // no work
  }
  // Truncate segments, starting at the last one. Starting at the end makes
  // managing the memory for the fd array easier, should there be errors.
  curopensegs = reln.md_num_open_segs[forknum];
  while (curopensegs > 0) {
    let v: MdfdVec = null;
    priorblocks = (curopensegs - 1) * RELSEG_SIZE >>> 0;
    v = MdfdVec.at(reln.md_seg_fds[forknum], curopensegs - 1);
    if (priorblocks > nblocks) {
      // This segment is no longer active. We truncate the file, but do
      // not delete it, for reasons explained in the header comments.
      if (FileTruncate(v.mdfd_vfd, 0, WAIT_EVENT_DATA_FILE_TRUNCATE) < 0) {
        throw ereport(21, $c, 1341, 'mdtruncate')(errcode_for_file_access(), errmsg("could not truncate file \"%s\": %m", FilePathName(v.mdfd_vfd)));
      }
      if (reln.smgr_rlocator.backend === -1) {
        register_dirty_segment(reln, forknum, v);
      }
      // we never drop the 1st segment
      FileClose(v.mdfd_vfd);
      _fdvec_resize(reln, forknum, curopensegs - 1);
    } else if ((priorblocks + RELSEG_SIZE) >>> 0 > nblocks) {
      // This is the last segment we want to keep. Truncate the file to
      // the right length. NOTE: if nblocks is exactly a multiple K of
      // RELSEG_SIZE, we will truncate the K+1st segment to 0 length but
      // keep it. This adheres to the invariant given in the header
      // comments.
      const lastsegblocks: BlockNumber = (nblocks - priorblocks) >>> 0;
      if (FileTruncate(v.mdfd_vfd, lastsegblocks * BLCKSZ, WAIT_EVENT_DATA_FILE_TRUNCATE) < 0) {
        throw ereport(21, $c, 1367, 'mdtruncate')(errcode_for_file_access(), errmsg("could not truncate file \"%s\" to %u blocks: %m", FilePathName(v.mdfd_vfd), nblocks));
      }
      if (reln.smgr_rlocator.backend === -1) {
        register_dirty_segment(reln, forknum, v);
      }
    } else {
      // We still need this segment, so nothing to do for this and any
      // earlier segment.
      break;
    }
    curopensegs--;
  }
}

/** mdregistersync() -- Mark whole relation as needing fsync */
export function mdregistersync(reln: SMgrRelationData, forknum: ForkNumber): void {
  let segno: number = 0;
  let min_inactive_seg: number = 0;
  // NOTE: mdnblocks makes sure we have opened all active segments, so that
  // the loop below will get them all!
  mdnblocks(reln, forknum);
  min_inactive_seg = segno = reln.md_num_open_segs[forknum];
  // Temporarily open inactive segments, then close them after sync.  There
  // may be some inactive segments left opened after error, but that is
  // harmless.  We don't bother to clean them up and take a risk of further
  // trouble.  The next mdclose() will soon close them.
  while (_mdfd_openseg(reln, forknum, segno >>> 0, 0) !== null) {
    segno++;
  }
  while (segno > 0) {
    const v: MdfdVec = MdfdVec.at(reln.md_seg_fds[forknum], segno - 1);
    register_dirty_segment(reln, forknum, v);
    // Close inactive segments immediately
    if (segno > min_inactive_seg) {
      FileClose(v.mdfd_vfd);
      _fdvec_resize(reln, forknum, segno - 1);
    }
    segno--;
  }
}

/**
 * mdimmedsync() -- Immediately sync a relation to stable storage.
 *
 * Note that only writes already issued are synced; this routine knows
 * nothing of dirty buffers that may exist inside the buffer manager.  We
 * sync active and inactive segments; smgrDoPendingSyncs() relies on this.
 * Consider a relation skipping WAL.  Suppose a checkpoint syncs blocks of
 * some segment, then mdtruncate() renders that segment inactive.  If we
 * crash before the next checkpoint syncs the newly-inactive segment, that
 * segment may survive recovery, reintroducing unwanted data into the table.
 */
export function mdimmedsync(reln: SMgrRelationData, forknum: ForkNumber): void {
  let segno: number = 0;
  let min_inactive_seg: number = 0;
  // NOTE: mdnblocks makes sure we have opened all active segments, so that
  // the loop below will get them all!
  mdnblocks(reln, forknum);
  min_inactive_seg = segno = reln.md_num_open_segs[forknum];
  // Temporarily open inactive segments, then close them after sync.  There
  // may be some inactive segments left opened after fsync() error, but that
  // is harmless.  We don't bother to clean them up and take a risk of
  // further trouble.  The next mdclose() will soon close them.
  while (_mdfd_openseg(reln, forknum, segno >>> 0, 0) !== null) {
    segno++;
  }
  while (segno > 0) {
    const v: MdfdVec = MdfdVec.at(reln.md_seg_fds[forknum], segno - 1);
    // fsyncs done through mdimmedsync() should be tracked in a separate
    // IOContext than those done through mdsyncfiletag() to differentiate
    // between unavoidable client backend fsyncs (e.g. those done during
    // index build) and those which ideally would have been done by the
    // checkpointer. Since other IO operations bypassing the buffer
    // manager could also be tracked in such an IOContext, wait until
    // these are also tracked to track immediate fsyncs.
    if (FileSync(v.mdfd_vfd, WAIT_EVENT_DATA_FILE_IMMEDIATE_SYNC) < 0) {
      ereport(data_sync_elevel(21), $c, 1478, 'mdimmedsync')?.(errcode_for_file_access(), errmsg("could not fsync file \"%s\": %m", FilePathName(v.mdfd_vfd)));
    }
    // Close inactive segments immediately
    if (segno > min_inactive_seg) {
      FileClose(v.mdfd_vfd);
      _fdvec_resize(reln, forknum, segno - 1);
    }
    segno--;
  }
}

export function mdfd(reln: SMgrRelationData, forknum: ForkNumber, blocknum: BlockNumber, off: Arr<number>): number {
  let v: MdfdVec = mdopenfork(reln, forknum, EXTENSION_FAIL);
  v = _mdfd_getseg(reln, forknum, blocknum, false, EXTENSION_FAIL);
  off[0] = BLCKSZ * (blocknum % RELSEG_SIZE) >>> 0;
  return FileGetRawDesc(v.mdfd_vfd);
}

/**
 * register_dirty_segment() -- Mark a relation segment as needing fsync
 *
 * If there is a local pending-ops table, just make an entry in it for
 * ProcessSyncRequests to process later.  Otherwise, try to pass off the
 * fsync request to the checkpointer process.  If that fails, just do the
 * fsync locally before returning (we hope this will not happen often
 * enough to be a performance problem).
 */
export function register_dirty_segment(reln: SMgrRelationData, forknum: ForkNumber, seg: MdfdVec): void {
  const tag = FileTag.alloc();
  memset(tag, 0, FileTag.$size), tag.handler = SYNC_HANDLER_MD, setPlain(tag.rlocator, reln.smgr_rlocator, 12), tag.forknum = toInt16(forknum), tag.segno = BigInt(seg.mdfd_segno);
  // Temp relations should never be fsync'd
  if (!RegisterSyncRequest(tag, SYNC_REQUEST, false)) { // retryOnError
    ereport(14, $c, 1532, 'register_dirty_segment')?.(errmsg_internal("could not forward fsync request because request queue is full"));
    let io_start = new instr_time();
    io_start.$set(pgstat_prepare_io_time(track_io_timing));
    if (FileSync(seg.mdfd_vfd, WAIT_EVENT_DATA_FILE_SYNC) < 0) {
      ereport(data_sync_elevel(21), $c, 1538, 'register_dirty_segment')?.(errcode_for_file_access(), errmsg("could not fsync file \"%s\": %m", FilePathName(seg.mdfd_vfd)));
    }
    // We have no way of knowing if the current IOContext is
    // IOCONTEXT_NORMAL or IOCONTEXT_[BULKREAD, BULKWRITE, VACUUM] at this
    // point, so count the fsync as being in the IOCONTEXT_NORMAL
    // IOContext. This is probably okay, because the number of backend
    // fsyncs doesn't say anything about the efficacy of the
    // BufferAccessStrategy. And counting both fsyncs done in
    // IOCONTEXT_NORMAL and IOCONTEXT_[BULKREAD, BULKWRITE, VACUUM] under
    // IOCONTEXT_NORMAL is likely clearer when investigating the number of
    // backend fsyncs.
    pgstat_count_io_op_time(IOOBJECT_RELATION, IOCONTEXT_NORMAL, IOOP_FSYNC, io_start.$clone(), 1, 0);
  }
}

/** register_unlink_segment() -- Schedule a file to be deleted after next checkpoint */
export function register_unlink_segment(rlocator: RelFileLocatorBackend, forknum: ForkNumber, segno: BlockNumber): void {
  const tag = FileTag.alloc();
  memset(tag, 0, FileTag.$size), tag.handler = SYNC_HANDLER_MD, setPlain(tag.rlocator, rlocator, 12), tag.forknum = toInt16(forknum), tag.segno = BigInt(segno);
  // Should never be used with temp relations
  RegisterSyncRequest(tag, SYNC_UNLINK_REQUEST, true); // retryOnError
}

/** register_forget_request() -- forget any fsyncs for a relation fork's segment */
export function register_forget_request(rlocator: RelFileLocatorBackend, forknum: ForkNumber, segno: BlockNumber): void {
  const tag = FileTag.alloc();
  memset(tag, 0, FileTag.$size), tag.handler = SYNC_HANDLER_MD, setPlain(tag.rlocator, rlocator, 12), tag.forknum = toInt16(forknum), tag.segno = BigInt(segno);
  RegisterSyncRequest(tag, SYNC_FORGET_REQUEST, true); // retryOnError
}

/** ForgetDatabaseSyncRequests -- forget any fsyncs and unlinks for a DB */
export function ForgetDatabaseSyncRequests(dbid: Oid): void {
  const rlocator = RelFileLocator.alloc();
  rlocator.dbOid = dbid;
  rlocator.spcOid = 0;
  rlocator.relNumber = 0;
  const tag = FileTag.alloc();
  memset(tag, 0, FileTag.$size), tag.handler = SYNC_HANDLER_MD, setPlain(tag.rlocator, rlocator, 12), tag.forknum = InvalidForkNumber, tag.segno = 4294967295n;
  RegisterSyncRequest(tag, SYNC_FILTER_REQUEST, true); // retryOnError
}

/** DropRelationFiles -- drop files of all given relations */
export function DropRelationFiles(delrels: RelFileLocator, ndelrels: number, isRedo: boolean): void {
  let srels: Arr<SMgrRelationData> = null;
  let i: number = 0;
  srels = newArray(ndelrels, null);
  for (i = 0; i < ndelrels; i++) {
    const srel: SMgrRelationData = smgropen(setPlain(RelFileLocator.alloc(), RelFileLocator.at(delrels, i), 12), -1);
    if (isRedo) {
      let fork: ForkNumber = 0;
      for (fork = 0; (fork | 0) <= MAX_FORKNUM; fork++) {
        XLogDropRelation(setPlain(RelFileLocator.alloc(), RelFileLocator.at(delrels, i), 12), fork);
      }
    }
    srels[i] = srel;
  }
  smgrdounlinkall(srels, ndelrels, isRedo);
  for (i = 0; i < ndelrels; i++) {
    smgrclose(srels[i]);
  }
  pfree(srels);
}

/** _fdvec_resize() -- Resize the fork's open segments array */
export function _fdvec_resize(reln: SMgrRelationData, forknum: ForkNumber, nseg: number): void {
  if (nseg === 0) {
    if (reln.md_num_open_segs[forknum] > 0) {
      pfree(reln.md_seg_fds[forknum]);
      reln.md_seg_fds[forknum] = null;
    }
  } else if (reln.md_num_open_segs[forknum] === 0) {
    reln.md_seg_fds[forknum] = allocObjs(MdfdVec, nseg);
  } else if (nseg > reln.md_num_open_segs[forknum]) {
    // It doesn't seem worthwhile complicating the code to amortize
    // repalloc() calls.  Those are far faster than PathNameOpenFile() or
    // FileClose(), and the memory context internally will sometimes avoid
    // doing an actual reallocation.
    reln.md_seg_fds[forknum] = reallocOf(reln.md_seg_fds[forknum], MdfdVec, MdfdVec.$size * nseg);
  }
  // We don't reallocate a smaller array, because we want mdtruncate()
  // to be able to promise that it won't allocate memory, so that it is
  // allowed in a critical section.  This means that a bit of space in
  // the array is now wasted, until the next time we add a segment and
  // reallocate.
  reln.md_num_open_segs[forknum] = nseg;
}

/**
 * Return the filename for the specified segment of the relation. The
 * returned string is palloc'd.
 */
export function _mdfd_segpath(reln: SMgrRelationData, forknum: ForkNumber, segno: BlockNumber): MdPathStr {
  let path = RelPathStr.alloc();
  setPlain(path, GetRelationPath(reln.smgr_rlocator.dbOid, reln.smgr_rlocator.spcOid, reln.smgr_rlocator.relNumber, reln.smgr_rlocator.backend, forknum), 72);
  const fullpath = MdPathStr.alloc();
  if (segno > 0) {
    pg_sprintf(fullpath.str, "%s.%u", path.str, segno);
  } else {
    strcpy(fullpath.str, path.str);
  }
  return fullpath;
}

/**
 * Open the specified segment of the relation,
 * and make a MdfdVec object for it.  Returns NULL on failure.
 */
export function _mdfd_openseg(reln: SMgrRelationData, forknum: ForkNumber, segno: BlockNumber, oflags: number): MdfdVec {
  let v: MdfdVec = null;
  let fd: File = 0;
  let fullpath = MdPathStr.alloc();
  setPlain(fullpath, _mdfd_segpath(reln, forknum, segno), 83);
  // open the file
  fd = PathNameOpenFile(fullpath.str, _mdfd_open_flags() | oflags);
  if (fd < 0) {
    return null;
  }
  // Segments are always opened in order from lowest to highest, so we must
  // be adding a new one at the end.
  _fdvec_resize(reln, forknum, (segno + 1) >>> 0 | 0);
  // fill the entry
  v = MdfdVec.at(reln.md_seg_fds[forknum], segno);
  v.mdfd_vfd = fd;
  v.mdfd_segno = segno;
  // all done
  return v;
}

/**
 * _mdfd_getseg() -- Find the segment of the relation holding the
 *          specified block.
 *
 * If the segment doesn't exist, we ereport, return NULL, or create the
 * segment, according to "behavior".  Note: skipFsync is only used in the
 * EXTENSION_CREATE case.
 */
export function _mdfd_getseg(reln: SMgrRelationData, forknum: ForkNumber, blkno: BlockNumber, skipFsync: boolean, behavior: number): MdfdVec {
  let v: MdfdVec = null;
  let targetseg: BlockNumber = 0;
  let nextsegno: BlockNumber = 0;
  // some way to handle non-existent segments needs to be specified
  targetseg = (blkno / RELSEG_SIZE) >>> 0;
  // if an existing and opened segment, we're done
  if (targetseg < reln.md_num_open_segs[forknum] >>> 0) {
    v = MdfdVec.at(reln.md_seg_fds[forknum], targetseg);
    return v;
  }
  // The caller only wants the segment if we already had it open.
  if (behavior & EXTENSION_DONT_OPEN) {
    return null;
  }
  // The target segment is not yet open. Iterate over all the segments
  // between the last opened and the target segment. This way missing
  // segments either raise an error, or get created (according to
  // 'behavior'). Start with either the last opened, or the first segment if
  // none was opened before.
  if (reln.md_num_open_segs[forknum] > 0) {
    v = MdfdVec.at(reln.md_seg_fds[forknum], reln.md_num_open_segs[forknum] - 1);
  } else {
    v = mdopenfork(reln, forknum, behavior);
    if (v === null) {
      return null; // if behavior & EXTENSION_RETURN_NULL
    }
  }
  for (nextsegno = reln.md_num_open_segs[forknum] >>> 0; nextsegno <= targetseg; nextsegno++) {
    const nblocks: BlockNumber = _mdnblocks(reln, forknum, v);
    let flags: number = 0;
    if (nblocks > RELSEG_SIZE) {
      throw elog(22, $c, 1805, '_mdfd_getseg')("segment too big");
    }
    if ((behavior & EXTENSION_CREATE) !== 0 || InRecovery && (behavior & EXTENSION_CREATE_RECOVERY) !== 0) {
      // Normally we will create new segments only if authorized by the
      // caller (i.e., we are doing mdextend()).  But when doing WAL
      // recovery, create segments anyway; this allows cases such as
      // replaying WAL data that has a write into a high-numbered
      // segment of a relation that was later deleted. We want to go
      // ahead and create the segments so we can finish out the replay.
      //
      // We have to maintain the invariant that segments before the last
      // active segment are of size RELSEG_SIZE; therefore, if
      // extending, pad them out with zeroes if needed.  (This only
      // matters if in recovery, or if the caller is extending the
      // relation discontiguously, but that can happen in hash indexes.)
      if (nblocks < RELSEG_SIZE) {
        const zerobuf: Ptr = palloc_aligned(BLCKSZ, PG_IO_ALIGN_SIZE, MCXT_ALLOC_ZERO);
        mdextend(reln, forknum, ((Math.imul(nextsegno, RELSEG_SIZE) >>> 0) - 1) >>> 0, zerobuf, skipFsync);
        pfree(zerobuf);
      }
      flags = O_CREAT;
    } else if (nblocks < RELSEG_SIZE) {
      // When not extending, only open the next segment if the current
      // one is exactly RELSEG_SIZE.  If not (this branch), either
      // return NULL or fail.
      if (behavior & EXTENSION_RETURN_NULL) {
        // Some callers discern between reasons for _mdfd_getseg()
        // returning NULL based on errno. As there's no failing
        // syscall involved in this case, explicitly set errno to
        // ENOENT, as that seems the closest interpretation.
        set_errno(ENOENT);
        return null;
      }
      throw ereport(21, $c, 1855, '_mdfd_getseg')(errcode_for_file_access(), errmsg("could not open file \"%s\" (target block %u): previous segment is only %u blocks", _mdfd_segpath(reln, forknum, nextsegno).str, blkno, nblocks));
    }
    v = _mdfd_openseg(reln, forknum, nextsegno, flags);
    if (v === null) {
      if ((behavior & EXTENSION_RETURN_NULL) !== 0 && errno === 2) {
        return null;
      }
      throw ereport(21, $c, 1869, '_mdfd_getseg')(errcode_for_file_access(), errmsg("could not open file \"%s\" (target block %u): %m", _mdfd_segpath(reln, forknum, nextsegno).str, blkno));
    }
  }
  return v;
}

/** Get number of blocks present in a single disk file */
export function _mdnblocks(reln: SMgrRelationData, forknum: ForkNumber, seg: MdfdVec): BlockNumber {
  let len: number = 0;
  len = FileSize(seg.mdfd_vfd);
  if (len < 0) {
    throw ereport(21, $c, 1890, '_mdnblocks')(errcode_for_file_access(), errmsg("could not seek to end of file \"%s\": %m", FilePathName(seg.mdfd_vfd)));
  }
  // note that this calculation will ignore any partial block at EOF
  return Math.trunc(len / BLCKSZ) >>> 0;
}

/**
 * Sync a file to disk, given a file tag.  Write the path into an output
 * buffer so the caller can use it in error messages.
 *
 * Return 0 on success, -1 on failure, with errno set.
 */
export function mdsyncfiletag(ftag: FileTag, path: Ptr): number {
  const reln: SMgrRelationData = smgropen(setPlain(RelFileLocator.alloc(), ftag.rlocator, 12), -1);
  let file: File = 0;
  let need_to_close: boolean = false;
  let result: number = 0;
  let save_errno: number = 0;
  // See if we already have the file open, or need to open it.
  if (ftag.segno < BigInt.asUintN(64, BigInt(reln.md_num_open_segs[ftag.forknum]))) {
    file = MdfdVec.at(reln.md_seg_fds[ftag.forknum], Number(ftag.segno)).mdfd_vfd;
    strlcpy(path, FilePathName(file), MAXPGPATH);
    need_to_close = false;
  } else {
    let p = MdPathStr.alloc();
    setPlain(p, _mdfd_segpath(reln, ftag.forknum >>> 0, Number(BigInt.asUintN(32, ftag.segno))), 83);
    strlcpy(path, p.str, MD_PATH_STR_MAXLEN);
    file = PathNameOpenFile(path, _mdfd_open_flags());
    if (file < 0) {
      return -1;
    }
    need_to_close = true;
  }
  let io_start = new instr_time();
  io_start.$set(pgstat_prepare_io_time(track_io_timing));
  // Sync the file.
  result = FileSync(file, WAIT_EVENT_DATA_FILE_SYNC);
  save_errno = errno;
  if (need_to_close) {
    FileClose(file);
  }
  pgstat_count_io_op_time(IOOBJECT_RELATION, IOCONTEXT_NORMAL, IOOP_FSYNC, io_start.$clone(), 1, 0);
  set_errno(save_errno);
  return result;
}

/**
 * Unlink a file, given a file tag.  Write the path into an output
 * buffer so the caller can use it in error messages.
 *
 * Return 0 on success, -1 on failure, with errno set.
 */
export function mdunlinkfiletag(ftag: FileTag, path: Ptr): number {
  let p = RelPathStr.alloc();
  // Compute the path.
  setPlain(p, GetRelationPath(ftag.$m.getU32(ftag.$o + 8 /* rlocator.dbOid */), ftag.$m.getU32(ftag.$o + 4 /* rlocator.spcOid */), ftag.$m.getU32(ftag.$o + 12 /* rlocator.relNumber */), -1, MAIN_FORKNUM), 72);
  strlcpy(path, p.str, MAXPGPATH);
  // Try to unlink the file.
  return unlink(path);
}

/**
 * Check if a given candidate request matches a given tag, when processing
 * a SYNC_FILTER_REQUEST request.  This will be called for all pending
 * requests to find out whether to forget them.
 */
export function mdfiletagmatches(ftag: FileTag, candidate: FileTag): boolean {
  // For now we only use filter requests as a way to drop all scheduled
  // callbacks relating to a given database, when dropping the database.
  // We'll return true for all candidates that have the same database OID as
  // the ftag from the SYNC_FILTER_REQUEST request, so they're forgotten.
  return ftag.$m.getU32(ftag.$o + 8 /* rlocator.dbOid */) === candidate.$m.getU32(candidate.$o + 8 /* rlocator.dbOid */);
}

/** AIO completion callback for mdstartreadv(). */
export function md_readv_complete(ioh: PgAioHandle, prior_result: PgAioResult, cb_data: number): PgAioResult {
  const td: PgAioTargetData = pgaio_io_get_target_data(ioh);
  const result = setPlain(PgAioResult.alloc(), prior_result, 8);
  if (prior_result.result < 0) {
    result.status = PGAIO_RS_ERROR;
    result.id = PGAIO_HCB_MD_READV;
    // For "hard" errors, track the error number in error_data
    result.error_data = -prior_result.result >>> 0;
    result.result = 0;
    // Immediately log a message about the IO error, but only to the
    // server log. The reason to do so immediately is that the originator
    // might not process the query result immediately (because it is busy
    // doing another part of query processing) or at all (e.g. if it was
    // cancelled or errored out due to another IO also failing).  The
    // definer of the IO will emit an ERROR when processing the IO's
    // results
    pgaio_result_report(setPlain(PgAioResult.alloc(), result, 8), td, LOG_SERVER_ONLY);
    return result;
  }
  // As explained above smgrstartreadv(), the smgr API operates on the level
  // of blocks, rather than bytes. Convert.
  result.result = Math.trunc(result.result / BLCKSZ);
  if (result.result === 0) {
    // consider 0 blocks read a failure
    result.status = PGAIO_RS_ERROR;
    result.id = PGAIO_HCB_MD_READV;
    result.error_data = 0;
    // see comment above the "hard error" case
    pgaio_result_report(setPlain(PgAioResult.alloc(), result, 8), td, LOG_SERVER_ONLY);
    return result;
  }
  if ((result.status | 0) !== PGAIO_RS_ERROR && result.result >>> 0 < td.$m.getU32(td.$o + 16 /* smgr.nblocks */)) {
    // partial reads should be retried at upper level
    result.status = PGAIO_RS_PARTIAL;
    result.id = PGAIO_HCB_MD_READV;
  }
  return result;
}

/**
 * AIO error reporting callback for mdstartreadv().
 *
 * Errors are encoded as follows:
 * - PgAioResult.error_data != 0 encodes IO that failed with that errno
 * - PgAioResult.error_data == 0 encodes IO that didn't read all data
 */
export function md_readv_report(result: PgAioResult, td: PgAioTargetData, elevel: number): void {
  let path = RelPathStr.alloc();
  setPlain(path, GetRelationPath(td.$m.getU32(td.$o + 4 /* smgr.rlocator.dbOid */), td.$m.getU32(td.$o /* smgr.rlocator.spcOid */), td.$m.getU32(td.$o + 8 /* smgr.rlocator.relNumber */), td.smgr.is_temp ? MyProcNumber : -1, td.smgr.forkNum), 72);
  if ((result.error_data | 0) !== 0) {
    // for errcode_for_file_access() and %m
    set_errno(result.error_data | 0);
    ereport(elevel, $c, 2070, 'md_readv_report')?.(errcode_for_file_access(), errmsg("could not read blocks %u..%u in file \"%s\": %m", td.$m.getU32(td.$o + 12 /* smgr.blockNum */), (((td.$m.getU32(td.$o + 12 /* smgr.blockNum */) + td.$m.getU32(td.$o + 16 /* smgr.nblocks */)) >>> 0) - 1) >>> 0, path.str));
  } else {
    // NB: This will typically only be output in debug messages, while
    // retrying a partial IO.
    ereport(elevel, $c, 2083, 'md_readv_report')?.(errcode(16779816), errmsg("could not read blocks %u..%u in file \"%s\": read only %zu of %zu bytes", td.$m.getU32(td.$o + 12 /* smgr.blockNum */), (((td.$m.getU32(td.$o + 12 /* smgr.blockNum */) + td.$m.getU32(td.$o + 16 /* smgr.nblocks */)) >>> 0) - 1) >>> 0, path.str, result.result * 8192, td.$m.getU32(td.$o + 16 /* smgr.nblocks */) * 8192));
  }
}

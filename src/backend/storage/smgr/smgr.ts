// smgr.c
//   public interface routines to storage manager switch.
//
// All file system operations on relations dispatch through these routines.
// An SMgrRelation represents physical on-disk relation files that are open
// for reading and writing.
//
// When a relation is first accessed through the relation cache, the
// corresponding SMgrRelation entry is opened by calling smgropen(), and the
// reference is stored in the relation cache entry.
//
// Accesses that don't go through the relation cache open the SMgrRelation
// directly.  That includes flushing buffers from the buffer cache, as well as
// all accesses in auxiliary processes like the checkpointer or the WAL redo
// in the startup process.
//
// Operations like CREATE, DROP, ALTER TABLE also hold SMgrRelation references
// independent of the relation cache.  They need to prepare the physical files
// before updating the relation cache.
//
// There is a hash table that holds all the SMgrRelation entries in the
// backend.  If you call smgropen() twice for the same rel locator, you get a
// reference to the same SMgrRelation. The reference is valid until the end of
// transaction.  This makes repeated access to the same relation efficient,
// and allows caching things like the relation size in the SMgrRelation entry.
//
// At end of transaction, all SMgrRelation entries that haven't been pinned
// are removed.  An SMgrRelation can hold kernel file system descriptors for
// the underlying files, and we'd like to close those reasonably soon if the
// file gets deleted.  The SMgrRelations references held by the relcache are
// pinned to prevent them from being closed.
//
// There is another mechanism to close file descriptors early:
// PROCSIGNAL_BARRIER_SMGRRELEASE.  It is a request to immediately close all
// file descriptors.  Upon receiving that signal, the backend closes all file
// descriptors held open by SMgrRelations, but because it can happen in the
// middle of a transaction, we cannot destroy the SMgrRelation objects
// themselves, as there could pointers to them in active use.  See
// smgrrelease() and smgrreleaseall().
//
// NB: We need to hold interrupts across most of the functions in this file,
// as otherwise interrupt processing, e.g. due to a < ERROR elog/ereport, can
// trigger procsignal processing, which in turn can trigger
// smgrreleaseall(). Most of the relevant code is not reentrant.  It seems
// better to put the HOLD_INTERRUPTS()/RESUME_INTERRUPTS() here, instead of
// trying to push them down to md.c where possible: For one, every smgr
// implementation would be vulnerable, for another, a good bit of smgr.c code
// itself is affected too.  Eventually we might want a more targeted solution,
// allowing e.g. a networked smgr implementation to be interrupted, but many
// other, more complicated, problems would need to be fixed for that to be
// viable (e.g. smgr.c is often called with interrupts already held).
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/storage/smgr/smgr.c
import { InRecovery } from '../../access/transam/xlogutils.ts';
import { pgaio_io_get_owner } from '../aio/aio.ts';
import { pgaio_io_get_op, pgaio_io_get_op_data } from '../aio/aio_io.ts';
import { pgaio_io_get_target_data, pgaio_io_set_target } from '../aio/aio_target.ts';
import { DropRelationBuffers, DropRelationsAllBuffers, FlushRelationsAllBuffers } from '../buffer/bufmgr.ts';
import { on_proc_exit } from '../ipc/ipc.ts';
import { mdclose, mdcreate, mdexists, mdextend, mdfd, mdimmedsync, mdinit, mdmaxcombine, mdnblocks, mdopen, mdprefetch, mdreadv, mdregistersync, mdstartreadv, mdtruncate, mdunlink, mdwriteback, mdwritev, mdzeroextend } from './md.ts';
import { CacheInvalidateSmgr } from '../../utils/cache/inval.ts';
import { InterruptHoldoffCount, MyProcNumber, set_InterruptHoldoffCount } from '../../utils/init/globals.ts';
import { psprintf } from '../../../common/psprintf.ts';
import { GetRelationPath } from '../../../common/relpath.ts';
import { MAX_FORKNUM, RelPathStr } from '../../../include/common/relpath.ts';
import { dlist_head, dlist_mutable_iter } from '../../../include/lib/ilist.ts';
import { dlist_delete, dlist_init, dlist_push_tail } from '../../../include/lib/ilist.inline.ts';
import { PGAIO_OP_INVALID, PGAIO_OP_READV, PGAIO_OP_WRITEV, PGAIO_TID_SMGR, PgAioTargetInfo } from '../../../include/storage/aio.ts';
import { InvalidBlockNumber } from '../../../include/storage/block.ts';
import { RelFileLocator, RelFileLocatorBackend } from '../../../include/storage/relfilelocator.ts';
import { SMgrRelationData } from '../../../include/storage/smgr.ts';
import { HASHCTL, HASH_BLOBS, HASH_ELEM, HASH_ENTER, HASH_FIND, HASH_REMOVE, HASH_SEQ_STATUS } from '../../../include/utils/hsearch.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, containerOf, elemAt, samePtr, setPlain, sizeof, struct, structArray } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import { hash_create, hash_search, hash_seq_init, hash_seq_search } from '../../../runtime/hash.ts';
import { pfree } from '../../../runtime/memory.ts';
import { abort } from '../../../runtime/process.ts';
import type { ForkNumber } from '../../../include/common/relpath.ts';
import type { PgAioOpData } from '../../../include/storage/aio.ts';
import type { PgAioHandle } from '../../../include/storage/aio_internal.ts';
import type { PgAioTargetData } from '../../../include/storage/aio_types.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { ProcNumber } from '../../../include/storage/procnumber.ts';
import type { HTAB } from '../../../runtime/hash.ts';

/**
 * This struct of function pointers defines the API between smgr.c and
 * any individual storage manager module.  Note that smgr subfunctions are
 * generally expected to report problems via elog(ERROR).  An exception is
 * that smgr_unlink should use elog(WARNING), rather than erroring out,
 * because we normally unlink relations during post-commit/abort cleanup,
 * and so it's too late to raise an error.  Also, various conditions that
 * would normally be errors should be allowed during bootstrap and/or WAL
 * recovery --- see comments in md.c for details.
 */
export class f_smgr extends Struct {
  /** may be NULL */
  smgr_init: () => void = null;
  /** may be NULL */
  smgr_shutdown: () => void = null;
  smgr_open: (a0: SMgrRelationData) => void = null;
  smgr_close: (a0: SMgrRelationData, a1: ForkNumber) => void = null;
  smgr_create: (a0: SMgrRelationData, a1: ForkNumber, a2: boolean) => void = null;
  smgr_exists: (a0: SMgrRelationData, a1: ForkNumber) => boolean = null;
  smgr_unlink: (a0: RelFileLocatorBackend, a1: ForkNumber, a2: boolean) => void = null;
  smgr_extend: (a0: SMgrRelationData, a1: ForkNumber, a2: BlockNumber, a3: any, a4: boolean) => void = null;
  smgr_zeroextend: (a0: SMgrRelationData, a1: ForkNumber, a2: BlockNumber, a3: number, a4: boolean) => void = null;
  smgr_prefetch: (a0: SMgrRelationData, a1: ForkNumber, a2: BlockNumber, a3: number) => boolean = null;
  smgr_maxcombine: (a0: SMgrRelationData, a1: ForkNumber, a2: BlockNumber) => number = null;
  smgr_readv: (a0: SMgrRelationData, a1: ForkNumber, a2: BlockNumber, a3: Arr<any>, a4: BlockNumber) => void = null;
  smgr_startreadv: (a0: PgAioHandle, a1: SMgrRelationData, a2: ForkNumber, a3: BlockNumber, a4: Arr<any>, a5: BlockNumber) => void = null;
  smgr_writev: (a0: SMgrRelationData, a1: ForkNumber, a2: BlockNumber, a3: Arr<any>, a4: BlockNumber, a5: boolean) => void = null;
  smgr_writeback: (a0: SMgrRelationData, a1: ForkNumber, a2: BlockNumber, a3: BlockNumber) => void = null;
  smgr_nblocks: (a0: SMgrRelationData, a1: ForkNumber) => BlockNumber = null;
  smgr_truncate: (a0: SMgrRelationData, a1: ForkNumber, a2: BlockNumber, a3: BlockNumber) => void = null;
  smgr_immedsync: (a0: SMgrRelationData, a1: ForkNumber) => void = null;
  smgr_registersync: (a0: SMgrRelationData, a1: ForkNumber) => void = null;
  smgr_fd: (a0: SMgrRelationData, a1: ForkNumber, a2: BlockNumber, a3: Arr<number>) => number = null;
  $copy(s: any): void { this.smgr_init = s.smgr_init; this.smgr_shutdown = s.smgr_shutdown; this.smgr_open = s.smgr_open; this.smgr_close = s.smgr_close; this.smgr_create = s.smgr_create; this.smgr_exists = s.smgr_exists; this.smgr_unlink = s.smgr_unlink; this.smgr_extend = s.smgr_extend; this.smgr_zeroextend = s.smgr_zeroextend; this.smgr_prefetch = s.smgr_prefetch; this.smgr_maxcombine = s.smgr_maxcombine; this.smgr_readv = s.smgr_readv; this.smgr_startreadv = s.smgr_startreadv; this.smgr_writev = s.smgr_writev; this.smgr_writeback = s.smgr_writeback; this.smgr_nblocks = s.smgr_nblocks; this.smgr_truncate = s.smgr_truncate; this.smgr_immedsync = s.smgr_immedsync; this.smgr_registersync = s.smgr_registersync; this.smgr_fd = s.smgr_fd; }
  $clear(): void { this.smgr_init = null; this.smgr_shutdown = null; this.smgr_open = null; this.smgr_close = null; this.smgr_create = null; this.smgr_exists = null; this.smgr_unlink = null; this.smgr_extend = null; this.smgr_zeroextend = null; this.smgr_prefetch = null; this.smgr_maxcombine = null; this.smgr_readv = null; this.smgr_startreadv = null; this.smgr_writev = null; this.smgr_writeback = null; this.smgr_nblocks = null; this.smgr_truncate = null; this.smgr_immedsync = null; this.smgr_registersync = null; this.smgr_fd = null; }
  static at(p: f_smgr, i: number): f_smgr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 160;
  static $layout: Layout = [["smgr_init", 0, "ptr", 0], ["smgr_shutdown", 8, "ptr", 0], ["smgr_open", 16, "ptr", 0], ["smgr_close", 24, "ptr", 0], ["smgr_create", 32, "ptr", 0], ["smgr_exists", 40, "ptr", 0], ["smgr_unlink", 48, "ptr", 0], ["smgr_extend", 56, "ptr", 0], ["smgr_zeroextend", 64, "ptr", 0], ["smgr_prefetch", 72, "ptr", 0], ["smgr_maxcombine", 80, "ptr", 0], ["smgr_readv", 88, "ptr", 0], ["smgr_startreadv", 96, "ptr", 0], ["smgr_writev", 104, "ptr", 0], ["smgr_writeback", 112, "ptr", 0], ["smgr_nblocks", 120, "ptr", 0], ["smgr_truncate", 128, "ptr", 0], ["smgr_immedsync", 136, "ptr", 0], ["smgr_registersync", 144, "ptr", 0], ["smgr_fd", 152, "ptr", 0]];
}

/** For error reports. */
const $c = 'smgr.c';

// This struct of function pointers defines the API between smgr.c and
// any individual storage manager module.  Note that smgr subfunctions are
// generally expected to report problems via elog(ERROR).  An exception is
// that smgr_unlink should use elog(WARNING), rather than erroring out,
// because we normally unlink relations during post-commit/abort cleanup,
// and so it's too late to raise an error.  Also, various conditions that
// would normally be errors should be allowed during bootstrap and/or WAL
// recovery --- see comments in md.c for details.
// may be NULL
// may be NULL
export const smgrsw: f_smgr[] = structArray(f_smgr, 1, [{ smgr_init: mdinit, smgr_shutdown: null, smgr_open: mdopen, smgr_close: mdclose, smgr_create: mdcreate, smgr_exists: mdexists, smgr_unlink: mdunlink, smgr_extend: mdextend, smgr_zeroextend: mdzeroextend, smgr_prefetch: mdprefetch, smgr_maxcombine: mdmaxcombine, smgr_readv: mdreadv, smgr_startreadv: mdstartreadv, smgr_writev: mdwritev, smgr_writeback: mdwriteback, smgr_nblocks: mdnblocks, smgr_truncate: mdtruncate, smgr_immedsync: mdimmedsync, smgr_registersync: mdregistersync, smgr_fd: mdfd }]);

// magnetic disk
export let NSmgr: number = 1;
export function set_NSmgr(v: number): number { return (NSmgr = v); }

// Each backend has a hashtable that stores all extant SMgrRelation objects.
// In addition, "unpinned" SMgrRelation objects are chained together in a list.
export let SMgrRelationHash: HTAB = null;
export function set_SMgrRelationHash(v: HTAB): HTAB { return (SMgrRelationHash = v); }

export const unpinned_relns: dlist_head = new dlist_head();

// local function prototypes
export const aio_smgr_target_info: PgAioTargetInfo = struct(PgAioTargetInfo, { reopen: smgr_aio_reopen, describe_identity: smgr_aio_describe_identity, name: $("smgr") });

/**
 * smgrinit(), smgrshutdown() -- Initialize or shut down storage
 *                managers.
 *
 * Note: smgrinit is called during backend startup (normal or standalone
 * case), *not* during postmaster start.  Therefore, any resources created
 * here or destroyed in smgrshutdown are backend-local.
 */
export function smgrinit(): void {
  let i: number = 0;
  set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
  for (i = 0; i < NSmgr; i++) {
    if (smgrsw[i].smgr_init) {
      smgrsw[i].smgr_init();
    }
  }
  set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
  // register the shutdown proc
  on_proc_exit(smgrshutdown, 0);
}

/** on_proc_exit hook for smgr cleanup during backend shutdown */
export function smgrshutdown(code: number, arg: Datum): void {
  let i: number = 0;
  set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
  for (i = 0; i < NSmgr; i++) {
    if (smgrsw[i].smgr_shutdown) {
      smgrsw[i].smgr_shutdown();
    }
  }
  set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
}

/**
 * smgropen() -- Return an SMgrRelation object, creating it if need be.
 *
 * In versions of PostgreSQL prior to 17, this function returned an object
 * with no defined lifetime.  Now, however, the object remains valid for the
 * lifetime of the transaction, up to the point where AtEOXact_SMgr() is
 * called, making it much easier for callers to know for how long they can
 * hold on to a pointer to the returned object.  If this function is called
 * outside of a transaction, the object remains valid until smgrdestroy() or
 * smgrdestroyall() is called.  Background processes that use smgr but not
 * transactions typically do this once per checkpoint cycle.
 *
 * This does not attempt to actually open the underlying files.
 */
export function smgropen(rlocator: RelFileLocator, backend: ProcNumber): SMgrRelationData {
  let reln: SMgrRelationData = null;
  const found = [false];
  set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
  if (SMgrRelationHash === null) {
    // First time through: initialize the hash table
    const ctl = new HASHCTL();
    ctl.keysize = sizeof(RelFileLocatorBackend);
    ctl.entrysize = SMgrRelationData.$size, ctl.$entry = SMgrRelationData;
    SMgrRelationHash = hash_create($("smgr relation table"), 400n, ctl, HASH_ELEM | HASH_BLOBS);
    dlist_init(unpinned_relns);
  }
  const brlocator = RelFileLocatorBackend.alloc();
  // Look up or create an entry
  setPlain(brlocator, rlocator, 12);
  brlocator.backend = backend;
  reln = hash_search(SMgrRelationHash, brlocator, HASH_ENTER, found);
  // Initialize it if not present before
  if (!found[0]) {
    // hash_search already filled in the lookup key
    reln.smgr_targblock = InvalidBlockNumber;
    for (let i: number = 0; i <= MAX_FORKNUM; ++i) {
      reln.smgr_cached_nblocks[i] = InvalidBlockNumber;
    }
    reln.smgr_which = 0; // we only have md.c at present
    // it is not pinned yet
    reln.pincount = 0;
    dlist_push_tail(unpinned_relns, reln.node);
    // implementation-specific initialization
    smgrsw[reln.smgr_which].smgr_open(reln);
  }
  set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
  return reln;
}

/**
 * smgrpin() -- Prevent an SMgrRelation object from being destroyed at end of
 *       transaction
 */
export function smgrpin(reln: SMgrRelationData): void {
  if (reln.pincount === 0) {
    dlist_delete(reln.node);
  }
  reln.pincount++;
}

/**
 * smgrunpin() -- Allow an SMgrRelation object to be destroyed at end of
 *         transaction
 *
 * The object remains valid, but if there are no other pins on it, it is moved
 * to the unpinned list where it will be destroyed by AtEOXact_SMgr().
 */
export function smgrunpin(reln: SMgrRelationData): void {
  reln.pincount--;
  if (reln.pincount === 0) {
    dlist_push_tail(unpinned_relns, reln.node);
  }
}

/** smgrdestroy() -- Delete an SMgrRelation object. */
export function smgrdestroy(reln: SMgrRelationData): void {
  let forknum: ForkNumber = 0;
  set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
  for (forknum = 0; (forknum | 0) <= MAX_FORKNUM; forknum++) {
    smgrsw[reln.smgr_which].smgr_close(reln, forknum);
  }
  dlist_delete(reln.node);
  if (hash_search(SMgrRelationHash, reln.smgr_rlocator, HASH_REMOVE, null) === null) {
    throw elog(21, $c, 339, 'smgrdestroy')("SMgrRelation hashtable corrupted");
  }
  set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
}

/**
 * smgrrelease() -- Release all resources used by this object.
 *
 * The object remains valid.
 */
export function smgrrelease(reln: SMgrRelationData): void {
  set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
  for (let forknum: ForkNumber = 0; (forknum | 0) <= MAX_FORKNUM; forknum++) {
    smgrsw[reln.smgr_which].smgr_close(reln, forknum);
    reln.smgr_cached_nblocks[forknum] = InvalidBlockNumber;
  }
  reln.smgr_targblock = InvalidBlockNumber;
  set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
}

/**
 * smgrclose() -- Close an SMgrRelation object.
 *
 * The SMgrRelation reference should not be used after this call.  However,
 * because we don't keep track of the references returned by smgropen(), we
 * don't know if there are other references still pointing to the same object,
 * so we cannot remove the SMgrRelation object yet.  Therefore, this is just a
 * synonym for smgrrelease() at the moment.
 */
export function smgrclose(reln: SMgrRelationData): void {
  smgrrelease(reln);
}

/**
 * smgrdestroyall() -- Release resources used by all unpinned objects.
 *
 * It must be known that there are no pointers to SMgrRelations, other than
 * those pinned with smgrpin().
 */
export function smgrdestroyall(): void {
  // seems unsafe to accept interrupts while in a dlist_foreach_modify()
  set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
  const iter = new dlist_mutable_iter();
  // Zap all unpinned SMgrRelations.  We rely on smgrdestroy() to remove
  // each one from the list.
  for (iter.end = unpinned_relns, iter.cur = iter.end.next ? iter.end.next : iter.end, iter.next = iter.cur.next; !samePtr(iter.cur, iter.end); iter.cur = iter.next, iter.next = iter.cur.next) {
    const rel: SMgrRelationData = containerOf(iter.cur, SMgrRelationData, 96);
    smgrdestroy(rel);
  }
  set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
}

/** smgrreleaseall() -- Release resources used by all objects. */
export function smgrreleaseall(): void {
  let reln: SMgrRelationData = null;
  // Nothing to do if hashtable not set up
  if (SMgrRelationHash === null) {
    return;
  }
  // seems unsafe to accept interrupts while iterating
  set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
  const status = new HASH_SEQ_STATUS();
  hash_seq_init(status, SMgrRelationHash);
  while ((reln = hash_seq_search(status)) !== null) {
    smgrrelease(reln);
  }
  set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
}

/**
 * smgrreleaserellocator() -- Release resources for given RelFileLocator, if
 *               it's open.
 *
 * This has the same effects as smgrrelease(smgropen(rlocator)), but avoids
 * uselessly creating a hashtable entry only to drop it again when no
 * such entry exists already.
 */
export function smgrreleaserellocator(rlocator: RelFileLocatorBackend): void {
  let reln: SMgrRelationData = null;
  // Nothing to do if hashtable not set up
  if (SMgrRelationHash === null) {
    return;
  }
  reln = hash_search(SMgrRelationHash, rlocator, HASH_FIND, null);
  if (reln !== null) {
    smgrrelease(reln);
  }
}

/** smgrexists() -- Does the underlying file for a fork exist? */
export function smgrexists(reln: SMgrRelationData, forknum: ForkNumber): boolean {
  let ret: boolean = false;
  set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
  ret = smgrsw[reln.smgr_which].smgr_exists(reln, forknum);
  set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
  return ret;
}

/**
 * smgrcreate() -- Create a new relation.
 *
 * Given an already-created (but presumably unused) SMgrRelation,
 * cause the underlying disk file or other storage for the fork
 * to be created.
 */
export function smgrcreate(reln: SMgrRelationData, forknum: ForkNumber, isRedo: boolean): void {
  set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
  smgrsw[reln.smgr_which].smgr_create(reln, forknum, isRedo);
  set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
}

/**
 * smgrdosyncall() -- Immediately sync all forks of all given relations
 *
 * All forks of all given relations are synced out to the store.
 *
 * This is equivalent to FlushRelationBuffers() for each smgr relation,
 * then calling smgrimmedsync() for all forks of each relation, but it's
 * significantly quicker so should be preferred when possible.
 */
export function smgrdosyncall(rels: Arr<SMgrRelationData>, nrels: number): void {
  let i: number = 0;
  let forknum: ForkNumber = 0;
  if (nrels === 0) {
    return;
  }
  FlushRelationsAllBuffers(rels, nrels);
  set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
  // Sync the physical file(s).
  for (i = 0; i < nrels; i++) {
    const which: number = rels[i].smgr_which;
    for (forknum = 0; (forknum | 0) <= MAX_FORKNUM; forknum++) {
      if (smgrsw[which].smgr_exists(rels[i], forknum)) {
        smgrsw[which].smgr_immedsync(rels[i], forknum);
      }
    }
  }
  set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
}

/**
 * smgrdounlinkall() -- Immediately unlink all forks of all given relations
 *
 * All forks of all given relations are removed from the store.  This
 * should not be used during transactional operations, since it can't be
 * undone.
 *
 * If isRedo is true, it is okay for the underlying file(s) to be gone
 * already.
 */
export function smgrdounlinkall(rels: Arr<SMgrRelationData>, nrels: number, isRedo: boolean): void {
  let i: number = 0;
  let rlocators: RelFileLocatorBackend = null;
  let forknum: ForkNumber = 0;
  if (nrels === 0) {
    return;
  }
  // It would be unsafe to process interrupts between DropRelationBuffers()
  // and unlinking the underlying files. This probably should be a critical
  // section, but we're not there yet.
  set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
  // Get rid of any remaining buffers for the relations.  bufmgr will just
  // drop them without bothering to write the contents.
  DropRelationsAllBuffers(rels, nrels);
  // create an array which contains all relations to be dropped, and close
  // each relation's forks at the smgr level while at it
  rlocators = RelFileLocatorBackend.palloc(sizeof(RelFileLocatorBackend) * nrels);
  for (i = 0; i < nrels; i++) {
    const rlocator = setPlain(RelFileLocatorBackend.alloc(), rels[i].smgr_rlocator, 16);
    const which: number = rels[i].smgr_which;
    setPlain(RelFileLocatorBackend.at(rlocators, i), rlocator, 16);
    // Close the forks at smgr level
    for (forknum = 0; (forknum | 0) <= MAX_FORKNUM; forknum++) {
      smgrsw[which].smgr_close(rels[i], forknum);
    }
  }
  // Send a shared-inval message to force other backends to close any
  // dangling smgr references they may have for these rels.  We should do
  // this before starting the actual unlinking, in case we fail partway
  // through that step.  Note that the sinval messages will eventually come
  // back to this backend, too, and thereby provide a backstop that we
  // closed our own smgr rel.
  for (i = 0; i < nrels; i++) {
    CacheInvalidateSmgr(setPlain(RelFileLocatorBackend.alloc(), RelFileLocatorBackend.at(rlocators, i), 16));
  }
  // Delete the physical file(s).
  //
  // Note: smgr_unlink must treat deletion failure as a WARNING, not an
  // ERROR, because we've already decided to commit or abort the current
  // xact.
  for (i = 0; i < nrels; i++) {
    const which: number = rels[i].smgr_which;
    for (forknum = 0; (forknum | 0) <= MAX_FORKNUM; forknum++) {
      smgrsw[which].smgr_unlink(setPlain(RelFileLocatorBackend.alloc(), RelFileLocatorBackend.at(rlocators, i), 16), forknum, isRedo);
    }
  }
  pfree(rlocators);
  set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
}

/**
 * smgrextend() -- Add a new block to a file.
 *
 * The semantics are nearly the same as smgrwrite(): write at the
 * specified position.  However, this is to be used for the case of
 * extending a relation (i.e., blocknum is at or beyond the current
 * EOF).  Note that we assume writing a block beyond current EOF
 * causes intervening file space to become filled with zeroes.
 */
export function smgrextend(reln: SMgrRelationData, forknum: ForkNumber, blocknum: BlockNumber, buffer: any, skipFsync: boolean): void {
  set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
  smgrsw[reln.smgr_which].smgr_extend(reln, forknum, blocknum, buffer, skipFsync);
  // Normally we expect this to increase nblocks by one, but if the cached
  // value isn't as expected, just invalidate it so the next call asks the
  // kernel.
  if (reln.smgr_cached_nblocks[forknum] === blocknum) {
    reln.smgr_cached_nblocks[forknum] = (blocknum + 1) >>> 0;
  } else {
    reln.smgr_cached_nblocks[forknum] = InvalidBlockNumber;
  }
  set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
}

/**
 * smgrzeroextend() -- Add new zeroed out blocks to a file.
 *
 * Similar to smgrextend(), except the relation can be extended by
 * multiple blocks at once and the added blocks will be filled with
 * zeroes.
 */
export function smgrzeroextend(reln: SMgrRelationData, forknum: ForkNumber, blocknum: BlockNumber, nblocks: number, skipFsync: boolean): void {
  set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
  smgrsw[reln.smgr_which].smgr_zeroextend(reln, forknum, blocknum, nblocks, skipFsync);
  // Normally we expect this to increase the fork size by nblocks, but if
  // the cached value isn't as expected, just invalidate it so the next call
  // asks the kernel.
  if (reln.smgr_cached_nblocks[forknum] === blocknum) {
    reln.smgr_cached_nblocks[forknum] = (blocknum + (nblocks >>> 0)) >>> 0;
  } else {
    reln.smgr_cached_nblocks[forknum] = InvalidBlockNumber;
  }
  set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
}

/**
 * smgrprefetch() -- Initiate asynchronous read of the specified block of a relation.
 *
 * In recovery only, this can return false to indicate that a file
 * doesn't exist (presumably it has been dropped by a later WAL
 * record).
 */
export function smgrprefetch(reln: SMgrRelationData, forknum: ForkNumber, blocknum: BlockNumber, nblocks: number): boolean {
  let ret: boolean = false;
  set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
  ret = smgrsw[reln.smgr_which].smgr_prefetch(reln, forknum, blocknum, nblocks);
  set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
  return ret;
}

/**
 * smgrmaxcombine() - Return the maximum number of total blocks that can be
 *        combined with an IO starting at blocknum.
 *
 * The returned value includes the IO for blocknum itself.
 */
export function smgrmaxcombine(reln: SMgrRelationData, forknum: ForkNumber, blocknum: BlockNumber): number {
  let ret: number = 0;
  set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
  ret = smgrsw[reln.smgr_which].smgr_maxcombine(reln, forknum, blocknum);
  set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
  return ret;
}

/**
 * smgrreadv() -- read a particular block range from a relation into the
 *        supplied buffers.
 *
 * This routine is called from the buffer manager in order to
 * instantiate pages in the shared buffer cache.  All storage managers
 * return pages in the format that POSTGRES expects.
 *
 * If more than one block is intended to be read, callers need to use
 * smgrmaxcombine() to check how many blocks can be combined into one IO.
 */
export function smgrreadv(reln: SMgrRelationData, forknum: ForkNumber, blocknum: BlockNumber, buffers: Arr<any>, nblocks: BlockNumber): void {
  set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
  smgrsw[reln.smgr_which].smgr_readv(reln, forknum, blocknum, buffers, nblocks);
  set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
}

/**
 * smgrstartreadv() -- asynchronous version of smgrreadv()
 *
 * This starts an asynchronous readv IO using the IO handle `ioh`. Other than
 * `ioh` all parameters are the same as smgrreadv().
 *
 * Completion callbacks above smgr will be passed the result as the number of
 * successfully read blocks if the read [partially] succeeds (Buffers for
 * blocks not successfully read might bear unspecified modifications, up to
 * the full nblocks). This maintains the abstraction that smgr operates on the
 * level of blocks, rather than bytes.
 *
 * Compared to smgrreadv(), more responsibilities fall on the caller:
 * - Partial reads need to be handled by the caller re-issuing IO for the
 *   unread blocks
 * - smgr will ereport(LOG_SERVER_ONLY) some problems, but higher layers are
 *   responsible for pgaio_result_report() to mirror that news to the user (if
 *   the IO results in PGAIO_RS_WARNING) or abort the (sub)transaction (if
 *   PGAIO_RS_ERROR).
 * - Under Valgrind, the "buffers" memory may or may not change status to
 *   DEFINED, depending on io_method and concurrent activity.
 */
export function smgrstartreadv(ioh: PgAioHandle, reln: SMgrRelationData, forknum: ForkNumber, blocknum: BlockNumber, buffers: Arr<any>, nblocks: BlockNumber): void {
  set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
  smgrsw[reln.smgr_which].smgr_startreadv(ioh, reln, forknum, blocknum, buffers, nblocks);
  set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
}

/**
 * smgrwritev() -- Write the supplied buffers out.
 *
 * This is to be used only for updating already-existing blocks of a
 * relation (ie, those before the current EOF).  To extend a relation,
 * use smgrextend().
 *
 * This is not a synchronous write -- the block is not necessarily
 * on disk at return, only dumped out to the kernel.  However,
 * provisions will be made to fsync the write before the next checkpoint.
 *
 * NB: The mechanism to ensure fsync at next checkpoint assumes that there is
 * something that prevents a concurrent checkpoint from "racing ahead" of the
 * write.  One way to prevent that is by holding a lock on the buffer; the
 * buffer manager's writes are protected by that.  The bulk writer facility
 * in bulk_write.c checks the redo pointer and calls smgrimmedsync() if a
 * checkpoint happened; that relies on the fact that no other backend can be
 * concurrently modifying the page.
 *
 * skipFsync indicates that the caller will make other provisions to
 * fsync the relation, so we needn't bother.  Temporary relations also
 * do not require fsync.
 *
 * If more than one block is intended to be read, callers need to use
 * smgrmaxcombine() to check how many blocks can be combined into one IO.
 */
export function smgrwritev(reln: SMgrRelationData, forknum: ForkNumber, blocknum: BlockNumber, buffers: Arr<any>, nblocks: BlockNumber, skipFsync: boolean): void {
  set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
  smgrsw[reln.smgr_which].smgr_writev(reln, forknum, blocknum, buffers, nblocks, skipFsync);
  set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
}

/**
 * smgrwriteback() -- Trigger kernel writeback for the supplied range of
 *            blocks.
 */
export function smgrwriteback(reln: SMgrRelationData, forknum: ForkNumber, blocknum: BlockNumber, nblocks: BlockNumber): void {
  set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
  smgrsw[reln.smgr_which].smgr_writeback(reln, forknum, blocknum, nblocks);
  set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
}

/**
 * smgrnblocks() -- Calculate the number of blocks in the
 *         supplied relation.
 */
export function smgrnblocks(reln: SMgrRelationData, forknum: ForkNumber): BlockNumber {
  let result: BlockNumber = 0;
  // Check and return if we get the cached value for the number of blocks.
  result = smgrnblocks_cached(reln, forknum);
  if (result !== InvalidBlockNumber) {
    return result;
  }
  set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
  result = smgrsw[reln.smgr_which].smgr_nblocks(reln, forknum);
  reln.smgr_cached_nblocks[forknum] = result;
  set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
  return result;
}

/**
 * smgrnblocks_cached() -- Get the cached number of blocks in the supplied
 *              relation.
 *
 * Returns an InvalidBlockNumber when not in recovery and when the relation
 * fork size is not cached.
 */
export function smgrnblocks_cached(reln: SMgrRelationData, forknum: ForkNumber): BlockNumber {
  // For now, this function uses cached values only in recovery due to lack
  // of a shared invalidation mechanism for changes in file size.  Code
  // elsewhere reads smgr_cached_nblocks and copes with stale data.
  if (InRecovery && reln.smgr_cached_nblocks[forknum] !== InvalidBlockNumber) {
    return reln.smgr_cached_nblocks[forknum];
  }
  return InvalidBlockNumber;
}

/**
 * smgrtruncate() -- Truncate the given forks of supplied relation to
 *          each specified numbers of blocks
 *
 * The truncation is done immediately, so this can't be rolled back.
 *
 * The caller must hold AccessExclusiveLock on the relation, to ensure that
 * other backends receive the smgr invalidation event that this function sends
 * before they access any forks of the relation again.  The current size of
 * the forks should be provided in old_nblocks.  This function should normally
 * be called in a critical section, but the current size must be checked
 * outside the critical section, and no interrupts or smgr functions relating
 * to this relation should be called in between.
 */
export function smgrtruncate(reln: SMgrRelationData, forknum: Arr<ForkNumber>, nforks: number, old_nblocks: Arr<BlockNumber>, nblocks: Arr<BlockNumber>): void {
  let i: number = 0;
  // Get rid of any buffers for the about-to-be-deleted blocks. bufmgr will
  // just drop them without bothering to write the contents.
  DropRelationBuffers(reln, forknum, nforks, nblocks);
  // Send a shared-inval message to force other backends to close any smgr
  // references they may have for this rel.  This is useful because they
  // might have open file pointers to segments that got removed, and/or
  // smgr_targblock variables pointing past the new rel end.  (The inval
  // message will come back to our backend, too, causing a
  // probably-unnecessary local smgr flush.  But we don't expect that this
  // is a performance-critical path.)  As in the unlink code, we want to be
  // sure the message is sent before we start changing things on-disk.
  CacheInvalidateSmgr(setPlain(RelFileLocatorBackend.alloc(), reln.smgr_rlocator, 16));
  // Do the truncation
  for (i = 0; i < nforks; i++) {
    // Make the cached size invalid if we encounter an error.
    reln.smgr_cached_nblocks[forknum[i]] = InvalidBlockNumber;
    smgrsw[reln.smgr_which].smgr_truncate(reln, forknum[i], old_nblocks[i], nblocks[i]);
    // We might as well update the local smgr_cached_nblocks values. The
    // smgr cache inval message that this function sent will cause other
    // backends to invalidate their copies of smgr_cached_nblocks, and
    // these ones too at the next command boundary. But ensure they aren't
    // outright wrong until then.
    //
    // We can have nblocks > old_nblocks when a relation was truncated
    // multiple times, a replica applied all the truncations, and later
    // restarts from a restartpoint located before the truncations. The
    // relation on disk will be the size of the last truncate. When
    // replaying the first truncate, we will have nblocks > current size.
    // In such cases, smgr_truncate does nothing, so set the cached size
    // to the old size rather than the requested size.
    reln.smgr_cached_nblocks[forknum[i]] = nblocks[i] > old_nblocks[i] ? old_nblocks[i] : nblocks[i];
  }
}

/**
 * smgrregistersync() -- Request a relation to be sync'd at next checkpoint
 *
 * This can be used after calling smgrwrite() or smgrextend() with skipFsync =
 * true, to register the fsyncs that were skipped earlier.
 *
 * Note: be mindful that a checkpoint could already have happened between the
 * smgrwrite or smgrextend calls and this!  In that case, the checkpoint
 * already missed fsyncing this relation, and you should use smgrimmedsync
 * instead.  Most callers should use the bulk loading facility in bulk_write.c
 * which handles all that.
 */
export function smgrregistersync(reln: SMgrRelationData, forknum: ForkNumber): void {
  set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
  smgrsw[reln.smgr_which].smgr_registersync(reln, forknum);
  set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
}

/**
 * smgrimmedsync() -- Force the specified relation to stable storage.
 *
 * Synchronously force all previous writes to the specified relation
 * down to disk.
 *
 * This is useful for building completely new relations (eg, new
 * indexes).  Instead of incrementally WAL-logging the index build
 * steps, we can just write completed index pages to disk with smgrwrite
 * or smgrextend, and then fsync the completed index file before
 * committing the transaction.  (This is sufficient for purposes of
 * crash recovery, since it effectively duplicates forcing a checkpoint
 * for the completed index.  But it is *not* sufficient if one wishes
 * to use the WAL log for PITR or replication purposes: in that case
 * we have to make WAL entries as well.)
 *
 * The preceding writes should specify skipFsync = true to avoid
 * duplicative fsyncs.
 *
 * Note that you need to do FlushRelationBuffers() first if there is
 * any possibility that there are dirty buffers for the relation;
 * otherwise the sync is not very meaningful.
 *
 * Most callers should use the bulk loading facility in bulk_write.c
 * instead of calling this directly.
 */
export function smgrimmedsync(reln: SMgrRelationData, forknum: ForkNumber): void {
  set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
  smgrsw[reln.smgr_which].smgr_immedsync(reln, forknum);
  set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
}

/**
 * Return fd for the specified block number and update *off to the appropriate
 * position.
 *
 * This is only to be used for when AIO needs to perform the IO in a different
 * process than where it was issued (e.g. in an IO worker).
 */
export function smgrfd(reln: SMgrRelationData, forknum: ForkNumber, blocknum: BlockNumber, off: Arr<number>): number {
  let fd: number = 0;
  // The caller needs to prevent interrupts from being processed, otherwise
  // the FD could be closed prematurely.
  fd = smgrsw[reln.smgr_which].smgr_fd(reln, forknum, blocknum, off);
  return fd;
}

/**
 * AtEOXact_SMgr
 *
 * This routine is called during transaction commit or abort (it doesn't
 * particularly care which).  All unpinned SMgrRelation objects are destroyed.
 *
 * We do this as a compromise between wanting transient SMgrRelations to
 * live awhile (to amortize the costs of blind writes of multiple blocks)
 * and needing them to not live forever (since we're probably holding open
 * a kernel file descriptor for the underlying file, and we need to ensure
 * that gets closed reasonably soon if the file gets deleted).
 */
export function AtEOXact_SMgr(): void {
  smgrdestroyall();
}

/**
 * This routine is called when we are ordered to release all open files by a
 * ProcSignalBarrier.
 */
export function ProcessBarrierSmgrRelease(): boolean {
  smgrreleaseall();
  return true;
}

/**
 * Set target of the IO handle to be smgr and initialize all the relevant
 * pieces of data.
 */
export function pgaio_io_set_target_smgr(ioh: PgAioHandle, smgr: SMgrRelationData, forknum: ForkNumber, blocknum: BlockNumber, nblocks: number, skip_fsync: boolean): void {
  const sd: PgAioTargetData = pgaio_io_get_target_data(ioh);
  pgaio_io_set_target(ioh, PGAIO_TID_SMGR);
  // backend is implied via IO owner
  setPlain(sd.smgr, smgr.smgr_rlocator, 12);
  sd.smgr.forkNum = forknum;
  sd.$m.setU32(sd.$o + 12 /* smgr.blockNum */, blocknum);
  sd.$m.setU32(sd.$o + 16 /* smgr.nblocks */, nblocks >>> 0);
  sd.smgr.is_temp = smgr.smgr_rlocator.backend !== -1;
  // Temp relations should never be fsync'd
  sd.smgr.skip_fsync = skip_fsync && smgr.smgr_rlocator.backend === -1;
}

/**
 * Callback for the smgr AIO target, to reopen the file (e.g. because the IO
 * is executed in a worker).
 */
export function smgr_aio_reopen(ioh: PgAioHandle): void {
  const sd: PgAioTargetData = pgaio_io_get_target_data(ioh);
  const od: PgAioOpData = pgaio_io_get_op_data(ioh);
  let reln: SMgrRelationData = null;
  let procno: ProcNumber = 0;
  const off = [0];
  // The caller needs to prevent interrupts from being processed, otherwise
  // the FD could be closed again before we get to executing the IO.
  if (sd.smgr.is_temp) {
    procno = pgaio_io_get_owner(ioh);
  } else {
    procno = -1;
  }
  reln = smgropen(setPlain(RelFileLocator.alloc(), sd.smgr, 12), procno);
  switch (pgaio_io_get_op(ioh)) {
    case PGAIO_OP_INVALID:
      abort();
      break;
    case PGAIO_OP_READV:
      od.$m.setI32(od.$o /* read.fd */, smgrfd(reln, sd.smgr.forkNum, sd.$m.getU32(sd.$o + 12 /* smgr.blockNum */), off));
      break;
    case PGAIO_OP_WRITEV:
      od.$m.setI32(od.$o /* write.fd */, smgrfd(reln, sd.smgr.forkNum, sd.$m.getU32(sd.$o + 12 /* smgr.blockNum */), off));
      break;
  }
}

/** Callback for the smgr AIO target, describing the target of the IO. */
export function smgr_aio_describe_identity(sd: PgAioTargetData): Ptr {
  let desc: Ptr = null;
  let path = RelPathStr.alloc();
  setPlain(path, GetRelationPath(sd.$m.getU32(sd.$o + 4 /* smgr.rlocator.dbOid */), sd.$m.getU32(sd.$o /* smgr.rlocator.spcOid */), sd.$m.getU32(sd.$o + 8 /* smgr.rlocator.relNumber */), sd.smgr.is_temp ? MyProcNumber : -1, sd.smgr.forkNum), 72);
  if (sd.$m.getU32(sd.$o + 16 /* smgr.nblocks */) === 0) {
    desc = psprintf("file \"%s\"", path.str);
  } else if (sd.$m.getU32(sd.$o + 16 /* smgr.nblocks */) === 1) {
    desc = psprintf("block %u in file \"%s\"", sd.$m.getU32(sd.$o + 12 /* smgr.blockNum */), path.str);
  } else {
    desc = psprintf("blocks %u..%u in file \"%s\"", sd.$m.getU32(sd.$o + 12 /* smgr.blockNum */), (((sd.$m.getU32(sd.$o + 12 /* smgr.blockNum */) + sd.$m.getU32(sd.$o + 16 /* smgr.nblocks */)) >>> 0) - 1) >>> 0, path.str);
  }
  return desc;
}

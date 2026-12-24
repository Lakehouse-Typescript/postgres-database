// storage.c
//   code to create and destroy physical storage for relations
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/catalog/storage.c
//
// NOTES
//   Some of this code used to be in storage/smgr/smgr.c, and the
//   function names still reflect that.
import { visibilitymap_prepare_truncate } from '../access/heap/visibilitymap.ts';
import { GetCurrentTransactionNestLevel } from '../access/transam/xact.ts';
import { XLogFlush, wal_level } from '../access/transam/xlog.ts';
import { XLogBeginInsert, XLogInsert, XLogRegisterData, log_newpage_range } from '../access/transam/xloginsert.ts';
import { CreateFakeRelcacheEntry, FreeFakeRelcacheEntry, XLogTruncateRelation } from '../access/transam/xlogutils.ts';
import { FreeSpaceMapPrepareTruncateRel, FreeSpaceMapVacuumRange } from '../storage/freespace/freespace.ts';
import { MyProc } from '../storage/lmgr/proc.ts';
import { PageIsVerified, ignore_checksum_failure } from '../storage/page/bufpage.ts';
import { smgr_bulk_finish, smgr_bulk_get_buf, smgr_bulk_start_smgr, smgr_bulk_write } from '../storage/smgr/bulk_write.ts';
import { smgrclose, smgrcreate, smgrdosyncall, smgrdounlinkall, smgrexists, smgrnblocks, smgropen, smgrtruncate } from '../storage/smgr/smgr.ts';
import { pgstat_prepare_report_checksum_failure, pgstat_report_checksum_failures_in_db } from '../utils/activity/pgstat_database.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { CritSectionCount, MyProcNumber, ParallelLeaderProcNumber, set_CritSectionCount } from '../utils/init/globals.ts';
import { CurrentMemoryContext, TopMemoryContext, TopTransactionContext, mul_size } from '../utils/mmgr/mcxt.ts';
import { GetRelationPath } from '../../common/relpath.ts';
import { RM_SMGR_ID } from '../../include/access/rmgr.ts';
import { WAL_LEVEL_REPLICA } from '../../include/access/xlog.ts';
import { XLR_INFO_MASK, XLR_SPECIAL_REL_UPDATE } from '../../include/access/xlogrecord.ts';
import { RELPERSISTENCE_PERMANENT, RELPERSISTENCE_TEMP, RELPERSISTENCE_UNLOGGED } from '../../include/catalog/pg_class_d.ts';
import { SMGR_TRUNCATE_ALL, SMGR_TRUNCATE_FSM, SMGR_TRUNCATE_HEAP, SMGR_TRUNCATE_VM, XLOG_SMGR_CREATE, XLOG_SMGR_TRUNCATE, xl_smgr_create, xl_smgr_truncate } from '../../include/catalog/storage_xlog.ts';
import { FSM_FORKNUM, INIT_FORKNUM, MAIN_FORKNUM, MAX_FORKNUM, VISIBILITYMAP_FORKNUM } from '../../include/common/relpath.ts';
import { BLCKSZ } from '../../include/pg_config.ts';
import { InvalidBlockNumber } from '../../include/storage/block.ts';
import { BlockNumberIsValid } from '../../include/storage/block.inline.ts';
import { PIV_IGNORE_CHECKSUM_FAILURE, PIV_LOG_WARNING } from '../../include/storage/bufpage.ts';
import { DELAY_CHKPT_COMPLETE, DELAY_CHKPT_START } from '../../include/storage/proc.ts';
import { RelFileLocator, RelFileLocatorBackend } from '../../include/storage/relfilelocator.ts';
import { smgrread } from '../../include/storage/smgr.inline.ts';
import { HASHCTL, HASH_BLOBS, HASH_CONTEXT, HASH_ELEM, HASH_ENTER, HASH_FIND, HASH_REMOVE, HASH_SEQ_STATUS } from '../../include/utils/hsearch.ts';
import { RelationCloseSmgr, RelationGetSmgr } from '../../include/utils/rel.inline.ts';
import { $, Arr, Layout, Ptr, Struct, elemAt, memset, newArray, reallocArr, setPlain, sizeof } from '../../runtime/c.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { hash_create, hash_destroy, hash_get_num_entries, hash_search, hash_seq_init, hash_seq_search } from '../../runtime/hash.ts';
import { pfree } from '../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import type { BulkWriteState } from '../storage/smgr/bulk_write.ts';
import type { XLogRecPtr } from '../../include/access/xlogdefs.ts';
import type { XLogReaderState } from '../../include/access/xlogreader.ts';
import type { PGIOAlignedBlock } from '../../include/c.ts';
import type { ForkNumber, RelPathStr } from '../../include/common/relpath.ts';
import type { BlockNumber } from '../../include/storage/block.ts';
import type { ProcNumber } from '../../include/storage/procnumber.ts';
import type { SMgrRelationData } from '../../include/storage/smgr.ts';
import type { RelationData } from '../../include/utils/rel.ts';
import type { HTAB } from '../../runtime/hash.ts';

export class PendingRelDelete extends Struct {
  /** relation that may need to be deleted */
  rlocator: RelFileLocator = RelFileLocator.alloc();
  /** INVALID_PROC_NUMBER if not a temp rel */
  procNumber: ProcNumber = 0;
  /** T=delete at commit; F=delete at abort */
  atCommit: boolean = false;
  /** xact nesting level of request */
  nestLevel: number = 0;
  /** linked-list link */
  next: PendingRelDelete = null;
  $copy(s: any): void { this.rlocator.$set(s.rlocator); this.procNumber = s.procNumber; this.atCommit = s.atCommit; this.nestLevel = s.nestLevel; this.next = s.next; }
  $clear(): void { memset(this.rlocator, 0, RelFileLocator.$size); this.procNumber = 0; this.atCommit = false; this.nestLevel = 0; this.next = null; }
  static at(p: PendingRelDelete, i: number): PendingRelDelete { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["rlocator", 0, "mem", 0, () => RelFileLocator], ["procNumber", 12, "i32", 0], ["atCommit", 16, "bool", 0], ["nestLevel", 20, "i32", 0], ["next", 24, "ptr", 0]];
}

export class PendingRelSync extends Struct {
  rlocator: RelFileLocator = RelFileLocator.alloc();
  /** Has the file experienced truncation? */
  is_truncated: boolean = false;
  $copy(s: any): void { this.rlocator.$set(s.rlocator); this.is_truncated = s.is_truncated; }
  $clear(): void { memset(this.rlocator, 0, RelFileLocator.$size); this.is_truncated = false; }
  static at(p: PendingRelSync, i: number): PendingRelSync { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["rlocator", 0, "mem", 0, () => RelFileLocator], ["is_truncated", 12, "bool", 0]];
}

/** For error reports. */
const $c = 'storage.c';

// GUC variables
export let wal_skip_threshold: number = 2048; // in kilobytes
export function set_wal_skip_threshold(v: number): number { return (wal_skip_threshold = v); }

// We keep a list of all relations (represented as RelFileLocator values)
// that have been created or deleted in the current transaction.  When
// a relation is created, we create the physical file immediately, but
// remember it so that we can delete the file again if the current
// transaction is aborted.  Conversely, a deletion request is NOT
// executed immediately, but is just entered in the list.  When and if
// the transaction commits, we can delete the physical file.
//
// To handle subtransactions, every entry is marked with its transaction
// nesting level.  At subtransaction commit, we reassign the subtransaction's
// entries to the parent nesting level.  At subtransaction abort, we can
// immediately execute the abort-time actions for all entries of the current
// nesting level.
//
// NOTE: the list is kept in TopMemoryContext to be sure it won't disappear
// unbetimes.  It'd probably be OK to keep it in TopTransactionContext,
// but I'm being paranoid.
// relation that may need to be deleted
// INVALID_PROC_NUMBER if not a temp rel
// T=delete at commit; F=delete at abort
// xact nesting level of request
// linked-list link
// Has the file experienced truncation?
export let pendingDeletes: PendingRelDelete = null; // head of linked list
export function set_pendingDeletes(v: PendingRelDelete): PendingRelDelete { return (pendingDeletes = v); }

export let pendingSyncHash: HTAB = null;
export function set_pendingSyncHash(v: HTAB): HTAB { return (pendingSyncHash = v); }

/**
 * AddPendingSync
 *   Queue an at-commit fsync.
 */
export function AddPendingSync(rlocator: RelFileLocator): void {
  let pending: PendingRelSync = null;
  const found = [false];
  // create the hash if not yet
  if (pendingSyncHash === null) {
    const ctl = new HASHCTL();
    ctl.keysize = RelFileLocator.$size;
    ctl.entrysize = PendingRelSync.$size, ctl.$entry = PendingRelSync;
    ctl.hcxt = TopTransactionContext;
    pendingSyncHash = hash_create($("pending sync hash"), 16n, ctl, HASH_ELEM | HASH_BLOBS | HASH_CONTEXT);
  }
  pending = hash_search(pendingSyncHash, rlocator, HASH_ENTER, found);
  pending.is_truncated = false;
}

/**
 * RelationCreateStorage
 *   Create physical storage for a relation.
 *
 * Create the underlying disk file storage for the relation. This only
 * creates the main fork; additional forks are created lazily by the
 * modules that need them.
 *
 * This function is transactional. The creation is WAL-logged, and if the
 * transaction aborts later on, the storage will be destroyed.  A caller
 * that does not want the storage to be destroyed in case of an abort may
 * pass register_delete = false.
 */
export function RelationCreateStorage(rlocator: RelFileLocator, relpersistence: number, register_delete: boolean): SMgrRelationData {
  let srel: SMgrRelationData = null;
  let procNumber: ProcNumber = 0;
  let needs_wal: boolean = false; // couldn't update pendingSyncHash
  switch (relpersistence) {
    case RELPERSISTENCE_TEMP:
      procNumber = ParallelLeaderProcNumber === -1 ? MyProcNumber : ParallelLeaderProcNumber;
      needs_wal = false;
      break;
    case RELPERSISTENCE_UNLOGGED:
      procNumber = -1;
      needs_wal = false;
      break;
    case RELPERSISTENCE_PERMANENT:
      procNumber = -1;
      needs_wal = true;
      break;
    default:
      throw elog(21, $c, 146, 'RelationCreateStorage')("invalid relpersistence: %c", relpersistence);
      return null; // placate compiler
  }
  srel = smgropen(setPlain(RelFileLocator.alloc(), rlocator, 12), procNumber);
  smgrcreate(srel, MAIN_FORKNUM, false);
  if (needs_wal) {
    log_smgrcreate(srel.smgr_rlocator, MAIN_FORKNUM);
  }
  // Add the relation to the list of stuff to delete at abort, if we are
  // asked to do so.
  if (register_delete) {
    let pending: PendingRelDelete = null;
    pending = new PendingRelDelete();
    setPlain(pending.rlocator, rlocator, 12);
    pending.procNumber = procNumber;
    pending.atCommit = false; // delete if abort
    pending.nestLevel = GetCurrentTransactionNestLevel();
    pending.next = pendingDeletes;
    pendingDeletes = pending;
  }
  if (relpersistence === RELPERSISTENCE_PERMANENT && !(wal_level >= WAL_LEVEL_REPLICA)) {
    AddPendingSync(rlocator);
  }
  return srel;
}

/** Perform XLogInsert of an XLOG_SMGR_CREATE record to WAL. */
export function log_smgrcreate(rlocator: RelFileLocator, forkNum: ForkNumber): void {
  const xlrec = xl_smgr_create.alloc();
  // Make an XLOG entry reporting the file creation.
  setPlain(xlrec, rlocator, 12);
  xlrec.forkNum = forkNum;
  XLogBeginInsert();
  XLogRegisterData(xlrec, sizeof(xl_smgr_create));
  XLogInsert(RM_SMGR_ID, XLOG_SMGR_CREATE | XLR_SPECIAL_REL_UPDATE);
}

/**
 * RelationDropStorage
 *   Schedule unlinking of physical storage at transaction commit.
 */
export function RelationDropStorage(rel: RelationData): void {
  let pending: PendingRelDelete = null;
  // Add the relation to the list of stuff to delete at commit
  pending = new PendingRelDelete();
  setPlain(pending.rlocator, rel.rd_locator, 12);
  pending.procNumber = rel.rd_backend;
  pending.atCommit = true; // delete if commit
  pending.nestLevel = GetCurrentTransactionNestLevel();
  pending.next = pendingDeletes;
  pendingDeletes = pending;
  // NOTE: if the relation was created in this transaction, it will now be
  // present in the pending-delete list twice, once with atCommit true and
  // once with atCommit false.  Hence, it will be physically deleted at end
  // of xact in either case (and the other entry will be ignored by
  // smgrDoPendingDeletes, so no error will occur).  We could instead remove
  // the existing list entry and delete the physical file immediately, but
  // for now I'll keep the logic simple.
  RelationCloseSmgr(rel);
}

/**
 * RelationPreserveStorage
 *   Mark a relation as not to be deleted after all.
 *
 * We need this function because relation mapping changes are committed
 * separately from commit of the whole transaction, so it's still possible
 * for the transaction to abort after the mapping update is done.
 * When a new physical relation is installed in the map, it would be
 * scheduled for delete-on-abort, so we'd delete it, and be in trouble.
 * The relation mapper fixes this by telling us to not delete such relations
 * after all as part of its commit.
 *
 * We also use this to reuse an old build of an index during ALTER TABLE, this
 * time removing the delete-at-commit entry.
 *
 * No-op if the relation is not among those scheduled for deletion.
 */
export function RelationPreserveStorage(rlocator: RelFileLocator, atCommit: boolean): void {
  let pending: PendingRelDelete = null;
  let prev: PendingRelDelete = null;
  let next: PendingRelDelete = null;
  prev = null;
  for (pending = pendingDeletes; pending !== null; pending = next) {
    next = pending.next;
    if (rlocator.relNumber === pending.rlocator.relNumber && rlocator.dbOid === pending.rlocator.dbOid && rlocator.spcOid === pending.rlocator.spcOid && pending.atCommit === atCommit) {
      // unlink and delete list entry
      if (prev) {
        prev.next = next;
      } else {
        pendingDeletes = next;
      }
      pfree(pending);
      // prev does not change
    } else {
      // unrelated entry, don't touch it
      prev = pending;
    }
  }
}

/**
 * RelationTruncate
 *   Physically truncate a relation to the specified number of blocks.
 *
 * This includes getting rid of any buffers for the blocks that are to be
 * dropped.
 */
export function RelationTruncate(rel: RelationData, nblocks: BlockNumber): void {
  let fsm: boolean = false;
  let vm: boolean = false;
  let need_fsm_vacuum: boolean = false;
  let nforks: number = 0;
  let reln: SMgrRelationData = null;
  // Make sure smgr_targblock etc aren't pointing somewhere past new end.
  // (Note: don't rely on this reln pointer below this loop.)
  reln = RelationGetSmgr(rel);
  reln.smgr_targblock = InvalidBlockNumber;
  for (let i: number = 0; i <= MAX_FORKNUM; ++i) {
    reln.smgr_cached_nblocks[i] = InvalidBlockNumber;
  }
  const forks = new Int32Array(3);
  // Prepare for truncation of MAIN fork of the relation
  forks[nforks] = MAIN_FORKNUM;
  const old_blocks = new Uint32Array(3);
  old_blocks[nforks] = smgrnblocks(reln, MAIN_FORKNUM);
  const blocks = new Uint32Array(3);
  blocks[nforks] = nblocks;
  nforks++;
  // Prepare for truncation of the FSM if it exists
  fsm = smgrexists(RelationGetSmgr(rel), FSM_FORKNUM);
  if (fsm) {
    blocks[nforks] = FreeSpaceMapPrepareTruncateRel(rel, nblocks);
    if (BlockNumberIsValid(blocks[nforks])) {
      forks[nforks] = FSM_FORKNUM;
      old_blocks[nforks] = smgrnblocks(reln, FSM_FORKNUM);
      nforks++;
      need_fsm_vacuum = true;
    }
  }
  // Prepare for truncation of the visibility map too if it exists
  vm = smgrexists(RelationGetSmgr(rel), VISIBILITYMAP_FORKNUM);
  if (vm) {
    blocks[nforks] = visibilitymap_prepare_truncate(rel, nblocks);
    if (BlockNumberIsValid(blocks[nforks])) {
      forks[nforks] = VISIBILITYMAP_FORKNUM;
      old_blocks[nforks] = smgrnblocks(reln, VISIBILITYMAP_FORKNUM);
      nforks++;
    }
  }
  RelationPreTruncate(rel);
  // The code which follows can interact with concurrent checkpoints in two
  // separate ways.
  //
  // First, the truncation operation might drop buffers that the checkpoint
  // otherwise would have flushed. If it does, then it's essential that the
  // files actually get truncated on disk before the checkpoint record is
  // written. Otherwise, if reply begins from that checkpoint, the
  // to-be-truncated blocks might still exist on disk but have older
  // contents than expected, which can cause replay to fail. It's OK for the
  // blocks to not exist on disk at all, but not for them to have the wrong
  // contents. For this reason, we need to set DELAY_CHKPT_COMPLETE while
  // this code executes.
  //
  // Second, the call to smgrtruncate() below will in turn call
  // RegisterSyncRequest(). We need the sync request created by that call to
  // be processed before the checkpoint completes. CheckPointGuts() will
  // call ProcessSyncRequests(), but if we register our sync request after
  // that happens, then the WAL record for the truncation could end up
  // preceding the checkpoint record, while the actual sync doesn't happen
  // until the next checkpoint. To prevent that, we need to set
  // DELAY_CHKPT_START here. That way, if the XLOG_SMGR_TRUNCATE precedes
  // the redo pointer of a concurrent checkpoint, we're guaranteed that the
  // corresponding sync request will be processed before the checkpoint
  // completes.
  MyProc.delayChkptFlags |= DELAY_CHKPT_START | DELAY_CHKPT_COMPLETE;
  // We WAL-log the truncation first and then truncate in a critical
  // section. Truncation drops buffers, even if dirty, and then truncates
  // disk files. All of that work needs to complete before the lock is
  // released, or else old versions of pages on disk that are missing recent
  // changes would become accessible again.  We'll try the whole operation
  // again in crash recovery if we panic, but even then we can't give up
  // because we don't want standbys' relation sizes to diverge and break
  // replay or visibility invariants downstream.  The critical section also
  // suppresses interrupts.
  //
  // (See also visibilitymap.c if changing this code.)
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  if (rel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || rel.rd_createSubid === 0 && rel.rd_firstRelfilelocatorSubid === 0)) {
    // Make an XLOG entry reporting the file truncation.
    let lsn: XLogRecPtr = 0;
    const xlrec = xl_smgr_truncate.alloc();
    xlrec.blkno = nblocks;
    setPlain(xlrec.rlocator, rel.rd_locator, 12);
    xlrec.flags = SMGR_TRUNCATE_ALL;
    XLogBeginInsert();
    XLogRegisterData(xlrec, xl_smgr_truncate.$size);
    lsn = XLogInsert(RM_SMGR_ID, XLOG_SMGR_TRUNCATE | XLR_SPECIAL_REL_UPDATE);
    // Flush, because otherwise the truncation of the main relation might
    // hit the disk before the WAL record, and the truncation of the FSM
    // or visibility map. If we crashed during that window, we'd be left
    // with a truncated heap, but the FSM or visibility map would still
    // contain entries for the non-existent heap pages, and standbys would
    // also never replay the truncation.
    XLogFlush(lsn);
  }
  // This will first remove any buffers from the buffer pool that should no
  // longer exist after truncation is complete, and then truncate the
  // corresponding files on disk.
  smgrtruncate(RelationGetSmgr(rel), forks, nforks, old_blocks, blocks);
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  // We've done all the critical work, so checkpoints are OK now.
  MyProc.delayChkptFlags &= -4;
  // Update upper-level FSM pages to account for the truncation. This is
  // important because the just-truncated pages were likely marked as
  // all-free, and would be preferentially selected.
  //
  // NB: There's no point in delaying checkpoints until this is done.
  // Because the FSM is not WAL-logged, we have to be prepared for the
  // possibility of corruption after a crash anyway.
  if (need_fsm_vacuum) {
    FreeSpaceMapVacuumRange(rel, nblocks, InvalidBlockNumber);
  }
}

/**
 * RelationPreTruncate
 *   Perform AM-independent work before a physical truncation.
 *
 * If an access method's relation_nontransactional_truncate does not call
 * RelationTruncate(), it must call this before decreasing the table size.
 */
export function RelationPreTruncate(rel: RelationData): void {
  let pending: PendingRelSync = null;
  if (pendingSyncHash === null) {
    return;
  }
  pending = hash_search(pendingSyncHash, RelationGetSmgr(rel).smgr_rlocator, HASH_FIND, null);
  if (pending) {
    pending.is_truncated = true;
  }
}

/**
 * Copy a fork's data, block by block.
 *
 * Note that this requires that there is no dirty data in shared buffers. If
 * it's possible that there are, callers need to flush those using
 * e.g. FlushRelationBuffers(rel).
 *
 * Also note that this is frequently called via locutions such as
 *   RelationCopyStorage(RelationGetSmgr(rel), ...);
 * That's safe only because we perform only smgr and WAL operations here.
 * If we invoked anything else, a relcache flush could cause our SMgrRelation
 * argument to become a dangling pointer.
 */
export function RelationCopyStorage(src: SMgrRelationData, dst: SMgrRelationData, forkNum: ForkNumber, relpersistence: number): void {
  let use_wal: boolean = false;
  let copying_initfork: boolean = false;
  let nblocks: BlockNumber = 0;
  let blkno: BlockNumber = 0;
  let bulkstate: BulkWriteState = null;
  // The init fork for an unlogged relation in many respects has to be
  // treated the same as normal relation, changes need to be WAL logged and
  // it needs to be synced to disk.
  copying_initfork = relpersistence === RELPERSISTENCE_UNLOGGED && (forkNum | 0) === INIT_FORKNUM;
  // We need to log the copied data in WAL iff WAL archiving/streaming is
  // enabled AND it's a permanent relation.  This gives the same answer as
  // "RelationNeedsWAL(rel) || copying_initfork", because we know the
  // current operation created new relation storage.
  use_wal = wal_level >= WAL_LEVEL_REPLICA && (relpersistence === RELPERSISTENCE_PERMANENT || copying_initfork);
  bulkstate = smgr_bulk_start_smgr(dst, forkNum, use_wal);
  nblocks = smgrnblocks(src, forkNum);
  for (blkno = 0; blkno < nblocks; blkno++) {
    let buf: PGIOAlignedBlock = null;
    let piv_flags: number = 0;
    const checksum_failure = [false];
    let verified: boolean = false;
    // If we got a cancel signal during the copy of the data, quit
    CHECK_FOR_INTERRUPTS();
    buf = smgr_bulk_get_buf(bulkstate);
    smgrread(src, forkNum, blkno, buf);
    piv_flags = PIV_LOG_WARNING;
    if (ignore_checksum_failure) {
      piv_flags |= PIV_IGNORE_CHECKSUM_FAILURE;
    }
    verified = PageIsVerified(buf, blkno, piv_flags, checksum_failure);
    if (checksum_failure[0]) {
      const rloc = setPlain(RelFileLocatorBackend.alloc(), src.smgr_rlocator, 16);
      pgstat_prepare_report_checksum_failure(rloc.$m.getU32(rloc.$o + 4 /* locator.dbOid */));
      pgstat_report_checksum_failures_in_db(rloc.$m.getU32(rloc.$o + 4 /* locator.dbOid */), 1);
    }
    if (!verified) {
      // For paranoia's sake, capture the file path before invoking the
      // ereport machinery.  This guards against the possibility of a
      // relcache flush caused by, e.g., an errcontext callback.
      // (errcontext callbacks shouldn't be risking any such thing, but
      // people have been known to forget that rule.)
      const relpath = GetRelationPath(src.smgr_rlocator.dbOid, src.smgr_rlocator.spcOid, src.smgr_rlocator.relNumber, src.smgr_rlocator.backend, forkNum);
      throw ereport(21, $c, 547, 'RelationCopyStorage')(errcode(16779816), errmsg("invalid page in block %u of relation \"%s\"", blkno, relpath.str));
    }
    // Queue the page for WAL-logging and writing out.  Unfortunately we
    // don't know what kind of a page this is, so we have to log the full
    // page including any unused space.
    smgr_bulk_write(bulkstate, blkno, buf, false);
  }
  smgr_bulk_finish(bulkstate);
}

/**
 * RelFileLocatorSkippingWAL
 *   Check if a BM_PERMANENT relfilelocator is using WAL.
 *
 * Changes to certain relations must not write WAL; see "Skipping WAL for
 * New RelFileLocator" in src/backend/access/transam/README.  Though it is
 * known from Relation efficiently, this function is intended for the code
 * paths not having access to Relation.
 */
export function RelFileLocatorSkippingWAL(rlocator: RelFileLocator): boolean {
  if (pendingSyncHash === null || hash_search(pendingSyncHash, rlocator, HASH_FIND, null) === null) {
    return false;
  }
  return true;
}

/**
 * EstimatePendingSyncsSpace
 *   Estimate space needed to pass syncs to parallel workers.
 */
export function EstimatePendingSyncsSpace(): number {
  let entries: bigint = 0n;
  entries = pendingSyncHash ? hash_get_num_entries(pendingSyncHash) : 0n;
  return mul_size(Number(BigInt.asIntN(64, 1n + entries)), RelFileLocator.$size);
}

/**
 * SerializePendingSyncs
 *   Serialize syncs for parallel workers.
 */
export function SerializePendingSyncs(maxSize: number, startAddress: Ptr): void {
  let tmphash: HTAB = null;
  let ctl: HASHCTL;
  let scan: HASH_SEQ_STATUS;
  let sync: PendingRelSync = null;
  let delete_: PendingRelDelete = null;
  let src: RelFileLocator = null;
  let dest: RelFileLocator = null;
  terminate: {
    ctl = new HASHCTL();
    scan = new HASH_SEQ_STATUS();
    dest = RelFileLocator.of(startAddress);
    if (pendingSyncHash === null) {
      break terminate;
    }
    // Create temporary hash to collect active relfilelocators
    ctl.keysize = RelFileLocator.$size;
    ctl.entrysize = RelFileLocator.$size, ctl.$entry = RelFileLocator;
    ctl.hcxt = CurrentMemoryContext;
    tmphash = hash_create($("tmp relfilelocators"), hash_get_num_entries(pendingSyncHash), ctl, HASH_ELEM | HASH_BLOBS | HASH_CONTEXT);
    // collect all rlocator from pending syncs
    hash_seq_init(scan, pendingSyncHash);
    while (sync = hash_seq_search(scan)) {
      hash_search(tmphash, sync.rlocator, HASH_ENTER, null);
    }
    // remove deleted rnodes
    for (delete_ = pendingDeletes; delete_ !== null; delete_ = delete_.next) {
      if (delete_.atCommit) {
        hash_search(tmphash, delete_.rlocator, HASH_REMOVE, null);
      }
    }
    hash_seq_init(scan, tmphash);
    while (src = RelFileLocator.of(hash_seq_search(scan))) {
      setPlain((dest = RelFileLocator.at(dest, 1), RelFileLocator.at(dest, -1)), src, 12);
    }
    hash_destroy(tmphash);
  }
  memset(dest, 0, RelFileLocator.$size);
}

/**
 * RestorePendingSyncs
 *   Restore syncs within a parallel worker.
 *
 * RelationNeedsWAL() and RelFileLocatorSkippingWAL() must offer the correct
 * answer to parallel workers.  Only smgrDoPendingSyncs() reads the
 * is_truncated field, at end of transaction.  Hence, don't restore it.
 */
export function RestorePendingSyncs(startAddress: Ptr): void {
  let rlocator: RelFileLocator = null;
  for (rlocator = RelFileLocator.of(startAddress); rlocator.relNumber !== 0; rlocator = RelFileLocator.at(rlocator, 1)) {
    AddPendingSync(rlocator);
  }
}

/**
 * smgrDoPendingDeletes() -- Take care of relation deletes at end of xact.
 *
 * This also runs when aborting a subxact; we want to clean up a failed
 * subxact immediately.
 *
 * Note: It's possible that we're being asked to remove a relation that has
 * no physical storage in any fork. In particular, it's possible that we're
 * cleaning up an old temporary relation for which RemovePgTempFiles has
 * already recovered the physical storage.
 */
export function smgrDoPendingDeletes(isCommit: boolean): void {
  const nestLevel: number = GetCurrentTransactionNestLevel();
  let pending: PendingRelDelete = null;
  let prev: PendingRelDelete = null;
  let next: PendingRelDelete = null;
  let nrels: number = 0;
  let maxrels: number = 0;
  let srels: Arr<SMgrRelationData> = null;
  prev = null;
  for (pending = pendingDeletes; pending !== null; pending = next) {
    next = pending.next;
    if (pending.nestLevel < nestLevel) {
      // outer-level entries should not be processed yet
      prev = pending;
    } else {
      // unlink list entry first, so we don't retry on failure
      if (prev) {
        prev.next = next;
      } else {
        pendingDeletes = next;
      }
      // do deletion if called for
      if (pending.atCommit === isCommit) {
        let srel: SMgrRelationData = null;
        srel = smgropen(setPlain(RelFileLocator.alloc(), pending.rlocator, 12), pending.procNumber);
        // allocate the initial array, or extend it, if needed
        if (maxrels === 0) {
          maxrels = 8;
          srels = newArray(maxrels, null);
        } else if (maxrels <= nrels) {
          maxrels = maxrels * 2;
          srels = reallocArr(srels, "ptr", 8 * maxrels);
        }
        srels[nrels++] = srel;
      }
      // must explicitly free the list entry
      pfree(pending);
      // prev does not change
    }
  }
  if (nrels > 0) {
    smgrdounlinkall(srels, nrels, false);
    for (let i: number = 0; i < nrels; i++) {
      smgrclose(srels[i]);
    }
    pfree(srels);
  }
}

/** smgrDoPendingSyncs() -- Take care of relation syncs at end of xact. */
export function smgrDoPendingSyncs(isCommit: boolean, isParallelWorker: boolean): void {
  let pending: PendingRelDelete = null;
  let nrels: number = 0;
  let maxrels: number = 0;
  let srels: Arr<SMgrRelationData> = null;
  let pendingsync: PendingRelSync = null;
  if (pendingSyncHash === null) {
    return; // no relation needs sync
  }
  // Abort -- just throw away all pending syncs
  if (!isCommit) {
    pendingSyncHash = null;
    return;
  }
  // Parallel worker -- just throw away all pending syncs
  if (isParallelWorker) {
    pendingSyncHash = null;
    return;
  }
  // Skip syncing nodes that smgrDoPendingDeletes() will delete.
  for (pending = pendingDeletes; pending !== null; pending = pending.next) {
    if (pending.atCommit) {
      hash_search(pendingSyncHash, pending.rlocator, HASH_REMOVE, null);
    }
  }
  const scan = new HASH_SEQ_STATUS();
  hash_seq_init(scan, pendingSyncHash);
  while (pendingsync = hash_seq_search(scan)) {
    let fork: ForkNumber = 0;
    let total_blocks: bigint = 0n;
    let srel: SMgrRelationData = null;
    srel = smgropen(setPlain(RelFileLocator.alloc(), pendingsync.rlocator, 12), -1);
    const nblocks = [0, 0, 0, 0];
    // We emit newpage WAL records for smaller relations.
    //
    // Small WAL records have a chance to be flushed along with other
    // backends' WAL records.  We emit WAL records instead of syncing for
    // files that are smaller than a certain threshold, expecting faster
    // commit.  The threshold is defined by the GUC wal_skip_threshold.
    if (!pendingsync.is_truncated) {
      for (fork = 0; (fork | 0) <= MAX_FORKNUM; fork++) {
        if (smgrexists(srel, fork)) {
          const n: BlockNumber = smgrnblocks(srel, fork);
          // we shouldn't come here for unlogged relations
          nblocks[fork] = n;
          total_blocks = BigInt.asUintN(64, total_blocks + BigInt(n));
        } else {
          nblocks[fork] = InvalidBlockNumber;
        }
      }
    }
    // Sync file or emit WAL records for its contents.
    //
    // Although we emit WAL record if the file is small enough, do file
    // sync regardless of the size if the file has experienced a
    // truncation. It is because the file would be followed by trailing
    // garbage blocks after a crash recovery if, while a past longer file
    // had been flushed out, we omitted syncing-out of the file and
    // emitted WAL instead.  You might think that we could choose WAL if
    // the current main fork is longer than ever, but there's a case where
    // main fork is longer than ever but FSM fork gets shorter.
    if (pendingsync.is_truncated || total_blocks >= BigInt.asUintN(64, BigInt.asUintN(64, BigInt(wal_skip_threshold)) * 1024n) / 8192n) {
      // allocate the initial array, or extend it, if needed
      if (maxrels === 0) {
        maxrels = 8;
        srels = newArray(maxrels, null);
      } else if (maxrels <= nrels) {
        maxrels = maxrels * 2;
        srels = reallocArr(srels, "ptr", 8 * maxrels);
      }
      srels[nrels++] = srel;
    } else {
      // Emit WAL records for all blocks.  The file is small enough.
      for (fork = 0; (fork | 0) <= MAX_FORKNUM; fork++) {
        const n: number = nblocks[fork] | 0;
        let rel: RelationData = null;
        if (!BlockNumberIsValid(n >>> 0)) {
          continue;
        }
        // Emit WAL for the whole file.  Unfortunately we don't know
        // what kind of a page this is, so we have to log the full
        // page including any unused space.  ReadBufferExtended()
        // counts some pgstat events; unfortunately, we discard them.
        rel = CreateFakeRelcacheEntry(setPlain(RelFileLocator.alloc(), srel.smgr_rlocator, 12));
        log_newpage_range(rel, fork, 0, n >>> 0, false);
        FreeFakeRelcacheEntry(rel);
      }
    }
  }
  pendingSyncHash = null;
  if (nrels > 0) {
    smgrdosyncall(srels, nrels);
    pfree(srels);
  }
}

/**
 * smgrGetPendingDeletes() -- Get a list of non-temp relations to be deleted.
 *
 * The return value is the number of relations scheduled for termination.
 * *ptr is set to point to a freshly-palloc'd array of RelFileLocators.
 * If there are no relations to be deleted, *ptr is set to NULL.
 *
 * Only non-temporary relations are included in the returned list.  This is OK
 * because the list is used only in contexts where temporary relations don't
 * matter: we're either writing to the two-phase state file (and transactions
 * that have touched temp tables can't be prepared) or we're writing to xlog
 * (and all temporary files will be zapped if we restart anyway, so no need
 * for redo to do it also).
 *
 * Note that the list does not include anything scheduled for termination
 * by upper-level transactions.
 */
export function smgrGetPendingDeletes(forCommit: boolean, ptr: Arr<RelFileLocator>): number {
  const nestLevel: number = GetCurrentTransactionNestLevel();
  let nrels: number = 0;
  let rptr: RelFileLocator = null;
  let pending: PendingRelDelete = null;
  nrels = 0;
  for (pending = pendingDeletes; pending !== null; pending = pending.next) {
    if (pending.nestLevel >= nestLevel && pending.atCommit === forCommit && pending.procNumber === -1) {
      nrels++;
    }
  }
  if (nrels === 0) {
    ptr[0] = null;
    return 0;
  }
  rptr = RelFileLocator.palloc(RelFileLocator.$size * nrels);
  ptr[0] = rptr;
  for (pending = pendingDeletes; pending !== null; pending = pending.next) {
    if (pending.nestLevel >= nestLevel && pending.atCommit === forCommit && pending.procNumber === -1) {
      setPlain(rptr, pending.rlocator, 12);
      rptr = RelFileLocator.at(rptr, 1);
    }
  }
  return nrels;
}

/**
 * PostPrepare_smgr -- Clean up after a successful PREPARE
 *
 * What we have to do here is throw away the in-memory state about pending
 * relation deletes.  It's all been recorded in the 2PC state file and
 * it's no longer smgr's job to worry about it.
 */
export function PostPrepare_smgr(): void {
  let pending: PendingRelDelete = null;
  let next: PendingRelDelete = null;
  for (pending = pendingDeletes; pending !== null; pending = next) {
    next = pending.next;
    pendingDeletes = next;
    // must explicitly free the list entry
    pfree(pending);
  }
}

/**
 * AtSubCommit_smgr() --- Take care of subtransaction commit.
 *
 * Reassign all items in the pending-deletes list to the parent transaction.
 */
export function AtSubCommit_smgr(): void {
  const nestLevel: number = GetCurrentTransactionNestLevel();
  let pending: PendingRelDelete = null;
  for (pending = pendingDeletes; pending !== null; pending = pending.next) {
    if (pending.nestLevel >= nestLevel) {
      pending.nestLevel = nestLevel - 1;
    }
  }
}

/**
 * AtSubAbort_smgr() --- Take care of subtransaction abort.
 *
 * Delete created relations and forget about deleted relations.
 * We can execute these operations immediately because we know this
 * subtransaction will not commit.
 */
export function AtSubAbort_smgr(): void {
  smgrDoPendingDeletes(false);
}

export function smgr_redo(record: XLogReaderState): void {
  const lsn: XLogRecPtr = record.EndRecPtr;
  const info: number = (record.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  // Backup blocks are not used in smgr records
  if (info === XLOG_SMGR_CREATE) {
    const xlrec: xl_smgr_create = xl_smgr_create.of(record.record.main_data);
    let reln: SMgrRelationData = null;
    reln = smgropen(setPlain(RelFileLocator.alloc(), xlrec, 12), -1);
    smgrcreate(reln, xlrec.forkNum, true);
  } else if (info === XLOG_SMGR_TRUNCATE) {
    const xlrec: xl_smgr_truncate = xl_smgr_truncate.of(record.record.main_data);
    let reln: SMgrRelationData = null;
    let rel: RelationData = null;
    let nforks: number = 0;
    let need_fsm_vacuum: boolean = false;
    reln = smgropen(setPlain(RelFileLocator.alloc(), xlrec.rlocator, 12), -1);
    // Forcibly create relation if it doesn't exist (which suggests that
    // it was dropped somewhere later in the WAL sequence).  As in
    // XLogReadBufferForRedo, we prefer to recreate the rel and replay the
    // log as best we can until the drop is seen.
    smgrcreate(reln, MAIN_FORKNUM, true);
    // Before we perform the truncation, update minimum recovery point to
    // cover this WAL record. Once the relation is truncated, there's no
    // going back. The buffer manager enforces the WAL-first rule for
    // normal updates to relation files, so that the minimum recovery
    // point is always updated before the corresponding change in the data
    // file is flushed to disk. We have to do the same manually here.
    //
    // Doing this before the truncation means that if the truncation fails
    // for some reason, you cannot start up the system even after restart,
    // until you fix the underlying situation so that the truncation will
    // succeed. Alternatively, we could update the minimum recovery point
    // after truncation, but that would leave a small window where the
    // WAL-first rule could be violated.
    XLogFlush(lsn);
    const old_blocks = new Uint32Array(3);
    const blocks = new Uint32Array(3);
    const forks = new Int32Array(3);
    // Prepare for truncation of MAIN fork
    if ((xlrec.flags & SMGR_TRUNCATE_HEAP) !== 0) {
      forks[nforks] = MAIN_FORKNUM;
      old_blocks[nforks] = smgrnblocks(reln, MAIN_FORKNUM);
      blocks[nforks] = xlrec.blkno;
      nforks++;
      // Also tell xlogutils.c about it
      XLogTruncateRelation(setPlain(RelFileLocator.alloc(), xlrec.rlocator, 12), MAIN_FORKNUM, xlrec.blkno);
    }
    // Prepare for truncation of FSM and VM too
    rel = CreateFakeRelcacheEntry(setPlain(RelFileLocator.alloc(), xlrec.rlocator, 12));
    if ((xlrec.flags & SMGR_TRUNCATE_FSM) !== 0 && smgrexists(reln, FSM_FORKNUM)) {
      blocks[nforks] = FreeSpaceMapPrepareTruncateRel(rel, xlrec.blkno);
      if (BlockNumberIsValid(blocks[nforks])) {
        forks[nforks] = FSM_FORKNUM;
        old_blocks[nforks] = smgrnblocks(reln, FSM_FORKNUM);
        nforks++;
        need_fsm_vacuum = true;
      }
    }
    if ((xlrec.flags & SMGR_TRUNCATE_VM) !== 0 && smgrexists(reln, VISIBILITYMAP_FORKNUM)) {
      blocks[nforks] = visibilitymap_prepare_truncate(rel, xlrec.blkno);
      if (BlockNumberIsValid(blocks[nforks])) {
        forks[nforks] = VISIBILITYMAP_FORKNUM;
        old_blocks[nforks] = smgrnblocks(reln, VISIBILITYMAP_FORKNUM);
        nforks++;
      }
    }
    // Do the real work to truncate relation forks
    if (nforks > 0) {
      set_CritSectionCount((CritSectionCount + 1) >>> 0);
      smgrtruncate(reln, forks, nforks, old_blocks, blocks);
      set_CritSectionCount((CritSectionCount - 1) >>> 0);
    }
    // Update upper-level FSM pages to account for the truncation. This is
    // important because the just-truncated pages were likely marked as
    // all-free, and would be preferentially selected.
    if (need_fsm_vacuum) {
      FreeSpaceMapVacuumRange(rel, xlrec.blkno, InvalidBlockNumber);
    }
    FreeFakeRelcacheEntry(rel);
  } else {
    throw elog(24, $c, 1094, 'smgr_redo')("smgr_redo: unknown op code %u", info);
  }
}

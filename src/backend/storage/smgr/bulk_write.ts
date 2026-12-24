// bulk_write.c
//   Efficiently and reliably populate a new relation
//
// The assumption is that no other backends access the relation while we are
// loading it, so we can take some shortcuts.  Pages already present in the
// indicated fork when the bulk write operation is started are not modified
// unless explicitly written to.  Do not mix operations through the regular
// buffer manager and the bulk loading interface!
//
// We bypass the buffer manager to avoid the locking overhead, and call
// smgrextend() directly.  A downside is that the pages will need to be
// re-read into shared buffers on first use after the build finishes.  That's
// usually a good tradeoff for large relations, and for small relations, the
// overhead isn't very significant compared to creating the relation in the
// first place.
//
// The pages are WAL-logged if needed.  To save on WAL header overhead, we
// WAL-log several pages in one record.
//
// One tricky point is that because we bypass the buffer manager, we need to
// register the relation for fsyncing at the next checkpoint ourselves, and
// make sure that the relation is correctly fsync'd by us or the checkpointer
// even if a checkpoint happens concurrently.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/storage/smgr/bulk_write.c
import { GetRedoRecPtr, wal_level } from '../../access/transam/xlog.ts';
import { log_newpages } from '../../access/transam/xloginsert.ts';
import { MyProc } from '../lmgr/proc.ts';
import { PageSetChecksum } from '../page/bufpage.ts';
import { smgrextend, smgrimmedsync, smgrnblocks, smgrregistersync } from './smgr.ts';
import { CurrentMemoryContext } from '../../utils/mmgr/mcxt.ts';
import { WAL_LEVEL_REPLICA } from '../../../include/access/xlog.ts';
import { PGIOAlignedBlock } from '../../../include/c.ts';
import { INIT_FORKNUM } from '../../../include/common/relpath.ts';
import { BLCKSZ } from '../../../include/pg_config.ts';
import { DELAY_CHKPT_START } from '../../../include/storage/proc.ts';
import { smgrwrite } from '../../../include/storage/smgr.inline.ts';
import { RelationGetSmgr } from '../../../include/utils/rel.inline.ts';
import { Arr, Layout, Ptr, Struct, allocArray, byteArray, elemAt, firstOf, newArray, numbers, setArr, struct, zeroArr } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import { pfree } from '../../../runtime/memory.ts';
import { pg_qsort } from '../../../runtime/sort.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { ForkNumber } from '../../../include/common/relpath.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { SMgrRelationData } from '../../../include/storage/smgr.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

export const MAX_PENDING_WRITES = 32;

export class PendingWrite extends Struct {
  buf: PGIOAlignedBlock = null;
  blkno: BlockNumber = 0;
  page_std: boolean = false;
  $copy(s: any): void { this.buf = s.buf; this.blkno = s.blkno; this.page_std = s.page_std; }
  $clear(): void { this.buf = null; this.blkno = 0; this.page_std = false; }
  static at(p: PendingWrite, i: number): PendingWrite { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["buf", 0, "ptr", 0], ["blkno", 8, "u32", 0], ["page_std", 12, "bool", 0]];
}

/** Bulk writer state for one relation fork. */
export class BulkWriteState extends Struct {
  smgr: SMgrRelationData = null;
  forknum: ForkNumber = 0;
  use_wal: boolean = false;
  npending: number = 0;
  pending_writes: PendingWrite[] = allocArray(PendingWrite, 32);
  relsize: BlockNumber = 0;
  start_RedoRecPtr: XLogRecPtr = 0;
  memcxt: MemoryContextData = null;
  $copy(s: any): void { this.smgr = s.smgr; this.forknum = s.forknum; this.use_wal = s.use_wal; this.npending = s.npending; setArr(this.pending_writes, s.pending_writes, 32); this.relsize = s.relsize; this.start_RedoRecPtr = s.start_RedoRecPtr; this.memcxt = s.memcxt; }
  $clear(): void { this.smgr = null; this.forknum = 0; this.use_wal = false; this.npending = 0; zeroArr(this.pending_writes, "obj", 32, null); this.relsize = 0; this.start_RedoRecPtr = 0; this.memcxt = null; }
  static at(p: BulkWriteState, i: number): BulkWriteState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 560;
  static $layout: Layout = [["smgr", 0, "ptr", 0], ["forknum", 8, "e32", 0], ["use_wal", 12, "bool", 0], ["npending", 16, "i32", 0], ["pending_writes", 24, "obj[]", 32, () => PendingWrite], ["relsize", 536, "u32", 0], ["start_RedoRecPtr", 544, "un64", 0], ["memcxt", 552, "ptr", 0]];
}

/** For error reports. */
const $c = 'bulk_write.c';
export const zero_buffer: PGIOAlignedBlock = struct(PGIOAlignedBlock, { data: byteArray([0], 8192) }); // worth BLCKSZ

// Bulk writer state for one relation fork.

// Information about the target relation we're writing

// We keep several writes queued, and WAL-log them in batches

// Current size of the relation

// The RedoRecPtr at the time that the bulk operation started

/** Start a bulk write operation on a relation fork. */
export function smgr_bulk_start_rel(rel: RelationData, forknum: ForkNumber): BulkWriteState {
  return smgr_bulk_start_smgr(RelationGetSmgr(rel), forknum, rel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || rel.rd_createSubid === 0 && rel.rd_firstRelfilelocatorSubid === 0) || (forknum | 0) === INIT_FORKNUM);
}

/**
 * Start a bulk write operation on a relation fork.
 *
 * This is like smgr_bulk_start_rel, but can be used without a relcache entry.
 */
export function smgr_bulk_start_smgr(smgr: SMgrRelationData, forknum: ForkNumber, use_wal: boolean): BulkWriteState {
  let state_: BulkWriteState = null;
  state_ = new BulkWriteState();
  state_.smgr = smgr;
  state_.forknum = forknum;
  state_.use_wal = use_wal;
  state_.npending = 0;
  state_.relsize = smgrnblocks(smgr, forknum);
  state_.start_RedoRecPtr = GetRedoRecPtr();
  // Remember the memory context.  We will use it to allocate all the
  // buffers later.
  state_.memcxt = CurrentMemoryContext;
  return state_;
}

/**
 * Finish bulk write operation.
 *
 * This WAL-logs and flushes any remaining pending writes to disk, and fsyncs
 * the relation if needed.
 */
export function smgr_bulk_finish(bulkstate: BulkWriteState): void {
  // WAL-log and flush any remaining pages
  smgr_bulk_flush(bulkstate);
  // Fsync the relation, or register it for the next checkpoint, if
  // necessary.
  if (bulkstate.smgr.smgr_rlocator.backend !== -1) {
    // Temporary relations don't need to be fsync'd, ever
  } else if (!bulkstate.use_wal) {
    // This is either an unlogged relation, or a permanent relation but we
    // skipped WAL-logging because wal_level=minimal:
    //
    // A) Unlogged relation
    //
    //    Unlogged relations will go away on crash, but they need to be
    //    fsync'd on a clean shutdown. It's sufficient to call
    //    smgrregistersync(), that ensures that the checkpointer will
    //    flush it at the shutdown checkpoint. (It will flush it on the
    //    next online checkpoint too, which is not strictly necessary.)
    //
    //    Note that the init-fork of an unlogged relation is not
    //    considered unlogged for our purposes. It's treated like a
    //    regular permanent relation. The callers will pass use_wal=true
    //    for the init fork.
    //
    // B) Permanent relation, WAL-logging skipped because wal_level=minimal
    //
    //    This is a new relation, and we didn't WAL-log the pages as we
    //    wrote, but they need to be fsync'd before commit.
    //
    //    We don't need to do that here, however. The fsync() is done at
    //    commit, by smgrDoPendingSyncs() (*).
    //
    //    (*) smgrDoPendingSyncs() might decide to WAL-log the whole
    //    relation at commit instead of fsyncing it, if the relation was
    //    very small, but it's smgrDoPendingSyncs() responsibility in any
    //    case.
    //
    // We cannot distinguish the two here, so conservatively assume it's
    // an unlogged relation. A permanent relation with wal_level=minimal
    // would require no actions, see above.
    smgrregistersync(bulkstate.smgr, bulkstate.forknum);
  } else {
    // Permanent relation, WAL-logged normally.
    //
    // We already WAL-logged all the pages, so they will be replayed from
    // WAL on crash. However, when we wrote out the pages, we passed
    // skipFsync=true to avoid the overhead of registering all the writes
    // with the checkpointer.  Register the whole relation now.
    //
    // There is one hole in that idea: If a checkpoint occurred while we
    // were writing the pages, it already missed fsyncing the pages we had
    // written before the checkpoint started.  A crash later on would
    // replay the WAL starting from the checkpoint, therefore it wouldn't
    // replay our earlier WAL records.  So if a checkpoint started after
    // the bulk write, fsync the files now.
    // Prevent a checkpoint from starting between the GetRedoRecPtr() and
    // smgrregistersync() calls.
    MyProc.delayChkptFlags |= DELAY_CHKPT_START;
    if (bulkstate.start_RedoRecPtr !== GetRedoRecPtr()) {
      // A checkpoint occurred and it didn't know about our writes, so
      // fsync() the relation ourselves.
      MyProc.delayChkptFlags &= ~DELAY_CHKPT_START;
      smgrimmedsync(bulkstate.smgr, bulkstate.forknum);
      elog(14, $c, 214, 'smgr_bulk_finish')?.("flushed relation because a checkpoint occurred concurrently");
    } else {
      smgrregistersync(bulkstate.smgr, bulkstate.forknum);
      MyProc.delayChkptFlags &= ~DELAY_CHKPT_START;
    }
  }
}

export function buffer_cmp(a: any, b: any): number {
  const bufa: PendingWrite = a;
  const bufb: PendingWrite = b;
  // We should not see duplicated writes for the same block
  if (bufa.blkno > bufb.blkno) {
    return 1;
  } else {
    return -1;
  }
}

/** Finish all the pending writes. */
export function smgr_bulk_flush(bulkstate: BulkWriteState): void {
  const npending: number = bulkstate.npending;
  const pending_writes: PendingWrite = firstOf(bulkstate.pending_writes);
  if (npending === 0) {
    return;
  }
  if (npending > 1) {
    pg_qsort(pending_writes, npending, PendingWrite.$size, buffer_cmp);
  }
  if (bulkstate.use_wal) {
    let page_std: boolean = true;
    const pages: Arr<Ptr> = newArray(32, null);
    const blknos = numbers(Uint32Array, 32);
    for (let i: number = 0; i < npending; i++) {
      blknos[i] = PendingWrite.at(pending_writes, i).blkno;
      pages[i] = PendingWrite.at(pending_writes, i).buf.data;
      // If any of the pages use !page_std, we log them all as such.
      // That's a bit wasteful, but in practice, a mix of standard and
      // non-standard page layout is rare.  None of the built-in AMs do
      // that.
      if (!PendingWrite.at(pending_writes, i).page_std) {
        page_std = false;
      }
    }
    log_newpages(bulkstate.smgr.smgr_rlocator, bulkstate.forknum, npending, blknos, pages, page_std);
  }
  for (let i: number = 0; i < npending; i++) {
    const blkno: BlockNumber = PendingWrite.at(pending_writes, i).blkno;
    const page: Ptr = PendingWrite.at(pending_writes, i).buf.data;
    PageSetChecksum(page, blkno);
    if (blkno >= bulkstate.relsize) {
      // If we have to write pages nonsequentially, fill in the space
      // with zeroes until we come back and overwrite.  This is not
      // logically necessary on standard Unix filesystems (unwritten
      // space will read as zeroes anyway), but it should help to avoid
      // fragmentation.  The dummy pages aren't WAL-logged though.
      while (blkno > bulkstate.relsize) {
        // don't set checksum for all-zero page
        smgrextend(bulkstate.smgr, bulkstate.forknum, bulkstate.relsize, zero_buffer, true);
        bulkstate.relsize = (bulkstate.relsize + 1) >>> 0;
      }
      smgrextend(bulkstate.smgr, bulkstate.forknum, blkno, page, true);
      bulkstate.relsize = (bulkstate.relsize + 1) >>> 0;
    } else {
      smgrwrite(bulkstate.smgr, bulkstate.forknum, blkno, page, true);
    }
    pfree(page);
  }
  bulkstate.npending = 0;
}

/**
 * Queue write of 'buf'.
 *
 * NB: this takes ownership of 'buf'!
 *
 * You are only allowed to write a given block once as part of one bulk write
 * operation.
 */
export function smgr_bulk_write(bulkstate: BulkWriteState, blocknum: BlockNumber, buf: PGIOAlignedBlock, page_std: boolean): void {
  let w: PendingWrite = null;
  w = bulkstate.pending_writes[bulkstate.npending++];
  w.buf = buf;
  w.blkno = blocknum;
  w.page_std = page_std;
  if (bulkstate.npending === MAX_PENDING_WRITES) {
    smgr_bulk_flush(bulkstate);
  }
}

/**
 * Allocate a new buffer which can later be written with smgr_bulk_write().
 *
 * There is no function to free the buffer.  When you pass it to
 * smgr_bulk_write(), it takes ownership and frees it when it's no longer
 * needed.
 *
 * This is currently implemented as a simple palloc, but could be implemented
 * using a ring buffer or larger chunks in the future, so don't rely on it.
 */
export function smgr_bulk_get_buf(bulkstate: BulkWriteState): PGIOAlignedBlock {
  return PGIOAlignedBlock.alloc(BLCKSZ);
}

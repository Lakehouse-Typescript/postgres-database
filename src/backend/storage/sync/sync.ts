// sync.c
//   File synchronization management code.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/storage/sync/sync.c
import { clogsyncfiletag } from '../../access/transam/clog.ts';
import { committssyncfiletag } from '../../access/transam/commit_ts.ts';
import { multixactmemberssyncfiletag, multixactoffsetssyncfiletag } from '../../access/transam/multixact.ts';
import { CheckpointStats, log_checkpoints } from '../../access/transam/xlog.ts';
import { lappend, list_delete_first_n, list_free_deep } from '../../nodes/list.ts';
import { AbsorbSyncRequests, ForwardSyncRequest } from '../../postmaster/checkpointer.ts';
import { data_sync_elevel } from '../file/fd.ts';
import { WaitLatch } from '../ipc/latch.ts';
import { mdfiletagmatches, mdsyncfiletag, mdunlinkfiletag } from '../smgr/md.ts';
import { errcode_for_file_access, errmsg, errmsg_internal } from '../../utils/error/elog.ts';
import { IsUnderPostmaster, enableFsync } from '../../utils/init/globals.ts';
import { MyBackendType } from '../../utils/init/miscinit.ts';
import { MemoryContextAllowInCriticalSection, TopMemoryContext } from '../../utils/mmgr/mcxt.ts';
import { B_CHECKPOINTER } from '../../../include/miscadmin.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_cell_number, list_nth } from '../../../include/nodes/pg_list.inline.ts';
import { instr_time } from '../../../include/portability/instr_time.ts';
import { FileTag, SYNC_FILTER_REQUEST, SYNC_FORGET_REQUEST, SYNC_UNLINK_REQUEST } from '../../../include/storage/sync.ts';
import { WL_EXIT_ON_PM_DEATH, WL_TIMEOUT } from '../../../include/storage/waiteventset.ts';
import { ENOENT } from '../../../include/system.ts';
import { HASHCTL, HASH_BLOBS, HASH_CONTEXT, HASH_ELEM, HASH_ENTER, HASH_FIND, HASH_REMOVE, HASH_SEQ_STATUS } from '../../../include/utils/hsearch.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { WAIT_EVENT_REGISTER_SYNC_REQUEST } from '../../../include/utils/wait_event_types.ts';
import { $, Layout, Ptr, Struct, elemAt, memset, newBytes, setPlain, structArray } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { hash_create, hash_search, hash_seq_init, hash_seq_search } from '../../../runtime/hash.ts';
import { errno } from '../../../runtime/libc.ts';
import { AllocSetContextCreateInternal, pfree } from '../../../runtime/memory.ts';
import { pg_get_ticks, pg_ticks_to_ns } from '../../../runtime/sys.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { SyncRequestType } from '../../../include/storage/sync.ts';
import type { HTAB } from '../../../runtime/hash.ts';

export const UNLINKS_PER_ABSORB = 10;
export const FSYNCS_PER_ABSORB = 10;

export type CycleCtr = number;

export class PendingFsyncEntry extends Struct {
  /** identifies handler and file */
  tag: FileTag = FileTag.alloc();
  /** sync_cycle_ctr of oldest request */
  cycle_ctr: number = 0;
  /** canceled is true if we canceled "recently" */
  canceled: boolean = false;
  $copy(s: any): void { this.tag.$set(s.tag); this.cycle_ctr = s.cycle_ctr; this.canceled = s.canceled; }
  $clear(): void { memset(this.tag, 0, FileTag.$size); this.cycle_ctr = 0; this.canceled = false; }
  static at(p: PendingFsyncEntry, i: number): PendingFsyncEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["tag", 0, "mem", 0, () => FileTag], ["cycle_ctr", 24, "u16", 0], ["canceled", 26, "bool", 0]];
}

export class PendingUnlinkEntry extends Struct {
  /** identifies handler and file */
  tag: FileTag = FileTag.alloc();
  /** checkpoint_cycle_ctr when request was made */
  cycle_ctr: number = 0;
  /** true if request has been canceled */
  canceled: boolean = false;
  $copy(s: any): void { this.tag.$set(s.tag); this.cycle_ctr = s.cycle_ctr; this.canceled = s.canceled; }
  $clear(): void { memset(this.tag, 0, FileTag.$size); this.cycle_ctr = 0; this.canceled = false; }
  static at(p: PendingUnlinkEntry, i: number): PendingUnlinkEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["tag", 0, "mem", 0, () => FileTag], ["cycle_ctr", 24, "u16", 0], ["canceled", 26, "bool", 0]];
}

/** Function pointers for handling sync and unlink requests. */
export class SyncOps extends Struct {
  sync_syncfiletag: (a0: FileTag, a1: Ptr) => number = null;
  sync_unlinkfiletag: (a0: FileTag, a1: Ptr) => number = null;
  sync_filetagmatches: (a0: FileTag, a1: FileTag) => boolean = null;
  $copy(s: any): void { this.sync_syncfiletag = s.sync_syncfiletag; this.sync_unlinkfiletag = s.sync_unlinkfiletag; this.sync_filetagmatches = s.sync_filetagmatches; }
  $clear(): void { this.sync_syncfiletag = null; this.sync_unlinkfiletag = null; this.sync_filetagmatches = null; }
  static at(p: SyncOps, i: number): SyncOps { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["sync_syncfiletag", 0, "ptr", 0], ["sync_unlinkfiletag", 8, "ptr", 0], ["sync_filetagmatches", 16, "ptr", 0]];
}

/** For error reports. */
const $c = 'sync.c';

// In some contexts (currently, standalone backends and the checkpointer)
// we keep track of pending fsync operations: we need to remember all relation
// segments that have been written since the last checkpoint, so that we can
// fsync them down to disk before completing the next checkpoint.  This hash
// table remembers the pending operations.  We use a hash table mostly as
// a convenient way of merging duplicate requests.
//
// We use a similar mechanism to remember no-longer-needed files that can
// be deleted after the next checkpoint, but we use a linked list instead of
// a hash table, because we don't expect there to be any duplicate requests.
//
// These mechanisms are only used for non-temp relations; we never fsync
// temp rels, nor do we need to postpone their deletion (see comments in
// mdunlink).
//
// (Regular backends do not track pending operations locally, but forward
// them to the checkpointer.)
// can be any convenient integer size
// identifies handler and file
// sync_cycle_ctr of oldest request
// canceled is true if we canceled "recently"
// identifies handler and file
// checkpoint_cycle_ctr when request was made
// true if request has been canceled
export let pendingOps: HTAB = null;
export function set_pendingOps(v: HTAB): HTAB { return (pendingOps = v); }

export let pendingUnlinks: List = null;
export function set_pendingUnlinks(v: List): List { return (pendingUnlinks = v); }

export let pendingOpsCxt: MemoryContextData = null; // context for the above
export function set_pendingOpsCxt(v: MemoryContextData): MemoryContextData { return (pendingOpsCxt = v); }

export let sync_cycle_ctr: number = 0;
export function set_sync_cycle_ctr(v: number): number { return (sync_cycle_ctr = v); }

export let checkpoint_cycle_ctr: number = 0;
export function set_checkpoint_cycle_ctr(v: number): number { return (checkpoint_cycle_ctr = v); }

// Intervals for calling AbsorbSyncRequests
// Function pointers for handling sync and unlink requests.
// These indexes must correspond to the values of the SyncRequestHandler enum.
export const syncsw: SyncOps[] = structArray(SyncOps, 5, [{ sync_syncfiletag: mdsyncfiletag, sync_unlinkfiletag: mdunlinkfiletag, sync_filetagmatches: mdfiletagmatches }, { sync_syncfiletag: clogsyncfiletag }, { sync_syncfiletag: committssyncfiletag }, { sync_syncfiletag: multixactoffsetssyncfiletag }, { sync_syncfiletag: multixactmemberssyncfiletag }]);

// magnetic disk

// pg_xact

// pg_commit_ts

// pg_multixact/offsets

// pg_multixact/members

/** Initialize data structures for the file sync tracking. */
export function InitSync(): void {
  // Create pending-operations hashtable if we need it.  Currently, we need
  // it if we are standalone (not under a postmaster) or if we are a
  // checkpointer auxiliary process.
  if (!IsUnderPostmaster || MyBackendType === B_CHECKPOINTER) {
    // XXX: The checkpointer needs to add entries to the pending ops table
    // when absorbing fsync requests.  That is done within a critical
    // section, which isn't usually allowed, but we make an exception. It
    // means that there's a theoretical possibility that you run out of
    // memory while absorbing fsync requests, which leads to a PANIC.
    // Fortunately the hash table is small so that's unlikely to happen in
    // practice.
    pendingOpsCxt = AllocSetContextCreateInternal(TopMemoryContext, $("Pending ops context"), 0, 8192, 8388608);
    MemoryContextAllowInCriticalSection(pendingOpsCxt, true);
    const hash_ctl = new HASHCTL();
    hash_ctl.keysize = FileTag.$size;
    hash_ctl.entrysize = PendingFsyncEntry.$size, hash_ctl.$entry = PendingFsyncEntry;
    hash_ctl.hcxt = pendingOpsCxt;
    pendingOps = hash_create($("Pending Ops Table"), 100n, hash_ctl, HASH_ELEM | HASH_BLOBS | HASH_CONTEXT);
    pendingUnlinks = null;
  }
}

/**
 * SyncPreCheckpoint() -- Do pre-checkpoint work
 *
 * To distinguish unlink requests that arrived before this checkpoint
 * started from those that arrived during the checkpoint, we use a cycle
 * counter similar to the one we use for fsync requests. That cycle
 * counter is incremented here.
 *
 * This must be called *before* the checkpoint REDO point is determined.
 * That ensures that we won't delete files too soon.  Since this calls
 * AbsorbSyncRequests(), which performs memory allocations, it cannot be
 * called within a critical section.
 *
 * Note that we can't do anything here that depends on the assumption
 * that the checkpoint will be completed.
 */
export function SyncPreCheckpoint(): void {
  // Operations such as DROP TABLESPACE assume that the next checkpoint will
  // process all recently forwarded unlink requests, but if they aren't
  // absorbed prior to advancing the cycle counter, they won't be processed
  // until a future checkpoint.  The following absorb ensures that any
  // unlink requests forwarded before the checkpoint began will be processed
  // in the current checkpoint.
  AbsorbSyncRequests();
  // Any unlink requests arriving after this point will be assigned the next
  // cycle counter, and won't be unlinked until next checkpoint.
  checkpoint_cycle_ctr = checkpoint_cycle_ctr + 1;
}

/**
 * SyncPostCheckpoint() -- Do post-checkpoint work
 *
 * Remove any lingering files that can now be safely removed.
 */
export function SyncPostCheckpoint(): void {
  let absorb_counter: number = 0;
  let lc: ListCell = null;
  absorb_counter = UNLINKS_PER_ABSORB;
  for (let lc__state = { l: pendingUnlinks, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const entry: PendingUnlinkEntry = lc.ptr_value;
    // Skip over any canceled entries
    if (entry.canceled) {
      continue;
    }
    // New entries are appended to the end, so if the entry is new we've
    // reached the end of old entries.
    //
    // Note: if just the right number of consecutive checkpoints fail, we
    // could be fooled here by cycle_ctr wraparound.  However, the only
    // consequence is that we'd delay unlinking for one more checkpoint,
    // which is perfectly tolerable.
    if (entry.cycle_ctr === checkpoint_cycle_ctr) {
      break;
    }
    const path = newBytes(1024);
    // Unlink the file
    if (syncsw[entry.tag.handler].sync_unlinkfiletag(entry.tag, path) < 0) {
      // There's a race condition, when the database is dropped at the
      // same time that we process the pending unlink requests. If the
      // DROP DATABASE deletes the file before we do, we will get ENOENT
      // here. rmtree() also has to ignore ENOENT errors, to deal with
      // the possibility that we delete the file first.
      if (errno !== ENOENT) {
        ereport(19, $c, 242, 'SyncPostCheckpoint')?.(errcode_for_file_access(), errmsg("could not remove file \"%s\": %m", path));
      }
    }
    // Mark the list entry as canceled, just in case
    entry.canceled = true;
    // As in ProcessSyncRequests, we don't want to stop absorbing fsync
    // requests for a long time when there are many deletions to be done.
    // We can safely call AbsorbSyncRequests() at this point in the loop.
    if (--absorb_counter <= 0) {
      AbsorbSyncRequests();
      absorb_counter = UNLINKS_PER_ABSORB;
    }
  }
  // If we reached the end of the list, we can just remove the whole list
  // (remembering to pfree all the PendingUnlinkEntry objects).  Otherwise,
  // we must keep the entries at or after "lc".
  if (lc === null) {
    list_free_deep(pendingUnlinks);
    pendingUnlinks = null;
  } else {
    const ntodelete: number = list_cell_number(pendingUnlinks, lc);
    for (let i: number = 0; i < ntodelete; i++) {
      pfree(list_nth(pendingUnlinks, i));
    }
    pendingUnlinks = list_delete_first_n(pendingUnlinks, ntodelete);
  }
}

/** ProcessSyncRequests() -- Process queued fsync requests. */
let ProcessSyncRequests$sync_in_progress: boolean = false;

export function ProcessSyncRequests(): void {
  let entry: PendingFsyncEntry = null;
  let absorb_counter: number = 0;
  // Statistics on sync times
  let processed: number = 0;
  let elapsed: bigint = 0n;
  let longest: bigint = 0n;
  let total_elapsed: bigint = 0n;
  // This is only called during checkpoints, and checkpoints should only
  // occur in processes that have created a pendingOps.
  if (pendingOps === null) {
    throw elog(21, $c, 309, 'ProcessSyncRequests')("cannot sync without a pendingOps table");
  }
  // If we are in the checkpointer, the sync had better include all fsync
  // requests that were queued by backends up to this point.  The tightest
  // race condition that could occur is that a buffer that must be written
  // and fsync'd for the checkpoint could have been dumped by a backend just
  // before it was visited by BufferSync().  We know the backend will have
  // queued an fsync request before clearing the buffer's dirtybit, so we
  // are safe as long as we do an Absorb after completing BufferSync().
  AbsorbSyncRequests();
  const hstat = new HASH_SEQ_STATUS();
  // To avoid excess fsync'ing (in the worst case, maybe a never-terminating
  // checkpoint), we want to ignore fsync requests that are entered into the
  // hashtable after this point --- they should be processed next time,
  // instead.  We use sync_cycle_ctr to tell old entries apart from new
  // ones: new ones will have cycle_ctr equal to the incremented value of
  // sync_cycle_ctr.
  //
  // In normal circumstances, all entries present in the table at this point
  // will have cycle_ctr exactly equal to the current (about to be old)
  // value of sync_cycle_ctr.  However, if we fail partway through the
  // fsync'ing loop, then older values of cycle_ctr might remain when we
  // come back here to try again.  Repeated checkpoint failures would
  // eventually wrap the counter around to the point where an old entry
  // might appear new, causing us to skip it, possibly allowing a checkpoint
  // to succeed that should not have.  To forestall wraparound, any time the
  // previous ProcessSyncRequests() failed to complete, run through the
  // table and forcibly set cycle_ctr = sync_cycle_ctr.
  //
  // Think not to merge this loop with the main loop, as the problem is
  // exactly that that loop may fail before having visited all the entries.
  // From a performance point of view it doesn't matter anyway, as this path
  // will never be taken in a system that's functioning normally.
  if (ProcessSyncRequests$sync_in_progress) {
    // prior try failed, so update any stale cycle_ctr values
    hash_seq_init(hstat, pendingOps);
    while ((entry = hash_seq_search(hstat)) !== null) {
      entry.cycle_ctr = sync_cycle_ctr;
    }
  }
  // Advance counter so that new hashtable entries are distinguishable
  sync_cycle_ctr = sync_cycle_ctr + 1;
  // Set flag to detect failure if we don't reach the end of the loop
  ProcessSyncRequests$sync_in_progress = true;
  // Now scan the hashtable for fsync requests to process
  absorb_counter = FSYNCS_PER_ABSORB;
  hash_seq_init(hstat, pendingOps);
  let sync_start = new instr_time();
  let sync_end = new instr_time();
  let sync_diff = new instr_time();
  while ((entry = hash_seq_search(hstat)) !== null) {
    let failures: number = 0;
    // If the entry is new then don't process it this time; it is new.
    // Note "continue" bypasses the hash-remove call at the bottom of the
    // loop.
    if (entry.cycle_ctr === sync_cycle_ctr) {
      continue;
    }
    // Else assert we haven't missed it
    // If fsync is off then we don't have to bother opening the file at
    // all.  (We delay checking until this point so that changing fsync on
    // the fly behaves sensibly.)
    if (enableFsync) {
      // If in checkpointer, we want to absorb pending requests every so
      // often to prevent overflow of the fsync request queue.  It is
      // unspecified whether newly-added entries will be visited by
      // hash_seq_search, but we don't care since we don't need to
      // process them anyway.
      if (--absorb_counter <= 0) {
        AbsorbSyncRequests();
        absorb_counter = FSYNCS_PER_ABSORB;
      }
      // The fsync table could contain requests to fsync segments that
      // have been deleted (unlinked) by the time we get to them. Rather
      // than just hoping an ENOENT (or EACCES on Windows) error can be
      // ignored, what we do on error is absorb pending requests and
      // then retry. Since mdunlink() queues a "cancel" message before
      // actually unlinking, the fsync request is guaranteed to be
      // marked canceled after the absorb if it really was this case.
      // DROP DATABASE likewise has to tell us to forget fsync requests
      // before it starts deletions.
      for (failures = 0; !entry.canceled; failures++) {
        sync_start.$set(pg_get_ticks());
        const path = newBytes(1024);
        if (syncsw[entry.tag.handler].sync_syncfiletag(entry.tag, path) === 0) {
          // Success; update statistics about sync timing
          sync_end.$set(pg_get_ticks());
          sync_diff.$set(sync_end);
          sync_diff.ticks = BigInt.asIntN(64, sync_diff.ticks - sync_start.ticks);
          elapsed = BigInt.asUintN(64, pg_ticks_to_ns(sync_diff.ticks) / 1000n);
          if (elapsed > longest) {
            longest = elapsed;
          }
          total_elapsed = BigInt.asUintN(64, total_elapsed + elapsed);
          processed++;
          if (log_checkpoints) {
            elog(14, $c, 430, 'ProcessSyncRequests')?.("checkpoint sync: number=%d file=%s time=%.3f ms", processed, path, Number(elapsed) / 1000);
          }
          break;
          // out of retry loop
        }
        // It is possible that the relation has been dropped or
        // truncated since the fsync request was entered. Therefore,
        // allow ENOENT, but only if we didn't fail already on this
        // file.
        if (errno !== 2 || failures > 0) {
          ereport(data_sync_elevel(21), $c, 445, 'ProcessSyncRequests')?.(errcode_for_file_access(), errmsg("could not fsync file \"%s\": %m", path));
        } else {
          ereport(14, $c, 450, 'ProcessSyncRequests')?.(errcode_for_file_access(), errmsg_internal("could not fsync file \"%s\" but retrying: %m", path));
        }
        // Absorb incoming requests and check to see if a cancel
        // arrived for this relation fork.
        AbsorbSyncRequests();
        absorb_counter = FSYNCS_PER_ABSORB; // might as well...
      }
      // end retry loop
    }
    // We are done with this entry, remove it
    if (hash_search(pendingOps, entry.tag, HASH_REMOVE, null) === null) {
      throw elog(21, $c, 466, 'ProcessSyncRequests')("pendingOps corrupted");
    }
  }
  // end loop over hashtable entries
  // Return sync performance metrics for report at checkpoint end
  CheckpointStats.ckpt_sync_rels = processed;
  CheckpointStats.ckpt_longest_sync = longest;
  CheckpointStats.ckpt_agg_sync_time = total_elapsed;
  // Flag successful completion of ProcessSyncRequests
  ProcessSyncRequests$sync_in_progress = false;
}

/**
 * RememberSyncRequest() -- callback from checkpointer side of sync request
 *
 * We stuff fsync requests into the local hash table for execution
 * during the checkpointer's next checkpoint.  UNLINK requests go into a
 * separate linked list, however, because they get processed separately.
 *
 * See sync.h for more information on the types of sync requests supported.
 */
export function RememberSyncRequest(ftag: FileTag, type: SyncRequestType): void {
  if (type === SYNC_FORGET_REQUEST) {
    let entry: PendingFsyncEntry = null;
    // Cancel previously entered request
    entry = hash_search(pendingOps, ftag, HASH_FIND, null);
    if (entry !== null) {
      entry.canceled = true;
    }
  } else if (type === SYNC_FILTER_REQUEST) {
    let pfe: PendingFsyncEntry = null;
    let cell: ListCell = null;
    const hstat = new HASH_SEQ_STATUS();
    // Cancel matching fsync requests
    hash_seq_init(hstat, pendingOps);
    while ((pfe = hash_seq_search(hstat)) !== null) {
      if (pfe.tag.handler === ftag.handler && syncsw[ftag.handler].sync_filetagmatches(ftag, pfe.tag)) {
        pfe.canceled = true;
      }
    }
    // Cancel matching unlink requests
    for (let cell__state = { l: pendingUnlinks, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
      const pue: PendingUnlinkEntry = cell.ptr_value;
      if (pue.tag.handler === ftag.handler && syncsw[ftag.handler].sync_filetagmatches(ftag, pue.tag)) {
        pue.canceled = true;
      }
    }
  } else if (type === SYNC_UNLINK_REQUEST) {
    // Unlink request: put it in the linked list
    const oldcxt: MemoryContextData = MemoryContextSwitchTo(pendingOpsCxt);
    let entry: PendingUnlinkEntry = null;
    entry = new PendingUnlinkEntry();
    setPlain(entry.tag, ftag, 24);
    entry.cycle_ctr = checkpoint_cycle_ctr;
    entry.canceled = false;
    pendingUnlinks = lappend(pendingUnlinks, entry);
    MemoryContextSwitchTo(oldcxt);
  } else {
    // Normal case: enter a request to fsync this segment
    const oldcxt: MemoryContextData = MemoryContextSwitchTo(pendingOpsCxt);
    let entry: PendingFsyncEntry = null;
    const found = [false];
    entry = hash_search(pendingOps, ftag, HASH_ENTER, found);
    // if new entry, or was previously canceled, initialize it
    if (!found[0] || entry.canceled) {
      entry.cycle_ctr = sync_cycle_ctr;
      entry.canceled = false;
    }
    // NB: it's intentional that we don't change cycle_ctr if the entry
    // already exists.  The cycle_ctr must represent the oldest fsync
    // request that could be in the entry.
    MemoryContextSwitchTo(oldcxt);
  }
}

/**
 * Register the sync request locally, or forward it to the checkpointer.
 *
 * If retryOnError is true, we'll keep trying if there is no space in the
 * queue.  Return true if we succeeded, or false if there wasn't space.
 */
export function RegisterSyncRequest(ftag: FileTag, type: SyncRequestType, retryOnError: boolean): boolean {
  let ret: boolean = false;
  if (pendingOps !== null) {
    // standalone backend or startup process: fsync state is local
    RememberSyncRequest(ftag, type);
    return true;
  }
  for (;;) {
    // Notify the checkpointer about it.  If we fail to queue a message in
    // retryOnError mode, we have to sleep and try again ... ugly, but
    // hopefully won't happen often.
    //
    // XXX should we CHECK_FOR_INTERRUPTS in this loop?  Escaping with an
    // error in the case of SYNC_UNLINK_REQUEST would leave the
    // no-longer-used file still present on disk, which would be bad, so
    // I'm inclined to assume that the checkpointer will always empty the
    // queue soon.
    ret = ForwardSyncRequest(ftag, type);
    // If we are successful in queueing the request, or we failed and were
    // instructed not to retry on error, break.
    if (ret || !ret && !retryOnError) {
      break;
    }
    WaitLatch(null, WL_EXIT_ON_PM_DEATH | WL_TIMEOUT, 10, WAIT_EVENT_REGISTER_SYNC_REQUEST);
  }
  return ret;
}

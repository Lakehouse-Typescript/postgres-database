// syncrep.c
//
// Synchronous replication is new as of PostgreSQL 9.1.
//
// If requested, transaction commits wait until their commit LSN are
// acknowledged by the synchronous standbys.
//
// This module contains the code for waiting and release of backends.
// All code in this module executes on the primary. The core streaming
// replication transport remains within WALreceiver/WALsender modules.
//
// The essence of this design is that it isolates all logic about
// waiting/releasing onto the primary. The primary defines which standbys
// it wishes to wait for. The standbys are completely unaware of the
// durability requirements of transactions on the primary, reducing the
// complexity of the code and streamlining both standby operations and
// network bandwidth because there is no requirement to ship
// per-transaction state information.
//
// Replication is either synchronous or not synchronous (async). If it is
// async, we just fastpath out of here. If it is sync, then we wait for
// the write, flush or apply location on the standby before releasing
// the waiting backend. Further complexity in that interaction is
// expected in later releases.
//
// The best performing way to manage the waiting backends is to have a
// single ordered queue of waiting backends, so that we can avoid
// searching the through all waiters each time we receive a reply.
//
// In 9.5 or before only a single standby could be considered as
// synchronous. In 9.6 we support a priority-based multiple synchronous
// standbys. In 10.0 a quorum-based multiple synchronous standbys is also
// supported. The number of synchronous standbys that transactions
// must wait for replies from is specified in synchronous_standby_names.
// This parameter also specifies a list of standby names and the method
// (FIRST and ANY) to choose synchronous standbys from the listed ones.
//
// The method FIRST specifies a priority-based synchronous replication
// and makes transaction commits wait until their WAL records are
// replicated to the requested number of synchronous standbys chosen based
// on their priorities. The standbys whose names appear earlier in the list
// are given higher priority and will be considered as synchronous.
// Other standby servers appearing later in this list represent potential
// synchronous standbys. If any of the current synchronous standbys
// disconnects for whatever reason, it will be replaced immediately with
// the next-highest-priority standby.
//
// The method ANY specifies a quorum-based synchronous replication
// and makes transaction commits wait until their WAL records are
// replicated to at least the requested number of synchronous standbys
// in the list. All the standbys appearing in the list are considered as
// candidates for quorum synchronous standbys.
//
// If neither FIRST nor ANY is specified, FIRST is used as the method.
// This is for backward compatibility with 9.6 or before where only a
// priority-based sync replication was supported.
//
// Before the standbys chosen from synchronous_standby_names can
// become the synchronous standbys they must have caught up with
// the primary; that may take some time. Once caught up,
// the standbys which are considered as synchronous at that moment
// will release waiters from the queue.
//
// Portions Copyright (c) 2010-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/replication/syncrep.c
import { synchronous_commit } from '../access/transam/xact.ts';
import { syncrep_yyparse } from './syncrep_gram.ts';
import { syncrep_scanner_finish, syncrep_scanner_init } from './syncrep_scanner.ts';
import { MyWalSnd, WalSndCtl, am_cascading_walsender, max_wal_senders } from './walsender.ts';
import { ResetLatch, SetLatch, WaitLatch } from '../storage/ipc/latch.ts';
import { LWLockAcquire, LWLockRelease, MainLWLockArray } from '../storage/lmgr/lwlock.ts';
import { MyProc } from '../storage/lmgr/proc.ts';
import { set_whereToSendOutput } from '../tcop/postgres.ts';
import { errcode, errdetail, errdetail_log, errmsg, errmsg_internal, format_elog_string, pre_format_elog_string } from '../utils/error/elog.ts';
import { MyLatch, ProcDiePending, ProcDieSenderPid, ProcDieSenderUid, QueryCancelPending, set_ProcDiePending, set_QueryCancelPending } from '../utils/init/globals.ts';
import { GUC_check_errcode, set_GUC_check_errdetail_string, set_GUC_check_errmsg_string } from '../utils/misc/guc.ts';
import { application_name } from '../utils/misc/guc_tables.ts';
import { set_ps_display_remove_suffix, set_ps_display_suffix, update_process_title } from '../utils/misc/ps_status.ts';
import { SYNCHRONOUS_COMMIT_LOCAL_FLUSH, SYNCHRONOUS_COMMIT_REMOTE_APPLY, SYNCHRONOUS_COMMIT_REMOTE_FLUSH, SYNCHRONOUS_COMMIT_REMOTE_WRITE } from '../../include/access/xact.ts';
import { InvalidXLogRecPtr } from '../../include/access/xlogdefs.ts';
import { pg_cmp_u64 } from '../../include/common/int.inline.ts';
import { dlist_iter, dlist_mutable_iter } from '../../include/lib/ilist.ts';
import { dlist_delete_thoroughly, dlist_insert_after, dlist_node_is_detached, dlist_push_head } from '../../include/lib/ilist.inline.ts';
import { NUM_SYNC_REP_WAIT_MODE, SYNC_REP_NOT_WAITING, SYNC_REP_NO_WAIT, SYNC_REP_PRIORITY, SYNC_REP_WAITING, SYNC_REP_WAIT_APPLY, SYNC_REP_WAIT_COMPLETE, SYNC_REP_WAIT_FLUSH, SYNC_REP_WAIT_WRITE, SyncRepConfigData, SyncRepStandbyData } from '../../include/replication/syncrep.ts';
import { SYNC_STANDBY_DEFINED, SYNC_STANDBY_INIT, WALSNDSTATE_STOPPING, WALSNDSTATE_STREAMING, WalSnd } from '../../include/replication/walsender_private.ts';
import { LWLockPadded, LW_EXCLUSIVE } from '../../include/storage/lwlock.ts';
import { PGPROC } from '../../include/storage/proc.ts';
import { WL_LATCH_SET, WL_POSTMASTER_DEATH } from '../../include/storage/waiteventset.ts';
import { DestNone } from '../../include/tcop/dest.ts';
import { ERRCODE_SYNTAX_ERROR } from '../../include/utils/errcodes.ts';
import { WAIT_EVENT_SYNC_REP } from '../../include/utils/wait_event_types.ts';
import { pg_strcasecmp } from '../../port/pgstrcasecmp.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, allocObjs, allocOf, asArr, containerOf, copyAs, elemAt, memOf, newArray, newBytes, offOf, ptrTo, refAt, samePtr, shr64, typed } from '../../runtime/c.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { errno, strcmp, strlen } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import { pg_sprintf } from '../../runtime/printf.ts';
import { pg_read_barrier, pg_write_barrier, spinOff, spinOn } from '../../runtime/process.ts';
import { pg_qsort } from '../../runtime/sort.ts';
import type { XLogRecPtr } from '../../include/access/xlogdefs.ts';
import type { dlist_head } from '../../include/lib/ilist.ts';
import type { WalSndCtlData, WalSndState } from '../../include/replication/walsender_private.ts';
import type { GucSource } from '../../include/utils/guc.ts';

/** For error reports. */
const $c = 'syncrep.c';

// User-settable parameters for sync rep
export let SyncRepStandbyNames: Ptr = null;
export function set_SyncRepStandbyNames(v: Ptr): Ptr { return (SyncRepStandbyNames = v); }

export let announce_next_takeover: boolean = true;
export function set_announce_next_takeover(v: boolean): boolean { return (announce_next_takeover = v); }

export let SyncRepConfig: SyncRepConfigData = null;
export function set_SyncRepConfig(v: SyncRepConfigData): SyncRepConfigData { return (SyncRepConfig = v); }

export let SyncRepWaitMode: number = SYNC_REP_NO_WAIT;
export function set_SyncRepWaitMode(v: number): number { return (SyncRepWaitMode = v); }

// Synchronous Replication functions for normal user backends

/**
 * Wait for synchronous replication, if requested by user.
 *
 * Initially backends start in state SYNC_REP_NOT_WAITING and then
 * change that state to SYNC_REP_WAITING before adding ourselves
 * to the wait queue. During SyncRepWakeQueue() a WALSender changes
 * the state to SYNC_REP_WAIT_COMPLETE once replication is confirmed.
 * This backend then resets its state to SYNC_REP_NOT_WAITING.
 *
 * 'lsn' represents the LSN to wait for.  'commit' indicates whether this LSN
 * represents a commit record.  If it doesn't, then we wait only for the WAL
 * to be flushed if synchronous_commit is set to the higher level of
 * remote_apply, because only commit records provide apply feedback.
 */
export function SyncRepWaitForLSN(lsn: XLogRecPtr, commit: boolean): void {
  let mode: number = 0;
  // This should be called while holding interrupts during a transaction
  // commit to prevent the follow-up shared memory queue cleanups to be
  // influenced by external interruptions.
  // Fast exit if user has not requested sync replication, or there are no
  // sync replication standby names defined.
  //
  // Since this routine gets called every commit time, it's important to
  // exit quickly if sync replication is not requested.
  //
  // We check WalSndCtl->sync_standbys_status flag without the lock and exit
  // immediately if SYNC_STANDBY_INIT is set (the checkpointer has
  // initialized this data) but SYNC_STANDBY_DEFINED is missing (no sync
  // replication requested).
  //
  // If SYNC_STANDBY_DEFINED is set, we need to check the status again later
  // while holding the lock, to check the flag and operate the sync rep
  // queue atomically.  This is necessary to avoid the race condition
  // described in SyncRepUpdateSyncStandbysDefined().  On the other hand, if
  // SYNC_STANDBY_DEFINED is not set, the lock is not necessary because we
  // don't touch the queue.
  if (!(max_wal_senders > 0 && synchronous_commit > SYNCHRONOUS_COMMIT_LOCAL_FLUSH) || (WalSndCtl.sync_standbys_status & (SYNC_STANDBY_INIT | SYNC_STANDBY_DEFINED)) === SYNC_STANDBY_INIT) {
    return;
  }
  // Cap the level for anything other than commit to remote flush only.
  if (commit) {
    mode = SyncRepWaitMode;
  } else {
    mode = SyncRepWaitMode < 1 ? SyncRepWaitMode : 1;
  }
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 32).lock, LW_EXCLUSIVE);
  // We don't wait for sync rep if SYNC_STANDBY_DEFINED is not set.  See
  // SyncRepUpdateSyncStandbysDefined().
  //
  // Also check that the standby hasn't already replied. Unlikely race
  // condition but we'll be fetching that cache line anyway so it's likely
  // to be a low cost check.
  //
  // If the sync standby data has not been initialized yet
  // (SYNC_STANDBY_INIT is not set), fall back to a check based on the LSN,
  // then do a direct GUC check.
  if (WalSndCtl.sync_standbys_status & SYNC_STANDBY_INIT) {
    if ((WalSndCtl.sync_standbys_status & SYNC_STANDBY_DEFINED) === 0 || lsn <= WalSndCtl.lsn$at(mode)) {
      LWLockRelease(LWLockPadded.at(MainLWLockArray, 32).lock);
      return;
    }
  } else if (lsn <= WalSndCtl.lsn$at(mode)) {
    // The LSN is older than what we need to wait for.  The sync standby
    // data has not been initialized yet, but we are OK to not wait
    // because we know that there is no point in doing so based on the
    // LSN.
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 32).lock);
    return;
  } else if (!(SyncRepStandbyNames !== null && SyncRepStandbyNames.$m.i8[SyncRepStandbyNames.$o] !== 0 /* \x0 */)) {
    // If we are here, the sync standby data has not been initialized yet,
    // and the LSN is newer than what need to wait for, so we have fallen
    // back to the best thing we could do in this case: a check on
    // SyncStandbysDefined() to see if the GUC is set or not.
    //
    // When the GUC has a value, we wait until the checkpointer updates
    // the status data because we cannot be sure yet if we should wait or
    // not. Here, the GUC has *no* value, we are sure that there is no
    // point to wait; this matters for example when initializing a
    // cluster, where we should never wait, and no sync standbys is the
    // default behavior.
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 32).lock);
    return;
  }
  // Set our waitLSN so WALSender will know when to wake us, and add
  // ourselves to the queue.
  MyProc.waitLSN = lsn;
  MyProc.syncRepState = SYNC_REP_WAITING;
  SyncRepQueueInsert(mode);
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 32).lock);
  // Alter ps display to show waiting for sync rep.
  if (update_process_title) {
    const buffer = newBytes(32);
    pg_sprintf(buffer, "waiting for %X/%08X", shr64(lsn, 32) >>> 0, lsn >>> 0);
    set_ps_display_suffix(buffer);
  }
  // Wait for specified LSN to be confirmed.
  //
  // Each proc has its own wait latch, so we perform a normal latch
  // check/wait loop here.
  for (;;) {
    let rc: number = 0;
    // Must reset the latch before testing state.
    ResetLatch(MyLatch);
    // Acquiring the lock is not needed, the latch ensures proper
    // barriers. If it looks like we're done, we must really be done,
    // because once walsender changes the state to SYNC_REP_WAIT_COMPLETE,
    // it will never update it again, so we can't be seeing a stale value
    // in that case.
    if (MyProc.syncRepState === SYNC_REP_WAIT_COMPLETE) {
      break;
    }
    // If a wait for synchronous replication is pending, we can neither
    // acknowledge the commit nor raise ERROR or FATAL.  The latter would
    // lead the client to believe that the transaction aborted, which is
    // not true: it's already committed locally. The former is no good
    // either: the client has requested synchronous replication, and is
    // entitled to assume that an acknowledged commit is also replicated,
    // which might not be true. So in this case we issue a WARNING (which
    // some clients may be able to interpret) and shut off further output.
    // We do NOT reset ProcDiePending, so that the process will die after
    // the commit is cleaned up.
    if (ProcDiePending) {
      if (ProcDieSenderPid !== 0) {
        ereport(19, $c, 304, 'SyncRepWaitForLSN')?.(errcode(16908741), errmsg("canceling the wait for synchronous replication and terminating connection due to administrator command"), errdetail("The transaction has already committed locally, but might not have been replicated to the standby."), errdetail_log("The transaction has already committed locally, but might not have been replicated to the standby.  Signal sent by PID %d, UID %d.", ProcDieSenderPid, ProcDieSenderUid));
      } else {
        ereport(19, $c, 312, 'SyncRepWaitForLSN')?.(errcode(16908741), errmsg("canceling the wait for synchronous replication and terminating connection due to administrator command"), errdetail("The transaction has already committed locally, but might not have been replicated to the standby."));
      }
      set_whereToSendOutput(DestNone);
      SyncRepCancelWait();
      break;
    }
    // It's unclear what to do if a query cancel interrupt arrives.  We
    // can't actually abort at this point, but ignoring the interrupt
    // altogether is not helpful, so we just terminate the wait with a
    // suitable warning.
    if (QueryCancelPending) {
      set_QueryCancelPending(0);
      ereport(19, $c, 330, 'SyncRepWaitForLSN')?.(errmsg("canceling wait for synchronous replication due to user request"), errdetail("The transaction has already committed locally, but might not have been replicated to the standby."));
      SyncRepCancelWait();
      break;
    }
    // Wait on latch.  Any condition that should wake us up will set the
    // latch, so no need for timeout.
    rc = WaitLatch(MyLatch, WL_LATCH_SET | WL_POSTMASTER_DEATH, -1, WAIT_EVENT_SYNC_REP);
    // If the postmaster dies, we'll probably never get an acknowledgment,
    // because all the wal sender processes will exit. So just bail out.
    if (rc & WL_POSTMASTER_DEATH) {
      set_ProcDiePending(1);
      set_whereToSendOutput(DestNone);
      SyncRepCancelWait();
      break;
    }
  }
  // WalSender has checked our LSN and has removed us from queue. Clean up
  // state and leave.  It's OK to reset these shared memory fields without
  // holding SyncRepLock, because any walsenders will ignore us anyway when
  // we're not on the queue.  We need a read barrier to make sure we see the
  // changes to the queue link (this might be unnecessary without
  // assertions, but better safe than sorry).
  pg_read_barrier();
  MyProc.syncRepState = SYNC_REP_NOT_WAITING;
  MyProc.waitLSN = InvalidXLogRecPtr;
  // reset ps display to remove the suffix
  if (update_process_title) {
    set_ps_display_remove_suffix();
  }
}

/**
 * Insert MyProc into the specified SyncRepQueue, maintaining sorted invariant.
 *
 * Usually we will go at tail of queue, though it's possible that we arrive
 * here out of order, so start at tail and work back to insertion point.
 */
export function SyncRepQueueInsert(mode: number): void {
  let queue: dlist_head = null;
  queue = WalSndCtl.SyncRepQueue$at(mode);
  const iter = new dlist_iter();
  for (iter.end = queue, iter.cur = iter.end.prev ? iter.end.prev : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.prev) {
    const proc: PGPROC = containerOf(iter.cur, PGPROC, 792);
    // Stop at the queue element that we should insert after to ensure the
    // queue is ordered by LSN.
    if (proc.waitLSN < MyProc.waitLSN) {
      dlist_insert_after(proc.syncRepLinks, MyProc.syncRepLinks);
      return;
    }
  }
  // If we get here, the list was either empty, or this process needs to be
  // at the head.
  dlist_push_head(queue, MyProc.syncRepLinks);
}

/** Acquire SyncRepLock and cancel any wait currently in progress. */
export function SyncRepCancelWait(): void {
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 32).lock, LW_EXCLUSIVE);
  if (!dlist_node_is_detached(MyProc.syncRepLinks)) {
    dlist_delete_thoroughly(MyProc.syncRepLinks);
  }
  MyProc.syncRepState = SYNC_REP_NOT_WAITING;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 32).lock);
}

export function SyncRepCleanupAtProcExit(): void {
  // First check if we are removed from the queue without the lock to not
  // slow down backend exit.
  if (!dlist_node_is_detached(MyProc.syncRepLinks)) {
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 32).lock, LW_EXCLUSIVE);
    // maybe we have just been removed, so recheck
    if (!dlist_node_is_detached(MyProc.syncRepLinks)) {
      dlist_delete_thoroughly(MyProc.syncRepLinks);
    }
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 32).lock);
  }
}

// Synchronous Replication functions for wal sender processes

/**
 * Take any action required to initialise sync rep state from config
 * data. Called at WALSender startup and after each SIGHUP.
 */
export function SyncRepInitConfig(): void {
  let priority: number = 0;
  // Determine if we are a potential sync standby and remember the result
  // for handling replies from standby.
  priority = SyncRepGetStandbyPriority();
  if (MyWalSnd.sync_standby_priority !== priority) {
    spinOn(MyWalSnd.$m, MyWalSnd.$o + 76);
    MyWalSnd.sync_standby_priority = priority;
    spinOff(MyWalSnd.$m, MyWalSnd.$o + 76);
    ereport(14, $c, 470, 'SyncRepInitConfig')?.(errmsg_internal("standby \"%s\" now has synchronous standby priority %d", application_name, priority));
  }
}

/**
 * Update the LSNs on each queue based upon our latest state. This
 * implements a simple policy of first-valid-sync-standby-releases-waiter.
 *
 * Other policies are possible, which would change what we do here and
 * perhaps also which information we store as well.
 */
export function SyncRepReleaseWaiters(): void {
  const walsndctl: WalSndCtlData = WalSndCtl;
  const writePtr = [0];
  const flushPtr = [0];
  const applyPtr = [0];
  let got_recptr: boolean = false;
  const am_sync = [false];
  let numwrite: number = 0;
  let numflush: number = 0;
  let numapply: number = 0;
  // If this WALSender is serving a standby that is not on the list of
  // potential sync standbys then we have nothing to do. If we are still
  // starting up, still running base backup or the current flush position is
  // still invalid, then leave quickly also.  Streaming or stopping WAL
  // senders are allowed to release waiters.
  if (MyWalSnd.sync_standby_priority === 0 || MyWalSnd.state !== WALSNDSTATE_STREAMING && MyWalSnd.state !== WALSNDSTATE_STOPPING || MyWalSnd.flush === 0) {
    announce_next_takeover = true;
    return;
  }
  // We're a potential sync standby. Release waiters if there are enough
  // sync standbys and we are considered as sync.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 32).lock, LW_EXCLUSIVE);
  // Check whether we are a sync standby or not, and calculate the synced
  // positions among all sync standbys.  (Note: although this step does not
  // of itself require holding SyncRepLock, it seems like a good idea to do
  // it after acquiring the lock.  This ensures that the WAL pointers we use
  // to release waiters are newer than any previous execution of this
  // routine used.)
  got_recptr = SyncRepGetSyncRecPtr(writePtr, flushPtr, applyPtr, am_sync);
  // If we are managing a sync standby, though we weren't prior to this,
  // then announce we are now a sync standby.
  if (announce_next_takeover && am_sync[0]) {
    announce_next_takeover = false;
    if (SyncRepConfig.syncrep_method === SYNC_REP_PRIORITY) {
      ereport(15, $c, 537, 'SyncRepReleaseWaiters')?.(errmsg("standby \"%s\" is now a synchronous standby with priority %d", application_name, MyWalSnd.sync_standby_priority));
    } else {
      ereport(15, $c, 541, 'SyncRepReleaseWaiters')?.(errmsg("standby \"%s\" is now a candidate for quorum synchronous standby", application_name));
    }
  }
  // If the number of sync standbys is less than requested or we aren't
  // managing a sync standby then just leave.
  if (!got_recptr || !am_sync[0]) {
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 32).lock);
    announce_next_takeover = !am_sync[0];
    return;
  }
  // Set the lsn first so that when we wake backends they will release up to
  // this location.
  if (walsndctl.lsn$at(SYNC_REP_WAIT_WRITE) < writePtr[0]) {
    walsndctl.lsn$put(SYNC_REP_WAIT_WRITE, writePtr[0]);
    numwrite = SyncRepWakeQueue(false, SYNC_REP_WAIT_WRITE);
  }
  if (walsndctl.lsn$at(SYNC_REP_WAIT_FLUSH) < flushPtr[0]) {
    walsndctl.lsn$put(SYNC_REP_WAIT_FLUSH, flushPtr[0]);
    numflush = SyncRepWakeQueue(false, SYNC_REP_WAIT_FLUSH);
  }
  if (walsndctl.lsn$at(SYNC_REP_WAIT_APPLY) < applyPtr[0]) {
    walsndctl.lsn$put(SYNC_REP_WAIT_APPLY, applyPtr[0]);
    numapply = SyncRepWakeQueue(false, SYNC_REP_WAIT_APPLY);
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 32).lock);
  elog(12, $c, 579, 'SyncRepReleaseWaiters')?.("released %d procs up to write %X/%08X, %d procs up to flush %X/%08X, %d procs up to apply %X/%08X", numwrite, shr64(writePtr[0], 32) >>> 0, writePtr[0] >>> 0, numflush, shr64(flushPtr[0], 32) >>> 0, flushPtr[0] >>> 0, numapply, shr64(applyPtr[0], 32) >>> 0, applyPtr[0] >>> 0);
}

/**
 * Calculate the synced Write, Flush and Apply positions among sync standbys.
 *
 * Return false if the number of sync standbys is less than
 * synchronous_standby_names specifies. Otherwise return true and
 * store the positions into *writePtr, *flushPtr and *applyPtr.
 *
 * On return, *am_sync is set to true if this walsender is connecting to
 * sync standby. Otherwise it's set to false.
 */
export function SyncRepGetSyncRecPtr(writePtr: Arr<XLogRecPtr>, flushPtr: Arr<XLogRecPtr>, applyPtr: Arr<XLogRecPtr>, am_sync: Arr<boolean>): boolean {
  const sync_standbys = [null] as Arr<SyncRepStandbyData>;
  let num_standbys: number = 0;
  let i: number = 0;
  // Initialize default results
  writePtr[0] = InvalidXLogRecPtr;
  flushPtr[0] = InvalidXLogRecPtr;
  applyPtr[0] = InvalidXLogRecPtr;
  am_sync[0] = false;
  // Quick out if not even configured to be synchronous
  if (SyncRepConfig === null) {
    return false;
  }
  // Get standbys that are considered as synchronous at this moment
  num_standbys = SyncRepGetCandidateStandbys(sync_standbys);
  // Am I among the candidate sync standbys?
  for (i = 0; i < num_standbys; i++) {
    if (SyncRepStandbyData.at(sync_standbys[0], i).is_me) {
      am_sync[0] = true;
      break;
    }
  }
  // Nothing more to do if we are not managing a sync standby or there are
  // not enough synchronous standbys.
  if (!am_sync[0] || num_standbys < SyncRepConfig.num_sync) {
    pfree(sync_standbys[0]);
    return false;
  }
  // In a priority-based sync replication, the synced positions are the
  // oldest ones among sync standbys. In a quorum-based, they are the Nth
  // latest ones.
  //
  // SyncRepGetNthLatestSyncRecPtr() also can calculate the oldest
  // positions. But we use SyncRepGetOldestSyncRecPtr() for that calculation
  // because it's a bit more efficient.
  //
  // XXX If the numbers of current and requested sync standbys are the same,
  // we can use SyncRepGetOldestSyncRecPtr() to calculate the synced
  // positions even in a quorum-based sync replication.
  if (SyncRepConfig.syncrep_method === SYNC_REP_PRIORITY) {
    SyncRepGetOldestSyncRecPtr(writePtr, flushPtr, applyPtr, sync_standbys[0], num_standbys);
  } else {
    SyncRepGetNthLatestSyncRecPtr(writePtr, flushPtr, applyPtr, sync_standbys[0], num_standbys, SyncRepConfig.num_sync & 0xff);
  }
  pfree(sync_standbys[0]);
  return true;
}

/** Calculate the oldest Write, Flush and Apply positions among sync standbys. */
export function SyncRepGetOldestSyncRecPtr(writePtr: Arr<XLogRecPtr>, flushPtr: Arr<XLogRecPtr>, applyPtr: Arr<XLogRecPtr>, sync_standbys: SyncRepStandbyData, num_standbys: number): void {
  let i: number = 0;
  // Scan through all sync standbys and calculate the oldest Write, Flush
  // and Apply positions.  We assume *writePtr et al were initialized to
  // InvalidXLogRecPtr.
  for (i = 0; i < num_standbys; i++) {
    const write: XLogRecPtr = SyncRepStandbyData.at(sync_standbys, i).write;
    const flush: XLogRecPtr = SyncRepStandbyData.at(sync_standbys, i).flush;
    const apply: XLogRecPtr = SyncRepStandbyData.at(sync_standbys, i).apply;
    if (writePtr[0] === 0 || writePtr[0] > write) {
      writePtr[0] = write;
    }
    if (flushPtr[0] === 0 || flushPtr[0] > flush) {
      flushPtr[0] = flush;
    }
    if (applyPtr[0] === 0 || applyPtr[0] > apply) {
      applyPtr[0] = apply;
    }
  }
}

/**
 * Calculate the Nth latest Write, Flush and Apply positions among sync
 * standbys.
 */
export function SyncRepGetNthLatestSyncRecPtr(writePtr: Arr<XLogRecPtr>, flushPtr: Arr<XLogRecPtr>, applyPtr: Arr<XLogRecPtr>, sync_standbys: SyncRepStandbyData, num_standbys: number, nth: number): void {
  let write_array: Arr<XLogRecPtr> = null;
  let flush_array: Arr<XLogRecPtr> = null;
  let apply_array: Arr<XLogRecPtr> = null;
  let i: number = 0;
  // Should have enough candidates, or somebody messed up
  write_array = newArray(num_standbys, 0);
  flush_array = newArray(num_standbys, 0);
  apply_array = newArray(num_standbys, 0);
  for (i = 0; i < num_standbys; i++) {
    write_array[i] = SyncRepStandbyData.at(sync_standbys, i).write;
    flush_array[i] = SyncRepStandbyData.at(sync_standbys, i).flush;
    apply_array[i] = SyncRepStandbyData.at(sync_standbys, i).apply;
  }
  // Sort each array in descending order
  pg_qsort(typed(write_array, "un64"), num_standbys, 8, cmp_lsn);
  pg_qsort(typed(flush_array, "un64"), num_standbys, 8, cmp_lsn);
  pg_qsort(typed(apply_array, "un64"), num_standbys, 8, cmp_lsn);
  // Get Nth latest Write, Flush, Apply positions
  writePtr[0] = write_array[nth - 1];
  flushPtr[0] = flush_array[nth - 1];
  applyPtr[0] = apply_array[nth - 1];
  pfree(typed(write_array, "un64"));
  pfree(typed(flush_array, "un64"));
  pfree(typed(apply_array, "un64"));
}

/** Compare lsn in order to sort array in descending order. */
export function cmp_lsn(a: any, b: any): number {
  const lsn1: XLogRecPtr = asArr(a, "un64")[0];
  const lsn2: XLogRecPtr = asArr(b, "un64")[0];
  return pg_cmp_u64(BigInt(lsn2), BigInt(lsn1));
}

/**
 * Return data about walsenders that are candidates to be sync standbys.
 *
 * *standbys is set to a palloc'd array of structs of per-walsender data,
 * and the number of valid entries (candidate sync senders) is returned.
 * (This might be more or fewer than num_sync; caller must check.)
 */
export function SyncRepGetCandidateStandbys(standbys: Arr<SyncRepStandbyData>): number {
  let i: number = 0;
  let n: number = 0;
  // Create result array
  standbys[0] = allocObjs(SyncRepStandbyData, max_wal_senders);
  // Quick exit if sync replication is not requested
  if (SyncRepConfig === null) {
    return 0;
  }
  // Collect raw data from shared memory
  n = 0;
  for (i = 0; i < max_wal_senders; i++) {
    let walsnd: WalSnd = null;
    // Use volatile pointer to prevent code
    // rearrangement
    let stby: SyncRepStandbyData = null;
    let state_: WalSndState = 0; // not included in SyncRepStandbyData
    walsnd = WalSnd.at(WalSndCtl.walsnds, i);
    stby = SyncRepStandbyData.at(standbys[0], n);
    spinOn(walsnd.$m, walsnd.$o + 76);
    stby.pid = walsnd.pid;
    state_ = walsnd.state;
    stby.write = walsnd.write;
    stby.flush = walsnd.flush;
    stby.apply = walsnd.apply;
    stby.sync_standby_priority = walsnd.sync_standby_priority;
    spinOff(walsnd.$m, walsnd.$o + 76);
    // Must be active
    if (stby.pid === 0) {
      continue;
    }
    // Must be streaming or stopping
    if (state_ !== WALSNDSTATE_STREAMING && state_ !== WALSNDSTATE_STOPPING) {
      continue;
    }
    // Must be synchronous
    if (stby.sync_standby_priority === 0) {
      continue;
    }
    // Must have a valid flush position
    if (stby.flush === 0) {
      continue;
    }
    // OK, it's a candidate
    stby.walsnd_index = i;
    stby.is_me = samePtr(walsnd, MyWalSnd);
    n++;
  }
  // In quorum mode, we return all the candidates.  In priority mode, if we
  // have too many candidates then return only the num_sync ones of highest
  // priority.
  if (SyncRepConfig.syncrep_method === SYNC_REP_PRIORITY && n > SyncRepConfig.num_sync) {
    // Sort by priority ...
    pg_qsort(standbys[0], n, SyncRepStandbyData.$size, standby_priority_comparator);
    // ... then report just the first num_sync ones
    n = SyncRepConfig.num_sync;
  }
  return n;
}

/** qsort comparator to sort SyncRepStandbyData entries by priority */
export function standby_priority_comparator(a: any, b: any): number {
  const sa: SyncRepStandbyData = a;
  const sb: SyncRepStandbyData = b;
  // First, sort by increasing priority value
  if (sa.sync_standby_priority !== sb.sync_standby_priority) {
    return sa.sync_standby_priority - sb.sync_standby_priority;
  }
  // We might have equal priority values; arbitrarily break ties by position
  // in the WalSnd array.  (This is utterly bogus, since that is arrival
  // order dependent, but there are regression tests that rely on it.)
  return sa.walsnd_index - sb.walsnd_index;
}

/**
 * Check if we are in the list of sync standbys, and if so, determine
 * priority sequence. Return priority if set, or zero to indicate that
 * we are not a potential sync standby.
 *
 * Compare the parameter SyncRepStandbyNames against the application_name
 * for this WALSender, or allow any name if we find a wildcard "*".
 */
export function SyncRepGetStandbyPriority(): number {
  let $tmp: Ptr;
  let standby_name$: Mem = null, standby_name = 0;
  let priority: number = 0;
  let found: boolean = false;
  // Since synchronous cascade replication is not allowed, we always set the
  // priority of cascading walsender to zero.
  if (am_cascading_walsender) {
    return 0;
  }
  if (!(SyncRepStandbyNames !== null && SyncRepStandbyNames.$m.i8[SyncRepStandbyNames.$o] !== 0 /* \x0 */) || SyncRepConfig === null) {
    return 0;
  }
  standby_name$ = memOf($tmp = SyncRepConfig.member_names), standby_name = offOf($tmp);
  for (priority = 1; priority <= SyncRepConfig.nmembers; priority++) {
    if (pg_strcasecmp(ptrTo(standby_name$, standby_name), application_name) === 0 || strcmp(ptrTo(standby_name$, standby_name), $("*")) === 0) {
      found = true;
      break;
    }
    standby_name += strlen(ptrTo(standby_name$, standby_name)) + 1;
  }
  if (!found) {
    return 0;
  }
  // In quorum-based sync replication, all the standbys in the list have the
  // same priority, one.
  return SyncRepConfig.syncrep_method === SYNC_REP_PRIORITY ? priority : 1;
}

/**
 * Walk the specified queue from head.  Set the state of any backends that
 * need to be woken, remove them from the queue, and then wake them.
 * Pass all = true to wake whole queue; otherwise, just wake up to
 * the walsender's LSN.
 *
 * The caller must hold SyncRepLock in exclusive mode.
 */
export function SyncRepWakeQueue(all: boolean, mode: number): number {
  const walsndctl: WalSndCtlData = WalSndCtl;
  let numprocs: number = 0;
  const iter = new dlist_mutable_iter();
  for (iter.end = WalSndCtl.SyncRepQueue$at(mode), iter.cur = iter.end.next ? iter.end.next : iter.end, iter.next = iter.cur.next; !samePtr(iter.cur, iter.end); iter.cur = iter.next, iter.next = iter.cur.next) {
    const proc: PGPROC = containerOf(iter.cur, PGPROC, 792);
    // Assume the queue is ordered by LSN
    if (!all && walsndctl.lsn$at(mode) < proc.waitLSN) {
      return numprocs;
    }
    // Remove from queue.
    dlist_delete_thoroughly(proc.syncRepLinks);
    // SyncRepWaitForLSN() reads syncRepState without holding the lock, so
    // make sure that it sees the queue link being removed before the
    // syncRepState change.
    pg_write_barrier();
    // Set state to complete; see SyncRepWaitForLSN() for discussion of
    // the various states.
    proc.syncRepState = SYNC_REP_WAIT_COMPLETE;
    // Wake only when we have set state and removed from queue.
    SetLatch(proc.procLatch);
    numprocs++;
  }
  return numprocs;
}

/**
 * The checkpointer calls this as needed to update the shared
 * sync_standbys_status flag, so that backends don't remain permanently wedged
 * if synchronous_standby_names is unset.  It's safe to check the current value
 * without the lock, because it's only ever updated by one process.  But we
 * must take the lock to change it.
 */
export function SyncRepUpdateSyncStandbysDefined(): void {
  const sync_standbys_defined: boolean = SyncRepStandbyNames !== null && SyncRepStandbyNames.$m.i8[SyncRepStandbyNames.$o] !== 0 /* \x0 */;
  if (sync_standbys_defined !== ((WalSndCtl.sync_standbys_status & SYNC_STANDBY_DEFINED) !== 0)) {
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 32).lock, LW_EXCLUSIVE);
    // If synchronous_standby_names has been reset to empty, it's futile
    // for backends to continue waiting.  Since the user no longer wants
    // synchronous replication, we'd better wake them up.
    if (!sync_standbys_defined) {
      let i: number = 0;
      for (i = 0; i < NUM_SYNC_REP_WAIT_MODE; i++) {
        SyncRepWakeQueue(true, i);
      }
    }
    // Only allow people to join the queue when there are synchronous
    // standbys defined.  Without this interlock, there's a race
    // condition: we might wake up all the current waiters; then, some
    // backend that hasn't yet reloaded its config might go to sleep on
    // the queue (and never wake up).  This prevents that.
    WalSndCtl.sync_standbys_status = (SYNC_STANDBY_INIT | (sync_standbys_defined ? SYNC_STANDBY_DEFINED : 0)) & 0xff;
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 32).lock);
  } else if ((WalSndCtl.sync_standbys_status & SYNC_STANDBY_INIT) === 0) {
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 32).lock, LW_EXCLUSIVE);
    // Note that there is no need to wake up the queues here.  We would
    // reach this path only if SyncStandbysDefined() returns false, or it
    // would mean that some backends are waiting with the GUC set.  See
    // SyncRepWaitForLSN().
    // Even if there is no sync standby defined, let the readers of this
    // information know that the sync standby data has been initialized.
    // This can just be done once, hence the previous check on
    // SYNC_STANDBY_INIT to avoid useless work.
    WalSndCtl.sync_standbys_status |= SYNC_STANDBY_INIT;
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 32).lock);
  }
}

/** Synchronous Replication functions executed by any process */
export function check_synchronous_standby_names(newval: Arr<Ptr>, extra: Arr<any>, source: GucSource): boolean {
  if (newval[0] !== null && newval[0].$i8(0) !== 0 /* \x0 */) {
    const scanner = [null] as Arr<any>;
    let parse_rc: number = 0;
    let pconf: SyncRepConfigData = null;
    // Result of parsing is returned in one of these two variables
    const syncrep_parse_result = [null] as Arr<SyncRepConfigData>;
    const syncrep_parse_error_msg = [null] as Arr<Ptr>;
    // Parse the synchronous_standby_names string
    syncrep_scanner_init(newval[0], scanner);
    parse_rc = syncrep_yyparse(syncrep_parse_result, syncrep_parse_error_msg, scanner[0]);
    syncrep_scanner_finish(scanner[0]);
    if (parse_rc !== 0 || syncrep_parse_result[0] === null) {
      GUC_check_errcode(ERRCODE_SYNTAX_ERROR);
      if (syncrep_parse_error_msg[0]) {
        pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("%s", syncrep_parse_error_msg[0]));
      } else {
        // translator: %s is a GUC name
        pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("\"%s\" parser failed.", "synchronous_standby_names"));
      }
      return false;
    }
    if (syncrep_parse_result[0].num_sync <= 0) {
      pre_format_elog_string(errno, null), set_GUC_check_errmsg_string(format_elog_string("number of synchronous standbys (%d) must be greater than zero", syncrep_parse_result[0].num_sync));
      return false;
    }
    // GUC extra value must be guc_malloc'd, not palloc'd
    pconf = allocOf(SyncRepConfigData, syncrep_parse_result[0].config_size);
    if (pconf === null) {
      return false;
    }
    copyAs(pconf, "obj", syncrep_parse_result[0], "obj", syncrep_parse_result[0].config_size);
    extra[0] = pconf;
    // We need not explicitly clean up syncrep_parse_result.  It, and any
    // other cruft generated during parsing, will be freed when the
    // current memory context is deleted.  (This code is generally run in
    // a short-lived context used for config file processing, so that will
    // not be very long.)
  } else {
    extra[0] = null;
  }
  return true;
}

export function assign_synchronous_standby_names(newval: Ptr, extra: any): void {
  SyncRepConfig = extra;
}

export function assign_synchronous_commit(newval: number, extra: any): void {
  switch (newval) {
    case SYNCHRONOUS_COMMIT_REMOTE_WRITE:
      SyncRepWaitMode = SYNC_REP_WAIT_WRITE;
      break;
    case SYNCHRONOUS_COMMIT_REMOTE_FLUSH:
      SyncRepWaitMode = SYNC_REP_WAIT_FLUSH;
      break;
    case SYNCHRONOUS_COMMIT_REMOTE_APPLY:
      SyncRepWaitMode = SYNC_REP_WAIT_APPLY;
      break;
    default:
      SyncRepWaitMode = SYNC_REP_NO_WAIT;
      break;
  }
}

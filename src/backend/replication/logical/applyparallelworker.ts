// applyparallelworker.c
//    Support routines for applying xact by parallel apply worker
//
// Copyright (c) 2023-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/replication/logical/applyparallelworker.c
//
// This file contains the code to launch, set up, and teardown a parallel apply
// worker which receives the changes from the leader worker and invokes routines
// to apply those on the subscriber database. Additionally, this file contains
// routines that are intended to support setting up, using, and tearing down a
// ParallelApplyWorkerInfo which is required so the leader worker and parallel
// apply workers can communicate with each other.
//
// The parallel apply workers are assigned (if available) as soon as xact's
// first stream is received for subscriptions that have set their 'streaming'
// option as parallel. The leader apply worker will send changes to this new
// worker via shared memory. We keep this worker assigned till the transaction
// commit is received and also wait for the worker to finish at commit. This
// preserves commit ordering and avoid file I/O in most cases, although we
// still need to spill to a file if there is no worker available. See comments
// atop logical/worker to know more about streamed xacts whose changes are
// spilled to disk. It is important to maintain commit order to avoid failures
// due to: (a) transaction dependencies - say if we insert a row in the first
// transaction and update it in the second transaction on publisher then
// allowing the subscriber to apply both in parallel can lead to failure in the
// update; (b) deadlocks - allowing transactions that update the same set of
// rows/tables in the opposite order to be applied in parallel can lead to
// deadlocks.
//
// A worker pool is used to avoid restarting workers for each streaming
// transaction. We maintain each worker's information (ParallelApplyWorkerInfo)
// in the ParallelApplyWorkerPool. After successfully launching a new worker,
// its information is added to the ParallelApplyWorkerPool. Once the worker
// finishes applying the transaction, it is marked as available for re-use.
// Now, before starting a new worker to apply the streaming transaction, we
// check the list for any available worker. Note that we retain a maximum of
// half the max_parallel_apply_workers_per_subscription workers in the pool and
// after that, we simply exit the worker after applying the transaction.
//
// XXX This worker pool threshold is arbitrary and we can provide a GUC
// variable for this in the future if required.
//
// The leader apply worker will create a separate dynamic shared memory segment
// when each parallel apply worker starts. The reason for this design is that
// we cannot predict how many workers will be needed. It may be possible to
// allocate enough shared memory in one segment based on the maximum number of
// parallel apply workers (max_parallel_apply_workers_per_subscription), but
// this would waste memory if no process is actually started.
//
// The dynamic shared memory segment contains: (a) a shm_mq that is used to
// send changes in the transaction from leader apply worker to parallel apply
// worker; (b) another shm_mq that is used to send errors (and other messages
// reported via elog/ereport) from the parallel apply worker to leader apply
// worker; (c) necessary information to be shared among parallel apply workers
// and the leader apply worker (i.e. members of ParallelApplyWorkerShared).
//
// Locking Considerations
// We have a risk of deadlock due to concurrently applying the transactions in
// parallel mode that were independent on the publisher side but became
// dependent on the subscriber side due to the different database structures
// (like schema of subscription tables, constraints, etc.) on each side. This
// can happen even without parallel mode when there are concurrent operations
// on the subscriber. In order to detect the deadlocks among leader (LA) and
// parallel apply (PA) workers, we used lmgr locks when the PA waits for the
// next stream (set of changes) and LA waits for PA to finish the transaction.
// An alternative approach could be to not allow parallelism when the schema of
// tables is different between the publisher and subscriber but that would be
// too restrictive and would require the publisher to send much more
// information than it is currently sending.
//
// Consider a case where the subscribed table does not have a unique key on the
// publisher and has a unique key on the subscriber. The deadlock can happen in
// the following ways:
//
// 1) Deadlock between the leader apply worker and a parallel apply worker
//
// Consider that the parallel apply worker (PA) is executing TX-1 and the
// leader apply worker (LA) is executing TX-2 concurrently on the subscriber.
// Now, LA is waiting for PA because of the unique key constraint of the
// subscribed table while PA is waiting for LA to send the next stream of
// changes or transaction finish command message.
//
// In order for lmgr to detect this, we have LA acquire a session lock on the
// remote transaction (by pa_lock_stream()) and have PA wait on the lock before
// trying to receive the next stream of changes. Specifically, LA will acquire
// the lock in AccessExclusive mode before sending the STREAM_STOP and will
// release it if already acquired after sending the STREAM_START, STREAM_ABORT
// (for toplevel transaction), STREAM_PREPARE, and STREAM_COMMIT. The PA will
// acquire the lock in AccessShare mode after processing STREAM_STOP and
// STREAM_ABORT (for subtransaction) and then release the lock immediately
// after acquiring it.
//
// The lock graph for the above example will look as follows:
// LA (waiting to acquire the lock on the unique index) -> PA (waiting to
// acquire the stream lock) -> LA
//
// This way, when PA is waiting for LA for the next stream of changes, we can
// have a wait-edge from PA to LA in lmgr, which will make us detect the
// deadlock between LA and PA.
//
// 2) Deadlock between the leader apply worker and parallel apply workers
//
// This scenario is similar to the first case but TX-1 and TX-2 are executed by
// two parallel apply workers (PA-1 and PA-2 respectively). In this scenario,
// PA-2 is waiting for PA-1 to complete its transaction while PA-1 is waiting
// for subsequent input from LA. Also, LA is waiting for PA-2 to complete its
// transaction in order to preserve the commit order. There is a deadlock among
// the three processes.
//
// In order for lmgr to detect this, we have PA acquire a session lock (this is
// a different lock than referred in the previous case, see
// pa_lock_transaction()) on the transaction being applied and have LA wait on
// the lock before proceeding in the transaction finish commands. Specifically,
// PA will acquire this lock in AccessExclusive mode before executing the first
// message of the transaction and release it at the xact end. LA will acquire
// this lock in AccessShare mode at transaction finish commands and release it
// immediately.
//
// The lock graph for the above example will look as follows:
// LA (waiting to acquire the transaction lock) -> PA-2 (waiting to acquire the
// lock due to unique index constraint) -> PA-1 (waiting to acquire the stream
// lock) -> LA
//
// This way when LA is waiting to finish the transaction end command to preserve
// the commit order, we will be able to detect deadlock, if any.
//
// One might think we can use XactLockTableWait(), but XactLockTableWait()
// considers PREPARED TRANSACTION as still in progress which means the lock
// won't be released even after the parallel apply worker has prepared the
// transaction.
//
// 3) Deadlock when the shm_mq buffer is full
//
// In the previous scenario (ie. PA-1 and PA-2 are executing transactions
// concurrently), if the shm_mq buffer between LA and PA-2 is full, LA has to
// wait to send messages, and this wait doesn't appear in lmgr.
//
// To avoid this wait, we use a non-blocking write and wait with a timeout. If
// the timeout is exceeded, the LA will serialize all the pending messages to
// a file and indicate PA-2 that it needs to read that file for the remaining
// messages. Then LA will start waiting for commit as in the previous case
// which will detect deadlock if any. See pa_send_data() and
// enum TransApplyAction.
//
// Lock types
// Both the stream lock and the transaction lock mentioned above are
// session-level locks because both locks could be acquired outside the
// transaction, and the stream lock in the leader needs to persist across
// transaction boundaries i.e. until the end of the streaming transaction.
import { AbortCurrentTransaction, BeginTransactionBlock, CommitTransactionCommand, DefineSavepoint, EndTransactionBlock, IsTransactionBlock, IsTransactionState, RollbackToSavepoint, StartTransactionCommand } from '../../access/transam/xact.ts';
import { pq_getmsgbyte } from '../../libpq/pqformat.ts';
import { pq_parse_errornotice, pq_redirect_to_shm_mq, pq_set_parallel_leader } from '../../libpq/pqmq.ts';
import { lappend, lappend_xid, list_delete_ptr, list_member_xid, list_truncate } from '../../nodes/list.ts';
import { BackgroundWorkerUnblockSignals } from '../../postmaster/bgworker.ts';
import { ConfigReloadPending, ShutdownRequestPending, SignalHandlerForConfigReload, SignalHandlerForShutdownRequest, set_ConfigReloadPending } from '../../postmaster/interrupt.ts';
import { MyBgworkerEntry } from '../../postmaster/postmaster.ts';
import { MyLogicalRepWorker, logicalrep_pa_worker_stop, logicalrep_worker_attach, logicalrep_worker_launch, max_parallel_apply_workers_per_subscription } from './launcher.ts';
import { replorigin_by_name, replorigin_session_setup, replorigin_xact_state } from './origin.ts';
import { debug_logical_replication_streaming } from './reorderbuffer.ts';
import { InvalidateSyncingRelStates } from './syncutils.ts';
import { AllTablesyncsReady } from './tablesync.ts';
import { ApplyContext, ApplyMessageContext, InitializeLogRepWorker, MySubscription, ReplicationOriginNameForLogicalRep, apply_dispatch, apply_error_callback, apply_error_context_stack, apply_spooled_messages, maybe_reread_subscription, set_ApplyMessageContext, set_InitializingApplyWorker, set_apply_error_context_origin, store_flush_position, stream_cleanup_files, stream_start_internal } from './worker.ts';
import { dsm_attach, dsm_create, dsm_detach, dsm_segment_address, dsm_segment_handle } from '../../storage/ipc/dsm.ts';
import { before_shmem_exit, proc_exit } from '../../storage/ipc/ipc.ts';
import { ResetLatch, WaitLatch } from '../../storage/ipc/latch.ts';
import { SendProcSignal } from '../../storage/ipc/procsignal.ts';
import { shm_mq, shm_mq_attach, shm_mq_create, shm_mq_detach, shm_mq_receive, shm_mq_send, shm_mq_set_receiver, shm_mq_set_sender } from '../../storage/ipc/shm_mq.ts';
import { shm_toc_allocate, shm_toc_attach, shm_toc_create, shm_toc_estimate, shm_toc_insert, shm_toc_lookup } from '../../storage/ipc/shm_toc.ts';
import { LockApplyTransactionForSession, UnlockApplyTransactionForSession } from '../../storage/lmgr/lmgr.ts';
import { MyProc } from '../../storage/lmgr/proc.ts';
import { pgstat_report_activity } from '../../utils/activity/backend_status.ts';
import { pgstat_report_stat } from '../../utils/activity/pgstat.ts';
import { GetCurrentTimestamp, TimestampDifferenceExceeds } from '../../utils/adt/timestamp.ts';
import { CacheRegisterSyscacheCallback } from '../../utils/cache/inval.ts';
import { errcode, errcontext_msg, errmsg, error_context_stack, set_error_context_stack } from '../../utils/error/elog.ts';
import { InterruptHoldoffCount, MyLatch, set_InterruptHoldoffCount, set_InterruptPending } from '../../utils/init/globals.ts';
import { ProcessConfigFile } from '../../utils/misc/guc-file.ts';
import { CurrentMemoryContext, MemoryContextReset, TopMemoryContext, TopTransactionContext, add_size, pstrdup } from '../../utils/mmgr/mcxt.ts';
import { psprintf } from '../../../common/psprintf.ts';
import { appendBinaryStringInfo, initStringInfo } from '../../../common/stringinfo.ts';
import { InvalidXLogRecPtr } from '../../../include/access/xlogdefs.ts';
import { SUBSCRIPTIONRELMAP } from '../../../include/catalog/syscache_ids.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { initReadOnlyStringInfo } from '../../../include/lib/stringinfo.inline.ts';
import { PqMsg_ErrorResponse, PqMsg_NoticeResponse, PqMsg_NotificationResponse, PqReplMsg_WALData } from '../../../include/libpq/protocol.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_length, list_nth_cell } from '../../../include/nodes/pg_list.inline.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { DEBUG_LOGICAL_REP_STREAMING_IMMEDIATE } from '../../../include/replication/reorderbuffer.ts';
import { FS_EMPTY, FS_READY, FS_SERIALIZE_DONE, FS_SERIALIZE_IN_PROGRESS, PARALLEL_TRANS_FINISHED, PARALLEL_TRANS_STARTED, PARALLEL_TRANS_UNKNOWN, ParallelApplyWorkerInfo, ParallelApplyWorkerShared, WORKERTYPE_PARALLEL_APPLY } from '../../../include/replication/worker_internal.ts';
import { am_leader_apply_worker } from '../../../include/replication/worker_internal.inline.ts';
import { AccessExclusiveLock, AccessShareLock } from '../../../include/storage/lockdefs.ts';
import { PROCSIG_PARALLEL_APPLY_MESSAGE } from '../../../include/storage/procsignal.ts';
import { SHM_MQ_DETACHED, SHM_MQ_SUCCESS, SHM_MQ_WOULD_BLOCK } from '../../../include/storage/shm_mq.ts';
import { shm_toc_estimator } from '../../../include/storage/shm_toc.ts';
import { WL_EXIT_ON_PM_DEATH, WL_LATCH_SET, WL_TIMEOUT } from '../../../include/storage/waiteventset.ts';
import { SIGHUP, SIGUSR2 } from '../../../include/system.ts';
import { STATE_IDLE } from '../../../include/utils/backend_status.ts';
import { ErrorContextCallback, ErrorData } from '../../../include/utils/elog.ts';
import { PGC_SIGHUP } from '../../../include/utils/guc.ts';
import { HASHCTL, HASH_BLOBS, HASH_CONTEXT, HASH_ELEM, HASH_ENTER, HASH_FIND, HASH_REMOVE } from '../../../include/utils/hsearch.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { WAIT_EVENT_LOGICAL_APPLY_SEND_DATA, WAIT_EVENT_LOGICAL_PARALLEL_APPLY_MAIN, WAIT_EVENT_LOGICAL_PARALLEL_APPLY_STATE_CHANGE } from '../../../include/utils/wait_event_types.ts';
import { pg_atomic_init_u32, pg_atomic_read_u32, pg_atomic_sub_fetch_u32 } from '../../../runtime/atomics.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, alignDown, elemAt, newBytes, peek, refAt, scalarBox, setPlain, toInt8, typed } from '../../../runtime/c.ts';
import { DatumGetInt32, DatumGetPointer } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { hash_create, hash_search } from '../../../runtime/hash.ts';
import { AllocSetContextCreateInternal, pfree } from '../../../runtime/memory.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import { CHECK_FOR_INTERRUPTS, SpinLockAcquire, SpinLockInit, SpinLockRelease, pqsignal_be, spinOff, spinOn } from '../../../runtime/process.ts';
import type { dsm_segment } from '../../storage/ipc/dsm.ts';
import type { shm_mq_handle } from '../../storage/ipc/shm_mq.ts';
import type { shm_toc } from '../../storage/ipc/shm_toc.ts';
import type { ReplOriginId, XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { TransactionId } from '../../../include/c.ts';
import type { TimestampTz } from '../../../include/datatype/timestamp.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { LogicalRepStreamAbortData } from '../../../include/replication/logicalproto.ts';
import type { ParallelTransState, PartialFileSetState } from '../../../include/replication/worker_internal.ts';
import type { dsm_handle } from '../../../include/storage/dsm_impl.ts';
import type { LOCKMODE } from '../../../include/storage/lockdefs.ts';
import type { shm_mq_result } from '../../../include/storage/shm_mq.ts';
import type { HTAB } from '../../../runtime/hash.ts';

export const DSM_QUEUE_SIZE = 16777216;
export const DSM_ERROR_QUEUE_SIZE = 16384;
export const PG_LOGICAL_APPLY_SHM_MAGIC = 2021433447;
export const PARALLEL_APPLY_KEY_SHARED = 1;
export const PARALLEL_APPLY_KEY_MQ = 2;
export const PARALLEL_APPLY_KEY_ERROR_QUEUE = 3;
export const SIZE_STATS_MESSAGE = 24;
export const SHM_SEND_RETRY_INTERVAL_MS = 1000;
export const SHM_SEND_TIMEOUT_MS = 9000;
export const PARALLEL_APPLY_LOCK_STREAM = 0;
export const PARALLEL_APPLY_LOCK_XACT = 1;

/** Hash table entry to map xid to the parallel apply worker state. */
export class ParallelApplyWorkerEntry extends Struct {
  /** Hash key -- must be first */
  xid: TransactionId = 0;
  winfo: ParallelApplyWorkerInfo = null;
  $copy(s: any): void { this.xid = s.xid; this.winfo = s.winfo; }
  $clear(): void { this.xid = 0; this.winfo = null; }
  static at(p: ParallelApplyWorkerEntry, i: number): ParallelApplyWorkerEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["xid", 0, "u32", 0], ["winfo", 8, "ptr", 0]];
}

/** For error reports. */
const $c = 'applyparallelworker.c';

// DSM keys for parallel apply worker. Unlike other parallel execution code,
// since we don't need to worry about DSM keys conflicting with plan_node_id we
// can use small integers.
// Queue size of DSM, 16 MB for now.
// Error queue size of DSM. It is desirable to make it large enough that a
// typical ErrorResponse can be sent without blocking. That way, a worker that
// errors out can write the whole message into the queue and terminate without
// waiting for the user backend.
// There are three fields in each message received by the parallel apply
// worker: start_lsn, end_lsn and send_time. Because we have updated these
// statistics in the leader apply worker, we can ignore these fields in the
// parallel apply worker (see function LogicalRepApplyLoop).
// The type of session-level lock on a transaction being applied on a logical
// replication subscriber.
// Hash table entry to map xid to the parallel apply worker state.
// Hash key -- must be first
// A hash table used to cache the state of streaming transactions being applied
// by the parallel apply workers.
export let ParallelApplyTxnHash: HTAB = null;
export function set_ParallelApplyTxnHash(v: HTAB): HTAB { return (ParallelApplyTxnHash = v); }

// A list (pool) of active parallel apply workers. The information for
// the new worker is added to the list after successfully launching it. The
// list entry is removed if there are already enough workers in the worker
// pool at the end of the transaction. For more information about the worker
// pool, see comments atop this file.
export let ParallelApplyWorkerPool: List = null;
export function set_ParallelApplyWorkerPool(v: List): List { return (ParallelApplyWorkerPool = v); }

// Information shared between leader apply worker and parallel apply worker.
export let MyParallelShared: ParallelApplyWorkerShared = null;
export function set_MyParallelShared(v: ParallelApplyWorkerShared): ParallelApplyWorkerShared { return (MyParallelShared = v); }

// Is there a message sent by a parallel apply worker that the leader apply
// worker needs to receive?
export let ParallelApplyMessagePending: number = 0;
export function set_ParallelApplyMessagePending(v: number): number { return (ParallelApplyMessagePending = v); }

// Cache the parallel apply worker information required for applying the
// current streaming transaction. It is used to save the cost of searching the
// hash table when applying the changes between STREAM_START and STREAM_STOP.
export let stream_apply_worker: ParallelApplyWorkerInfo = null;
export function set_stream_apply_worker(v: ParallelApplyWorkerInfo): ParallelApplyWorkerInfo { return (stream_apply_worker = v); }

// A list to maintain subtransactions, if any.
export let subxactlist: List = null;
export function set_subxactlist(v: List): List { return (subxactlist = v); }

/** Returns true if it is OK to start a parallel apply worker, false otherwise. */
export function pa_can_start(): boolean {
  // Only leader apply workers can start parallel apply workers.
  if (!am_leader_apply_worker()) {
    return false;
  }
  // It is good to check for any change in the subscription parameter to
  // avoid the case where for a very long time the change doesn't get
  // reflected. This can happen when there is a constant flow of streaming
  // transactions that are handled by parallel apply workers.
  //
  // It is better to do it before the below checks so that the latest values
  // of subscription can be used for the checks.
  maybe_reread_subscription();
  // Don't start a new parallel apply worker if the subscription is not
  // using parallel streaming mode, or if the publisher does not support
  // parallel apply.
  if (!MyLogicalRepWorker.parallel_apply) {
    return false;
  }
  // Don't start a new parallel worker if user has set skiplsn as it's
  // possible that they want to skip the streaming transaction. For
  // streaming transactions, we need to serialize the transaction to a file
  // so that we can get the last LSN of the transaction to judge whether to
  // skip before starting to apply the change.
  //
  // One might think that we could allow parallelism if the first lsn of the
  // transaction is greater than skiplsn, but we don't send it with the
  // STREAM START message, and it doesn't seem worth sending the extra eight
  // bytes with the STREAM START to enable parallelism for this case.
  if (MySubscription.skiplsn !== 0) {
    return false;
  }
  // For streaming transactions that are being applied using a parallel
  // apply worker, we cannot decide whether to apply the change for a
  // relation that is not in the READY state (see
  // should_apply_changes_for_rel) as we won't know remote_final_lsn by that
  // time. So, we don't start the new parallel apply worker in this case.
  if (!AllTablesyncsReady()) {
    return false;
  }
  return true;
}

/**
 * Set up a dynamic shared memory segment.
 *
 * We set up a control region that contains a fixed-size worker info
 * (ParallelApplyWorkerShared), a message queue, and an error queue.
 *
 * Returns true on success, false on failure.
 */
export function pa_setup_dsm(winfo: ParallelApplyWorkerInfo): boolean {
  let segsize: number = 0;
  let seg: dsm_segment = null;
  let toc: shm_toc = null;
  let shared: ParallelApplyWorkerShared = null;
  let mq: shm_mq = null;
  const queue_size: number = DSM_QUEUE_SIZE;
  const error_queue_size: number = DSM_ERROR_QUEUE_SIZE;
  const e = shm_toc_estimator.alloc();
  // Estimate how much shared memory we need.
  //
  // Because the TOC machinery may choose to insert padding of oddly-sized
  // requests, we must estimate each chunk separately.
  //
  // We need one key to register the location of the header, and two other
  // keys to track the locations of the message queue and the error message
  // queue.
  e.space_for_chunks = 0, e.number_of_keys = 0;
  e.space_for_chunks = add_size(e.space_for_chunks, 96);
  e.space_for_chunks = add_size(e.space_for_chunks, alignDown(queue_size + 31, 32));
  e.space_for_chunks = add_size(e.space_for_chunks, alignDown(error_queue_size + 31, 32));
  e.number_of_keys = add_size(e.number_of_keys, 3);
  segsize = shm_toc_estimate(e);
  // Create the shared memory segment and establish a table of contents.
  seg = dsm_create(shm_toc_estimate(e), 0);
  if (seg === null) {
    return false;
  }
  toc = shm_toc_create(2021433447n, dsm_segment_address(seg), segsize);
  // Set up the header region.
  shared = ParallelApplyWorkerShared.of(shm_toc_allocate(toc, ParallelApplyWorkerShared.$size));
  SpinLockInit(refAt(shared, 0, "i32"));
  shared.xact_state = PARALLEL_TRANS_UNKNOWN;
  pg_atomic_init_u32(shared.pending_stream_count, 0);
  shared.last_commit_end = InvalidXLogRecPtr;
  shared.fileset_state = FS_EMPTY;
  shm_toc_insert(toc, 1n, shared);
  // Set up message queue for the worker.
  mq = shm_mq_create(shm_toc_allocate(toc, queue_size), queue_size);
  shm_toc_insert(toc, 2n, mq);
  shm_mq_set_sender(mq, MyProc);
  // Attach the queue.
  winfo.mq_handle = shm_mq_attach(mq, seg, null);
  // Set up error queue for the worker.
  mq = shm_mq_create(shm_toc_allocate(toc, error_queue_size), error_queue_size);
  shm_toc_insert(toc, 3n, mq);
  shm_mq_set_receiver(mq, MyProc);
  // Attach the queue.
  winfo.error_mq_handle = shm_mq_attach(mq, seg, null);
  // Return results to caller.
  winfo.dsm_seg = seg;
  winfo.shared = shared;
  return true;
}

/**
 * Try to get a parallel apply worker from the pool. If none is available then
 * start a new one.
 */
export function pa_launch_parallel_worker(): ParallelApplyWorkerInfo {
  let oldcontext: MemoryContextData = null;
  let launched: boolean = false;
  let winfo: ParallelApplyWorkerInfo = null;
  let lc: ListCell = null;
  // Try to get an available parallel apply worker from the worker pool.
  for (let lc__state = { l: ParallelApplyWorkerPool, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    winfo = lc.ptr_value;
    if (!winfo.in_use) {
      return winfo;
    }
  }
  // Start a new parallel apply worker.
  //
  // The worker info can be used for the lifetime of the worker process, so
  // create it in a permanent context.
  oldcontext = MemoryContextSwitchTo(ApplyContext);
  winfo = new ParallelApplyWorkerInfo();
  // Setup shared memory.
  if (!pa_setup_dsm(winfo)) {
    MemoryContextSwitchTo(oldcontext);
    pfree(winfo);
    return null;
  }
  launched = logicalrep_worker_launch(WORKERTYPE_PARALLEL_APPLY, MyLogicalRepWorker.dbid, MySubscription.oid, MySubscription.name, MyLogicalRepWorker.userid, InvalidOid, dsm_segment_handle(winfo.dsm_seg), false);
  if (launched) {
    ParallelApplyWorkerPool = lappend(ParallelApplyWorkerPool, winfo);
  } else {
    pa_free_worker_info(winfo);
    winfo = null;
  }
  MemoryContextSwitchTo(oldcontext);
  return winfo;
}

/**
 * Allocate a parallel apply worker that will be used for the specified xid.
 *
 * We first try to get an available worker from the pool, if any and then try
 * to launch a new worker. On successful allocation, remember the worker
 * information in the hash table so that we can get it later for processing the
 * streaming changes.
 */
export function pa_allocate_worker(xid_in: TransactionId): void {
  const xid = scalarBox("u32", xid_in);
  const found = [false];
  let winfo: ParallelApplyWorkerInfo = null;
  let entry: ParallelApplyWorkerEntry = null;
  if (!pa_can_start()) {
    return;
  }
  winfo = pa_launch_parallel_worker();
  if (winfo === null) {
    return;
  }
  // First time through, initialize parallel apply worker state hashtable.
  if (ParallelApplyTxnHash === null) {
    const ctl = new HASHCTL();
    ctl.keysize = 4;
    ctl.entrysize = ParallelApplyWorkerEntry.$size, ctl.$entry = ParallelApplyWorkerEntry;
    ctl.hcxt = ApplyContext;
    ParallelApplyTxnHash = hash_create($("logical replication parallel apply workers hash"), 16n, ctl, HASH_ELEM | HASH_BLOBS | HASH_CONTEXT);
  }
  // Create an entry for the requested transaction.
  entry = hash_search(ParallelApplyTxnHash, typed(xid, "u32"), HASH_ENTER, found);
  if (found[0]) {
    throw elog(21, $c, 505, 'pa_allocate_worker')("hash table corrupted");
  }
  // Update the transaction information in shared memory.
  SpinLockAcquire(refAt(winfo.shared, 0, "i32"));
  winfo.shared.xact_state = PARALLEL_TRANS_UNKNOWN;
  winfo.shared.xid = xid[0];
  SpinLockRelease(refAt(winfo.shared, 0, "i32"));
  winfo.in_use = true;
  winfo.serialize_changes = false;
  entry.winfo = winfo;
}

/** Find the assigned worker for the given transaction, if any. */
export function pa_find_worker(xid_in: TransactionId): ParallelApplyWorkerInfo {
  const xid = scalarBox("u32", xid_in);
  const found = [false];
  let entry: ParallelApplyWorkerEntry = null;
  if (xid[0] === 0) {
    return null;
  }
  if (ParallelApplyTxnHash === null) {
    return null;
  }
  // Return the cached parallel apply worker if valid.
  if (stream_apply_worker) {
    return stream_apply_worker;
  }
  // Find an entry for the requested transaction.
  entry = hash_search(ParallelApplyTxnHash, typed(xid, "u32"), HASH_FIND, found);
  if (found[0]) {
    // The worker must not have exited.
    return entry.winfo;
  }
  return null;
}

/**
 * Makes the worker available for reuse.
 *
 * This removes the parallel apply worker entry from the hash table so that it
 * can't be used. If there are enough workers in the pool, it stops the worker
 * and frees the corresponding info. Otherwise it just marks the worker as
 * available for reuse.
 *
 * For more information about the worker pool, see comments atop this file.
 */
export function pa_free_worker(winfo: ParallelApplyWorkerInfo): void {
  if (hash_search(ParallelApplyTxnHash, refAt(winfo.shared, 4, "u32"), HASH_REMOVE, null) === null) {
    throw elog(21, $c, 567, 'pa_free_worker')("hash table corrupted");
  }
  // Stop the worker if there are enough workers in the pool.
  //
  // XXX Additionally, we also stop the worker if the leader apply worker
  // serialize part of the transaction data due to a send timeout. This is
  // because the message could be partially written to the queue and there
  // is no way to clean the queue other than resending the message until it
  // succeeds. Instead of trying to send the data which anyway would have
  // been serialized and then letting the parallel apply worker deal with
  // the spurious message, we stop the worker.
  if (winfo.serialize_changes || list_length(ParallelApplyWorkerPool) > Math.trunc(max_parallel_apply_workers_per_subscription / 2)) {
    logicalrep_pa_worker_stop(winfo);
    pa_free_worker_info(winfo);
    return;
  }
  winfo.in_use = false;
  winfo.serialize_changes = false;
}

/**
 * Free the parallel apply worker information and unlink the files with
 * serialized changes if any.
 */
export function pa_free_worker_info(winfo: ParallelApplyWorkerInfo): void {
  if (winfo.mq_handle) {
    shm_mq_detach(winfo.mq_handle);
  }
  if (winfo.error_mq_handle) {
    shm_mq_detach(winfo.error_mq_handle);
  }
  // Unlink the files with serialized changes.
  if (winfo.serialize_changes) {
    stream_cleanup_files(MyLogicalRepWorker.subid, winfo.shared.xid);
  }
  if (winfo.dsm_seg) {
    dsm_detach(winfo.dsm_seg);
  }
  // Remove from the worker pool.
  ParallelApplyWorkerPool = list_delete_ptr(ParallelApplyWorkerPool, winfo);
  pfree(winfo);
}

/** Detach the error queue for all parallel apply workers. */
export function pa_detach_all_error_mq(): void {
  let lc: ListCell = null;
  for (let lc__state = { l: ParallelApplyWorkerPool, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const winfo: ParallelApplyWorkerInfo = lc.ptr_value;
    if (winfo.error_mq_handle) {
      shm_mq_detach(winfo.error_mq_handle);
      winfo.error_mq_handle = null;
    }
  }
}

/** Check if there are any pending spooled messages. */
export function pa_has_spooled_message_pending(): boolean {
  let fileset_state: PartialFileSetState = 0;
  fileset_state = pa_get_fileset_state();
  return fileset_state !== FS_EMPTY;
}

/**
 * Replay the spooled messages once the leader apply worker has finished
 * serializing changes to the file.
 *
 * Returns false if there aren't any pending spooled messages, true otherwise.
 */
export function pa_process_spooled_messages_if_required(): boolean {
  let fileset_state: PartialFileSetState = 0;
  fileset_state = pa_get_fileset_state();
  if (fileset_state === FS_EMPTY) {
    return false;
  }
  // If the leader apply worker is busy serializing the partial changes then
  // acquire the stream lock now and wait for the leader worker to finish
  // serializing the changes. Otherwise, the parallel apply worker won't get
  // a chance to receive a STREAM_STOP (and acquire the stream lock) until
  // the leader had serialized all changes which can lead to undetected
  // deadlock.
  //
  // Note that the fileset state can be FS_SERIALIZE_DONE once the leader
  // worker has finished serializing the changes.
  if (fileset_state === FS_SERIALIZE_IN_PROGRESS) {
    pa_lock_stream(MyParallelShared.xid, AccessShareLock);
    pa_unlock_stream(MyParallelShared.xid, AccessShareLock);
    fileset_state = pa_get_fileset_state();
  }
  // We cannot read the file immediately after the leader has serialized all
  // changes to the file because there may still be messages in the memory
  // queue. We will apply all spooled messages the next time we call this
  // function and that will ensure there are no messages left in the memory
  // queue.
  if (fileset_state === FS_SERIALIZE_DONE) {
    pa_set_fileset_state(MyParallelShared, FS_READY);
  } else if (fileset_state === FS_READY) {
    apply_spooled_messages(MyParallelShared.fileset, MyParallelShared.xid, InvalidXLogRecPtr);
    pa_set_fileset_state(MyParallelShared, FS_EMPTY);
  }
  return true;
}

/** Interrupt handler for main loop of parallel apply worker. */
export function ProcessParallelApplyInterrupts(): void {
  CHECK_FOR_INTERRUPTS();
  if (ShutdownRequestPending) {
    ereport(15, $c, 722, 'ProcessParallelApplyInterrupts')?.(errmsg("logical replication parallel apply worker for subscription \"%s\" has finished", MySubscription.name));
    proc_exit(0);
  }
  if (ConfigReloadPending) {
    set_ConfigReloadPending(0);
    ProcessConfigFile(PGC_SIGHUP);
  }
}

/** Parallel apply worker main loop. */
export function LogicalParallelApplyLoop(mqh: shm_mq_handle): void {
  let shmq_res: shm_mq_result = 0;
  const oldcxt: MemoryContextData = CurrentMemoryContext;
  // Init the ApplyMessageContext which we clean up after each replication
  // protocol message.
  set_ApplyMessageContext(AllocSetContextCreateInternal(ApplyContext, $("ApplyMessageContext"), 0, 8192, 8388608));
  const errcallback = new ErrorContextCallback();
  // Push apply error context callback. Fields will be filled while applying
  // a change.
  errcallback.callback = apply_error_callback;
  errcallback.previous = error_context_stack;
  set_error_context_stack(errcallback);
  for (;;) {
    const data = [null] as Arr<any>;
    const len = [0];
    ProcessParallelApplyInterrupts();
    // Ensure we are reading the data into our memory context.
    MemoryContextSwitchTo(ApplyMessageContext);
    shmq_res = shm_mq_receive(mqh, len, data, true);
    if (shmq_res === SHM_MQ_SUCCESS) {
      let c: number = 0;
      if (len[0] === 0) {
        throw elog(21, $c, 778, 'LogicalParallelApplyLoop')("invalid message length");
      }
      const s = new StringInfoData();
      initReadOnlyStringInfo(s, data[0], len[0] | 0);
      // The first byte of messages sent from leader apply worker to
      // parallel apply workers can only be PqReplMsg_WALData.
      c = pq_getmsgbyte(s);
      if (c !== PqReplMsg_WALData) {
        throw elog(21, $c, 788, 'LogicalParallelApplyLoop')("unexpected message \"%c\"", c);
      }
      // Ignore statistics fields that have been updated by the leader
      // apply worker.
      //
      // XXX We can avoid sending the statistics fields from the leader
      // apply worker but for that, it needs to rebuild the entire
      // message by removing these fields which could be more work than
      // simply ignoring these fields in the parallel apply worker.
      s.cursor = s.cursor + SIZE_STATS_MESSAGE | 0;
      apply_dispatch(s);
    } else if (shmq_res === SHM_MQ_WOULD_BLOCK) {
      // Replay the changes from the file, if any.
      if (!pa_process_spooled_messages_if_required()) {
        let rc: number = 0;
        // Wait for more work.
        rc = WaitLatch(MyLatch, WL_LATCH_SET | WL_TIMEOUT | WL_EXIT_ON_PM_DEATH, 1000, WAIT_EVENT_LOGICAL_PARALLEL_APPLY_MAIN);
        if (rc & WL_LATCH_SET) {
          ResetLatch(MyLatch);
        }
        // Force stats reporting to avoid long delays. There can be
        // long idle gaps before the leader assigns the next
        // transaction, and the only opportunity to report stats
        // during such gaps is here.
        if ((rc & WL_TIMEOUT) !== 0 && !IsTransactionState()) {
          pgstat_report_stat(true);
        }
      }
    } else {
      throw ereport(21, $c, 833, 'LogicalParallelApplyLoop')(errcode(325), errmsg("lost connection to the logical replication apply worker"));
    }
    MemoryContextReset(ApplyMessageContext);
    MemoryContextSwitchTo(oldcxt);
  }
  // Pop the error context stack.
  set_error_context_stack(errcallback.previous);
  MemoryContextSwitchTo(oldcxt);
}

/**
 * Make sure the leader apply worker tries to read from our error queue one more
 * time. This guards against the case where we exit uncleanly without sending
 * an ErrorResponse, for example because some code calls proc_exit directly.
 *
 * Also explicitly detach from dsm segment to invoke on_dsm_detach callbacks,
 * if any. See ParallelWorkerShutdown for details.
 */
export function pa_shutdown(code: number, arg: Datum): void {
  SendProcSignal(MyLogicalRepWorker.leader_pid, PROCSIG_PARALLEL_APPLY_MESSAGE, -1);
  dsm_detach(DatumGetPointer(arg));
}

/** Parallel apply worker entry point. */
export function ParallelApplyWorkerMain(main_arg: Datum): void {
  let shared: ParallelApplyWorkerShared = null;
  const handle = scalarBox("u32", 0);
  let seg: dsm_segment = null;
  let toc: shm_toc = null;
  let mq: shm_mq = null;
  let mqh: shm_mq_handle = null;
  let error_mqh: shm_mq_handle = null;
  let originid: ReplOriginId = 0;
  const worker_slot: number = DatumGetInt32(main_arg);
  set_InitializingApplyWorker(true);
  // Setup signal handling.
  //
  // Note: We intentionally used SIGUSR2 to trigger a graceful shutdown
  // initiated by the leader apply worker. This helps to differentiate it
  // from the case where we abort the current transaction and exit on
  // receiving SIGTERM.
  pqsignal_be(SIGHUP, SignalHandlerForConfigReload);
  pqsignal_be(SIGUSR2, SignalHandlerForShutdownRequest);
  BackgroundWorkerUnblockSignals();
  // Attach to the dynamic shared memory segment for the parallel apply, and
  // find its table of contents.
  //
  // Like parallel query, we don't need resource owner by this time. See
  // ParallelWorkerMain.
  handle[0] = peek(MyBgworkerEntry.bgw_extra, "u32");
  seg = dsm_attach(handle[0]);
  if (seg === null) {
    throw ereport(21, $c, 907, 'ParallelApplyWorkerMain')(errcode(325), errmsg("could not map dynamic shared memory segment"));
  }
  toc = shm_toc_attach(2021433447n, dsm_segment_address(seg));
  if (toc === null) {
    throw ereport(21, $c, 913, 'ParallelApplyWorkerMain')(errcode(325), errmsg("invalid magic number in dynamic shared memory segment"));
  }
  // Look up the shared information.
  shared = ParallelApplyWorkerShared.of(shm_toc_lookup(toc, 1n, false));
  MyParallelShared = shared;
  // Attach to the message queue.
  mq = shm_mq.of(shm_toc_lookup(toc, 2n, false));
  shm_mq_set_receiver(mq, MyProc);
  mqh = shm_mq_attach(mq, seg, null);
  // Primary initialization is complete. Now, we can attach to our slot.
  // This is to ensure that the leader apply worker does not write data to
  // the uninitialized memory queue.
  logicalrep_worker_attach(worker_slot);
  // Register the shutdown callback after we are attached to the worker
  // slot. This is to ensure that MyLogicalRepWorker remains valid when this
  // callback is invoked.
  before_shmem_exit(pa_shutdown, seg ?? 0);
  spinOn(MyParallelShared.$m, MyParallelShared.$o);
  MyParallelShared.logicalrep_worker_generation = MyLogicalRepWorker.generation;
  MyParallelShared.logicalrep_worker_slot_no = worker_slot;
  spinOff(MyParallelShared.$m, MyParallelShared.$o);
  // Attach to the error queue.
  mq = shm_mq.of(shm_toc_lookup(toc, 3n, false));
  shm_mq_set_sender(mq, MyProc);
  error_mqh = shm_mq_attach(mq, seg, null);
  pq_redirect_to_shm_mq(seg, error_mqh);
  pq_set_parallel_leader(MyLogicalRepWorker.leader_pid, -1);
  MyLogicalRepWorker.last_send_time = MyLogicalRepWorker.last_recv_time = MyLogicalRepWorker.reply_time = 0n;
  InitializeLogRepWorker();
  set_InitializingApplyWorker(false);
  // Setup replication origin tracking.
  StartTransactionCommand();
  const originname = newBytes(64);
  ReplicationOriginNameForLogicalRep(MySubscription.oid, InvalidOid, originname, 64);
  originid = replorigin_by_name(originname, false);
  // The parallel apply worker doesn't need to monopolize this replication
  // origin which was already acquired by its leader process.
  replorigin_session_setup(originid, MyLogicalRepWorker.leader_pid);
  replorigin_xact_state.origin = originid;
  CommitTransactionCommand();
  // Setup callback for syscache so that we know when something changes in
  // the subscription relation state.
  CacheRegisterSyscacheCallback(SUBSCRIPTIONRELMAP, InvalidateSyncingRelStates, 0);
  set_apply_error_context_origin(originname);
  LogicalParallelApplyLoop(mqh);
  // The parallel apply worker must not get here because the parallel apply
  // worker will only stop when it receives a SIGTERM or SIGUSR2 from the
  // leader, or SIGINT from itself, or when there is an error. None of these
  // cases will allow the code to reach here.
}

/**
 * Handle receipt of an interrupt indicating a parallel apply worker message.
 *
 * Note: this is called within a signal handler! All we can do is set a flag
 * that will cause the next CHECK_FOR_INTERRUPTS() to invoke
 * ProcessParallelApplyMessages().
 */
export function HandleParallelApplyMessageInterrupt(): void {
  set_InterruptPending(1);
  ParallelApplyMessagePending = 1;
  // latch will be set by procsignal_sigusr1_handler
}

/**
 * Process a single protocol message received from a single parallel apply
 * worker.
 */
export function ProcessParallelApplyMessage(msg: StringInfoData): void {
  let msgtype: number = 0;
  msgtype = toInt8(pq_getmsgbyte(msg));
  switch (msgtype) {
    case PqMsg_ErrorResponse:
      {
        const edata = new ErrorData();
        // Parse ErrorResponse.
        pq_parse_errornotice(msg, edata);
        // If desired, add a context line to show that this is a
        // message propagated from a parallel apply worker. Otherwise,
        // it can sometimes be confusing to understand what actually
        // happened.
        if (edata.context) {
          edata.context = psprintf("%s\n%s", edata.context, "logical replication parallel apply worker");
        } else {
          edata.context = pstrdup($("logical replication parallel apply worker"));
        }
        // Context beyond that should use the error context callbacks
        // that were in effect in LogicalRepApplyLoop().
        set_error_context_stack(apply_error_context_stack);
        // The actual error must have been reported by the parallel
        // apply worker.
        throw ereport(21, $c, 1057, 'ProcessParallelApplyMessage')(errcode(325), errmsg("logical replication parallel apply worker exited due to error"), errcontext_msg("%s", edata.context));
      }
    // Don't need to do anything about NoticeResponse and
    // NotificationResponse as the logical replication worker doesn't
    // need to send messages to the client.
    case PqMsg_NoticeResponse:
    case PqMsg_NotificationResponse:
      break;
    default:
      throw elog(21, $c, 1073, 'ProcessParallelApplyMessage')("unrecognized message type received from logical replication parallel apply worker: %c (message length %d bytes)", msgtype, msg.len);
  }
}

/** Handle any queued protocol messages received from parallel apply workers. */
let ProcessParallelApplyMessages$hpam_context: MemoryContextData = null;

export function ProcessParallelApplyMessages(): void {
  let lc: ListCell = null;
  let oldcontext: MemoryContextData = null;
  // This is invoked from ProcessInterrupts(), and since some of the
  // functions it calls contain CHECK_FOR_INTERRUPTS(), there is a potential
  // for recursive calls if more signals are received while this runs. It's
  // unclear that recursive entry would be safe, and it doesn't seem useful
  // even if it is safe, so let's block interrupts until done.
  set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
  // Moreover, CurrentMemoryContext might be pointing almost anywhere. We
  // don't want to risk leaking data into long-lived contexts, so let's do
  // our work here in a private context that we can reset on each use.
  if (ProcessParallelApplyMessages$hpam_context === null) { // first time through?
    ProcessParallelApplyMessages$hpam_context = AllocSetContextCreateInternal(TopMemoryContext, $("ProcessParallelApplyMessages"), 0, 8192, 8388608);
  } else {
    MemoryContextReset(ProcessParallelApplyMessages$hpam_context);
  }
  oldcontext = MemoryContextSwitchTo(ProcessParallelApplyMessages$hpam_context);
  ParallelApplyMessagePending = 0;
  for (let lc__state = { l: ParallelApplyWorkerPool, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    let res: shm_mq_result = 0;
    const nbytes = [0];
    const data = [null] as Arr<any>;
    const winfo: ParallelApplyWorkerInfo = lc.ptr_value;
    // The leader will detach from the error queue and set it to NULL
    // before preparing to stop all parallel apply workers, so we don't
    // need to handle error messages anymore. See
    // logicalrep_worker_detach.
    if (winfo.error_mq_handle === null) {
      continue;
    }
    res = shm_mq_receive(winfo.error_mq_handle, nbytes, data, true);
    if (res === SHM_MQ_WOULD_BLOCK) {
      continue;
    } else if (res === SHM_MQ_SUCCESS) {
      const msg = new StringInfoData();
      initStringInfo(msg);
      appendBinaryStringInfo(msg, data[0], nbytes[0] | 0);
      ProcessParallelApplyMessage(msg);
      pfree(msg.data);
    } else {
      throw ereport(21, $c, 1144, 'ProcessParallelApplyMessages')(errcode(325), errmsg("lost connection to the logical replication parallel apply worker"));
    }
  }
  MemoryContextSwitchTo(oldcontext);
  // Might as well clear the context on our way out
  MemoryContextReset(ProcessParallelApplyMessages$hpam_context);
  set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
}

/**
 * Send the data to the specified parallel apply worker via shared-memory
 * queue.
 *
 * Returns false if the attempt to send data via shared memory times out, true
 * otherwise.
 */
export function pa_send_data(winfo: ParallelApplyWorkerInfo, nbytes: number, data: any): boolean {
  let rc: number = 0;
  let result: shm_mq_result = 0;
  let startTime: TimestampTz = 0n;
  // We don't try to send data to parallel worker for 'immediate' mode. This
  // is primarily used for testing purposes.
  if (debug_logical_replication_streaming === DEBUG_LOGICAL_REP_STREAMING_IMMEDIATE) {
    return false;
  }
  // This timeout is a bit arbitrary but testing revealed that it is sufficient
  // to send the message unless the parallel apply worker is waiting on some
  // lock or there is a serious resource crunch. See the comments atop this file
  // to know why we are using a non-blocking way to send the message.
  for (;;) {
    result = shm_mq_send(winfo.mq_handle, nbytes, data, true, true);
    if (result === SHM_MQ_SUCCESS) {
      return true;
    } else if (result === SHM_MQ_DETACHED) {
      throw ereport(21, $c, 1197, 'pa_send_data')(errcode(325), errmsg("could not send data to shared-memory queue"));
    }
    // Wait before retrying.
    rc = WaitLatch(MyLatch, WL_LATCH_SET | WL_TIMEOUT | WL_EXIT_ON_PM_DEATH, SHM_SEND_RETRY_INTERVAL_MS, WAIT_EVENT_LOGICAL_APPLY_SEND_DATA);
    if (rc & WL_LATCH_SET) {
      ResetLatch(MyLatch);
      CHECK_FOR_INTERRUPTS();
    }
    if (startTime === 0n) {
      startTime = GetCurrentTimestamp();
    } else if (TimestampDifferenceExceeds(startTime, GetCurrentTimestamp(), SHM_SEND_TIMEOUT_MS)) {
      return false;
    }
  }
}

/**
 * Switch to PARTIAL_SERIALIZE mode for the current transaction -- this means
 * that the current data and any subsequent data for this transaction will be
 * serialized to a file. This is done to prevent possible deadlocks with
 * another parallel apply worker (refer to the comments atop this file).
 */
export function pa_switch_to_partial_serialize(winfo: ParallelApplyWorkerInfo, stream_locked: boolean): void {
  ereport(15, $c, 1233, 'pa_switch_to_partial_serialize')?.(errmsg("logical replication apply worker will serialize the remaining changes of remote transaction %u to a file", winfo.shared.xid));
  // The parallel apply worker could be stuck for some reason (say waiting
  // on some lock by other backend), so stop trying to send data directly to
  // it and start serializing data to the file instead.
  winfo.serialize_changes = true;
  // Initialize the stream fileset.
  stream_start_internal(winfo.shared.xid, true);
  // Acquires the stream lock if not already to make sure that the parallel
  // apply worker will wait for the leader to release the stream lock until
  // the end of the transaction.
  if (!stream_locked) {
    pa_lock_stream(winfo.shared.xid, AccessExclusiveLock);
  }
  pa_set_fileset_state(winfo.shared, FS_SERIALIZE_IN_PROGRESS);
}

/**
 * Wait until the parallel apply worker's transaction state has reached or
 * exceeded the given xact_state.
 */
export function pa_wait_for_xact_state(winfo: ParallelApplyWorkerInfo, xact_state: ParallelTransState): void {
  for (;;) {
    // Stop if the transaction state has reached or exceeded the given
    // xact_state.
    if (pa_get_xact_state(winfo.shared) >= xact_state) {
      break;
    }
    // Wait to be signalled.
    WaitLatch(MyLatch, WL_LATCH_SET | WL_TIMEOUT | WL_EXIT_ON_PM_DEATH, 10, WAIT_EVENT_LOGICAL_PARALLEL_APPLY_STATE_CHANGE);
    // Reset the latch so we don't spin.
    ResetLatch(MyLatch);
    // An interrupt may have occurred while we were waiting.
    CHECK_FOR_INTERRUPTS();
  }
}

/** Wait until the parallel apply worker's transaction finishes. */
export function pa_wait_for_xact_finish(winfo: ParallelApplyWorkerInfo): void {
  // Wait until the parallel apply worker set the state to
  // PARALLEL_TRANS_STARTED which means it has acquired the transaction
  // lock. This is to prevent leader apply worker from acquiring the
  // transaction lock earlier than the parallel apply worker.
  pa_wait_for_xact_state(winfo, PARALLEL_TRANS_STARTED);
  // Wait for the transaction lock to be released. This is required to
  // detect deadlock among leader and parallel apply workers. Refer to the
  // comments atop this file.
  pa_lock_transaction(winfo.shared.xid, AccessShareLock);
  pa_unlock_transaction(winfo.shared.xid, AccessShareLock);
  // Check if the state becomes PARALLEL_TRANS_FINISHED in case the parallel
  // apply worker failed while applying changes causing the lock to be
  // released.
  if (pa_get_xact_state(winfo.shared) !== PARALLEL_TRANS_FINISHED) {
    throw ereport(21, $c, 1317, 'pa_wait_for_xact_finish')(errcode(325), errmsg("lost connection to the logical replication parallel apply worker"));
  }
}

/** Set the transaction state for a given parallel apply worker. */
export function pa_set_xact_state(wshared: ParallelApplyWorkerShared, xact_state: ParallelTransState): void {
  spinOn(wshared.$m, wshared.$o);
  wshared.xact_state = xact_state;
  spinOff(wshared.$m, wshared.$o);
}

/** Get the transaction state for a given parallel apply worker. */
export function pa_get_xact_state(wshared: ParallelApplyWorkerShared): ParallelTransState {
  let xact_state: ParallelTransState = 0;
  spinOn(wshared.$m, wshared.$o);
  xact_state = wshared.xact_state;
  spinOff(wshared.$m, wshared.$o);
  return xact_state;
}

/** Cache the parallel apply worker information. */
export function pa_set_stream_apply_worker(winfo: ParallelApplyWorkerInfo): void {
  stream_apply_worker = winfo;
}

/**
 * Form a unique savepoint name for the streaming transaction.
 *
 * Note that different subscriptions for publications on different nodes can
 * receive same remote xid, so we need to use subscription id along with it.
 *
 * Returns the name in the supplied buffer.
 */
export function pa_savepoint_name(suboid: Oid, xid: TransactionId, spname: Ptr, szsp: number): void {
  pg_snprintf(spname, szsp, "pg_sp_%u_%u", suboid, xid);
}

/**
 * Define a savepoint for a subxact in parallel apply worker if needed.
 *
 * The parallel apply worker can figure out if a new subtransaction was
 * started by checking if the new change arrived with a different xid. In that
 * case define a named savepoint, so that we are able to rollback to it
 * if required.
 */
export function pa_start_subtrans(current_xid: TransactionId, top_xid: TransactionId): void {
  if (current_xid !== top_xid && !list_member_xid(subxactlist, current_xid)) {
    let oldctx: MemoryContextData = null;
    const spname = newBytes(64);
    pa_savepoint_name(MySubscription.oid, current_xid, spname, 64);
    elog(14, $c, 1392, 'pa_start_subtrans')?.("defining savepoint %s in logical replication parallel apply worker", spname);
    // We must be in transaction block to define the SAVEPOINT.
    if (!IsTransactionBlock()) {
      if (!IsTransactionState()) {
        StartTransactionCommand();
      }
      BeginTransactionBlock();
      CommitTransactionCommand();
    }
    DefineSavepoint(spname);
    // CommitTransactionCommand is needed to start a subtransaction after
    // issuing a SAVEPOINT inside a transaction block (see
    // StartSubTransaction()).
    CommitTransactionCommand();
    oldctx = MemoryContextSwitchTo(TopTransactionContext);
    subxactlist = lappend_xid(subxactlist, current_xid);
    MemoryContextSwitchTo(oldctx);
  }
}

/** Reset the list that maintains subtransactions. */
export function pa_reset_subtrans(): void {
  // We don't need to free this explicitly as the allocated memory will be
  // freed at the transaction end.
  subxactlist = null;
}

/**
 * Handle STREAM ABORT message when the transaction was applied in a parallel
 * apply worker.
 */
export function pa_stream_abort(abort_data: LogicalRepStreamAbortData): void {
  const xid: TransactionId = abort_data.xid;
  const subxid: TransactionId = abort_data.subxid;
  // Update origin state so we can restart streaming from correct position
  // in case of crash.
  replorigin_xact_state.origin_lsn = abort_data.abort_lsn;
  replorigin_xact_state.origin_timestamp = abort_data.abort_time;
  // If the two XIDs are the same, it's in fact abort of toplevel xact, so
  // just free the subxactlist.
  if (subxid === xid) {
    pa_set_xact_state(MyParallelShared, PARALLEL_TRANS_FINISHED);
    // Release the lock as we might be processing an empty streaming
    // transaction in which case the lock won't be released during
    // transaction rollback.
    //
    // Note that it's ok to release the transaction lock before aborting
    // the transaction because even if the parallel apply worker dies due
    // to crash or some other reason, such a transaction would still be
    // considered aborted.
    pa_unlock_transaction(xid, AccessExclusiveLock);
    AbortCurrentTransaction();
    if (IsTransactionBlock()) {
      EndTransactionBlock(false);
      CommitTransactionCommand();
    }
    pa_reset_subtrans();
    pgstat_report_activity(STATE_IDLE, null);
  } else {
    // OK, so it's a subxact. Rollback to the savepoint.
    let i: number = 0;
    const spname = newBytes(64);
    pa_savepoint_name(MySubscription.oid, subxid, spname, 64);
    elog(14, $c, 1487, 'pa_stream_abort')?.("rolling back to savepoint %s in logical replication parallel apply worker", spname);
    // Search the subxactlist, determine the offset tracked for the
    // subxact, and truncate the list.
    //
    // Note that for an empty sub-transaction we won't find the subxid
    // here.
    for (i = list_length(subxactlist) - 1; i >= 0; i--) {
      const xid_tmp: TransactionId = list_nth_cell(subxactlist, i).xid_value;
      if (xid_tmp === subxid) {
        RollbackToSavepoint(spname);
        CommitTransactionCommand();
        subxactlist = list_truncate(subxactlist, i);
        break;
      }
    }
  }
}

/**
 * Set the fileset state for a particular parallel apply worker. The fileset
 * will be set once the leader worker serialized all changes to the file
 * so that it can be used by parallel apply worker.
 */
export function pa_set_fileset_state(wshared: ParallelApplyWorkerShared, fileset_state: PartialFileSetState): void {
  spinOn(wshared.$m, wshared.$o);
  wshared.fileset_state = fileset_state;
  if (fileset_state === FS_SERIALIZE_DONE) {
    setPlain(wshared.fileset, MyLogicalRepWorker.stream_fileset, 44);
  }
  spinOff(wshared.$m, wshared.$o);
}

/** Get the fileset state for the current parallel apply worker. */
export function pa_get_fileset_state(): PartialFileSetState {
  let fileset_state: PartialFileSetState = 0;
  spinOn(MyParallelShared.$m, MyParallelShared.$o);
  fileset_state = MyParallelShared.fileset_state;
  spinOff(MyParallelShared.$m, MyParallelShared.$o);
  return fileset_state;
}

/**
 * Helper functions to acquire and release a lock for each stream block.
 *
 * Set locktag_field4 to PARALLEL_APPLY_LOCK_STREAM to indicate that it's a
 * stream lock.
 *
 * Refer to the comments atop this file to see how the stream lock is used.
 */
export function pa_lock_stream(xid: TransactionId, lockmode: LOCKMODE): void {
  LockApplyTransactionForSession(MyLogicalRepWorker.subid, xid, PARALLEL_APPLY_LOCK_STREAM, lockmode);
}

export function pa_unlock_stream(xid: TransactionId, lockmode: LOCKMODE): void {
  UnlockApplyTransactionForSession(MyLogicalRepWorker.subid, xid, PARALLEL_APPLY_LOCK_STREAM, lockmode);
}

/**
 * Helper functions to acquire and release a lock for each local transaction
 * apply.
 *
 * Set locktag_field4 to PARALLEL_APPLY_LOCK_XACT to indicate that it's a
 * transaction lock.
 *
 * Note that all the callers must pass a remote transaction ID instead of a
 * local transaction ID as xid. This is because the local transaction ID will
 * only be assigned while applying the first change in the parallel apply but
 * it's possible that the first change in the parallel apply worker is blocked
 * by a concurrently executing transaction in another parallel apply worker. We
 * can only communicate the local transaction id to the leader after applying
 * the first change so it won't be able to wait after sending the xact finish
 * command using this lock.
 *
 * Refer to the comments atop this file to see how the transaction lock is
 * used.
 */
export function pa_lock_transaction(xid: TransactionId, lockmode: LOCKMODE): void {
  LockApplyTransactionForSession(MyLogicalRepWorker.subid, xid, PARALLEL_APPLY_LOCK_XACT, lockmode);
}

export function pa_unlock_transaction(xid: TransactionId, lockmode: LOCKMODE): void {
  UnlockApplyTransactionForSession(MyLogicalRepWorker.subid, xid, PARALLEL_APPLY_LOCK_XACT, lockmode);
}

/**
 * Decrement the number of pending streaming blocks and wait on the stream lock
 * if there is no pending block available.
 */
export function pa_decr_and_wait_stream_block(): void {
  // It is only possible to not have any pending stream chunks when we are
  // applying spooled messages.
  if (pg_atomic_read_u32(MyParallelShared.pending_stream_count) === 0) {
    if (pa_has_spooled_message_pending()) {
      return;
    }
    throw elog(21, $c, 1623, 'pa_decr_and_wait_stream_block')("invalid pending streaming chunk 0");
  }
  if (pg_atomic_sub_fetch_u32(MyParallelShared.pending_stream_count, 1) === 0) {
    pa_lock_stream(MyParallelShared.xid, AccessShareLock);
    pa_unlock_stream(MyParallelShared.xid, AccessShareLock);
  }
}

/** Finish processing the streaming transaction in the leader apply worker. */
export function pa_xact_finish(winfo: ParallelApplyWorkerInfo, remote_lsn: XLogRecPtr): void {
  // Unlock the shared object lock so that parallel apply worker can
  // continue to receive and apply changes.
  pa_unlock_stream(winfo.shared.xid, AccessExclusiveLock);
  // Wait for that worker to finish. This is necessary to maintain commit
  // order which avoids failures due to transaction dependencies and
  // deadlocks.
  pa_wait_for_xact_finish(winfo);
  if (remote_lsn !== 0) {
    store_flush_position(remote_lsn, winfo.shared.last_commit_end);
  }
  pa_free_worker(winfo);
}

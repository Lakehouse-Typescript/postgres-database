// parallel.c
//   Infrastructure for launching parallel workers
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/access/transam/parallel.c
import { _brin_parallel_build_main } from '../brin/brin.ts';
import { AttachSession, DetachSession, GetSessionDsmHandle } from '../common/session.ts';
import { _gin_parallel_build_main } from '../gin/gininsert.ts';
import { _bt_parallel_build_main } from '../nbtree/nbtsort.ts';
import { CommitTransactionCommand, EndParallelWorkerTransaction, EnterParallelMode, EstimateTransactionStateSpace, ExitParallelMode, GetCurrentStatementStartTimestamp, GetCurrentSubTransactionId, GetCurrentTransactionStartTimestamp, SerializeTransactionState, SetParallelStartTimestamps, StartParallelWorkerTransaction, StartTransactionCommand, XactIsoLevel } from './xact.ts';
import { XactLastRecEnd, set_XactLastRecEnd } from './xlog.ts';
import { EstimateReindexStateSpace, RestoreReindexState, SerializeReindexState } from '../../catalog/index.ts';
import { GetTempNamespaceState, SetTempNamespaceState } from '../../catalog/namespace.ts';
import { EstimateUncommittedEnumsSpace, RestoreUncommittedEnums, SerializeUncommittedEnums } from '../../catalog/pg_enum.ts';
import { EstimatePendingSyncsSpace, RestorePendingSyncs, SerializePendingSyncs } from '../../catalog/storage.ts';
import { NotifyMyFrontEnd } from '../../commands/async.ts';
import { parallel_vacuum_main, parallel_vacuum_refresh_cost_params } from '../../commands/vacuumparallel.ts';
import { ParallelQueryMain } from '../../executor/execParallel.ts';
import { hba_authname } from '../../libpq/hba.ts';
import { PqCommMethods } from '../../libpq/pqcomm.ts';
import { pq_endmessage, pq_getmsgbyte, pq_getmsgend, pq_getmsgint, pq_getmsgint64, pq_getmsgrawstring } from '../../libpq/pqformat.ts';
import { pq_parse_errornotice, pq_redirect_to_shm_mq, pq_set_parallel_leader } from '../../libpq/pqmq.ts';
import { debug_parallel_query } from '../../optimizer/plan/planner.ts';
import { BackgroundWorkerInitializeConnectionByOid, BackgroundWorkerUnblockSignals, GetBackgroundWorkerPid, RegisterDynamicBackgroundWorker, TerminateBackgroundWorker, WaitForBackgroundWorkerShutdown } from '../../postmaster/bgworker.ts';
import { MyBgworkerEntry } from '../../postmaster/postmaster.ts';
import { dsm_attach, dsm_create, dsm_detach, dsm_segment_address, dsm_segment_handle } from '../../storage/ipc/dsm.ts';
import { before_shmem_exit } from '../../storage/ipc/ipc.ts';
import { ResetLatch, WaitLatch } from '../../storage/ipc/latch.ts';
import { SendProcSignal } from '../../storage/ipc/procsignal.ts';
import { shm_mq, shm_mq_attach, shm_mq_create, shm_mq_detach, shm_mq_get_queue, shm_mq_get_sender, shm_mq_receive, shm_mq_set_handle, shm_mq_set_receiver, shm_mq_set_sender } from '../../storage/ipc/shm_mq.ts';
import { shm_toc_allocate, shm_toc_attach, shm_toc_create, shm_toc_estimate, shm_toc_insert, shm_toc_lookup } from '../../storage/ipc/shm_toc.ts';
import { AttachSerializableXact, ShareSerializableXact } from '../../storage/lmgr/predicate.ts';
import { BecomeLockGroupLeader, BecomeLockGroupMember, MyProc } from '../../storage/lmgr/proc.ts';
import { pgstat_progress_incr_param } from '../../utils/activity/backend_progress.ts';
import { InvalidateSystemCaches } from '../../utils/cache/inval.ts';
import { EstimateRelationMapSpace, RestoreRelationMap, SerializeRelationMap } from '../../utils/cache/relmapper.ts';
import { ThrowErrorData, errcode, errhint, errmsg, error_context_stack, set_error_context_stack } from '../../utils/error/elog.ts';
import { EstimateLibraryStateSpace, RestoreLibraryState, SerializeLibraryState, load_external_function } from '../../utils/fmgr/dfmgr.ts';
import { CritSectionCount, InterruptHoldoffCount, MyDatabaseId, MyLatch, MyProcNumber, MyProcPid, ParallelLeaderProcNumber, QueryCancelHoldoffCount, set_InterruptHoldoffCount, set_InterruptPending, set_ParallelLeaderProcNumber } from '../../utils/init/globals.ts';
import { EstimateClientConnectionInfoSpace, GetAuthenticatedUserId, GetCurrentRoleId, GetSessionUserId, GetSessionUserIsSuperuser, GetUserIdAndSecContext, InitializeSystemUser, MyBackendType, MyClientConnectionInfo, RestoreClientConnectionInfo, SerializeClientConnectionInfo, SetAuthenticatedUserId, SetCurrentRoleId, SetSessionAuthorization, SetUserIdAndSecContext } from '../../utils/init/miscinit.ts';
import { GetDatabaseEncoding, SetClientEncoding } from '../../utils/mb/mbutils.ts';
import { EstimateGUCStateSpace, RestoreGUCState, SerializeGUCState } from '../../utils/misc/guc.ts';
import { current_role_is_superuser } from '../../utils/misc/guc_tables.ts';
import { MemoryContextReset, TopMemoryContext, TopTransactionContext, add_size, mul_size, pstrdup, set_CurrentMemoryContext } from '../../utils/mmgr/mcxt.ts';
import { EstimateComboCIDStateSpace, RestoreComboCIDState, SerializeComboCIDState } from '../../utils/time/combocid.ts';
import { EstimateSnapshotSpace, GetActiveSnapshot, GetTransactionSnapshot, PopActiveSnapshot, PushActiveSnapshot, RestoreSnapshot, RestoreTransactionSnapshot, SerializeSnapshot } from '../../utils/time/snapmgr.ts';
import { psprintf } from '../../../common/psprintf.ts';
import { appendBinaryStringInfo, initStringInfo } from '../../../common/stringinfo.ts';
import { ParallelContext, ParallelWorkerInfo } from '../../../include/access/parallel.ts';
import { InvalidXLogRecPtr } from '../../../include/access/xlogdefs.ts';
import { dlist_head, dlist_iter } from '../../../include/lib/ilist.ts';
import { dlist_delete, dlist_head_node, dlist_is_empty, dlist_push_head } from '../../../include/lib/ilist.inline.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { PqMsg_ErrorResponse, PqMsg_NoticeResponse, PqMsg_NotificationResponse, PqMsg_Progress, PqMsg_Terminate } from '../../../include/libpq/protocol.ts';
import { B_AUTOVAC_WORKER } from '../../../include/miscadmin.ts';
import { DEBUG_PARALLEL_REGRESS } from '../../../include/optimizer/optimizer.ts';
import { BGWH_POSTMASTER_DIED, BGWH_STARTED, BGWH_STOPPED, BGWORKER_BACKEND_DATABASE_CONNECTION, BGWORKER_BYPASS_ALLOWCONN, BGWORKER_BYPASS_ROLELOGINCHECK, BGWORKER_CLASS_PARALLEL, BGWORKER_SHMEM_ACCESS, BGW_MAXLEN, BGW_NEVER_RESTART, BackgroundWorker, BgWorkerStart_ConsistentState } from '../../../include/postmaster/bgworker.ts';
import { DSM_CREATE_NULL_IF_MAXSEGMENTS } from '../../../include/storage/dsm.ts';
import { DSM_HANDLE_INVALID } from '../../../include/storage/dsm_impl.ts';
import { PGPROC } from '../../../include/storage/proc.ts';
import { PROCSIG_PARALLEL_MESSAGE } from '../../../include/storage/procsignal.ts';
import { SHM_MQ_SUCCESS, SHM_MQ_WOULD_BLOCK } from '../../../include/storage/shm_mq.ts';
import { WL_EXIT_ON_PM_DEATH, WL_LATCH_SET } from '../../../include/storage/waiteventset.ts';
import { ErrorData } from '../../../include/utils/elog.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { WAIT_EVENT_BGWORKER_STARTUP, WAIT_EVENT_PARALLEL_FINISH } from '../../../include/utils/wait_event_types.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, View, alignDown, allocObjs, allocator, arrAt, asView, containerOf, elemAt, fill, getPtr, globalRef, memset, newArray, peek, poke, readU32, refAt, reserve, reserved, samePtr, scalarBox, setPtr, struct, structArray, toInt8, typed } from '../../../runtime/c.ts';
import { DatumGetPointer, DatumGetUInt32, UInt32GetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { strcmp, strcpy, strlen } from '../../../runtime/libc.ts';
import { AllocSetContextCreateInternal, MemoryContextAlloc, pfree } from '../../../runtime/memory.ts';
import { pg_snprintf, pg_sprintf } from '../../../runtime/printf.ts';
import { CHECK_FOR_INTERRUPTS, SpinLockInit, spinOff, spinOn } from '../../../runtime/process.ts';
import type { dsm_segment } from '../../storage/ipc/dsm.ts';
import type { shm_mq_handle } from '../../storage/ipc/shm_mq.ts';
import type { shm_toc } from '../../storage/ipc/shm_toc.ts';
import type { parallel_worker_main_type } from '../../../include/access/parallel.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { SubTransactionId } from '../../../include/c.ts';
import type { TimestampTz } from '../../../include/datatype/timestamp.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { BgwHandleStatus } from '../../../include/postmaster/bgworker.ts';
import type { dsm_handle } from '../../../include/storage/dsm_impl.ts';
import type { ProcNumber } from '../../../include/storage/procnumber.ts';
import type { slock_t } from '../../../include/storage/s_lock.ts';
import type { shm_mq_result } from '../../../include/storage/shm_mq.ts';
import type { ErrorContextCallback } from '../../../include/utils/elog.ts';
import type { SnapshotData } from '../../../include/utils/snapshot.ts';

export const PARALLEL_MAGIC = 1346862204;
export const PARALLEL_KEY_FIXED = 18446744073709486081n;
export const PARALLEL_KEY_LIBRARY = 18446744073709486083n;
export const PARALLEL_KEY_GUC = 18446744073709486084n;
export const PARALLEL_KEY_COMBO_CID = 18446744073709486085n;
export const PARALLEL_KEY_TRANSACTION_SNAPSHOT = 18446744073709486086n;
export const PARALLEL_KEY_ACTIVE_SNAPSHOT = 18446744073709486087n;
export const PARALLEL_KEY_SESSION_DSM = 18446744073709486090n;
export const PARALLEL_KEY_TRANSACTION_STATE = 18446744073709486088n;
export const PARALLEL_KEY_PENDING_SYNCS = 18446744073709486091n;
export const PARALLEL_KEY_REINDEX_STATE = 18446744073709486092n;
export const PARALLEL_KEY_RELMAPPER_STATE = 18446744073709486093n;
export const PARALLEL_KEY_UNCOMMITTEDENUMS = 18446744073709486094n;
export const PARALLEL_KEY_CLIENTCONNINFO = 18446744073709486095n;
export const PARALLEL_ERROR_QUEUE_SIZE = 16384;
export const PARALLEL_KEY_ERROR_QUEUE = 18446744073709486082n;
export const PARALLEL_KEY_ENTRYPOINT = 18446744073709486089n;

/** Fixed-size parallel state. */
export class FixedParallelState extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get database_id(): Oid { return this.$m.getU32(this.$o); }
  set database_id(v: Oid) { this.$m.setU32(this.$o, v); }
  get authenticated_user_id(): Oid { return this.$m.getU32(this.$o + 4); }
  set authenticated_user_id(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  get session_user_id(): Oid { return this.$m.getU32(this.$o + 8); }
  set session_user_id(v: Oid) { this.$m.setU32(this.$o + 8, v); }
  get outer_user_id(): Oid { return this.$m.getU32(this.$o + 12); }
  set outer_user_id(v: Oid) { this.$m.setU32(this.$o + 12, v); }
  get current_user_id(): Oid { return this.$m.getU32(this.$o + 16); }
  set current_user_id(v: Oid) { this.$m.setU32(this.$o + 16, v); }
  get temp_namespace_id(): Oid { return this.$m.getU32(this.$o + 20); }
  set temp_namespace_id(v: Oid) { this.$m.setU32(this.$o + 20, v); }
  get temp_toast_namespace_id(): Oid { return this.$m.getU32(this.$o + 24); }
  set temp_toast_namespace_id(v: Oid) { this.$m.setU32(this.$o + 24, v); }
  get sec_context(): number { return this.$m.getI32(this.$o + 28); }
  set sec_context(v: number) { this.$m.setI32(this.$o + 28, v); }
  get session_user_is_superuser(): boolean { return this.$m.getBool(this.$o + 32); }
  set session_user_is_superuser(v: boolean) { this.$m.setBool(this.$o + 32, v); }
  get role_is_superuser(): boolean { return this.$m.getBool(this.$o + 33); }
  set role_is_superuser(v: boolean) { this.$m.setBool(this.$o + 33, v); }
  get parallel_leader_pgproc(): PGPROC { return getPtr(this.$m, this.$o + 40, PGPROC) as any; }
  set parallel_leader_pgproc(v: PGPROC) { setPtr(this.$m, this.$o + 40, v); }
  get parallel_leader_pid(): number { return this.$m.getI32(this.$o + 48); }
  set parallel_leader_pid(v: number) { this.$m.setI32(this.$o + 48, v); }
  get parallel_leader_proc_number(): ProcNumber { return this.$m.getI32(this.$o + 52); }
  set parallel_leader_proc_number(v: ProcNumber) { this.$m.setI32(this.$o + 52, v); }
  get xact_ts(): TimestampTz { return this.$m.getI64(this.$o + 56); }
  set xact_ts(v: TimestampTz) { this.$m.setI64(this.$o + 56, v); }
  get stmt_ts(): TimestampTz { return this.$m.getI64(this.$o + 64); }
  set stmt_ts(v: TimestampTz) { this.$m.setI64(this.$o + 64, v); }
  get serializable_xact_handle(): any { return getPtr(this.$m, this.$o + 72, null) as any; }
  set serializable_xact_handle(v: any) { setPtr(this.$m, this.$o + 72, v); }
  get mutex(): slock_t { return this.$m.getI32(this.$o + 80); }
  set mutex(v: slock_t) { this.$m.setI32(this.$o + 80, v); }
  get last_xlog_end(): XLogRecPtr { return this.$m.getUn64(this.$o + 88); }
  set last_xlog_end(v: XLogRecPtr) { this.$m.setUn64(this.$o + 88, v); }
  static of(p: any): FixedParallelState { return p === null || p.constructor === FixedParallelState ? p : p.$m !== undefined ? new FixedParallelState(p.$m, p.$o) : asView(FixedParallelState, p); }
  static at(p: Ptr, i: number): FixedParallelState { return new FixedParallelState(p.$m, p.$o + i * 96); }
  static from(p: Ptr, n: number): FixedParallelState { return new FixedParallelState(p.$m, p.$o + n); }
  static alloc(n: number = 96): FixedParallelState { const o = reserve(n); return new FixedParallelState(reserved, o); }
  static palloc(n: number = 96): FixedParallelState { const o = allocator.take(allocator.current(), n); return new FixedParallelState(reserved, o); }
  static $size = 96;
}

/**
 * List of internal parallel worker entry points.  We need this for
 * reasons explained in LookupParallelWorkerFunction(), below.
 */
export class Anon_parallel_c_138 extends Struct {
  fn_name: Ptr = null;
  fn_addr: parallel_worker_main_type = null;
  $copy(s: any): void { this.fn_name = s.fn_name; this.fn_addr = s.fn_addr; }
  $clear(): void { this.fn_name = null; this.fn_addr = null; }
  static at(p: Anon_parallel_c_138, i: number): Anon_parallel_c_138 { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["fn_name", 0, "ptr", 0], ["fn_addr", 8, "ptr", 0]];
}

/** For error reports. */
const $c = 'parallel.c';

// We don't want to waste a lot of memory on an error queue which, most of
// the time, will process only a handful of small messages.  However, it is
// desirable to make it large enough that a typical ErrorResponse can be sent
// without blocking.  That way, a worker that errors out can write the whole
// message into the queue and terminate without waiting for the user backend.
// Magic number for parallel context TOC.
// Magic numbers for per-context parallel state sharing.  Higher-level code
// should use smaller values, leaving these very large ones for use by this
// module.
// Fixed-size parallel state.
// Fixed-size state that workers must restore.
// Mutex protects remaining fields.
// Maximum XactLastRecEnd of any worker.
// Our parallel worker number.  We initialize this to -1, meaning that we are
// not a parallel worker.  In parallel workers, it will be set to a value >= 0
// and < the number of workers before any user code is invoked; each parallel
// worker will get a different parallel worker number.
export let ParallelWorkerNumber: number = -1;
export function set_ParallelWorkerNumber(v: number): number { return (ParallelWorkerNumber = v); }

// Is there a parallel message pending which we need to receive?
export let ParallelMessagePending: number = 0;
export function set_ParallelMessagePending(v: number): number { return (ParallelMessagePending = v); }

// Are we initializing a parallel worker?
export let InitializingParallelWorker: boolean = false;
export function set_InitializingParallelWorker(v: boolean): boolean { return (InitializingParallelWorker = v); }

// Pointer to our fixed parallel state.
export let MyFixedParallelState: FixedParallelState = null;
export function set_MyFixedParallelState(v: FixedParallelState): FixedParallelState { return (MyFixedParallelState = v); }

// List of active parallel contexts.
export const pcxt_list: dlist_head = new dlist_head();
fill(pcxt_list, { prev: pcxt_list, next: pcxt_list });

// Backend-local copy of data from FixedParallelState.
export let ParallelLeaderPid: number = 0;
export function set_ParallelLeaderPid(v: number): number { return (ParallelLeaderPid = v); }

// List of internal parallel worker entry points.  We need this for
// reasons explained in LookupParallelWorkerFunction(), below.
export const InternalParallelWorkers: Anon_parallel_c_138[] = structArray(Anon_parallel_c_138, 5, [{ fn_name: $("ParallelQueryMain"), fn_addr: ParallelQueryMain }, { fn_name: $("_bt_parallel_build_main"), fn_addr: _bt_parallel_build_main }, { fn_name: $("_brin_parallel_build_main"), fn_addr: _brin_parallel_build_main }, { fn_name: $("_gin_parallel_build_main"), fn_addr: _gin_parallel_build_main }, { fn_name: $("parallel_vacuum_main"), fn_addr: parallel_vacuum_main }]);

// Private functions.

/**
 * Establish a new parallel context.  This should be done after entering
 * parallel mode, and (unless there is an error) the context should be
 * destroyed before exiting the current subtransaction.
 */
export function CreateParallelContext(library_name: Ptr, function_name: Ptr, nworkers: number): ParallelContext {
  let oldcontext: MemoryContextData = null;
  let pcxt: ParallelContext = null;
  // It is unsafe to create a parallel context if not in parallel mode.
  // Number of workers should be non-negative.
  // We might be running in a short-lived memory context.
  oldcontext = MemoryContextSwitchTo(TopTransactionContext);
  // Initialize a new ParallelContext.
  pcxt = new ParallelContext();
  pcxt.subid = GetCurrentSubTransactionId();
  pcxt.nworkers = nworkers;
  pcxt.nworkers_to_launch = nworkers;
  pcxt.library_name = pstrdup(library_name);
  pcxt.function_name = pstrdup(function_name);
  pcxt.error_context_stack = error_context_stack;
  pcxt.estimator.space_for_chunks = 0, pcxt.estimator.number_of_keys = 0;
  dlist_push_head(pcxt_list, pcxt.node);
  // Restore previous memory context.
  MemoryContextSwitchTo(oldcontext);
  return pcxt;
}

/**
 * Establish the dynamic shared memory segment for a parallel context and
 * copy state and other bookkeeping information that will be needed by
 * parallel workers into it.
 */
export function InitializeParallelDSM(pcxt: ParallelContext): void {
  let oldcontext: MemoryContextData = null;
  let library_len: number = 0;
  let guc_len: number = 0;
  let combocidlen: number = 0;
  let tsnaplen: number = 0;
  let asnaplen: number = 0;
  let tstatelen: number = 0;
  let pendingsyncslen: number = 0;
  let reindexlen: number = 0;
  let relmapperlen: number = 0;
  let uncommittedenumslen: number = 0;
  let clientconninfolen: number = 0;
  let segsize: number = 0;
  let i: number = 0;
  let fps: FixedParallelState = null;
  let session_dsm_handle: dsm_handle = DSM_HANDLE_INVALID;
  const transaction_snapshot: SnapshotData = GetTransactionSnapshot();
  const active_snapshot: SnapshotData = GetActiveSnapshot();
  // We might be running in a very short-lived memory context.
  oldcontext = MemoryContextSwitchTo(TopTransactionContext);
  // Allow space to store the fixed-size parallel state.
  pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, 96);
  pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 1);
  // If we manage to reach here while non-interruptible, it's unsafe to
  // launch any workers: we would fail to process interrupts sent by them.
  // We can deal with that edge case by pretending no workers were
  // requested.
  if (!(InterruptHoldoffCount === 0 && CritSectionCount === 0 && QueryCancelHoldoffCount === 0)) {
    pcxt.nworkers = 0;
  }
  // Normally, the user will have requested at least one worker process, but
  // if by chance they have not, we can skip a bunch of things here.
  if (pcxt.nworkers > 0) {
    // Get (or create) the per-session DSM segment's handle.
    session_dsm_handle = GetSessionDsmHandle();
    // If we weren't able to create a per-session DSM segment, then we can
    // continue but we can't safely launch any workers because their
    // record typmods would be incompatible so they couldn't exchange
    // tuples.
    if (session_dsm_handle === DSM_HANDLE_INVALID) {
      pcxt.nworkers = 0;
    }
  }
  if (pcxt.nworkers > 0) {
    // Estimate space for various kinds of state sharing.
    library_len = EstimateLibraryStateSpace();
    pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(library_len + 31, 32));
    guc_len = EstimateGUCStateSpace();
    pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(guc_len + 31, 32));
    combocidlen = EstimateComboCIDStateSpace();
    pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(combocidlen + 31, 32));
    if (XactIsoLevel >= 2) {
      tsnaplen = EstimateSnapshotSpace(transaction_snapshot);
      pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(tsnaplen + 31, 32));
    }
    asnaplen = EstimateSnapshotSpace(active_snapshot);
    pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(asnaplen + 31, 32));
    tstatelen = EstimateTransactionStateSpace();
    pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(tstatelen + 31, 32));
    pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, 32);
    pendingsyncslen = EstimatePendingSyncsSpace();
    pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(pendingsyncslen + 31, 32));
    reindexlen = EstimateReindexStateSpace();
    pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(reindexlen + 31, 32));
    relmapperlen = EstimateRelationMapSpace();
    pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(relmapperlen + 31, 32));
    uncommittedenumslen = EstimateUncommittedEnumsSpace();
    pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(uncommittedenumslen + 31, 32));
    clientconninfolen = EstimateClientConnectionInfoSpace();
    pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(clientconninfolen + 31, 32));
    // If you add more chunks here, you probably need to add keys.
    pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 12);
    // Estimate space need for error queues.
    pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(mul_size(16384, pcxt.nworkers) + 31, 32));
    pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 1);
    // Estimate how much we'll need for the entrypoint info.
    pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(strlen(pcxt.library_name) + strlen(pcxt.function_name) + 2 + 31, 32));
    pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 1);
  }
  // Create DSM and initialize with new table of contents.  But if the user
  // didn't request any workers, then don't bother creating a dynamic shared
  // memory segment; instead, just use backend-private memory.
  //
  // Also, if we can't create a dynamic shared memory segment because the
  // maximum number of segments have already been created, then fall back to
  // backend-private memory, and plan not to use any workers.  We hope this
  // won't happen very often, but it's better to abandon the use of
  // parallelism than to fail outright.
  segsize = shm_toc_estimate(pcxt.estimator);
  if (pcxt.nworkers > 0) {
    pcxt.seg = dsm_create(segsize, DSM_CREATE_NULL_IF_MAXSEGMENTS);
  }
  if (pcxt.seg !== null) {
    pcxt.toc = shm_toc_create(1346862204n, dsm_segment_address(pcxt.seg), segsize);
  } else {
    pcxt.nworkers = 0;
    pcxt.private_memory = MemoryContextAlloc(TopMemoryContext, segsize);
    pcxt.toc = shm_toc_create(1346862204n, pcxt.private_memory, segsize);
  }
  // Initialize fixed-size state in shared memory.
  fps = FixedParallelState.of(shm_toc_allocate(pcxt.toc, FixedParallelState.$size));
  fps.database_id = MyDatabaseId;
  fps.authenticated_user_id = GetAuthenticatedUserId();
  fps.session_user_id = GetSessionUserId();
  fps.outer_user_id = GetCurrentRoleId();
  GetUserIdAndSecContext(refAt(fps, 16, "u32"), refAt(fps, 28, "i32"));
  fps.session_user_is_superuser = GetSessionUserIsSuperuser();
  fps.role_is_superuser = current_role_is_superuser;
  GetTempNamespaceState(refAt(fps, 20, "u32"), refAt(fps, 24, "u32"));
  fps.parallel_leader_pgproc = MyProc;
  fps.parallel_leader_pid = MyProcPid;
  fps.parallel_leader_proc_number = MyProcNumber;
  fps.xact_ts = GetCurrentTransactionStartTimestamp();
  fps.stmt_ts = GetCurrentStatementStartTimestamp();
  fps.serializable_xact_handle = ShareSerializableXact();
  SpinLockInit(refAt(fps, 80, "i32"));
  fps.last_xlog_end = InvalidXLogRecPtr;
  shm_toc_insert(pcxt.toc, PARALLEL_KEY_FIXED, fps);
  // We can skip the rest of this if we're not budgeting for any workers.
  if (pcxt.nworkers > 0) {
    let libraryspace: Ptr = null;
    let gucspace: Ptr = null;
    let combocidspace: Ptr = null;
    let tsnapspace: Ptr = null;
    let asnapspace: Ptr = null;
    let tstatespace: Ptr = null;
    let pendingsyncsspace: Ptr = null;
    let reindexspace: Ptr = null;
    let relmapperspace: Ptr = null;
    let error_queue_space: Ptr = null;
    let session_dsm_handle_space: Ptr = null;
    let entrypointstate: Ptr = null;
    let uncommittedenumsspace: Ptr = null;
    let clientconninfospace: Ptr = null;
    let lnamelen: number = 0;
    // Serialize shared libraries we have loaded.
    libraryspace = shm_toc_allocate(pcxt.toc, library_len);
    SerializeLibraryState(library_len, libraryspace);
    shm_toc_insert(pcxt.toc, PARALLEL_KEY_LIBRARY, libraryspace);
    // Serialize GUC settings.
    gucspace = shm_toc_allocate(pcxt.toc, guc_len);
    SerializeGUCState(guc_len, gucspace);
    shm_toc_insert(pcxt.toc, PARALLEL_KEY_GUC, gucspace);
    // Serialize combo CID state.
    combocidspace = shm_toc_allocate(pcxt.toc, combocidlen);
    SerializeComboCIDState(combocidlen, combocidspace);
    shm_toc_insert(pcxt.toc, PARALLEL_KEY_COMBO_CID, combocidspace);
    // Serialize the transaction snapshot if the transaction isolation
    // level uses a transaction snapshot.
    if (XactIsoLevel >= 2) {
      tsnapspace = shm_toc_allocate(pcxt.toc, tsnaplen);
      SerializeSnapshot(transaction_snapshot, tsnapspace);
      shm_toc_insert(pcxt.toc, PARALLEL_KEY_TRANSACTION_SNAPSHOT, tsnapspace);
    }
    // Serialize the active snapshot.
    asnapspace = shm_toc_allocate(pcxt.toc, asnaplen);
    SerializeSnapshot(active_snapshot, asnapspace);
    shm_toc_insert(pcxt.toc, PARALLEL_KEY_ACTIVE_SNAPSHOT, asnapspace);
    // Provide the handle for per-session segment.
    session_dsm_handle_space = shm_toc_allocate(pcxt.toc, 4);
    arrAt(session_dsm_handle_space, "u32")[0] = session_dsm_handle;
    shm_toc_insert(pcxt.toc, PARALLEL_KEY_SESSION_DSM, session_dsm_handle_space);
    // Serialize transaction state.
    tstatespace = shm_toc_allocate(pcxt.toc, tstatelen);
    SerializeTransactionState(tstatelen, tstatespace);
    shm_toc_insert(pcxt.toc, PARALLEL_KEY_TRANSACTION_STATE, tstatespace);
    // Serialize pending syncs.
    pendingsyncsspace = shm_toc_allocate(pcxt.toc, pendingsyncslen);
    SerializePendingSyncs(pendingsyncslen, pendingsyncsspace);
    shm_toc_insert(pcxt.toc, PARALLEL_KEY_PENDING_SYNCS, pendingsyncsspace);
    // Serialize reindex state.
    reindexspace = shm_toc_allocate(pcxt.toc, reindexlen);
    SerializeReindexState(reindexlen, reindexspace);
    shm_toc_insert(pcxt.toc, PARALLEL_KEY_REINDEX_STATE, reindexspace);
    // Serialize relmapper state.
    relmapperspace = shm_toc_allocate(pcxt.toc, relmapperlen);
    SerializeRelationMap(relmapperlen, relmapperspace);
    shm_toc_insert(pcxt.toc, PARALLEL_KEY_RELMAPPER_STATE, relmapperspace);
    // Serialize uncommitted enum state.
    uncommittedenumsspace = shm_toc_allocate(pcxt.toc, uncommittedenumslen);
    SerializeUncommittedEnums(uncommittedenumsspace, uncommittedenumslen);
    shm_toc_insert(pcxt.toc, PARALLEL_KEY_UNCOMMITTEDENUMS, uncommittedenumsspace);
    // Serialize our ClientConnectionInfo.
    clientconninfospace = shm_toc_allocate(pcxt.toc, clientconninfolen);
    SerializeClientConnectionInfo(clientconninfolen, clientconninfospace);
    shm_toc_insert(pcxt.toc, PARALLEL_KEY_CLIENTCONNINFO, clientconninfospace);
    // Allocate space for worker information.
    pcxt.worker = allocObjs(ParallelWorkerInfo, pcxt.nworkers);
    // Establish error queues in dynamic shared memory.
    //
    // These queues should be used only for transmitting ErrorResponse,
    // NoticeResponse, and NotifyResponse protocol messages.  Tuple data
    // should be transmitted via separate (possibly larger?) queues.
    error_queue_space = shm_toc_allocate(pcxt.toc, mul_size(PARALLEL_ERROR_QUEUE_SIZE, pcxt.nworkers));
    for (i = 0; i < pcxt.nworkers; ++i) {
      let start: Ptr = null;
      let mq: shm_mq = null;
      start = error_queue_space.$add(i * PARALLEL_ERROR_QUEUE_SIZE);
      mq = shm_mq_create(start, PARALLEL_ERROR_QUEUE_SIZE);
      shm_mq_set_receiver(mq, MyProc);
      ParallelWorkerInfo.at(pcxt.worker, i).error_mqh = shm_mq_attach(mq, pcxt.seg, null);
    }
    shm_toc_insert(pcxt.toc, PARALLEL_KEY_ERROR_QUEUE, error_queue_space);
    // Serialize entrypoint information.  It's unsafe to pass function
    // pointers across processes, as the function pointer may be different
    // in each process in EXEC_BACKEND builds, so we always pass library
    // and function name.  (We use library name "postgres" for functions
    // in the core backend.)
    lnamelen = strlen(pcxt.library_name);
    entrypointstate = shm_toc_allocate(pcxt.toc, lnamelen + strlen(pcxt.function_name) + 2);
    strcpy(entrypointstate, pcxt.library_name);
    strcpy(entrypointstate.$add(lnamelen + 1), pcxt.function_name);
    shm_toc_insert(pcxt.toc, PARALLEL_KEY_ENTRYPOINT, entrypointstate);
  }
  // Update nworkers_to_launch, in case we changed nworkers above.
  pcxt.nworkers_to_launch = pcxt.nworkers;
  // Restore previous memory context.
  MemoryContextSwitchTo(oldcontext);
}

/**
 * Reinitialize the dynamic shared memory segment for a parallel context such
 * that we could launch workers for it again.
 */
export function ReinitializeParallelDSM(pcxt: ParallelContext): void {
  let oldcontext: MemoryContextData = null;
  let fps: FixedParallelState = null;
  // We might be running in a very short-lived memory context.
  oldcontext = MemoryContextSwitchTo(TopTransactionContext);
  // Wait for any old workers to exit.
  if (pcxt.nworkers_launched > 0) {
    WaitForParallelWorkersToFinish(pcxt);
    WaitForParallelWorkersToExit(pcxt);
    pcxt.nworkers_launched = 0;
    if (pcxt.known_attached_workers) {
      pfree(typed(pcxt.known_attached_workers, "bool"));
      pcxt.known_attached_workers = null;
      pcxt.nknown_attached_workers = 0;
    }
  }
  // Reset a few bits of fixed parallel state to a clean state.
  fps = FixedParallelState.of(shm_toc_lookup(pcxt.toc, PARALLEL_KEY_FIXED, false));
  fps.last_xlog_end = InvalidXLogRecPtr;
  // Recreate error queues (if they exist).
  if (pcxt.nworkers > 0) {
    let error_queue_space: Ptr = null;
    let i: number = 0;
    error_queue_space = shm_toc_lookup(pcxt.toc, PARALLEL_KEY_ERROR_QUEUE, false);
    for (i = 0; i < pcxt.nworkers; ++i) {
      let start: Ptr = null;
      let mq: shm_mq = null;
      start = error_queue_space.$add(i * PARALLEL_ERROR_QUEUE_SIZE);
      mq = shm_mq_create(start, PARALLEL_ERROR_QUEUE_SIZE);
      shm_mq_set_receiver(mq, MyProc);
      ParallelWorkerInfo.at(pcxt.worker, i).error_mqh = shm_mq_attach(mq, pcxt.seg, null);
    }
  }
  // Restore previous memory context.
  MemoryContextSwitchTo(oldcontext);
}

/**
 * Reinitialize parallel workers for a parallel context such that we could
 * launch a different number of workers.  This is required for cases where
 * we need to reuse the same DSM segment, but the number of workers can
 * vary from run-to-run.
 */
export function ReinitializeParallelWorkers(pcxt: ParallelContext, nworkers_to_launch: number): void {
  // The number of workers that need to be launched must be less than the
  // number of workers with which the parallel context is initialized.  But
  // the caller might not know that InitializeParallelDSM reduced nworkers,
  // so just silently trim the request.
  pcxt.nworkers_to_launch = pcxt.nworkers < nworkers_to_launch ? pcxt.nworkers : nworkers_to_launch;
}

/** Launch parallel workers. */
export function LaunchParallelWorkers(pcxt: ParallelContext): void {
  let oldcontext: MemoryContextData = null;
  const i = scalarBox("i32", 0);
  let any_registrations_failed: boolean = false;
  // Skip this if we have no workers.
  if (pcxt.nworkers === 0 || pcxt.nworkers_to_launch === 0) {
    return;
  }
  // We need to be a lock group leader.
  BecomeLockGroupLeader();
  // If we do have workers, we'd better have a DSM segment.
  // We might be running in a short-lived memory context.
  oldcontext = MemoryContextSwitchTo(TopTransactionContext);
  const worker = BackgroundWorker.alloc();
  // Configure a worker.
  memset(worker, 0, BackgroundWorker.$size);
  pg_snprintf(worker.bgw_name, BGW_MAXLEN, "parallel worker for PID %d", MyProcPid);
  pg_snprintf(worker.bgw_type, BGW_MAXLEN, "parallel worker");
  worker.bgw_flags = BGWORKER_SHMEM_ACCESS | BGWORKER_BACKEND_DATABASE_CONNECTION | BGWORKER_CLASS_PARALLEL;
  worker.bgw_start_time = BgWorkerStart_ConsistentState;
  worker.bgw_restart_time = BGW_NEVER_RESTART;
  pg_sprintf(worker.bgw_library_name, "postgres");
  pg_sprintf(worker.bgw_function_name, "ParallelWorkerMain");
  worker.bgw_main_arg = UInt32GetDatum(dsm_segment_handle(pcxt.seg));
  worker.bgw_notify_pid = MyProcPid;
  // Start workers.
  //
  // The caller must be able to tolerate ending up with fewer workers than
  // expected, so there is no need to throw an error here if registration
  // fails.  It wouldn't help much anyway, because registering the worker in
  // no way guarantees that it will start up and initialize successfully.
  for (i[0] = 0; i[0] < pcxt.nworkers_to_launch; ++i[0]) {
    poke(worker.bgw_extra, "i32", i[0]);
    if (!any_registrations_failed && RegisterDynamicBackgroundWorker(worker, ParallelWorkerInfo.at(pcxt.worker, i[0]).bgwhandle$)) {
      shm_mq_set_handle(ParallelWorkerInfo.at(pcxt.worker, i[0]).error_mqh, ParallelWorkerInfo.at(pcxt.worker, i[0]).bgwhandle);
      pcxt.nworkers_launched++;
    } else {
      // If we weren't able to register the worker, then we've bumped up
      // against the max_worker_processes limit, and future
      // registrations will probably fail too, so arrange to skip them.
      // But we still have to execute this code for the remaining slots
      // to make sure that we forget about the error queues we budgeted
      // for those workers.  Otherwise, we'll wait for them to start,
      // but they never will.
      any_registrations_failed = true;
      ParallelWorkerInfo.at(pcxt.worker, i[0]).bgwhandle = null;
      shm_mq_detach(ParallelWorkerInfo.at(pcxt.worker, i[0]).error_mqh);
      ParallelWorkerInfo.at(pcxt.worker, i[0]).error_mqh = null;
    }
  }
  // Now that nworkers_launched has taken its final value, we can initialize
  // known_attached_workers.
  if (pcxt.nworkers_launched > 0) {
    pcxt.known_attached_workers = newArray(pcxt.nworkers_launched, false);
    pcxt.nknown_attached_workers = 0;
  }
  // Restore previous memory context.
  MemoryContextSwitchTo(oldcontext);
}

/**
 * Wait for all workers to attach to their error queues, and throw an error if
 * any worker fails to do this.
 *
 * Callers can assume that if this function returns successfully, then the
 * number of workers given by pcxt->nworkers_launched have initialized and
 * attached to their error queues.  Whether or not these workers are guaranteed
 * to still be running depends on what code the caller asked them to run;
 * this function does not guarantee that they have not exited.  However, it
 * does guarantee that any workers which exited must have done so cleanly and
 * after successfully performing the work with which they were tasked.
 *
 * If this function is not called, then some of the workers that were launched
 * may not have been started due to a fork() failure, or may have exited during
 * early startup prior to attaching to the error queue, so nworkers_launched
 * cannot be viewed as completely reliable.  It will never be less than the
 * number of workers which actually started, but it might be more.  Any workers
 * that failed to start will still be discovered by
 * WaitForParallelWorkersToFinish and an error will be thrown at that time,
 * provided that function is eventually reached.
 *
 * In general, the leader process should do as much work as possible before
 * calling this function.  fork() failures and other early-startup failures
 * are very uncommon, and having the leader sit idle when it could be doing
 * useful work is undesirable.  However, if the leader needs to wait for
 * all of its workers or for a specific worker, it may want to call this
 * function before doing so.  If not, it must make some other provision for
 * the failure-to-start case, lest it wait forever.  On the other hand, a
 * leader which never waits for a worker that might not be started yet, or
 * at least never does so prior to WaitForParallelWorkersToFinish(), need not
 * call this function at all.
 */
export function WaitForParallelWorkersToAttach(pcxt: ParallelContext): void {
  let i: number = 0;
  // Skip this if we have no launched workers.
  if (pcxt.nworkers_launched === 0) {
    return;
  }
  for (;;) {
    // This will process any parallel messages that are pending and it may
    // also throw an error propagated from a worker.
    CHECK_FOR_INTERRUPTS();
    for (i = 0; i < pcxt.nworkers_launched; ++i) {
      let status: BgwHandleStatus = 0;
      let mq: shm_mq = null;
      let rc: number = 0;
      const pid = [0];
      if (pcxt.known_attached_workers[i]) {
        continue;
      }
      // If error_mqh is NULL, then the worker has already exited
      // cleanly.
      if (ParallelWorkerInfo.at(pcxt.worker, i).error_mqh === null) {
        pcxt.known_attached_workers[i] = true;
        ++pcxt.nknown_attached_workers;
        continue;
      }
      status = GetBackgroundWorkerPid(ParallelWorkerInfo.at(pcxt.worker, i).bgwhandle, pid);
      if (status === BGWH_STARTED) {
        // Has the worker attached to the error queue?
        mq = shm_mq_get_queue(ParallelWorkerInfo.at(pcxt.worker, i).error_mqh);
        if (shm_mq_get_sender(mq) !== null) {
          // Yes, so it is known to be attached.
          pcxt.known_attached_workers[i] = true;
          ++pcxt.nknown_attached_workers;
        }
      } else if (status === BGWH_STOPPED) {
        // If the worker stopped without attaching to the error queue,
        // throw an error.
        mq = shm_mq_get_queue(ParallelWorkerInfo.at(pcxt.worker, i).error_mqh);
        if (shm_mq_get_sender(mq) === null) {
          throw ereport(21, $c, 759, 'WaitForParallelWorkersToAttach')(errcode(325), errmsg("parallel worker failed to initialize"), errhint("More details may be available in the server log."));
        }
        pcxt.known_attached_workers[i] = true;
        ++pcxt.nknown_attached_workers;
      } else {
        // Worker not yet started, so we must wait.  The postmaster
        // will notify us if the worker's state changes.  Our latch
        // might also get set for some other reason, but if so we'll
        // just end up waiting for the same worker again.
        rc = WaitLatch(MyLatch, WL_LATCH_SET | WL_EXIT_ON_PM_DEATH, -1, WAIT_EVENT_BGWORKER_STARTUP);
        if (rc & WL_LATCH_SET) {
          ResetLatch(MyLatch);
        }
      }
    }
    // If all workers are known to have started, we're done.
    if (pcxt.nknown_attached_workers >= pcxt.nworkers_launched) {
      break;
    }
  }
}

/**
 * Wait for all workers to finish computing.
 *
 * Even if the parallel operation seems to have completed successfully, it's
 * important to call this function afterwards.  We must not miss any errors
 * the workers may have thrown during the parallel operation, or any that they
 * may yet throw while shutting down.
 *
 * Also, we want to update our notion of XactLastRecEnd based on worker
 * feedback.
 */
export function WaitForParallelWorkersToFinish(pcxt: ParallelContext): void {
  for (;;) {
    let anyone_alive: boolean = false;
    let nfinished: number = 0;
    let i: number = 0;
    // This will process any parallel messages that are pending, which may
    // change the outcome of the loop that follows.  It may also throw an
    // error propagated from a worker.
    CHECK_FOR_INTERRUPTS();
    // An autovacuum worker running a parallel vacuum (leader) propagates
    // changes to the cost-based delay parameters to its parallel workers
    // at its own cost delay points, which it no longer reaches while
    // waiting here. Do it here instead, on every wakeup, so that a config
    // reload or a change in the number of autovacuum workers sharing the
    // cost limit reaches the parallel workers before they finish.
    if (MyBackendType === B_AUTOVAC_WORKER) {
      parallel_vacuum_refresh_cost_params();
    }
    for (i = 0; i < pcxt.nworkers_launched; ++i) {
      // If error_mqh is NULL, then the worker has already exited
      // cleanly.  If we have received a message through error_mqh from
      // the worker, we know it started up cleanly, and therefore we're
      // certain to be notified when it exits.
      if (ParallelWorkerInfo.at(pcxt.worker, i).error_mqh === null) {
        ++nfinished;
      } else if (pcxt.known_attached_workers[i]) {
        anyone_alive = true;
        break;
      }
    }
    if (!anyone_alive) {
      // If all workers are known to have finished, we're done.
      if (nfinished >= pcxt.nworkers_launched) {
        break;
      }
      // We didn't detect any living workers, but not all workers are
      // known to have exited cleanly.  Either not all workers have
      // launched yet, or maybe some of them failed to start or
      // terminated abnormally.
      for (i = 0; i < pcxt.nworkers_launched; ++i) {
        const pid = [0];
        let mq: shm_mq = null;
        // If the worker is BGWH_NOT_YET_STARTED or BGWH_STARTED, we
        // should just keep waiting.  If it is BGWH_STOPPED, then
        // further investigation is needed.
        if (ParallelWorkerInfo.at(pcxt.worker, i).error_mqh === null || ParallelWorkerInfo.at(pcxt.worker, i).bgwhandle === null || GetBackgroundWorkerPid(ParallelWorkerInfo.at(pcxt.worker, i).bgwhandle, pid) !== BGWH_STOPPED) {
          continue;
        }
        // Check whether the worker ended up stopped without ever
        // attaching to the error queue.  If so, the postmaster was
        // unable to fork the worker or it exited without initializing
        // properly.  We must throw an error, since the caller may
        // have been expecting the worker to do some work before
        // exiting.
        mq = shm_mq_get_queue(ParallelWorkerInfo.at(pcxt.worker, i).error_mqh);
        if (shm_mq_get_sender(mq) === null) {
          throw ereport(21, $c, 889, 'WaitForParallelWorkersToFinish')(errcode(325), errmsg("parallel worker failed to initialize"), errhint("More details may be available in the server log."));
        }
        // The worker is stopped, but is attached to the error queue.
        // Unless there's a bug somewhere, this will only happen when
        // the worker writes messages and terminates after the
        // CHECK_FOR_INTERRUPTS() near the top of this function and
        // before the call to GetBackgroundWorkerPid().  In that case,
        // our latch should have been set as well and the right things
        // will happen on the next pass through the loop.
      }
    }
    WaitLatch(MyLatch, WL_LATCH_SET | WL_EXIT_ON_PM_DEATH, -1, WAIT_EVENT_PARALLEL_FINISH);
    ResetLatch(MyLatch);
  }
  if (pcxt.toc !== null) {
    let fps: FixedParallelState = null;
    fps = FixedParallelState.of(shm_toc_lookup(pcxt.toc, PARALLEL_KEY_FIXED, false));
    if (fps.last_xlog_end > XactLastRecEnd) {
      set_XactLastRecEnd(fps.last_xlog_end);
    }
  }
}

/**
 * Wait for all workers to exit.
 *
 * This function ensures that workers have been completely shutdown.  The
 * difference between WaitForParallelWorkersToFinish and this function is
 * that the former just ensures that last message sent by a worker backend is
 * received by the leader backend whereas this ensures the complete shutdown.
 */
export function WaitForParallelWorkersToExit(pcxt: ParallelContext): void {
  let i: number = 0;
  // Wait until the workers actually die.
  for (i = 0; i < pcxt.nworkers_launched; ++i) {
    let status: BgwHandleStatus = 0;
    if (pcxt.worker === null || ParallelWorkerInfo.at(pcxt.worker, i).bgwhandle === null) {
      continue;
    }
    status = WaitForBackgroundWorkerShutdown(ParallelWorkerInfo.at(pcxt.worker, i).bgwhandle);
    // If the postmaster kicked the bucket, we have no chance of cleaning
    // up safely -- we won't be able to tell when our workers are actually
    // dead.  This doesn't necessitate a PANIC since they will all abort
    // eventually, but we can't safely continue this session.
    if (status === BGWH_POSTMASTER_DIED) {
      throw ereport(22, $c, 951, 'WaitForParallelWorkersToExit')(errcode(16908741), errmsg("postmaster exited during a parallel transaction"));
    }
    // Release memory.
    pfree(ParallelWorkerInfo.at(pcxt.worker, i).bgwhandle);
    ParallelWorkerInfo.at(pcxt.worker, i).bgwhandle = null;
  }
}

/**
 * Destroy a parallel context.
 *
 * If expecting a clean exit, you should use WaitForParallelWorkersToFinish()
 * first, before calling this function.  When this function is invoked, any
 * remaining workers are forcibly killed; the dynamic shared memory segment
 * is unmapped; and we then wait (uninterruptibly) for the workers to exit.
 */
export function DestroyParallelContext(pcxt: ParallelContext): void {
  let i: number = 0;
  // Be careful about order of operations here!  We remove the parallel
  // context from the list before we do anything else; otherwise, if an
  // error occurs during a subsequent step, we might try to nuke it again
  // from AtEOXact_Parallel or AtEOSubXact_Parallel.
  dlist_delete(pcxt.node);
  // Kill each worker in turn, and forget their error queues.
  if (pcxt.worker !== null) {
    for (i = 0; i < pcxt.nworkers_launched; ++i) {
      if (ParallelWorkerInfo.at(pcxt.worker, i).error_mqh !== null) {
        TerminateBackgroundWorker(ParallelWorkerInfo.at(pcxt.worker, i).bgwhandle);
        shm_mq_detach(ParallelWorkerInfo.at(pcxt.worker, i).error_mqh);
        ParallelWorkerInfo.at(pcxt.worker, i).error_mqh = null;
      }
    }
  }
  // If we have allocated a shared memory segment, detach it.  This will
  // implicitly detach the error queues, and any other shared memory queues,
  // stored there.
  if (pcxt.seg !== null) {
    dsm_detach(pcxt.seg);
    pcxt.seg = null;
  }
  // If this parallel context is actually in backend-private memory rather
  // than shared memory, free that memory instead.
  if (pcxt.private_memory !== null) {
    pfree(pcxt.private_memory);
    pcxt.private_memory = null;
  }
  // We can't finish transaction commit or abort until all of the workers
  // have exited.  This means, in particular, that we can't respond to
  // interrupts at this stage.
  set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
  WaitForParallelWorkersToExit(pcxt);
  set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
  // Free the worker array itself.
  if (pcxt.worker !== null) {
    pfree(pcxt.worker);
    pcxt.worker = null;
  }
  // Free memory.
  pfree(pcxt.library_name);
  pfree(pcxt.function_name);
  pfree(pcxt);
}

/** Are there any parallel contexts currently active? */
export function ParallelContextActive(): boolean {
  return !dlist_is_empty(pcxt_list);
}

/**
 * Handle receipt of an interrupt indicating a parallel worker message.
 *
 * Note: this is called within a signal handler!  All we can do is set
 * a flag that will cause the next CHECK_FOR_INTERRUPTS() to invoke
 * ProcessParallelMessages().
 */
export function HandleParallelMessageInterrupt(): void {
  set_InterruptPending(1);
  ParallelMessagePending = 1;
  // latch will be set by procsignal_sigusr1_handler
}

/** Process any queued protocol messages received from parallel workers. */
let ProcessParallelMessages$hpm_context: MemoryContextData = null;

export function ProcessParallelMessages(): void {
  let oldcontext: MemoryContextData = null;
  // This is invoked from ProcessInterrupts(), and since some of the
  // functions it calls contain CHECK_FOR_INTERRUPTS(), there is a potential
  // for recursive calls if more signals are received while this runs.  It's
  // unclear that recursive entry would be safe, and it doesn't seem useful
  // even if it is safe, so let's block interrupts until done.
  set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
  // Moreover, CurrentMemoryContext might be pointing almost anywhere.  We
  // don't want to risk leaking data into long-lived contexts, so let's do
  // our work here in a private context that we can reset on each use.
  if (ProcessParallelMessages$hpm_context === null) {
    // first time through?
    ProcessParallelMessages$hpm_context = AllocSetContextCreateInternal(TopMemoryContext, $("ProcessParallelMessages"), 0, 8192, 8388608);
  } else {
    MemoryContextReset(ProcessParallelMessages$hpm_context);
  }
  oldcontext = MemoryContextSwitchTo(ProcessParallelMessages$hpm_context);
  // OK to process messages.  Reset the flag saying there are more to do.
  ParallelMessagePending = 0;
  const iter = new dlist_iter();
  for (iter.end = pcxt_list, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
    let pcxt: ParallelContext = null;
    let i: number = 0;
    pcxt = containerOf(iter.cur, ParallelContext, 0);
    if (pcxt.worker === null) {
      continue;
    }
    for (i = 0; i < pcxt.nworkers_launched; ++i) {
      // Read as many messages as we can from each worker, but stop when
      // either (1) the worker's error queue goes away, which can happen
      // if we receive a Terminate message from the worker; or (2) no
      // more messages can be read from the worker without blocking.
      while (ParallelWorkerInfo.at(pcxt.worker, i).error_mqh !== null) {
        let res: shm_mq_result = 0;
        const nbytes = [0];
        const data = [null] as Arr<any>;
        res = shm_mq_receive(ParallelWorkerInfo.at(pcxt.worker, i).error_mqh, nbytes, data, true);
        if (res === SHM_MQ_WOULD_BLOCK) {
          break;
        } else if (res === SHM_MQ_SUCCESS) {
          const msg = new StringInfoData();
          initStringInfo(msg);
          appendBinaryStringInfo(msg, data[0], nbytes[0] | 0);
          ProcessParallelMessage(pcxt, i, msg);
          pfree(msg.data);
        } else {
          throw ereport(21, $c, 1138, 'ProcessParallelMessages')(errcode(325), errmsg("lost connection to parallel worker"));
        }
      }
    }
  }
  MemoryContextSwitchTo(oldcontext);
  // Might as well clear the context on our way out
  MemoryContextReset(ProcessParallelMessages$hpm_context);
  set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
}

/** Process a single protocol message received from a single parallel worker. */
export function ProcessParallelMessage(pcxt: ParallelContext, i: number, msg: StringInfoData): void {
  let msgtype: number = 0;
  if (pcxt.known_attached_workers !== null && !pcxt.known_attached_workers[i]) {
    pcxt.known_attached_workers[i] = true;
    pcxt.nknown_attached_workers++;
  }
  msgtype = toInt8(pq_getmsgbyte(msg));
  switch (msgtype) {
    case PqMsg_ErrorResponse:
    case PqMsg_NoticeResponse:
      {
        let save_error_context_stack: ErrorContextCallback = null;
        const edata = new ErrorData();
        // Parse ErrorResponse or NoticeResponse.
        pq_parse_errornotice(msg, edata);
        // Death of a worker isn't enough justification for suicide.
        edata.elevel = edata.elevel < 21 ? edata.elevel : 21;
        // If desired, add a context line to show that this is a
        // message propagated from a parallel worker.  Otherwise, it
        // can sometimes be confusing to understand what actually
        // happened.  (We don't do this in DEBUG_PARALLEL_REGRESS mode
        // because it causes test-result instability depending on
        // whether a parallel worker is actually used or not.)
        if (debug_parallel_query !== DEBUG_PARALLEL_REGRESS) {
          if (edata.context) {
            edata.context = psprintf("%s\n%s", edata.context, "parallel worker");
          } else {
            edata.context = pstrdup($("parallel worker"));
          }
        }
        // Context beyond that should use the error context callbacks
        // that were in effect when the ParallelContext was created,
        // not the current ones.
        save_error_context_stack = error_context_stack;
        set_error_context_stack(pcxt.error_context_stack);
        // Rethrow error or print notice.
        ThrowErrorData(edata);
        // Not an error, so restore previous context stack.
        set_error_context_stack(save_error_context_stack);
        break;
      }
    case PqMsg_NotificationResponse:
      {
        // Propagate NotifyResponse.
        let pid: number = 0;
        let channel: Ptr = null;
        let payload: Ptr = null;
        pid = pq_getmsgint(msg, 4) | 0;
        channel = pq_getmsgrawstring(msg);
        payload = pq_getmsgrawstring(msg);
        pq_endmessage(msg);
        NotifyMyFrontEnd(channel, payload, pid);
        break;
      }
    case PqMsg_Progress:
      {
        // Only incremental progress reporting is currently supported.
        // However, it's possible to add more fields to the message to
        // allow for handling of other backend progress APIs.
        const index: number = pq_getmsgint(msg, 4) | 0;
        const incr: bigint = pq_getmsgint64(msg);
        pq_getmsgend(msg);
        pgstat_progress_incr_param(index, incr);
        break;
      }
    case PqMsg_Terminate:
      {
        shm_mq_detach(ParallelWorkerInfo.at(pcxt.worker, i).error_mqh);
        ParallelWorkerInfo.at(pcxt.worker, i).error_mqh = null;
        break;
      }
    default:
      {
        throw elog(21, $c, 1261, 'ProcessParallelMessage')("unrecognized message type received from parallel worker: %c (message length %d bytes)", msgtype, msg.len);
      }
  }
}

/**
 * End-of-subtransaction cleanup for parallel contexts.
 *
 * Here we remove only parallel contexts initiated within the current
 * subtransaction.
 */
export function AtEOSubXact_Parallel(isCommit: boolean, mySubId: SubTransactionId): void {
  while (!dlist_is_empty(pcxt_list)) {
    let pcxt: ParallelContext = null;
    pcxt = containerOf(dlist_head_node(pcxt_list), ParallelContext, 0);
    if (pcxt.subid !== mySubId) {
      break;
    }
    if (isCommit) {
      elog(19, $c, 1284, 'AtEOSubXact_Parallel')?.("leaked parallel context");
    }
    DestroyParallelContext(pcxt);
  }
}

/**
 * End-of-transaction cleanup for parallel contexts.
 *
 * We nuke all remaining parallel contexts.
 */
export function AtEOXact_Parallel(isCommit: boolean): void {
  while (!dlist_is_empty(pcxt_list)) {
    let pcxt: ParallelContext = null;
    pcxt = containerOf(dlist_head_node(pcxt_list), ParallelContext, 0);
    if (isCommit) {
      elog(19, $c, 1303, 'AtEOXact_Parallel')?.("leaked parallel context");
    }
    DestroyParallelContext(pcxt);
  }
}

/** Main entrypoint for parallel workers. */
export function ParallelWorkerMain(main_arg: Datum): void {
  let seg: dsm_segment = null;
  let toc: shm_toc = null;
  let fps: FixedParallelState = null;
  let error_queue_space: Ptr = null;
  let mq: shm_mq = null;
  let mqh: shm_mq_handle = null;
  let libraryspace: Ptr = null;
  let entrypointstate: Ptr = null;
  let library_name: Ptr = null;
  let function_name: Ptr = null;
  let entrypt: parallel_worker_main_type = null;
  let gucspace: Ptr = null;
  let combocidspace: Ptr = null;
  let tsnapspace: Ptr = null;
  let asnapspace: Ptr = null;
  let tstatespace: Ptr = null;
  let pendingsyncsspace: Ptr = null;
  let reindexspace: Ptr = null;
  let relmapperspace: Ptr = null;
  let uncommittedenumsspace: Ptr = null;
  let clientconninfospace: Ptr = null;
  let session_dsm_handle_space: Ptr = null;
  let tsnapshot: SnapshotData = null;
  let asnapshot: SnapshotData = null;
  // Set flag to indicate that we're initializing a parallel worker.
  InitializingParallelWorker = true;
  // Establish signal handlers.
  BackgroundWorkerUnblockSignals();
  // Determine and set our parallel worker number.
  ParallelWorkerNumber = peek(MyBgworkerEntry.bgw_extra, "i32");
  // Set up a memory context to work in, just for cleanliness.
  set_CurrentMemoryContext(AllocSetContextCreateInternal(TopMemoryContext, $("Parallel worker"), 0, 8192, 8388608));
  // Attach to the dynamic shared memory segment for the parallel query, and
  // find its table of contents.
  //
  // Note: at this point, we have not created any ResourceOwner in this
  // process.  This will result in our DSM mapping surviving until process
  // exit, which is fine.  If there were a ResourceOwner, it would acquire
  // ownership of the mapping, but we have no need for that.
  seg = dsm_attach(DatumGetUInt32(main_arg));
  if (seg === null) {
    throw ereport(21, $c, 1365, 'ParallelWorkerMain')(errcode(325), errmsg("could not map dynamic shared memory segment"));
  }
  toc = shm_toc_attach(1346862204n, dsm_segment_address(seg));
  if (toc === null) {
    throw ereport(21, $c, 1370, 'ParallelWorkerMain')(errcode(325), errmsg("invalid magic number in dynamic shared memory segment"));
  }
  // Look up fixed parallel state.
  fps = FixedParallelState.of(shm_toc_lookup(toc, PARALLEL_KEY_FIXED, false));
  MyFixedParallelState = fps;
  // Arrange to signal the leader if we exit.
  ParallelLeaderPid = fps.parallel_leader_pid;
  set_ParallelLeaderProcNumber(fps.parallel_leader_proc_number);
  before_shmem_exit(ParallelWorkerShutdown, seg ?? 0);
  // Now we can find and attach to the error queue provided for us.  That's
  // good, because until we do that, any errors that happen here will not be
  // reported back to the process that requested that this worker be
  // launched.
  error_queue_space = shm_toc_lookup(toc, PARALLEL_KEY_ERROR_QUEUE, false);
  mq = shm_mq.from(error_queue_space, ParallelWorkerNumber * PARALLEL_ERROR_QUEUE_SIZE);
  shm_mq_set_sender(mq, MyProc);
  mqh = shm_mq_attach(mq, seg, null);
  pq_redirect_to_shm_mq(seg, mqh);
  pq_set_parallel_leader(fps.parallel_leader_pid, fps.parallel_leader_proc_number);
  // Hooray! Primary initialization is complete.  Now, we need to set up our
  // backend-local state to match the original backend.
  // Join locking group.  We must do this before anything that could try to
  // acquire a heavyweight lock, because any heavyweight locks acquired to
  // this point could block either directly against the parallel group
  // leader or against some process which in turn waits for a lock that
  // conflicts with the parallel group leader, causing an undetected
  // deadlock.  (If we can't join the lock group, the leader has gone away,
  // so just exit quietly.)
  if (!BecomeLockGroupMember(fps.parallel_leader_pgproc, fps.parallel_leader_pid)) {
    return;
  }
  // Restore transaction and statement start-time timestamps.  This must
  // happen before anything that would start a transaction, else asserts in
  // xact.c will fire.
  SetParallelStartTimestamps(fps.xact_ts, fps.stmt_ts);
  // Identify the entry point to be called.  In theory this could result in
  // loading an additional library, though most likely the entry point is in
  // the core backend or in a library we just loaded.
  entrypointstate = shm_toc_lookup(toc, PARALLEL_KEY_ENTRYPOINT, false);
  library_name = entrypointstate;
  function_name = entrypointstate.$add(strlen(library_name) + 1);
  entrypt = LookupParallelWorkerFunction(library_name, function_name);
  // Restore current session authorization and role id.  No verification
  // happens here, we just blindly adopt the leader's state.  Note that this
  // has to happen before InitPostgres, since InitializeSessionUserId will
  // not set these variables.
  SetAuthenticatedUserId(fps.authenticated_user_id);
  SetSessionAuthorization(fps.session_user_id, fps.session_user_is_superuser);
  SetCurrentRoleId(fps.outer_user_id, fps.role_is_superuser);
  // Restore database connection.  We skip connection authorization checks,
  // reasoning that (a) the leader checked these things when it started, and
  // (b) we do not want parallel mode to cause these failures, because that
  // would make use of parallel query plans not transparent to applications.
  BackgroundWorkerInitializeConnectionByOid(fps.database_id, fps.authenticated_user_id, BGWORKER_BYPASS_ALLOWCONN | BGWORKER_BYPASS_ROLELOGINCHECK);
  // Set the client encoding to the database encoding, since that is what
  // the leader will expect.  (We're cheating a bit by not calling
  // PrepareClientEncoding first.  It's okay because this call will always
  // result in installing a no-op conversion.  No error should be possible,
  // but check anyway.)
  if (SetClientEncoding(GetDatabaseEncoding()) < 0) {
    throw elog(21, $c, 1464, 'ParallelWorkerMain')("SetClientEncoding(%d) failed", GetDatabaseEncoding());
  }
  // Load libraries that were loaded by original backend.  We want to do
  // this before restoring GUCs, because the libraries might define custom
  // variables.
  libraryspace = shm_toc_lookup(toc, PARALLEL_KEY_LIBRARY, false);
  StartTransactionCommand();
  RestoreLibraryState(libraryspace);
  CommitTransactionCommand();
  // Crank up a transaction state appropriate to a parallel worker.
  tstatespace = shm_toc_lookup(toc, PARALLEL_KEY_TRANSACTION_STATE, false);
  StartParallelWorkerTransaction(tstatespace);
  // Restore state that affects catalog access.  Ideally we'd do this even
  // before calling InitPostgres, but that has order-of-initialization
  // problems, and also the relmapper would get confused during the
  // CommitTransactionCommand call above.
  pendingsyncsspace = shm_toc_lookup(toc, PARALLEL_KEY_PENDING_SYNCS, false);
  RestorePendingSyncs(pendingsyncsspace);
  relmapperspace = shm_toc_lookup(toc, PARALLEL_KEY_RELMAPPER_STATE, false);
  RestoreRelationMap(relmapperspace);
  reindexspace = shm_toc_lookup(toc, PARALLEL_KEY_REINDEX_STATE, false);
  RestoreReindexState(reindexspace);
  combocidspace = shm_toc_lookup(toc, PARALLEL_KEY_COMBO_CID, false);
  RestoreComboCIDState(combocidspace);
  // Attach to the per-session DSM segment and contained objects.
  session_dsm_handle_space = shm_toc_lookup(toc, PARALLEL_KEY_SESSION_DSM, false);
  AttachSession(readU32(session_dsm_handle_space));
  // If the transaction isolation level is REPEATABLE READ or SERIALIZABLE,
  // the leader has serialized the transaction snapshot and we must restore
  // it. At lower isolation levels, there is no transaction-lifetime
  // snapshot, but we need TransactionXmin to get set to a value which is
  // less than or equal to the xmin of every snapshot that will be used by
  // this worker. The easiest way to accomplish that is to install the
  // active snapshot as the transaction snapshot. Code running in this
  // parallel worker might take new snapshots via GetTransactionSnapshot()
  // or GetLatestSnapshot(), but it shouldn't have any way of acquiring a
  // snapshot older than the active snapshot.
  asnapspace = shm_toc_lookup(toc, PARALLEL_KEY_ACTIVE_SNAPSHOT, false);
  tsnapspace = shm_toc_lookup(toc, PARALLEL_KEY_TRANSACTION_SNAPSHOT, true);
  asnapshot = RestoreSnapshot(asnapspace);
  tsnapshot = tsnapspace ? RestoreSnapshot(tsnapspace) : asnapshot;
  RestoreTransactionSnapshot(tsnapshot, fps.parallel_leader_pgproc);
  PushActiveSnapshot(asnapshot);
  // We've changed which tuples we can see, and must therefore invalidate
  // system caches.
  InvalidateSystemCaches();
  // Restore GUC values from launching backend.  We can't do this earlier,
  // because GUC check hooks that do catalog lookups need to see the same
  // database state as the leader.  Also, the check hooks for
  // session_authorization and role assume we already set the correct role
  // OIDs.
  gucspace = shm_toc_lookup(toc, PARALLEL_KEY_GUC, false);
  RestoreGUCState(gucspace);
  // Restore current user ID and security context.  No verification happens
  // here, we just blindly adopt the leader's state.  We can't do this till
  // after restoring GUCs, else we'll get complaints about restoring
  // session_authorization and role.  (In effect, we're assuming that all
  // the restored values are okay to set, even if we are now inside a
  // restricted context.)
  SetUserIdAndSecContext(fps.current_user_id, fps.sec_context);
  // Restore temp-namespace state to ensure search path matches leader's.
  SetTempNamespaceState(fps.temp_namespace_id, fps.temp_toast_namespace_id);
  // Restore uncommitted enums.
  uncommittedenumsspace = shm_toc_lookup(toc, PARALLEL_KEY_UNCOMMITTEDENUMS, false);
  RestoreUncommittedEnums(uncommittedenumsspace);
  // Restore the ClientConnectionInfo.
  clientconninfospace = shm_toc_lookup(toc, PARALLEL_KEY_CLIENTCONNINFO, false);
  RestoreClientConnectionInfo(clientconninfospace);
  // Initialize SystemUser now that MyClientConnectionInfo is restored. Also
  // ensure that auth_method is actually valid, aka authn_id is not NULL.
  if (MyClientConnectionInfo.authn_id) {
    InitializeSystemUser(MyClientConnectionInfo.authn_id, hba_authname(MyClientConnectionInfo.auth_method));
  }
  // Attach to the leader's serializable transaction, if SERIALIZABLE.
  AttachSerializableXact(fps.serializable_xact_handle);
  // We've initialized all of our state now; nothing should change
  // hereafter.
  InitializingParallelWorker = false;
  EnterParallelMode();
  // Time to do the real work: invoke the caller-supplied code.
  entrypt(seg, toc);
  // Must exit parallel mode to pop active snapshot.
  ExitParallelMode();
  // Must pop active snapshot so snapmgr.c doesn't complain.
  PopActiveSnapshot();
  // Shut down the parallel-worker transaction.
  EndParallelWorkerTransaction();
  // Detach from the per-session DSM segment.
  DetachSession();
  // Report success.
  PqCommMethods.putmessage(88 /* 'X' */, null, 0);
}

/**
 * Update shared memory with the ending location of the last WAL record we
 * wrote, if it's greater than the value already stored there.
 */
export function ParallelWorkerReportLastRecEnd(last_xlog_end: XLogRecPtr): void {
  const fps: FixedParallelState = MyFixedParallelState;
  spinOn(fps.$m, fps.$o + 80);
  if (fps.last_xlog_end < last_xlog_end) {
    fps.last_xlog_end = last_xlog_end;
  }
  spinOff(fps.$m, fps.$o + 80);
}

/**
 * Make sure the leader tries to read from our error queue one more time.
 * This guards against the case where we exit uncleanly without sending an
 * ErrorResponse to the leader, for example because some code calls proc_exit
 * directly.
 *
 * Also explicitly detach from dsm segment so that subsystems using
 * on_dsm_detach() have a chance to send stats before the stats subsystem is
 * shut down as part of a before_shmem_exit() hook.
 *
 * One might think this could instead be solved by carefully ordering the
 * attaching to dsm segments, so that the pgstats segments get detached from
 * later than the parallel query one. That turns out to not work because the
 * stats hash might need to grow which can cause new segments to be allocated,
 * which then will be detached from earlier.
 */
export function ParallelWorkerShutdown(code: number, arg: Datum): void {
  SendProcSignal(ParallelLeaderPid, PROCSIG_PARALLEL_MESSAGE, ParallelLeaderProcNumber);
  dsm_detach(DatumGetPointer(arg));
}

/**
 * Look up (and possibly load) a parallel worker entry point function.
 *
 * For functions contained in the core code, we use library name "postgres"
 * and consult the InternalParallelWorkers array.  External functions are
 * looked up, and loaded if necessary, using load_external_function().
 *
 * The point of this is to pass function names as strings across process
 * boundaries.  We can't pass actual function addresses because of the
 * possibility that the function has been loaded at a different address
 * in a different process.  This is obviously a hazard for functions in
 * loadable libraries, but it can happen even for functions in the core code
 * on platforms using EXEC_BACKEND (e.g., Windows).
 *
 * At some point it might be worthwhile to get rid of InternalParallelWorkers[]
 * in favor of applying load_external_function() for core functions too;
 * but that raises portability issues that are not worth addressing now.
 */
export function LookupParallelWorkerFunction(libraryname: Ptr, funcname: Ptr): parallel_worker_main_type {
  // If the function is to be loaded from postgres itself, search the
  // InternalParallelWorkers array.
  if (strcmp(libraryname, $("postgres")) === 0) {
    let i: number = 0;
    for (i = 0; i < 5; i++) {
      if (strcmp(InternalParallelWorkers[i].fn_name, funcname) === 0) {
        return InternalParallelWorkers[i].fn_addr;
      }
    }
    // We can only reach this by programming error.
    throw elog(21, $c, 1678, 'LookupParallelWorkerFunction')("internal function \"%s\" not found", funcname);
  }
  // Otherwise load from external library.
  return load_external_function(libraryname, funcname, true, null);
}

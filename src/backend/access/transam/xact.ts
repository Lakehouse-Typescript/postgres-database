// xact.c
//   top level transaction system support routines
//
// See src/backend/access/transam/README for more information.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/transam/xact.c
import { ParseAbortRecord, ParseCommitRecord } from '../rmgrdesc/xactdesc.ts';
import { TransactionTreeSetCommitTsData } from './commit_ts.ts';
import { AtEOXact_MultiXact, AtPrepare_MultiXact, PostPrepare_MultiXact } from './multixact.ts';
import { AtEOSubXact_Parallel, AtEOXact_Parallel, ParallelWorkerNumber, ParallelWorkerReportLastRecEnd } from './parallel.ts';
import { SubTransSetParent } from './subtrans.ts';
import { TransactionIdAbortTree, TransactionIdAsyncCommitTree, TransactionIdCommitTree, TransactionIdDidCommit, TransactionIdLatest } from './transam.ts';
import { AtAbort_Twophase, EndPrepare, MarkAsPreparing, PostPrepare_Twophase, PrepareRedoAdd, PrepareRedoRemove, StartPrepare } from './twophase.ts';
import { AdvanceNextFullTransactionIdPastXid, GetNewTransactionId } from './varsup.ts';
import { RecoveryInProgress, XLogFlush, XLogSetAsyncXactLSN, XactLastRecEnd, set_XactLastCommitEnd, set_XactLastRecEnd, wal_level } from './xlog.ts';
import { XLogBeginInsert, XLogInsert, XLogRegisterData, XLogResetInsertion, XLogSetRecordFlags } from './xloginsert.ts';
import { XLogRequestWalReceiverReply } from './xlogrecovery.ts';
import { standbyState } from './xlogutils.ts';
import { WaitLSNCleanup } from './xlogwait.ts';
import { ResetReindexState } from '../../catalog/index.ts';
import { AtEOSubXact_Namespace, AtEOXact_Namespace } from '../../catalog/namespace.ts';
import { AtEOXact_Enum } from '../../catalog/pg_enum.ts';
import { AtSubAbort_smgr, AtSubCommit_smgr, PostPrepare_smgr, smgrDoPendingDeletes, smgrDoPendingSyncs, smgrGetPendingDeletes } from '../../catalog/storage.ts';
import { AtAbort_Notify, AtCommit_Notify, AtPrepare_Notify, AtSubAbort_Notify, AtSubCommit_Notify, PreCommit_Notify } from '../../commands/async.ts';
import { AtEOSubXact_on_commit_actions, AtEOXact_on_commit_actions, PreCommit_on_commit_actions } from '../../commands/tablecmds.ts';
import { AfterTriggerBeginSubXact, AfterTriggerBeginXact, AfterTriggerEndSubXact, AfterTriggerEndXact, AfterTriggerFireDeferred } from '../../commands/trigger.ts';
import { AtEOSubXact_SPI, AtEOXact_SPI, SPI_inside_nonatomic_context } from '../../executor/spi.ts';
import { AtEOSubXact_LargeObject, AtEOXact_LargeObject } from '../../libpq/be-fsstubs.ts';
import { UnBlockSig } from '../../libpq/pqsignal.ts';
import { AtEOXact_ApplyLauncher } from '../../replication/logical/launcher.ts';
import { ResetLogicalStreamingState } from '../../replication/logical/logical.ts';
import { AtEOXact_LogicalCtl, XLogLogicalInfo } from '../../replication/logical/logicalctl.ts';
import { replorigin_advance, replorigin_session_advance, replorigin_xact_state } from '../../replication/logical/origin.ts';
import { SnapBuildResetExportedSnapshotState } from '../../replication/logical/snapbuild.ts';
import { AtEOXact_LogicalRepWorkers } from '../../replication/logical/worker.ts';
import { SyncRepWaitForLSN } from '../../replication/syncrep.ts';
import { AtEOXact_Aio, pgaio_error_cleanup } from '../../storage/aio/aio.ts';
import { AtEOXact_Buffers, UnlockBuffers } from '../../storage/buffer/bufmgr.ts';
import { AtEOSubXact_Files, AtEOXact_Files } from '../../storage/file/fd.ts';
import { ExpireTreeKnownAssignedTransactionIds, ProcArrayApplyXidAssignment, ProcArrayClearTransaction, ProcArrayEndTransaction, RecordKnownAssignedTransactionIds, XidCacheRemoveRunningXids } from '../../storage/ipc/procarray.ts';
import { GetNextLocalTransactionId } from '../../storage/ipc/sinvaladt.ts';
import { LogStandbyInvalidations, StandbyReleaseLockTree } from '../../storage/ipc/standby.ts';
import { ConditionVariableCancelSleep } from '../../storage/lmgr/condition_variable.ts';
import { XactLockTableDelete, XactLockTableInsert } from '../../storage/lmgr/lmgr.ts';
import { AtPrepare_Locks, PostPrepare_Locks, VirtualXactLockTableInsert } from '../../storage/lmgr/lock.ts';
import { LWLockAcquire, LWLockRelease, LWLockReleaseAll, MainLWLockArray } from '../../storage/lmgr/lwlock.ts';
import { AtPrepare_PredicateLocks, PostPrepare_PredicateLocks, PreCommit_CheckForSerializationFailure, RegisterPredicateLockingXid } from '../../storage/lmgr/predicate.ts';
import { LockErrorCleanup, MyProc, TransactionTimeout } from '../../storage/lmgr/proc.ts';
import { DropRelationFiles } from '../../storage/smgr/md.ts';
import { AtEOXact_SMgr } from '../../storage/smgr/smgr.ts';
import { pgstat_progress_end_command } from '../../utils/activity/backend_progress.ts';
import { pgstat_report_xact_timestamp } from '../../utils/activity/backend_status.ts';
import { AtEOSubXact_PgStat, AtEOXact_PgStat, AtPrepare_PgStat, PostPrepare_PgStat, pgstat_execute_transactional_drops, pgstat_get_transactional_drops } from '../../utils/activity/pgstat_xact.ts';
import { AtEOXact_RI } from '../../utils/adt/ri_triggers.ts';
import { GetCurrentTimestamp } from '../../utils/adt/timestamp.ts';
import { xidComparator } from '../../utils/adt/xid.ts';
import { AcceptInvalidationMessages, AtEOSubXact_Inval, AtEOXact_Inval, CommandEndInvalidationMessages, LogLogicalInvalidations, PostPrepare_Inval, ProcessCommittedInvalidationMessages, xactGetCommittedInvalidationMessages } from '../../utils/cache/inval.ts';
import { AtEOSubXact_RelationCache, AtEOXact_RelationCache } from '../../utils/cache/relcache.ts';
import { AtCCI_RelationMap, AtEOXact_RelationMap, AtPrepare_RelationMap } from '../../utils/cache/relmapper.ts';
import { AtEOSubXact_TypeCache, AtEOXact_TypeCache } from '../../utils/cache/typcache.ts';
import { errcode, errmsg, errmsg_internal, message_level_is_interesting } from '../../utils/error/elog.ts';
import { CritSectionCount, ExitOnAnyError, InterruptHoldoffCount, MyDatabaseId, MyDatabaseTableSpace, MyProcNumber, set_CritSectionCount, set_ExitOnAnyError, set_InterruptHoldoffCount } from '../../utils/init/globals.ts';
import { GetUserId, GetUserIdAndSecContext, SetUserIdAndSecContext } from '../../utils/init/miscinit.ts';
import { AtEOXact_GUC, AtStart_GUC, NewGUCNestLevel } from '../../utils/misc/guc.ts';
import { log_xact_sample_rate } from '../../utils/misc/guc_tables.ts';
import { InjectionPointCached, InjectionPointLoad, InjectionPointRun } from '../../utils/misc/injection_point.ts';
import { disable_timeout, enable_timeout_after, reschedule_timeouts } from '../../utils/misc/timeout.ts';
import { CurTransactionContext, CurrentMemoryContext, MemoryContextDelete, MemoryContextIsEmpty, MemoryContextReset, MemoryContextStrdup, TopMemoryContext, TopTransactionContext, add_size, mul_size, set_CurTransactionContext, set_TopTransactionContext } from '../../utils/mmgr/mcxt.ts';
import { AtAbort_Portals, AtCleanup_Portals, AtSubAbort_Portals, AtSubCleanup_Portals, AtSubCommit_Portals, PreCommit_Portals } from '../../utils/mmgr/portalmem.ts';
import { CurrentResourceOwner, ResourceOwnerCreate, ResourceOwnerDelete, ResourceOwnerRelease, TopTransactionResourceOwner, set_CurTransactionResourceOwner, set_CurrentResourceOwner, set_TopTransactionResourceOwner } from '../../utils/resowner/resowner.ts';
import { AtEOXact_ComboCid } from '../../utils/time/combocid.ts';
import { AtEOXact_Snapshot, AtSubAbort_Snapshot, AtSubCommit_Snapshot, SnapshotSetCommandId, XactHasExportedSnapshots } from '../../utils/time/snapmgr.ts';
import { pg_global_prng_state, pg_prng_double } from '../../../common/pg_prng.ts';
import { appendStringInfo, initStringInfo } from '../../../common/stringinfo.ts';
import { RM_XACT_ID } from '../../../include/access/rmgr.ts';
import { FullTransactionId, InvalidTransactionId } from '../../../include/access/transam.ts';
import { FullTransactionIdFromEpochAndXid, ReadNextTransactionId, TransactionIdPrecedes } from '../../../include/access/transam.inline.ts';
import { MinSizeOfXactAbort, MinSizeOfXactAssignment, MinSizeOfXactInvals, MinSizeOfXactRelfileLocators, MinSizeOfXactStatsItems, MinSizeOfXactSubxacts, SUBXACT_EVENT_ABORT_SUB, SUBXACT_EVENT_COMMIT_SUB, SUBXACT_EVENT_PRE_COMMIT_SUB, SUBXACT_EVENT_START_SUB, SYNCHRONOUS_COMMIT_OFF, SYNCHRONOUS_COMMIT_ON, SYNCHRONOUS_COMMIT_REMOTE_APPLY, SavedTransactionCharacteristics, XACT_COMPLETION_APPLY_FEEDBACK, XACT_COMPLETION_FORCE_SYNC_COMMIT, XACT_COMPLETION_UPDATE_RELCACHE_FILE, XACT_EVENT_ABORT, XACT_EVENT_COMMIT, XACT_EVENT_PARALLEL_ABORT, XACT_EVENT_PARALLEL_COMMIT, XACT_EVENT_PARALLEL_PRE_COMMIT, XACT_EVENT_PREPARE, XACT_EVENT_PRE_COMMIT, XACT_EVENT_PRE_PREPARE, XACT_FLAGS_ACCESSEDTEMPNAMESPACE, XACT_FLAGS_ACQUIREDACCESSEXCLUSIVELOCK, XACT_FLAGS_NEEDIMMEDIATECOMMIT, XACT_READ_COMMITTED, XACT_XINFO_HAS_AE_LOCKS, XACT_XINFO_HAS_DBINFO, XACT_XINFO_HAS_DROPPED_STATS, XACT_XINFO_HAS_GID, XACT_XINFO_HAS_INVALS, XACT_XINFO_HAS_ORIGIN, XACT_XINFO_HAS_RELFILELOCATORS, XACT_XINFO_HAS_SUBXACTS, XACT_XINFO_HAS_TWOPHASE, XLOG_XACT_ABORT, XLOG_XACT_ABORT_PREPARED, XLOG_XACT_ASSIGNMENT, XLOG_XACT_COMMIT, XLOG_XACT_COMMIT_PREPARED, XLOG_XACT_HAS_INFO, XLOG_XACT_INVALIDATIONS, XLOG_XACT_OPMASK, XLOG_XACT_PREPARE, xl_xact_abort, xl_xact_assignment, xl_xact_commit, xl_xact_dbinfo, xl_xact_invals, xl_xact_origin, xl_xact_parsed_abort, xl_xact_parsed_commit, xl_xact_relfilelocators, xl_xact_stats_item, xl_xact_stats_items, xl_xact_subxacts, xl_xact_twophase, xl_xact_xinfo } from '../../../include/access/xact.ts';
import { WAL_LEVEL_LOGICAL, WAL_LEVEL_REPLICA, XLOG_INCLUDE_ORIGIN } from '../../../include/access/xlog.ts';
import { XLR_SPECIAL_REL_UPDATE } from '../../../include/access/xlogrecord.ts';
import { STANDBY_DISABLED, STANDBY_INITIALIZED } from '../../../include/access/xlogutils.ts';
import { FirstCommandId, InvalidCommandId, InvalidSubTransactionId, TopSubTransactionId } from '../../../include/c.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { DoNotReplicateId, InvalidReplOriginId } from '../../../include/replication/origin.ts';
import { InvalidLocalTransactionId, VirtualTransactionId } from '../../../include/storage/lock.ts';
import { LWLockPadded, LW_EXCLUSIVE } from '../../../include/storage/lwlock.ts';
import { DELAY_CHKPT_IN_COMMIT, PGPROC_MAX_CACHED_SUBXIDS } from '../../../include/storage/proc.ts';
import { RelFileLocator } from '../../../include/storage/relfilelocator.ts';
import { SharedInvalidationMessage } from '../../../include/storage/sinval.ts';
import { SIG_SETMASK } from '../../../include/system.ts';
import { DEBUG5 } from '../../../include/utils/elog.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { RESOURCE_RELEASE_AFTER_LOCKS, RESOURCE_RELEASE_BEFORE_LOCKS, RESOURCE_RELEASE_LOCKS } from '../../../include/utils/resowner.ts';
import { TRANSACTION_TIMEOUT } from '../../../include/utils/timeout.ts';
import { pgstat_report_wait_end } from '../../../include/utils/wait_event.inline.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, View, allocator, arrIn, asView, copyNumbers, elemAt, fieldBox, memset, newArray, numbers, reallocArr, refAt, reserve, reserved, samePtr, setArr, setPlain, struct, subArr, typed } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { AtEOSubXact_HashTables, AtEOXact_HashTables } from '../../../runtime/hash.ts';
import { strcmp, strlen } from '../../../runtime/libc.ts';
import { AllocSetContextCreateInternal, pfree } from '../../../runtime/memory.ts';
import { pg_write_barrier, sigprocmask } from '../../../runtime/process.ts';
import { pg_qsort } from '../../../runtime/sort.ts';
import { stack_is_too_deep } from '../../../runtime/sys.ts';
import { testing } from '../../../runtime/testing.ts';
import type { GlobalTransactionData } from './twophase.ts';
import type { SubXactCallback, SubXactEvent, XactCallback, XactEvent } from '../../../include/access/xact.ts';
import type { ReplOriginId, XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { XLogReaderState } from '../../../include/access/xlogreader.ts';
import type { CommandId, LocalTransactionId, SubTransactionId, TransactionId } from '../../../include/c.ts';
import type { TimestampTz } from '../../../include/datatype/timestamp.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { ResourceOwnerData } from '../../../include/utils/resowner.ts';

export const SerializedTransactionStateHeaderSize = 32;

/** transaction states - transaction state from server perspective */

export const TRANS_DEFAULT: number = 0;
export const TRANS_START: number = 1;
export const TRANS_INPROGRESS: number = 2;
export const TRANS_COMMIT: number = 3;
export const TRANS_ABORT: number = 4;
export const TRANS_PREPARE: number = 5;

/**
 * transaction block states - transaction state of client queries
 *
 * Note: the subtransaction states are used only for non-topmost
 * transactions; the others appear only in the topmost transaction.
 */

export const TBLOCK_DEFAULT: number = 0;
export const TBLOCK_STARTED: number = 1;
export const TBLOCK_BEGIN: number = 2;
export const TBLOCK_INPROGRESS: number = 3;
export const TBLOCK_IMPLICIT_INPROGRESS: number = 4;
export const TBLOCK_PARALLEL_INPROGRESS: number = 5;
export const TBLOCK_END: number = 6;
export const TBLOCK_ABORT: number = 7;
export const TBLOCK_ABORT_END: number = 8;
export const TBLOCK_ABORT_PENDING: number = 9;
export const TBLOCK_PREPARE: number = 10;
export const TBLOCK_SUBBEGIN: number = 11;
export const TBLOCK_SUBINPROGRESS: number = 12;
export const TBLOCK_SUBRELEASE: number = 13;
export const TBLOCK_SUBCOMMIT: number = 14;
export const TBLOCK_SUBABORT: number = 15;
export const TBLOCK_SUBABORT_END: number = 16;
export const TBLOCK_SUBABORT_PENDING: number = 17;
export const TBLOCK_SUBRESTART: number = 18;
export const TBLOCK_SUBABORT_RESTART: number = 19;

export type TransState = number;

export type TBlockState = number;

/**
 * transaction state structure
 *
 * Note: parallelModeLevel counts the number of unmatched EnterParallelMode
 * calls done at this transaction level.  parallelChildXact is true if any
 * upper transaction level has nonzero parallelModeLevel.
 */
export class TransactionStateData extends Struct {
  /** my FullTransactionId */
  fullTransactionId: FullTransactionId = FullTransactionId.alloc();
  /** my subxact ID */
  subTransactionId: SubTransactionId = 0;
  /** savepoint name, if any */
  name: Ptr = null;
  /** savepoint level */
  savepointLevel: number = 0;
  /** low-level state */
  state: number = 0;
  /** high-level state */
  blockState: number = 0;
  /** transaction nesting depth */
  nestingLevel: number = 0;
  /** GUC context nesting depth */
  gucNestLevel: number = 0;
  /** my xact-lifetime context */
  curTransactionContext: MemoryContextData = null;
  /** my query resources */
  curTransactionOwner: ResourceOwnerData = null;
  /** CurrentMemoryContext before xact started */
  priorContext: MemoryContextData = null;
  /** subcommitted child XIDs, in XID order */
  childXids: Arr<TransactionId> = null;
  /** # of subcommitted child XIDs */
  nChildXids: number = 0;
  /** allocated size of childXids[] */
  maxChildXids: number = 0;
  /** previous CurrentUserId setting */
  prevUser$v: Oid = 0;
  prevUser$p: Arr<Oid> = null;
  get prevUser(): Oid { const p = this.prevUser$p; return p === null ? this.prevUser$v : p[0]; }
  set prevUser(v: Oid) { const p = this.prevUser$p; if (p === null) this.prevUser$v = v; else p[0] = v; }
  get prevUser$(): Arr<Oid> { return (this.prevUser$p ??= fieldBox(this.prevUser$v, "u32")); }
  /** previous SecurityRestrictionContext */
  prevSecContext$v: number = 0;
  prevSecContext$p: Arr<number> = null;
  get prevSecContext(): number { const p = this.prevSecContext$p; return p === null ? this.prevSecContext$v : p[0]; }
  set prevSecContext(v: number) { const p = this.prevSecContext$p; if (p === null) this.prevSecContext$v = v; else p[0] = v; }
  get prevSecContext$(): Arr<number> { return (this.prevSecContext$p ??= fieldBox(this.prevSecContext$v, "i32")); }
  /** entry-time xact r/o state */
  prevXactReadOnly: boolean = false;
  /** did we start in recovery? */
  startedInRecovery: boolean = false;
  /** has xid been included in WAL record? */
  didLogXid: boolean = false;
  /** Enter/ExitParallelMode counter */
  parallelModeLevel: number = 0;
  /** is any parent transaction parallel? */
  parallelChildXact: boolean = false;
  /** start a new block after this one */
  chain: boolean = false;
  /** for a subxact: is top-level XID logged? */
  topXidLogged: boolean = false;
  /** back link to parent */
  parent: TransactionStateData = null;
  $copy(s: any): void { this.fullTransactionId.$set(s.fullTransactionId); this.subTransactionId = s.subTransactionId; this.name = s.name; this.savepointLevel = s.savepointLevel; this.state = s.state; this.blockState = s.blockState; this.nestingLevel = s.nestingLevel; this.gucNestLevel = s.gucNestLevel; this.curTransactionContext = s.curTransactionContext; this.curTransactionOwner = s.curTransactionOwner; this.priorContext = s.priorContext; this.childXids = s.childXids; this.nChildXids = s.nChildXids; this.maxChildXids = s.maxChildXids; this.prevUser = s.prevUser; this.prevSecContext = s.prevSecContext; this.prevXactReadOnly = s.prevXactReadOnly; this.startedInRecovery = s.startedInRecovery; this.didLogXid = s.didLogXid; this.parallelModeLevel = s.parallelModeLevel; this.parallelChildXact = s.parallelChildXact; this.chain = s.chain; this.topXidLogged = s.topXidLogged; this.parent = s.parent; }
  $clear(): void { memset(this.fullTransactionId, 0, FullTransactionId.$size); this.subTransactionId = 0; this.name = null; this.savepointLevel = 0; this.state = 0; this.blockState = 0; this.nestingLevel = 0; this.gucNestLevel = 0; this.curTransactionContext = null; this.curTransactionOwner = null; this.priorContext = null; this.childXids = null; this.nChildXids = 0; this.maxChildXids = 0; this.prevUser = 0; this.prevSecContext = 0; this.prevXactReadOnly = false; this.startedInRecovery = false; this.didLogXid = false; this.parallelModeLevel = 0; this.parallelChildXact = false; this.chain = false; this.topXidLogged = false; this.parent = null; }
  static at(p: TransactionStateData, i: number): TransactionStateData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 120;
  static $layout: Layout = [["fullTransactionId", 0, "mem", 0, () => FullTransactionId], ["subTransactionId", 8, "u32", 0], ["name", 16, "ptr", 0], ["savepointLevel", 24, "i32", 0], ["state", 28, "e32", 0], ["blockState", 32, "e32", 0], ["nestingLevel", 36, "i32", 0], ["gucNestLevel", 40, "i32", 0], ["curTransactionContext", 48, "ptr", 0], ["curTransactionOwner", 56, "ptr", 0], ["priorContext", 64, "ptr", 0], ["childXids", 72, "ptr", 0], ["nChildXids", 80, "i32", 0], ["maxChildXids", 84, "i32", 0], ["prevUser", 88, "u32", 0], ["prevSecContext", 92, "i32", 0], ["prevXactReadOnly", 96, "bool", 0], ["startedInRecovery", 97, "bool", 0], ["didLogXid", 98, "bool", 0], ["parallelModeLevel", 100, "i32", 0], ["parallelChildXact", 104, "bool", 0], ["chain", 105, "bool", 0], ["topXidLogged", 106, "bool", 0], ["parent", 112, "ptr", 0]];
}

/**
 * Serialized representation used to transmit transaction state to parallel
 * workers through shared memory.
 */
export class SerializedTransactionState extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get xactIsoLevel(): number { return this.$m.getI32(this.$o); }
  set xactIsoLevel(v: number) { this.$m.setI32(this.$o, v); }
  get xactDeferrable(): boolean { return this.$m.getBool(this.$o + 4); }
  set xactDeferrable(v: boolean) { this.$m.setBool(this.$o + 4, v); }
  get topFullTransactionId(): FullTransactionId { return new FullTransactionId(this.$m, this.$o + 8); }
  set topFullTransactionId(v: FullTransactionId) { this.topFullTransactionId.$set(v); }
  get currentFullTransactionId(): FullTransactionId { return new FullTransactionId(this.$m, this.$o + 16); }
  set currentFullTransactionId(v: FullTransactionId) { this.currentFullTransactionId.$set(v); }
  get currentCommandId(): CommandId { return this.$m.getU32(this.$o + 24); }
  set currentCommandId(v: CommandId) { this.$m.setU32(this.$o + 24, v); }
  get nParallelCurrentXids(): number { return this.$m.getI32(this.$o + 28); }
  set nParallelCurrentXids(v: number) { this.$m.setI32(this.$o + 28, v); }
  parallelCurrentXids$at(i: number): TransactionId { return this.$m.getU32(this.$o + 32 + i * 4); }
  parallelCurrentXids$put(i: number, v: TransactionId): TransactionId { this.$m.setU32(this.$o + 32 + i * 4, v); return v; }
  get parallelCurrentXids(): Arr<TransactionId> { return arrIn(this.$m, this.$o + 32, "u32", -1) as any; }
  set parallelCurrentXids(v: Arr<TransactionId>) { setArr(this.parallelCurrentXids, v, -1); }
  static of(p: any): SerializedTransactionState { return p === null || p.constructor === SerializedTransactionState ? p : p.$m !== undefined ? new SerializedTransactionState(p.$m, p.$o) : asView(SerializedTransactionState, p); }
  static at(p: Ptr, i: number): SerializedTransactionState { return new SerializedTransactionState(p.$m, p.$o + i * 32); }
  static from(p: Ptr, n: number): SerializedTransactionState { return new SerializedTransactionState(p.$m, p.$o + n); }
  static alloc(n: number = 32): SerializedTransactionState { const o = reserve(n); return new SerializedTransactionState(reserved, o); }
  static palloc(n: number = 32): SerializedTransactionState { const o = allocator.take(allocator.current(), n); return new SerializedTransactionState(reserved, o); }
  static $size = 32;
}

/** List of add-on start- and end-of-xact callbacks */
export class XactCallbackItem extends Struct {
  next: XactCallbackItem = null;
  callback: XactCallback = null;
  arg: any = null;
  $copy(s: any): void { this.next = s.next; this.callback = s.callback; this.arg = s.arg; }
  $clear(): void { this.next = null; this.callback = null; this.arg = null; }
  static at(p: XactCallbackItem, i: number): XactCallbackItem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["next", 0, "ptr", 0], ["callback", 8, "ptr", 0], ["arg", 16, "ptr", 0]];
}

/** List of add-on start- and end-of-subxact callbacks */
export class SubXactCallbackItem extends Struct {
  next: SubXactCallbackItem = null;
  callback: SubXactCallback = null;
  arg: any = null;
  $copy(s: any): void { this.next = s.next; this.callback = s.callback; this.arg = s.arg; }
  $clear(): void { this.next = null; this.callback = null; this.arg = null; }
  static at(p: SubXactCallbackItem, i: number): SubXactCallbackItem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["next", 0, "ptr", 0], ["callback", 8, "ptr", 0], ["arg", 16, "ptr", 0]];
}

/** For error reports. */
const $c = 'xact.c';

// User-tweakable parameters
export let DefaultXactIsoLevel: number = XACT_READ_COMMITTED;
export function set_DefaultXactIsoLevel(v: number): number { return (DefaultXactIsoLevel = v); }

export let XactIsoLevel: number = XACT_READ_COMMITTED;
export function set_XactIsoLevel(v: number): number { return (XactIsoLevel = v); }

export let DefaultXactReadOnly: boolean = false;
export function set_DefaultXactReadOnly(v: boolean): boolean { return (DefaultXactReadOnly = v); }

export let XactReadOnly: boolean = false;
export function set_XactReadOnly(v: boolean): boolean { return (XactReadOnly = v); }

export let DefaultXactDeferrable: boolean = false;
export function set_DefaultXactDeferrable(v: boolean): boolean { return (DefaultXactDeferrable = v); }

export let XactDeferrable: boolean = false;
export function set_XactDeferrable(v: boolean): boolean { return (XactDeferrable = v); }

export let synchronous_commit: number = SYNCHRONOUS_COMMIT_ON;
export function set_synchronous_commit(v: number): number { return (synchronous_commit = v); }

// CheckXidAlive is a xid value pointing to a possibly ongoing (sub)
// transaction.  Currently, it is used in logical decoding.  It's possible
// that such transactions can get aborted while the decoding is ongoing in
// which case we skip decoding that particular transaction.  To ensure that we
// check whether the CheckXidAlive is aborted after fetching the tuple from
// system tables.  We also ensure that during logical decoding we never
// directly access the tableam or heap APIs because we are checking for the
// concurrent aborts only in systable_* APIs.
export let CheckXidAlive: TransactionId = InvalidTransactionId;
export function set_CheckXidAlive(v: TransactionId): TransactionId { return (CheckXidAlive = v); }

export let bsysscan: boolean = false;
export function set_bsysscan(v: boolean): boolean { return (bsysscan = v); }

// When running as a parallel worker, we place only a single
// TransactionStateData on the parallel worker's state stack, and the XID
// reflected there will be that of the *innermost* currently-active
// subtransaction in the backend that initiated parallelism.  However,
// GetTopTransactionId() and TransactionIdIsCurrentTransactionId()
// need to return the same answers in the parallel worker as they would have
// in the user backend, so we need some additional bookkeeping.
//
// XactTopFullTransactionId stores the XID of our toplevel transaction, which
// will be the same as TopTransactionStateData.fullTransactionId in an
// ordinary backend; but in a parallel backend, which does not have the entire
// transaction state, it will instead be copied from the backend that started
// the parallel operation.
//
// nParallelCurrentXids will be 0 and ParallelCurrentXids NULL in an ordinary
// backend, but in a parallel backend, nParallelCurrentXids will contain the
// number of XIDs that need to be considered current, and ParallelCurrentXids
// will contain the XIDs themselves.  This includes all XIDs that were current
// or sub-committed in the parent at the time the parallel operation began.
// The XIDs are stored sorted in numerical order (not logical order) to make
// lookups as fast as possible.
export const XactTopFullTransactionId: FullTransactionId = struct(FullTransactionId, { value: 0n });

export let nParallelCurrentXids: number = 0;
export function set_nParallelCurrentXids(v: number): number { return (nParallelCurrentXids = v); }

export let ParallelCurrentXids: Arr<TransactionId> = null;
export function set_ParallelCurrentXids(v: Arr<TransactionId>): Arr<TransactionId> { return (ParallelCurrentXids = v); }

// Miscellaneous flag bits to record events which occur on the top level
// transaction. These flags are only persisted in MyXactFlags and are intended
// so we remember to do certain things later on in the transaction. This is
// globally accessible, so can be set from anywhere in the code that requires
// recording flags.
export let MyXactFlags: number = 0;
export function set_MyXactFlags(v: number): number { return (MyXactFlags = v); }

// transaction states - transaction state from server perspective
// idle
// transaction starting
// inside a valid transaction
// commit in progress
// abort in progress
// prepare in progress
// transaction block states - transaction state of client queries
//
// Note: the subtransaction states are used only for non-topmost
// transactions; the others appear only in the topmost transaction.
// not-in-transaction-block states
// idle
// running single-query transaction
// transaction block states
// starting transaction block
// live transaction
// live transaction after implicit BEGIN
// live transaction inside parallel worker
// COMMIT received
// failed xact, awaiting ROLLBACK
// failed xact, ROLLBACK received
// live xact, ROLLBACK received
// live xact, PREPARE received
// subtransaction states
// starting a subtransaction
// live subtransaction
// RELEASE received
// COMMIT received while TBLOCK_SUBINPROGRESS
// failed subxact, awaiting ROLLBACK
// failed subxact, ROLLBACK received
// live subxact, ROLLBACK received
// live subxact, ROLLBACK TO received
// failed subxact, ROLLBACK TO received
// transaction state structure
//
// Note: parallelModeLevel counts the number of unmatched EnterParallelMode
// calls done at this transaction level.  parallelChildXact is true if any
// upper transaction level has nonzero parallelModeLevel.
// my FullTransactionId
// my subxact ID
// savepoint name, if any
// savepoint level
// low-level state
// high-level state
// transaction nesting depth
// GUC context nesting depth
// my xact-lifetime context
// my query resources
// CurrentMemoryContext before xact started
// subcommitted child XIDs, in XID order
// # of subcommitted child XIDs
// allocated size of childXids[]
// previous CurrentUserId setting
// previous SecurityRestrictionContext
// entry-time xact r/o state
// did we start in recovery?
// has xid been included in WAL record?
// Enter/ExitParallelMode counter
// is any parent transaction parallel?
// start a new block after this one
// for a subxact: is top-level XID logged?
// back link to parent
// Serialized representation used to transmit transaction state to parallel
// workers through shared memory.
// The size of SerializedTransactionState, not including the final array.
// CurrentTransactionState always points to the current transaction state
// block.  It will point to TopTransactionStateData when not in a
// transaction at all, or when in a top-level transaction.
export const TopTransactionStateData: TransactionStateData = struct(TransactionStateData, { state: TRANS_DEFAULT, blockState: TBLOCK_DEFAULT, topXidLogged: false });

// unreportedXids holds XIDs of all subtransactions that have not yet been
// reported in an XLOG_XACT_ASSIGNMENT record.
export let nUnreportedXids: number = 0;
export function set_nUnreportedXids(v: number): number { return (nUnreportedXids = v); }

export const unreportedXids: Arr<TransactionId> = numbers(Uint32Array, 64);

export let CurrentTransactionState: TransactionStateData = TopTransactionStateData;
export function set_CurrentTransactionState(v: TransactionStateData): TransactionStateData { return (CurrentTransactionState = v); }

// The subtransaction ID and command ID assignment counters are global
// to a whole transaction, so we do not keep them in the state stack.
export let currentSubTransactionId: SubTransactionId = 0;
export function set_currentSubTransactionId(v: SubTransactionId): SubTransactionId { return (currentSubTransactionId = v); }

export let currentCommandId: CommandId = 0;
export function set_currentCommandId(v: CommandId): CommandId { return (currentCommandId = v); }

export let currentCommandIdUsed: boolean = false;
export function set_currentCommandIdUsed(v: boolean): boolean { return (currentCommandIdUsed = v); }

// xactStartTimestamp is the value of transaction_timestamp().
// stmtStartTimestamp is the value of statement_timestamp().
// xactStopTimestamp is the time at which we log a commit / abort WAL record,
// or if that was skipped, the time of the first subsequent
// GetCurrentTransactionStopTimestamp() call.
//
// These do not change as we enter and exit subtransactions, so we don't
// keep them inside the TransactionState stack.
export let xactStartTimestamp: TimestampTz = 0n;
export function set_xactStartTimestamp(v: TimestampTz): TimestampTz { return (xactStartTimestamp = v); }

export let stmtStartTimestamp: TimestampTz = 0n;
export function set_stmtStartTimestamp(v: TimestampTz): TimestampTz { return (stmtStartTimestamp = v); }

export let xactStopTimestamp: TimestampTz = 0n;
export function set_xactStopTimestamp(v: TimestampTz): TimestampTz { return (xactStopTimestamp = v); }

// GID to be used for preparing the current transaction.  This is also
// global to a whole transaction, so we don't keep it in the state stack.
export let prepareGID: Ptr = null;
export function set_prepareGID(v: Ptr): Ptr { return (prepareGID = v); }

// Some commands want to force synchronous commit.
export let forceSyncCommit: boolean = false;
export function set_forceSyncCommit(v: boolean): boolean { return (forceSyncCommit = v); }

// Flag for logging statements in a transaction.
export let xact_is_sampled: boolean = false;
export function set_xact_is_sampled(v: boolean): boolean { return (xact_is_sampled = v); }

// Private context for transaction-abort work --- we reserve space for this
// at startup to ensure that AbortTransaction and AbortSubTransaction can work
// when we've run out of memory.
export let TransactionAbortContext: MemoryContextData = null;
export function set_TransactionAbortContext(v: MemoryContextData): MemoryContextData { return (TransactionAbortContext = v); }

// List of add-on start- and end-of-xact callbacks
export let Xact_callbacks: XactCallbackItem = null;
export function set_Xact_callbacks(v: XactCallbackItem): XactCallbackItem { return (Xact_callbacks = v); }

// List of add-on start- and end-of-subxact callbacks
export let SubXact_callbacks: SubXactCallbackItem = null;
export function set_SubXact_callbacks(v: SubXactCallbackItem): SubXactCallbackItem { return (SubXact_callbacks = v); }

// local function prototypes

// transaction state accessors

/**
 * IsTransactionState
 *
 * This returns true if we are inside a valid transaction; that is,
 * it is safe to initiate database access, take heavyweight locks, etc.
 */
export function IsTransactionState(): boolean {
  const s: TransactionStateData = CurrentTransactionState;
  // TRANS_DEFAULT and TRANS_ABORT are obviously unsafe states.  However, we
  // also reject the startup/shutdown states TRANS_START, TRANS_COMMIT,
  // TRANS_PREPARE since it might be too soon or too late within those
  // transition states to do anything interesting.  Hence, the only "valid"
  // state is TRANS_INPROGRESS.
  return s.state === TRANS_INPROGRESS;
}

/**
 * IsAbortedTransactionBlockState
 *
 * This returns true if we are within an aborted transaction block.
 */
export function IsAbortedTransactionBlockState(): boolean {
  const s: TransactionStateData = CurrentTransactionState;
  if (s.blockState === TBLOCK_ABORT || s.blockState === TBLOCK_SUBABORT) {
    return true;
  }
  return false;
}

/**
 * GetTopTransactionId
 *
 * This will return the XID of the main transaction, assigning one if
 * it's not yet set.  Be careful to call this only inside a valid xact.
 */
export function GetTopTransactionId(): TransactionId {
  if (!(Number(BigInt.asUintN(32, XactTopFullTransactionId.value)) !== 0)) {
    AssignTransactionId(TopTransactionStateData);
  }
  return Number(BigInt.asUintN(32, XactTopFullTransactionId.value));
}

/**
 * GetTopTransactionIdIfAny
 *
 * This will return the XID of the main transaction, if one is assigned.
 * It will return InvalidTransactionId if we are not currently inside a
 * transaction, or inside a transaction that hasn't yet been assigned an XID.
 */
export function GetTopTransactionIdIfAny(): TransactionId {
  return Number(BigInt.asUintN(32, XactTopFullTransactionId.value));
}

/**
 * GetCurrentTransactionId
 *
 * This will return the XID of the current transaction (main or sub
 * transaction), assigning one if it's not yet set.  Be careful to call this
 * only inside a valid xact.
 */
export function GetCurrentTransactionId(): TransactionId {
  const s: TransactionStateData = CurrentTransactionState;
  if (!(Number(BigInt.asUintN(32, s.fullTransactionId.value)) !== 0)) {
    AssignTransactionId(s);
  }
  return Number(BigInt.asUintN(32, s.fullTransactionId.value));
}

/**
 * GetCurrentTransactionIdIfAny
 *
 * This will return the XID of the current sub xact, if one is assigned.
 * It will return InvalidTransactionId if we are not currently inside a
 * transaction, or inside a transaction that hasn't been assigned an XID yet.
 */
export function GetCurrentTransactionIdIfAny(): TransactionId {
  return Number(BigInt.asUintN(32, CurrentTransactionState.fullTransactionId.value));
}

/**
 * GetTopFullTransactionId
 *
 * This will return the FullTransactionId of the main transaction, assigning
 * one if it's not yet set.  Be careful to call this only inside a valid xact.
 */
export function GetTopFullTransactionId(): FullTransactionId {
  if (!(Number(BigInt.asUintN(32, XactTopFullTransactionId.value)) !== 0)) {
    AssignTransactionId(TopTransactionStateData);
  }
  return setPlain(FullTransactionId.alloc(), XactTopFullTransactionId, 8);
}

/**
 * GetTopFullTransactionIdIfAny
 *
 * This will return the FullTransactionId of the main transaction, if one is
 * assigned.  It will return InvalidFullTransactionId if we are not currently
 * inside a transaction, or inside a transaction that hasn't yet been assigned
 * one.
 */
export function GetTopFullTransactionIdIfAny(): FullTransactionId {
  return setPlain(FullTransactionId.alloc(), XactTopFullTransactionId, 8);
}

/**
 * GetCurrentFullTransactionId
 *
 * This will return the FullTransactionId of the current transaction (main or
 * sub transaction), assigning one if it's not yet set.  Be careful to call
 * this only inside a valid xact.
 */
export function GetCurrentFullTransactionId(): FullTransactionId {
  const s: TransactionStateData = CurrentTransactionState;
  if (!(Number(BigInt.asUintN(32, s.fullTransactionId.value)) !== 0)) {
    AssignTransactionId(s);
  }
  return setPlain(FullTransactionId.alloc(), s.fullTransactionId, 8);
}

/**
 * GetCurrentFullTransactionIdIfAny
 *
 * This will return the FullTransactionId of the current sub xact, if one is
 * assigned.  It will return InvalidFullTransactionId if we are not currently
 * inside a transaction, or inside a transaction that hasn't been assigned one
 * yet.
 */
export function GetCurrentFullTransactionIdIfAny(): FullTransactionId {
  return setPlain(FullTransactionId.alloc(), CurrentTransactionState.fullTransactionId, 8);
}

/**
 * MarkCurrentTransactionIdLoggedIfAny
 *
 * Remember that the current xid - if it is assigned - now has been wal logged.
 */
export function MarkCurrentTransactionIdLoggedIfAny(): void {
  if (Number(BigInt.asUintN(32, CurrentTransactionState.fullTransactionId.value)) !== 0) {
    CurrentTransactionState.didLogXid = true;
  }
}

/**
 * IsSubxactTopXidLogPending
 *
 * This is used to decide whether we need to WAL log the top-level XID for
 * operation in a subtransaction.  We require that for logical decoding, see
 * LogicalDecodingProcessRecord.
 *
 * This returns true if effective_wal_level is logical and we are inside
 * a valid subtransaction, for which the assignment was not yet written to
 * any WAL record.
 */
export function IsSubxactTopXidLogPending(): boolean {
  // check whether it is already logged
  if (CurrentTransactionState.topXidLogged) {
    return false;
  }
  // effective_wal_level has to be logical
  if (!(wal_level >= WAL_LEVEL_LOGICAL || XLogLogicalInfo)) {
    return false;
  }
  // we need to be in a transaction state
  if (!IsTransactionState()) {
    return false;
  }
  // it has to be a subtransaction
  if (!IsSubTransaction()) {
    return false;
  }
  // the subtransaction has to have a XID assigned
  if (GetCurrentTransactionIdIfAny() === 0) {
    return false;
  }
  return true;
}

/**
 * MarkSubxactTopXidLogged
 *
 * Remember that the top transaction id for the current subtransaction is WAL
 * logged now.
 */
export function MarkSubxactTopXidLogged(): void {
  CurrentTransactionState.topXidLogged = true;
}

/**
 * GetStableLatestTransactionId
 *
 * Get the transaction's XID if it has one, else read the next-to-be-assigned
 * XID.  Once we have a value, return that same value for the remainder of the
 * current transaction.  This is meant to provide the reference point for the
 * age(xid) function, but might be useful for other maintenance tasks as well.
 */
let GetStableLatestTransactionId$lxid: LocalTransactionId = InvalidLocalTransactionId;
let GetStableLatestTransactionId$stablexid: TransactionId = InvalidTransactionId;

export function GetStableLatestTransactionId(): TransactionId {
  if (GetStableLatestTransactionId$lxid !== MyProc.$m.getU32(MyProc.$o + 56 /* vxid.lxid */)) {
    GetStableLatestTransactionId$lxid = MyProc.$m.getU32(MyProc.$o + 56 /* vxid.lxid */);
    GetStableLatestTransactionId$stablexid = GetTopTransactionIdIfAny();
    if (GetStableLatestTransactionId$stablexid === 0) {
      GetStableLatestTransactionId$stablexid = ReadNextTransactionId();
    }
  }
  return GetStableLatestTransactionId$stablexid;
}

/**
 * AssignTransactionId
 *
 * Assigns a new permanent FullTransactionId to the given TransactionState.
 * We do not assign XIDs to transactions until/unless this is called.
 * Also, any parent TransactionStates that don't yet have XIDs are assigned
 * one; this maintains the invariant that a child transaction has an XID
 * following its parent's.
 */
export function AssignTransactionId(s: TransactionStateData): void {
  const isSubXact: boolean = s.parent !== null;
  let currentOwner: ResourceOwnerData = null;
  let log_unknown_top: boolean = false;
  // Assert that caller didn't screw up
  // Workers synchronize transaction state at the beginning of each parallel
  // operation, so we can't account for new XIDs at this point.
  if (IsInParallelMode() || ParallelWorkerNumber >= 0) {
    throw ereport(21, $c, 653, 'AssignTransactionId')(errcode(322), errmsg("cannot assign transaction IDs during a parallel operation"));
  }
  // Ensure parent(s) have XIDs, so that a child always has an XID later
  // than its parent.  Mustn't recurse here, or we might get a stack
  // overflow if we're at the bottom of a huge stack of subtransactions none
  // of which have XIDs yet.
  if (isSubXact && !(Number(BigInt.asUintN(32, s.parent.fullTransactionId.value)) !== 0)) {
    let p: TransactionStateData = s.parent;
    let parents: Arr<TransactionStateData> = null;
    let parentOffset: number = 0;
    parents = newArray(s.nestingLevel, null);
    while (p !== null && !(Number(BigInt.asUintN(32, p.fullTransactionId.value)) !== 0)) {
      parents[parentOffset++] = p;
      p = p.parent;
    }
    // This is technically a recursive call, but the recursion will never
    // be more than one layer deep.
    while (parentOffset !== 0) {
      AssignTransactionId(parents[--parentOffset]);
    }
    pfree(parents);
  }
  // When effective_wal_level is logical, guarantee that a subtransaction's
  // xid can only be seen in the WAL stream if its toplevel xid has been
  // logged before. If necessary we log an xact_assignment record with fewer
  // than PGPROC_MAX_CACHED_SUBXIDS. Note that it is fine if didLogXid isn't
  // set for a transaction even though it appears in a WAL record, we just
  // might superfluously log something. That can happen when an xid is
  // included somewhere inside a wal record, but not in XLogRecord->xl_xid,
  // like in xl_standby_locks.
  if (isSubXact && (wal_level >= WAL_LEVEL_LOGICAL || XLogLogicalInfo) && !TopTransactionStateData.didLogXid) {
    log_unknown_top = true;
  }
  // Generate a new FullTransactionId and record its xid in PGPROC and
  // pg_subtrans.
  //
  // NB: we must make the subtrans entry BEFORE the Xid appears anywhere in
  // shared storage other than PGPROC; because if there's no room for it in
  // PGPROC, the subtrans entry is needed to ensure that other backends see
  // the Xid as "running".  See GetNewTransactionId.
  setPlain(s.fullTransactionId, GetNewTransactionId(isSubXact), 8);
  if (!isSubXact) {
    setPlain(XactTopFullTransactionId, s.fullTransactionId, 8);
  }
  if (isSubXact) {
    SubTransSetParent(Number(BigInt.asUintN(32, s.fullTransactionId.value)), Number(BigInt.asUintN(32, s.parent.fullTransactionId.value)));
  }
  // If it's a top-level transaction, the predicate locking system needs to
  // be told about it too.
  if (!isSubXact) {
    RegisterPredicateLockingXid(Number(BigInt.asUintN(32, s.fullTransactionId.value)));
  }
  // Acquire lock on the transaction XID.  (We assume this cannot block.) We
  // have to ensure that the lock is assigned to the transaction's own
  // ResourceOwner.
  currentOwner = CurrentResourceOwner;
  set_CurrentResourceOwner(s.curTransactionOwner);
  XactLockTableInsert(Number(BigInt.asUintN(32, s.fullTransactionId.value)));
  set_CurrentResourceOwner(currentOwner);
  // Every PGPROC_MAX_CACHED_SUBXIDS assigned transaction ids within each
  // top-level transaction we issue a WAL record for the assignment. We
  // include the top-level xid and all the subxids that have not yet been
  // reported using XLOG_XACT_ASSIGNMENT records.
  //
  // This is required to limit the amount of shared memory required in a hot
  // standby server to keep track of in-progress XIDs. See notes for
  // RecordKnownAssignedTransactionIds().
  //
  // We don't keep track of the immediate parent of each subxid, only the
  // top-level transaction that each subxact belongs to. This is correct in
  // recovery only because aborted subtransactions are separately WAL
  // logged.
  //
  // This is correct even for the case where several levels above us didn't
  // have an xid assigned as we recursed up to them beforehand.
  if (isSubXact && wal_level >= WAL_LEVEL_REPLICA) {
    unreportedXids[nUnreportedXids] = Number(BigInt.asUintN(32, s.fullTransactionId.value));
    nUnreportedXids++;
    // ensure this test matches similar one in
    // RecoverPreparedTransactions()
    if (nUnreportedXids >= PGPROC_MAX_CACHED_SUBXIDS || log_unknown_top) {
      const xlrec = xl_xact_assignment.alloc();
      // xtop is always set by now because we recurse up transaction
      // stack to the highest unassigned xid and then come back down
      xlrec.xtop = GetTopTransactionId();
      xlrec.nsubxacts = nUnreportedXids;
      XLogBeginInsert();
      XLogRegisterData(xlrec, MinSizeOfXactAssignment);
      XLogRegisterData(typed(unreportedXids, "u32"), nUnreportedXids * 4 >>> 0);
      XLogInsert(RM_XACT_ID, XLOG_XACT_ASSIGNMENT);
      nUnreportedXids = 0;
      // mark top, not current xact as having been logged
      TopTransactionStateData.didLogXid = true;
    }
  }
}

/** GetCurrentSubTransactionId */
export function GetCurrentSubTransactionId(): SubTransactionId {
  const s: TransactionStateData = CurrentTransactionState;
  return s.subTransactionId;
}

/**
 * SubTransactionIsActive
 *
 * Test if the specified subxact ID is still active.  Note caller is
 * responsible for checking whether this ID is relevant to the current xact.
 */
export function SubTransactionIsActive(subxid: SubTransactionId): boolean {
  let s: TransactionStateData = null;
  for (s = CurrentTransactionState; s !== null; s = s.parent) {
    if (s.state === TRANS_ABORT) {
      continue;
    }
    if (s.subTransactionId === subxid) {
      return true;
    }
  }
  return false;
}

/**
 * GetCurrentCommandId
 *
 * "used" must be true if the caller intends to use the command ID to mark
 * inserted/updated/deleted tuples.  false means the ID is being fetched
 * for read-only purposes (ie, as a snapshot validity cutoff).  See
 * CommandCounterIncrement() for discussion.
 */
export function GetCurrentCommandId(used: boolean): CommandId {
  // this is global to a transaction, not subtransaction-local
  if (used) {
    // Forbid setting currentCommandIdUsed in a parallel worker, because
    // we have no provision for communicating this back to the leader.  We
    // could relax this restriction when currentCommandIdUsed was already
    // true at the start of the parallel operation.
    if (ParallelWorkerNumber >= 0) {
      throw ereport(21, $c, 844, 'GetCurrentCommandId')(errcode(322), errmsg("cannot modify data in a parallel worker"));
    }
    currentCommandIdUsed = true;
  }
  return currentCommandId;
}

/**
 * SetParallelStartTimestamps
 *
 * In a parallel worker, we should inherit the parent transaction's
 * timestamps rather than setting our own.  The parallel worker
 * infrastructure must call this to provide those values before
 * calling StartTransaction() or SetCurrentStatementStartTimestamp().
 */
export function SetParallelStartTimestamps(xact_ts: TimestampTz, stmt_ts: TimestampTz): void {
  xactStartTimestamp = xact_ts;
  stmtStartTimestamp = stmt_ts;
}

/** GetCurrentTransactionStartTimestamp */
export function GetCurrentTransactionStartTimestamp(): TimestampTz {
  return xactStartTimestamp;
}

/** GetCurrentStatementStartTimestamp */
export function GetCurrentStatementStartTimestamp(): TimestampTz {
  return stmtStartTimestamp;
}

/**
 * GetCurrentTransactionStopTimestamp
 *
 * If the transaction stop time hasn't already been set, which can happen if
 * we decided we don't need to log an XLOG record, set xactStopTimestamp.
 */
export function GetCurrentTransactionStopTimestamp(): TimestampTz {
  const s: TransactionStateData = CurrentTransactionState;
  // should only be called after commit / abort processing
  if (xactStopTimestamp === 0n) {
    xactStopTimestamp = GetCurrentTimestamp();
  }
  return xactStopTimestamp;
}

/**
 * SetCurrentStatementStartTimestamp
 *
 * In a parallel worker, this should already have been provided by a call
 * to SetParallelStartTimestamps().
 */
export function SetCurrentStatementStartTimestamp(): void {
  if (!(ParallelWorkerNumber >= 0)) {
    stmtStartTimestamp = GetCurrentTimestamp();
  } else {
  }
}

/**
 * GetCurrentTransactionNestLevel
 *
 * Note: this will return zero when not inside any transaction, one when
 * inside a top-level transaction, etc.
 */
export function GetCurrentTransactionNestLevel(): number {
  const s: TransactionStateData = CurrentTransactionState;
  return s.nestingLevel;
}

/** TransactionIdIsCurrentTransactionId */
export function TransactionIdIsCurrentTransactionId(xid: TransactionId): boolean {
  let s: TransactionStateData = null;
  // We always say that BootstrapTransactionId is "not my transaction ID"
  // even when it is (ie, during bootstrap).  Along with the fact that
  // transam.c always treats BootstrapTransactionId as already committed,
  // this causes the heapam_visibility.c routines to see all tuples as
  // committed, which is what we need during bootstrap.  (Bootstrap mode
  // only inserts tuples, it never updates or deletes them, so all tuples
  // can be presumed good immediately.)
  //
  // Likewise, InvalidTransactionId and FrozenTransactionId are certainly
  // not my transaction ID, so we can just return "false" immediately for
  // any non-normal XID.
  if (!(xid >= 3)) {
    return false;
  }
  if (xid === GetTopTransactionIdIfAny()) {
    return true;
  }
  // In parallel workers, the XIDs we must consider as current are stored in
  // ParallelCurrentXids rather than the transaction-state stack.  Note that
  // the XIDs in this array are sorted numerically rather than according to
  // transactionIdPrecedes order.
  if (nParallelCurrentXids > 0) {
    let low: number = 0;
    let high: number = 0;
    low = 0;
    high = nParallelCurrentXids - 1;
    while (low <= high) {
      let middle: number = 0;
      let probe: TransactionId = 0;
      middle = low + Math.trunc((high - low) / 2);
      probe = ParallelCurrentXids[middle];
      if (probe === xid) {
        return true;
      } else if (probe < xid) {
        low = middle + 1;
      } else {
        high = middle - 1;
      }
    }
    return false;
  }
  // We will return true for the Xid of the current subtransaction, any of
  // its subcommitted children, any of its parents, or any of their
  // previously subcommitted children.  However, a transaction being aborted
  // is no longer "current", even though it may still have an entry on the
  // state stack.
  for (s = CurrentTransactionState; s !== null; s = s.parent) {
    let low: number = 0;
    let high: number = 0;
    if (s.state === TRANS_ABORT) {
      continue;
    }
    if (!(Number(BigInt.asUintN(32, s.fullTransactionId.value)) !== 0)) {
      continue;
    }
    // it can't have any child XIDs either
    if (xid === Number(BigInt.asUintN(32, s.fullTransactionId.value))) {
      return true;
    }
    // As the childXids array is ordered, we can use binary search
    low = 0;
    high = s.nChildXids - 1;
    while (low <= high) {
      let middle: number = 0;
      let probe: TransactionId = 0;
      middle = low + Math.trunc((high - low) / 2);
      probe = s.childXids[middle];
      if (probe === xid) {
        return true;
      } else if (TransactionIdPrecedes(probe, xid)) {
        low = middle + 1;
      } else {
        high = middle - 1;
      }
    }
  }
  return false;
}

/**
 * TransactionStartedDuringRecovery
 *
 * Returns true if the current transaction started while recovery was still
 * in progress. Recovery might have ended since so RecoveryInProgress() might
 * return false already.
 */
export function TransactionStartedDuringRecovery(): boolean {
  return CurrentTransactionState.startedInRecovery;
}

/**
 * GetTopReadOnlyTransactionNestLevel
 *
 * Note: this will return zero when not inside any transaction or when neither
 * a top-level transaction nor subtransactions are read-only, one when the
 * top-level transaction is read-only, two when one level of subtransaction is
 * read-only, etc.
 *
 * Note: subtransactions of the topmost read-only transaction are also
 * read-only, because they inherit read-only mode from the transaction, and
 * thus can't change to read-write mode (see check_transaction_read_only).
 */
export function GetTopReadOnlyTransactionNestLevel(): number {
  let s: TransactionStateData = CurrentTransactionState;
  if (!XactReadOnly) {
    return 0;
  }
  while (s.nestingLevel > 1) {
    if (!s.prevXactReadOnly) {
      return s.nestingLevel;
    }
    s = s.parent;
  }
  return s.nestingLevel;
}

/** EnterParallelMode */
export function EnterParallelMode(): void {
  const s: TransactionStateData = CurrentTransactionState;
  ++s.parallelModeLevel;
}

/** ExitParallelMode */
export function ExitParallelMode(): void {
  const s: TransactionStateData = CurrentTransactionState;
  --s.parallelModeLevel;
}

/**
 * IsInParallelMode
 *
 * Are we in a parallel operation, as either the leader or a worker?  Check
 * this to prohibit operations that change backend-local state expected to
 * match across all workers.  Mere caches usually don't require such a
 * restriction.  State modified in a strict push/pop fashion, such as the
 * active snapshot stack, is often fine.
 *
 * We say we are in parallel mode if we are in a subxact of a transaction
 * that's initiated a parallel operation; for most purposes that context
 * has all the same restrictions.
 */
export function IsInParallelMode(): boolean {
  const s: TransactionStateData = CurrentTransactionState;
  return s.parallelModeLevel !== 0 || s.parallelChildXact;
}

/** CommandCounterIncrement */
export function CommandCounterIncrement(): void {
  // If the current value of the command counter hasn't been "used" to mark
  // tuples, we need not increment it, since there's no need to distinguish
  // a read-only command from others.  This helps postpone command counter
  // overflow, and keeps no-op CommandCounterIncrement operations cheap.
  if (currentCommandIdUsed) {
    // Workers synchronize transaction state at the beginning of each
    // parallel operation, so we can't account for new commands after that
    // point.
    if (IsInParallelMode() || ParallelWorkerNumber >= 0) {
      throw ereport(21, $c, 1147, 'CommandCounterIncrement')(errcode(322), errmsg("cannot start commands during a parallel operation"));
    }
    currentCommandId = (currentCommandId + 1) >>> 0;
    if (currentCommandId === InvalidCommandId) {
      currentCommandId = (currentCommandId - 1) >>> 0;
      throw ereport(21, $c, 1155, 'CommandCounterIncrement')(errcode(261), errmsg("cannot have more than 2^32-2 commands in a transaction"));
    }
    currentCommandIdUsed = false;
    // Propagate new command ID into static snapshots
    SnapshotSetCommandId(currentCommandId);
    // Make any catalog changes done by the just-completed command visible
    // in the local syscache.  We obviously don't need to do this after a
    // read-only command.  (But see hacks in inval.c to make real sure we
    // don't think a command that queued inval messages was read-only.)
    AtCCI_LocalCache();
  }
}

/**
 * ForceSyncCommit
 *
 * Interface routine to allow commands to force a synchronous commit of the
 * current top-level transaction.  Currently, two-phase commit does not
 * persist and restore this variable.  So long as all callers use
 * PreventInTransactionBlock(), that omission has no consequences.
 */
export function ForceSyncCommit(): void {
  forceSyncCommit = true;
}

// StartTransaction stuff

/** AtStart_Cache */
export function AtStart_Cache(): void {
  AcceptInvalidationMessages();
}

/** AtStart_Memory */
export function AtStart_Memory(): void {
  const s: TransactionStateData = CurrentTransactionState;
  // Remember the memory context that was active prior to transaction start.
  s.priorContext = CurrentMemoryContext;
  // If this is the first time through, create a private context for
  // AbortTransaction to work in.  By reserving some space now, we can
  // insulate AbortTransaction from out-of-memory scenarios.  Like
  // ErrorContext, we set it up with slow growth rate and a nonzero minimum
  // size, so that space will be reserved immediately.
  if (TransactionAbortContext === null) {
    TransactionAbortContext = AllocSetContextCreateInternal(TopMemoryContext, $("TransactionAbortContext"), 32768, 32768, 32768);
  }
  // Likewise, if this is the first time through, create a top-level context
  // for transaction-local data.  This context will be reset at transaction
  // end, and then re-used in later transactions.
  if (TopTransactionContext === null) {
    set_TopTransactionContext(AllocSetContextCreateInternal(TopMemoryContext, $("TopTransactionContext"), 0, 8192, 8388608));
  }
  // In a top-level transaction, CurTransactionContext is the same as
  // TopTransactionContext.
  set_CurTransactionContext(TopTransactionContext);
  s.curTransactionContext = CurTransactionContext;
  // Make the CurTransactionContext active.
  MemoryContextSwitchTo(CurTransactionContext);
}

/** AtStart_ResourceOwner */
export function AtStart_ResourceOwner(): void {
  const s: TransactionStateData = CurrentTransactionState;
  // We shouldn't have a transaction resource owner already.
  // Create a toplevel resource owner for the transaction.
  s.curTransactionOwner = ResourceOwnerCreate(null, $("TopTransaction"));
  set_TopTransactionResourceOwner(s.curTransactionOwner);
  set_CurTransactionResourceOwner(s.curTransactionOwner);
  set_CurrentResourceOwner(s.curTransactionOwner);
}

// StartSubTransaction stuff

/** AtSubStart_Memory */
export function AtSubStart_Memory(): void {
  const s: TransactionStateData = CurrentTransactionState;
  // Remember the context that was active prior to subtransaction start.
  s.priorContext = CurrentMemoryContext;
  // Create a CurTransactionContext, which will be used to hold data that
  // survives subtransaction commit but disappears on subtransaction abort.
  // We make it a child of the immediate parent's CurTransactionContext.
  set_CurTransactionContext(AllocSetContextCreateInternal(CurTransactionContext, $("CurTransactionContext"), 0, 8192, 8388608));
  s.curTransactionContext = CurTransactionContext;
  // Make the CurTransactionContext active.
  MemoryContextSwitchTo(CurTransactionContext);
}

/** AtSubStart_ResourceOwner */
export function AtSubStart_ResourceOwner(): void {
  const s: TransactionStateData = CurrentTransactionState;
  // Create a resource owner for the subtransaction.  We make it a child of
  // the immediate parent's resource owner.
  s.curTransactionOwner = ResourceOwnerCreate(s.parent.curTransactionOwner, $("SubTransaction"));
  set_CurTransactionResourceOwner(s.curTransactionOwner);
  set_CurrentResourceOwner(s.curTransactionOwner);
}

// CommitTransaction stuff

/**
 * RecordTransactionCommit
 *
 * Returns latest XID among xact and its children, or InvalidTransactionId
 * if the xact has no XID.  (We compute that here just because it's easier.)
 *
 * If you change this function, see RecordTransactionCommitPrepared also.
 */
export function RecordTransactionCommit(): TransactionId {
  let xid: TransactionId = 0;
  let markXidCommitted: boolean = false;
  let latestXid: TransactionId = 0;
  let nrels: number = 0;
  let rels = [null] as Arr<RelFileLocator>;
  let nchildren: number = 0;
  let children = [null] as Arr<Arr<TransactionId>>;
  let ndroppedstats: number = 0;
  let droppedstats = [null] as Arr<xl_xact_stats_item>;
  let nmsgs: number = 0;
  let invalMessages = [null] as Arr<SharedInvalidationMessage>;
  let RelcacheInitFileInval = [false];
  let wrote_xlog: boolean = false;
  cleanup: {
    xid = GetTopTransactionIdIfAny();
    markXidCommitted = xid !== 0;
    latestXid = InvalidTransactionId;
    ndroppedstats = 0;
    droppedstats[0] = null;
    nmsgs = 0;
    invalMessages[0] = null;
    RelcacheInitFileInval[0] = false;
    // Log pending invalidations for logical decoding of in-progress
    // transactions.  Normally for DDLs, we log this at each command end,
    // however, for certain cases where we directly update the system table
    // without a transaction block, the invalidations are not logged till this
    // time.
    if (wal_level >= WAL_LEVEL_LOGICAL || XLogLogicalInfo) {
      LogLogicalInvalidations();
    }
    // Get data needed for commit record
    nrels = smgrGetPendingDeletes(true, rels);
    nchildren = xactGetCommittedChildren(children);
    ndroppedstats = pgstat_get_transactional_drops(true, droppedstats);
    if (wal_level >= WAL_LEVEL_REPLICA) {
      nmsgs = xactGetCommittedInvalidationMessages(invalMessages, RelcacheInitFileInval);
    }
    wrote_xlog = XactLastRecEnd !== 0;
    // Load the injection point before entering the critical section
    if (testing) {
      InjectionPointLoad($("commit-before-clog-update"));
    }
    // If we haven't been assigned an XID yet, we neither can, nor do we want
    // to write a COMMIT record.
    if (!markXidCommitted) {
      // We expect that every RelationDropStorage is followed by a catalog
      // update, and hence XID assignment, so we shouldn't get here with any
      // pending deletes. Same is true for dropping stats.
      //
      // Use a real test not just an Assert to check this, since it's a bit
      // fragile.
      if (nrels !== 0 || ndroppedstats !== 0) {
        throw elog(21, $c, 1399, 'RecordTransactionCommit')("cannot commit a transaction that deleted files but has no xid");
      }
      // Can't have child XIDs either; AssignTransactionId enforces this
      // Transactions without an assigned xid can contain invalidation
      // messages.  While inplace updates do this, this is not known to be
      // necessary; see comment at inplace CacheInvalidateHeapTuple().
      // Extensions might still rely on this capability, and standbys may
      // need to process those invals.  We can't emit a commit record
      // without an xid, and we don't want to force assigning an xid,
      // because that'd be problematic for e.g. vacuum.  Hence we emit a
      // bespoke record for the invalidations. We don't want to use that in
      // case a commit record is emitted, so they happen synchronously with
      // commits (besides not wanting to emit more WAL records).
      //
      // XXX Every known use of this capability is a defect.  Since an XID
      // isn't controlling visibility of the change that prompted invals,
      // other sessions need the inval even if this transactions aborts.
      //
      // ON COMMIT DELETE ROWS does a nontransactional index_build(), which
      // queues a relcache inval, including in transactions without an xid
      // that had read the (empty) table.  Standbys don't need any ON COMMIT
      // DELETE ROWS invals, but we've not done the work to withhold them.
      if (nmsgs !== 0) {
        LogStandbyInvalidations(nmsgs, invalMessages[0], RelcacheInitFileInval[0]);
        wrote_xlog = true; // not strictly necessary
      }
      // If we didn't create XLOG entries, we're done here; otherwise we
      // should trigger flushing those entries the same as a commit record
      // would.  This will primarily happen for HOT pruning and the like; we
      // want these to be flushed to disk in due time.
      if (!wrote_xlog) {
        break cleanup;
      }
    } else {
      let replorigin: boolean = false;
      // Are we using the replication origins feature?  Or, in other words,
      // are we replaying remote actions?
      replorigin = replorigin_xact_state.origin !== InvalidReplOriginId && replorigin_xact_state.origin !== DoNotReplicateId;
      // Mark ourselves as within our "commit critical section".  This
      // forces any concurrent checkpoint to wait until we've updated
      // pg_xact.  Without this, it is possible for the checkpoint to set
      // REDO after the XLOG record but fail to flush the pg_xact update to
      // disk, leading to loss of the transaction commit if the system
      // crashes a little later.
      //
      // Note: we could, but don't bother to, set this flag in
      // RecordTransactionAbort.  That's because loss of a transaction abort
      // is noncritical; the presumption would be that it aborted, anyway.
      //
      // It's safe to change the delayChkptFlags flag of our own backend
      // without holding the ProcArrayLock, since we're the only one
      // modifying it.  This makes checkpoint's determination of which xacts
      // are delaying the checkpoint a bit fuzzy, but it doesn't matter.
      //
      // Note, it is important to get the commit timestamp after marking the
      // transaction in the commit critical section. See
      // RecordTransactionCommitPrepared.
      set_CritSectionCount((CritSectionCount + 1) >>> 0);
      MyProc.delayChkptFlags |= DELAY_CHKPT_IN_COMMIT;
      // Ensures the DELAY_CHKPT_IN_COMMIT flag write is globally visible
      // before commit time is written.
      pg_write_barrier();
      // Insert the commit XLOG record.
      XactLogCommitRecord(GetCurrentTransactionStopTimestamp(), nchildren, children[0], nrels, rels[0], ndroppedstats, droppedstats[0], nmsgs, invalMessages[0], RelcacheInitFileInval[0], MyXactFlags, InvalidTransactionId, null); // plain commit
      if (replorigin) {
        // Move LSNs forward for this replication origin
        replorigin_session_advance(replorigin_xact_state.origin_lsn, XactLastRecEnd);
      }
      // Record commit timestamp.  The value comes from plain commit
      // timestamp if there's no replication origin; otherwise, the
      // timestamp was already set in replorigin_xact_state.origin_timestamp
      // by replication.
      //
      // We don't need to WAL-log anything here, as the commit record
      // written above already contains the data.
      if (!replorigin || replorigin_xact_state.origin_timestamp === 0n) {
        replorigin_xact_state.origin_timestamp = GetCurrentTransactionStopTimestamp();
      }
      TransactionTreeSetCommitTsData(xid, nchildren, children[0], replorigin_xact_state.origin_timestamp, replorigin_xact_state.origin);
    }
    // Check if we want to commit asynchronously.  We can allow the XLOG flush
    // to happen asynchronously if synchronous_commit=off, or if the current
    // transaction has not performed any WAL-logged operation or didn't assign
    // an xid.  The transaction can end up not writing any WAL, even if it has
    // an xid, if it only wrote to temporary and/or unlogged tables.  It can
    // end up having written WAL without an xid if it did HOT pruning.  In
    // case of a crash, the loss of such a transaction will be irrelevant;
    // temp tables will be lost anyway, unlogged tables will be truncated and
    // HOT pruning will be done again later. (Given the foregoing, you might
    // think that it would be unnecessary to emit the XLOG record at all in
    // this case, but we don't currently try to do that.  It would certainly
    // cause problems at least in Hot Standby mode, where the
    // KnownAssignedXids machinery requires tracking every XID assignment.  It
    // might be OK to skip it only when wal_level < replica, but for now we
    // don't.)
    //
    // However, if we're doing cleanup of any non-temp rels or committing any
    // command that wanted to force sync commit, then we must flush XLOG
    // immediately.  (We must not allow asynchronous commit if there are any
    // non-temp tables to be deleted, because we might delete the files before
    // the COMMIT record is flushed to disk.  We do allow asynchronous commit
    // if all to-be-deleted tables are temporary though, since they are lost
    // anyway if we crash.)
    if (wrote_xlog && markXidCommitted && synchronous_commit > SYNCHRONOUS_COMMIT_OFF || forceSyncCommit || nrels > 0) {
      XLogFlush(XactLastRecEnd);
      // The commit record is on disk, but not in CLOG yet.  A test can stop
      // here to see what others make of the transaction meanwhile.
      if (testing) {
        InjectionPointCached($("commit-before-clog-update"), null);
      }
      // Now we may update the CLOG, if we wrote a COMMIT record above
      if (markXidCommitted) {
        TransactionIdCommitTree(xid, nchildren, children[0]);
      }
    } else {
      // Asynchronous commit case:
      //
      // This enables possible committed transaction loss in the case of a
      // postmaster crash because WAL buffers are left unwritten. Ideally we
      // could issue the WAL write without the fsync, but some
      // wal_sync_methods do not allow separate write/fsync.
      //
      // Report the latest async commit LSN, so that the WAL writer knows to
      // flush this commit.
      XLogSetAsyncXactLSN(XactLastRecEnd);
      // We must not immediately update the CLOG, since we didn't flush the
      // XLOG. Instead, we store the LSN up to which the XLOG must be
      // flushed before the CLOG may be updated.
      if (markXidCommitted) {
        TransactionIdAsyncCommitTree(xid, nchildren, children[0], XactLastRecEnd);
      }
    }
    // If we entered a commit critical section, leave it now, and let
    // checkpoints proceed.
    if (markXidCommitted) {
      MyProc.delayChkptFlags &= ~DELAY_CHKPT_IN_COMMIT;
      set_CritSectionCount((CritSectionCount - 1) >>> 0);
    }
    // Compute latestXid while we have the child XIDs handy
    latestXid = TransactionIdLatest(xid, nchildren, children[0]);
    // Wait for synchronous replication, if required. Similar to the decision
    // above about using committing asynchronously we only want to wait if
    // this backend assigned an xid and wrote WAL.  No need to wait if an xid
    // was assigned due to temporary/unlogged tables or due to HOT pruning.
    //
    // Note that at this stage we have marked clog, but still show as running
    // in the procarray and continue to hold locks.
    if (wrote_xlog && markXidCommitted) {
      SyncRepWaitForLSN(XactLastRecEnd, true);
    }
    // remember end of last commit record
    set_XactLastCommitEnd(XactLastRecEnd);
    // Reset XactLastRecEnd until the next transaction writes something
    set_XactLastRecEnd(0);
  }
  // Clean up local data
  if (rels[0]) {
    pfree(rels[0]);
  }
  if (ndroppedstats) {
    pfree(droppedstats[0]);
  }
  return latestXid;
}

/** AtCCI_LocalCache */
export function AtCCI_LocalCache(): void {
  // Make any pending relation map changes visible.  We must do this before
  // processing local sinval messages, so that the map changes will get
  // reflected into the relcache when relcache invals are processed.
  AtCCI_RelationMap();
  // Make catalog changes visible to me for the next command.
  CommandEndInvalidationMessages();
}

/** AtCommit_Memory */
export function AtCommit_Memory(): void {
  const s: TransactionStateData = CurrentTransactionState;
  // Return to the memory context that was current before we started the
  // transaction.  (In principle, this could not be any of the contexts we
  // are about to delete.  If it somehow is, assertions in mcxt.c will
  // complain.)
  MemoryContextSwitchTo(s.priorContext);
  // Release all transaction-local memory.  TopTransactionContext survives
  // but becomes empty; any sub-contexts go away.
  MemoryContextReset(TopTransactionContext);
  // Clear these pointers as a pro-forma matter.  (Notionally, while
  // TopTransactionContext still exists, it's currently not associated with
  // this TransactionState struct.)
  set_CurTransactionContext(null);
  s.curTransactionContext = null;
}

// CommitSubTransaction stuff

/** AtSubCommit_Memory */
export function AtSubCommit_Memory(): void {
  const s: TransactionStateData = CurrentTransactionState;
  // Return to parent transaction level's memory context.
  set_CurTransactionContext(s.parent.curTransactionContext);
  MemoryContextSwitchTo(CurTransactionContext);
  // Ordinarily we cannot throw away the child's CurTransactionContext,
  // since the data it contains will be needed at upper commit.  However, if
  // there isn't actually anything in it, we can throw it away.  This avoids
  // a small memory leak in the common case of "trivial" subxacts.
  if (MemoryContextIsEmpty(s.curTransactionContext)) {
    MemoryContextDelete(s.curTransactionContext);
    s.curTransactionContext = null;
  }
}

/**
 * AtSubCommit_childXids
 *
 * Pass my own XID and my child XIDs up to my parent as committed children.
 */
export function AtSubCommit_childXids(): void {
  const s: TransactionStateData = CurrentTransactionState;
  let new_nChildXids: number = 0;
  // The parent childXids array will need to hold my XID and all my
  // childXids, in addition to the XIDs already there.
  new_nChildXids = s.parent.nChildXids + s.nChildXids + 1;
  // Allocate or enlarge the parent array if necessary
  if (s.parent.maxChildXids < new_nChildXids) {
    let new_maxChildXids: number = 0;
    let new_childXids: Arr<TransactionId> = null;
    // Make it 2x what's needed right now, to avoid having to enlarge it
    // repeatedly. But we can't go above MaxAllocSize.  (The latter limit
    // is what ensures that we don't need to worry about integer overflow
    // here or in the calculation of new_nChildXids.)
    new_maxChildXids = new_nChildXids * 2 < 268435455 ? new_nChildXids * 2 : 268435455;
    if (new_maxChildXids < new_nChildXids) {
      throw ereport(21, $c, 1745, 'AtSubCommit_childXids')(errcode(261), errmsg("maximum number of committed subtransactions (%d) exceeded", 268435455));
    }
    // We keep the child-XID arrays in TopTransactionContext; this avoids
    // setting up child-transaction contexts for what might be just a few
    // bytes of grandchild XIDs.
    if (s.parent.childXids === null) {
      new_childXids = numbers(Uint32Array, new_maxChildXids);
    } else {
      new_childXids = reallocArr(s.parent.childXids, "u32", new_maxChildXids * 4);
    }
    s.parent.childXids = new_childXids;
    s.parent.maxChildXids = new_maxChildXids;
  }
  // Copy all my XIDs to parent's array.
  //
  // Note: We rely on the fact that the XID of a child always follows that
  // of its parent.  By copying the XID of this subtransaction before the
  // XIDs of its children, we ensure that the array stays ordered. Likewise,
  // all XIDs already in the array belong to subtransactions started and
  // subcommitted before us, so their XIDs must precede ours.
  s.parent.childXids[s.parent.nChildXids] = Number(BigInt.asUintN(32, s.fullTransactionId.value));
  if (s.nChildXids > 0) {
    copyNumbers(s.parent.childXids, s.parent.nChildXids + 1, s.childXids, 0, "u32", s.nChildXids * 4);
  }
  s.parent.nChildXids = new_nChildXids;
  // Release child's array to avoid leakage
  if (s.childXids !== null) {
    pfree(typed(s.childXids, "u32"));
  }
  // We must reset these to avoid double-free if fail later in commit
  s.childXids = null;
  s.nChildXids = 0;
  s.maxChildXids = 0;
}

// AbortTransaction stuff

/**
 * RecordTransactionAbort
 *
 * Returns latest XID among xact and its children, or InvalidTransactionId
 * if the xact has no XID.  (We compute that here just because it's easier.)
 */
export function RecordTransactionAbort(isSubXact: boolean): TransactionId {
  const xid: TransactionId = GetCurrentTransactionIdIfAny();
  let latestXid: TransactionId = 0;
  let nrels: number = 0;
  const rels = [null] as Arr<RelFileLocator>;
  let ndroppedstats: number = 0;
  const droppedstats = [null] as Arr<xl_xact_stats_item>;
  let nchildren: number = 0;
  const children = [null] as Arr<Arr<TransactionId>>;
  let xact_time: TimestampTz = 0n;
  let replorigin: boolean = false;
  // If we haven't been assigned an XID, nobody will care whether we aborted
  // or not.  Hence, we're done in that case.  It does not matter if we have
  // rels to delete (note that this routine is not responsible for actually
  // deleting 'em).  We cannot have any child XIDs, either.
  if (xid === 0) {
    // Reset XactLastRecEnd until the next transaction writes something
    if (!isSubXact) {
      set_XactLastRecEnd(0);
    }
    return InvalidTransactionId;
  }
  // We have a valid XID, so we should write an ABORT record for it.
  //
  // We do not flush XLOG to disk here, since the default assumption after a
  // crash would be that we aborted, anyway.  For the same reason, we don't
  // need to worry about interlocking against checkpoint start.
  // Check that we haven't aborted halfway through RecordTransactionCommit.
  if (TransactionIdDidCommit(xid)) {
    throw elog(24, $c, 1845, 'RecordTransactionAbort')("cannot abort transaction %u, it was already committed", xid);
  }
  // Are we using the replication origins feature?  Or, in other words, are
  // we replaying remote actions?
  replorigin = replorigin_xact_state.origin !== InvalidReplOriginId && replorigin_xact_state.origin !== DoNotReplicateId;
  // Fetch the data we need for the abort record
  nrels = smgrGetPendingDeletes(false, rels);
  nchildren = xactGetCommittedChildren(children);
  ndroppedstats = pgstat_get_transactional_drops(false, droppedstats);
  // XXX do we really need a critical section here?
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  // Write the ABORT record
  if (isSubXact) {
    xact_time = GetCurrentTimestamp();
  } else {
    xact_time = GetCurrentTransactionStopTimestamp();
  }
  XactLogAbortRecord(xact_time, nchildren, children[0], nrels, rels[0], ndroppedstats, droppedstats[0], MyXactFlags, InvalidTransactionId, null);
  if (replorigin) {
    // Move LSNs forward for this replication origin
    replorigin_session_advance(replorigin_xact_state.origin_lsn, XactLastRecEnd);
  }
  // Report the latest async abort LSN, so that the WAL writer knows to
  // flush this abort. There's nothing to be gained by delaying this, since
  // WALWriter may as well do this when it can. This is important with
  // streaming replication because if we don't flush WAL regularly we will
  // find that large aborts leave us with a long backlog for when commits
  // occur after the abort, increasing our window of data loss should
  // problems occur at that point.
  if (!isSubXact) {
    XLogSetAsyncXactLSN(XactLastRecEnd);
  }
  // Mark the transaction aborted in clog.  This is not absolutely necessary
  // but we may as well do it while we are here; also, in the subxact case
  // it is helpful because XactLockTableWait makes use of it to avoid
  // waiting for already-aborted subtransactions.  It is OK to do it without
  // having flushed the ABORT record to disk, because in event of a crash
  // we'd be assumed to have aborted anyway.
  TransactionIdAbortTree(xid, nchildren, children[0]);
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  // Compute latestXid while we have the child XIDs handy
  latestXid = TransactionIdLatest(xid, nchildren, children[0]);
  // If we're aborting a subtransaction, we can immediately remove failed
  // XIDs from PGPROC's cache of running child XIDs.  We do that here for
  // subxacts, because we already have the child XID array at hand.  For
  // main xacts, the equivalent happens just after this function returns.
  if (isSubXact) {
    XidCacheRemoveRunningXids(xid, nchildren, children[0], latestXid);
  }
  // Reset XactLastRecEnd until the next transaction writes something
  if (!isSubXact) {
    set_XactLastRecEnd(0);
  }
  // And clean up local data
  if (rels[0]) {
    pfree(rels[0]);
  }
  if (ndroppedstats) {
    pfree(droppedstats[0]);
  }
  // Test the window where the transaction is aborted in pg_xact but still
  // present in ProcArray.
  if (testing) {
    InjectionPointRun($("transaction-abort-after-clog"), null);
  }
  return latestXid;
}

/** AtAbort_Memory */
export function AtAbort_Memory(): void {
  // Switch into TransactionAbortContext, which should have some free space
  // even if nothing else does.  We'll work in this context until we've
  // finished cleaning up.
  //
  // It is barely possible to get here when we've not been able to create
  // TransactionAbortContext yet; if so use TopMemoryContext.
  if (TransactionAbortContext !== null) {
    MemoryContextSwitchTo(TransactionAbortContext);
  } else {
    MemoryContextSwitchTo(TopMemoryContext);
  }
}

/** AtSubAbort_Memory */
export function AtSubAbort_Memory(): void {
  MemoryContextSwitchTo(TransactionAbortContext);
}

/** AtAbort_ResourceOwner */
export function AtAbort_ResourceOwner(): void {
  // Make sure we have a valid ResourceOwner, if possible (else it will be
  // NULL, which is OK)
  set_CurrentResourceOwner(TopTransactionResourceOwner);
}

/** AtSubAbort_ResourceOwner */
export function AtSubAbort_ResourceOwner(): void {
  const s: TransactionStateData = CurrentTransactionState;
  // Make sure we have a valid ResourceOwner
  set_CurrentResourceOwner(s.curTransactionOwner);
}

/** AtSubAbort_childXids */
export function AtSubAbort_childXids(): void {
  const s: TransactionStateData = CurrentTransactionState;
  // We keep the child-XID arrays in TopTransactionContext (see
  // AtSubCommit_childXids).  This means we'd better free the array
  // explicitly at abort to avoid leakage.
  if (s.childXids !== null) {
    pfree(typed(s.childXids, "u32"));
  }
  s.childXids = null;
  s.nChildXids = 0;
  s.maxChildXids = 0;
  // We could prune the unreportedXids array here. But we don't bother. That
  // would potentially reduce number of XLOG_XACT_ASSIGNMENT records but it
  // would likely introduce more CPU time into the more common paths, so we
  // choose not to do that.
}

// CleanupTransaction stuff

/** AtCleanup_Memory */
export function AtCleanup_Memory(): void {
  const s: TransactionStateData = CurrentTransactionState;
  // Should be at top level
  // Return to the memory context that was current before we started the
  // transaction.  (In principle, this could not be any of the contexts we
  // are about to delete.  If it somehow is, assertions in mcxt.c will
  // complain.)
  MemoryContextSwitchTo(s.priorContext);
  // Clear the special abort context for next time.
  if (TransactionAbortContext !== null) {
    MemoryContextReset(TransactionAbortContext);
  }
  // Release all transaction-local memory, the same as in AtCommit_Memory,
  // except we must cope with the possibility that we didn't get as far as
  // creating TopTransactionContext.
  if (TopTransactionContext !== null) {
    MemoryContextReset(TopTransactionContext);
  }
  // Clear these pointers as a pro-forma matter.  (Notionally, while
  // TopTransactionContext still exists, it's currently not associated with
  // this TransactionState struct.)
  set_CurTransactionContext(null);
  s.curTransactionContext = null;
}

// CleanupSubTransaction stuff

/** AtSubCleanup_Memory */
export function AtSubCleanup_Memory(): void {
  const s: TransactionStateData = CurrentTransactionState;
  // Return to the memory context that was current before we started the
  // subtransaction.  (In principle, this could not be any of the contexts
  // we are about to delete.  If it somehow is, assertions in mcxt.c will
  // complain.)
  MemoryContextSwitchTo(s.priorContext);
  // Update CurTransactionContext (might not be same as priorContext)
  set_CurTransactionContext(s.parent.curTransactionContext);
  // Clear the special abort context for next time.
  if (TransactionAbortContext !== null) {
    MemoryContextReset(TransactionAbortContext);
  }
  // Delete the subxact local memory contexts. Its CurTransactionContext can
  // go too (note this also kills CurTransactionContexts from any children
  // of the subxact).
  if (s.curTransactionContext) {
    MemoryContextDelete(s.curTransactionContext);
  }
  s.curTransactionContext = null;
}

// interface routines

/** StartTransaction */
export function StartTransaction(): void {
  let s: TransactionStateData = null;
  // Let's just make sure the state stack is empty
  s = TopTransactionStateData;
  CurrentTransactionState = s;
  // check the current transaction state
  // Set the current transaction state information appropriately during
  // start processing.  Note that once the transaction status is switched
  // this process cannot fail until the user ID and the security context
  // flags are fetched below.
  s.state = TRANS_START;
  setPlain(s.fullTransactionId, FullTransactionIdFromEpochAndXid(0, 0), 8); // until assigned
  // Determine if statements are logged in this transaction
  xact_is_sampled = log_xact_sample_rate !== 0 && (log_xact_sample_rate === 1 || pg_prng_double(pg_global_prng_state) <= log_xact_sample_rate);
  // initialize current transaction state fields
  //
  // note: prevXactReadOnly is not used at the outermost level
  s.nestingLevel = 1;
  s.gucNestLevel = 1;
  s.childXids = null;
  s.nChildXids = 0;
  s.maxChildXids = 0;
  // Once the current user ID and the security context flags are fetched,
  // both will be properly reset even if transaction startup fails.
  GetUserIdAndSecContext(s.prevUser$, s.prevSecContext$);
  // SecurityRestrictionContext should never be set outside a transaction
  // Make sure we've reset xact state variables
  //
  // If recovery is still in progress, mark this transaction as read-only.
  // We have lower level defences in XLogInsert and elsewhere to stop us
  // from modifying data during recovery, but this gives the normal
  // indication to the user that the transaction is read-only.
  if (RecoveryInProgress()) {
    s.startedInRecovery = true;
    XactReadOnly = true;
  } else {
    s.startedInRecovery = false;
    XactReadOnly = DefaultXactReadOnly;
  }
  XactDeferrable = DefaultXactDeferrable;
  XactIsoLevel = DefaultXactIsoLevel;
  forceSyncCommit = false;
  MyXactFlags = 0;
  // reinitialize within-transaction counters
  s.subTransactionId = TopSubTransactionId;
  currentSubTransactionId = TopSubTransactionId;
  currentCommandId = FirstCommandId;
  currentCommandIdUsed = false;
  // initialize reported xid accounting
  nUnreportedXids = 0;
  s.didLogXid = false;
  // must initialize resource-management stuff first
  AtStart_Memory();
  AtStart_ResourceOwner();
  const vxid = VirtualTransactionId.alloc();
  // Assign a new LocalTransactionId, and combine it with the proc number to
  // form a virtual transaction id.
  vxid.procNumber = MyProcNumber;
  vxid.localTransactionId = GetNextLocalTransactionId();
  // Lock the virtual transaction id before we announce it in the proc array
  VirtualXactLockTableInsert(setPlain(VirtualTransactionId.alloc(), vxid, 8));
  // Advertise it in the proc array.  We assume assignment of
  // localTransactionId is atomic, and the proc number should be set
  // already.
  MyProc.$m.setU32(MyProc.$o + 56 /* vxid.lxid */, vxid.localTransactionId);
  // set transaction_timestamp() (a/k/a now()).  Normally, we want this to
  // be the same as the first command's statement_timestamp(), so don't do a
  // fresh GetCurrentTimestamp() call (which'd be expensive anyway).  But
  // for transactions started inside procedures (i.e., nonatomic SPI
  // contexts), we do need to advance the timestamp.  Also, in a parallel
  // worker, the timestamp should already have been provided by a call to
  // SetParallelStartTimestamps().
  if (!(ParallelWorkerNumber >= 0)) {
    if (!SPI_inside_nonatomic_context()) {
      xactStartTimestamp = stmtStartTimestamp;
    } else {
      xactStartTimestamp = GetCurrentTimestamp();
    }
  } else {
  }
  pgstat_report_xact_timestamp(xactStartTimestamp);
  // Mark xactStopTimestamp as unset.
  xactStopTimestamp = 0n;
  // initialize other subsystems for new transaction
  AtStart_GUC();
  AtStart_Cache();
  AfterTriggerBeginXact();
  // done with start processing, set current transaction state to "in
  // progress"
  s.state = TRANS_INPROGRESS;
  // Schedule transaction timeout
  if (TransactionTimeout > 0) {
    enable_timeout_after(TRANSACTION_TIMEOUT, TransactionTimeout);
  }
  ShowTransactionState($("StartTransaction"));
}

/**
 * CommitTransaction
 *
 * NB: if you change this routine, better look at PrepareTransaction too!
 */
export function CommitTransaction(): void {
  const s: TransactionStateData = CurrentTransactionState;
  let latestXid: TransactionId = 0;
  let is_parallel_worker: boolean = false;
  is_parallel_worker = s.blockState === TBLOCK_PARALLEL_INPROGRESS;
  // Enforce parallel mode restrictions during parallel worker commit.
  if (is_parallel_worker) {
    EnterParallelMode();
  }
  ShowTransactionState($("CommitTransaction"));
  // check the current transaction state
  if (s.state !== TRANS_INPROGRESS) {
    elog(19, $c, 2304, 'CommitTransaction')?.("CommitTransaction while in %s state", TransStateAsString(s.state));
  }
  // Do pre-commit processing that involves calling user-defined code, such
  // as triggers.  SECURITY_RESTRICTED_OPERATION contexts must not queue an
  // action that would run here, because that would bypass the sandbox.
  // Since closing cursors could queue trigger actions, triggers could open
  // cursors, etc, we have to keep looping until there's nothing left to do.
  for (;;) {
    // Fire all currently pending deferred triggers.
    AfterTriggerFireDeferred();
    // Close open portals (converting holdable ones into static portals).
    // If there weren't any, we are done ... otherwise loop back to check
    // if they queued deferred triggers.  Lather, rinse, repeat.
    if (!PreCommit_Portals(false)) {
      break;
    }
  }
  // The remaining actions cannot call any user-defined code, so it's safe
  // to start shutting down within-transaction services.  But note that most
  // of this stuff could still throw an error, which would switch us into
  // the transaction-abort path.
  CallXactCallbacks((is_parallel_worker ? XACT_EVENT_PARALLEL_PRE_COMMIT : XACT_EVENT_PRE_COMMIT) >>> 0);
  // If this xact has started any unfinished parallel operation, clean up
  // its workers, warning about leaked resources.  (But we don't actually
  // reset parallelModeLevel till entering TRANS_COMMIT, a bit below.  This
  // keeps parallel mode restrictions active as long as possible in a
  // parallel worker.)
  AtEOXact_Parallel(true);
  if (is_parallel_worker) {
    if (s.parallelModeLevel !== 1) {
      elog(19, $c, 2352, 'CommitTransaction')?.("parallelModeLevel is %d not 1 at end of parallel worker transaction", s.parallelModeLevel);
    }
  } else {
    if (s.parallelModeLevel !== 0) {
      elog(19, $c, 2358, 'CommitTransaction')?.("parallelModeLevel is %d not 0 at end of transaction", s.parallelModeLevel);
    }
  }
  // Shut down the deferred-trigger manager
  AfterTriggerEndXact(true);
  // Let ON COMMIT management do its thing (must happen after closing
  // cursors, to avoid dangling-reference problems)
  PreCommit_on_commit_actions();
  // Synchronize files that are created and not WAL-logged during this
  // transaction. This must happen before AtEOXact_RelationMap(), so that we
  // don't see committed-but-broken files after a crash.
  smgrDoPendingSyncs(true, is_parallel_worker);
  // close large objects before lower-level cleanup
  AtEOXact_LargeObject(true);
  // Insert notifications sent by NOTIFY commands into the queue.  This
  // should be late in the pre-commit sequence to minimize time spent
  // holding the notify-insertion lock.  However, this could result in
  // creating a snapshot, so we must do it before serializable cleanup.
  PreCommit_Notify();
  // Mark serializable transaction as complete for predicate locking
  // purposes.  This should be done as late as we can put it and still allow
  // errors to be raised for failure patterns found at commit.  This is not
  // appropriate in a parallel worker however, because we aren't committing
  // the leader's transaction and its serializable state will live on.
  if (!is_parallel_worker) {
    PreCommit_CheckForSerializationFailure();
  }
  // Prevent cancel/die interrupt while cleaning up
  set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
  // Commit updates to the relation map --- do this as late as possible
  AtEOXact_RelationMap(true, is_parallel_worker);
  // set the current transaction state information appropriately during
  // commit processing
  s.state = TRANS_COMMIT;
  s.parallelModeLevel = 0;
  s.parallelChildXact = false; // should be false already
  // Disable transaction timeout
  if (TransactionTimeout > 0) {
    disable_timeout(TRANSACTION_TIMEOUT, false);
  }
  if (!is_parallel_worker) {
    // We need to mark our XIDs as committed in pg_xact.  This is where we
    // durably commit.
    latestXid = RecordTransactionCommit();
  } else {
    // We must not mark our XID committed; the parallel leader is
    // responsible for that.
    latestXid = InvalidTransactionId;
    // Make sure the leader will know about any WAL we wrote before it
    // commits.
    ParallelWorkerReportLastRecEnd(XactLastRecEnd);
  }
  // Let others know about no transaction in progress by me. Note that this
  // must be done _before_ releasing locks we hold and _after_
  // RecordTransactionCommit.
  ProcArrayEndTransaction(MyProc, latestXid);
  // This is all post-commit cleanup.  Note that if an error is raised here,
  // it's too late to abort the transaction.  This should be just
  // noncritical resource releasing.
  //
  // The ordering of operations is not entirely random.  The idea is:
  // release resources visible to other backends (eg, files, buffer pins);
  // then release locks; then release backend-local resources. We want to
  // release locks at the point where any backend waiting for us will see
  // our transaction as being fully cleaned up.
  //
  // Resources that can be associated with individual queries are handled by
  // the ResourceOwner mechanism.  The other calls here are for backend-wide
  // state.
  CallXactCallbacks((is_parallel_worker ? XACT_EVENT_PARALLEL_COMMIT : XACT_EVENT_COMMIT) >>> 0);
  set_CurrentResourceOwner(null);
  ResourceOwnerRelease(TopTransactionResourceOwner, RESOURCE_RELEASE_BEFORE_LOCKS, true, true);
  AtEOXact_Aio(true);
  // Check we've released all buffer pins
  AtEOXact_Buffers(true);
  // Clean up the relation cache
  AtEOXact_RelationCache(true);
  // Clean up the type cache
  AtEOXact_TypeCache();
  // Make catalog changes visible to all backends.  This has to happen after
  // relcache references are dropped (see comments for
  // AtEOXact_RelationCache), but before locks are released (if anyone is
  // waiting for lock on a relation we've modified, we want them to know
  // about the catalog change before they start using the relation).
  AtEOXact_Inval(true);
  AtEOXact_MultiXact();
  ResourceOwnerRelease(TopTransactionResourceOwner, RESOURCE_RELEASE_LOCKS, true, true);
  ResourceOwnerRelease(TopTransactionResourceOwner, RESOURCE_RELEASE_AFTER_LOCKS, true, true);
  // Likewise, dropping of files deleted during the transaction is best done
  // after releasing relcache and buffer pins.  (This is not strictly
  // necessary during commit, since such pins should have been released
  // already, but this ordering is definitely critical during abort.)  Since
  // this may take many seconds, also delay until after releasing locks.
  // Other backends will observe the attendant catalog changes and not
  // attempt to access affected files.
  smgrDoPendingDeletes(true);
  // Send out notification signals to other backends (and do other
  // post-commit NOTIFY cleanup).  This must not happen until after our
  // transaction is fully done from the viewpoint of other backends.
  AtCommit_Notify();
  // Everything after this should be purely internal-to-this-backend
  // cleanup.
  AtEOXact_GUC(true, 1);
  AtEOXact_SPI(true);
  AtEOXact_Enum();
  AtEOXact_on_commit_actions(true);
  AtEOXact_Namespace(true, is_parallel_worker);
  AtEOXact_SMgr();
  AtEOXact_Files(true);
  AtEOXact_ComboCid();
  AtEOXact_HashTables(true);
  AtEOXact_RI(true);
  AtEOXact_PgStat(true, is_parallel_worker);
  AtEOXact_Snapshot(true, false);
  AtEOXact_ApplyLauncher(true);
  AtEOXact_LogicalRepWorkers(true);
  AtEOXact_LogicalCtl();
  pgstat_report_xact_timestamp(0n);
  ResourceOwnerDelete(TopTransactionResourceOwner);
  s.curTransactionOwner = null;
  set_CurTransactionResourceOwner(null);
  set_TopTransactionResourceOwner(null);
  AtCommit_Memory();
  setPlain(s.fullTransactionId, FullTransactionIdFromEpochAndXid(0, 0), 8);
  s.subTransactionId = InvalidSubTransactionId;
  s.nestingLevel = 0;
  s.gucNestLevel = 0;
  s.childXids = null;
  s.nChildXids = 0;
  s.maxChildXids = 0;
  setPlain(XactTopFullTransactionId, FullTransactionIdFromEpochAndXid(0, 0), 8);
  nParallelCurrentXids = 0;
  // done with commit processing, set current transaction state back to
  // default
  s.state = TRANS_DEFAULT;
  set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
}

/**
 * PrepareTransaction
 *
 * NB: if you change this routine, better look at CommitTransaction too!
 */
export function PrepareTransaction(): void {
  const s: TransactionStateData = CurrentTransactionState;
  const fxid = GetCurrentFullTransactionId();
  let gxact: GlobalTransactionData = null;
  let prepared_at: TimestampTz = 0n;
  ShowTransactionState($("PrepareTransaction"));
  // check the current transaction state
  if (s.state !== TRANS_INPROGRESS) {
    elog(19, $c, 2590, 'PrepareTransaction')?.("PrepareTransaction while in %s state", TransStateAsString(s.state));
  }
  // Do pre-commit processing that involves calling user-defined code, such
  // as triggers.  Since closing cursors could queue trigger actions,
  // triggers could open cursors, etc, we have to keep looping until there's
  // nothing left to do.
  for (;;) {
    // Fire all currently pending deferred triggers.
    AfterTriggerFireDeferred();
    // Close open portals (converting holdable ones into static portals).
    // If there weren't any, we are done ... otherwise loop back to check
    // if they queued deferred triggers.  Lather, rinse, repeat.
    if (!PreCommit_Portals(true)) {
      break;
    }
  }
  CallXactCallbacks(XACT_EVENT_PRE_PREPARE);
  // The remaining actions cannot call any user-defined code, so it's safe
  // to start shutting down within-transaction services.  But note that most
  // of this stuff could still throw an error, which would switch us into
  // the transaction-abort path.
  // Shut down the deferred-trigger manager
  AfterTriggerEndXact(true);
  // Let ON COMMIT management do its thing (must happen after closing
  // cursors, to avoid dangling-reference problems)
  PreCommit_on_commit_actions();
  // Synchronize files that are created and not WAL-logged during this
  // transaction. This must happen before EndPrepare(), so that we don't see
  // committed-but-broken files after a crash and COMMIT PREPARED.
  smgrDoPendingSyncs(true, false);
  // close large objects before lower-level cleanup
  AtEOXact_LargeObject(true);
  // NOTIFY requires no work at this point
  // Mark serializable transaction as complete for predicate locking
  // purposes.  This should be done as late as we can put it and still allow
  // errors to be raised for failure patterns found at commit.
  PreCommit_CheckForSerializationFailure();
  // Don't allow PREPARE TRANSACTION if we've accessed a temporary table in
  // this transaction.  Having the prepared xact hold locks on another
  // backend's temp table seems a bad idea --- for instance it would prevent
  // the backend from exiting.  There are other problems too, such as how to
  // clean up the source backend's local buffers and ON COMMIT state if the
  // prepared xact includes a DROP of a temp table.
  //
  // Other objects types, like functions, operators or extensions, share the
  // same restriction as they should not be created, locked or dropped as
  // this can mess up with this session or even a follow-up session trying
  // to use the same temporary namespace.
  //
  // We must check this after executing any ON COMMIT actions, because they
  // might still access a temp relation.
  //
  // XXX In principle this could be relaxed to allow some useful special
  // cases, such as a temp table created and dropped all within the
  // transaction.  That seems to require much more bookkeeping though.
  if (MyXactFlags >>> 0 & XACT_FLAGS_ACCESSEDTEMPNAMESPACE) {
    throw ereport(21, $c, 2674, 'PrepareTransaction')(errcode(1088), errmsg("cannot PREPARE a transaction that has operated on temporary objects"));
  }
  // Likewise, don't allow PREPARE after pg_export_snapshot.  This could be
  // supported if we added cleanup logic to twophase.c, but for now it
  // doesn't seem worth the trouble.
  if (XactHasExportedSnapshots()) {
    throw ereport(21, $c, 2684, 'PrepareTransaction')(errcode(1088), errmsg("cannot PREPARE a transaction that has exported snapshots"));
  }
  // Prevent cancel/die interrupt while cleaning up
  set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
  // set the current transaction state information appropriately during
  // prepare processing
  s.state = TRANS_PREPARE;
  // Disable transaction timeout
  if (TransactionTimeout > 0) {
    disable_timeout(TRANSACTION_TIMEOUT, false);
  }
  prepared_at = GetCurrentTimestamp();
  // Reserve the GID for this transaction. This could fail if the requested
  // GID is invalid or already in use.
  gxact = MarkAsPreparing(setPlain(FullTransactionId.alloc(), fxid, 8), prepareGID, prepared_at, GetUserId(), MyDatabaseId);
  prepareGID = null;
  // Collect data for the 2PC state file.  Note that in general, no actual
  // state change should happen in the called modules during this step,
  // since it's still possible to fail before commit, and in that case we
  // want transaction abort to be able to clean up.  (In particular, the
  // AtPrepare routines may error out if they find cases they cannot
  // handle.)  State cleanup should happen in the PostPrepare routines
  // below.  However, some modules can go ahead and clear state here because
  // they wouldn't do anything with it during abort anyway.
  //
  // Note: because the 2PC state file records will be replayed in the same
  // order they are made, the order of these calls has to match the order in
  // which we want things to happen during COMMIT PREPARED or ROLLBACK
  // PREPARED; in particular, pay attention to whether things should happen
  // before or after releasing the transaction's locks.
  StartPrepare(gxact);
  AtPrepare_Notify();
  AtPrepare_Locks();
  AtPrepare_PredicateLocks();
  AtPrepare_PgStat();
  AtPrepare_MultiXact();
  AtPrepare_RelationMap();
  // Here is where we really truly prepare.
  //
  // We have to record transaction prepares even if we didn't make any
  // updates, because the transaction manager might get confused if we lose
  // a global transaction.
  EndPrepare(gxact);
  // Now we clean up backend-internal state and release internal resources.
  // Reset XactLastRecEnd until the next transaction writes something
  set_XactLastRecEnd(0);
  // Transfer our locks to a dummy PGPROC.  This has to be done before
  // ProcArrayClearTransaction().  Otherwise, a GetLockConflicts() would
  // conclude "xact already committed or aborted" for our locks.
  PostPrepare_Locks(setPlain(FullTransactionId.alloc(), fxid, 8));
  // Let others know about no transaction in progress by me.  This has to be
  // done *after* the prepared transaction has been marked valid, else
  // someone may think it is unlocked and recyclable.
  ProcArrayClearTransaction(MyProc);
  // In normal commit-processing, this is all non-critical post-transaction
  // cleanup.  When the transaction is prepared, however, it's important
  // that the locks and other per-backend resources are transferred to the
  // prepared transaction's PGPROC entry.  Note that if an error is raised
  // here, it's too late to abort the transaction. XXX: This probably should
  // be in a critical section, to force a PANIC if any of this fails, but
  // that cure could be worse than the disease.
  CallXactCallbacks(XACT_EVENT_PREPARE);
  ResourceOwnerRelease(TopTransactionResourceOwner, RESOURCE_RELEASE_BEFORE_LOCKS, true, true);
  AtEOXact_Aio(true);
  // Check we've released all buffer pins
  AtEOXact_Buffers(true);
  // Clean up the relation cache
  AtEOXact_RelationCache(true);
  // Clean up the type cache
  AtEOXact_TypeCache();
  // notify doesn't need a postprepare call
  PostPrepare_PgStat();
  PostPrepare_Inval();
  PostPrepare_smgr();
  PostPrepare_MultiXact(setPlain(FullTransactionId.alloc(), fxid, 8));
  PostPrepare_PredicateLocks(setPlain(FullTransactionId.alloc(), fxid, 8));
  ResourceOwnerRelease(TopTransactionResourceOwner, RESOURCE_RELEASE_LOCKS, true, true);
  ResourceOwnerRelease(TopTransactionResourceOwner, RESOURCE_RELEASE_AFTER_LOCKS, true, true);
  // Allow another backend to finish the transaction.  After
  // PostPrepare_Twophase(), the transaction is completely detached from our
  // backend.  The rest is just non-critical cleanup of backend-local state.
  PostPrepare_Twophase();
  // PREPARE acts the same as COMMIT as far as GUC is concerned
  AtEOXact_GUC(true, 1);
  AtEOXact_SPI(true);
  AtEOXact_Enum();
  AtEOXact_on_commit_actions(true);
  AtEOXact_Namespace(true, false);
  AtEOXact_SMgr();
  AtEOXact_Files(true);
  AtEOXact_ComboCid();
  AtEOXact_HashTables(true);
  AtEOXact_RI(true);
  // don't call AtEOXact_PgStat here; we fixed pgstat state above
  AtEOXact_Snapshot(true, true);
  // we treat PREPARE as ROLLBACK so far as waking workers goes
  AtEOXact_ApplyLauncher(false);
  AtEOXact_LogicalRepWorkers(false);
  AtEOXact_LogicalCtl();
  pgstat_report_xact_timestamp(0n);
  set_CurrentResourceOwner(null);
  ResourceOwnerDelete(TopTransactionResourceOwner);
  s.curTransactionOwner = null;
  set_CurTransactionResourceOwner(null);
  set_TopTransactionResourceOwner(null);
  AtCommit_Memory();
  setPlain(s.fullTransactionId, FullTransactionIdFromEpochAndXid(0, 0), 8);
  s.subTransactionId = InvalidSubTransactionId;
  s.nestingLevel = 0;
  s.gucNestLevel = 0;
  s.childXids = null;
  s.nChildXids = 0;
  s.maxChildXids = 0;
  setPlain(XactTopFullTransactionId, FullTransactionIdFromEpochAndXid(0, 0), 8);
  nParallelCurrentXids = 0;
  // done with 1st phase commit processing, set current transaction state
  // back to default
  s.state = TRANS_DEFAULT;
  set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
}

/** AbortTransaction */
export function AbortTransaction(): void {
  const s: TransactionStateData = CurrentTransactionState;
  let latestXid: TransactionId = 0;
  let is_parallel_worker: boolean = false;
  // Prevent cancel/die interrupt while cleaning up
  set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
  // Disable transaction timeout
  if (TransactionTimeout > 0) {
    disable_timeout(TRANSACTION_TIMEOUT, false);
  }
  // Make sure we have a valid memory context and resource owner
  AtAbort_Memory();
  AtAbort_ResourceOwner();
  // Release any LW locks we might be holding as quickly as possible.
  // (Regular locks, however, must be held till we finish aborting.)
  // Releasing LW locks is critical since we might try to grab them again
  // while cleaning up!
  LWLockReleaseAll();
  // Cleanup waiting for LSN if any.
  WaitLSNCleanup();
  // Clear wait information and command progress indicator
  pgstat_report_wait_end();
  pgstat_progress_end_command();
  pgaio_error_cleanup();
  // Clean up buffer content locks, too
  UnlockBuffers();
  // Reset WAL record construction state
  XLogResetInsertion();
  // Cancel condition variable sleep
  ConditionVariableCancelSleep();
  // Also clean up any open wait for lock, since the lock manager will choke
  // if we try to wait for another lock before doing this.
  LockErrorCleanup();
  // If any timeout events are still active, make sure the timeout interrupt
  // is scheduled.  This covers possible loss of a timeout interrupt due to
  // longjmp'ing out of the SIGINT handler (see notes in handle_sig_alarm).
  // We delay this till after LockErrorCleanup so that we don't uselessly
  // reschedule lock or deadlock check timeouts.
  reschedule_timeouts();
  // Re-enable signals, in case we got here by longjmp'ing out of a signal
  // handler.  We do this fairly early in the sequence so that the timeout
  // infrastructure will be functional if needed while aborting.
  sigprocmask(SIG_SETMASK, UnBlockSig, null);
  // check the current transaction state
  is_parallel_worker = s.blockState === TBLOCK_PARALLEL_INPROGRESS;
  if (s.state !== TRANS_INPROGRESS && s.state !== TRANS_PREPARE) {
    elog(19, $c, 2943, 'AbortTransaction')?.("AbortTransaction while in %s state", TransStateAsString(s.state));
  }
  // set the current transaction state information appropriately during the
  // abort processing
  s.state = TRANS_ABORT;
  // Reset user ID which might have been changed transiently.  We need this
  // to clean up in case control escaped out of a SECURITY DEFINER function
  // or other local change of CurrentUserId; therefore, the prior value of
  // SecurityRestrictionContext also needs to be restored.
  //
  // (Note: it is not necessary to restore session authorization or role
  // settings here because those can only be changed via GUC, and GUC will
  // take care of rolling them back if need be.)
  SetUserIdAndSecContext(s.prevUser, s.prevSecContext);
  // Forget about any active REINDEX.
  ResetReindexState(s.nestingLevel);
  // Reset logical streaming state.
  ResetLogicalStreamingState();
  // Reset snapshot export state.
  SnapBuildResetExportedSnapshotState();
  // If this xact has started any unfinished parallel operation, clean up
  // its workers and exit parallel mode.  Don't warn about leaked resources.
  AtEOXact_Parallel(false);
  s.parallelModeLevel = 0;
  s.parallelChildXact = false; // should be false already
  // do abort processing
  AfterTriggerEndXact(false); // 'false' means it's abort
  AtAbort_Portals();
  smgrDoPendingSyncs(false, is_parallel_worker);
  AtEOXact_LargeObject(false);
  AtAbort_Notify();
  AtEOXact_RelationMap(false, is_parallel_worker);
  AtAbort_Twophase();
  // Advertise the fact that we aborted in pg_xact (assuming that we got as
  // far as assigning an XID to advertise).  But if we're inside a parallel
  // worker, skip this; the user backend must be the one to write the abort
  // record.
  if (!is_parallel_worker) {
    latestXid = RecordTransactionAbort(false);
  } else {
    latestXid = InvalidTransactionId;
    // Since the parallel leader won't get our value of XactLastRecEnd in
    // this case, we nudge WAL-writer ourselves in this case.  See related
    // comments in RecordTransactionAbort for why this matters.
    XLogSetAsyncXactLSN(XactLastRecEnd);
  }
  // Let others know about no transaction in progress by me. Note that this
  // must be done _before_ releasing locks we hold and _after_
  // RecordTransactionAbort.
  ProcArrayEndTransaction(MyProc, latestXid);
  // Post-abort cleanup.  See notes in CommitTransaction() concerning
  // ordering.  We can skip all of it if the transaction failed before
  // creating a resource owner.
  if (TopTransactionResourceOwner !== null) {
    if (is_parallel_worker) {
      CallXactCallbacks(XACT_EVENT_PARALLEL_ABORT);
    } else {
      CallXactCallbacks(XACT_EVENT_ABORT);
    }
    ResourceOwnerRelease(TopTransactionResourceOwner, RESOURCE_RELEASE_BEFORE_LOCKS, false, true);
    AtEOXact_Aio(false);
    AtEOXact_Buffers(false);
    AtEOXact_RelationCache(false);
    AtEOXact_TypeCache();
    AtEOXact_Inval(false);
    AtEOXact_MultiXact();
    ResourceOwnerRelease(TopTransactionResourceOwner, RESOURCE_RELEASE_LOCKS, false, true);
    ResourceOwnerRelease(TopTransactionResourceOwner, RESOURCE_RELEASE_AFTER_LOCKS, false, true);
    smgrDoPendingDeletes(false);
    AtEOXact_GUC(false, 1);
    AtEOXact_SPI(false);
    AtEOXact_Enum();
    AtEOXact_on_commit_actions(false);
    AtEOXact_Namespace(false, is_parallel_worker);
    AtEOXact_SMgr();
    AtEOXact_Files(false);
    AtEOXact_ComboCid();
    AtEOXact_HashTables(false);
    AtEOXact_RI(false);
    AtEOXact_PgStat(false, is_parallel_worker);
    AtEOXact_ApplyLauncher(false);
    AtEOXact_LogicalRepWorkers(false);
    pgstat_report_xact_timestamp(0n);
  }
  // State remains TRANS_ABORT until CleanupTransaction().
  set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
}

/** CleanupTransaction */
export function CleanupTransaction(): void {
  const s: TransactionStateData = CurrentTransactionState;
  // State should still be TRANS_ABORT from AbortTransaction().
  if (s.state !== TRANS_ABORT) {
    throw elog(22, $c, 3085, 'CleanupTransaction')("CleanupTransaction: unexpected state %s", TransStateAsString(s.state));
  }
  // do abort cleanup processing
  AtCleanup_Portals(); // now safe to release portal memory
  AtEOXact_Snapshot(false, true); // and release the transaction's snapshots
  set_CurrentResourceOwner(null); // and resource owner
  if (TopTransactionResourceOwner) {
    ResourceOwnerDelete(TopTransactionResourceOwner);
  }
  s.curTransactionOwner = null;
  set_CurTransactionResourceOwner(null);
  set_TopTransactionResourceOwner(null);
  AtCleanup_Memory(); // and transaction memory
  setPlain(s.fullTransactionId, FullTransactionIdFromEpochAndXid(0, 0), 8);
  s.subTransactionId = InvalidSubTransactionId;
  s.nestingLevel = 0;
  s.gucNestLevel = 0;
  s.childXids = null;
  s.nChildXids = 0;
  s.maxChildXids = 0;
  s.parallelModeLevel = 0;
  s.parallelChildXact = false;
  setPlain(XactTopFullTransactionId, FullTransactionIdFromEpochAndXid(0, 0), 8);
  nParallelCurrentXids = 0;
  // Apply any pending XLogLogicalInfo update.  This must be done here
  // rather than in AbortTransaction(), because a failed transaction block
  // keeps its XID until ROLLBACK, so a barrier absorbed meanwhile is
  // deferred. Unlike CommitTransaction() and PrepareTransaction(), we are
  // not necessarily holding interrupts here, so do this after resetting the
  // top-level XID; otherwise a barrier absorbed in between would be left
  // pending into the next transaction.
  AtEOXact_LogicalCtl();
  // done with abort processing, set current transaction state back to
  // default
  s.state = TRANS_DEFAULT;
}

/** StartTransactionCommand */
export function StartTransactionCommand(): void {
  const s: TransactionStateData = CurrentTransactionState;
  switch (s.blockState) {
    // if we aren't in a transaction block, we just do our usual start
    // transaction.
    case TBLOCK_DEFAULT:
      StartTransaction();
      s.blockState = TBLOCK_STARTED;
      break;
    // We are somewhere in a transaction block or subtransaction and
    // about to start a new command.  For now we do nothing, but
    // someday we may do command-local resource initialization. (Note
    // that any needed CommandCounterIncrement was done by the
    // previous CommitTransactionCommand.)
    case TBLOCK_INPROGRESS:
    case TBLOCK_IMPLICIT_INPROGRESS:
    case TBLOCK_SUBINPROGRESS:
      break;
    // Here we are in a failed transaction block (one of the commands
    // caused an abort) so we do nothing but remain in the abort
    // state.  Eventually we will get a ROLLBACK command which will
    // get us out of this state.  (It is up to other code to ensure
    // that no commands other than ROLLBACK will be processed in these
    // states.)
    case TBLOCK_ABORT:
    case TBLOCK_SUBABORT:
      break;
    // These cases are invalid.
    case TBLOCK_STARTED:
    case TBLOCK_BEGIN:
    case TBLOCK_PARALLEL_INPROGRESS:
    case TBLOCK_SUBBEGIN:
    case TBLOCK_END:
    case TBLOCK_SUBRELEASE:
    case TBLOCK_SUBCOMMIT:
    case TBLOCK_ABORT_END:
    case TBLOCK_SUBABORT_END:
    case TBLOCK_ABORT_PENDING:
    case TBLOCK_SUBABORT_PENDING:
    case TBLOCK_SUBRESTART:
    case TBLOCK_SUBABORT_RESTART:
    case TBLOCK_PREPARE:
      throw elog(21, $c, 3192, 'StartTransactionCommand')("StartTransactionCommand: unexpected state %s", BlockStateAsString(s.blockState));
      break;
  }
  // We must switch to CurTransactionContext before returning. This is
  // already done if we called StartTransaction, otherwise not.
  MemoryContextSwitchTo(CurTransactionContext);
}

/**
 * Simple system for saving and restoring transaction characteristics
 * (isolation level, read only, deferrable).  We need this for transaction
 * chaining, so that we can set the characteristics of the new transaction to
 * be the same as the previous one.  (We need something like this because the
 * GUC system resets the characteristics at transaction end, so for example
 * just skipping the reset in StartTransaction() won't work.)
 */
export function SaveTransactionCharacteristics(s: SavedTransactionCharacteristics): void {
  s.save_XactIsoLevel = XactIsoLevel;
  s.save_XactReadOnly = XactReadOnly;
  s.save_XactDeferrable = XactDeferrable;
}

export function RestoreTransactionCharacteristics(s: SavedTransactionCharacteristics): void {
  XactIsoLevel = s.save_XactIsoLevel;
  XactReadOnly = s.save_XactReadOnly;
  XactDeferrable = s.save_XactDeferrable;
}

/**
 * CommitTransactionCommand -- a wrapper function handling the
 *   loop over subtransactions to avoid a potentially dangerous recursion
 *   in CommitTransactionCommandInternal().
 */
export function CommitTransactionCommand(): void {
  // Repeatedly call CommitTransactionCommandInternal() until all the work
  // is done.
  while (!CommitTransactionCommandInternal()) {
  }
}

/**
 * CommitTransactionCommandInternal - a function doing an iteration of work
 *   regarding handling the commit transaction command.  In the case of
 *   subtransactions more than one iterations could be required.  Returns
 *   true when no more iterations required, false otherwise.
 */
export function CommitTransactionCommandInternal(): boolean {
  let s: TransactionStateData = CurrentTransactionState;
  const savetc = new SavedTransactionCharacteristics();
  // Must save in case we need to restore below
  SaveTransactionCharacteristics(savetc);
  switch (s.blockState) {
    // These shouldn't happen.  TBLOCK_DEFAULT means the previous
    // StartTransactionCommand didn't set the STARTED state
    // appropriately, while TBLOCK_PARALLEL_INPROGRESS should be ended
    // by EndParallelWorkerTransaction(), not this function.
    case TBLOCK_DEFAULT:
    case TBLOCK_PARALLEL_INPROGRESS:
      throw elog(22, $c, 3272, 'CommitTransactionCommandInternal')("CommitTransactionCommand: unexpected state %s", BlockStateAsString(s.blockState));
      break;
    // If we aren't in a transaction block, just do our usual
    // transaction commit, and return to the idle state.
    case TBLOCK_STARTED:
      CommitTransaction();
      s.blockState = TBLOCK_DEFAULT;
      break;
    // We are completing a "BEGIN TRANSACTION" command, so we change
    // to the "transaction block in progress" state and return.  (We
    // assume the BEGIN did nothing to the database, so we need no
    // CommandCounterIncrement.)
    case TBLOCK_BEGIN:
      s.blockState = TBLOCK_INPROGRESS;
      break;
    // This is the case when we have finished executing a command
    // someplace within a transaction block.  We increment the command
    // counter and return.
    case TBLOCK_INPROGRESS:
    case TBLOCK_IMPLICIT_INPROGRESS:
    case TBLOCK_SUBINPROGRESS:
      CommandCounterIncrement();
      break;
    // We are completing a "COMMIT" command.  Do it and return to the
    // idle state.
    case TBLOCK_END:
      CommitTransaction();
      s.blockState = TBLOCK_DEFAULT;
      if (s.chain) {
        StartTransaction();
        s.blockState = TBLOCK_INPROGRESS;
        s.chain = false;
        RestoreTransactionCharacteristics(savetc);
      }
      break;
    // Here we are in the middle of a transaction block but one of the
    // commands caused an abort so we do nothing but remain in the
    // abort state.  Eventually we will get a ROLLBACK command.
    case TBLOCK_ABORT:
    case TBLOCK_SUBABORT:
      break;
    // Here we were in an aborted transaction block and we just got
    // the ROLLBACK command from the user, so clean up the
    // already-aborted transaction and return to the idle state.
    case TBLOCK_ABORT_END:
      CleanupTransaction();
      s.blockState = TBLOCK_DEFAULT;
      if (s.chain) {
        StartTransaction();
        s.blockState = TBLOCK_INPROGRESS;
        s.chain = false;
        RestoreTransactionCharacteristics(savetc);
      }
      break;
    // Here we were in a perfectly good transaction block but the user
    // told us to ROLLBACK anyway.  We have to abort the transaction
    // and then clean up.
    case TBLOCK_ABORT_PENDING:
      AbortTransaction();
      CleanupTransaction();
      s.blockState = TBLOCK_DEFAULT;
      if (s.chain) {
        StartTransaction();
        s.blockState = TBLOCK_INPROGRESS;
        s.chain = false;
        RestoreTransactionCharacteristics(savetc);
      }
      break;
    // We are completing a "PREPARE TRANSACTION" command.  Do it and
    // return to the idle state.
    case TBLOCK_PREPARE:
      PrepareTransaction();
      s.blockState = TBLOCK_DEFAULT;
      break;
    // The user issued a SAVEPOINT inside a transaction block. Start a
    // subtransaction.  (DefineSavepoint already did PushTransaction,
    // so as to have someplace to put the SUBBEGIN state.)
    case TBLOCK_SUBBEGIN:
      StartSubTransaction();
      s.blockState = TBLOCK_SUBINPROGRESS;
      break;
    // The user issued a RELEASE command, so we end the current
    // subtransaction and return to the parent transaction. The parent
    // might be ended too, so repeat till we find an INPROGRESS
    // transaction or subtransaction.
    case TBLOCK_SUBRELEASE:
      do {
        CommitSubTransaction();
        s = CurrentTransactionState; // changed by pop
      } while (s.blockState === TBLOCK_SUBRELEASE);
      break;
    // The user issued a COMMIT, so we end the current subtransaction
    // hierarchy and perform final commit. We do this by rolling up
    // any subtransactions into their parent, which leads to O(N^2)
    // operations with respect to resource owners - this isn't that
    // bad until we approach a thousands of savepoints but is
    // necessary for correctness should after triggers create new
    // resource owners.
    case TBLOCK_SUBCOMMIT:
      do {
        CommitSubTransaction();
        s = CurrentTransactionState; // changed by pop
      } while (s.blockState === TBLOCK_SUBCOMMIT);
      // If we had a COMMIT command, finish off the main xact too
      if (s.blockState === TBLOCK_END) {
        // Save the characteristics again, now that the
        // subtransactions are committed.  A subtransaction may have
        // switched to read-only, which should not be inherited by the
        // next AND CHAIN, if any.
        SaveTransactionCharacteristics(savetc);
        CommitTransaction();
        s.blockState = TBLOCK_DEFAULT;
        if (s.chain) {
          StartTransaction();
          s.blockState = TBLOCK_INPROGRESS;
          s.chain = false;
          RestoreTransactionCharacteristics(savetc);
        }
      } else if (s.blockState === TBLOCK_PREPARE) {
        PrepareTransaction();
        s.blockState = TBLOCK_DEFAULT;
      } else {
        throw elog(21, $c, 3446, 'CommitTransactionCommandInternal')("CommitTransactionCommand: unexpected state %s", BlockStateAsString(s.blockState));
      }
      break;
    // The current already-failed subtransaction is ending due to a
    // ROLLBACK or ROLLBACK TO command, so pop it and recursively
    // examine the parent (which could be in any of several states).
    // As we need to examine the parent, return false to request the
    // caller to do the next iteration.
    case TBLOCK_SUBABORT_END:
      CleanupSubTransaction();
      return false;
    // As above, but it's not dead yet, so abort first.
    case TBLOCK_SUBABORT_PENDING:
      AbortSubTransaction();
      CleanupSubTransaction();
      return false;
    // The current subtransaction is the target of a ROLLBACK TO
    // command.  Abort and pop it, then start a new subtransaction
    // with the same name.
    case TBLOCK_SUBRESTART:
      {
        let name: Ptr = null;
        let savepointLevel: number = 0;
        // save name and keep Cleanup from freeing it
        name = s.name;
        s.name = null;
        savepointLevel = s.savepointLevel;
        AbortSubTransaction();
        CleanupSubTransaction();
        DefineSavepoint(null);
        s = CurrentTransactionState; // changed by push
        s.name = name;
        s.savepointLevel = savepointLevel;
        // This is the same as TBLOCK_SUBBEGIN case
        StartSubTransaction();
        s.blockState = TBLOCK_SUBINPROGRESS;
      }
      break;
    // Same as above, but the subtransaction had already failed, so we
    // don't need AbortSubTransaction.
    case TBLOCK_SUBABORT_RESTART:
      {
        let name: Ptr = null;
        let savepointLevel: number = 0;
        // save name and keep Cleanup from freeing it
        name = s.name;
        s.name = null;
        savepointLevel = s.savepointLevel;
        CleanupSubTransaction();
        DefineSavepoint(null);
        s = CurrentTransactionState; // changed by push
        s.name = name;
        s.savepointLevel = savepointLevel;
        // This is the same as TBLOCK_SUBBEGIN case
        StartSubTransaction();
        s.blockState = TBLOCK_SUBINPROGRESS;
      }
      break;
  }
  // Done, no more iterations required
  return true;
}

/**
 * AbortCurrentTransaction -- a wrapper function handling the
 *   loop over subtransactions to avoid potentially dangerous recursion in
 *   AbortCurrentTransactionInternal().
 */
export function AbortCurrentTransaction(): void {
  // Repeatedly call AbortCurrentTransactionInternal() until all the work is
  // done.
  while (!AbortCurrentTransactionInternal()) {
  }
}

/**
 * AbortCurrentTransactionInternal - a function doing an iteration of work
 *   regarding handling the current transaction abort.  In the case of
 *   subtransactions more than one iterations could be required.  Returns
 *   true when no more iterations required, false otherwise.
 */
export function AbortCurrentTransactionInternal(): boolean {
  const s: TransactionStateData = CurrentTransactionState;
  const savetc = new SavedTransactionCharacteristics();
  // Must save in case we need to restore below
  SaveTransactionCharacteristics(savetc);
  switch (s.blockState) {
    case TBLOCK_DEFAULT:
      if (s.state === TRANS_DEFAULT) {
        // we are idle, so nothing to do
      } else {
        // We can get here after an error during transaction start
        // (state will be TRANS_START).  Need to clean up the
        // incompletely started transaction.  First, adjust the
        // low-level state to suppress warning message from
        // AbortTransaction.
        if (s.state === TRANS_START) {
          s.state = TRANS_INPROGRESS;
        }
        AbortTransaction();
        CleanupTransaction();
      }
      break;
    // If we aren't in a transaction block, we just do the basic abort
    // & cleanup transaction.  For this purpose, we treat an implicit
    // transaction block as if it were a simple statement.
    case TBLOCK_STARTED:
    case TBLOCK_IMPLICIT_INPROGRESS:
      AbortTransaction();
      CleanupTransaction();
      s.blockState = TBLOCK_DEFAULT;
      break;
    // If we are in TBLOCK_BEGIN it means something screwed up right
    // after reading "BEGIN TRANSACTION".  We assume that the user
    // will interpret the error as meaning the BEGIN failed to get him
    // into a transaction block, so we should abort and return to idle
    // state.
    case TBLOCK_BEGIN:
      AbortTransaction();
      CleanupTransaction();
      s.blockState = TBLOCK_DEFAULT;
      break;
    // We are somewhere in a transaction block and we've gotten a
    // failure, so we abort the transaction and set up the persistent
    // ABORT state.  We will stay in ABORT until we get a ROLLBACK.
    case TBLOCK_INPROGRESS:
    case TBLOCK_PARALLEL_INPROGRESS:
      AbortTransaction();
      // AbortTransaction() has reset the transaction characteristics;
      // restore them for AND CHAIN.
      RestoreTransactionCharacteristics(savetc);
      s.blockState = TBLOCK_ABORT;
      // CleanupTransaction happens when we exit TBLOCK_ABORT_END
      break;
    // Here, we failed while trying to COMMIT.  Clean up the
    // transaction and return to idle state (we do not want to stay in
    // the transaction).
    case TBLOCK_END:
      AbortTransaction();
      CleanupTransaction();
      s.blockState = TBLOCK_DEFAULT;
      break;
    // Here, we are already in an aborted transaction state and are
    // waiting for a ROLLBACK, but for some reason we failed again! So
    // we just remain in the abort state.
    case TBLOCK_ABORT:
    case TBLOCK_SUBABORT:
      break;
    // We are in a failed transaction and we got the ROLLBACK command.
    // We have already aborted, we just need to cleanup and go to idle
    // state.
    case TBLOCK_ABORT_END:
      CleanupTransaction();
      s.blockState = TBLOCK_DEFAULT;
      break;
    // We are in a live transaction and we got a ROLLBACK command.
    // Abort, cleanup, go to idle state.
    case TBLOCK_ABORT_PENDING:
      AbortTransaction();
      CleanupTransaction();
      s.blockState = TBLOCK_DEFAULT;
      break;
    // Here, we failed while trying to PREPARE.  Clean up the
    // transaction and return to idle state (we do not want to stay in
    // the transaction).
    case TBLOCK_PREPARE:
      AbortTransaction();
      CleanupTransaction();
      s.blockState = TBLOCK_DEFAULT;
      break;
    // We got an error inside a subtransaction.  Abort just the
    // subtransaction, and go to the persistent SUBABORT state until
    // we get ROLLBACK.
    case TBLOCK_SUBINPROGRESS:
      AbortSubTransaction();
      s.blockState = TBLOCK_SUBABORT;
      break;
    // If we failed while trying to create a subtransaction, clean up
    // the broken subtransaction and abort the parent.  The same
    // applies if we get a failure while ending a subtransaction.  As
    // we need to abort the parent, return false to request the caller
    // to do the next iteration.
    case TBLOCK_SUBBEGIN:
    case TBLOCK_SUBRELEASE:
    case TBLOCK_SUBCOMMIT:
    case TBLOCK_SUBABORT_PENDING:
    case TBLOCK_SUBRESTART:
      AbortSubTransaction();
      CleanupSubTransaction();
      return false;
    // Same as above, except the Abort() was already done.
    case TBLOCK_SUBABORT_END:
    case TBLOCK_SUBABORT_RESTART:
      CleanupSubTransaction();
      return false;
  }
  // Done, no more iterations required
  return true;
}

/**
 * PreventInTransactionBlock
 *
 * This routine is to be called by statements that must not run inside
 * a transaction block, typically because they have non-rollback-able
 * side effects or do internal commits.
 *
 * If this routine completes successfully, then the calling statement is
 * guaranteed that if it completes without error, its results will be
 * committed immediately.
 *
 * If we have already started a transaction block, issue an error; also issue
 * an error if we appear to be running inside a user-defined function (which
 * could issue more commands and possibly cause a failure after the statement
 * completes).  Subtransactions are verboten too.
 *
 * We must also set XACT_FLAGS_NEEDIMMEDIATECOMMIT in MyXactFlags, to ensure
 * that postgres.c follows through by committing after the statement is done.
 *
 * isTopLevel: passed down from ProcessUtility to determine whether we are
 * inside a function.  (We will always fail if this is false, but it's
 * convenient to centralize the check here instead of making callers do it.)
 * stmtType: statement type name, for error messages.
 */
export function PreventInTransactionBlock(isTopLevel: boolean, stmtType: Ptr): void {
  // xact block already started?
  if (IsTransactionBlock()) {
    throw ereport(21, $c, 3751, 'PreventInTransactionBlock')(errcode(16777538), errmsg("%s cannot run inside a transaction block", stmtType));
  }
  // translator: %s represents an SQL statement name
  // subtransaction?
  if (IsSubTransaction()) {
    throw ereport(21, $c, 3761, 'PreventInTransactionBlock')(errcode(16777538), errmsg("%s cannot run inside a subtransaction", stmtType));
  }
  // translator: %s represents an SQL statement name
  // inside a function call?
  if (!isTopLevel) {
    throw ereport(21, $c, 3771, 'PreventInTransactionBlock')(errcode(16777538), errmsg("%s cannot be executed from a function or procedure", stmtType));
  }
  // translator: %s represents an SQL statement name
  // If we got past IsTransactionBlock test, should be in default state
  if (CurrentTransactionState.blockState !== TBLOCK_DEFAULT && CurrentTransactionState.blockState !== TBLOCK_STARTED) {
    throw elog(22, $c, 3780, 'PreventInTransactionBlock')("cannot prevent transaction chain");
  }
  // All okay.  Set the flag to make sure the right thing happens later.
  MyXactFlags = (MyXactFlags >>> 0 | XACT_FLAGS_NEEDIMMEDIATECOMMIT) >>> 0 | 0;
}

/**
 * WarnNoTransactionBlock
 * RequireTransactionBlock
 *
 * These two functions allow for warnings or errors if a command is executed
 * outside of a transaction block.  This is useful for commands that have no
 * effects that persist past transaction end (and so calling them outside a
 * transaction block is presumably an error).  DECLARE CURSOR is an example.
 * While top-level transaction control commands (BEGIN/COMMIT/ABORT) and SET
 * that have no effect issue warnings, all other no-effect commands generate
 * errors.
 *
 * If we appear to be running inside a user-defined function, we do not
 * issue anything, since the function could issue more commands that make
 * use of the current statement's results.  Likewise subtransactions.
 * Thus these are inverses for PreventInTransactionBlock.
 *
 * isTopLevel: passed down from ProcessUtility to determine whether we are
 * inside a function.
 * stmtType: statement type name, for warning or error messages.
 */
export function WarnNoTransactionBlock(isTopLevel: boolean, stmtType: Ptr): void {
  CheckTransactionBlock(isTopLevel, false, stmtType);
}

export function RequireTransactionBlock(isTopLevel: boolean, stmtType: Ptr): void {
  CheckTransactionBlock(isTopLevel, true, stmtType);
}

/** This is the implementation of the above two. */
export function CheckTransactionBlock(isTopLevel: boolean, throwError: boolean, stmtType: Ptr): void {
  // xact block already started?
  if (IsTransactionBlock()) {
    return;
  }
  // subtransaction?
  if (IsSubTransaction()) {
    return;
  }
  // inside a function call?
  if (!isTopLevel) {
    return;
  }
  ereport(throwError ? 21 : 19, $c, 3843, 'CheckTransactionBlock')?.(errcode(16908610), errmsg("%s can only be used in transaction blocks", stmtType));
  // translator: %s represents an SQL statement name
}

/**
 * IsInTransactionBlock
 *
 * This routine is for statements that need to behave differently inside
 * a transaction block than when running as single commands.  ANALYZE is
 * currently the only example.
 *
 * If this routine returns "false", then the calling statement is allowed
 * to perform internal transaction-commit-and-start cycles; there is not a
 * risk of messing up any transaction already in progress.  (Note that this
 * is not the identical guarantee provided by PreventInTransactionBlock,
 * since we will not force a post-statement commit.)
 *
 * isTopLevel: passed down from ProcessUtility to determine whether we are
 * inside a function.
 */
export function IsInTransactionBlock(isTopLevel: boolean): boolean {
  // Return true on same conditions that would make
  // PreventInTransactionBlock error out
  if (IsTransactionBlock()) {
    return true;
  }
  if (IsSubTransaction()) {
    return true;
  }
  if (!isTopLevel) {
    return true;
  }
  if (CurrentTransactionState.blockState !== TBLOCK_DEFAULT && CurrentTransactionState.blockState !== TBLOCK_STARTED) {
    return true;
  }
  return false;
}

/**
 * Register or deregister callback functions for start- and end-of-xact
 * operations.
 *
 * These functions are intended for use by dynamically loaded modules.
 * For built-in modules we generally just hardwire the appropriate calls
 * (mainly because it's easier to control the order that way, where needed).
 *
 * At transaction end, the callback occurs post-commit or post-abort, so the
 * callback functions can only do noncritical cleanup.
 */
export function RegisterXactCallback(callback: XactCallback, arg: any): void {
  let item: XactCallbackItem = null;
  item = new XactCallbackItem();
  item.callback = callback;
  item.arg = arg;
  item.next = Xact_callbacks;
  Xact_callbacks = item;
}

export function UnregisterXactCallback(callback: XactCallback, arg: any): void {
  let item: XactCallbackItem = null;
  let prev: XactCallbackItem = null;
  prev = null;
  for (item = Xact_callbacks; item; prev = item, item = item.next) {
    if (item.callback === callback && samePtr(item.arg, arg)) {
      if (prev) {
        prev.next = item.next;
      } else {
        Xact_callbacks = item.next;
      }
      pfree(item);
      break;
    }
  }
}

export function CallXactCallbacks(event: XactEvent): void {
  let item: XactCallbackItem = null;
  let next: XactCallbackItem = null;
  for (item = Xact_callbacks; item; item = next) {
    // allow callbacks to unregister themselves when called
    next = item.next;
    item.callback(event, item.arg);
  }
}

/**
 * Register or deregister callback functions for start- and end-of-subxact
 * operations.
 *
 * Pretty much same as above, but for subtransaction events.
 *
 * At subtransaction end, the callback occurs post-subcommit or post-subabort,
 * so the callback functions can only do noncritical cleanup.  At
 * subtransaction start, the callback is called when the subtransaction has
 * finished initializing.
 */
export function RegisterSubXactCallback(callback: SubXactCallback, arg: any): void {
  let item: SubXactCallbackItem = null;
  item = new SubXactCallbackItem();
  item.callback = callback;
  item.arg = arg;
  item.next = SubXact_callbacks;
  SubXact_callbacks = item;
}

export function UnregisterSubXactCallback(callback: SubXactCallback, arg: any): void {
  let item: SubXactCallbackItem = null;
  let prev: SubXactCallbackItem = null;
  prev = null;
  for (item = SubXact_callbacks; item; prev = item, item = item.next) {
    if (item.callback === callback && samePtr(item.arg, arg)) {
      if (prev) {
        prev.next = item.next;
      } else {
        SubXact_callbacks = item.next;
      }
      pfree(item);
      break;
    }
  }
}

export function CallSubXactCallbacks(event: SubXactEvent, mySubid: SubTransactionId, parentSubid: SubTransactionId): void {
  let item: SubXactCallbackItem = null;
  let next: SubXactCallbackItem = null;
  for (item = SubXact_callbacks; item; item = next) {
    // allow callbacks to unregister themselves when called
    next = item.next;
    item.callback(event, mySubid, parentSubid, item.arg);
  }
}

// transaction block support

/**
 * BeginTransactionBlock
 *   This executes a BEGIN command.
 */
export function BeginTransactionBlock(): void {
  const s: TransactionStateData = CurrentTransactionState;
  switch (s.blockState) {
    // We are not inside a transaction block, so allow one to begin.
    case TBLOCK_STARTED:
      s.blockState = TBLOCK_BEGIN;
      break;
    // BEGIN converts an implicit transaction block to a regular one.
    // (Note that we allow this even if we've already done some
    // commands, which is a bit odd but matches historical practice.)
    case TBLOCK_IMPLICIT_INPROGRESS:
      s.blockState = TBLOCK_BEGIN;
      break;
    // Already a transaction block in progress.
    case TBLOCK_INPROGRESS:
    case TBLOCK_PARALLEL_INPROGRESS:
    case TBLOCK_SUBINPROGRESS:
    case TBLOCK_ABORT:
    case TBLOCK_SUBABORT:
      ereport(19, $c, 4052, 'BeginTransactionBlock')?.(errcode(16777538), errmsg("there is already a transaction in progress"));
      break;
    // These cases are invalid.
    case TBLOCK_DEFAULT:
    case TBLOCK_BEGIN:
    case TBLOCK_SUBBEGIN:
    case TBLOCK_END:
    case TBLOCK_SUBRELEASE:
    case TBLOCK_SUBCOMMIT:
    case TBLOCK_ABORT_END:
    case TBLOCK_SUBABORT_END:
    case TBLOCK_ABORT_PENDING:
    case TBLOCK_SUBABORT_PENDING:
    case TBLOCK_SUBRESTART:
    case TBLOCK_SUBABORT_RESTART:
    case TBLOCK_PREPARE:
      throw elog(22, $c, 4071, 'BeginTransactionBlock')("BeginTransactionBlock: unexpected state %s", BlockStateAsString(s.blockState));
      break;
  }
}

/**
 * PrepareTransactionBlock
 *   This executes a PREPARE command.
 *
 * Since PREPARE may actually do a ROLLBACK, the result indicates what
 * happened: true for PREPARE, false for ROLLBACK.
 *
 * Note that we don't actually do anything here except change blockState.
 * The real work will be done in the upcoming PrepareTransaction().
 * We do it this way because it's not convenient to change memory context,
 * resource owner, etc while executing inside a Portal.
 */
export function PrepareTransactionBlock(gid: Ptr): boolean {
  let s: TransactionStateData = null;
  let result: boolean = false;
  // Set up to commit the current transaction
  result = EndTransactionBlock(false);
  // If successful, change outer tblock state to PREPARE
  if (result) {
    s = CurrentTransactionState;
    while (s.parent !== null) {
      s = s.parent;
    }
    if (s.blockState === TBLOCK_END) {
      // Save GID where PrepareTransaction can find it again
      prepareGID = MemoryContextStrdup(TopTransactionContext, gid);
      s.blockState = TBLOCK_PREPARE;
    } else {
      // ignore case where we are not in a transaction;
      // EndTransactionBlock already issued a warning.
      // Don't send back a PREPARE result tag...
      result = false;
    }
  }
  return result;
}

/**
 * EndTransactionBlock
 *   This executes a COMMIT command.
 *
 * Since COMMIT may actually do a ROLLBACK, the result indicates what
 * happened: true for COMMIT, false for ROLLBACK.
 *
 * Note that we don't actually do anything here except change blockState.
 * The real work will be done in the upcoming CommitTransactionCommand().
 * We do it this way because it's not convenient to change memory context,
 * resource owner, etc while executing inside a Portal.
 */
export function EndTransactionBlock(chain: boolean): boolean {
  let s: TransactionStateData = CurrentTransactionState;
  let result: boolean = false;
  switch (s.blockState) {
    // We are in a transaction block, so tell CommitTransactionCommand
    // to COMMIT.
    case TBLOCK_INPROGRESS:
      s.blockState = TBLOCK_END;
      result = true;
      break;
    // We are in an implicit transaction block.  If AND CHAIN was
    // specified, error.  Otherwise commit, but issue a warning
    // because there was no explicit BEGIN before this.
    case TBLOCK_IMPLICIT_INPROGRESS:
      if (chain) {
        throw ereport(21, $c, 4165, 'EndTransactionBlock')(errcode(16908610), errmsg("%s can only be used in transaction blocks", "COMMIT AND CHAIN"));
      } else {
        // translator: %s represents an SQL statement name
        ereport(19, $c, 4171, 'EndTransactionBlock')?.(errcode(16908610), errmsg("there is no transaction in progress"));
      }
      s.blockState = TBLOCK_END;
      result = true;
      break;
    // We are in a failed transaction block.  Tell
    // CommitTransactionCommand it's time to exit the block.
    case TBLOCK_ABORT:
      s.blockState = TBLOCK_ABORT_END;
      break;
    // We are in a live subtransaction block.  Set up to subcommit all
    // open subtransactions and then commit the main transaction.
    case TBLOCK_SUBINPROGRESS:
      while (s.parent !== null) {
        if (s.blockState === TBLOCK_SUBINPROGRESS) {
          s.blockState = TBLOCK_SUBCOMMIT;
        } else {
          throw elog(22, $c, 4196, 'EndTransactionBlock')("EndTransactionBlock: unexpected state %s", BlockStateAsString(s.blockState));
        }
        s = s.parent;
      }
      if (s.blockState === TBLOCK_INPROGRESS) {
        s.blockState = TBLOCK_END;
      } else {
        throw elog(22, $c, 4203, 'EndTransactionBlock')("EndTransactionBlock: unexpected state %s", BlockStateAsString(s.blockState));
      }
      result = true;
      break;
    // Here we are inside an aborted subtransaction.  Treat the COMMIT
    // as ROLLBACK: set up to abort everything and exit the main
    // transaction.
    case TBLOCK_SUBABORT:
      while (s.parent !== null) {
        if (s.blockState === TBLOCK_SUBINPROGRESS) {
          s.blockState = TBLOCK_SUBABORT_PENDING;
        } else if (s.blockState === TBLOCK_SUBABORT) {
          s.blockState = TBLOCK_SUBABORT_END;
        } else {
          throw elog(22, $c, 4221, 'EndTransactionBlock')("EndTransactionBlock: unexpected state %s", BlockStateAsString(s.blockState));
        }
        s = s.parent;
      }
      if (s.blockState === TBLOCK_INPROGRESS) {
        s.blockState = TBLOCK_ABORT_PENDING;
      } else if (s.blockState === TBLOCK_ABORT) {
        s.blockState = TBLOCK_ABORT_END;
      } else {
        throw elog(22, $c, 4230, 'EndTransactionBlock')("EndTransactionBlock: unexpected state %s", BlockStateAsString(s.blockState));
      }
      break;
    // The user issued COMMIT when not inside a transaction.  For
    // COMMIT without CHAIN, issue a WARNING, staying in
    // TBLOCK_STARTED state.  The upcoming call to
    // CommitTransactionCommand() will then close the transaction and
    // put us back into the default state.  For COMMIT AND CHAIN,
    // error.
    case TBLOCK_STARTED:
      if (chain) {
        throw ereport(21, $c, 4244, 'EndTransactionBlock')(errcode(16908610), errmsg("%s can only be used in transaction blocks", "COMMIT AND CHAIN"));
      } else {
        // translator: %s represents an SQL statement name
        ereport(19, $c, 4250, 'EndTransactionBlock')?.(errcode(16908610), errmsg("there is no transaction in progress"));
      }
      result = true;
      break;
    // The user issued a COMMIT that somehow ran inside a parallel
    // worker.  We can't cope with that.
    case TBLOCK_PARALLEL_INPROGRESS:
      throw ereport(22, $c, 4261, 'EndTransactionBlock')(errcode(322), errmsg("cannot commit during a parallel operation"));
      break;
    // These cases are invalid.
    case TBLOCK_DEFAULT:
    case TBLOCK_BEGIN:
    case TBLOCK_SUBBEGIN:
    case TBLOCK_END:
    case TBLOCK_SUBRELEASE:
    case TBLOCK_SUBCOMMIT:
    case TBLOCK_ABORT_END:
    case TBLOCK_SUBABORT_END:
    case TBLOCK_ABORT_PENDING:
    case TBLOCK_SUBABORT_PENDING:
    case TBLOCK_SUBRESTART:
    case TBLOCK_SUBABORT_RESTART:
    case TBLOCK_PREPARE:
      throw elog(22, $c, 4280, 'EndTransactionBlock')("EndTransactionBlock: unexpected state %s", BlockStateAsString(s.blockState));
      break;
  }
  s.chain = chain;
  return result;
}

/**
 * UserAbortTransactionBlock
 *   This executes a ROLLBACK command.
 *
 * As above, we don't actually do anything here except change blockState.
 */
export function UserAbortTransactionBlock(chain: boolean): void {
  let s: TransactionStateData = CurrentTransactionState;
  switch (s.blockState) {
    // We are inside a transaction block and we got a ROLLBACK command
    // from the user, so tell CommitTransactionCommand to abort and
    // exit the transaction block.
    case TBLOCK_INPROGRESS:
      s.blockState = TBLOCK_ABORT_PENDING;
      break;
    // We are inside a failed transaction block and we got a ROLLBACK
    // command from the user.  Abort processing is already done, so
    // CommitTransactionCommand just has to cleanup and go back to
    // idle state.
    case TBLOCK_ABORT:
      s.blockState = TBLOCK_ABORT_END;
      break;
    // We are inside a subtransaction.  Mark everything up to top
    // level as exitable.
    case TBLOCK_SUBINPROGRESS:
    case TBLOCK_SUBABORT:
      while (s.parent !== null) {
        if (s.blockState === TBLOCK_SUBINPROGRESS) {
          s.blockState = TBLOCK_SUBABORT_PENDING;
        } else if (s.blockState === TBLOCK_SUBABORT) {
          s.blockState = TBLOCK_SUBABORT_END;
        } else {
          throw elog(22, $c, 4340, 'UserAbortTransactionBlock')("UserAbortTransactionBlock: unexpected state %s", BlockStateAsString(s.blockState));
        }
        s = s.parent;
      }
      if (s.blockState === TBLOCK_INPROGRESS) {
        s.blockState = TBLOCK_ABORT_PENDING;
      } else if (s.blockState === TBLOCK_ABORT) {
        s.blockState = TBLOCK_ABORT_END;
      } else {
        throw elog(22, $c, 4349, 'UserAbortTransactionBlock')("UserAbortTransactionBlock: unexpected state %s", BlockStateAsString(s.blockState));
      }
      break;
    // The user issued ABORT when not inside a transaction.  For
    // ROLLBACK without CHAIN, issue a WARNING and go to abort state.
    // The upcoming call to CommitTransactionCommand() will then put
    // us back into the default state.  For ROLLBACK AND CHAIN, error.
    //
    // We do the same thing with ABORT inside an implicit transaction,
    // although in this case we might be rolling back actual database
    // state changes.  (It's debatable whether we should issue a
    // WARNING in this case, but we have done so historically.)
    case TBLOCK_STARTED:
    case TBLOCK_IMPLICIT_INPROGRESS:
      if (chain) {
        throw ereport(21, $c, 4367, 'UserAbortTransactionBlock')(errcode(16908610), errmsg("%s can only be used in transaction blocks", "ROLLBACK AND CHAIN"));
      } else {
        // translator: %s represents an SQL statement name
        ereport(19, $c, 4373, 'UserAbortTransactionBlock')?.(errcode(16908610), errmsg("there is no transaction in progress"));
      }
      s.blockState = TBLOCK_ABORT_PENDING;
      break;
    // The user issued an ABORT that somehow ran inside a parallel
    // worker.  We can't cope with that.
    case TBLOCK_PARALLEL_INPROGRESS:
      throw ereport(22, $c, 4384, 'UserAbortTransactionBlock')(errcode(322), errmsg("cannot abort during a parallel operation"));
      break;
    // These cases are invalid.
    case TBLOCK_DEFAULT:
    case TBLOCK_BEGIN:
    case TBLOCK_SUBBEGIN:
    case TBLOCK_END:
    case TBLOCK_SUBRELEASE:
    case TBLOCK_SUBCOMMIT:
    case TBLOCK_ABORT_END:
    case TBLOCK_SUBABORT_END:
    case TBLOCK_ABORT_PENDING:
    case TBLOCK_SUBABORT_PENDING:
    case TBLOCK_SUBRESTART:
    case TBLOCK_SUBABORT_RESTART:
    case TBLOCK_PREPARE:
      throw elog(22, $c, 4403, 'UserAbortTransactionBlock')("UserAbortTransactionBlock: unexpected state %s", BlockStateAsString(s.blockState));
      break;
  }
  s.chain = chain;
}

/**
 * BeginImplicitTransactionBlock
 *   Start an implicit transaction block if we're not already in one.
 *
 * Unlike BeginTransactionBlock, this is called directly from the main loop
 * in postgres.c, not within a Portal.  So we can just change blockState
 * without a lot of ceremony.  We do not expect caller to do
 * CommitTransactionCommand/StartTransactionCommand.
 */
export function BeginImplicitTransactionBlock(): void {
  const s: TransactionStateData = CurrentTransactionState;
  // If we are in STARTED state (that is, no transaction block is open),
  // switch to IMPLICIT_INPROGRESS state, creating an implicit transaction
  // block.
  //
  // For caller convenience, we consider all other transaction states as
  // legal here; otherwise the caller would need its own state check, which
  // seems rather pointless.
  if (s.blockState === TBLOCK_STARTED) {
    s.blockState = TBLOCK_IMPLICIT_INPROGRESS;
  }
}

/**
 * EndImplicitTransactionBlock
 *   End an implicit transaction block, if we're in one.
 *
 * Like EndTransactionBlock, we just make any needed blockState change here.
 * The real work will be done in the upcoming CommitTransactionCommand().
 */
export function EndImplicitTransactionBlock(): void {
  const s: TransactionStateData = CurrentTransactionState;
  // If we are in IMPLICIT_INPROGRESS state, switch back to STARTED state,
  // allowing CommitTransactionCommand to commit whatever happened during
  // the implicit transaction block as though it were a single statement.
  //
  // For caller convenience, we consider all other transaction states as
  // legal here; otherwise the caller would need its own state check, which
  // seems rather pointless.
  if (s.blockState === TBLOCK_IMPLICIT_INPROGRESS) {
    s.blockState = TBLOCK_STARTED;
  }
}

/**
 * DefineSavepoint
 *   This executes a SAVEPOINT command.
 */
export function DefineSavepoint(name: Ptr): void {
  let s: TransactionStateData = CurrentTransactionState;
  // Workers synchronize transaction state at the beginning of each parallel
  // operation, so we can't account for new subtransactions after that
  // point.  (Note that this check will certainly error out if s->blockState
  // is TBLOCK_PARALLEL_INPROGRESS, so we can treat that as an invalid case
  // below.)
  if (IsInParallelMode() || ParallelWorkerNumber >= 0) {
    throw ereport(21, $c, 4483, 'DefineSavepoint')(errcode(322), errmsg("cannot define savepoints during a parallel operation"));
  }
  switch (s.blockState) {
    case TBLOCK_INPROGRESS:
    case TBLOCK_SUBINPROGRESS:
      // Normal subtransaction start
      PushTransaction();
      s = CurrentTransactionState; // changed by push
      // Savepoint names, like the TransactionState block itself, live
      // in TopTransactionContext.
      if (name) {
        s.name = MemoryContextStrdup(TopTransactionContext, name);
      }
      break;
    // We disallow savepoint commands in implicit transaction blocks.
    // There would be no great difficulty in allowing them so far as
    // this module is concerned, but a savepoint seems inconsistent
    // with exec_simple_query's behavior of abandoning the whole query
    // string upon error.  Also, the point of an implicit transaction
    // block (as opposed to a regular one) is to automatically close
    // after an error, so it's hard to see how a savepoint would fit
    // into that.
    //
    // The error messages for this are phrased as if there were no
    // active transaction block at all, which is historical but
    // perhaps could be improved.
    case TBLOCK_IMPLICIT_INPROGRESS:
      throw ereport(21, $c, 4518, 'DefineSavepoint')(errcode(16908610), errmsg("%s can only be used in transaction blocks", "SAVEPOINT"));
      // translator: %s represents an SQL statement name
      break;
    // These cases are invalid.
    case TBLOCK_DEFAULT:
    case TBLOCK_STARTED:
    case TBLOCK_BEGIN:
    case TBLOCK_PARALLEL_INPROGRESS:
    case TBLOCK_SUBBEGIN:
    case TBLOCK_END:
    case TBLOCK_SUBRELEASE:
    case TBLOCK_SUBCOMMIT:
    case TBLOCK_ABORT:
    case TBLOCK_SUBABORT:
    case TBLOCK_ABORT_END:
    case TBLOCK_SUBABORT_END:
    case TBLOCK_ABORT_PENDING:
    case TBLOCK_SUBABORT_PENDING:
    case TBLOCK_SUBRESTART:
    case TBLOCK_SUBABORT_RESTART:
    case TBLOCK_PREPARE:
      throw elog(22, $c, 4543, 'DefineSavepoint')("DefineSavepoint: unexpected state %s", BlockStateAsString(s.blockState));
      break;
  }
}

/**
 * ReleaseSavepoint
 *   This executes a RELEASE command.
 *
 * As above, we don't actually do anything here except change blockState.
 */
export function ReleaseSavepoint(name: Ptr): void {
  const s: TransactionStateData = CurrentTransactionState;
  let target: TransactionStateData = null;
  let xact: TransactionStateData = null;
  // Workers synchronize transaction state at the beginning of each parallel
  // operation, so we can't account for transaction state change after that
  // point.  (Note that this check will certainly error out if s->blockState
  // is TBLOCK_PARALLEL_INPROGRESS, so we can treat that as an invalid case
  // below.)
  if (IsInParallelMode() || ParallelWorkerNumber >= 0) {
    throw ereport(21, $c, 4570, 'ReleaseSavepoint')(errcode(322), errmsg("cannot release savepoints during a parallel operation"));
  }
  switch (s.blockState) {
    // We can't release a savepoint if there is no savepoint defined.
    case TBLOCK_INPROGRESS:
      throw ereport(21, $c, 4580, 'ReleaseSavepoint')(errcode(16778371), errmsg("savepoint \"%s\" does not exist", name));
      break;
    case TBLOCK_IMPLICIT_INPROGRESS:
      // See comment about implicit transactions in DefineSavepoint
      throw ereport(21, $c, 4587, 'ReleaseSavepoint')(errcode(16908610), errmsg("%s can only be used in transaction blocks", "RELEASE SAVEPOINT"));
      // translator: %s represents an SQL statement name
      break;
    // We are in a non-aborted subtransaction.  This is the only valid
    // case.
    case TBLOCK_SUBINPROGRESS:
      break;
    // These cases are invalid.
    case TBLOCK_DEFAULT:
    case TBLOCK_STARTED:
    case TBLOCK_BEGIN:
    case TBLOCK_PARALLEL_INPROGRESS:
    case TBLOCK_SUBBEGIN:
    case TBLOCK_END:
    case TBLOCK_SUBRELEASE:
    case TBLOCK_SUBCOMMIT:
    case TBLOCK_ABORT:
    case TBLOCK_SUBABORT:
    case TBLOCK_ABORT_END:
    case TBLOCK_SUBABORT_END:
    case TBLOCK_ABORT_PENDING:
    case TBLOCK_SUBABORT_PENDING:
    case TBLOCK_SUBRESTART:
    case TBLOCK_SUBABORT_RESTART:
    case TBLOCK_PREPARE:
      throw elog(22, $c, 4619, 'ReleaseSavepoint')("ReleaseSavepoint: unexpected state %s", BlockStateAsString(s.blockState));
      break;
  }
  for (target = s; target; target = target.parent) {
    if (target.name !== null && strcmp(target.name, name) === 0) {
      break;
    }
  }
  if (target === null) {
    throw ereport(21, $c, 4631, 'ReleaseSavepoint')(errcode(16778371), errmsg("savepoint \"%s\" does not exist", name));
  }
  // disallow crossing savepoint level boundaries
  if (target.savepointLevel !== s.savepointLevel) {
    throw ereport(21, $c, 4637, 'ReleaseSavepoint')(errcode(16778371), errmsg("savepoint \"%s\" does not exist within current savepoint level", name));
  }
  // Mark "commit pending" all subtransactions up to the target
  // subtransaction.  The actual commits will happen when control gets to
  // CommitTransactionCommand.
  xact = CurrentTransactionState;
  for (;;) {
    xact.blockState = TBLOCK_SUBRELEASE;
    if (xact === target) {
      break;
    }
    xact = xact.parent;
  }
}

/**
 * RollbackToSavepoint
 *   This executes a ROLLBACK TO <savepoint> command.
 *
 * As above, we don't actually do anything here except change blockState.
 */
export function RollbackToSavepoint(name: Ptr): void {
  const s: TransactionStateData = CurrentTransactionState;
  let target: TransactionStateData = null;
  let xact: TransactionStateData = null;
  // Workers synchronize transaction state at the beginning of each parallel
  // operation, so we can't account for transaction state change after that
  // point.  (Note that this check will certainly error out if s->blockState
  // is TBLOCK_PARALLEL_INPROGRESS, so we can treat that as an invalid case
  // below.)
  if (IsInParallelMode() || ParallelWorkerNumber >= 0) {
    throw ereport(21, $c, 4679, 'RollbackToSavepoint')(errcode(322), errmsg("cannot rollback to savepoints during a parallel operation"));
  }
  switch (s.blockState) {
    // We can't rollback to a savepoint if there is no savepoint
    // defined.
    case TBLOCK_INPROGRESS:
    case TBLOCK_ABORT:
      throw ereport(21, $c, 4691, 'RollbackToSavepoint')(errcode(16778371), errmsg("savepoint \"%s\" does not exist", name));
      break;
    case TBLOCK_IMPLICIT_INPROGRESS:
      // See comment about implicit transactions in DefineSavepoint
      throw ereport(21, $c, 4698, 'RollbackToSavepoint')(errcode(16908610), errmsg("%s can only be used in transaction blocks", "ROLLBACK TO SAVEPOINT"));
      // translator: %s represents an SQL statement name
      break;
    // There is at least one savepoint, so proceed.
    case TBLOCK_SUBINPROGRESS:
    case TBLOCK_SUBABORT:
      break;
    // These cases are invalid.
    case TBLOCK_DEFAULT:
    case TBLOCK_STARTED:
    case TBLOCK_BEGIN:
    case TBLOCK_PARALLEL_INPROGRESS:
    case TBLOCK_SUBBEGIN:
    case TBLOCK_END:
    case TBLOCK_SUBRELEASE:
    case TBLOCK_SUBCOMMIT:
    case TBLOCK_ABORT_END:
    case TBLOCK_SUBABORT_END:
    case TBLOCK_ABORT_PENDING:
    case TBLOCK_SUBABORT_PENDING:
    case TBLOCK_SUBRESTART:
    case TBLOCK_SUBABORT_RESTART:
    case TBLOCK_PREPARE:
      throw elog(22, $c, 4728, 'RollbackToSavepoint')("RollbackToSavepoint: unexpected state %s", BlockStateAsString(s.blockState));
      break;
  }
  for (target = s; target; target = target.parent) {
    if (target.name !== null && strcmp(target.name, name) === 0) {
      break;
    }
  }
  if (target === null) {
    throw ereport(21, $c, 4740, 'RollbackToSavepoint')(errcode(16778371), errmsg("savepoint \"%s\" does not exist", name));
  }
  // disallow crossing savepoint level boundaries
  if (target.savepointLevel !== s.savepointLevel) {
    throw ereport(21, $c, 4746, 'RollbackToSavepoint')(errcode(16778371), errmsg("savepoint \"%s\" does not exist within current savepoint level", name));
  }
  // Mark "abort pending" all subtransactions up to the target
  // subtransaction.  The actual aborts will happen when control gets to
  // CommitTransactionCommand.
  xact = CurrentTransactionState;
  for (;;) {
    if (xact === target) {
      break;
    }
    if (xact.blockState === TBLOCK_SUBINPROGRESS) {
      xact.blockState = TBLOCK_SUBABORT_PENDING;
    } else if (xact.blockState === TBLOCK_SUBABORT) {
      xact.blockState = TBLOCK_SUBABORT_END;
    } else {
      throw elog(22, $c, 4765, 'RollbackToSavepoint')("RollbackToSavepoint: unexpected state %s", BlockStateAsString(xact.blockState));
    }
    xact = xact.parent;
  }
  // And mark the target as "restart pending"
  if (xact.blockState === TBLOCK_SUBINPROGRESS) {
    xact.blockState = TBLOCK_SUBRESTART;
  } else if (xact.blockState === TBLOCK_SUBABORT) {
    xact.blockState = TBLOCK_SUBABORT_RESTART;
  } else {
    throw elog(22, $c, 4777, 'RollbackToSavepoint')("RollbackToSavepoint: unexpected state %s", BlockStateAsString(xact.blockState));
  }
}

/**
 * BeginInternalSubTransaction
 *   This is the same as DefineSavepoint except it allows TBLOCK_STARTED,
 *   TBLOCK_IMPLICIT_INPROGRESS, TBLOCK_PARALLEL_INPROGRESS, TBLOCK_END,
 *   and TBLOCK_PREPARE states, and therefore it can safely be used in
 *   functions that might be called when not inside a BEGIN block or when
 *   running deferred triggers at COMMIT/PREPARE time.  Also, it
 *   automatically does CommitTransactionCommand/StartTransactionCommand
 *   instead of expecting the caller to do it.
 */
export function BeginInternalSubTransaction(name: Ptr): void {
  let s: TransactionStateData = CurrentTransactionState;
  const save_ExitOnAnyError: boolean = ExitOnAnyError;
  // Errors within this function are improbable, but if one does happen we
  // force a FATAL exit.  Callers generally aren't prepared to handle losing
  // control, and moreover our transaction state is probably corrupted if we
  // fail partway through; so an ordinary ERROR longjmp isn't okay.
  set_ExitOnAnyError(true);
  // We do not check for parallel mode here.  It's permissible to start and
  // end "internal" subtransactions while in parallel mode, so long as no
  // new XIDs or command IDs are assigned.  Enforcement of that occurs in
  // AssignTransactionId() and CommandCounterIncrement().
  switch (s.blockState) {
    case TBLOCK_STARTED:
    case TBLOCK_INPROGRESS:
    case TBLOCK_IMPLICIT_INPROGRESS:
    case TBLOCK_PARALLEL_INPROGRESS:
    case TBLOCK_END:
    case TBLOCK_PREPARE:
    case TBLOCK_SUBINPROGRESS:
      // Normal subtransaction start
      PushTransaction();
      s = CurrentTransactionState; // changed by push
      // Savepoint names, like the TransactionState block itself, live
      // in TopTransactionContext.
      if (name) {
        s.name = MemoryContextStrdup(TopTransactionContext, name);
      }
      break;
    // These cases are invalid.
    case TBLOCK_DEFAULT:
    case TBLOCK_BEGIN:
    case TBLOCK_SUBBEGIN:
    case TBLOCK_SUBRELEASE:
    case TBLOCK_SUBCOMMIT:
    case TBLOCK_ABORT:
    case TBLOCK_SUBABORT:
    case TBLOCK_ABORT_END:
    case TBLOCK_SUBABORT_END:
    case TBLOCK_ABORT_PENDING:
    case TBLOCK_SUBABORT_PENDING:
    case TBLOCK_SUBRESTART:
    case TBLOCK_SUBABORT_RESTART:
      throw elog(22, $c, 4847, 'BeginInternalSubTransaction')("BeginInternalSubTransaction: unexpected state %s", BlockStateAsString(s.blockState));
      break;
  }
  CommitTransactionCommand();
  StartTransactionCommand();
  set_ExitOnAnyError(save_ExitOnAnyError);
}

/**
 * ReleaseCurrentSubTransaction
 *
 * RELEASE (ie, commit) the innermost subtransaction, regardless of its
 * savepoint name (if any).
 * NB: do NOT use CommitTransactionCommand/StartTransactionCommand with this.
 */
export function ReleaseCurrentSubTransaction(): void {
  let s: TransactionStateData = CurrentTransactionState;
  // We do not check for parallel mode here.  It's permissible to start and
  // end "internal" subtransactions while in parallel mode, so long as no
  // new XIDs or command IDs are assigned.
  if (s.blockState !== TBLOCK_SUBINPROGRESS) {
    throw elog(21, $c, 4877, 'ReleaseCurrentSubTransaction')("ReleaseCurrentSubTransaction: unexpected state %s", BlockStateAsString(s.blockState));
  }
  MemoryContextSwitchTo(CurTransactionContext);
  CommitSubTransaction();
  s = CurrentTransactionState; // changed by pop
}

/**
 * RollbackAndReleaseCurrentSubTransaction
 *
 * ROLLBACK and RELEASE (ie, abort) the innermost subtransaction, regardless
 * of its savepoint name (if any).
 * NB: do NOT use CommitTransactionCommand/StartTransactionCommand with this.
 */
export function RollbackAndReleaseCurrentSubTransaction(): void {
  let s: TransactionStateData = CurrentTransactionState;
  // We do not check for parallel mode here.  It's permissible to start and
  // end "internal" subtransactions while in parallel mode, so long as no
  // new XIDs or command IDs are assigned.
  switch (s.blockState) {
    // Must be in a subtransaction
    case TBLOCK_SUBINPROGRESS:
    case TBLOCK_SUBABORT:
      break;
    // These cases are invalid.
    case TBLOCK_DEFAULT:
    case TBLOCK_STARTED:
    case TBLOCK_BEGIN:
    case TBLOCK_IMPLICIT_INPROGRESS:
    case TBLOCK_PARALLEL_INPROGRESS:
    case TBLOCK_SUBBEGIN:
    case TBLOCK_INPROGRESS:
    case TBLOCK_END:
    case TBLOCK_SUBRELEASE:
    case TBLOCK_SUBCOMMIT:
    case TBLOCK_ABORT:
    case TBLOCK_ABORT_END:
    case TBLOCK_SUBABORT_END:
    case TBLOCK_ABORT_PENDING:
    case TBLOCK_SUBABORT_PENDING:
    case TBLOCK_SUBRESTART:
    case TBLOCK_SUBABORT_RESTART:
    case TBLOCK_PREPARE:
      throw elog(22, $c, 4930, 'RollbackAndReleaseCurrentSubTransaction')("RollbackAndReleaseCurrentSubTransaction: unexpected state %s", BlockStateAsString(s.blockState));
      break;
  }
  // Abort the current subtransaction, if needed.
  if (s.blockState === TBLOCK_SUBINPROGRESS) {
    AbortSubTransaction();
  }
  // And clean it up, too
  CleanupSubTransaction();
  s = CurrentTransactionState; // changed by pop
}

/**
 * AbortOutOfAnyTransaction
 *
 * This routine is provided for error recovery purposes.  It aborts any
 * active transaction or transaction block, leaving the system in a known
 * idle state.
 */
export function AbortOutOfAnyTransaction(): void {
  let s: TransactionStateData = CurrentTransactionState;
  // Ensure we're not running in a doomed memory context
  AtAbort_Memory();
  // Get out of any transaction or nested transaction
  do {
    switch (s.blockState) {
      case TBLOCK_DEFAULT:
        if (s.state === TRANS_DEFAULT) {
          // Not in a transaction, do nothing
        } else {
          // We can get here after an error during transaction start
          // (state will be TRANS_START).  Need to clean up the
          // incompletely started transaction.  First, adjust the
          // low-level state to suppress warning message from
          // AbortTransaction.
          if (s.state === TRANS_START) {
            s.state = TRANS_INPROGRESS;
          }
          AbortTransaction();
          CleanupTransaction();
        }
        break;
      case TBLOCK_STARTED:
      case TBLOCK_BEGIN:
      case TBLOCK_INPROGRESS:
      case TBLOCK_IMPLICIT_INPROGRESS:
      case TBLOCK_PARALLEL_INPROGRESS:
      case TBLOCK_END:
      case TBLOCK_ABORT_PENDING:
      case TBLOCK_PREPARE:
        // In a transaction, so clean up
        AbortTransaction();
        CleanupTransaction();
        s.blockState = TBLOCK_DEFAULT;
        break;
      case TBLOCK_ABORT:
      case TBLOCK_ABORT_END:
        // AbortTransaction is already done, still need Cleanup.
        // However, if we failed partway through running ROLLBACK,
        // there will be an active portal running that command, which
        // we need to shut down before doing CleanupTransaction.
        AtAbort_Portals();
        CleanupTransaction();
        s.blockState = TBLOCK_DEFAULT;
        break;
      // In a subtransaction, so clean it up and abort parent too
      case TBLOCK_SUBBEGIN:
      case TBLOCK_SUBINPROGRESS:
      case TBLOCK_SUBRELEASE:
      case TBLOCK_SUBCOMMIT:
      case TBLOCK_SUBABORT_PENDING:
      case TBLOCK_SUBRESTART:
        AbortSubTransaction();
        CleanupSubTransaction();
        s = CurrentTransactionState; // changed by pop
        break;
      case TBLOCK_SUBABORT:
      case TBLOCK_SUBABORT_END:
      case TBLOCK_SUBABORT_RESTART:
        // As above, but AbortSubTransaction already done
        if (s.curTransactionOwner) {
          // As in TBLOCK_ABORT, might have a live portal to zap
          AtSubAbort_Portals(s.subTransactionId, s.parent.subTransactionId, s.curTransactionOwner, s.parent.curTransactionOwner);
        }
        CleanupSubTransaction();
        s = CurrentTransactionState; // changed by pop
        break;
    }
  } while (s.blockState !== TBLOCK_DEFAULT);
  // Should be out of all subxacts now
  // Revert to TopMemoryContext, to ensure we exit in a well-defined state
  // whether there were any transactions to close or not.  (Callers that
  // don't intend to exit soon should switch to some other context to avoid
  // long-term memory leaks.)
  MemoryContextSwitchTo(TopMemoryContext);
}

/** IsTransactionBlock --- are we within a transaction block? */
export function IsTransactionBlock(): boolean {
  const s: TransactionStateData = CurrentTransactionState;
  if (s.blockState === TBLOCK_DEFAULT || s.blockState === TBLOCK_STARTED) {
    return false;
  }
  return true;
}

/**
 * IsTransactionOrTransactionBlock --- are we within either a transaction
 * or a transaction block?  (The backend is only really "idle" when this
 * returns false.)
 *
 * This should match up with IsTransactionBlock and IsTransactionState.
 */
export function IsTransactionOrTransactionBlock(): boolean {
  const s: TransactionStateData = CurrentTransactionState;
  if (s.blockState === TBLOCK_DEFAULT) {
    return false;
  }
  return true;
}

/** TransactionBlockStatusCode - return status code to send in ReadyForQuery */
export function TransactionBlockStatusCode(): number {
  const s: TransactionStateData = CurrentTransactionState;
  switch (s.blockState) {
    case TBLOCK_DEFAULT:
    case TBLOCK_STARTED:
      return 73 /* 'I' */; // idle --- not in transaction
    case TBLOCK_BEGIN:
    case TBLOCK_SUBBEGIN:
    case TBLOCK_INPROGRESS:
    case TBLOCK_IMPLICIT_INPROGRESS:
    case TBLOCK_PARALLEL_INPROGRESS:
    case TBLOCK_SUBINPROGRESS:
    case TBLOCK_END:
    case TBLOCK_SUBRELEASE:
    case TBLOCK_SUBCOMMIT:
    case TBLOCK_PREPARE:
      return 84 /* 'T' */; // in transaction
    case TBLOCK_ABORT:
    case TBLOCK_SUBABORT:
    case TBLOCK_ABORT_END:
    case TBLOCK_SUBABORT_END:
    case TBLOCK_ABORT_PENDING:
    case TBLOCK_SUBABORT_PENDING:
    case TBLOCK_SUBRESTART:
    case TBLOCK_SUBABORT_RESTART:
      return 69 /* 'E' */; // in failed transaction
  }
  // should never get here
  throw elog(22, $c, 5135, 'TransactionBlockStatusCode')("invalid transaction block state: %s", BlockStateAsString(s.blockState));
  return 0; // keep compiler quiet
}

/** IsSubTransaction */
export function IsSubTransaction(): boolean {
  const s: TransactionStateData = CurrentTransactionState;
  if (s.nestingLevel >= 2) {
    return true;
  }
  return false;
}

/**
 * StartSubTransaction
 *
 * If you're wondering why this is separate from PushTransaction: it's because
 * we can't conveniently do this stuff right inside DefineSavepoint.  The
 * SAVEPOINT utility command will be executed inside a Portal, and if we
 * muck with CurrentMemoryContext or CurrentResourceOwner then exit from
 * the Portal will undo those settings.  So we make DefineSavepoint just
 * push a dummy transaction block, and when control returns to the main
 * idle loop, CommitTransactionCommand will be called, and we'll come here
 * to finish starting the subtransaction.
 */
export function StartSubTransaction(): void {
  const s: TransactionStateData = CurrentTransactionState;
  if (s.state !== TRANS_DEFAULT) {
    elog(19, $c, 5172, 'StartSubTransaction')?.("StartSubTransaction while in %s state", TransStateAsString(s.state));
  }
  s.state = TRANS_START;
  // Initialize subsystems for new subtransaction
  //
  // must initialize resource-management stuff first
  AtSubStart_Memory();
  AtSubStart_ResourceOwner();
  AfterTriggerBeginSubXact();
  s.state = TRANS_INPROGRESS;
  // Call start-of-subxact callbacks
  CallSubXactCallbacks(SUBXACT_EVENT_START_SUB, s.subTransactionId, s.parent.subTransactionId);
  ShowTransactionState($("StartSubTransaction"));
}

/**
 * CommitSubTransaction
 *
 * The caller has to make sure to always reassign CurrentTransactionState
 * if it has a local pointer to it after calling this function.
 */
export function CommitSubTransaction(): void {
  const s: TransactionStateData = CurrentTransactionState;
  ShowTransactionState($("CommitSubTransaction"));
  if (s.state !== TRANS_INPROGRESS) {
    elog(19, $c, 5211, 'CommitSubTransaction')?.("CommitSubTransaction while in %s state", TransStateAsString(s.state));
  }
  // Pre-commit processing goes here
  CallSubXactCallbacks(SUBXACT_EVENT_PRE_COMMIT_SUB, s.subTransactionId, s.parent.subTransactionId);
  // If this subxact has started any unfinished parallel operation, clean up
  // its workers and exit parallel mode.  Warn about leaked resources.
  AtEOSubXact_Parallel(true, s.subTransactionId);
  if (s.parallelModeLevel !== 0) {
    elog(19, $c, 5226, 'CommitSubTransaction')?.("parallelModeLevel is %d not 0 at end of subtransaction", s.parallelModeLevel);
    s.parallelModeLevel = 0;
  }
  // Do the actual "commit", such as it is
  s.state = TRANS_COMMIT;
  // Must CCI to ensure commands of subtransaction are seen as done
  CommandCounterIncrement();
  // Prior to 8.4 we marked subcommit in clog at this point.  We now only
  // perform that step, if required, as part of the atomic update of the
  // whole transaction tree at top level commit or abort.
  // Post-commit cleanup
  if (Number(BigInt.asUintN(32, s.fullTransactionId.value)) !== 0) {
    AtSubCommit_childXids();
  }
  AfterTriggerEndSubXact(true);
  AtSubCommit_Portals(s.subTransactionId, s.parent.subTransactionId, s.parent.nestingLevel, s.parent.curTransactionOwner);
  AtEOSubXact_LargeObject(true, s.subTransactionId, s.parent.subTransactionId);
  AtSubCommit_Notify();
  CallSubXactCallbacks(SUBXACT_EVENT_COMMIT_SUB, s.subTransactionId, s.parent.subTransactionId);
  ResourceOwnerRelease(s.curTransactionOwner, RESOURCE_RELEASE_BEFORE_LOCKS, true, false);
  AtEOSubXact_RelationCache(true, s.subTransactionId, s.parent.subTransactionId);
  AtEOSubXact_TypeCache();
  AtEOSubXact_Inval(true);
  AtSubCommit_smgr();
  // The only lock we actually release here is the subtransaction XID lock.
  set_CurrentResourceOwner(s.curTransactionOwner);
  if (Number(BigInt.asUintN(32, s.fullTransactionId.value)) !== 0) {
    XactLockTableDelete(Number(BigInt.asUintN(32, s.fullTransactionId.value)));
  }
  // Other locks should get transferred to their parent resource owner.
  ResourceOwnerRelease(s.curTransactionOwner, RESOURCE_RELEASE_LOCKS, true, false);
  ResourceOwnerRelease(s.curTransactionOwner, RESOURCE_RELEASE_AFTER_LOCKS, true, false);
  AtEOXact_GUC(true, s.gucNestLevel);
  AtEOSubXact_SPI(true, s.subTransactionId);
  AtEOSubXact_on_commit_actions(true, s.subTransactionId, s.parent.subTransactionId);
  AtEOSubXact_Namespace(true, s.subTransactionId, s.parent.subTransactionId);
  AtEOSubXact_Files(true, s.subTransactionId, s.parent.subTransactionId);
  AtEOSubXact_HashTables(true, s.nestingLevel);
  AtEOSubXact_PgStat(true, s.nestingLevel);
  AtSubCommit_Snapshot(s.nestingLevel);
  // We need to restore the upper transaction's read-only state, in case the
  // upper is read-write while the child is read-only; GUC will incorrectly
  // think it should leave the child state in place.
  XactReadOnly = s.prevXactReadOnly;
  set_CurrentResourceOwner(s.parent.curTransactionOwner);
  set_CurTransactionResourceOwner(s.parent.curTransactionOwner);
  ResourceOwnerDelete(s.curTransactionOwner);
  s.curTransactionOwner = null;
  AtSubCommit_Memory();
  s.state = TRANS_DEFAULT;
  PopTransaction();
}

/** AbortSubTransaction */
export function AbortSubTransaction(): void {
  const s: TransactionStateData = CurrentTransactionState;
  // Prevent cancel/die interrupt while cleaning up
  set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
  // Make sure we have a valid memory context and resource owner
  AtSubAbort_Memory();
  AtSubAbort_ResourceOwner();
  // Release any LW locks we might be holding as quickly as possible.
  // (Regular locks, however, must be held till we finish aborting.)
  // Releasing LW locks is critical since we might try to grab them again
  // while cleaning up!
  //
  // FIXME This may be incorrect --- Are there some locks we should keep?
  // Buffer locks, for example?  I don't think so but I'm not sure.
  LWLockReleaseAll();
  // Cleanup waiting for LSN if any.
  WaitLSNCleanup();
  pgstat_report_wait_end();
  pgstat_progress_end_command();
  pgaio_error_cleanup();
  UnlockBuffers();
  // Reset WAL record construction state
  XLogResetInsertion();
  // Cancel condition variable sleep
  ConditionVariableCancelSleep();
  // Also clean up any open wait for lock, since the lock manager will choke
  // if we try to wait for another lock before doing this.
  LockErrorCleanup();
  // If any timeout events are still active, make sure the timeout interrupt
  // is scheduled.  This covers possible loss of a timeout interrupt due to
  // longjmp'ing out of the SIGINT handler (see notes in handle_sig_alarm).
  // We delay this till after LockErrorCleanup so that we don't uselessly
  // reschedule lock or deadlock check timeouts.
  reschedule_timeouts();
  // Re-enable signals, in case we got here by longjmp'ing out of a signal
  // handler.  We do this fairly early in the sequence so that the timeout
  // infrastructure will be functional if needed while aborting.
  sigprocmask(SIG_SETMASK, UnBlockSig, null);
  // check the current transaction state
  ShowTransactionState($("AbortSubTransaction"));
  if (s.state !== TRANS_INPROGRESS) {
    elog(19, $c, 5387, 'AbortSubTransaction')?.("AbortSubTransaction while in %s state", TransStateAsString(s.state));
  }
  s.state = TRANS_ABORT;
  // Reset user ID which might have been changed transiently.  (See notes in
  // AbortTransaction.)
  SetUserIdAndSecContext(s.prevUser, s.prevSecContext);
  // Forget about any active REINDEX.
  ResetReindexState(s.nestingLevel);
  // Reset logical streaming state.
  ResetLogicalStreamingState();
  // No need for SnapBuildResetExportedSnapshotState() here, snapshot
  // exports are not supported in subtransactions.
  // If this subxact has started any unfinished parallel operation, clean up
  // its workers and exit parallel mode.  Don't warn about leaked resources.
  AtEOSubXact_Parallel(false, s.subTransactionId);
  s.parallelModeLevel = 0;
  // We can skip all this stuff if the subxact failed before creating a
  // ResourceOwner...
  if (s.curTransactionOwner) {
    AfterTriggerEndSubXact(false);
    AtSubAbort_Portals(s.subTransactionId, s.parent.subTransactionId, s.curTransactionOwner, s.parent.curTransactionOwner);
    AtEOSubXact_LargeObject(false, s.subTransactionId, s.parent.subTransactionId);
    AtSubAbort_Notify();
    // Advertise the fact that we aborted in pg_xact.
    RecordTransactionAbort(true);
    // Post-abort cleanup
    if (Number(BigInt.asUintN(32, s.fullTransactionId.value)) !== 0) {
      AtSubAbort_childXids();
    }
    CallSubXactCallbacks(SUBXACT_EVENT_ABORT_SUB, s.subTransactionId, s.parent.subTransactionId);
    ResourceOwnerRelease(s.curTransactionOwner, RESOURCE_RELEASE_BEFORE_LOCKS, false, false);
    AtEOXact_Aio(false);
    AtEOSubXact_RelationCache(false, s.subTransactionId, s.parent.subTransactionId);
    AtEOSubXact_TypeCache();
    AtEOSubXact_Inval(false);
    ResourceOwnerRelease(s.curTransactionOwner, RESOURCE_RELEASE_LOCKS, false, false);
    ResourceOwnerRelease(s.curTransactionOwner, RESOURCE_RELEASE_AFTER_LOCKS, false, false);
    AtSubAbort_smgr();
    AtEOXact_GUC(false, s.gucNestLevel);
    AtEOSubXact_SPI(false, s.subTransactionId);
    AtEOSubXact_on_commit_actions(false, s.subTransactionId, s.parent.subTransactionId);
    AtEOSubXact_Namespace(false, s.subTransactionId, s.parent.subTransactionId);
    AtEOSubXact_Files(false, s.subTransactionId, s.parent.subTransactionId);
    AtEOSubXact_HashTables(false, s.nestingLevel);
    AtEOSubXact_PgStat(false, s.nestingLevel);
    AtSubAbort_Snapshot(s.nestingLevel);
  }
  // Restore the upper transaction's read-only state, too.  This should be
  // redundant with GUC's cleanup but we may as well do it for consistency
  // with the commit case.
  XactReadOnly = s.prevXactReadOnly;
  set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
}

/**
 * CleanupSubTransaction
 *
 * The caller has to make sure to always reassign CurrentTransactionState
 * if it has a local pointer to it after calling this function.
 */
export function CleanupSubTransaction(): void {
  const s: TransactionStateData = CurrentTransactionState;
  ShowTransactionState($("CleanupSubTransaction"));
  if (s.state !== TRANS_ABORT) {
    elog(19, $c, 5495, 'CleanupSubTransaction')?.("CleanupSubTransaction while in %s state", TransStateAsString(s.state));
  }
  AtSubCleanup_Portals(s.subTransactionId);
  set_CurrentResourceOwner(s.parent.curTransactionOwner);
  set_CurTransactionResourceOwner(s.parent.curTransactionOwner);
  if (s.curTransactionOwner) {
    ResourceOwnerDelete(s.curTransactionOwner);
  }
  s.curTransactionOwner = null;
  AtSubCleanup_Memory();
  s.state = TRANS_DEFAULT;
  PopTransaction();
}

/**
 * PushTransaction
 *   Create transaction state stack entry for a subtransaction
 *
 * The caller has to make sure to always reassign CurrentTransactionState
 * if it has a local pointer to it after calling this function.
 */
export function PushTransaction(): void {
  const p: TransactionStateData = CurrentTransactionState;
  let s: TransactionStateData = null;
  // We keep subtransaction state nodes in TopTransactionContext.
  s = new TransactionStateData();
  // Assign a subtransaction ID, watching out for counter wraparound.
  currentSubTransactionId = (currentSubTransactionId + 1) >>> 0;
  if (currentSubTransactionId === InvalidSubTransactionId) {
    currentSubTransactionId = (currentSubTransactionId - 1) >>> 0;
    pfree(s);
    throw ereport(21, $c, 5541, 'PushTransaction')(errcode(261), errmsg("cannot have more than 2^32-1 subtransactions in a transaction"));
  }
  // We can now stack a minimally valid subtransaction without fear of
  // failure.
  setPlain(s.fullTransactionId, FullTransactionIdFromEpochAndXid(0, 0), 8); // until assigned
  s.subTransactionId = currentSubTransactionId;
  s.parent = p;
  s.nestingLevel = p.nestingLevel + 1;
  s.gucNestLevel = NewGUCNestLevel();
  s.savepointLevel = p.savepointLevel;
  s.state = TRANS_DEFAULT;
  s.blockState = TBLOCK_SUBBEGIN;
  GetUserIdAndSecContext(s.prevUser$, s.prevSecContext$);
  s.prevXactReadOnly = XactReadOnly;
  s.startedInRecovery = p.startedInRecovery;
  s.parallelModeLevel = 0;
  s.parallelChildXact = p.parallelModeLevel !== 0 || p.parallelChildXact;
  s.topXidLogged = false;
  CurrentTransactionState = s;
  // AbortSubTransaction and CleanupSubTransaction have to be able to cope
  // with the subtransaction from here on out; in particular they should not
  // assume that it necessarily has a transaction context, resource owner,
  // or XID.
}

/**
 * PopTransaction
 *   Pop back to parent transaction state
 *
 * The caller has to make sure to always reassign CurrentTransactionState
 * if it has a local pointer to it after calling this function.
 */
export function PopTransaction(): void {
  const s: TransactionStateData = CurrentTransactionState;
  if (s.state !== TRANS_DEFAULT) {
    elog(19, $c, 5588, 'PopTransaction')?.("PopTransaction while in %s state", TransStateAsString(s.state));
  }
  if (s.parent === null) {
    throw elog(22, $c, 5592, 'PopTransaction')("PopTransaction with no parent");
  }
  CurrentTransactionState = s.parent;
  // Let's just make sure CurTransactionContext is good
  set_CurTransactionContext(s.parent.curTransactionContext);
  MemoryContextSwitchTo(CurTransactionContext);
  // Ditto for ResourceOwner links
  set_CurTransactionResourceOwner(s.parent.curTransactionOwner);
  set_CurrentResourceOwner(s.parent.curTransactionOwner);
  // Free the old child structure
  if (s.name) {
    pfree(s.name);
  }
  pfree(s);
}

/**
 * EstimateTransactionStateSpace
 *   Estimate the amount of space that will be needed by
 *   SerializeTransactionState.  It would be OK to overestimate slightly,
 *   but it's simple for us to work out the precise value, so we do.
 */
export function EstimateTransactionStateSpace(): number {
  let s: TransactionStateData = null;
  let nxids: number = 0;
  const size: number = SerializedTransactionStateHeaderSize;
  for (s = CurrentTransactionState; s !== null; s = s.parent) {
    if (Number(BigInt.asUintN(32, s.fullTransactionId.value)) !== 0) {
      nxids = add_size(nxids, 1);
    }
    nxids = add_size(nxids, s.nChildXids);
  }
  return add_size(size, mul_size(4, nxids));
}

/**
 * SerializeTransactionState
 *   Write out relevant details of our transaction state that will be
 *   needed by a parallel worker.
 *
 * We need to save and restore XactDeferrable, XactIsoLevel, and the XIDs
 * associated with this transaction.  These are serialized into a
 * caller-supplied buffer big enough to hold the number of bytes reported by
 * EstimateTransactionStateSpace().  We emit the XIDs in sorted order for the
 * convenience of the receiving process.
 */
export function SerializeTransactionState(maxsize: number, start_address: Ptr): void {
  let s: TransactionStateData = null;
  let nxids: number = 0;
  let i: number = 0;
  let workspace: Arr<TransactionId> = null;
  let result: SerializedTransactionState = null;
  result = SerializedTransactionState.of(start_address);
  result.xactIsoLevel = XactIsoLevel;
  result.xactDeferrable = XactDeferrable;
  setPlain(result.topFullTransactionId, XactTopFullTransactionId, 8);
  setPlain(result.currentFullTransactionId, CurrentTransactionState.fullTransactionId, 8);
  result.currentCommandId = currentCommandId;
  // If we're running in a parallel worker and launching a parallel worker
  // of our own, we can just pass along the information that was passed to
  // us.
  if (nParallelCurrentXids > 0) {
    result.nParallelCurrentXids = nParallelCurrentXids;
    copyNumbers(result.parallelCurrentXids, 0, ParallelCurrentXids, 0, "u32", nParallelCurrentXids * 4);
    return;
  }
  // OK, we need to generate a sorted list of XIDs that our workers should
  // view as current.  First, figure out how many there are.
  for (s = CurrentTransactionState; s !== null; s = s.parent) {
    if (Number(BigInt.asUintN(32, s.fullTransactionId.value)) !== 0) {
      nxids = add_size(nxids, 1);
    }
    nxids = add_size(nxids, s.nChildXids);
  }
  // Copy them to our scratch space.
  workspace = numbers(Uint32Array, nxids);
  for (s = CurrentTransactionState; s !== null; s = s.parent) {
    if (Number(BigInt.asUintN(32, s.fullTransactionId.value)) !== 0) {
      workspace[i++] = Number(BigInt.asUintN(32, s.fullTransactionId.value));
    }
    if (s.nChildXids > 0) {
      copyNumbers(workspace, i, s.childXids, 0, "u32", s.nChildXids * 4);
    }
    i += s.nChildXids;
  }
  // Sort them.
  pg_qsort(typed(workspace, "u32"), nxids, 4, xidComparator);
  // Copy data into output area.
  result.nParallelCurrentXids = nxids | 0;
  copyNumbers(result.parallelCurrentXids, 0, workspace, 0, "u32", nxids * 4);
}

/**
 * StartParallelWorkerTransaction
 *   Start a parallel worker transaction, restoring the relevant
 *   transaction state serialized by SerializeTransactionState.
 */
export function StartParallelWorkerTransaction(tstatespace: Ptr): void {
  let tstate: SerializedTransactionState = null;
  StartTransaction();
  tstate = SerializedTransactionState.of(tstatespace);
  XactIsoLevel = tstate.xactIsoLevel;
  XactDeferrable = tstate.xactDeferrable;
  setPlain(XactTopFullTransactionId, tstate.topFullTransactionId, 8);
  setPlain(CurrentTransactionState.fullTransactionId, tstate.currentFullTransactionId, 8);
  currentCommandId = tstate.currentCommandId;
  nParallelCurrentXids = tstate.nParallelCurrentXids;
  ParallelCurrentXids = tstate.parallelCurrentXids;
  CurrentTransactionState.blockState = TBLOCK_PARALLEL_INPROGRESS;
}

/**
 * EndParallelWorkerTransaction
 *   End a parallel worker transaction.
 */
export function EndParallelWorkerTransaction(): void {
  CommitTransaction();
  CurrentTransactionState.blockState = TBLOCK_DEFAULT;
}

/**
 * ShowTransactionState
 *   Debug support
 */
export function ShowTransactionState(str: Ptr): void {
  // skip work if message will definitely not be printed
  if (message_level_is_interesting(DEBUG5)) {
    ShowTransactionStateRec(str, CurrentTransactionState);
  }
}

/**
 * ShowTransactionStateRec
 *   Recursive subroutine for ShowTransactionState
 */
export function ShowTransactionStateRec(str: Ptr, s: TransactionStateData): void {
  if (s.parent) {
    // Since this function recurses, it could be driven to stack overflow.
    // This is just a debugging aid, so we can leave out some details
    // instead of erroring out with check_stack_depth().
    if (stack_is_too_deep()) {
      ereport(10, $c, 5777, 'ShowTransactionStateRec')?.(errmsg_internal("%s(%d): parent omitted to avoid stack overflow", str, s.nestingLevel));
    } else {
      ShowTransactionStateRec(str, s.parent);
    }
  }
  const buf = new StringInfoData();
  initStringInfo(buf);
  if (s.nChildXids > 0) {
    let i: number = 0;
    appendStringInfo(buf, ", children: %u", s.childXids[0]);
    for (i = 1; i < s.nChildXids; i++) {
      appendStringInfo(buf, " %u", s.childXids[i]);
    }
  }
  ereport(10, $c, 5793, 'ShowTransactionStateRec')?.(errmsg_internal("%s(%d) name: %s; blockState: %s; state: %s, xid/subid/cid: %u/%u/%u%s%s", str, s.nestingLevel, s.name ? s.name : $("unnamed"), BlockStateAsString(s.blockState), TransStateAsString(s.state), Number(BigInt.asUintN(32, s.fullTransactionId.value)), s.subTransactionId, currentCommandId, currentCommandIdUsed ? $(" (used)") : $(""), buf.data));
  pfree(buf.data);
}

/**
 * BlockStateAsString
 *   Debug support
 */
export function BlockStateAsString(blockState: number): Ptr {
  switch (blockState) {
    case TBLOCK_DEFAULT:
      return $("DEFAULT");
    case TBLOCK_STARTED:
      return $("STARTED");
    case TBLOCK_BEGIN:
      return $("BEGIN");
    case TBLOCK_INPROGRESS:
      return $("INPROGRESS");
    case TBLOCK_IMPLICIT_INPROGRESS:
      return $("IMPLICIT_INPROGRESS");
    case TBLOCK_PARALLEL_INPROGRESS:
      return $("PARALLEL_INPROGRESS");
    case TBLOCK_END:
      return $("END");
    case TBLOCK_ABORT:
      return $("ABORT");
    case TBLOCK_ABORT_END:
      return $("ABORT_END");
    case TBLOCK_ABORT_PENDING:
      return $("ABORT_PENDING");
    case TBLOCK_PREPARE:
      return $("PREPARE");
    case TBLOCK_SUBBEGIN:
      return $("SUBBEGIN");
    case TBLOCK_SUBINPROGRESS:
      return $("SUBINPROGRESS");
    case TBLOCK_SUBRELEASE:
      return $("SUBRELEASE");
    case TBLOCK_SUBCOMMIT:
      return $("SUBCOMMIT");
    case TBLOCK_SUBABORT:
      return $("SUBABORT");
    case TBLOCK_SUBABORT_END:
      return $("SUBABORT_END");
    case TBLOCK_SUBABORT_PENDING:
      return $("SUBABORT_PENDING");
    case TBLOCK_SUBRESTART:
      return $("SUBRESTART");
    case TBLOCK_SUBABORT_RESTART:
      return $("SUBABORT_RESTART");
  }
  return $("UNRECOGNIZED");
}

/**
 * TransStateAsString
 *   Debug support
 */
export function TransStateAsString(state_: number): Ptr {
  switch (state_) {
    case TRANS_DEFAULT:
      return $("DEFAULT");
    case TRANS_START:
      return $("START");
    case TRANS_INPROGRESS:
      return $("INPROGRESS");
    case TRANS_COMMIT:
      return $("COMMIT");
    case TRANS_ABORT:
      return $("ABORT");
    case TRANS_PREPARE:
      return $("PREPARE");
  }
  return $("UNRECOGNIZED");
}

/**
 * xactGetCommittedChildren
 *
 * Gets the list of committed children of the current transaction.  The return
 * value is the number of child transactions.  *ptr is set to point to an
 * array of TransactionIds.  The array is allocated in TopTransactionContext;
 * the caller should *not* pfree() it (this is a change from pre-8.4 code!).
 * If there are no subxacts, *ptr is set to NULL.
 */
export function xactGetCommittedChildren(ptr: Arr<Arr<TransactionId>>): number {
  const s: TransactionStateData = CurrentTransactionState;
  if (s.nChildXids === 0) {
    ptr[0] = null;
  } else {
    ptr[0] = s.childXids;
  }
  return s.nChildXids;
}

// XLOG support routines

/**
 * Log the commit record for a plain or twophase transaction commit.
 *
 * A 2pc commit will be emitted when twophase_xid is valid, a plain one
 * otherwise.
 */
export function XactLogCommitRecord(commit_time: TimestampTz, nsubxacts: number, subxacts: Arr<TransactionId>, nrels: number, rels: RelFileLocator, ndroppedstats: number, droppedstats: xl_xact_stats_item, nmsgs: number, msgs: SharedInvalidationMessage, relcacheInval: boolean, xactflags: number, twophase_xid: TransactionId, twophase_gid: Ptr): XLogRecPtr {
  let info: number = 0;
  const xl_xinfo = xl_xact_xinfo.alloc();
  xl_xinfo.xinfo = 0;
  // decide between a plain and 2pc commit
  if (twophase_xid === 0) {
    info = XLOG_XACT_COMMIT;
  } else {
    info = XLOG_XACT_COMMIT_PREPARED;
  }
  const xlrec = xl_xact_commit.alloc();
  // First figure out and collect all the information needed
  xlrec.xact_time = commit_time;
  if (relcacheInval) {
    xl_xinfo.xinfo = (xl_xinfo.xinfo | XACT_COMPLETION_UPDATE_RELCACHE_FILE) >>> 0;
  }
  if (forceSyncCommit) {
    xl_xinfo.xinfo = (xl_xinfo.xinfo | XACT_COMPLETION_FORCE_SYNC_COMMIT) >>> 0;
  }
  if (xactflags >>> 0 & XACT_FLAGS_ACQUIREDACCESSEXCLUSIVELOCK) {
    xl_xinfo.xinfo = (xl_xinfo.xinfo | XACT_XINFO_HAS_AE_LOCKS) >>> 0;
  }
  // Check if the caller would like to ask standbys for immediate feedback
  // once this commit is applied.
  if (synchronous_commit >= SYNCHRONOUS_COMMIT_REMOTE_APPLY) {
    xl_xinfo.xinfo = (xl_xinfo.xinfo | XACT_COMPLETION_APPLY_FEEDBACK) >>> 0;
  }
  const xl_dbinfo = xl_xact_dbinfo.alloc();
  // Relcache invalidations requires information about the current database
  // and so does logical decoding.
  if (nmsgs > 0 || (wal_level >= WAL_LEVEL_LOGICAL || XLogLogicalInfo)) {
    xl_xinfo.xinfo = (xl_xinfo.xinfo | XACT_XINFO_HAS_DBINFO) >>> 0;
    xl_dbinfo.dbId = MyDatabaseId;
    xl_dbinfo.tsId = MyDatabaseTableSpace;
  }
  const xl_subxacts = xl_xact_subxacts.alloc();
  if (nsubxacts > 0) {
    xl_xinfo.xinfo = (xl_xinfo.xinfo | XACT_XINFO_HAS_SUBXACTS) >>> 0;
    xl_subxacts.nsubxacts = nsubxacts;
  }
  const xl_relfilelocators = xl_xact_relfilelocators.alloc();
  if (nrels > 0) {
    xl_xinfo.xinfo = (xl_xinfo.xinfo | XACT_XINFO_HAS_RELFILELOCATORS) >>> 0;
    xl_relfilelocators.nrels = nrels;
    info |= XLR_SPECIAL_REL_UPDATE;
  }
  const xl_dropped_stats = xl_xact_stats_items.alloc();
  if (ndroppedstats > 0) {
    xl_xinfo.xinfo = (xl_xinfo.xinfo | XACT_XINFO_HAS_DROPPED_STATS) >>> 0;
    xl_dropped_stats.nitems = ndroppedstats;
  }
  const xl_invals = xl_xact_invals.alloc();
  if (nmsgs > 0) {
    xl_xinfo.xinfo = (xl_xinfo.xinfo | XACT_XINFO_HAS_INVALS) >>> 0;
    xl_invals.nmsgs = nmsgs;
  }
  const xl_twophase = xl_xact_twophase.alloc();
  if (twophase_xid !== 0) {
    xl_xinfo.xinfo = (xl_xinfo.xinfo | XACT_XINFO_HAS_TWOPHASE) >>> 0;
    xl_twophase.xid = twophase_xid;
    if (wal_level >= WAL_LEVEL_LOGICAL || XLogLogicalInfo) {
      xl_xinfo.xinfo = (xl_xinfo.xinfo | XACT_XINFO_HAS_GID) >>> 0;
    }
  }
  const xl_origin = xl_xact_origin.alloc();
  // dump transaction origin information
  if (replorigin_xact_state.origin !== InvalidReplOriginId) {
    xl_xinfo.xinfo = (xl_xinfo.xinfo | XACT_XINFO_HAS_ORIGIN) >>> 0;
    xl_origin.origin_lsn = replorigin_xact_state.origin_lsn;
    xl_origin.origin_timestamp = replorigin_xact_state.origin_timestamp;
  }
  if (xl_xinfo.xinfo !== 0) {
    info |= XLOG_XACT_HAS_INFO;
  }
  // Then include all the collected data into the commit record.
  XLogBeginInsert();
  XLogRegisterData(xlrec, xl_xact_commit.$size);
  if (xl_xinfo.xinfo !== 0) {
    XLogRegisterData(refAt(xl_xinfo, 0, "u32"), 4);
  }
  if (xl_xinfo.xinfo & XACT_XINFO_HAS_DBINFO) {
    XLogRegisterData(xl_dbinfo, xl_xact_dbinfo.$size);
  }
  if (xl_xinfo.xinfo & XACT_XINFO_HAS_SUBXACTS) {
    XLogRegisterData(xl_subxacts, MinSizeOfXactSubxacts);
    XLogRegisterData(typed(subxacts, "u32"), nsubxacts * 4 >>> 0);
  }
  if (xl_xinfo.xinfo & XACT_XINFO_HAS_RELFILELOCATORS) {
    XLogRegisterData(xl_relfilelocators, MinSizeOfXactRelfileLocators);
    XLogRegisterData(rels, nrels * RelFileLocator.$size >>> 0);
  }
  if (xl_xinfo.xinfo & XACT_XINFO_HAS_DROPPED_STATS) {
    XLogRegisterData(xl_dropped_stats, MinSizeOfXactStatsItems);
    XLogRegisterData(droppedstats, ndroppedstats * xl_xact_stats_item.$size >>> 0);
  }
  if (xl_xinfo.xinfo & XACT_XINFO_HAS_INVALS) {
    XLogRegisterData(xl_invals, MinSizeOfXactInvals);
    XLogRegisterData(msgs, nmsgs * SharedInvalidationMessage.$size >>> 0);
  }
  if (xl_xinfo.xinfo & XACT_XINFO_HAS_TWOPHASE) {
    XLogRegisterData(xl_twophase, xl_xact_twophase.$size);
    if (xl_xinfo.xinfo & XACT_XINFO_HAS_GID) {
      XLogRegisterData(twophase_gid, strlen(twophase_gid) + 1 >>> 0);
    }
  }
  if (xl_xinfo.xinfo & XACT_XINFO_HAS_ORIGIN) {
    XLogRegisterData(xl_origin, xl_xact_origin.$size);
  }
  // we allow filtering by xacts
  XLogSetRecordFlags(XLOG_INCLUDE_ORIGIN);
  return XLogInsert(RM_XACT_ID, info);
}

/**
 * Log the commit record for a plain or twophase transaction abort.
 *
 * A 2pc abort will be emitted when twophase_xid is valid, a plain one
 * otherwise.
 */
export function XactLogAbortRecord(abort_time: TimestampTz, nsubxacts: number, subxacts: Arr<TransactionId>, nrels: number, rels: RelFileLocator, ndroppedstats: number, droppedstats: xl_xact_stats_item, xactflags: number, twophase_xid: TransactionId, twophase_gid: Ptr): XLogRecPtr {
  let info: number = 0;
  const xl_xinfo = xl_xact_xinfo.alloc();
  xl_xinfo.xinfo = 0;
  // decide between a plain and 2pc abort
  if (twophase_xid === 0) {
    info = XLOG_XACT_ABORT;
  } else {
    info = XLOG_XACT_ABORT_PREPARED;
  }
  const xlrec = xl_xact_abort.alloc();
  // First figure out and collect all the information needed
  xlrec.xact_time = abort_time;
  if (xactflags >>> 0 & XACT_FLAGS_ACQUIREDACCESSEXCLUSIVELOCK) {
    xl_xinfo.xinfo = (xl_xinfo.xinfo | XACT_XINFO_HAS_AE_LOCKS) >>> 0;
  }
  const xl_subxacts = xl_xact_subxacts.alloc();
  if (nsubxacts > 0) {
    xl_xinfo.xinfo = (xl_xinfo.xinfo | XACT_XINFO_HAS_SUBXACTS) >>> 0;
    xl_subxacts.nsubxacts = nsubxacts;
  }
  const xl_relfilelocators = xl_xact_relfilelocators.alloc();
  if (nrels > 0) {
    xl_xinfo.xinfo = (xl_xinfo.xinfo | XACT_XINFO_HAS_RELFILELOCATORS) >>> 0;
    xl_relfilelocators.nrels = nrels;
    info |= XLR_SPECIAL_REL_UPDATE;
  }
  const xl_dropped_stats = xl_xact_stats_items.alloc();
  if (ndroppedstats > 0) {
    xl_xinfo.xinfo = (xl_xinfo.xinfo | XACT_XINFO_HAS_DROPPED_STATS) >>> 0;
    xl_dropped_stats.nitems = ndroppedstats;
  }
  const xl_twophase = xl_xact_twophase.alloc();
  if (twophase_xid !== 0) {
    xl_xinfo.xinfo = (xl_xinfo.xinfo | XACT_XINFO_HAS_TWOPHASE) >>> 0;
    xl_twophase.xid = twophase_xid;
    if (wal_level >= WAL_LEVEL_LOGICAL || XLogLogicalInfo) {
      xl_xinfo.xinfo = (xl_xinfo.xinfo | XACT_XINFO_HAS_GID) >>> 0;
    }
  }
  const xl_dbinfo = xl_xact_dbinfo.alloc();
  if (twophase_xid !== 0 && (wal_level >= WAL_LEVEL_LOGICAL || XLogLogicalInfo)) {
    xl_xinfo.xinfo = (xl_xinfo.xinfo | XACT_XINFO_HAS_DBINFO) >>> 0;
    xl_dbinfo.dbId = MyDatabaseId;
    xl_dbinfo.tsId = MyDatabaseTableSpace;
  }
  const xl_origin = xl_xact_origin.alloc();
  // Dump transaction origin information. We need this during recovery to
  // update the replication origin progress.
  if (replorigin_xact_state.origin !== InvalidReplOriginId) {
    xl_xinfo.xinfo = (xl_xinfo.xinfo | XACT_XINFO_HAS_ORIGIN) >>> 0;
    xl_origin.origin_lsn = replorigin_xact_state.origin_lsn;
    xl_origin.origin_timestamp = replorigin_xact_state.origin_timestamp;
  }
  if (xl_xinfo.xinfo !== 0) {
    info |= XLOG_XACT_HAS_INFO;
  }
  // Then include all the collected data into the abort record.
  XLogBeginInsert();
  XLogRegisterData(xlrec, MinSizeOfXactAbort);
  if (xl_xinfo.xinfo !== 0) {
    XLogRegisterData(xl_xinfo, xl_xact_xinfo.$size);
  }
  if (xl_xinfo.xinfo & XACT_XINFO_HAS_DBINFO) {
    XLogRegisterData(xl_dbinfo, xl_xact_dbinfo.$size);
  }
  if (xl_xinfo.xinfo & XACT_XINFO_HAS_SUBXACTS) {
    XLogRegisterData(xl_subxacts, MinSizeOfXactSubxacts);
    XLogRegisterData(typed(subxacts, "u32"), nsubxacts * 4 >>> 0);
  }
  if (xl_xinfo.xinfo & XACT_XINFO_HAS_RELFILELOCATORS) {
    XLogRegisterData(xl_relfilelocators, MinSizeOfXactRelfileLocators);
    XLogRegisterData(rels, nrels * RelFileLocator.$size >>> 0);
  }
  if (xl_xinfo.xinfo & XACT_XINFO_HAS_DROPPED_STATS) {
    XLogRegisterData(xl_dropped_stats, MinSizeOfXactStatsItems);
    XLogRegisterData(droppedstats, ndroppedstats * xl_xact_stats_item.$size >>> 0);
  }
  if (xl_xinfo.xinfo & XACT_XINFO_HAS_TWOPHASE) {
    XLogRegisterData(xl_twophase, xl_xact_twophase.$size);
    if (xl_xinfo.xinfo & XACT_XINFO_HAS_GID) {
      XLogRegisterData(twophase_gid, strlen(twophase_gid) + 1 >>> 0);
    }
  }
  if (xl_xinfo.xinfo & XACT_XINFO_HAS_ORIGIN) {
    XLogRegisterData(xl_origin, xl_xact_origin.$size);
  }
  // Include the replication origin
  XLogSetRecordFlags(XLOG_INCLUDE_ORIGIN);
  return XLogInsert(RM_XACT_ID, info);
}

/**
 * Before 9.0 this was a fairly short function, but now it performs many
 * actions for which the order of execution is critical.
 */
export function xact_redo_commit(parsed: xl_xact_parsed_commit, xid: TransactionId, lsn: XLogRecPtr, origin_id: ReplOriginId): void {
  let max_xid: TransactionId = 0;
  let commit_time: TimestampTz = 0n;
  max_xid = TransactionIdLatest(xid, parsed.nsubxacts, parsed.subxacts);
  // Make sure nextXid is beyond any XID mentioned in the record.
  AdvanceNextFullTransactionIdPastXid(max_xid);
  if (parsed.xinfo & XACT_XINFO_HAS_ORIGIN) {
    commit_time = parsed.origin_timestamp;
  } else {
    commit_time = parsed.xact_time;
  }
  // Set the transaction commit timestamp and metadata
  TransactionTreeSetCommitTsData(xid, parsed.nsubxacts, parsed.subxacts, commit_time, origin_id);
  if (standbyState === STANDBY_DISABLED) {
    // Mark the transaction committed in pg_xact.
    TransactionIdCommitTree(xid, parsed.nsubxacts, parsed.subxacts);
  } else {
    // If a transaction completion record arrives that has as-yet
    // unobserved subtransactions then this will not have been fully
    // handled by the call to RecordKnownAssignedTransactionIds() in the
    // main recovery loop in PerformWalRecovery(). So we need to do
    // bookkeeping again to cover that case. This is confusing and it is
    // easy to think this call is irrelevant, which has happened three
    // times in development already. Leave it in.
    RecordKnownAssignedTransactionIds(max_xid);
    // Mark the transaction committed in pg_xact. We use async commit
    // protocol during recovery to provide information on database
    // consistency for when users try to set hint bits. It is important
    // that we do not set hint bits until the minRecoveryPoint is past
    // this commit record. This ensures that if we crash we don't see hint
    // bits set on changes made by transactions that haven't yet
    // recovered. It's unlikely but it's good to be safe.
    TransactionIdAsyncCommitTree(xid, parsed.nsubxacts, parsed.subxacts, lsn);
    // We must mark clog before we update the ProcArray.
    ExpireTreeKnownAssignedTransactionIds(xid, parsed.nsubxacts, parsed.subxacts, max_xid);
    // Send any cache invalidations attached to the commit. We must
    // maintain the same order of invalidation then release locks as
    // occurs in CommitTransaction().
    ProcessCommittedInvalidationMessages(parsed.msgs, parsed.nmsgs, (parsed.xinfo & 1073741824) !== 0, parsed.dbId, parsed.tsId);
    // Release locks, if any. We do this for both two phase and normal one
    // phase transactions. In effect we are ignoring the prepare phase and
    // just going straight to lock release.
    if (parsed.xinfo & XACT_XINFO_HAS_AE_LOCKS) {
      StandbyReleaseLockTree(xid, parsed.nsubxacts, parsed.subxacts);
    }
  }
  if (parsed.xinfo & XACT_XINFO_HAS_ORIGIN) {
    // recover apply progress
    replorigin_advance(origin_id, parsed.origin_lsn, lsn, false, false); // backward
    // WAL
  }
  // Make sure files supposed to be dropped are dropped
  if (parsed.nrels > 0) {
    // First update minimum recovery point to cover this WAL record. Once
    // a relation is deleted, there's no going back. The buffer manager
    // enforces the WAL-first rule for normal updates to relation files,
    // so that the minimum recovery point is always updated before the
    // corresponding change in the data file is flushed to disk, but we
    // have to do the same here since we're bypassing the buffer manager.
    //
    // Doing this before deleting the files means that if a deletion fails
    // for some reason, you cannot start up the system even after restart,
    // until you fix the underlying situation so that the deletion will
    // succeed. Alternatively, we could update the minimum recovery point
    // after deletion, but that would leave a small window where the
    // WAL-first rule would be violated.
    XLogFlush(lsn);
    // Make sure files supposed to be dropped are dropped
    DropRelationFiles(parsed.xlocators, parsed.nrels, true);
  }
  if (parsed.nstats > 0) {
    // see equivalent call for relations above
    XLogFlush(lsn);
    pgstat_execute_transactional_drops(parsed.nstats, parsed.stats, true);
  }
  // We issue an XLogFlush() for the same reason we emit ForceSyncCommit()
  // in normal operation. For example, in CREATE DATABASE, we copy all files
  // from the template database, and then commit the transaction. If we
  // crash after all the files have been copied but before the commit, you
  // have files in the data directory without an entry in pg_database. To
  // minimize the window for that, we use ForceSyncCommit() to rush the
  // commit record to disk as quick as possible. We have the same window
  // during recovery, and forcing an XLogFlush() (which updates
  // minRecoveryPoint during recovery) helps to reduce that problem window,
  // for any user that requested ForceSyncCommit().
  if ((parsed.xinfo & 2147483648) >>> 0 !== 0) {
    XLogFlush(lsn);
  }
  // If asked by the primary (because someone is waiting for a synchronous
  // commit = remote_apply), we will need to ask walreceiver to send a reply
  // immediately.
  if ((parsed.xinfo & 536870912) !== 0) {
    XLogRequestWalReceiverReply();
  }
}

/**
 * Be careful with the order of execution, as with xact_redo_commit().
 * The two functions are similar but differ in key places.
 *
 * Note also that an abort can be for a subtransaction and its children,
 * not just for a top level abort. That means we have to consider
 * topxid != xid, whereas in commit we would find topxid == xid always
 * because subtransaction commit is never WAL logged.
 */
export function xact_redo_abort(parsed: xl_xact_parsed_abort, xid: TransactionId, lsn: XLogRecPtr, origin_id: ReplOriginId): void {
  let max_xid: TransactionId = 0;
  // Make sure nextXid is beyond any XID mentioned in the record.
  max_xid = TransactionIdLatest(xid, parsed.nsubxacts, parsed.subxacts);
  AdvanceNextFullTransactionIdPastXid(max_xid);
  if (standbyState === STANDBY_DISABLED) {
    // Mark the transaction aborted in pg_xact, no need for async stuff
    TransactionIdAbortTree(xid, parsed.nsubxacts, parsed.subxacts);
  } else {
    // If a transaction completion record arrives that has as-yet
    // unobserved subtransactions then this will not have been fully
    // handled by the call to RecordKnownAssignedTransactionIds() in the
    // main recovery loop in PerformWalRecovery(). So we need to do
    // bookkeeping again to cover that case. This is confusing and it is
    // easy to think this call is irrelevant, which has happened three
    // times in development already. Leave it in.
    RecordKnownAssignedTransactionIds(max_xid);
    // Mark the transaction aborted in pg_xact, no need for async stuff
    TransactionIdAbortTree(xid, parsed.nsubxacts, parsed.subxacts);
    // We must update the ProcArray after we have marked clog.
    ExpireTreeKnownAssignedTransactionIds(xid, parsed.nsubxacts, parsed.subxacts, max_xid);
    // There are no invalidation messages to send or undo.
    // Release locks, if any. There are no invalidations to send.
    if (parsed.xinfo & XACT_XINFO_HAS_AE_LOCKS) {
      StandbyReleaseLockTree(xid, parsed.nsubxacts, parsed.subxacts);
    }
  }
  if (parsed.xinfo & XACT_XINFO_HAS_ORIGIN) {
    // recover apply progress
    replorigin_advance(origin_id, parsed.origin_lsn, lsn, false, false); // backward
    // WAL
  }
  // Make sure files supposed to be dropped are dropped
  if (parsed.nrels > 0) {
    // See comments about update of minimum recovery point on truncation,
    // in xact_redo_commit().
    XLogFlush(lsn);
    DropRelationFiles(parsed.xlocators, parsed.nrels, true);
  }
  if (parsed.nstats > 0) {
    // see equivalent call for relations above
    XLogFlush(lsn);
    pgstat_execute_transactional_drops(parsed.nstats, parsed.stats, true);
  }
}

export function xact_redo(record: XLogReaderState): void {
  const info: number = (record.record.header.xl_info & XLOG_XACT_OPMASK) & 0xff;
  // Backup blocks are not used in xact records
  if (info === XLOG_XACT_COMMIT) {
    const xlrec: xl_xact_commit = xl_xact_commit.of(record.record.main_data);
    const parsed = xl_xact_parsed_commit.alloc();
    ParseCommitRecord(record.record.header.xl_info, xlrec, parsed);
    xact_redo_commit(parsed, record.record.header.xl_xid, record.EndRecPtr, record.record.record_origin);
  } else if (info === XLOG_XACT_COMMIT_PREPARED) {
    const xlrec: xl_xact_commit = xl_xact_commit.of(record.record.main_data);
    const parsed = xl_xact_parsed_commit.alloc();
    ParseCommitRecord(record.record.header.xl_info, xlrec, parsed);
    xact_redo_commit(parsed, parsed.twophase_xid, record.EndRecPtr, record.record.record_origin);
    // Delete TwoPhaseState gxact entry and/or 2PC file.
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 18).lock, LW_EXCLUSIVE);
    PrepareRedoRemove(parsed.twophase_xid, false);
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 18).lock);
  } else if (info === XLOG_XACT_ABORT) {
    const xlrec: xl_xact_abort = xl_xact_abort.of(record.record.main_data);
    const parsed = xl_xact_parsed_abort.alloc();
    ParseAbortRecord(record.record.header.xl_info, xlrec, parsed);
    xact_redo_abort(parsed, record.record.header.xl_xid, record.EndRecPtr, record.record.record_origin);
  } else if (info === XLOG_XACT_ABORT_PREPARED) {
    const xlrec: xl_xact_abort = xl_xact_abort.of(record.record.main_data);
    const parsed = xl_xact_parsed_abort.alloc();
    ParseAbortRecord(record.record.header.xl_info, xlrec, parsed);
    xact_redo_abort(parsed, parsed.twophase_xid, record.EndRecPtr, record.record.record_origin);
    // Delete TwoPhaseState gxact entry and/or 2PC file.
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 18).lock, LW_EXCLUSIVE);
    PrepareRedoRemove(parsed.twophase_xid, false);
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 18).lock);
  } else if (info === XLOG_XACT_PREPARE) {
    // Store xid and start/end pointers of the WAL record in TwoPhaseState
    // gxact entry.
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 18).lock, LW_EXCLUSIVE);
    PrepareRedoAdd(FullTransactionIdFromEpochAndXid(0, 0), record.record.main_data, record.ReadRecPtr, record.EndRecPtr, record.record.record_origin);
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 18).lock);
  } else if (info === XLOG_XACT_ASSIGNMENT) {
    const xlrec: xl_xact_assignment = xl_xact_assignment.of(record.record.main_data);
    if (standbyState >= STANDBY_INITIALIZED) {
      ProcArrayApplyXidAssignment(xlrec.xtop, xlrec.nsubxacts, xlrec.xsub);
    }
  } else if (info === XLOG_XACT_INVALIDATIONS) {
    // XXX we do ignore this for now, what matters are invalidations
    // written into the commit record.
  } else {
    throw elog(24, $c, 6551, 'xact_redo')("xact_redo: unknown op code %u", info);
  }
}
